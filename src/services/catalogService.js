import { supabase } from '../supabaseClient';
import { INITIAL_PRODUCTS } from '../data/mockData';
import { notificationService } from './notificationService';
import { purchaseOrdersApi } from './purchaseOrdersApi';
import { authService } from './authService';
import {
  mapReasonToConditionGrade,
  isUnlabeledBarcode,
  isTrashedRecord,
  isArchivedRecord,
  isTestRecord,
  getTrashDaysRemaining,
  getRealPhotos,
  isRealSupplierName,
  resolveVatPricePair
} from '../utils/rmaHelpers';
import { isPlaceholderSupplier } from '../utils/followUpWorkflow';
import { supplierDirectoryService } from './supplierDirectoryService';
import { receivingLookupService } from './receivingLookupService';
import { getProcessedSupplierDocuments, syncSupplierNameAcrossMetadata } from '../utils/supplierIntegrity';
import {
  applyDefaultVersionToProduct,
  mergeProductVersionOnSave,
  switchDefaultProductVersion,
  deleteProductVersionFromList,
  extractCleanBrandAndPcs,
  encodeBrandWithPcs
} from '../utils/productVersioning';
import {
  fetchWithTimeout,
  withTimeout,
  isTransientNetworkError,
  retryWithBackoff
} from '../utils/networkRetry';
import {
  applyReportScopeFilters,
  classifyReportScope
} from '../utils/reportScopeHelpers';
import {
  formatRmaNumberFromSeq,
  parsePositiveSequence
} from '../utils/rmaSequenceHelpers';

// Serialize Trash / Archive / Restore / Hard-Delete DB read-modify-write operations in FIFO order
// so rapid consecutive clicks (e.g., Archive -> Restore) never overwrite newer state on Postgres.
const _lifecycleQueue = { promise: Promise.resolve() };
function enqueueLifecycleOp(task) {
  const next = _lifecycleQueue.promise.then(task, task);
  _lifecycleQueue.promise = next.catch(() => { });
  return next;
}

// Explicit lightweight PostgREST column lists (avoids heavy select('*') egress spikes)
const PRODUCTS_LIGHT_SELECT_COLUMNS =
  'id, barcode, code, name, price, price_with_vat, supplier_name, brand_name, unit_name, image_url, is_verified, ae_name, ae_email, company, sku_versions, default_version_id, barcode_role, replaces_barcode, replaced_by_barcode, created_at, updated_at';

const PRODUCTS_BASE_SELECT_COLUMNS =
  'id, barcode, code, name, price, price_with_vat, supplier_name, brand_name, unit_name, image_url, is_verified, ae_name, ae_email, company, created_at, updated_at';

// Omits unused legacy blobs (`items`, `condition_grade`) and heavy per-row blobs (`audit_trail`, `paperwork_photos`)
// from bulk list fetches; `audit_trail` & `paperwork_photos` are lazy-loaded per-row when opening a single RMA detail/audit modal.
const RMA_REPORTS_LIST_SELECT_COLUMNS =
  'id, rma_number, rma_type, barcode, code, name, quantity, supplier_name, price, price_with_vat, unit_name, status, location, reason, explanation, photos, si_number, dr_number, po_number, invoice_dr_number, store_branch, expiry_date, batch_lot_number, ai_document_metadata, google_drive_folder_url, google_drive_folder_id, gps_latitude, gps_longitude, gps_accuracy, gps_timestamp, reporter_name, reporter_contact, reported_by, notes, disposition, warehouse_location, inspected_by, inspected_at, ae_name, ae_email, company, parent_rma_id, is_parent, created_at';

const isInlineBase64DataUrl = (val) =>
  typeof val === 'string' && /^\s*data:image\/[a-z0-9.+-]+;base64,/i.test(val);

const sanitizeRemoteImageUrl = (val) => {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || isInlineBase64DataUrl(trimmed)) return null;
  return trimmed;
};

const sanitizeRemotePhotoList = (list) => {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .map((item) => (typeof item === 'string' ? sanitizeRemoteImageUrl(item) : null))
        .filter(Boolean)
    )
  );
};

const stripInlineBase64FromMetadata = (value) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return isInlineBase64DataUrl(value) ? null : value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => stripInlineBase64FromMetadata(item))
      .filter((item) => item !== null && item !== undefined);
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const cleaned = stripInlineBase64FromMetadata(v);
      if (cleaned !== null) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return value;
};

/**
 * Safe test mode resolution:
 * Accessible to authorized staff (Super Admin, Admin, Inventory Staff)
 * OR an invited reporter operating inside a verified Test Mode Sandbox link (`gateSession.is_test === true`).
 * Regular live public reporters are ALWAYS Live.
 */
function isSuperAdminTestModeActive() {
  if (typeof window === 'undefined') return false;
  try {
    const rawGate = localStorage.getItem('rma_portal_gate_session');
    if (rawGate) {
      const parsedGate = JSON.parse(rawGate);
      if (parsedGate?.is_test === true) {
        const notExpired = !parsedGate.expires_at || new Date(parsedGate.expires_at) > new Date();
        if (notExpired) return true;
      }
    }
    const user = authService.getCurrentUser();
    if (!user || !['super_admin', 'admin', 'inventory_staff'].includes(user.role)) {
      return false;
    }
    return localStorage.getItem('rma_portal_test_mode') === 'true';
  } catch (e) {
    return false;
  }
}

// Cross-tab broadcast channel for instant multi-device / multi-tab reactivity
const syncChannel = typeof window !== 'undefined' && window.BroadcastChannel
  ? new BroadcastChannel('rma_portal_sync_bus')
  : null;

/**
 * UNIFIED CATALOG & RMA REPORTING SERVICE
 */
export const catalogService = {
  /**
   * Broadcast real-time change to all listeners and open tabs
   */
  notifyChange(type = 'data-updated', payload = {}) {
    if (this._productLookupCache) {
      if (payload?.barcode) {
        this._productLookupCache.delete(String(payload.barcode).trim());
      } else {
        this._productLookupCache.clear();
      }
    }
    if (
      !type ||
      type === 'data-updated' ||
      type === 'product-created' ||
      type === 'product-deleted' ||
      type === 'products-bulk-deleted' ||
      type === 'barcode-verified' ||
      type === 'product-saved' ||
      type === 'product-updated' ||
      type === 'unknown-barcode' ||
      type === 'pending-barcode-deleted'
    ) {
      this._savedProductsCache = null;
      this._savedProductsCacheAt = 0;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type, payload } }));
      try {
        syncChannel?.postMessage({ type, payload, timestamp: Date.now() });
      } catch (e) {
        // BroadcastChannel notice
      }
    }
  },

  /**
   * Subscribe to real-time events across windows / tabs
   */
  onDataChange(callback) {
    if (typeof window === 'undefined') return () => { };

    const handleCustom = (e) => callback(e.detail);
    const handleBroadcast = (e) => callback(e.data);

    window.addEventListener('rma-data-changed', handleCustom);
    syncChannel?.addEventListener('message', handleBroadcast);

    return () => {
      window.removeEventListener('rma-data-changed', handleCustom);
      syncChannel?.removeEventListener('message', handleBroadcast);
    };
  },

  /**
   * Test connection to Supabase database
   */
  async testSupabase() {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, barcode, name')
        .limit(5);

      if (error) {
        return { connected: false, error: error.message };
      }
      return { connected: true, rowsFound: data ? data.length : 0 };
    } catch (err) {
      return { connected: false, error: err.message };
    }
  },

  /**
   * Client-side image compression (Aggressive Free-Tier Optimization):
   * Resizes large photos (like 48MP phone captures) to max 1280px and converts to WebP at quality 0.7.
   * Shrinks 4MB-10MB mobile uploads down to ~80KB-180KB (>95% reduction),
   * preventing Vercel 10s serverless timeouts and conserving storage.
   */
  async compressImage(file, maxDimension = 1280, quality = 0.7) {
    if (!file || !file.type?.startsWith('image/')) return file;
    if (file.type === 'image/svg+xml') return file;

    return new Promise((resolve) => {
      try {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          // Attempt WebP encoding first (supported on all modern browsers)
          const exportMime = 'image/webp';
          canvas.toBlob(
            (blob) => {
              if (blob) {
                const cleanBaseName = file.name ? file.name.replace(/\.[^.]+$/, '') : 'rma_photo';
                const compressedFile = new File([blob], `${cleanBaseName}.webp`, {
                  type: 'image/webp',
                  lastModified: Date.now()
                });
                resolve(compressedFile);
              } else {
                // Fallback to JPEG if browser canvas fails WebP export
                canvas.toBlob(
                  (fallbackBlob) => {
                    if (fallbackBlob) {
                      const cleanBaseName = file.name ? file.name.replace(/\.[^.]+$/, '') : 'rma_photo';
                      resolve(new File([fallbackBlob], `${cleanBaseName}.jpg`, {
                        type: 'image/jpeg',
                        lastModified: Date.now()
                      }));
                    } else {
                      resolve(file);
                    }
                  },
                  'image/jpeg',
                  quality
                );
              }
            },
            exportMime,
            quality
          );
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(file);
        };
        img.src = url;
      } catch (err) {
        resolve(file);
      }
    });
  },

  /**
   * Smart Hybrid Photo Upload:
   * 1. Aggressively compresses photo to WebP (max 1280px, quality 0.7, ~80-180KB).
   * 2. Primary: Uploads to Company Google Workspace Drive (/api/upload-photo) with automatic retry.
   * 3. Fallback: If Google Drive is unavailable, uploads to Supabase Storage ('rma-photos').
   * 4. Never falls back to raw base64 data URLs in Postgres (throws error so user can retry safely).
   */
  async uploadPhoto(file, rmaNumber = 'GENERAL', category = 'damaged_items', extraMeta = {}) {
    const details = await this.uploadPhotoWithDetails(file, rmaNumber, category, extraMeta);
    return details?.url || details;
  },

  /**
   * Upload photo and return full details including Google Drive folder URLs.
   * Rejects instead of returning raw `data:image/...` base64 strings to eliminate Postgres egress bloat.
   */
  async uploadPhotoWithDetails(file, rmaNumber = 'GENERAL', category = 'damaged_items', extraMeta = {}) {
    if (!file) return null;
    try {
      // 1. Client-Side Aggressive WebP Compression
      const compressed = await this.compressImage(file, 1280, 0.7);
      const base64Data = await this.fileToBase64(compressed);

      // 2. Primary: Attempt Google Workspace Drive upload via serverless integration
      //    with bounded 20s timeout and up to 3 attempts (exponential backoff).
      let lastErrorMessage = '';
      for (let attempt = 1; attempt <= 3; attempt++) {
        let shouldRetryDrive = false;
        try {
          const gdriveRes = await fetchWithTimeout(
            '/api/upload-photo',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileData: base64Data,
                fileName: compressed.name || `RMA_${rmaNumber}_${category}_${Date.now()}.webp`,
                mimeType: compressed.type || 'image/webp',
                rmaNumber,
                category,
                targetFolderId: extraMeta.targetFolderId || null,
                sku: extraMeta.sku || extraMeta.code || null,
                productName: extraMeta.name || extraMeta.productName || null,
                rmaType: extraMeta.rmaType || extraMeta.rma_type || 'customer_inbound',
                customerName: extraMeta.customerName || extraMeta.storeBranch || extraMeta.store_branch || null,
                storeBranch: extraMeta.storeBranch || extraMeta.store_branch || null,
                supplierName: extraMeta.supplierName || extraMeta.supplier_name || null
              })
            },
            20000,
            'Google Drive photo upload'
          );

          if (gdriveRes.ok) {
            const gdriveJson = await gdriveRes.json();
            const safeUrl = sanitizeRemoteImageUrl(gdriveJson.url || gdriveJson.previewUrl);
            const safePreview = sanitizeRemoteImageUrl(gdriveJson.previewUrl || gdriveJson.url);
            if (gdriveJson.success && (safeUrl || safePreview)) {
              return {
                url: safeUrl || safePreview,
                previewUrl: safePreview || safeUrl,
                rmaFolderUrl: gdriveJson.rmaFolderUrl || null,
                rmaFolderId: gdriveJson.rmaFolderId || null,
                fileId: gdriveJson.fileId || null,
                provider: 'google_drive'
              };
            }
            lastErrorMessage = gdriveJson?.error || gdriveJson?.message || 'Google Drive upload returned no remote URL';
            shouldRetryDrive = isTransientNetworkError({ message: lastErrorMessage });
          } else {
            lastErrorMessage = `Google Drive upload HTTP ${gdriveRes.status}`;
            shouldRetryDrive = isTransientNetworkError(null, gdriveRes.status);
          }
        } catch (gdriveErr) {
          lastErrorMessage = gdriveErr?.message || 'Google Drive upload network error';
          shouldRetryDrive = isTransientNetworkError(gdriveErr);
          console.warn(`Google Drive photo upload attempt ${attempt} failed:`, lastErrorMessage);
        }
        if (attempt < 3 && shouldRetryDrive) {
          await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt - 1)));
        } else if (!shouldRetryDrive) {
          break;
        }
      }

      // Strictly Google Drive (/api/upload-photo) only — never fall back to Supabase Storage (Free-Tier Egress Guardrail)
      throw new Error(
        `Photo upload failed (${lastErrorMessage || 'Google Drive upload unavailable'}). Please retry uploading this photo.`
      );
    } catch (err) {
      console.error('Photo upload failed (refusing to store raw base64 in Postgres):', err?.message || err);
      throw err instanceof Error
        ? err
        : new Error('Photo upload failed. Please retry uploading this photo.');
    }
  },

  /**
   * Inspect paperwork photo using Google Gemini Flash OCR service
   * Returns verification flag, document type, DR number, store branch, etc.
   */
  async inspectPaperwork(fileOrBase64, signal) {
    let base64Data = '';
    let mimeType = 'image/jpeg';

    if (typeof fileOrBase64 === 'string') {
      base64Data = fileOrBase64;
      if (fileOrBase64.startsWith('data:image/')) {
        mimeType = fileOrBase64.substring(5, fileOrBase64.indexOf(';'));
      }
    } else if (fileOrBase64 instanceof File || fileOrBase64 instanceof Blob) {
      mimeType = fileOrBase64.type || 'image/jpeg';
      base64Data = await this.fileToBase64(fileOrBase64);
    } else {
      throw new Error('Invalid file or image provided for paperwork inspection.');
    }

    const res = await fetch('/api/v1/ai/inspect-paperwork', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileData: base64Data,
        mimeType
      }),
      signal
    });

    if (!res.ok) {
      const errText = await res.text();
      try {
        return JSON.parse(errText);
      } catch (e) {
        throw new Error(`Paperwork inspection error (${res.status}): ${errText}`);
      }
    }

    return await res.json();
  },

  /**
   * Shared image normalization and OCR dispatch helper for /api/upload-photo?action=...
   */
  async _postImageToUploadAction(actionName, fileOrBase64, errorPrefix, signal) {
    let base64Data = '';
    let mimeType = 'image/jpeg';

    if (typeof fileOrBase64 === 'string') {
      base64Data = fileOrBase64;
      if (fileOrBase64.startsWith('data:image/')) {
        mimeType = fileOrBase64.substring(5, fileOrBase64.indexOf(';'));
      }
    } else if (fileOrBase64 instanceof File || fileOrBase64 instanceof Blob) {
      const compressed = await this.compressImage(fileOrBase64, 1280, 0.8);
      mimeType = compressed.type || fileOrBase64.type || 'image/jpeg';
      base64Data = await this.fileToBase64(compressed);
    } else {
      throw new Error(`Invalid image provided for ${errorPrefix}.`);
    }

    const res = await fetch(`/api/upload-photo?action=${encodeURIComponent(actionName)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: actionName,
        fileData: base64Data,
        mimeType
      }),
      signal
    });

    if (!res.ok) {
      const errText = await res.text();
      try {
        return JSON.parse(errText);
      } catch {
        throw new Error(`${errorPrefix} error (${res.status}): ${errText}`);
      }
    }

    return await res.json();
  },

  /**
   * Inspect Driver's License / ID photo using Gemini Flash OCR via /api/upload-photo?action=inspect-license
   */
  async inspectDriverLicense(fileOrBase64, signal) {
    return this._postImageToUploadAction('inspect-license', fileOrBase64, 'License OCR', signal);
  },

  /**
   * Inspect delivery truck plate photo using Gemini Flash OCR via /api/upload-photo?action=inspect-plate
   */
  async inspectTruckPlate(fileOrBase64, signal) {
    return this._postImageToUploadAction('inspect-plate', fileOrBase64, 'Truck Plate OCR', signal);
  },

  fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = error => reject(error);
      reader.readAsDataURL(file);
    });
  },

  /**
   * Permanently deletes a stored proof image from Google Workspace Drive or Supabase Storage
   */
  async deleteStoredImage(imageUrl) {
    if (!imageUrl || typeof imageUrl !== 'string') return;
    try {
      // 1. Google Drive deletion (via serverless API endpoint)
      const isGdrive = imageUrl.includes('drive.google.com') ||
        imageUrl.includes('googleusercontent.com') ||
        imageUrl.startsWith('RMA_') ||
        imageUrl.endsWith('.webp');

      if (isGdrive) {
        const res = await fetch(`/api/upload-photo?fileUrl=${encodeURIComponent(imageUrl)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileUrl: imageUrl })
        }).catch(e => {
          console.warn('[Google Drive Delete Network Notice]:', e.message);
          return null;
        });

        if (res && res.ok) {
          console.log('[Google Drive] Image deletion confirmed for:', imageUrl);
        }
        return;
      }

      // 2. Supabase Storage deletion ('rma-photos' bucket)
      if (imageUrl.includes('/rma-photos/')) {
        const parts = imageUrl.split('/rma-photos/');
        if (parts[1]) {
          const storagePath = decodeURIComponent(parts[1].split('?')[0]);
          await supabase.storage.from('rma-photos').remove([storagePath]);
          console.log('[Supabase Storage] Image deleted:', storagePath);
        }
      }
    } catch (err) {
      console.warn('Delete stored image exception:', err.message);
    }
  },

  /**
   * Delete multiple stored image URLs and Google Drive folders in batch
   * Supports cleaning up specific file URLs, folder IDs, RMA folders, and Product SKU folders
   */
  async deleteStoredImages(imageUrls, folderIds = [], folderUrls = [], extra = {}) {
    const cleanList = (Array.isArray(imageUrls)
      ? imageUrls.map(u => (typeof u === 'object' && u) ? (u.url || u.previewUrl || u.fileUrl || u.id) : u).filter(u => u && typeof u === 'string')
      : []).filter(u => !u.includes('images.unsplash.com'));
    const cleanFolders = Array.isArray(folderIds) ? folderIds.filter(f => f && typeof f === 'string') : (folderIds ? [folderIds] : []);
    const cleanFolderUrls = Array.isArray(folderUrls) ? folderUrls.filter(u => u && typeof u === 'string') : (folderUrls ? [folderUrls] : []);
    const rmaNumbers = Array.isArray(extra?.rmaNumbers) ? extra.rmaNumbers.filter(Boolean) : (extra?.rmaNumber ? [extra.rmaNumber] : []);
    const skus = Array.isArray(extra?.skus) ? extra.skus.filter(Boolean) : (extra?.sku ? [extra.sku] : []);

    if (cleanList.length === 0 && cleanFolders.length === 0 && cleanFolderUrls.length === 0 && rmaNumbers.length === 0 && skus.length === 0) return;

    // Separate Google Drive vs Supabase Storage
    const gdriveUrls = [];
    const supabasePaths = [];

    cleanList.forEach(url => {
      if (url.includes('/rma-photos/')) {
        const parts = url.split('/rma-photos/');
        if (parts[1]) {
          supabasePaths.push(decodeURIComponent(parts[1].split('?')[0]));
        }
      } else {
        gdriveUrls.push(url);
      }
    });

    const tasks = [];

    // Batch delete Supabase images in 1 call
    if (supabasePaths.length > 0) {
      tasks.push(
        supabase.storage.from('rma-photos').remove(supabasePaths).catch(e => {
          console.warn('[Supabase Batch Delete Notice]:', e.message);
        })
      );
    }

    // Batch delete Google Drive photos & folders via /api/upload-photo (support POST & DELETE)
    // Chunk large purges (e.g. 32+ trashed RMAs) so each serverless call stays well within Vercel's 30s maxDuration.
    if (gdriveUrls.length > 0 || cleanFolders.length > 0 || cleanFolderUrls.length > 0 || rmaNumbers.length > 0 || skus.length > 0) {
      const DRIVE_RMA_CHUNK = 15;
      const DRIVE_URL_CHUNK = 40;
      const needsChunking = rmaNumbers.length > DRIVE_RMA_CHUNK || gdriveUrls.length > DRIVE_URL_CHUNK;

      const sendDriveDeleteBatch = async (payload) => {
        try {
          const res = await fetch('/api/upload-photo?action=delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete', ...payload })
          });
          if (res.ok) {
            const data = await res.json().catch(() => null);
            console.log('[Google Drive Asset Delete Result]:', data);
            if (data?.failed && data.failed.length > 0) {
              console.warn('[Google Drive Delete Incomplete Notice]:', data.failed);
            }
          } else {
            const errText = await res.text().catch(() => '');
            console.warn('[Google Drive Batch Delete Server Error]:', res.status, errText);
          }
        } catch (e) {
          console.warn('[Google Drive Batch Delete Notice]:', e.message);
        }
      };

      if (!needsChunking) {
        tasks.push(sendDriveDeleteBatch({
          fileUrls: gdriveUrls,
          folderIds: cleanFolders,
          folderUrls: cleanFolderUrls,
          rmaNumbers,
          skus
        }));
      } else {
        const batches = [];
        const maxSteps = Math.max(
          Math.ceil(rmaNumbers.length / DRIVE_RMA_CHUNK),
          Math.ceil(gdriveUrls.length / DRIVE_URL_CHUNK),
          1
        );
        for (let i = 0; i < maxSteps; i++) {
          batches.push({
            fileUrls: gdriveUrls.slice(i * DRIVE_URL_CHUNK, (i + 1) * DRIVE_URL_CHUNK),
            folderIds: i === 0 ? cleanFolders : [],
            folderUrls: i === 0 ? cleanFolderUrls : [],
            rmaNumbers: rmaNumbers.slice(i * DRIVE_RMA_CHUNK, (i + 1) * DRIVE_RMA_CHUNK),
            skus: i === 0 ? skus : []
          });
        }
        tasks.push((async () => {
          const CONCURRENCY = 2;
          for (let i = 0; i < batches.length; i += CONCURRENCY) {
            await Promise.allSettled(batches.slice(i, i + CONCURRENCY).map(sendDriveDeleteBatch));
          }
        })());
      }
    }

    await Promise.allSettled(tasks);
  },

  /**
   * Fast Barcode / SKU Lookup:
   * PRIORITY 1: Secure Serverless Proxy (/api/v1/products/lookup)
   *             Works across ANY mobile phone, dock scanner, or incognito browser without requiring client credentials.
   * PRIORITY 2: Direct Supabase Database Fallback (if serverless API is offline or unreachable)
   * PRIORITY 3: Wholesale Verified Catalog Fallback (Group 1 & 2 Products)
   * Returns null if uncatalogued, prompting the user with the unregistered barcode workflow.
   */
  _productLookupCache: new Map(),

  _isPlaceholderSupplier(val) {
    const s = String(val || '').trim().toLowerCase();
    return !s || s === 'pending assignment' || s === 'pending' || s === 'unassigned' || s === 'warehouse' || s === 'n/a';
  },

  _pickRealSupplier(...candidates) {
    for (const cand of candidates) {
      const s = String(cand || '').trim();
      if (s && !this._isPlaceholderSupplier(s)) {
        return s;
      }
    }
    return 'Pending Assignment';
  },

  _normalizeCatalogProduct(rawInput, sourceLabel, fallbackBarcode = null, options = {}) {
    if (!rawInput) return null;
    const raw = applyDefaultVersionToProduct(rawInput);
    const isMock = options.isMock === true;
    const barcodeVal = String(raw.barcode || fallbackBarcode || '').trim();
    const rawSku = String(raw.code || raw.sku || '').trim();
    const cleanSku = (rawSku && rawSku !== barcodeVal && rawSku !== fallbackBarcode) ? rawSku : null;
    const rawBrand = raw.brandName || raw.brand_name || raw.brand || '';
    const pcsMatch = String(rawBrand).match(/\[Pcs\/Cs:(\d+)\]/);
    const cleanBrand = String(rawBrand).replace(/\s*\[Pcs\/Cs:\d+\]/g, '').trim() || null;
    const rawPcs = raw.pieces_per_case ?? raw.piecesPerCase ?? (pcsMatch ? parseInt(pcsMatch[1], 10) : null);
    const numPcs = Number(rawPcs);
    const parsedPcs = Number.isFinite(numPcs) && numPcs > 0 ? numPcs : null;
    const supplierVal = String(
      raw.supplierName || raw.supplier_name || raw.supplier || options.defaultSupplier || 'Pending Assignment'
    ).trim() || 'Pending Assignment';
    const unitVal = String(raw.unitName || raw.unit_name || 'pc').trim() || 'pc';
    const netPrice = isMock ? Number(raw.unit_price || 0) : Number(raw.price || raw.unit_price || 0);
    const priceWithVatVal = isMock
      ? Number(raw.unit_price || 0) * 1.12
      : Number(raw.priceWithVat || raw.price_with_vat || raw.price || 0);

    return {
      id: raw.id,
      barcode: barcodeVal || cleanSku || null,
      code: cleanSku,
      sku: cleanSku,
      name: raw.name || '',
      price: netPrice,
      price_with_vat: priceWithVatVal,
      priceWithVat: priceWithVatVal,
      supplier_name: supplierVal,
      supplierName: supplierVal,
      supplier: supplierVal,
      brand_name: cleanBrand,
      brandName: cleanBrand,
      unit_name: unitVal,
      unitName: unitVal,
      pieces_per_case: parsedPcs,
      piecesPerCase: parsedPcs,
      hasSerialNumbers: Boolean(raw.hasSerialNumbers || raw.has_serial_numbers || raw.requires_serial),
      imageUrl: raw.imageUrl || raw.image_url || null,
      ae_name: raw.ae_name || null,
      ae_email: raw.ae_email || null,
      company: options.company !== undefined ? options.company : (raw.company || null),
      isVerified: options.forceVerified ? true : (raw.isVerified !== false && raw.is_verified !== false),
      sku_versions: Array.isArray(raw.sku_versions) ? raw.sku_versions : [],
      default_version_id: raw.default_version_id || null,
      versions_count: Number(raw.versions_count ?? raw.versionsCount ?? (Array.isArray(raw.sku_versions) ? raw.sku_versions.length : 1)) || 1,
      versionsCount: Number(raw.versionsCount ?? raw.versions_count ?? (Array.isArray(raw.sku_versions) ? raw.sku_versions.length : 1)) || 1,
      barcode_role: raw.barcode_role || 'active',
      replaces_barcode: raw.replaces_barcode || null,
      replaced_by_barcode: raw.replaced_by_barcode || null,
      linkedBarcodes: Array.isArray(raw.linkedBarcodes) ? raw.linkedBarcodes : (Array.isArray(options.linkedBarcodes) ? options.linkedBarcodes : []),
      matchedBy: raw.matchedBy || options.matchedBy || null,
      alternateMatchesCount: Number(raw.alternateMatchesCount ?? options.alternateMatchesCount ?? 0) || 0,
      alternateMatches: Array.isArray(raw.alternateMatches)
        ? raw.alternateMatches
        : (Array.isArray(options.alternateMatches) ? options.alternateMatches : []),
      source: sourceLabel
    };
  },

  _selectBestProductMatch(rows, cleanQuery) {
    const valid = (Array.isArray(rows) ? rows : []).filter(
      (item) => item && !item.name?.startsWith('[DELETED]') && !String(item.barcode || '').startsWith('__CONFIG_')
    );
    if (valid.length === 0) return { primary: null, alternates: [], matchedBy: null };

    const clean = String(cleanQuery || '').trim();
    const cleanLower = clean.toLowerCase();

    const barcodeMatches = valid.filter((r) => String(r.barcode || '').trim() === clean);
    const skuMatches = valid.filter((r) => String(r.code || '').trim().toLowerCase() === cleanLower);

    const matchedBy = barcodeMatches.length > 0 ? 'barcode' : (skuMatches.length > 0 ? 'sku' : 'barcode');
    const pool = barcodeMatches.length > 0 ? barcodeMatches : (skuMatches.length > 0 ? skuMatches : valid);

    const sorted = [...pool].sort((a, b) => {
      const verA = a.is_verified !== false ? 1 : 0;
      const verB = b.is_verified !== false ? 1 : 0;
      if (verA !== verB) return verB - verA;

      const timeA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      const timeB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      if (timeA !== timeB) return timeB - timeA;

      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });

    return {
      primary: sorted[0] || null,
      alternates: sorted.slice(1),
      matchedBy
    };
  },

  /**
   * Safely upsert a product row by unique barcode (or numeric id).
   * - 1 Barcode = 1 Row: saving a new/updated SKU/info for an existing barcode updates that barcode's row
   *   and preserves prior versions in `sku_versions` (Case A).
   * - 1 SKU = Many Barcodes: saving a new barcode with an existing SKU creates a separate row for that barcode (Case B).
   */
  async _upsertProductByPair(rawPayload, { existingId = null, versionMode = 'auto', versionLabel = '', setAsDefault = true, updatedBy = null } = {}) {
    const cleanBarcode = String(rawPayload?.barcode || '').trim();
    if (!cleanBarcode) throw new Error('Product Barcode is required.');
    const cleanCode = rawPayload?.code ? String(rawPayload.code).trim() : null;

    let matchedRow = null;
    if (existingId !== null && existingId !== undefined && /^\d+$/.test(String(existingId).trim())) {
      const { data: byId } = await supabase
        .from('products')
        .select(PRODUCTS_LIGHT_SELECT_COLUMNS)
        .eq('id', Number(existingId))
        .limit(1);
      if (byId && byId.length > 0) matchedRow = byId[0];
    }

    if (!matchedRow) {
      const { data: byBarcode } = await supabase
        .from('products')
        .select(PRODUCTS_LIGHT_SELECT_COLUMNS)
        .eq('barcode', cleanBarcode)
        .limit(1);
      if (byBarcode && byBarcode.length > 0) matchedRow = byBarcode[0];
    }

    const versionMerged = mergeProductVersionOnSave(
      matchedRow,
      {
        ...rawPayload,
        code: cleanCode
      },
      {
        mode: versionMode,
        setAsDefault,
        label: versionLabel,
        updatedBy: updatedBy || authService.getCurrentUser()?.name || authService.getCurrentUser()?.email || null
      }
    );

    const rowPayload = {
      ...rawPayload,
      ...versionMerged.topLevelDbFields,
      barcode: cleanBarcode,
      sku_versions: versionMerged.sku_versions,
      default_version_id: versionMerged.default_version_id,
      updated_at: new Date().toISOString()
    };
    delete rowPayload.is_default_for_barcode;
    delete rowPayload.is_default_for_sku;

    const executeWrite = async (payloadToWrite) => {
      if (matchedRow?.id) {
        return await supabase
          .from('products')
          .update(payloadToWrite)
          .eq('id', matchedRow.id)
          .select()
          .single();
      }
      return await supabase
        .from('products')
        .insert([payloadToWrite])
        .select()
        .single();
    };

    let { data, error } = await executeWrite(rowPayload);

    // Strip unknown columns defensively and retry (supports pre-migration DB gracefully)
    for (let attempt = 0; attempt < 6 && error; attempt++) {
      const errMsg = String(error?.message || '');
      const colMatch = errMsg.match(/Could not find the '([^']+)' column/i) || errMsg.match(/column products\.([a-zA-Z0-9_]+) does not exist/i);
      if (colMatch && colMatch[1] && colMatch[1] in rowPayload) {
        delete rowPayload[colMatch[1]];
        const retry = await executeWrite(rowPayload);
        data = retry.data;
        error = retry.error;
      } else {
        break;
      }
    }

    return { data, error };
  },

  /**
   * Synchronize reciprocal Old <-> New barcode lineage links on sibling rows (Case B).
   * Non-blocking and gracefully strips unknown columns if DB migration is pending.
   */
  async _syncReciprocalBarcodeLink(currentBarcode, { barcodeRole, replacesBarcode, replacedByBarcode } = {}) {
    const cleanCurrent = String(currentBarcode || '').trim();
    const cleanReplaces = String(replacesBarcode || '').trim();
    const cleanReplacedBy = String(replacedByBarcode || '').trim();
    if (!cleanCurrent) return;

    const safeUpdateByBarcode = async (targetBarcode, patch) => {
      if (!targetBarcode || targetBarcode === cleanCurrent) return;
      const body = { ...patch, updated_at: new Date().toISOString() };
      let { error } = await supabase.from('products').update(body).eq('barcode', targetBarcode);
      for (let attempt = 0; attempt < 4 && error; attempt++) {
        const errMsg = String(error?.message || '');
        const colMatch = errMsg.match(/Could not find the '([^']+)' column/i) || errMsg.match(/column products\.([a-zA-Z0-9_]+) does not exist/i);
        if (colMatch && colMatch[1] && colMatch[1] in body) {
          delete body[colMatch[1]];
          if (Object.keys(body).length <= 1) return;
          const retry = await supabase.from('products').update(body).eq('barcode', targetBarcode);
          error = retry.error;
        } else {
          break;
        }
      }
    };

    try {
      if (cleanReplaces && (barcodeRole === 'new' || !barcodeRole || barcodeRole === 'active')) {
        await safeUpdateByBarcode(cleanReplaces, {
          barcode_role: 'old',
          replaced_by_barcode: cleanCurrent
        });
      }
      if (cleanReplacedBy && barcodeRole === 'old') {
        await safeUpdateByBarcode(cleanReplacedBy, {
          barcode_role: 'new',
          replaces_barcode: cleanCurrent
        });
      }
    } catch (err) {
      console.warn('Non-blocking reciprocal barcode link sync notice:', err?.message || err);
    }
  },

  _createAbortError() {
    const err = new Error('Barcode lookup aborted');
    err.name = 'AbortError';
    return err;
  },

  _sleepAbortable(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(this._createAbortError());
        return;
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(this._createAbortError());
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  },

  _findMockCatalogProduct(clean) {
    const mockItem = INITIAL_PRODUCTS.find((p) =>
      p.barcode === clean ||
      (p.sku && p.sku.toLowerCase() === clean.toLowerCase())
    );
    if (!mockItem) return null;
    const isBonitaOrPingcon = (
      (mockItem.brand && mockItem.brand.toLowerCase().includes('bonita')) ||
      (mockItem.group && mockItem.group.toLowerCase().includes('pingcon'))
    );
    return this._normalizeCatalogProduct(mockItem, 'Wholesale Verified Catalog', clean, {
      isMock: true,
      defaultSupplier: 'Savemore',
      company: isBonitaOrPingcon ? 'Pingcon / Bonita' : 'A2Z2GO / Keysys',
      forceVerified: true
    });
  },

  /**
   * Structured Barcode / SKU Lookup that distinguishes:
   * - `{ status: 'found', product, source }`
   * - `{ status: 'not_found', product: null }` (ONLY when confirmed unregistered)
   * - `{ status: 'error', product: null, retryable: true, error }` (network/timeout/5xx/503)
   * Throws AbortError when cancelled via `signal`. Never caches negative or failed lookups.
   */
  async lookupProduct(barcodeOrQuery, { signal, proxyTimeoutMs = 6000, retryDelayMs = 350 } = {}) {
    const clean = String(barcodeOrQuery || '').trim();
    if (!clean || /^(RMA-|MANIFEST|NO-?LABEL-)/i.test(clean)) {
      return { status: 'not_found', product: null };
    }

    if (signal?.aborted) {
      throw this._createAbortError();
    }

    // Fast-path: return cached positive lookup hit instantly
    if (this._productLookupCache && this._productLookupCache.has(clean)) {
      const cached = this._productLookupCache.get(clean);
      if (cached) {
        return { status: 'found', product: cached, source: cached.source || 'cache', fromCache: true };
      }
      this._productLookupCache.delete(clean);
    }

    const fetchProxyOnce = async () => {
      const controller = new AbortController();
      let timedOut = false;
      const onExternalAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) throw this._createAbortError();
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, proxyTimeoutMs);

      try {
        const res = await fetch(`/api/v1/products/lookup?barcode=${encodeURIComponent(clean)}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal
        });
        return { res, timedOut: false };
      } catch (err) {
        if (signal?.aborted) throw this._createAbortError();
        if (timedOut) {
          const timeoutErr = new Error('Catalog lookup request timed out');
          timeoutErr.code = 'LOOKUP_TIMEOUT';
          timeoutErr.retryable = true;
          throw timeoutErr;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
      }
    };

    let lastProxyError = null;

    // 1. SECURE SERVERLESS PROXY LOOKUP (/api/v1/products/lookup) with 1 automatic short-backoff retry
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { res } = await fetchProxyOnce();
        if (res && res.ok) {
          const json = await res.json();
          if (json?.success && json?.found && json?.product) {
            const p = json.product;
            const sourceLabel = json.source === 'database'
              ? 'Supabase Database (Yours)'
              : (json.source === 'erply_api' ? 'ERPLY POS/ERP Catalog (Live API)' : 'Wholesale Master Catalog');
            const rawAlternates = Array.isArray(json.alternateMatches)
              ? json.alternateMatches
              : (Array.isArray(p.alternateMatches) ? p.alternateMatches : []);
            const normalizedAlternates = rawAlternates.map((alt) => this._normalizeCatalogProduct(alt, sourceLabel, clean));
            const matchedProd = this._normalizeCatalogProduct(p, sourceLabel, clean, {
              matchedBy: json.matchedBy || p.matchedBy || null,
              alternateMatchesCount: json.alternateMatchesCount ?? normalizedAlternates.length,
              alternateMatches: normalizedAlternates
            });
            if (this._productLookupCache && matchedProd) {
              this._productLookupCache.set(clean, matchedProd);
            }
            return { status: 'found', product: matchedProd, source: json.source || sourceLabel };
          }
          if (json?.success && json?.found === false) {
            const mockProd = this._findMockCatalogProduct(clean);
            if (mockProd) {
              return { status: 'found', product: mockProd, source: 'verified_catalog' };
            }
            return {
              status: 'not_found',
              product: null,
              previousPendingReport: json.previousPendingReport || null
            };
          }
          lastProxyError = json?.message || 'Unexpected response from catalog lookup';
        } else {
          const status = res?.status || 0;
          let bodyMsg = '';
          try {
            const errJson = await res.json();
            bodyMsg = errJson?.message || errJson?.error || '';
          } catch { }
          lastProxyError = bodyMsg || `Catalog lookup HTTP ${status}`;
          const isRetryableStatus = status === 429 || status >= 500 || status === 0;
          if (!isRetryableStatus) {
            break;
          }
        }
      } catch (apiErr) {
        if (apiErr?.name === 'AbortError' && signal?.aborted) {
          throw apiErr;
        }
        lastProxyError = apiErr?.message || 'Network error reaching catalog lookup';
        console.warn(`Server lookup proxy attempt ${attempt} failed:`, lastProxyError);
      }

      if (attempt < 2) {
        await this._sleepAbortable(retryDelayMs, signal);
      }
    }

    if (signal?.aborted) {
      throw this._createAbortError();
    }

    // 2. Parallel client-side fallback (Direct Supabase Saved Products + Coworker Live Catalog API)
    const runDirectSupabaseFallback = async () => {
      let timerId = null;
      try {
        const queryWork = Promise.all([
          supabase
            .from('products')
            .select(PRODUCTS_LIGHT_SELECT_COLUMNS)
            .eq('barcode', clean)
            .limit(50),
          supabase
            .from('products')
            .select(PRODUCTS_LIGHT_SELECT_COLUMNS)
            .ilike('code', clean)
            .limit(50)
        ]);
        const timeoutPromise = new Promise((_, reject) => {
          timerId = setTimeout(() => reject(new Error('Supabase fallback lookup timed out')), 3000);
        });
        const [byBarcodeRes, byCodeRes] = await Promise.race([queryWork, timeoutPromise]);
        if (byBarcodeRes?.error || byCodeRes?.error) {
          const err = byBarcodeRes?.error || byCodeRes?.error;
          return { healthy: false, product: null, error: err?.message || 'Supabase fallback error' };
        }
        const merged = [];
        const seen = new Set();
        for (const row of [...(byBarcodeRes?.data || []), ...(byCodeRes?.data || [])]) {
          if (!row) continue;
          const k = row.id != null ? `id:${row.id}` : `${row.barcode}::${row.code}`;
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(row);
          }
        }
        if (merged.length > 0) {
          const { primary, alternates, matchedBy } = this._selectBestProductMatch(merged, clean);
          if (primary) {
            const normalizedAlternates = alternates.map((alt) =>
              this._normalizeCatalogProduct(alt, 'Supabase Database (Yours)', clean)
            );
            const normalizedPrimary = this._normalizeCatalogProduct(primary, 'Supabase Database (Yours)', clean, {
              matchedBy,
              alternateMatchesCount: normalizedAlternates.length,
              alternateMatches: normalizedAlternates
            });
            return { healthy: true, product: normalizedPrimary, error: null };
          }
        }
        return { healthy: true, product: null, error: null };
      } catch (e) {
        return { healthy: false, product: null, error: e?.message || 'Supabase lookup exception' };
      } finally {
        if (timerId) clearTimeout(timerId);
      }
    };

    const runDirectErplyFallback = async () => {
      try {
        const liveProduct = await purchaseOrdersApi.findProductByBarcode(clean, {
          signal,
          throwOnError: true,
          totalTimeoutMs: 3000
        });
        if (liveProduct) {
          const normalizedLive = this._normalizeCatalogProduct(
            liveProduct,
            'ERPLY POS/ERP Catalog (Live API)',
            clean,
            { forceVerified: true }
          );
          return { healthy: true, product: normalizedLive, error: null };
        }
        return { healthy: true, product: null, error: null };
      } catch (poErr) {
        if (poErr?.name === 'AbortError' && signal?.aborted) {
          throw poErr;
        }
        return { healthy: false, product: null, error: poErr?.message || 'Live catalog API unavailable' };
      }
    };

    const [supaRes, erplyRes] = await Promise.all([
      runDirectSupabaseFallback(),
      runDirectErplyFallback()
    ]);

    if (signal?.aborted) {
      throw this._createAbortError();
    }

    // Priority 1: Saved Products (Supabase)
    if (supaRes.product) {
      if (this._productLookupCache) {
        this._productLookupCache.set(clean, supaRes.product);
      }
      return { status: 'found', product: supaRes.product, source: 'database' };
    }

    // Priority 2: Coworker Live Catalog API (erply_products)
    if (erplyRes.product) {
      if (this._productLookupCache) {
        this._productLookupCache.set(clean, erplyRes.product);
      }
      if (supaRes.healthy) {
        try {
          this._upsertProductByPair({
            barcode: erplyRes.product.barcode || clean,
            code: erplyRes.product.code,
            name: erplyRes.product.name,
            supplier_name: erplyRes.product.supplier_name,
            price: erplyRes.product.price,
            price_with_vat: erplyRes.product.price_with_vat,
            brand_name: erplyRes.product.brand_name,
            unit_name: erplyRes.product.unit_name,
            is_verified: true
          }).catch(() => { });
        } catch (cErr) { }
      }
      return { status: 'found', product: erplyRes.product, source: 'erply_api' };
    }

    // Priority 3: Wholesale Verified Catalog Fallback (INITIAL_PRODUCTS)
    const mockProd = this._findMockCatalogProduct(clean);
    if (mockProd) {
      return { status: 'found', product: mockProd, source: 'verified_catalog' };
    }

    // Only report confirmed unregistered if BOTH Saved Products and Live Catalog API responded cleanly
    if (supaRes.healthy && erplyRes.healthy) {
      const previousPendingReport = await this._findPreviousPendingDescription(clean);
      return { status: 'not_found', product: null, previousPendingReport };
    }

    return {
      status: 'error',
      product: null,
      retryable: true,
      error: lastProxyError || supaRes.error || erplyRes.error || 'Could not reach product catalog. Please retry.'
    };
  },

  async _findPreviousPendingDescription(cleanBarcode) {
    if (!cleanBarcode) return null;
    try {
      const { data } = await withTimeout(
        supabase
          .from('rma_reports')
          .select('name, unit_name, status, rma_number, notes, ai_document_metadata, created_at')
          .eq('barcode', cleanBarcode)
          .not('status', 'eq', 'deleted')
          .order('created_at', { ascending: false })
          .limit(10),
        1200,
        'Previous pending barcode lookup'
      );
      const rows = Array.isArray(data) ? data : [];
      for (const row of rows) {
        if (!row || isTrashedRecord(row) || isTestRecord(row)) continue;
        const rawName = String(row.name || '').trim();
        const lower = rawName.toLowerCase();
        if (
          !rawName ||
          lower === String(cleanBarcode).trim().toLowerCase() ||
          lower.startsWith('unidentified') ||
          lower.startsWith('unknown item') ||
          lower.startsWith('awaiting') ||
          lower.startsWith('[deleted]') ||
          lower === 'n/a' ||
          lower === 'unknown'
        ) {
          continue;
        }
        return {
          name: rawName,
          unit_name: row.unit_name ? String(row.unit_name).trim() : null
        };
      }
      return null;
    } catch {
      return null;
    }
  },

  async findProduct(barcodeOrQuery, options = {}) {
    const result = await this.lookupProduct(barcodeOrQuery, options);
    if (result.status === 'found') {
      return result.product;
    }
    if (result.status === 'not_found') {
      return null;
    }
    const err = new Error(result.error || 'Product catalog lookup is temporarily unavailable.');
    err.code = 'LOOKUP_UNAVAILABLE';
    err.retryable = true;
    throw err;
  },

  /**
   * COMPREHENSIVE MULTI-PRODUCT SEARCH:
   * Searches BOTH:
   * 1. Secure Serverless Proxy Search (/api/v1/products/lookup?search=...)
   * 2. purchaseOrdersApi.searchProducts fallback if server proxy returns empty
   * 3. Supabase 'products' table fallback
   * 4. Enterprise Wholesale Catalog fallback
   * Returns ALL matching products up to limit.
   */
  async searchAllProducts(query, limit = 50, { signal } = {}) {
    const clean = String(query || '').trim();
    if (!clean) return [];
    if (signal?.aborted) {
      const abortErr = new Error('Search aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const results = [];
    const seenKeys = new Set();
    const cleanLower = clean.toLowerCase();
    let proxySucceeded = false;

    // 1. Secure Serverless Multi-Catalog Search (/api/v1/products/lookup?search=...)
    //    Already searches Supabase Saved Products + Coworker ERPLY API + Verified Catalog in parallel.
    try {
      const res = await fetch(`/api/v1/products/lookup?search=${encodeURIComponent(clean)}&limit=${limit}`, { signal });
      if (res && res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.products)) {
          proxySucceeded = true;
          for (const item of json.products) {
            const key = `${String(item.barcode || '').trim().toLowerCase()}::${String(item.code || item.sku || '').trim().toLowerCase()}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push(this._normalizeCatalogProduct(item, item.source || 'Server Catalog API'));
            }
          }
        }
      }
    } catch (apiErr) {
      if (apiErr?.name === 'AbortError' || signal?.aborted) throw apiErr;
      console.warn('Server search proxy notice:', apiErr.message);
    }

    if (signal?.aborted) {
      const abortErr = new Error('Search aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    // 2. Client-side fallbacks ONLY when the server proxy was unreachable / non-OK
    if (!proxySucceeded) {
      try {
        const erplyItems = await purchaseOrdersApi.searchProducts(clean, limit, { signal });
        if (Array.isArray(erplyItems)) {
          for (const item of erplyItems) {
            const key = `${String(item.barcode || '').trim().toLowerCase()}::${String(item.code || item.sku || '').trim().toLowerCase()}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push(this._normalizeCatalogProduct(item, item.source || 'erply_api', null, { forceVerified: true }));
            }
          }
        }
      } catch (poErr) {
        if (poErr?.name === 'AbortError' || signal?.aborted) throw poErr;
        console.warn('purchaseOrdersApi search fallback notice:', poErr?.message || poErr);
      }

      try {
        const { data: supaItems, error } = await supabase
          .from('products')
          .select(PRODUCTS_LIGHT_SELECT_COLUMNS)
          .or(`name.ilike.%${clean}%,barcode.ilike.%${clean}%,code.ilike.%${clean}%`)
          .order('is_verified', { ascending: false })
          .limit(limit);

        if (!error && supaItems && Array.isArray(supaItems)) {
          for (const item of supaItems) {
            if (item.name?.startsWith('[DELETED]') || item.barcode?.startsWith('__CONFIG_')) continue;
            const key = `${String(item.barcode || '').trim().toLowerCase()}::${String(item.code || '').trim().toLowerCase()}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push(this._normalizeCatalogProduct(item, 'Supabase Database (Custom)'));
            }
          }
        }
      } catch (e) {
        if (e?.name === 'AbortError' || signal?.aborted) throw e;
        console.warn('Supabase product search warning:', e);
      }

      // Wholesale Verified Catalog Fallback (INITIAL_PRODUCTS)
      for (const mock of INITIAL_PRODUCTS) {
        const matchText = `${mock.name} ${mock.brand || ''} ${mock.category || ''} ${mock.sku || ''} ${mock.barcode || ''}`.toLowerCase();
        if (matchText.includes(cleanLower)) {
          const key = `${String(mock.barcode || '').trim().toLowerCase()}::${String(mock.sku || '').trim().toLowerCase()}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            results.push(this._normalizeCatalogProduct(mock, 'Wholesale Verified Catalog', null, {
              isMock: true,
              defaultSupplier: 'Savemore',
              forceVerified: true
            }));
          }
        }
      }
    }

    return results;
  },

  /**
   * FETCH VERIFIED SAVED PRODUCTS FROM SUPABASE DATABASE (lightweight explicit columns + bounded limit/pagination)
   */
  async getSavedProducts(options = {}) {
    const forceRefresh = Boolean(options?.forceRefresh);
    const limit = Math.min(Math.max(Number(options?.limit) || 2500, 1), 5000);
    const offset = Math.max(Number(options?.offset) || 0, 0);
    const useCache = offset === 0 && !options?.limit;
    const now = Date.now();
    if (useCache && !forceRefresh && Array.isArray(this._savedProductsCache) && now - (this._savedProductsCacheAt || 0) < 300_000) {
      return this._savedProductsCache;
    }
    try {
      const runQuery = (columns) => {
        let q = supabase
          .from('products')
          .select(columns)
          .eq('is_verified', true)
          .not('name', 'like', '[DELETED]%')
          .order('updated_at', { ascending: false });
        return offset > 0 ? q.range(offset, offset + limit - 1) : q.limit(limit);
      };

      let { data, error } = await runQuery(PRODUCTS_LIGHT_SELECT_COLUMNS);
      if (error && /column|does not exist/i.test(String(error.message || ''))) {
        const retry = await runQuery(PRODUCTS_BASE_SELECT_COLUMNS);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        console.warn('Error fetching saved products from Supabase:', error.message);
        return this._savedProductsCache || [];
      }
      const mapped = (data || []).map(rawProd => {
        const p = applyDefaultVersionToProduct(rawProd);
        const brand = p.brand_name || '';
        const pcsMatch = brand.match(/\[Pcs\/Cs:(\d+)\]/i);
        const pieces = pcsMatch ? parseInt(pcsMatch[1], 10) : (p.pieces_per_case || null);
        const cleanBrand = brand.replace(/\[Pcs\/Cs:\d+\]/gi, '').trim() || null;
        return {
          ...p,
          image_url: sanitizeRemoteImageUrl(p.image_url),
          pieces_per_case: pieces,
          piecesPerCase: pieces,
          brand_name: cleanBrand
        };
      });
      if (useCache) {
        this._savedProductsCache = mapped;
        this._savedProductsCacheAt = Date.now();
      }
      return mapped;
    } catch (e) {
      console.warn('Saved products fetch exception:', e);
      return this._savedProductsCache || [];
    }
  },

  async getProducts() {
    return this.getSavedProducts();
  },

  /**
   * Check if an SKU / Item Code already exists in products database (Deduplication removed: 1 SKU can have multiple barcodes)
   */
  async checkSkuUnique(code, excludeId = null, excludeBarcode = null) {
    return { isUnique: true };
  },

  /**
   * Check if a Product Name already exists in products database (Deduplication removed)
   */
  async checkNameUnique(name, excludeId = null, excludeBarcode = null) {
    return { isUnique: true };
  },

  /**
   * ADMIN ACTION: Add or update a product in the saved catalog.
   * - Unique Barcode (1 Barcode = 1 Row): saving an existing barcode updates that row (no duplicate row).
   * - Shared SKU (1 SKU = Many Barcodes): saving a new barcode with the same SKU creates a separate row.
   */
  async createProduct({
    barcode,
    code,
    name,
    supplierName,
    price,
    priceWithVat,
    brandName,
    unitName,
    pieces_per_case,
    piecesPerCase,
    imageUrl,
    aeName,
    aeEmail,
    company,
    versionMode = 'auto',
    versionLabel = '',
    setAsDefault = true,
    barcodeRole,
    replacesBarcode,
    replacedByBarcode
  }) {
    const cleanBarcode = String(barcode || '').trim();
    if (!cleanBarcode) throw new Error('Product Barcode is required.');
    if (!name || !name.trim()) throw new Error('Product Name is required.');

    const resolvedPcs = (pieces_per_case !== undefined && pieces_per_case !== null) ? pieces_per_case : piecesPerCase;
    let resolvedBrand = brandName ? brandName.trim() : null;
    if (resolvedPcs && Number(resolvedPcs) > 0) {
      resolvedBrand = resolvedBrand ? `${resolvedBrand} [Pcs/Cs:${resolvedPcs}]` : `[Pcs/Cs:${resolvedPcs}]`;
    }

    const cleanRole = ['active', 'new', 'old'].includes(String(barcodeRole || '').trim().toLowerCase())
      ? String(barcodeRole).trim().toLowerCase()
      : (replacesBarcode ? 'new' : 'active');
    const cleanReplaces = replacesBarcode ? String(replacesBarcode).trim() : null;
    const cleanReplacedBy = replacedByBarcode ? String(replacedByBarcode).trim() : null;

    const newProd = {
      barcode: cleanBarcode,
      code: code ? code.trim() : null,
      name: name.trim(),
      supplier_name: supplierName ? supplierName.trim() : 'Pending Assignment',
      price: Number(price || 0),
      price_with_vat: Number(priceWithVat || price || 0),
      brand_name: resolvedBrand,
      unit_name: unitName ? unitName.trim() : 'pc',
      image_url: sanitizeRemoteImageUrl(imageUrl),
      ae_name: aeName ? aeName.trim() : null,
      ae_email: aeEmail ? aeEmail.trim() : null,
      company: company ? company.trim() : null,
      barcode_role: cleanRole,
      replaces_barcode: cleanReplaces,
      replaced_by_barcode: cleanReplacedBy,
      is_verified: true
    };

    const { data: savedData, error: saveError } = await this._upsertProductByPair(newProd, {
      versionMode,
      versionLabel,
      setAsDefault
    });

    if (saveError || !savedData) {
      throw new Error(`Failed to save product: ${saveError?.message || 'Database insert failed'}`);
    }

    if (cleanReplaces || cleanReplacedBy) {
      await this._syncReciprocalBarcodeLink(cleanBarcode, {
        barcodeRole: cleanRole,
        replacesBarcode: cleanReplaces,
        replacedByBarcode: cleanReplacedBy
      });
    }

    const enrichedProduct = applyDefaultVersionToProduct({
      ...savedData,
      pieces_per_case: resolvedPcs ? Number(resolvedPcs) : null,
      piecesPerCase: resolvedPcs ? Number(resolvedPcs) : null
    });

    if (this._productLookupCache) this._productLookupCache.clear();
    this.notifyChange('product-created', { barcode: cleanBarcode, code: newProd.code, product: enrichedProduct });
    return { success: true, product: enrichedProduct };
  },

  /**
   * ADMIN ACTION: Edit an existing product record (matched strictly by numeric ID when available)
   * Preserves historical SKU/price/description versions on the same barcode row (Case A)
   * and updates Old/New barcode transition links when specified (Case B).
   */
  async updateProduct(id, {
    barcode,
    code,
    name,
    supplierName,
    price,
    priceWithVat,
    brandName,
    unitName,
    pieces_per_case,
    piecesPerCase,
    imageUrl,
    aeName,
    aeEmail,
    company,
    versionMode = 'auto',
    versionLabel = '',
    setAsDefault = true,
    barcodeRole,
    replacesBarcode,
    replacedByBarcode
  }) {
    if (!id && !barcode) throw new Error('Product identifier required for update.');

    const resolvedPcs = (pieces_per_case !== undefined && pieces_per_case !== null) ? pieces_per_case : piecesPerCase;
    const isNumericId = id !== undefined && id !== null && (typeof id === 'number' || (/^\d+$/.test(String(id).trim()) && !String(id).startsWith('prod_')));
    const cleanBarcode = String(barcode || '').trim();
    const cleanCode = code !== undefined ? (code ? code.trim() : null) : undefined;

    // Prevent changing barcode onto a barcode already owned by a different catalog row
    if (isNumericId && cleanBarcode) {
      const { data: conflictRows } = await supabase
        .from('products')
        .select('id, name, code')
        .eq('barcode', cleanBarcode)
        .neq('id', Number(id))
        .limit(1);
      if (conflictRows && conflictRows.length > 0) {
        const conflict = conflictRows[0];
        throw new Error(`Barcode ${cleanBarcode} is already registered to "${conflict.name || 'another product'}"${conflict.code ? ` (SKU: ${conflict.code})` : ''}. Each barcode must have a single catalog row.`);
      }
    }

    // Fetch existing row BEFORE resolving brand/pcs so omitted brandName preserves existing clean brand
    let existingRow = null;
    try {
      let existingQ = supabase.from('products').select(PRODUCTS_LIGHT_SELECT_COLUMNS).limit(1);
      if (isNumericId) existingQ = existingQ.eq('id', Number(id));
      else if (cleanBarcode) existingQ = existingQ.eq('barcode', cleanBarcode);
      const { data: existingRows } = await existingQ;
      if (existingRows && existingRows.length > 0) existingRow = existingRows[0];
    } catch (e) { }

    const existingBrandInfo = extractCleanBrandAndPcs(existingRow?.brand_name);
    const effectiveCleanBrand = brandName !== undefined
      ? (brandName ? String(brandName).replace(/\[Pcs\/Cs:\d+\]/gi, '').trim() || null : null)
      : existingBrandInfo.cleanBrand;
    const effectivePcs = resolvedPcs !== undefined
      ? (resolvedPcs && Number(resolvedPcs) > 0 ? Number(resolvedPcs) : null)
      : existingBrandInfo.piecesPerCase;
    const resolvedBrand = (brandName !== undefined || resolvedPcs !== undefined)
      ? encodeBrandWithPcs(effectiveCleanBrand, effectivePcs)
      : existingRow?.brand_name;

    const incomingFields = {
      name: name ? name.trim() : existingRow?.name,
      code: cleanCode !== undefined ? cleanCode : existingRow?.code,
      supplier_name: supplierName !== undefined
        ? (String(supplierName || '').trim() || 'Pending Assignment')
        : existingRow?.supplier_name,
      price: price !== undefined ? Number(price || 0) : existingRow?.price,
      price_with_vat: priceWithVat !== undefined ? Number(priceWithVat || price || 0) : existingRow?.price_with_vat,
      brand_name: resolvedBrand !== undefined ? resolvedBrand : existingRow?.brand_name,
      unit_name: unitName ? unitName.trim() : existingRow?.unit_name,
      pieces_per_case: resolvedPcs !== undefined ? (resolvedPcs ? Number(resolvedPcs) : null) : undefined,
      image_url: imageUrl !== undefined ? sanitizeRemoteImageUrl(imageUrl) : sanitizeRemoteImageUrl(existingRow?.image_url),
      ae_name: aeName !== undefined ? (aeName ? aeName.trim() : null) : existingRow?.ae_name,
      ae_email: aeEmail !== undefined ? (aeEmail ? aeEmail.trim() : null) : existingRow?.ae_email,
      company: company !== undefined ? (company ? company.trim() : null) : existingRow?.company
    };

    const versionMerged = mergeProductVersionOnSave(existingRow, incomingFields, {
      mode: versionMode,
      setAsDefault,
      label: versionLabel,
      updatedBy: authService.getCurrentUser()?.name || authService.getCurrentUser()?.email || null
    });

    const cleanRole = barcodeRole !== undefined
      ? (['active', 'new', 'old'].includes(String(barcodeRole || '').trim().toLowerCase()) ? String(barcodeRole).trim().toLowerCase() : 'active')
      : undefined;
    const cleanReplaces = replacesBarcode !== undefined ? (replacesBarcode ? String(replacesBarcode).trim() : null) : undefined;
    const cleanReplacedBy = replacedByBarcode !== undefined ? (replacedByBarcode ? String(replacedByBarcode).trim() : null) : undefined;

    const updates = {
      barcode: isNumericId && cleanBarcode ? cleanBarcode : undefined,
      ...versionMerged.topLevelDbFields,
      sku_versions: versionMerged.sku_versions,
      default_version_id: versionMerged.default_version_id,
      barcode_role: cleanRole,
      replaces_barcode: cleanReplaces,
      replaced_by_barcode: cleanReplacedBy,
      is_verified: true,
      updated_at: new Date().toISOString()
    };

    // Remove undefined values
    Object.keys(updates).forEach(key => updates[key] === undefined && delete updates[key]);

    let query = supabase.from('products').update(updates);
    if (isNumericId) {
      query = query.eq('id', Number(id));
    } else if (cleanBarcode) {
      query = query.eq('barcode', cleanBarcode);
    } else {
      throw new Error('Valid numeric product ID or barcode required for update.');
    }

    let { data, error } = await query.select();

    for (let attempt = 0; attempt < 6 && error; attempt++) {
      const errMsg = String(error?.message || '');
      const colMatch = errMsg.match(/Could not find the '([^']+)' column/i) || errMsg.match(/column products\.([a-zA-Z0-9_]+) does not exist/i);
      if (colMatch && colMatch[1] && colMatch[1] in updates) {
        delete updates[colMatch[1]];
        let retryQuery = supabase.from('products').update(updates);
        if (isNumericId) retryQuery = retryQuery.eq('id', Number(id));
        else if (cleanBarcode) retryQuery = retryQuery.eq('barcode', cleanBarcode);
        const retryRes = await retryQuery.select();
        data = retryRes.data;
        error = retryRes.error;
      } else {
        break;
      }
    }

    if (error) throw new Error(`Failed to update product: ${error.message}`);

    // If update returned 0 rows because product wasn't in table yet, create via createProduct
    if ((!data || data.length === 0) && cleanBarcode) {
      return await this.createProduct({
        barcode: cleanBarcode,
        code,
        name,
        supplierName,
        price,
        priceWithVat,
        brandName: resolvedBrand,
        unitName,
        pieces_per_case: resolvedPcs,
        imageUrl,
        aeName,
        aeEmail,
        company,
        versionMode,
        versionLabel,
        setAsDefault,
        barcodeRole,
        replacesBarcode,
        replacedByBarcode
      });
    }

    const effectiveBarcode = cleanBarcode || data?.[0]?.barcode || existingRow?.barcode;
    if (effectiveBarcode && (cleanReplaces || cleanReplacedBy)) {
      await this._syncReciprocalBarcodeLink(effectiveBarcode, {
        barcodeRole: cleanRole || data?.[0]?.barcode_role || 'active',
        replacesBarcode: cleanReplaces,
        replacedByBarcode: cleanReplacedBy
      });
    }

    const updatedProd = data?.[0] ? applyDefaultVersionToProduct({
      ...data[0],
      pieces_per_case: resolvedPcs ? Number(resolvedPcs) : (data[0].pieces_per_case ?? null),
      piecesPerCase: resolvedPcs ? Number(resolvedPcs) : (data[0].pieces_per_case ?? null)
    }) : null;

    if (this._productLookupCache) this._productLookupCache.clear();
    this.notifyChange('product-updated', { id, barcode: effectiveBarcode, code: cleanCode, updates });
    return { success: true, product: updatedProd };
  },

  /**
   * ADMIN ACTION (Case A): Switch the active Default SKU/info version on a barcode row.
   * Synchronizes top-level columns so future barcode scans automatically prefill the chosen Default.
   */
  async setDefaultProductVersion(productId, targetVersionId) {
    if (!productId || !targetVersionId) {
      throw new Error('Product ID and target version ID are required.');
    }
    const { data: rows, error: fetchErr } = await supabase
      .from('products')
      .select('*')
      .eq('id', Number(productId))
      .limit(1);
    if (fetchErr || !rows || rows.length === 0) {
      throw new Error(`Product #${productId} not found.`);
    }

    const switched = switchDefaultProductVersion(rows[0], targetVersionId, {
      updatedBy: authService.getCurrentUser()?.name || authService.getCurrentUser()?.email || null
    });

    const updates = {
      ...switched.topLevelDbFields,
      sku_versions: switched.sku_versions,
      default_version_id: switched.default_version_id,
      updated_at: new Date().toISOString()
    };

    let { data, error } = await supabase
      .from('products')
      .update(updates)
      .eq('id', Number(productId))
      .select()
      .single();

    for (let attempt = 0; attempt < 4 && error; attempt++) {
      const errMsg = String(error?.message || '');
      const colMatch = errMsg.match(/Could not find the '([^']+)' column/i) || errMsg.match(/column products\.([a-zA-Z0-9_]+) does not exist/i);
      if (colMatch && colMatch[1] && colMatch[1] in updates) {
        delete updates[colMatch[1]];
        const retry = await supabase.from('products').update(updates).eq('id', Number(productId)).select().single();
        data = retry.data;
        error = retry.error;
      } else {
        break;
      }
    }

    if (error) throw new Error(`Failed to switch default version: ${error.message}`);

    const updatedProd = applyDefaultVersionToProduct(data);
    if (this._productLookupCache) this._productLookupCache.clear();
    this.notifyChange('product-updated', { id: productId, barcode: updatedProd?.barcode, defaultVersionId: targetVersionId });
    return { success: true, product: updatedProd };
  },

  /**
   * ADMIN ACTION (Case A): Delete a non-default historical version from a barcode row.
   */
  async deleteProductVersion(productId, targetVersionId) {
    if (!productId || !targetVersionId) {
      throw new Error('Product ID and target version ID are required.');
    }
    const { data: rows, error: fetchErr } = await supabase
      .from('products')
      .select('*')
      .eq('id', Number(productId))
      .limit(1);
    if (fetchErr || !rows || rows.length === 0) {
      throw new Error(`Product #${productId} not found.`);
    }

    const { sku_versions, default_version_id } = deleteProductVersionFromList(rows[0], targetVersionId);
    const { data, error } = await supabase
      .from('products')
      .update({
        sku_versions,
        default_version_id,
        updated_at: new Date().toISOString()
      })
      .eq('id', Number(productId))
      .select()
      .single();

    if (error) throw new Error(`Failed to remove version: ${error.message}`);

    const updatedProd = applyDefaultVersionToProduct(data);
    if (this._productLookupCache) this._productLookupCache.clear();
    this.notifyChange('product-updated', { id: productId, barcode: updatedProd?.barcode });
    return { success: true, product: updatedProd };
  },

  /**
   * ADMIN ACTION: Permanently delete a product record from database
   */
  async deleteProduct(idOrProduct, fallbackBarcode) {
    let id = null;
    let barcode = null;
    let name = '';
    let imageToDelete = null;

    if (typeof idOrProduct === 'object' && idOrProduct !== null) {
      id = idOrProduct.id || null;
      barcode = idOrProduct.barcode || null;
      name = idOrProduct.name || '';
      imageToDelete = idOrProduct.image_url || idOrProduct.imageUrl || null;
    } else {
      id = idOrProduct || null;
      barcode = fallbackBarcode || null;
    }

    // If numeric or string passed without object
    if (!id && !barcode && idOrProduct) {
      barcode = String(idOrProduct);
    }

    if (!id && !barcode) {
      console.warn('Delete called without id or barcode:', idOrProduct);
      return { success: true };
    }

    // Retrieve image if not passed in
    if (!imageToDelete && (id || barcode)) {
      try {
        let q = supabase.from('products').select('image_url').limit(1);
        if (id) q = q.eq('id', id);
        else q = q.eq('barcode', barcode);
        const { data: found } = await q;
        if (found && found[0]?.image_url) imageToDelete = found[0].image_url;
      } catch (e) { }
    }

    let deleteError = null;

    // Delete strictly by ID when available
    if (id) {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) deleteError = error;
    } else if (barcode) {
      const { error } = await supabase.from('products').delete().eq('barcode', barcode);
      if (error) deleteError = error;
    }

    if (deleteError) {
      console.error('Hard delete error from Supabase:', deleteError);
      throw new Error(`Database error deleting product: ${deleteError.message}`);
    }

    // Clean up stored image from Google Drive / Supabase
    const prodCode = (typeof idOrProduct === 'object' ? (idOrProduct?.code || idOrProduct?.sku) : null);
    const prodBarcode = barcode || (typeof idOrProduct === 'object' ? idOrProduct?.barcode : null);
    const prodName = name || (typeof idOrProduct === 'object' ? idOrProduct?.name : '');
    const skusToDelete = [prodCode, prodBarcode, prodName, `${prodCode || ''} ${prodName || ''}`.trim()].filter(Boolean);

    if (imageToDelete) {
      await this.deleteStoredImages([imageToDelete], [], [], { skus: skusToDelete });
    } else if (skusToDelete.length > 0) {
      await this.deleteStoredImages([], [], [], { skus: skusToDelete });
    }

    this.notifyChange('product-deleted', { id, barcode, name });
    return { success: true, id, barcode };
  },

  /**
   * ADMIN ACTION: Permanently delete multiple products from catalog in bulk
   */
  async deleteMultipleProducts(productsList) {
    if (!Array.isArray(productsList) || productsList.length === 0) return { success: true, count: 0 };

    const ids = productsList.map(p => p.id).filter(id => id !== undefined && id !== null);
    const barcodeOnly = productsList
      .filter(p => (p.id === undefined || p.id === null) && p.barcode)
      .map(p => p.barcode);

    let deleteError = null;
    if (ids.length > 0) {
      const { error } = await supabase.from('products').delete().in('id', ids);
      if (error) deleteError = error;
    }
    if (barcodeOnly.length > 0) {
      const { error } = await supabase.from('products').delete().in('barcode', barcodeOnly);
      if (error && !deleteError) deleteError = error;
    }

    if (deleteError) {
      console.error('Error in deleteMultipleProducts:', deleteError);
      throw new Error(`Database error deleting products: ${deleteError.message}`);
    }

    // Clean up stored images from Google Drive / Supabase in parallel
    const allImages = productsList
      .map(p => p.image_url || p.imageUrl)
      .filter(Boolean);
    const allSkus = productsList
      .flatMap(p => [p.code, p.sku, p.barcode, p.name, `${p.code || p.sku || ''} ${p.name || ''}`.trim()])
      .filter(Boolean);

    if (allImages.length > 0 || allSkus.length > 0) {
      await this.deleteStoredImages(allImages, [], [], { skus: [...new Set(allSkus)] });
    }

    this.notifyChange('products-bulk-deleted', { count: productsList.length });
    return { success: true, count: productsList.length };
  },

  /**
   * GENERATE UNIQUE RMA NUMBER INSTANTLY WITH COMPLETE SEQUENCE ISOLATION
   * - Live Mode: "RMA-[YEAR]-[4-DIGIT-ASCENDING]-[4-CHAR-ALPHANUMERIC]" (e.g. RMA-2026-0001-6TYH)
   * - Test Mode: "RMA-TEST-[YEAR]-[4-DIGIT-ASCENDING]-[4-CHAR-ALPHANUMERIC]" (e.g. RMA-TEST-2026-0001-A9YB)
   * 
   * Guarantees:
   * 1. Test mode RMA IDs never consume numbers from live ascending sequence.
   * 2. Live mode and test mode never share or collide on RMA IDs.
   */
  generateRMANumber(existingOrHint = null, isTestMode = false) {
    const currentYear = new Date().getFullYear();
    const isTest = Boolean(isTestMode === true || isTestMode === 'true');
    let maxSeq = 0;

    const isTestRecord = (r) => {
      if (!r || typeof r !== 'object') return false;
      const num = String(r.rma_number || r.rmaNumber || r.id || '');
      return Boolean(
        r.is_test === true ||
        r.ai_document_metadata?.is_test === true ||
        (r.notes && typeof r.notes === 'string' && r.notes.includes('[TEST_MODE]')) ||
        num.includes('TEST')
      );
    };

    // 1. If an array of reports was passed, find the highest existing sequence number strictly within current mode
    if (Array.isArray(existingOrHint)) {
      existingOrHint.forEach(r => {
        const itemIsTest = isTestRecord(r);
        if (isTest !== itemIsTest) return; // Strict mode isolation: ignore cross-mode reports!

        const num = r.rma_number || r.rmaNumber || r.id || '';
        const match = isTest
          ? (String(num).match(/RMA-TEST-\d{4}-(\d+)-/i) || String(num).match(/RMA-\d{4}-T(\d+)-/i) || String(num).match(/RMA-\d{4}-(\d+)-/i))
          : String(num).match(/^RMA-\d{4}-(\d+)-/i);

        if (match && match[1]) {
          const parsed = parseInt(match[1], 10);
          if (!isNaN(parsed) && parsed > maxSeq) {
            maxSeq = parsed;
          }
        }
      });
      if (maxSeq === 0 && existingOrHint.length > 0) {
        const modeCount = existingOrHint.filter(r => isTestRecord(r) === isTest).length;
        if (modeCount > 0) maxSeq = modeCount;
      }
    } else if (typeof existingOrHint === 'number' && existingOrHint > 0) {
      maxSeq = existingOrHint - 1;
    }

    // 2. Fallback to localStorage cache if existing array was not supplied or empty
    if (maxSeq === 0) {
      try {
        const rawReports = localStorage.getItem('cached_recent_reports') || localStorage.getItem('rma_reports_cache');
        if (rawReports) {
          const parsed = JSON.parse(rawReports);
          if (Array.isArray(parsed)) {
            parsed.forEach(r => {
              const itemIsTest = isTestRecord(r);
              if (isTest !== itemIsTest) return;

              const num = r.rma_number || r.rmaNumber || '';
              const match = isTest
                ? (String(num).match(/RMA-TEST-\d{4}-(\d+)-/i) || String(num).match(/RMA-\d{4}-T(\d+)-/i) || String(num).match(/RMA-\d{4}-(\d+)-/i))
                : String(num).match(/^RMA-\d{4}-(\d+)-/i);

              if (match && match[1]) {
                const p = parseInt(match[1], 10);
                if (!isNaN(p) && p > maxSeq) maxSeq = p;
              }
            });
          }
        }
      } catch { }
    }

    // 3. Isolated persistent local counters (Test Mode counter vs Live Mode counter)
    const storageKey = isTest ? `rma_last_test_seq_${currentYear}` : `rma_last_live_seq_${currentYear}`;
    try {
      const stored = parseInt(localStorage.getItem(storageKey) || '0', 10);
      if (!isNaN(stored) && stored > maxSeq) {
        maxSeq = stored;
      }
    } catch { }

    const nextSeq = maxSeq + 1;
    try {
      localStorage.setItem(storageKey, String(nextSeq));
    } catch { }

    return formatRmaNumberFromSeq(nextSeq, { year: currentYear, isTestMode: isTest });
  },

  /**
   * ATOMIC CROSS-DEVICE RMA NUMBER GENERATOR (Supabase Postgres RPC + Offline Fallback)
   * Calls scalar RPC `get_next_rma_sequence(p_year, p_is_test)` (~10 bytes egress, zero table scan)
   * so phones, desktops, and REST API clients never collide or reset to 00001.
   * Falls back cleanly to local `generateRMANumber()` when offline or before SQL migration is applied.
   */
  async generateAtomicRMANumber(existingOrHint = null, isTestMode = false) {
    const currentYear = new Date().getFullYear();
    const isTest = Boolean(isTestMode === true || isTestMode === 'true');
    const storageKey = isTest ? `rma_last_test_seq_${currentYear}` : `rma_last_live_seq_${currentYear}`;

    try {
      const { data, error } = await withTimeout(
        supabase.rpc('get_next_rma_sequence', {
          p_year: currentYear,
          p_is_test: isTest
        }),
        4000,
        'Atomic RMA sequence'
      );

      if (!error) {
        const nextSeq = parsePositiveSequence(data);
        if (nextSeq !== null) {
          try {
            const prevStored = parseInt(localStorage.getItem(storageKey) || '0', 10);
            if (isNaN(prevStored) || nextSeq > prevStored) {
              localStorage.setItem(storageKey, String(nextSeq));
            }
          } catch { }
          return formatRmaNumberFromSeq(nextSeq, { year: currentYear, isTestMode: isTest });
        }
      } else {
        console.warn('[RMA Sequence] Atomic RPC fallback to local generator:', error.message || error);
      }
    } catch (rpcErr) {
      console.warn('[RMA Sequence] Atomic RPC unavailable/offline; using local fallback:', rpcErr?.message || rpcErr);
    }

    return this.generateRMANumber(existingOrHint, isTest);
  },

  /**
   * SUBMIT RMA RETURN REPORT (Supports Single Returns and Multi-Item Batch Manifests)
   * - Photo is optional per line item in manifest mode
   * - Reporter Name & Contact are REQUIRED
   * - Accurate GPS ONLY: Filters out inaccurate desktop IP geolocation (> 150m accuracy is left blank)
   */
  async submitReport({
    rmaNumber: explicitRmaNumber = null,
    rma_type = 'customer_inbound',
    rmaType = null,
    barcode,
    name = null,
    productName = null,
    product,
    quantity = 1,
    reporterName,
    reporterContact,
    reason = '1- Damaged Box / Damaged Packaging',
    explanation = '',
    photos = [],
    paperwork_photos = [],
    si_number = null,
    dr_number = null,
    po_number = null,
    invoice_dr_number = null,
    store_branch = null,
    expiry_date = null,
    batch_lot_number = null,
    supplier_name = null,
    supplier = null,
    ai_document_metadata = null,
    google_drive_folder_url = null,
    google_drive_folder_id = null,
    gps = null,
    code = null,
    sku = null,
    unit_name = null,
    price = null,
    price_with_vat = null,
    pieces_per_case = null,
    piecesPerCase = null,
    parent_rma_id = null,
    condition_grade = null,
    notes = null,
    customRecipients = null,
    deferEmail = false,
    userOverrodeProductName = false
  }) {
    const cleanBarcode = String(barcode || '').trim();
    if (!cleanBarcode) throw new Error('A barcode is required to report a return.');

    const allPhotos = Array.isArray(photos) ? [...photos] : (photos ? [photos] : []);

    if (!reporterName || !reporterName.trim()) {
      throw new Error('Your name is required.');
    }
    if (!reporterContact || !reporterContact.trim()) {
      throw new Error('Your email address is required.');
    }

    let rmaNumber = explicitRmaNumber;
    if (!rmaNumber) {
      const isTestSubmission = Boolean(
        notes?.includes('[TEST_MODE]') ||
        ai_document_metadata?.is_test ||
        ai_document_metadata?.test_mode
      );
      rmaNumber = await this.generateAtomicRMANumber(null, isTestSubmission);
    }

    // Auto-resolve product from database / Live Catalog API ONLY when not already resolved
    // and caller did not already provide a real item name (never stall fast DB saves with slow ERPLY lookups).
    let resolvedProduct = product;
    const isSyntheticKey = /^(RMA-|NO-?LABEL-)/i.test(cleanBarcode);
    const wasKnownOnEntry = Boolean(
      resolvedProduct &&
      resolvedProduct.isVerified !== false &&
      resolvedProduct.is_verified !== false &&
      resolvedProduct.name &&
      !resolvedProduct.name.startsWith('Unidentified Item')
    );
    const initialUserProvidedName = (name || productName || '').trim();
    const hasCallerResolvedName = Boolean(
      initialUserProvidedName && !/^Unidentified Item\b/i.test(initialUserProvidedName)
    );
    let autoResolvedFromCatalog = false;
    if (
      !isSyntheticKey &&
      !wasKnownOnEntry &&
      !hasCallerResolvedName &&
      (!resolvedProduct || !resolvedProduct.name || resolvedProduct.name.startsWith('Unidentified Item'))
    ) {
      try {
        const found = await withTimeout(
          this.findProduct(cleanBarcode),
          2500,
          'Product catalog auto-resolve'
        );
        if (found) {
          resolvedProduct = found;
          autoResolvedFromCatalog = true;
        }
      } catch (e) {
        console.warn('Could not auto-resolve product during submitReport:', e?.message || e);
      }
    }

    const isKnown = Boolean(
      resolvedProduct &&
      resolvedProduct.isVerified !== false &&
      resolvedProduct.is_verified !== false &&
      !resolvedProduct.name?.startsWith('Unidentified Item')
    );

    const qtyNum = Math.max(1, Number(quantity) || 1);
    const userProvidedName = (name || productName || '').trim();
    const isPlaceholderUserName = !userProvidedName || /^Unidentified Item\b/i.test(userProvidedName);
    // When submitReport auto-resolves a known catalog product (e.g., intake lookup had failed transiently
    // and user typed a fallback manual name), prefer the canonical catalog description rather than mixing
    // a manual fallback description with an auto-attached catalog SKU, unless explicitly overridden.
    const effectiveName = (!wasKnownOnEntry && autoResolvedFromCatalog && isKnown && resolvedProduct?.name && !userOverrodeProductName)
      ? resolvedProduct.name
      : ((!isPlaceholderUserName ? userProvidedName : '') || (isKnown ? resolvedProduct.name : (resolvedProduct?.name && !resolvedProduct.name.startsWith('Unidentified Item') ? resolvedProduct.name : `Unidentified Item (${cleanBarcode})`)));
    const isUnlabeled = isUnlabeledBarcode(cleanBarcode) || Boolean(ai_document_metadata?.is_unlabeled);
    const finalBarcode = cleanBarcode;

    // Filter GPS: Only save if accuracy is <= 150 meters
    const isAccurateGps = gps && gps.latitude && gps.accuracy && Number(gps.accuracy) <= 150;

    const effectiveRmaType = (rma_type === 'supplier_outbound' || (typeof rmaType !== 'undefined' && rmaType === 'supplier_outbound')) ? 'supplier_outbound' : 'customer_inbound';
    const effectiveGrade = condition_grade || mapReasonToConditionGrade(reason);

    const isSupplierOutbound = effectiveRmaType === 'supplier_outbound';
    const resolvedCode =
      (code && code !== finalBarcode ? code : null) ||
      (sku && sku !== finalBarcode ? sku : null) ||
      (isKnown ? ((resolvedProduct.code && resolvedProduct.code !== finalBarcode) ? resolvedProduct.code : (resolvedProduct.sku && resolvedProduct.sku !== finalBarcode ? resolvedProduct.sku : null)) : null);

    // Strict Customer Hub vs. Supplier RTV separation:
    // - Customer Hub (customer_inbound) RMAs MUST save with NO supplier_name (null) and ZERO Supplier Directory linkage.
    // - Supplier RTV (supplier_outbound) RMAs auto-resolve supplier(s) from the Warehouse Receiving System API by SKU
    //   when no explicit supplier was provided, falling back to "Pending Assignment" if no SKU or no match.
    let resolvedSupplierName = isSupplierOutbound
      ? this._pickRealSupplier(supplier_name, supplier)
      : null;
    let resolvedPoNumber = po_number ? String(po_number).trim() : null;
    let receivingLookupMeta = (ai_document_metadata?.receiving_lookup && typeof ai_document_metadata.receiving_lookup === 'object')
      ? ai_document_metadata.receiving_lookup
      : null;

    if (isSupplierOutbound && resolvedCode && isPlaceholderSupplier(resolvedSupplierName)) {
      try {
        const rcvSelection = await receivingLookupService.resolveInitialSupplierForSku(resolvedCode);
        if (rcvSelection?.matched && !isPlaceholderSupplier(rcvSelection.supplier_name)) {
          resolvedSupplierName = rcvSelection.supplier_name;
          receivingLookupMeta = rcvSelection.receiving_lookup;
          if (!resolvedPoNumber && rcvSelection.po_number) {
            resolvedPoNumber = rcvSelection.po_number;
          }
        }
      } catch (rcvErr) {
        console.warn('[submitReport] Non-blocking Receiving API lookup fallback:', rcvErr?.message || rcvErr);
      }
    }

    const nowIso = new Date().toISOString();
    const existingFollowUpMeta = (ai_document_metadata?.follow_up && typeof ai_document_metadata.follow_up === 'object')
      ? { ...ai_document_metadata.follow_up }
      : {};

    // 10-Calendar-Day Supplier Pickup Follow-Up applies STRICTLY to Supplier RTV (supplier_outbound) only.
    const shouldStartFollowUp = isSupplierOutbound && existingFollowUpMeta.enabled !== false;

    if (shouldStartFollowUp) {
      existingFollowUpMeta.enabled = true;
      if (!existingFollowUpMeta.started_at) {
        existingFollowUpMeta.started_at = nowIso;
      }
      // Auto-populate known Supplier Directory emails when available (strictly isolated Live vs Test)
      if (!isPlaceholderSupplier(resolvedSupplierName)) {
        try {
          const submissionIsTest = isTestRecord({
            rma_number: rmaNumber,
            notes,
            is_test: ai_document_metadata?.is_test,
            test_mode: ai_document_metadata?.test_mode,
            ai_document_metadata
          });
          await withTimeout(
            supplierDirectoryService.loadDirectory({ isTestMode: submissionIsTest }),
            2000,
            'Supplier directory load'
          ).catch(() => { });
          const match = supplierDirectoryService.findBySupplierName(resolvedSupplierName, { isTestMode: submissionIsTest });
          if (match) {
            if (!existingFollowUpMeta.supplier_email_to && match.email_to) {
              existingFollowUpMeta.supplier_email_to = String(match.email_to).trim();
            }
            if (!existingFollowUpMeta.supplier_email_cc && match.email_cc) {
              existingFollowUpMeta.supplier_email_cc = String(match.email_cc).trim();
            }
          } else if (receivingLookupMeta) {
            // Auto-register newly discovered Receiving API supplier in active Live/Test directory (non-blocking)
            supplierDirectoryService.ensureSupplierEntry(resolvedSupplierName, {
              isTestMode: submissionIsTest,
              notes: 'Auto-discovered from Warehouse Receiving System'
            }).catch(() => { });
          }
        } catch { }
      }
    } else {
      existingFollowUpMeta.enabled = false;
      if (!isSupplierOutbound) {
        delete existingFollowUpMeta.supplier_name;
        delete existingFollowUpMeta.supplier_email_to;
        delete existingFollowUpMeta.supplier_email_cc;
      } else if (existingFollowUpMeta.enabled === undefined) {
        existingFollowUpMeta.manually_disabled = true;
      }
    }

    const mergedMetadata = {
      ...(ai_document_metadata || {}),
      ...(receivingLookupMeta ? { receiving_lookup: receivingLookupMeta } : {}),
      ...(isUnlabeled ? { is_unlabeled: true, provisional_barcode: finalBarcode } : {}),
      ...(isAccurateGps && (gps?.address || gps?.addressParts)
        ? {
          gps_address: {
            formatted: String(gps.address || gps.addressParts?.formatted || '').trim(),
            ...(gps.addressParts || {}),
            lines: Array.isArray(gps.addressLines) ? gps.addressLines : (gps.addressParts?.lines || [])
          }
        }
        : {}),
      follow_up: existingFollowUpMeta
    };

    const resolvedPiecesPerCase = pieces_per_case ?? piecesPerCase ?? (isKnown ? (resolvedProduct.pieces_per_case || resolvedProduct.piecesPerCase) : null);

    const reportRow = {
      rma_number: rmaNumber,
      rma_type: effectiveRmaType,
      barcode: finalBarcode,
      code: resolvedCode,
      name: effectiveName,
      quantity: qtyNum,
      supplier_name: resolvedSupplierName,
      price: price !== null && price !== undefined ? Number(price) : (isKnown ? Number(resolvedProduct.price || 0) : 0),
      price_with_vat: price_with_vat !== null && price_with_vat !== undefined
        ? Number(price_with_vat)
        : (isKnown ? Number(resolvedProduct.price_with_vat || resolvedProduct.priceWithVat || resolvedProduct.price || 0) : 0),
      unit_name: unit_name || (isKnown ? (resolvedProduct.unit_name || resolvedProduct.unitName || 'pc') : (resolvedProduct?.unit_name || 'pc')),
      pieces_per_case: resolvedPiecesPerCase ? Number(resolvedPiecesPerCase) : null,
      status: 'pending',
      reason: reason || '1- Damaged Box / Damaged Packaging',
      explanation: explanation || null,
      photos: sanitizeRemotePhotoList(allPhotos),
      paperwork_photos: sanitizeRemotePhotoList(Array.isArray(paperwork_photos) ? paperwork_photos : (paperwork_photos ? [paperwork_photos] : [])),
      si_number: si_number ? String(si_number).trim() : null,
      dr_number: dr_number ? String(dr_number).trim() : null,
      po_number: resolvedPoNumber,
      invoice_dr_number: invoice_dr_number || (dr_number ? String(dr_number).trim() : null) || null,
      store_branch: store_branch || null,
      expiry_date: expiry_date || null,
      batch_lot_number: batch_lot_number ? String(batch_lot_number).trim() : null,
      ai_document_metadata: Object.keys(mergedMetadata).length > 0 ? stripInlineBase64FromMetadata(mergedMetadata) : null,
      google_drive_folder_url: google_drive_folder_url || null,
      google_drive_folder_id: google_drive_folder_id || null,
      gps_latitude: isAccurateGps ? Number(gps.latitude) : null,
      gps_longitude: isAccurateGps ? Number(gps.longitude) : null,
      gps_accuracy: isAccurateGps ? Number(gps.accuracy) : null,
      gps_timestamp: isAccurateGps ? new Date().toISOString() : null,
      reporter_name: reporterName.trim(),
      reporter_contact: reporterContact.trim(),
      reported_by: `${reporterName.trim()} (${reporterContact.trim()})`,
      ae_name: isKnown ? (resolvedProduct.ae_name || resolvedProduct.aeName || null) : null,
      ae_email: isKnown ? (resolvedProduct.ae_email || resolvedProduct.aeEmail || null) : null,
      company: isKnown ? (resolvedProduct.company || null) : null,
      disposition: 'Pending',
      warehouse_location: null,
      inspected_by: null,
      inspected_at: null,
      audit_trail: [],
      is_parent: false,
      parent_rma_id: parent_rma_id || null,
      items: [],
      total_items: 1,
      total_quantity: qtyNum
    };

    // 1. Idempotent insert into rma_reports:
    //    - Strictly separates missing-column schema fallback from transient network/5xx retries.
    //    - Before any retry (or on 23505 unique conflict), checks for an existing row by rma_number
    //      and returns it cleanly so duplicate RMA rows can never be created.
    const extractMissingColumn = (errMsg) => {
      const msg = String(errMsg || '');
      const colMatch =
        msg.match(/Could not find the '([^']+)' column/i) ||
        msg.match(/column rma_reports\.([a-zA-Z0-9_]+) does not exist/i);
      return colMatch && colMatch[1] ? colMatch[1] : null;
    };
    const isUniqueConstraintError = (err) => {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      return code === '23505' || /duplicate key value violates unique constraint/i.test(msg);
    };

    let insertedReport = null;
    const activePayload = { ...reportRow };
    let schemaFallbacksUsed = 0;
    const maxSchemaFallbacks = 8;
    const maxNetworkAttempts = 3;
    let networkAttempt = 1;
    let lastInsertError = null;

    while (networkAttempt <= maxNetworkAttempts) {
      // On any retry attempt, check if Postgres already committed the row before re-inserting
      if (networkAttempt > 1) {
        const existingRow = await this._findExistingReportByRmaNumber(rmaNumber);
        if (existingRow) {
          insertedReport = existingRow;
          lastInsertError = null;
          break;
        }
      }

      try {
        const { data: insertedData, error: reportError } = await withTimeout(
          supabase
            .from('rma_reports')
            .insert([activePayload])
            .select()
            .single(),
          15000,
          `Save RMA ${rmaNumber}`
        );

        if (!reportError && insertedData) {
          insertedReport = insertedData;
          lastInsertError = null;
          break;
        }

        lastInsertError = reportError || new Error('Insert returned empty result');

        // Handle unique conflict (23505) idempotently by returning the existing row
        if (isUniqueConstraintError(reportError)) {
          const existingRow = await this._findExistingReportByRmaNumber(rmaNumber);
          if (existingRow) {
            insertedReport = existingRow;
            lastInsertError = null;
            break;
          }
        }

        // Handle missing-column schema cache mismatch ONLY when Postgres/PostgREST explicitly reports it
        const missingCol = extractMissingColumn(reportError?.message);
        if (missingCol && schemaFallbacksUsed < maxSchemaFallbacks) {
          let strippedAny = false;
          if (missingCol in activePayload) {
            delete activePayload[missingCol];
            strippedAny = true;
          }
          if (missingCol.includes('google_drive_folder')) {
            if ('google_drive_folder_url' in activePayload) {
              delete activePayload.google_drive_folder_url;
              strippedAny = true;
            }
            if ('google_drive_folder_id' in activePayload) {
              delete activePayload.google_drive_folder_id;
              strippedAny = true;
            }
          }
          if (strippedAny) {
            schemaFallbacksUsed += 1;
            console.warn(`rma_reports missing column '${missingCol}', retrying insert without it (${schemaFallbacksUsed}/${maxSchemaFallbacks})`);
            continue;
          }
        }

        // Transient network / 5xx / timeout error: retry with exponential backoff (and idempotent lookup)
        if (networkAttempt < maxNetworkAttempts && isTransientNetworkError(reportError)) {
          const delayMs = 900 * Math.pow(2, networkAttempt - 1);
          console.warn(`Transient DB error saving ${rmaNumber} (attempt ${networkAttempt}/${maxNetworkAttempts}), retrying in ${delayMs}ms:`, reportError?.message);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          networkAttempt += 1;
          continue;
        }

        break;
      } catch (thrownErr) {
        lastInsertError = thrownErr;
        if (networkAttempt < maxNetworkAttempts && isTransientNetworkError(thrownErr)) {
          const delayMs = 900 * Math.pow(2, networkAttempt - 1);
          console.warn(`Network/timeout error saving ${rmaNumber} (attempt ${networkAttempt}/${maxNetworkAttempts}), retrying in ${delayMs}ms:`, thrownErr?.message || thrownErr);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          networkAttempt += 1;
          continue;
        }
        break;
      }
    }

    if (!insertedReport) {
      // Final idempotency check in case the last timed-out request actually committed on Postgres
      const existingAfterFailure = await this._findExistingReportByRmaNumber(rmaNumber);
      if (existingAfterFailure) {
        insertedReport = existingAfterFailure;
      } else {
        throw new Error(`Database error saving return report: ${lastInsertError?.message || 'Network or server error'}`);
      }
    }

    const finalReport = {
      ...(insertedReport || reportRow),
      items: [],
      total_items: 1,
      total_quantity: qtyNum,
      store_branch: store_branch || insertedReport?.store_branch
    };

    // 2. Dispatch automated notification email RIGHT AWAY for every reported RMA!
    // Rule:
    // - Test Mode is strictly accessible ONLY if user is logged in as Super Admin or ticket/invite is an explicit Sandbox record.
    // - For all anonymous public reporters or non-super-admins on Live links, submissions are ALWAYS Live.
    const isTestActive = Boolean(
      isSuperAdminTestModeActive() ||
      (rmaNumber && /^RMA-TEST-/i.test(String(rmaNumber))) ||
      String(notes || '').includes('[TEST_MODE]') ||
      reportRow?.ai_document_metadata?.is_test === true ||
      reportRow?.ai_document_metadata?.test_mode === true
    );
    if (!deferEmail) {
      notificationService.sendRMANotification(finalReport, isTestActive, {
        customRecipients: customRecipients || null
      }).then((dispatchResult) => {
        if (finalReport?.id || finalReport?.rma_number) {
          return this.recordInitialRmaEmailEvent(finalReport, {
            ...dispatchResult,
            isManualResend: false,
            actorName: 'Automated New RMA Alert'
          });
        }
        return null;
      }).catch(err => {
        console.warn('Background RMA report notification notice:', err?.message || err);
      });
    }

    // 3. Catalog database synchronization (asynchronous non-blocking to ensure instant submission):
    if (isKnown) {
      // Auto-sync into Supabase products table safely by (barcode, code) without overwriting sibling SKUs
      this._upsertProductByPair({
        barcode: cleanBarcode,
        code: (resolvedProduct.code && resolvedProduct.code !== cleanBarcode) ? resolvedProduct.code : (resolvedProduct.sku && resolvedProduct.sku !== cleanBarcode ? resolvedProduct.sku : null),
        name: resolvedProduct.name,
        supplier_name: resolvedProduct.supplier_name || resolvedProduct.supplierName || 'Pending Assignment',
        price: Number(resolvedProduct.price || 0),
        price_with_vat: Number(resolvedProduct.price_with_vat || resolvedProduct.priceWithVat || resolvedProduct.price || 0),
        brand_name: resolvedProduct.brand_name || resolvedProduct.brandName || null,
        unit_name: resolvedProduct.unit_name || resolvedProduct.unitName || 'pc',
        image_url: resolvedProduct.image_url || resolvedProduct.imageUrl || null,
        ae_name: resolvedProduct.ae_name || resolvedProduct.aeName || null,
        ae_email: resolvedProduct.ae_email || resolvedProduct.aeEmail || null,
        company: resolvedProduct.company || null,
        is_verified: true
      }).catch(err => {
        console.warn('Catalog auto-sync notice:', err?.message || err);
      });
    }
    // Note: If item is uncatalogued, we DO NOT insert into products database.
    // Uncatalogued returns remain strictly within rma_reports until an admin manually assigns an SKU.

    // Trigger instant real-time notification
    this.notifyChange('report-submitted', { report: finalReport });

    return {
      success: true,
      rmaNumber,
      isKnown,
      status: reportRow.status,
      report: finalReport
    };
  },

  /**
   * Look up an existing rma_reports row by rma_number (canonical earliest id)
   * to keep submitReport retries strictly idempotent with zero duplicate inserts.
   */
  async _findExistingReportByRmaNumber(rmaNumber) {
    const cleanRma = String(rmaNumber || '').trim();
    if (!cleanRma) return null;
    try {
      const { data, error } = await withTimeout(
        supabase
          .from('rma_reports')
          .select('*')
          .eq('rma_number', cleanRma)
          .order('id', { ascending: true })
          .limit(1),
        10000,
        `Lookup existing RMA ${cleanRma}`
      );
      if (!error && Array.isArray(data) && data.length > 0) {
        return data[0];
      }
    } catch (err) {
      console.warn(`Existing RMA lookup notice for ${cleanRma}:`, err?.message || err);
    }
    return null;
  },

  /**
   * Reclassify RMA Type between 'customer_inbound' and 'supplier_outbound'
   */
  async updateRMAType(id, rma_type, disposition = null, status = null) {
    const cleanType = rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
    const cleanId = String(id).trim();
    const isNum = /^\d+$/.test(cleanId);

    const updates = { rma_type: cleanType };
    if (disposition) {
      updates.disposition = disposition;
    }
    if (status) {
      updates.status = status;
    }

    // 1. Direct UPDATE without a preflight SELECT — avoids hanging when many requests are in-flight.
    //    We already know the id or rma_number from the caller; the items-array cascade is handled
    //    post-hoc from the returned row to keep the critical path fast.
    let query = supabase.from('rma_reports').update(updates);
    if (isNum) {
      query = query.eq('id', parseInt(cleanId, 10));
    } else {
      query = query.eq('rma_number', cleanId);
    }

    const updatePromise = query.select().single();
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('updateRMAType timed out after 20 s')), 20000)
    );

    const { data, error } = await Promise.race([updatePromise, timeoutPromise]);
    if (error) {
      console.error('Failed to update rma_type:', error);
      throw error;
    }

    this.notifyChange('report-updated', { report: data });
    return data;
  },

  /**
   * SUPER ADMIN SILENT RESTITUTION:
   * Recreates or edits an RMA record to match a deleted ticket, with optional
   * conversion from Test Mode to Live Mode, with a 100% guarantee that NO
   * email notifications are triggered.
   */
  async reconstructRMARecord(id, payload = {}, actorName = 'Super Admin') {
    if (!id && !payload?.rma_number) throw new Error('ID or RMA Number required for reconstruction.');

    const cleanId = (id && /^\d+$/.test(String(id))) ? Number(id) : null;
    const rmaLookup = !cleanId ? String(id || payload.rma_number).trim() : null;

    // Fetch existing record first
    let query = supabase.from('rma_reports').select('*');
    if (cleanId) query = query.eq('id', cleanId);
    else query = query.eq('rma_number', rmaLookup);

    const { data: existing, error: fetchErr } = await query.maybeSingle();
    if (fetchErr) throw fetchErr;

    const existingMeta = (existing?.ai_document_metadata && typeof existing.ai_document_metadata === 'object')
      ? existing.ai_document_metadata
      : {};

    const updatedMeta = { ...existingMeta };
    let updatedNotes = payload.notes !== undefined ? String(payload.notes) : (existing?.notes || '');

    // Operational mode toggle: Promote from Test Mode to Live Mode or vice versa
    let finalIsTest = existing?.is_test;
    if (payload.is_test !== undefined) {
      if (payload.is_test === false || payload.is_test === 'false') {
        finalIsTest = false;
        delete updatedMeta.is_test;
        updatedNotes = updatedNotes.replace(/\[TEST_MODE\]/gi, '').trim();
      } else {
        finalIsTest = true;
        updatedMeta.is_test = true;
        if (!updatedNotes.includes('[TEST_MODE]')) {
          updatedNotes = `[TEST_MODE] ${updatedNotes}`.trim();
        }
      }
    }

    const updates = {};
    if (payload.rma_number) updates.rma_number = String(payload.rma_number).trim();
    if (payload.created_at) updates.created_at = new Date(payload.created_at).toISOString();
    if (payload.si_number !== undefined) updates.si_number = payload.si_number ? String(payload.si_number).trim() : null;
    if (payload.dr_number !== undefined) updates.dr_number = payload.dr_number ? String(payload.dr_number).trim() : null;
    if (payload.po_number !== undefined) updates.po_number = payload.po_number ? String(payload.po_number).trim() : null;
    if (payload.invoice_dr_number !== undefined) updates.invoice_dr_number = payload.invoice_dr_number ? String(payload.invoice_dr_number).trim() : null;
    if (payload.store_branch !== undefined) updates.store_branch = payload.store_branch ? String(payload.store_branch).trim() : null;
    if (payload.supplier_name !== undefined) updates.supplier_name = payload.supplier_name ? String(payload.supplier_name).trim() : null;
    if (payload.name !== undefined) updates.name = String(payload.name).trim();
    if (payload.barcode !== undefined) updates.barcode = String(payload.barcode).trim();
    if (payload.code !== undefined || payload.sku !== undefined) updates.code = String(payload.code || payload.sku || '').trim() || null;
    if (payload.quantity !== undefined) updates.quantity = Number(payload.quantity) || 1;
    if (payload.unit_name !== undefined) updates.unit_name = String(payload.unit_name).trim() || 'pc';
    if (payload.price !== undefined) updates.price = parseFloat(payload.price) || 0;
    if (payload.price_with_vat !== undefined) updates.price_with_vat = parseFloat(payload.price_with_vat) || 0;
    if (payload.warehouse_location !== undefined) updates.warehouse_location = String(payload.warehouse_location).trim();
    if (payload.batch_lot_number !== undefined) updates.batch_lot_number = payload.batch_lot_number ? String(payload.batch_lot_number).trim() : null;
    if (payload.expiry_date !== undefined) updates.expiry_date = payload.expiry_date || null;
    if (payload.disposition !== undefined) updates.disposition = String(payload.disposition).trim();
    if (payload.status !== undefined) updates.status = String(payload.status).trim();
    if (payload.condition_grade !== undefined) updates.condition_grade = String(payload.condition_grade).trim();
    if (payload.reason !== undefined) updates.reason = String(payload.reason).trim();
    if (payload.rma_type !== undefined) updates.rma_type = String(payload.rma_type).trim();

    // Mode is preserved inside ai_document_metadata and notes (rma_reports table has no direct is_test column)
    updates.ai_document_metadata = updatedMeta;
    updates.notes = updatedNotes;

    const existingAudit = Array.isArray(existing?.audit_trail) ? existing.audit_trail : [];
    updates.audit_trail = [
      ...existingAudit,
      {
        timestamp: new Date().toISOString(),
        stage: 'ADMIN_SILENT_RESTITUTION',
        actor: actorName,
        note: `Record reconstructed / edited silently by ${actorName}${payload.is_test === false ? ' (Promoted to Live Production)' : ''}`
      }
    ];

    let updateQuery = supabase.from('rma_reports').update(updates);
    if (cleanId) updateQuery = updateQuery.eq('id', cleanId);
    else updateQuery = updateQuery.eq('rma_number', existing?.rma_number || rmaLookup);

    let { data: updatedData, error: updateErr } = await updateQuery.select().single();
    if (updateErr) {
      console.warn('Initial update failed in reconstructRMARecord, applying fallback:', updateErr.message);
      const fallback = { ...updates };
      delete fallback.is_test;
      const colMatch = updateErr.message.match(/Could not find the '([^']+)' column/i) || updateErr.message.match(/column rma_reports\.([a-zA-Z0-9_]+) does not exist/i);
      if (colMatch && colMatch[1]) delete fallback[colMatch[1]];
      let retryQuery = supabase.from('rma_reports').update(fallback);
      if (cleanId) retryQuery = retryQuery.eq('id', cleanId);
      else retryQuery = retryQuery.eq('rma_number', existing?.rma_number || rmaLookup);
      const { data: retryData, error: retryErr } = await retryQuery.select().single();
      if (retryErr) throw retryErr;
      updatedData = retryData;
    }

    // Cascade to split children or items if rma_number or supplier changed
    if (updates.rma_number && existing?.id) {
      try {
        await supabase.from('rma_reports').update({ rma_number: updates.rma_number }).eq('parent_rma_id', existing.id);
      } catch (cascadeErr) {
        console.warn('Notice cascading reconstructed rma_number:', cascadeErr?.message);
      }
    }

    this.notifyChange('report-updated', { report: updatedData });
    return updatedData;
  },

  /**
   * Broadcasts real-time triage events over rma_portal_sync_bus when an item is triaged
   * as 'Restock to Inventory' or 'Scrap / Dispose' so coworker tabs update live without refresh.
   */
  broadcastTriageEvent({ report, disposition, status }) {
    this.notifyChange('triage-queue-updated', {
      reportId: report?.id,
      rmaNumber: report?.rma_number,
      disposition: disposition || report?.disposition,
      status: status || report?.status,
      report
    });
  },

  /**
   * Independent Supplier Replacement Reorder Toggle / PO Logger.
   * Stores Reorder Status strictly inside ai_document_metadata.reorder
   * without touching 4-Choice Outcome, warehouse location, status, or the 10-day pickup SLA.
   */
  async markAsReordered({
    item,
    reorderStatus = 'reordered',
    poNumber = '',
    notes = '',
    actorName = 'Admin'
  }) {
    if (!item) throw new Error('RMA item is required.');
    const cleanActor = String(actorName || 'Admin').trim();
    const cleanPo = String(poNumber || '').trim();
    const cleanNotes = String(notes || '').trim();
    const nextReorderStatus = (String(reorderStatus || '').toLowerCase().trim() === 'pending' || String(reorderStatus || '').toLowerCase().trim() === 'pending_reorder')
      ? 'pending'
      : 'reordered';
    const isMarkingReordered = nextReorderStatus === 'reordered';
    const nowIso = new Date().toISOString();

    const targetId = item.id;
    const targetRma = item.rma_number;

    let fetchQuery = supabase.from('rma_reports').select('*');
    if (targetId && /^\d+$/.test(String(targetId))) {
      fetchQuery = fetchQuery.eq('id', Number(targetId));
    } else if (targetRma) {
      fetchQuery = fetchQuery.eq('rma_number', targetRma);
    }

    const { data: rows, error: fetchErr } = await fetchQuery;
    if (fetchErr) throw fetchErr;
    const primaryRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : item;

    const prevMeta = (primaryRow?.ai_document_metadata && typeof primaryRow.ai_document_metadata === 'object')
      ? { ...primaryRow.ai_document_metadata }
      : {};
    const prevReorder = (prevMeta.reorder && typeof prevMeta.reorder === 'object')
      ? prevMeta.reorder
      : {};

    const nextReorderMeta = isMarkingReordered
      ? {
        status: 'reordered',
        reordered_at: nowIso,
        reordered_by: cleanActor,
        po_number: cleanPo || prevReorder.po_number || '',
        ...(cleanNotes ? { notes: cleanNotes } : (prevReorder.notes ? { notes: prevReorder.notes } : {}))
      }
      : {
        status: 'pending',
        reset_at: nowIso,
        reset_by: cleanActor,
        ...(cleanPo ? { po_number: cleanPo } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {})
      };

    const updatedMeta = {
      ...prevMeta,
      reorder: nextReorderMeta
    };
    if (String(updatedMeta.workflow_resolution || '').toLowerCase() === 'reordered') {
      delete updatedMeta.workflow_resolution;
      delete updatedMeta.resolved_at;
      delete updatedMeta.resolved_by;
    }

    const auditNote = isMarkingReordered
      ? `Marked as Reordered by ${cleanActor}${nextReorderMeta.po_number ? ` (PO: ${nextReorderMeta.po_number})` : ''}${cleanNotes ? ` — ${cleanNotes}` : ''}`
      : `Reorder Status reset to Pending by ${cleanActor}`;

    const currentAudit = Array.isArray(primaryRow?.audit_trail) ? [...primaryRow.audit_trail] : [];
    currentAudit.push({
      timestamp: nowIso,
      action: isMarkingReordered ? 'MARK_REORDERED' : 'RESET_REORDER_PENDING',
      stage: isMarkingReordered ? 'SUPPLIER_REORDER' : 'SUPPLIER_REORDER_RESET',
      actor: cleanActor,
      reorder_status: nextReorderStatus,
      ...(nextReorderMeta.po_number ? { po_number: nextReorderMeta.po_number } : {}),
      note: auditNote
    });

    const updates = {
      ai_document_metadata: updatedMeta,
      audit_trail: currentAudit
    };

    let updateQuery = supabase.from('rma_reports').update(updates);
    if (primaryRow?.id && /^\d+$/.test(String(primaryRow.id))) {
      updateQuery = updateQuery.eq('id', Number(primaryRow.id));
    } else if (targetRma) {
      updateQuery = updateQuery.eq('rma_number', targetRma);
    }

    const { data: updatedData, error: updateErr } = await updateQuery.select('*');
    if (updateErr) throw updateErr;
    const updatedReport = Array.isArray(updatedData) && updatedData.length > 0
      ? updatedData[0]
      : { ...primaryRow, ...updates };

    this.notifyChange('coworker-queue-updated', {
      reportId: updatedReport.id,
      rmaNumber: updatedReport.rma_number,
      reorder_status: nextReorderStatus,
      po_number: nextReorderMeta.po_number || '',
      report: updatedReport
    });

    return updatedReport;
  },

  /**
   * 1-Click Coworker Queue Action (Mark as Stocked in WMS -> 'restocked' | Confirm Scrap Disposal -> 'scrapped')
   */
  async confirmCoworkerQueueAction({ item, targetStatus, warehouseLocation = null, actorName = 'Warehouse Staff' }) {
    if (!item || !targetStatus) throw new Error('Item and targetStatus are required.');
    const cleanStatus = String(targetStatus).toLowerCase().trim() === 'scrapped' ? 'scrapped' : 'restocked';
    const cleanActor = String(actorName || 'Warehouse Staff').trim();

    let stage = 'SCRAP_DISPOSAL';
    let workflowResolution = 'scrapped_no_reorder';
    let auditNote = `Scrap disposal written off by ${cleanActor}`;
    if (cleanStatus === 'restocked') {
      stage = 'ERP_RESTOCK';
      workflowResolution = 'restocked';
      auditNote = `ERP Restock confirmed by ${cleanActor}`;
    }

    const auditEntry = {
      timestamp: new Date().toISOString(),
      stage,
      actor: cleanActor,
      status: 'resolved',
      workflow_resolution: workflowResolution,
      warehouse_location: warehouseLocation || item.warehouse_location || undefined,
      note: auditNote
    };

    const targetId = item.id;
    const targetRma = item.rma_number;

    // Fetch existing row from Supabase
    let fetchQuery = supabase.from('rma_reports').select('*');
    if (targetId && /^\d+$/.test(String(targetId))) {
      fetchQuery = fetchQuery.eq('id', Number(targetId));
    } else if (targetRma) {
      fetchQuery = fetchQuery.eq('rma_number', targetRma);
    }

    const { data: rows, error: fetchErr } = await fetchQuery;
    if (fetchErr) throw fetchErr;
    const primaryRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : item;

    const currentAudit = Array.isArray(primaryRow?.audit_trail) ? [...primaryRow.audit_trail] : [];
    currentAudit.push(auditEntry);

    const updatedMeta = {
      ...((primaryRow?.ai_document_metadata && typeof primaryRow.ai_document_metadata === 'object') ? primaryRow.ai_document_metadata : {}),
      workflow_resolution: workflowResolution,
      resolved_at: new Date().toISOString(),
      resolved_by: cleanActor
    };

    const updates = {
      status: 'resolved', // STRICT DB CONSTRAINT: Always use valid DB check constraint enum 'resolved'
      audit_trail: currentAudit,
      ai_document_metadata: updatedMeta
    };
    if (warehouseLocation) {
      updates.warehouse_location = String(warehouseLocation).trim().toUpperCase();
    }

    let updateQuery = supabase.from('rma_reports').update(updates);
    if (primaryRow?.id && /^\d+$/.test(String(primaryRow.id))) {
      updateQuery = updateQuery.eq('id', Number(primaryRow.id));
    } else if (targetRma) {
      updateQuery = updateQuery.eq('rma_number', targetRma);
    }

    const { data: updatedData, error: updateErr } = await updateQuery.select('*');
    if (updateErr) throw updateErr;
    const updatedReport = Array.isArray(updatedData) && updatedData.length > 0
      ? updatedData[0]
      : { ...primaryRow, ...updates };

    // Broadcast real-time event across all open tabs via rma_portal_sync_bus
    this.notifyChange('coworker-queue-updated', {
      reportId: updatedReport.id,
      rmaNumber: updatedReport.rma_number,
      status: 'resolved',
      workflow_resolution: workflowResolution,
      report: updatedReport
    });

    return updatedReport;
  },

  /**
   * Fully reset a standalone RMA report (timeline, disposition outcome & 10-day countdown) back to Pending
   */
  async resetReportToPending(id, rmaNumber, actorName = 'Admin', options = {}) {
    if (!id && !rmaNumber) return false;
    const cleanActor = String(actorName || 'Admin').trim();
    const isNumericId = id !== undefined && id !== null && /^\d+$/.test(String(id));

    let fetchQuery = supabase.from('rma_reports').select('*');
    if (isNumericId) fetchQuery = fetchQuery.eq('id', Number(id));
    else fetchQuery = fetchQuery.eq('rma_number', rmaNumber);

    const { data: rows, error: fetchErr } = await fetchQuery;
    if (fetchErr) throw fetchErr;
    const primaryRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    if (!primaryRow) throw new Error('Report not found');

    const nowIso = new Date().toISOString();
    const isTestRow = Boolean(
      primaryRow?.ai_document_metadata?.is_test ||
      primaryRow?.ai_document_metadata?.test_mode ||
      /^RMA-TEST-/i.test(primaryRow?.rma_number || '') ||
      String(primaryRow?.notes || '').includes('[TEST_MODE]')
    );

    const currentAudit = Array.isArray(primaryRow?.audit_trail) ? [...primaryRow.audit_trail] : [];
    currentAudit.push({
      timestamp: nowIso,
      action: options?.reasonNote ? 'REMOVED_FROM_CLAIM_RESET_TO_PENDING' : 'TIMELINE_RESET_TO_PENDING',
      stage: 'RESET_TO_PENDING',
      actor: cleanActor,
      status: 'pending',
      note: options?.reasonNote || `Full 4-step workflow timeline, 10-day countdown & disposition outcome reset to Pending by ${cleanActor}`
    });

    const currentMeta = (primaryRow?.ai_document_metadata && typeof primaryRow.ai_document_metadata === 'object')
      ? { ...primaryRow.ai_document_metadata }
      : {};

    // If resetting a Customer RMA (customer_inbound), also unlink & remove any linked Supplier RTV (supplier_outbound) row
    let removedLinkedRtvIds = [];
    if (primaryRow.rma_type !== 'supplier_outbound') {
      const linkedMeta = currentMeta.linked_supplier_rtv;
      const linkedIdsSet = new Set();
      if (linkedMeta?.id !== undefined && linkedMeta?.id !== null && /^\d+$/.test(String(linkedMeta.id))) {
        linkedIdsSet.add(Number(linkedMeta.id));
      }
      const rmaCandidates = Array.from(
        new Set([primaryRow.rma_number, linkedMeta?.rma_number].map((v) => String(v || '').trim()).filter(Boolean))
      );
      try {
        if (rmaCandidates.length > 0) {
          const { data: supRows } = await supabase
            .from('rma_reports')
            .select('id, rma_number, ai_document_metadata')
            .eq('rma_type', 'supplier_outbound')
            .in('rma_number', rmaCandidates);
          for (const sr of supRows || []) {
            const linkedCustId = sr?.ai_document_metadata?.linked_customer_rma?.id;
            const linkedCustRma = sr?.ai_document_metadata?.linked_customer_rma?.rma_number;
            if (
              (linkedCustId !== undefined && linkedCustId !== null && String(linkedCustId) === String(primaryRow.id)) ||
              (linkedCustRma && String(linkedCustRma) === String(primaryRow.rma_number)) ||
              (linkedMeta?.rma_number && String(sr.rma_number) === String(linkedMeta.rma_number))
            ) {
              if (/^\d+$/.test(String(sr.id))) linkedIdsSet.add(Number(sr.id));
            }
          }
        }
        // Fallback lookup via JSONB linked_customer_rma.id in case rma_number differed
        if (linkedIdsSet.size === 0 && primaryRow.id !== undefined && primaryRow.id !== null) {
          const { data: byJsonRows } = await supabase
            .from('rma_reports')
            .select('id')
            .eq('rma_type', 'supplier_outbound')
            .contains('ai_document_metadata', { linked_customer_rma: { id: primaryRow.id } });
          for (const jr of byJsonRows || []) {
            if (/^\d+$/.test(String(jr.id))) linkedIdsSet.add(Number(jr.id));
          }
        }
      } catch (lookupLinkedErr) {
        console.warn('[resetReportToPending] Linked Supplier RTV lookup warning:', lookupLinkedErr?.message || lookupLinkedErr);
      }

      removedLinkedRtvIds = Array.from(linkedIdsSet);
      if (removedLinkedRtvIds.length > 0) {
        try {
          const { data: delData, error: delErr } = await supabase
            .from('rma_reports')
            .delete()
            .in('id', removedLinkedRtvIds)
            .eq('rma_type', 'supplier_outbound')
            .select('id');
          if (delErr || !delData || delData.length === 0) {
            await supabase
              .from('rma_reports')
              .update({ status: 'deleted' })
              .in('id', removedLinkedRtvIds)
              .eq('rma_type', 'supplier_outbound');
          }
        } catch (delLinkedErr) {
          console.warn('[resetReportToPending] Linked Supplier RTV delete warning:', delLinkedErr?.message || delLinkedErr);
        }
      }
      delete currentMeta.linked_supplier_rtv;
    }

    delete currentMeta.workflow_resolution;
    delete currentMeta.resolved_at;
    delete currentMeta.resolved_by;
    delete currentMeta.reorder;
    delete currentMeta.simple_rtv_disposition;
    delete currentMeta.simple_rtv_label;
    delete currentMeta.simple_rtv_updated_at;
    delete currentMeta.simple_rtv_updated_by;
    delete currentMeta.needs_reorder;
    delete currentMeta.credit_memo_no;
    delete currentMeta.credit_memo_date;
    // Clear Customer Hub pickup/receipt, resolution, and rejection state so Reset to Pending
    // reliably returns getCustomerRmaStage() === 'pending' and QR scans open Dispatch Pickup.
    delete currentMeta.customer_pickup;
    delete currentMeta.resolution_outcome;
    delete currentMeta.disposition;
    delete currentMeta.claim_number;
    delete currentMeta.rejected_at;
    delete currentMeta.rejected_by;
    delete currentMeta.rejection_reason;
    delete currentMeta.rejection_notes;
    delete currentMeta.rejection_photos;

    const prevPickup = (currentMeta.supplier_pickup && typeof currentMeta.supplier_pickup === 'object')
      ? currentMeta.supplier_pickup
      : null;
    if (prevPickup) {
      const cleanedPickup = {};
      if (prevPickup.supplier_name) cleanedPickup.supplier_name = prevPickup.supplier_name;
      if (prevPickup.customer_name) cleanedPickup.customer_name = prevPickup.customer_name;
      if (prevPickup.supplier_email_to) cleanedPickup.supplier_email_to = prevPickup.supplier_email_to;
      if (prevPickup.supplier_email_cc) cleanedPickup.supplier_email_cc = prevPickup.supplier_email_cc;
      if (isTestRow || prevPickup.is_test) cleanedPickup.is_test = true;
      if (Object.keys(cleanedPickup).length > 0) {
        currentMeta.supplier_pickup = cleanedPickup;
      } else {
        delete currentMeta.supplier_pickup;
      }
    }

    const prevFollowUp = (currentMeta.follow_up && typeof currentMeta.follow_up === 'object')
      ? { ...currentMeta.follow_up }
      : {};
    const resetFollowUp = {};
    if (prevFollowUp.enabled !== undefined) resetFollowUp.enabled = prevFollowUp.enabled;
    if (prevFollowUp.customer_enabled !== undefined) resetFollowUp.customer_enabled = prevFollowUp.customer_enabled;
    if (prevFollowUp.supplier_email_to) resetFollowUp.supplier_email_to = prevFollowUp.supplier_email_to;
    if (prevFollowUp.supplier_email_cc) resetFollowUp.supplier_email_cc = prevFollowUp.supplier_email_cc;
    resetFollowUp.started_at = nowIso;
    resetFollowUp.reset_at = nowIso;
    resetFollowUp.sent_count = 0;
    currentMeta.follow_up = resetFollowUp;

    if (isTestRow) {
      currentMeta.is_test = true;
      currentMeta.test_mode = true;
    }

    const rawNotes = String(primaryRow.notes || '');
    let cleanedNotes = rawNotes
      .replace(/\[(?:RTV|BUF):\s*[^\]]+\]/gi, '')
      .replace(/\n{2,}/g, '\n')
      .trim();
    if (isTestRow && !cleanedNotes.includes('[TEST_MODE]')) {
      cleanedNotes = cleanedNotes ? `[TEST_MODE] ${cleanedNotes}` : '[TEST_MODE] Sandbox Return';
    }

    const updates = {
      status: 'pending',
      disposition: 'Pending',
      warehouse_location: 'Receiving / Quarantine Area',
      notes: cleanedNotes || null,
      audit_trail: currentAudit,
      ai_document_metadata: currentMeta
    };

    let uq = supabase.from('rma_reports').update(updates);
    if (isNumericId) uq = uq.eq('id', Number(primaryRow.id));
    else uq = uq.eq('rma_number', primaryRow.rma_number);

    let { data: updatedData, error: updateErr } = await uq.select('*');
    if (updateErr && String(updateErr.message || '').includes('rma_reports_status_check')) {
      const retryUpdates = { ...updates, status: 'under_inspection' };
      let rq = supabase.from('rma_reports').update(retryUpdates);
      if (isNumericId) rq = rq.eq('id', Number(primaryRow.id));
      else rq = rq.eq('rma_number', primaryRow.rma_number);
      const retryRes = await rq.select('*');
      updatedData = retryRes.data;
      updateErr = retryRes.error;
    }
    if (updateErr) throw updateErr;

    const finalReport = Array.isArray(updatedData) && updatedData.length > 0 ? updatedData[0] : { ...primaryRow, ...updates };

    this.notifyChange('report-updated', { report: finalReport });
    if (removedLinkedRtvIds.length > 0) {
      this.notifyChange('report-deleted', { ids: removedLinkedRtvIds, rmaNumber: finalReport.rma_number });
    }
    this.notifyChange('coworker-queue-updated', {
      reportId: finalReport.id,
      rmaNumber: finalReport.rma_number,
      status: finalReport.status || 'pending',
      report: finalReport
    });

    return finalReport;
  },

  /**
   * Fetch all unmapped items (Awaiting SKU) across active standalone RMA reports.
   * Accepts optional pre-fetched `{ reports, products }` arrays to avoid redundant full-table scans.
   */
  async getPendingBarcodes(options = {}) {
    try {
      let activeReports = Array.isArray(options?.reports) ? options.reports : null;
      if (!activeReports) {
        const { data, error: rError } = await supabase
          .from('rma_reports')
          .select('id, rma_number, barcode, code, name, supplier_name, price, price_with_vat, unit_name, status, created_at, photos, ai_document_metadata, gps_latitude, gps_longitude, gps_accuracy')
          .not('status', 'eq', 'deleted')
          .order('created_at', { ascending: false })
          .limit(500);

        if (rError) {
          console.warn('Error fetching active reports for pending cross-check:', rError.message);
        }
        activeReports = data || [];
      }

      let allProds = Array.isArray(options?.products) ? options.products : null;
      if (!allProds) {
        const { data, error: pError } = await supabase
          .from('products')
          .select('id, barcode, code, name, supplier_name, price, price_with_vat, unit_name, is_verified, created_at')
          .not('name', 'like', '[DELETED]%')
          .order('created_at', { ascending: false });

        if (pError) {
          console.warn('Error fetching products for SKU check:', pError.message);
        }
        allProds = data || [];
      }

      const isValidSku = (codeVal, barcodeVal) => {
        const c = String(codeVal || '').trim();
        const b = String(barcodeVal || '').trim();
        if (!c || c === '—') return false;
        const lower = c.toLowerCase();
        if (
          lower === 'awaiting sku' ||
          lower === 'unassigned' ||
          lower.includes('awaiting') ||
          lower.includes('unidentified')
        ) {
          return false;
        }
        if (b && c === b) return false;
        return true;
      };

      const verifiedSkuByBarcode = new Map();
      (allProds || []).forEach(p => {
        const b = String(p.barcode || '').trim();
        if (b && p.is_verified !== false && isValidSku(p.code, b)) {
          verifiedSkuByBarcode.set(b, String(p.code).trim());
        }
      });

      const reports = (activeReports || []).filter(r => !isTrashedRecord(r) && !isArchivedRecord(r) && !isTestRecord(r));
      const unmappedItems = [];

      reports.forEach(r => {
        if (!r) return;
        const barcodeStr = String(r.barcode || '').trim();
        if (barcodeStr.startsWith('RMA-')) return;
        const rawCode = r.code || r.sku || (barcodeStr ? verifiedSkuByBarcode.get(barcodeStr) : null) || null;
        if (!isValidSku(rawCode, barcodeStr)) {
          unmappedItems.push({
            id: r.id,
            report_id: r.id,
            rma_number: r.rma_number,
            barcode: barcodeStr,
            code: null,
            name: r.name || `Unidentified Item (${barcodeStr || 'No Barcode'})`,
            supplier_name: r.supplier_name || 'Pending Assignment',
            price: Number(r.price || 0),
            price_with_vat: Number(r.price_with_vat || r.price || 0),
            unit_name: r.unit_name || 'pc',
            status: r.status || 'pending',
            photos: r.photos || [],
            ai_document_metadata: r.ai_document_metadata || {},
            is_verified: false,
            created_at: r.created_at
          });
        }
      });

      return unmappedItems;
    } catch (e) {
      console.warn('Error fetching pending barcodes:', e.message);
      return [];
    }
  },

  /**
   * ADMIN ACTION: Permanently dismiss or delete an unverified barcode from pending queue
   */
  async deletePendingBarcode(barcode, productId) {
    if (!barcode && !productId) return false;
    try {
      if (productId) {
        await supabase.from('products').delete().eq('id', productId);
      }
      if (barcode) {
        await supabase.from('products').delete().eq('barcode', barcode).eq('is_verified', false);
      }
      this.notifyChange('pending-barcode-deleted', { barcode, productId });
      return true;
    } catch (e) {
      console.warn('Failed to delete pending barcode:', e);
      return false;
    }
  },

  /**
   * ADMIN ACTION: Fill in details for an unknown barcode, including optional product reference image.
   */
  async updateBarcodeDetails({
    barcode,
    code,
    name,
    supplierName,
    price,
    priceWithVat,
    brandName,
    unitName,
    pieces_per_case,
    piecesPerCase,
    imageUrl,
    aeName,
    aeEmail,
    company,
    targetReportIds = null,
    applyToAllMatching = true
  }) {
    const cleanBarcode = String(barcode || '').trim();
    if (!cleanBarcode) throw new Error('Barcode is required to update details.');

    const resolvedPcs = (pieces_per_case !== undefined ? pieces_per_case : piecesPerCase);
    let resolvedBrand = brandName ? brandName.trim() : null;
    if (resolvedPcs && Number(resolvedPcs) > 0) {
      resolvedBrand = resolvedBrand ? `${resolvedBrand} [Pcs/Cs:${resolvedPcs}]` : `[Pcs/Cs:${resolvedPcs}]`;
    }

    const updates = {
      code: code ? code.trim() : null,
      name: name ? name.trim() : 'Unknown Item',
      supplier_name: supplierName ? supplierName.trim() : 'Pending Assignment',
      price: Number(price || 0),
      price_with_vat: Number(priceWithVat || price || 0),
      brand_name: resolvedBrand,
      unit_name: unitName ? unitName.trim() : 'pc',
      image_url: sanitizeRemoteImageUrl(imageUrl),
      ae_name: aeName ? aeName.trim() : null,
      ae_email: aeEmail ? aeEmail.trim() : null,
      company: company ? company.trim() : null,
      is_verified: true,
      updated_at: new Date().toISOString()
    };

    // 1. Safely upsert product catalog by (barcode, code) pair without overwriting sibling SKUs
    try {
      await this._upsertProductByPair({
        barcode: cleanBarcode,
        ...updates
      });
    } catch (err) {
      console.warn('Product catalog update notice:', err.message);
    }

    // 2. Fetch active Live reports matching this exact barcode (column-scoped, never SELECT *)
    const cleanTargetIds = Array.isArray(targetReportIds)
      ? Array.from(new Set(targetReportIds.filter((id) => id !== null && id !== undefined && String(id).trim() !== '')))
      : [];

    const isInvalidOrBlankSku = (codeVal, bcVal) => {
      const c = String(codeVal || '').trim();
      if (!c || c === '—') return true;
      const lower = c.toLowerCase();
      if (lower === 'awaiting sku' || lower === 'unassigned' || lower.includes('awaiting') || lower.includes('unidentified')) {
        return true;
      }
      if (bcVal && c === bcVal) return true;
      return false;
    };

    let eligibleReports = [];
    let pendingReportsToNotify = [];
    try {
      let query = supabase
        .from('rma_reports')
        .select(RMA_REPORTS_LIST_SELECT_COLUMNS)
        .eq('barcode', cleanBarcode)
        .not('status', 'eq', 'deleted')
        .limit(200);

      if (!applyToAllMatching && cleanTargetIds.length > 0) {
        query = query.in('id', cleanTargetIds);
      }

      const { data: matchedReports } = await query;
      const activeLiveMatches = (Array.isArray(matchedReports) ? matchedReports : []).filter(
        (rep) => rep && !isTrashedRecord(rep) && !isArchivedRecord(rep) && !isTestRecord(rep)
      );

      eligibleReports = activeLiveMatches.filter((rep) => {
        if (!applyToAllMatching && cleanTargetIds.length > 0) {
          return cleanTargetIds.some((tid) => String(tid) === String(rep.id));
        }
        const isPendingOrUnidentified =
          rep.status === 'pending_admin_details' ||
          String(rep.name || '').toLowerCase().includes('unidentified');
        if (isPendingOrUnidentified) return true;
        if (isInvalidOrBlankSku(rep.code || rep.sku, cleanBarcode)) return true;
        if (updates.code && String(rep.code || '').trim().toLowerCase() === updates.code.toLowerCase()) return true;
        return false;
      });

      pendingReportsToNotify = eligibleReports.filter(
        (rep) =>
          rep.status === 'pending_admin_details' ||
          String(rep.name || '').toLowerCase().includes('unidentified')
      );
    } catch (e) {
      console.warn('Notice querying pending rma_reports:', e.message);
    }

    // 3. Batch-update all eligible RMA reports sharing this exact barcode.
    // Strict Customer Hub vs Supplier RTV separation: NEVER backfill catalog supplier_name onto customer_inbound RMAs!
    let updatedCount = 0;
    try {
      const commonFields = {
        code: updates.code,
        name: updates.name,
        price: updates.price,
        price_with_vat: updates.price_with_vat,
        unit_name: updates.unit_name,
        ae_name: updates.ae_name,
        ae_email: updates.ae_email,
        company: updates.company
      };

      const supplierPendingIds = [];
      const supplierActiveIds = [];
      const supplierProtectedIds = [];
      const customerPendingIds = [];
      const customerActiveIds = [];

      for (const rep of eligibleReports) {
        if (rep.id === null || rep.id === undefined) continue;
        const isSupplier = rep.rma_type === 'supplier_outbound';
        const isPendingAdmin = rep.status === 'pending_admin_details';
        if (isSupplier && isPendingAdmin) supplierPendingIds.push(rep.id);
        else if (isSupplier && getProcessedSupplierDocuments(rep).isProtected) supplierProtectedIds.push(rep.id);
        else if (isSupplier) supplierActiveIds.push(rep.id);
        else if (isPendingAdmin) customerPendingIds.push(rep.id);
        else customerActiveIds.push(rep.id);
      }

      // If a SKU was assigned and no explicit supplier was provided, resolve via Warehouse Receiving API
      let lateReceivingSel = null;
      if (updates.code && isPlaceholderSupplier(updates.supplier_name) && (supplierPendingIds.length > 0 || supplierActiveIds.length > 0)) {
        try {
          const rcvSel = await receivingLookupService.resolveInitialSupplierForSku(updates.code);
          if (rcvSel?.matched && !isPlaceholderSupplier(rcvSel.supplier_name)) {
            lateReceivingSel = rcvSel;
            updates.supplier_name = rcvSel.supplier_name;
            supplierDirectoryService.ensureSupplierEntry(rcvSel.supplier_name, {
              isTestMode: false,
              notes: 'Auto-discovered from Warehouse Receiving System'
            }).catch(() => { });
          }
        } catch { }
      }

      const batchUpdates = [];
      if (lateReceivingSel && (supplierPendingIds.length > 0 || supplierActiveIds.length > 0)) {
        // Patch each supplier RMA individually so existing ai_document_metadata and po_number are preserved safely.
        // Never overwrite supplier_name on already-processed RMAs (Debit Claim, Replacement, Credit Memo, Verified Pickup).
        const supplierTargets = eligibleReports.filter((rep) => rep && rep.rma_type === 'supplier_outbound' && rep.id != null);
        for (const rep of supplierTargets) {
          const isPendingAdmin = rep.status === 'pending_admin_details';
          const isProtectedProcessed = getProcessedSupplierDocuments(rep).isProtected;
          if (isProtectedProcessed) {
            batchUpdates.push(
              supabase
                .from('rma_reports')
                .update({
                  ...commonFields,
                  ...(isPendingAdmin ? { status: 'pending' } : {})
                })
                .eq('id', rep.id)
            );
            continue;
          }
          const prevMeta = (rep.ai_document_metadata && typeof rep.ai_document_metadata === 'object') ? rep.ai_document_metadata : {};
          const repIsTest = isTestRecord(rep);
          const dirMatch = supplierDirectoryService.findBySupplierName(lateReceivingSel.supplier_name, { isTestMode: repIsTest });
          const nextMeta = syncSupplierNameAcrossMetadata(
            {
              ...prevMeta,
              receiving_lookup: lateReceivingSel.receiving_lookup,
              follow_up: {
                ...(prevMeta.follow_up || {}),
                supplier_name: lateReceivingSel.supplier_name,
                ...(!prevMeta.follow_up?.supplier_email_to && dirMatch?.email_to ? { supplier_email_to: dirMatch.email_to } : {}),
                ...(!prevMeta.follow_up?.supplier_email_cc && dirMatch?.email_cc ? { supplier_email_cc: dirMatch.email_cc } : {})
              }
            },
            lateReceivingSel.supplier_name
          );
          batchUpdates.push(
            supabase
              .from('rma_reports')
              .update({
                ...commonFields,
                supplier_name: lateReceivingSel.supplier_name,
                ...(!rep.po_number && lateReceivingSel.po_number ? { po_number: lateReceivingSel.po_number } : {}),
                ai_document_metadata: nextMeta,
                ...(isPendingAdmin ? { status: 'pending' } : {})
              })
              .eq('id', rep.id)
          );
        }
      } else {
        if (supplierPendingIds.length > 0) {
          batchUpdates.push(
            supabase
              .from('rma_reports')
              .update({ ...commonFields, supplier_name: updates.supplier_name, status: 'pending' })
              .in('id', supplierPendingIds)
          );
        }
        if (supplierActiveIds.length > 0) {
          batchUpdates.push(
            supabase
              .from('rma_reports')
              .update({ ...commonFields, supplier_name: updates.supplier_name })
              .in('id', supplierActiveIds)
          );
        }
        if (supplierProtectedIds.length > 0) {
          batchUpdates.push(
            supabase
              .from('rma_reports')
              .update({ ...commonFields })
              .in('id', supplierProtectedIds)
          );
        }
      }
      if (customerPendingIds.length > 0) {
        batchUpdates.push(
          supabase
            .from('rma_reports')
            .update({ ...commonFields, status: 'pending' })
            .in('id', customerPendingIds)
        );
      }
      if (customerActiveIds.length > 0) {
        batchUpdates.push(
          supabase
            .from('rma_reports')
            .update(commonFields)
            .in('id', customerActiveIds)
        );
      }

      if (batchUpdates.length > 0) {
        await Promise.all(batchUpdates);
        updatedCount =
          supplierPendingIds.length +
          supplierActiveIds.length +
          customerPendingIds.length +
          customerActiveIds.length;
      } else if (applyToAllMatching) {
        // Fallback safety net if no IDs matched the pre-query
        await supabase
          .from('rma_reports')
          .update({ ...commonFields, supplier_name: updates.supplier_name, status: 'pending' })
          .eq('barcode', cleanBarcode)
          .eq('status', 'pending_admin_details')
          .eq('rma_type', 'supplier_outbound');

        await supabase
          .from('rma_reports')
          .update({ ...commonFields, status: 'pending' })
          .eq('barcode', cleanBarcode)
          .eq('status', 'pending_admin_details')
          .neq('rma_type', 'supplier_outbound');
      }
    } catch (e) {
      console.warn('Failed to backfill rma_reports:', e.message);
    }

    this.notifyChange('barcode-verified', { barcode: cleanBarcode, updates, updatedCount });

    // 4. Automated RMA Alert dispatch: alert AE & configured TO/CC recipients for the newly verified RMA report(s)
    if (pendingReportsToNotify.length > 0) {
      try {
        const isTestActive = isSuperAdminTestModeActive();
        for (const rep of pendingReportsToNotify) {
          const isSupplierRep = rep?.rma_type === 'supplier_outbound';
          const enrichedReport = {
            ...rep,
            code: updates.code,
            name: updates.name,
            ...(isSupplierRep ? { supplier_name: updates.supplier_name } : { supplier_name: null }),
            price: updates.price,
            price_with_vat: updates.price_with_vat,
            unit_name: updates.unit_name,
            ae_name: updates.ae_name,
            ae_email: updates.ae_email,
            company: updates.company,
            status: 'pending'
          };
          notificationService.sendRMANotification(enrichedReport, isTestActive).then((dispatchResult) => {
            if (enrichedReport?.id || enrichedReport?.rma_number) {
              return this.recordInitialRmaEmailEvent(enrichedReport, {
                ...dispatchResult,
                isManualResend: false,
                actorName: 'Automated New RMA Alert'
              });
            }
            return null;
          }).catch(err => {
            console.warn('Background RMA report notification notice on SKU assignment:', err?.message || err);
          });
        }
      } catch (e) {
        console.warn('Failed to dispatch RMA alert email on barcode verification:', e);
      }
    }

    return { success: true, updatedCount };
  },

  /**
   * Get recent RMA reports (excluding deleted ones) using explicit lightweight columns + bounded pagination/limit.
   * Supports Postgres-level lifecycle scoping (`scope: 'live_active' | 'test_active' | 'archive_trash' | 'all'`)
   * so Test Mode, Archived, and Trashed records NEVER evict Live Active rows from the loaded window.
   * When `withCount: true`, returns `{ rows, totalCount }` using the same HTTP request (zero extra egress).
   */
  async getRecentReports(limitOrOptions = 200) {
    const isObj = limitOrOptions && typeof limitOrOptions === 'object';
    const rawLimit = isObj ? limitOrOptions.limit : limitOrOptions;
    const limit = Math.min(Math.max(Number(rawLimit) || 200, 1), 1500);
    const offset = isObj ? Math.max(Number(limitOrOptions.offset) || 0, 0) : 0;
    const scope = isObj && limitOrOptions.scope ? String(limitOrOptions.scope) : 'all';
    const withCount = Boolean(isObj && limitOrOptions.withCount);

    try {
      const buildQuery = (columns) => {
        let q = supabase
          .from('rma_reports')
          .select(columns, withCount ? { count: 'exact' } : undefined);
        q = applyReportScopeFilters(q, scope);
        q = q.order('created_at', { ascending: false });
        return offset > 0 ? q.range(offset, offset + limit - 1) : q.limit(limit);
      };

      let cols = RMA_REPORTS_LIST_SELECT_COLUMNS;
      let { data, error, count } = await buildQuery(cols);

      // Graceful fallback if an optional migration column isn't present yet on the target DB
      for (let attempt = 0; attempt < 4 && error && /column|does not exist/i.test(String(error.message || '')); attempt++) {
        const colMatch =
          String(error.message || '').match(/column rma_reports\.([a-zA-Z0-9_]+) does not exist/i) ||
          String(error.message || '').match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1]) {
          cols = cols
            .split(',')
            .map((c) => c.trim())
            .filter((c) => c && c !== colMatch[1])
            .join(', ');
          const retry = await buildQuery(cols);
          data = retry.data;
          error = retry.error;
          count = retry.count;
        } else {
          break;
        }
      }

      if (error) {
        console.warn('Error fetching reports from Supabase:', error.message);
        return withCount ? { rows: [], totalCount: null } : [];
      }

      let rows = (data || []).map((row) => ({
        ...row,
        photos: Array.isArray(row.photos) ? sanitizeRemotePhotoList(row.photos) : row.photos,
        ...(Array.isArray(row.paperwork_photos)
          ? { paperwork_photos: sanitizeRemotePhotoList(row.paperwork_photos) }
          : {})
      }));

      // Defense-in-depth client-side scope alignment (protects against mocks or legacy rows)
      if (scope !== 'all') {
        rows = rows.filter((r) => classifyReportScope(r) === scope);
      }

      if (withCount) {
        return {
          rows,
          totalCount: typeof count === 'number' ? count : null
        };
      }
      return rows;
    } catch (e) {
      console.warn('Error fetching reports:', e.message);
      return withCount ? { rows: [], totalCount: null } : [];
    }
  },

  /**
   * Zero-egress exact row count (`HEAD` request, 0 row bytes transferred) for a lifecycle bucket.
   * Used to populate sidebar badges (`Archive & Trash`, `Test Mode Sandbox`) and overflow KPI counts
   * without downloading archived, trashed, or test row payloads on routine Live loads.
   */
  async getReportBucketCount(scope = 'live_active', { rmaType = null } = {}) {
    try {
      let q = supabase
        .from('rma_reports')
        .select('id', { count: 'exact', head: true });
      q = applyReportScopeFilters(q, scope);
      if (rmaType === 'supplier_outbound') {
        q = q.eq('rma_type', 'supplier_outbound');
      } else if (rmaType === 'customer_inbound') {
        q = q.or('rma_type.is.null,rma_type.eq.customer_inbound');
      }
      const { count, error } = await q;
      if (error) {
        console.warn(`Error counting ${scope} reports:`, error.message);
        return null;
      }
      return typeof count === 'number' ? count : null;
    } catch (e) {
      console.warn(`Error counting ${scope} reports:`, e?.message || e);
      return null;
    }
  },

  /**
   * Lazy-load heavy per-row columns (`audit_trail`, `paperwork_photos`) for a single RMA report by ID.
   * Deduplicates concurrent in-flight requests for the same ID so QuickRMAActionModal & RMATimelineAudit share one query.
   */
  async getReportHeavyDetails(reportId) {
    if (!reportId) return null;
    const key = String(reportId);
    if (!this._heavyDetailsInFlight) {
      this._heavyDetailsInFlight = new Map();
    }
    if (this._heavyDetailsInFlight.has(key)) {
      return this._heavyDetailsInFlight.get(key);
    }

    const req = (async () => {
      try {
        const { data, error } = await supabase
          .from('rma_reports')
          .select('id, audit_trail, paperwork_photos')
          .eq('id', reportId)
          .maybeSingle();

        if (error) {
          console.warn('Error lazy-loading RMA heavy details:', error.message);
          return null;
        }
        if (!data) return null;
        return {
          id: data.id,
          audit_trail: Array.isArray(data.audit_trail) ? data.audit_trail : [],
          paperwork_photos: Array.isArray(data.paperwork_photos)
            ? sanitizeRemotePhotoList(data.paperwork_photos)
            : []
        };
      } catch (e) {
        console.warn('Error lazy-loading RMA heavy details:', e?.message || e);
        return null;
      } finally {
        this._heavyDetailsInFlight?.delete(key);
      }
    })();

    this._heavyDetailsInFlight.set(key, req);
    return req;
  },

  /**
   * Delete an RMA report (with robust hard-delete, soft-delete fallback, and proof photo/paperwork/Google Drive folder cleanup)
   */
  async deleteReport(id, rmaNumber, explicitItemOrPhotos = null) {
    if (!id && !rmaNumber) return false;
    try {
      let barcodeToCheck = null;
      let photosToDelete = [];
      let foldersToDelete = [];
      let folderUrlsToDelete = [];

      // 1. Process explicit item object or array of photos if passed
      if (explicitItemOrPhotos) {
        if (Array.isArray(explicitItemOrPhotos)) {
          photosToDelete.push(...explicitItemOrPhotos);
        } else if (typeof explicitItemOrPhotos === 'object') {
          if (explicitItemOrPhotos.barcode) barcodeToCheck = explicitItemOrPhotos.barcode;
          if (explicitItemOrPhotos.google_drive_folder_id) foldersToDelete.push(explicitItemOrPhotos.google_drive_folder_id);
          if (explicitItemOrPhotos.google_drive_folder_url) folderUrlsToDelete.push(explicitItemOrPhotos.google_drive_folder_url);

          [
            explicitItemOrPhotos.photos,
            explicitItemOrPhotos.paperwork_photos,
            explicitItemOrPhotos.proof_photos,
            explicitItemOrPhotos.photo_url
          ].forEach(cand => {
            if (!cand) return;
            if (Array.isArray(cand)) photosToDelete.push(...cand);
            else if (typeof cand === 'string') {
              try {
                const parsed = JSON.parse(cand);
                if (Array.isArray(parsed)) photosToDelete.push(...parsed);
                else photosToDelete.push(cand);
              } catch {
                photosToDelete.push(cand);
              }
            }
          });
        }
      }

      // 2. Query Supabase for full record before deletion to guarantee all assets (photos, paperwork, gdrive folders) are retrieved
      // Strictly guard ID against Postgres bigint syntax errors.
      // Synthetic or unpacked line-item IDs (e.g. "228_item_1414314") must NOT be passed to .eq('id', id)
      const isNumericId = id !== undefined && id !== null && /^\d+$/.test(String(id));

      try {
        let findQ = supabase
          .from('rma_reports')
          .select('id, rma_number, barcode, name, photos, paperwork_photos, google_drive_folder_id, google_drive_folder_url')
          .limit(1);
        if (isNumericId) findQ = findQ.eq('id', id);
        else findQ = findQ.eq('rma_number', rmaNumber);
        const { data: found } = await findQ;
        if (found && found.length > 0) {
          const foundItem = found[0];
          if (!rmaNumber) rmaNumber = foundItem.rma_number || explicitItemOrPhotos?.rma_number;
          if (!barcodeToCheck && foundItem.barcode) barcodeToCheck = foundItem.barcode;
          if (foundItem.google_drive_folder_id) foldersToDelete.push(foundItem.google_drive_folder_id);
          if (foundItem.google_drive_folder_url) folderUrlsToDelete.push(foundItem.google_drive_folder_url);

          [
            foundItem.photos,
            foundItem.paperwork_photos,
            foundItem.proof_photos,
            foundItem.photo_url
          ].forEach(cand => {
            if (!cand) return;
            if (Array.isArray(cand)) photosToDelete.push(...cand);
            else if (typeof cand === 'string') {
              try {
                const parsed = JSON.parse(cand);
                if (Array.isArray(parsed)) photosToDelete.push(...parsed);
                else photosToDelete.push(cand);
              } catch {
                photosToDelete.push(cand);
              }
            }
          });
        }
      } catch (e) {
        console.warn('[Fetch Report Before Delete Notice]:', e.message);
      }

      // Critical Split Protection: If this report has split children referencing its id as parent_rma_id,
      // unlink them first so deleting this parent report NEVER cascades to delete the split children!
      if (isNumericId) {
        try {
          await supabase
            .from('rma_reports')
            .update({ parent_rma_id: null })
            .eq('parent_rma_id', id)
            .neq('rma_number', rmaNumber || '');
        } catch (unlinkErr) {
          console.warn('[Unlink Split Children Before Delete]:', unlinkErr.message);
        }
      }

      const cleanRmaType = explicitItemOrPhotos?.rma_type || null;
      let query = supabase.from('rma_reports').delete();
      if (isNumericId) {
        query = query.eq('id', Number(id));
      } else {
        query = query.eq('rma_number', rmaNumber);
        if (cleanRmaType) query = query.eq('rma_type', cleanRmaType);
      }
      const { data, error } = await query.select('id');

      // If hard delete was blocked by missing RLS policy or affected 0 rows, fallback to soft delete
      if (error || !data || data.length === 0) {
        console.warn('Direct delete matched 0 rows or was blocked by RLS, executing status update fallback:', error?.message);
        let softQuery = supabase.from('rma_reports').update({
          status: 'deleted'
        });
        if (isNumericId) {
          softQuery = softQuery.eq('id', Number(id));
        } else {
          softQuery = softQuery.eq('rma_number', rmaNumber);
          if (cleanRmaType) softQuery = softQuery.eq('rma_type', cleanRmaType);
        }
        const { error: softErr } = await softQuery;
        if (softErr) {
          console.error('Soft delete error:', softErr);
          throw softErr;
        }
      }

      // Check if unverified product should be cleaned up
      if (barcodeToCheck) {
        try {
          const { data: otherReports } = await supabase
            .from('rma_reports')
            .select('id')
            .eq('barcode', barcodeToCheck)
            .not('status', 'eq', 'deleted');
          if (!otherReports || otherReports.length === 0) {
            // Delete orphan unverified product
            await supabase.from('products').delete().eq('barcode', barcodeToCheck).eq('is_verified', false);
          }
        } catch (e) { }
      }

      // Permanently delete associated proof photos, paperwork photos, and Google Drive folders
      const cleanPhotos = [...new Set(photosToDelete.filter(Boolean))];
      const cleanFolders = [...new Set(foldersToDelete.filter(Boolean))];
      const cleanFolderUrls = [...new Set(folderUrlsToDelete.filter(Boolean))];

      await this.deleteStoredImages(cleanPhotos, cleanFolders, cleanFolderUrls, { rmaNumber });

      this.notifyChange('report-deleted', { id, rmaNumber });
      return true;
    } catch (e) {
      console.error('Delete RMA report error:', e);
      throw e;
    }
  },

  /**
   * ADMIN ACTION: Permanently delete multiple RMA reports in chunked batches
   * with minimal Supabase egress (no N+1 SELECT *), split-child unlinking,
   * accurate deleted/failed counts, and batched photo/Google Drive cleanup.
   */
  async deleteMultipleReports(reportsList) {
    if (!Array.isArray(reportsList) || reportsList.length === 0) {
      return {
        success: true,
        count: 0,
        deletedCount: 0,
        failedCount: 0,
        deletedIds: [],
        deletedRmaNumbers: [],
        failedItems: []
      };
    }

    return enqueueLifecycleOp(async () => {
      const DB_CHUNK_SIZE = 50;
      const chunkArray = (arr, size) => {
        const out = [];
        for (let i = 0; i < arr.length; i += size) {
          out.push(arr.slice(i, i + size));
        }
        return out;
      };

      const getReportKey = (r) => {
        if (r?.id !== undefined && r?.id !== null && /^\d+$/.test(String(r.id))) {
          return `id:${Number(r.id)}`;
        }
        return `rma:${r?.rma_type || ''}::${r?.rma_number || ''}`;
      };

      const assetsByKey = new Map();
      const harvestReportAssets = (r) => {
        if (!r) return;
        const key = getReportKey(r);
        let bucket = assetsByKey.get(key);
        if (!bucket) {
          bucket = { photos: [], folders: [], folderUrls: [], barcode: null, rmaNumber: r.rma_number || null };
          assetsByKey.set(key, bucket);
        }
        if (r.rma_number && !bucket.rmaNumber) bucket.rmaNumber = r.rma_number;
        if (r.barcode && !bucket.barcode) bucket.barcode = r.barcode;
        if (r.google_drive_folder_id) bucket.folders.push(r.google_drive_folder_id);
        if (r.google_drive_folder_url) bucket.folderUrls.push(r.google_drive_folder_url);

        const candidates = [r.photos, r.paperwork_photos, r.proof_photos, r.photo_url, r.image_url, r.photo];
        candidates.forEach(cand => {
          if (!cand) return;
          if (Array.isArray(cand)) {
            bucket.photos.push(...cand);
          } else if (typeof cand === 'string') {
            if (cand.startsWith('[') && cand.endsWith(']')) {
              try {
                const parsed = JSON.parse(cand);
                if (Array.isArray(parsed)) bucket.photos.push(...parsed);
                else bucket.photos.push(cand);
              } catch {
                bucket.photos.push(cand);
              }
            } else {
              bucket.photos.push(cand);
            }
          }
        });
      };

      const numericReportMap = new Map();
      const nonNumericReports = [];
      for (const r of reportsList) {
        if (!r) continue;
        harvestReportAssets(r);
        if (r.id !== undefined && r.id !== null && /^\d+$/.test(String(r.id))) {
          const numId = Number(r.id);
          if (!numericReportMap.has(numId)) {
            numericReportMap.set(numId, r);
          }
        } else if (r.rma_number) {
          nonNumericReports.push(r);
        }
      }

      const numericIds = Array.from(numericReportMap.keys());
      const numericChunks = chunkArray(numericIds, DB_CHUNK_SIZE);

      // 1. Narrow chunked SELECT (never SELECT *) to harvest paperwork_photos & Google Drive folder IDs
      for (const idChunk of numericChunks) {
        try {
          const { data: dbRecords } = await supabase
            .from('rma_reports')
            .select('id, rma_number, barcode, photos, paperwork_photos, google_drive_folder_id, google_drive_folder_url')
            .in('id', idChunk);
          if (Array.isArray(dbRecords)) {
            dbRecords.forEach(harvestReportAssets);
          }
        } catch (e) {
          console.warn('[Bulk Delete Asset Harvest Notice]:', e.message);
        }
      }

      const deletedIds = [];
      const deletedRmaNumbers = [];
      const deletedKeys = new Set();
      const failedItems = [];
      const isRlsError = (err) => {
        if (!err) return false;
        const msg = String(err.message || '');
        return err.code === '42501' || /row-level security|permission denied|policy/i.test(msg);
      };

      // 2. Chunked split-child unlinking + bulk hard-delete for numeric IDs
      for (const idChunk of numericChunks) {
        try {
          await supabase
            .from('rma_reports')
            .update({ parent_rma_id: null })
            .in('parent_rma_id', idChunk);
        } catch (unlinkErr) {
          console.warn('[Bulk Unlink Split Children Notice]:', unlinkErr.message);
        }

        try {
          const { error } = await supabase
            .from('rma_reports')
            .delete()
            .in('id', idChunk)
            .select('id');

          if (!error) {
            for (const numId of idChunk) {
              const rep = numericReportMap.get(numId);
              deletedIds.push(numId);
              deletedKeys.add(`id:${numId}`);
              if (rep?.rma_number) deletedRmaNumbers.push(rep.rma_number);
            }
          } else if (isRlsError(error)) {
            console.warn('Hard delete blocked by RLS, executing soft-delete fallback in bulk:', error.message);
            const { error: softErr } = await supabase
              .from('rma_reports')
              .update({ status: 'deleted' })
              .in('id', idChunk);
            if (!softErr) {
              for (const numId of idChunk) {
                const rep = numericReportMap.get(numId);
                deletedIds.push(numId);
                deletedKeys.add(`id:${numId}`);
                if (rep?.rma_number) deletedRmaNumbers.push(rep.rma_number);
              }
            } else {
              for (const numId of idChunk) {
                const rep = numericReportMap.get(numId);
                failedItems.push({ id: numId, rma_number: rep?.rma_number || null, error: softErr.message || 'Soft delete fallback failed' });
              }
            }
          } else {
            for (const numId of idChunk) {
              const rep = numericReportMap.get(numId);
              failedItems.push({ id: numId, rma_number: rep?.rma_number || null, error: error.message || 'Bulk hard delete failed' });
            }
          }
        } catch (chunkErr) {
          for (const numId of idChunk) {
            const rep = numericReportMap.get(numId);
            failedItems.push({ id: numId, rma_number: rep?.rma_number || null, error: chunkErr?.message || 'Bulk hard delete exception' });
          }
        }
      }

      // 3. Fallback deletes for any legacy rows lacking numeric IDs
      for (const rem of nonNumericReports) {
        const key = getReportKey(rem);
        try {
          let q = supabase.from('rma_reports').delete().eq('rma_number', rem.rma_number);
          if (rem.rma_type) q = q.eq('rma_type', rem.rma_type);
          const { error } = await q.select('id');
          if (!error) {
            deletedKeys.add(key);
            deletedRmaNumbers.push(rem.rma_number);
          } else if (isRlsError(error)) {
            let sq = supabase.from('rma_reports').update({ status: 'deleted' }).eq('rma_number', rem.rma_number);
            if (rem.rma_type) sq = sq.eq('rma_type', rem.rma_type);
            const { error: softErr } = await sq;
            if (!softErr) {
              deletedKeys.add(key);
              deletedRmaNumbers.push(rem.rma_number);
            } else {
              failedItems.push({ id: rem.id || null, rma_number: rem.rma_number, error: softErr.message || 'Soft delete fallback failed' });
            }
          } else {
            failedItems.push({ id: rem.id || null, rma_number: rem.rma_number, error: error.message || 'Delete failed' });
          }
        } catch (remErr) {
          failedItems.push({ id: rem.id || null, rma_number: rem.rma_number, error: remErr?.message || 'Delete exception' });
        }
      }

      // 4. Batched orphan unverified product cleanup (zero N+1 queries)
      const deletedBarcodes = new Set();
      const allPhotos = [];
      const allFolders = [];
      const allFolderUrls = [];
      for (const key of deletedKeys) {
        const bucket = assetsByKey.get(key);
        if (!bucket) continue;
        if (bucket.barcode) deletedBarcodes.add(bucket.barcode);
        allPhotos.push(...bucket.photos);
        allFolders.push(...bucket.folders);
        allFolderUrls.push(...bucket.folderUrls);
      }

      const uniqueBarcodes = Array.from(deletedBarcodes);
      for (const bcChunk of chunkArray(uniqueBarcodes, DB_CHUNK_SIZE)) {
        try {
          const { data: stillUsed } = await supabase
            .from('rma_reports')
            .select('barcode')
            .in('barcode', bcChunk)
            .not('status', 'eq', 'deleted');
          const activeSet = new Set((stillUsed || []).map(r => r.barcode).filter(Boolean));
          const orphanBarcodes = bcChunk.filter(bc => !activeSet.has(bc));
          if (orphanBarcodes.length > 0) {
            await supabase
              .from('products')
              .delete()
              .in('barcode', orphanBarcodes)
              .eq('is_verified', false);
          }
        } catch (orphanErr) {
          console.warn('[Bulk Orphan Product Cleanup Notice]:', orphanErr.message);
        }
      }

      // 5. Delete stored photos & Google Drive folders strictly for confirmed-deleted reports
      const cleanPhotos = [...new Set(allPhotos.filter(Boolean))];
      const cleanFolders = [...new Set(allFolders.filter(Boolean))];
      const cleanFolderUrls = [...new Set(allFolderUrls.filter(Boolean))];
      const cleanRmaNumbers = [...new Set(deletedRmaNumbers.filter(Boolean))];

      if (deletedKeys.size > 0) {
        await this.deleteStoredImages(cleanPhotos, cleanFolders, cleanFolderUrls, { rmaNumbers: cleanRmaNumbers });
      }

      const deletedCount = deletedKeys.size;
      const failedCount = failedItems.length;
      if (deletedCount > 0) {
        this.notifyChange('reports-bulk-deleted', { count: deletedCount, deletedIds, failedCount });
      }
      return {
        success: failedCount === 0,
        count: deletedCount,
        deletedCount,
        failedCount,
        deletedIds,
        deletedRmaNumbers: cleanRmaNumbers,
        failedItems
      };
    });
  },

  /**
   * Get unique list of verified and recorded suppliers across catalog and returns,
   * strictly isolated between Test Mode and Live Mode.
   */
  async getUniqueSuppliers({ isTestMode = false, forceRefresh = false } = {}) {
    const modeIsTest = Boolean(isTestMode);
    const modeKey = modeIsTest ? 'test' : 'live';
    const now = Date.now();
    this._uniqueSuppliersCache = this._uniqueSuppliersCache || { live: null, test: null };
    this._uniqueSuppliersCacheAt = this._uniqueSuppliersCacheAt || { live: 0, test: 0 };
    this._uniqueSuppliersInFlight = this._uniqueSuppliersInFlight || { live: null, test: null };

    if (!forceRefresh && Array.isArray(this._uniqueSuppliersCache[modeKey]) && now - this._uniqueSuppliersCacheAt[modeKey] < 120_000) {
      return this._uniqueSuppliersCache[modeKey];
    }
    if (!forceRefresh && this._uniqueSuppliersInFlight[modeKey]) {
      return this._uniqueSuppliersInFlight[modeKey];
    }

    const task = (async () => {
      const defaultSuppliers = [
        'Savemore',
        'Walter Mart',
        'SM Supermarket',
        'Puregold',
        'Robinsons Supermarket',
        'Mondelez',
        'Universal Robina Corporation (URC)',
        'Bonita',
        'Keysys',
        'A2Z2GO',
        'Pingcon Marketing'
      ];

      // Strict Test vs. Live isolation: never seed live default brands in Test Mode
      const supplierSet = new Set(modeIsTest ? [] : defaultSuppliers);

      try {
        // 1. Live Mode only: fetch from live Supabase public.products master catalog
        if (!modeIsTest) {
          const { data: prodData } = await supabase
            .from('products')
            .select('supplier_name')
            .limit(200);

          if (prodData && Array.isArray(prodData)) {
            prodData.forEach(p => {
              if (p.supplier_name && p.supplier_name.trim() && p.supplier_name !== 'Pending Assignment') {
                supplierSet.add(p.supplier_name.trim());
              }
            });
          }
        }

        // 2. Fetch from mode-isolated Supplier Directory (rma_settings.test_supplier_directory vs supplier_directory)
        try {
          const dirEntries = await supplierDirectoryService.loadDirectory({ isTestMode: modeIsTest });
          if (Array.isArray(dirEntries)) {
            dirEntries.forEach(entry => {
              const name = String(entry?.supplier_name || entry?.supplierName || '').trim();
              if (name && isRealSupplierName(name)) {
                supplierSet.add(name);
              }
            });
          }
        } catch (dirErr) {
          console.warn('Notice loading supplier directory for unique suppliers:', dirErr);
        }

        // 3. Fetch from Supabase rma_reports — strictly filtered by Test vs Live mode
        const { data: reportData } = await supabase
          .from('rma_reports')
          .select('supplier_name, rma_number, notes, ai_document_metadata')
          .limit(300);

        if (reportData && Array.isArray(reportData)) {
          reportData.forEach(r => {
            if (Boolean(isTestRecord(r)) !== modeIsTest) return;
            if (r.supplier_name && r.supplier_name.trim() && r.supplier_name !== 'Pending Assignment') {
              supplierSet.add(r.supplier_name.trim());
            }
          });
        }
      } catch (e) {
        console.warn('Notice loading unique suppliers:', e);
      } finally {
        this._uniqueSuppliersInFlight[modeKey] = null;
      }

      const sorted = Array.from(supplierSet).sort((a, b) => a.localeCompare(b));
      this._uniqueSuppliersCache[modeKey] = sorted;
      this._uniqueSuppliersCacheAt[modeKey] = Date.now();
      return sorted;
    })();

    this._uniqueSuppliersInFlight[modeKey] = task;
    return task;
  },

  /**
   * Shared lifecycle mutator for Trash / Archive / Restore.
   * Updates the single RMA record cleanly without touching split children (-B, -C).
   */
  async _updateReportLifecycleState(id, rmaNumber, { buildMeta, auditAction, auditStage, auditNotes, eventName }) {
    return enqueueLifecycleOp(async () => {
      if (!id && !rmaNumber) return false;
      const cleanId = id && /^\d+$/.test(String(id)) ? parseInt(id, 10) : null;

      let targetRows = [];
      if (cleanId) {
        const { data } = await supabase
          .from('rma_reports')
          .select('id, rma_number, parent_rma_id, ai_document_metadata, audit_trail')
          .eq('id', cleanId)
          .limit(1);
        if (Array.isArray(data)) targetRows = data;
      }

      const resolvedRma = rmaNumber || targetRows[0]?.rma_number || null;
      if (targetRows.length === 0 && resolvedRma) {
        const { data } = await supabase
          .from('rma_reports')
          .select('id, rma_number, parent_rma_id, ai_document_metadata, audit_trail')
          .eq('rma_number', resolvedRma)
          .limit(1);
        if (Array.isArray(data)) targetRows = data;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const auditEntry = {
        timestamp: nowIso,
        action: auditAction,
        stage: auditStage,
        actor: auditNotes?.actor || 'Staff',
        notes: typeof auditNotes === 'string' ? auditNotes : auditNotes?.text || ''
      };

      for (const row of targetRows) {
        const updatedMeta = buildMeta(row.ai_document_metadata || {}, now, nowIso);
        const existingAudit = Array.isArray(row.audit_trail) ? row.audit_trail : [];
        const { error } = await supabase
          .from('rma_reports')
          .update({
            ai_document_metadata: updatedMeta,
            audit_trail: [...existingAudit, auditEntry]
          })
          .eq('id', row.id);
        if (error) throw error;
      }

      if (targetRows.length === 0 && resolvedRma) {
        const { error } = await supabase
          .from('rma_reports')
          .update({
            ai_document_metadata: buildMeta({}, now, nowIso),
            audit_trail: [auditEntry]
          })
          .eq('rma_number', resolvedRma);
        if (error) throw error;
      }

      this.notifyChange(eventName, { id: cleanId || targetRows[0]?.id, rmaNumber: resolvedRma });
      return true;
    });
  },

  /**
   * Reliably persists uploaded proof photos, paperwork photos, and Google Drive folder links
   * onto an existing rma_reports row.
   * - Checks Supabase { data, error } explicitly (never silently ignores failed PATCHes)
   * - Retries transient network/timeout failures with backoff
   * - Strips optional unmigrated columns if reported by PostgREST schema cache
   * - Falls back to matching by rma_number if numeric id is absent
   * - Falls back to server-side /api/upload-photo (action: 'sync_report_photos') if direct browser->Supabase PATCH fails
   */
  async syncReportMedia(
    { id = null, rmaNumber = null, rma_number = null } = {},
    {
      photos = undefined,
      paperwork_photos = undefined,
      google_drive_folder_url = null,
      google_drive_folder_id = null,
      audit_trail = undefined,
      clearMediaPending = false,
      existingMetadata = null,
      mergeExisting = true
    } = {}
  ) {
    const cleanId = id !== null && id !== undefined && /^\d+$/.test(String(id).trim())
      ? parseInt(String(id).trim(), 10)
      : null;
    const cleanRma = String(rmaNumber || rma_number || '').trim() || null;
    if (!cleanId && !cleanRma) {
      throw new Error('Cannot sync report media: missing report ID or RMA number.');
    }

    const cleanList = (val) => {
      if (val === undefined) return undefined;
      const arr = Array.isArray(val) ? val : (val ? [val] : []);
      return sanitizeRemotePhotoList(arr);
    };

    const rawPhotosCount = Array.isArray(photos) ? photos.filter(Boolean).length : (photos ? 1 : 0);
    const rawPaperworkCount = Array.isArray(paperwork_photos) ? paperwork_photos.filter(Boolean).length : (paperwork_photos ? 1 : 0);
    const nextPhotos = cleanList(photos);
    const nextPaperwork = cleanList(paperwork_photos);

    // Guard against silent data-loss: never strip base64 inputs into [] and report success
    if (rawPhotosCount > 0 && (!Array.isArray(nextPhotos) || nextPhotos.length === 0)) {
      throw new Error('Refusing to sync report photos: no valid remote photo URLs provided (base64 data URLs are not allowed).');
    }
    if (rawPaperworkCount > 0 && (!Array.isArray(nextPaperwork) || nextPaperwork.length === 0)) {
      throw new Error('Refusing to sync paperwork photos: no valid remote photo URLs provided (base64 data URLs are not allowed).');
    }

    const basePayload = {};
    if (nextPhotos !== undefined) basePayload.photos = nextPhotos;
    if (nextPaperwork !== undefined) basePayload.paperwork_photos = nextPaperwork;
    if (google_drive_folder_url) basePayload.google_drive_folder_url = String(google_drive_folder_url).trim();
    if (google_drive_folder_id) basePayload.google_drive_folder_id = String(google_drive_folder_id).trim();
    if (Array.isArray(audit_trail)) basePayload.audit_trail = audit_trail;
    if (clearMediaPending && existingMetadata && typeof existingMetadata === 'object') {
      basePayload.ai_document_metadata = stripInlineBase64FromMetadata({
        ...existingMetadata,
        media_upload_pending: false
      });
    }

    if (Object.keys(basePayload).length === 0) {
      return null;
    }

    const verifyPersistedMedia = (row) => {
      if (!row || typeof row !== 'object') return false;
      if (Array.isArray(nextPhotos) && nextPhotos.length > 0) {
        const persisted = sanitizeRemotePhotoList(row.photos);
        if (persisted.length === 0) return false;
      }
      if (Array.isArray(nextPaperwork) && nextPaperwork.length > 0) {
        const persistedPw = sanitizeRemotePhotoList(row.paperwork_photos);
        if (persistedPw.length === 0) return false;
      }
      return true;
    };

    // Resolve canonical numeric row ID if only rma_number was provided (prevents maybeSingle failures on legacy dupes)
    let resolvedRowId = cleanId;
    if (!resolvedRowId && cleanRma) {
      const existing = await this._findExistingReportByRmaNumber(cleanRma);
      if (existing?.id) resolvedRowId = existing.id;
    }

    let currentPayload = { ...basePayload };
    let lastError = null;

    // 1. Direct Supabase PATCH with bounded 12s timeout, retry & missing-column stripping
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let query = supabase.from('rma_reports').update(currentPayload);
        query = resolvedRowId ? query.eq('id', resolvedRowId) : query.eq('rma_number', cleanRma);
        const { data, error } = await withTimeout(
          query.select('*').maybeSingle(),
          12000,
          `Sync report media (${cleanRma || resolvedRowId})`
        );
        if (!error) {
          if (data && verifyPersistedMedia(data)) return data;
          if (data && !verifyPersistedMedia(data)) {
            lastError = new Error('Database update returned row without persisted remote photo URLs.');
          } else if (resolvedRowId && cleanRma) {
            const { data: byRma, error: byRmaErr } = await withTimeout(
              supabase
                .from('rma_reports')
                .update(currentPayload)
                .eq('rma_number', cleanRma)
                .select('*')
                .limit(1)
                .maybeSingle(),
              12000,
              `Sync report media by RMA (${cleanRma})`
            );
            if (!byRmaErr && byRma && verifyPersistedMedia(byRma)) return byRma;
            if (byRmaErr) lastError = byRmaErr;
          }
        } else {
          lastError = error;
          const msg = String(error.message || '');
          const colMatch =
            msg.match(/Could not find the '([^']+)' column/i) ||
            msg.match(/column rma_reports\.([a-zA-Z0-9_]+) does not exist/i);
          if (colMatch && colMatch[1] && colMatch[1] in currentPayload && colMatch[1] !== 'photos') {
            delete currentPayload[colMatch[1]];
            continue;
          }
        }
      } catch (err) {
        lastError = err;
      }

      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      }
    }

    // 2. Server-side fallback via Vercel /api/upload-photo (15s bounded timeout, bypasses browser->Supabase timeouts)
    try {
      const apiRes = await fetchWithTimeout(
        '/api/upload-photo',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_report_photos',
            reportId: resolvedRowId,
            rmaNumber: cleanRma,
            photos: nextPhotos,
            paperwork_photos: nextPaperwork,
            google_drive_folder_url: google_drive_folder_url || null,
            google_drive_folder_id: google_drive_folder_id || null,
            audit_trail: Array.isArray(audit_trail) ? audit_trail : undefined,
            clearMediaPending: Boolean(clearMediaPending),
            mergeExisting
          })
        },
        15000,
        'Server photo sync'
      );
      if (apiRes.ok) {
        const apiJson = await apiRes.json();
        if (apiJson?.success && apiJson.report && verifyPersistedMedia(apiJson.report)) {
          return apiJson.report;
        }
        if (apiJson?.success && !verifyPersistedMedia(apiJson.report)) {
          lastError = new Error('Server photo sync did not confirm persisted remote photo URLs.');
        } else if (apiJson?.error) {
          lastError = new Error(apiJson.error);
        }
      } else {
        const errText = await apiRes.text().catch(() => '');
        lastError = new Error(errText || `Server photo sync failed (HTTP ${apiRes.status})`);
      }
    } catch (apiErr) {
      if (!lastError) lastError = apiErr;
    }

    throw lastError || new Error('Failed to persist report photos to database.');
  },

  /**
   * Appends newly uploaded evidence photo URLs to an existing recorded RMA report
   * (Customer Hub, Supplier RTV, or Test Mode Sandbox).
   */
  async appendReportPhotos(report, newPhotoUrls = [], { googleDriveFolderUrl = null, googleDriveFolderId = null, actorName = 'Staff' } = {}) {
    if (!report || (!report.id && !report.rma_number)) {
      throw new Error('Cannot attach photos: missing RMA report identifier.');
    }
    const cleanNewUrls = sanitizeRemotePhotoList(Array.isArray(newPhotoUrls) ? newPhotoUrls : [newPhotoUrls]);
    if (cleanNewUrls.length === 0) {
      return report;
    }

    const existingPhotos = Array.isArray(report.photos)
      ? report.photos
      : (Array.isArray(report.photo_urls) ? report.photo_urls : (report.photo_url ? [report.photo_url] : []));
    const mergedPhotos = sanitizeRemotePhotoList([...existingPhotos, ...cleanNewUrls]);
    const mergedDriveFolder = report.google_drive_folder_url || googleDriveFolderUrl || null;
    const mergedDriveFolderId = report.google_drive_folder_id || googleDriveFolderId || null;

    const nowIso = new Date().toISOString();
    const existingAudit = Array.isArray(report.audit_trail) ? report.audit_trail : [];
    const auditEntry = {
      timestamp: nowIso,
      action: 'EVIDENCE_PHOTOS_ADDED',
      stage: report.status || 'Updated',
      actor: actorName || 'Staff',
      notes: `Uploaded ${cleanNewUrls.length} additional evidence photo${cleanNewUrls.length === 1 ? '' : 's'} (total: ${mergedPhotos.length}).`
    };
    const nextAudit = [...existingAudit, auditEntry];

    const data = await this.syncReportMedia(
      { id: report.id, rmaNumber: report.rma_number },
      {
        photos: mergedPhotos,
        google_drive_folder_url: mergedDriveFolder,
        google_drive_folder_id: mergedDriveFolderId,
        audit_trail: nextAudit,
        mergeExisting: true
      }
    );

    const updated = data || {
      ...report,
      photos: mergedPhotos,
      ...(mergedDriveFolder ? { google_drive_folder_url: mergedDriveFolder } : {}),
      ...(mergedDriveFolderId ? { google_drive_folder_id: mergedDriveFolderId } : {}),
      audit_trail: nextAudit,
      photo_urls: mergedPhotos
    };
    this.notifyChange('report-updated', { id: updated.id, rmaNumber: updated.rma_number, report: updated });
    return updated;
  },

  /**
   * Persist initial RMA alert email dispatch / manual resend result to both
   * `audit_trail` and `ai_document_metadata.initial_rma_email` without overwriting
   * existing lazy-loaded audit trail history.
   */
  async recordInitialRmaEmailEvent(report, eventDetails = {}) {
    if (!report || (!report.id && !report.rma_number)) {
      return report || null;
    }

    const nowIso = new Date().toISOString();
    const isManualResend = Boolean(eventDetails.isManualResend);
    const success = Boolean(eventDetails.success);
    const testMode = Boolean(eventDetails.testMode);
    const actorName = String(eventDetails.actorName || (isManualResend ? 'Admin' : 'Automated New RMA Alert')).trim();
    const errorMessage = success
      ? null
      : String(eventDetails.error || eventDetails.message || 'Email delivery failed').trim();

    const normalizeRecipientList = (raw) => {
      if (!raw) return [];
      const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
      return Array.from(new Set(
        items.map((e) => String(e || '').trim().toLowerCase()).filter((e) => e.includes('@'))
      ));
    };

    const deliveredToList = normalizeRecipientList(eventDetails.deliveredTo ?? eventDetails.resolvedToList);
    const deliveredCcList = normalizeRecipientList(eventDetails.deliveredCc ?? eventDetails.resolvedCcList)
      .filter((e) => !deliveredToList.includes(e));

    const modeTag = testMode ? 'Test Mode Sandbox' : 'Live Production';
    const recipientSummary = [
      deliveredToList.length > 0 ? `To: ${deliveredToList.join(', ')}` : '',
      deliveredCcList.length > 0 ? `CC: ${deliveredCcList.join(', ')}` : ''
    ].filter(Boolean).join(' • ') || 'No recipients resolved';

    const action = isManualResend
      ? (success ? 'INITIAL_RMA_EMAIL_RESENT' : 'INITIAL_RMA_EMAIL_RESEND_FAILED')
      : (success ? 'INITIAL_RMA_EMAIL_SENT' : 'INITIAL_RMA_EMAIL_FAILED');

    const summaryNote = success
      ? `${isManualResend ? 'Manually resent' : 'Auto-sent'} initial RMA alert (${modeTag}) • ${recipientSummary}${eventDetails.hasXlsxMirror ? ' • .xlsx mirror attached' : ''}`
      : `${isManualResend ? 'Manual resend' : 'Auto-send'} failed (${modeTag}) • ${recipientSummary} • Error: ${errorMessage}`;

    const auditEntry = {
      timestamp: nowIso,
      action,
      stage: report.status || 'pending',
      actor: actorName,
      result: success ? 'sent' : 'failed',
      mode: testMode ? 'test' : 'live',
      recipients: {
        to: deliveredToList,
        cc: deliveredCcList
      },
      message_id: eventDetails.messageId || null,
      error: errorMessage,
      note: summaryNote,
      notes: summaryNote
    };

    // Fetch latest row so we never clobber lazy-loaded audit_trail or concurrent ai_document_metadata updates
    let existingRow = null;
    try {
      let query = supabase
        .from('rma_reports')
        .select('id, rma_number, ai_document_metadata, audit_trail');
      if (report.id) {
        query = query.eq('id', report.id);
      } else {
        query = query.eq('rma_number', report.rma_number);
      }
      const { data } = await query.maybeSingle();
      if (data) existingRow = data;
    } catch { }

    const baseMeta = (existingRow?.ai_document_metadata && typeof existingRow.ai_document_metadata === 'object')
      ? { ...existingRow.ai_document_metadata }
      : ((report.ai_document_metadata && typeof report.ai_document_metadata === 'object') ? { ...report.ai_document_metadata } : {});

    const prevEmailMeta = (baseMeta.initial_rma_email && typeof baseMeta.initial_rma_email === 'object')
      ? baseMeta.initial_rma_email
      : {};

    baseMeta.initial_rma_email = {
      status: success ? (isManualResend ? 'resent' : 'sent') : 'failed',
      last_sent_at: success ? nowIso : (prevEmailMeta.last_sent_at || null),
      last_attempt_at: nowIso,
      last_actor: actorName,
      last_trigger: isManualResend ? 'manual_resend' : 'auto_initial',
      last_mode: testMode ? 'test' : 'live',
      last_recipients_to: deliveredToList,
      last_recipients_cc: deliveredCcList,
      last_message_id: eventDetails.messageId || prevEmailMeta.last_message_id || null,
      last_error: errorMessage,
      resend_count: (Number(prevEmailMeta.resend_count) || 0) + (isManualResend && success ? 1 : 0)
    };

    const existingAudit = Array.isArray(existingRow?.audit_trail)
      ? existingRow.audit_trail
      : (Array.isArray(report.audit_trail) ? report.audit_trail : []);
    const nextAudit = [...existingAudit, auditEntry];

    const targetId = existingRow?.id || report.id;
    let persistedRow = null;
    try {
      let updateQuery = supabase
        .from('rma_reports')
        .update({
          ai_document_metadata: baseMeta,
          audit_trail: nextAudit
        });
      updateQuery = targetId ? updateQuery.eq('id', targetId) : updateQuery.eq('rma_number', report.rma_number);
      const { data, error } = await updateQuery.select().maybeSingle();
      if (error && String(error.message || '').toLowerCase().includes('audit_trail')) {
        let fbQuery = supabase
          .from('rma_reports')
          .update({ ai_document_metadata: baseMeta });
        fbQuery = targetId ? fbQuery.eq('id', targetId) : fbQuery.eq('rma_number', report.rma_number);
        const fbRes = await fbQuery.select().maybeSingle();
        if (!fbRes.error && fbRes.data) persistedRow = fbRes.data;
      } else if (!error && data) {
        persistedRow = data;
      }
    } catch (persistErr) {
      console.warn('Notice persisting initial RMA email audit log:', persistErr?.message || persistErr);
    }

    const updated = {
      ...report,
      ...(persistedRow || {}),
      ai_document_metadata: persistedRow?.ai_document_metadata || baseMeta,
      audit_trail: Array.isArray(persistedRow?.audit_trail) ? persistedRow.audit_trail : nextAudit
    };

    this.notifyChange('report-updated', {
      id: updated.id,
      rmaNumber: updated.rma_number,
      report: updated
    });
    return updated;
  },

  /**
   * Manually re-trigger the exact initial RMA alert email for an individual RMA
   * and persist the delivery outcome into `audit_trail` & `ai_document_metadata`.
   */
  async resendInitialRmaEmail(report, { isTestMode = false, actorName = 'Admin' } = {}) {
    if (!report || (!report.id && !report.rma_number)) {
      return { success: false, error: 'Missing RMA report record.', updatedReport: report || null };
    }

    const dispatchResult = await notificationService.sendRMANotification(report, isTestMode, {
      isManualResend: true,
      actorName
    });

    const updatedReport = await this.recordInitialRmaEmailEvent(report, {
      ...dispatchResult,
      isManualResend: true,
      actorName
    });

    return {
      success: Boolean(dispatchResult?.success),
      error: dispatchResult?.success ? null : (dispatchResult?.error || dispatchResult?.message || 'Failed to resend initial RMA email.'),
      dispatchResult,
      updatedReport
    };
  },

  /**
   * ENTERPRISE SOFT-DELETE: Move report to 30-Day Trash Bin (<100ms instant execution)
   */
  async moveReportToTrash(id, rmaNumber, actorName = 'Staff') {
    try {
      let scheduledPurge = '';
      return await this._updateReportLifecycleState(id, rmaNumber, {
        buildMeta: (existingMeta, now, nowIso) => {
          const purgeAfter = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
          scheduledPurge = purgeAfter;
          return {
            ...existingMeta,
            is_trashed: true,
            is_archived: false,
            trashed_at: nowIso,
            trashed_by: actorName,
            purge_after: purgeAfter
          };
        },
        auditAction: 'MOVED_TO_TRASH',
        auditStage: 'TRASH_BIN',
        auditNotes: {
          actor: actorName,
          text: `Moved to 30-day Trash Bin by ${actorName}. Auto-purge scheduled (${scheduledPurge || '30 days'})`
        },
        eventName: 'report-trashed'
      });
    } catch (e) {
      console.error('moveReportToTrash error:', e);
      throw e;
    }
  },

  /**
   * ENTERPRISE ARCHIVE: Store report in Archive Vault indefinitely
   */
  async archiveReport(id, rmaNumber, actorName = 'Staff') {
    try {
      return await this._updateReportLifecycleState(id, rmaNumber, {
        buildMeta: (existingMeta, _now, nowIso) => ({
          ...existingMeta,
          is_archived: true,
          is_trashed: false,
          archived_at: nowIso,
          archived_by: actorName
        }),
        auditAction: 'ARCHIVED',
        auditStage: 'ARCHIVE_VAULT',
        auditNotes: { actor: actorName, text: `Archived into Enterprise Vault by ${actorName}` },
        eventName: 'report-archived'
      });
    } catch (e) {
      console.error('archiveReport error:', e);
      throw e;
    }
  },

  /**
   * RESTORE REPORT: Return record from Trash or Archive back to active hub
   */
  async restoreReport(id, rmaNumber, actorName = 'Staff') {
    try {
      return await this._updateReportLifecycleState(id, rmaNumber, {
        buildMeta: (existingMeta) => {
          const updatedMeta = { ...existingMeta };
          delete updatedMeta.is_trashed;
          delete updatedMeta.trashed_at;
          delete updatedMeta.trashed_by;
          delete updatedMeta.purge_after;
          delete updatedMeta.is_archived;
          delete updatedMeta.archived_at;
          delete updatedMeta.archived_by;
          return updatedMeta;
        },
        auditAction: 'RESTORED',
        auditStage: 'ACTIVE_HUB',
        auditNotes: { actor: actorName, text: `Restored back to active hub by ${actorName}` },
        eventName: 'report-restored'
      });
    } catch (e) {
      console.error('restoreReport error:', e);
      throw e;
    }
  },

  /**
   * PERMANENT HARD-DELETE: Clean up from database and delete storage photos
   */
  async permanentlyDeleteReport(id, rmaNumber, item = null) {
    return enqueueLifecycleOp(() => this.deleteReport(id, rmaNumber, item));
  },

  /**
   * BULK MOVE TO TRASH
   */
  async moveMultipleReportsToTrash(reportsList, actorName = 'Staff') {
    if (!Array.isArray(reportsList) || reportsList.length === 0) return true;
    for (const r of reportsList) {
      try {
        await this.moveReportToTrash(r.id, r.rma_number, actorName);
      } catch (e) {
        console.warn(`Failed moving report ${r.rma_number} to trash:`, e);
      }
    }
    this.notifyChange('reports-bulk-trashed', { count: reportsList.length });
    return true;
  },

  /**
   * BULK ARCHIVE
   */
  async archiveMultipleReports(reportsList, actorName = 'Staff') {
    if (!Array.isArray(reportsList) || reportsList.length === 0) return true;
    for (const r of reportsList) {
      try {
        await this.archiveReport(r.id, r.rma_number, actorName);
      } catch (e) {
        console.warn(`Failed archiving report ${r.rma_number}:`, e);
      }
    }
    this.notifyChange('reports-bulk-archived', { count: reportsList.length });
    return true;
  },

  /**
   * AUTO-PURGE EXPIRED TRASH: Automatically hard-delete any trashed items past 30 days in bulk
   */
  async autoPurgeExpiredTrash(reportsList) {
    if (!Array.isArray(reportsList) || reportsList.length === 0) return;
    const expired = reportsList.filter(r => isTrashedRecord(r) && getTrashDaysRemaining(r) <= 0);
    if (expired.length === 0) return;

    console.info(`[Auto-Purge]: Found ${expired.length} expired trashed items past 30 days. Purging in bulk...`);
    try {
      const result = await this.deleteMultipleReports(expired);
      if (result.failedCount > 0) {
        console.warn(`[Auto-Purge Notice]: Purged ${result.deletedCount} expired item(s), ${result.failedCount} failed.`);
      }
    } catch (err) {
      console.warn('[Auto-Purge Notice]: Bulk auto-purge failed:', err);
    }
  },

  async _resolveLatestRmaParentRow(report) {
    const cleanId = (report?.id && /^\d+$/.test(String(report.id))) ? Number(report.id) : null;
    const rmaNumber = report?.rma_number || report?.rmaNumber || null;
    if (!cleanId && !rmaNumber) {
      throw new Error('Missing RMA identifier to update.');
    }

    const fetchLatestParentRow = async () => {
      if (cleanId) {
        const { data } = await supabase.from('rma_reports').select('*').eq('id', cleanId).limit(1);
        if (Array.isArray(data) && data.length > 0) return data[0];
      }
      if (rmaNumber) {
        const { data } = await supabase
          .from('rma_reports')
          .select('*')
          .eq('rma_number', rmaNumber)
          .order('id', { ascending: true })
          .limit(5);
        if (Array.isArray(data) && data.length > 0) {
          return (
            data.find((r) => !isTrashedRecord(r)) ||
            data[0]
          );
        }
      }
      return null;
    };

    let existing = await fetchLatestParentRow();
    if (!existing && rmaNumber) {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        await new Promise((r) => setTimeout(r, 450));
        existing = await fetchLatestParentRow();
        if (existing) break;
      }
    }
    if (!existing) {
      existing = report;
    }

    const resolvedId = (existing?.id && /^\d+$/.test(String(existing.id))) ? Number(existing.id) : cleanId;
    if (!resolvedId) {
      throw new Error(`RMA "${rmaNumber || ''}" is still syncing to the database. Please try again in a moment.`);
    }

    return { existing, resolvedId, rmaNumber };
  },

  /**
   * Saves Simple 4-Option Supplier RTV Choice & Pickup Verification Metadata
   * Handles supplier name assignment, disposition/status/bin auto-sync,
   * Drive folder sync, and automatic 'picked_up' tagging when A4 handover form is finalized.
   */
  async saveSimpleSupplierRtvDisposition(report, payload = {}) {
    const { existing, resolvedId, rmaNumber } = await this._resolveLatestRmaParentRow(report);

    const existingMeta = (existing?.ai_document_metadata && typeof existing.ai_document_metadata === 'object')
      ? { ...existing.ai_document_metadata }
      : {};
    const recordIsTest = Boolean(isTestRecord(existing) || isTestRecord(report));
    const nowIso = new Date().toISOString();

    const updatedMeta = {
      ...existingMeta,
      ...(payload.metadataPatch || {}),
      ...(recordIsTest ? { is_test: true, test_mode: true } : {})
    };
    if (payload.clearWorkflowResolution) {
      delete updatedMeta.workflow_resolution;
      delete updatedMeta.resolved_at;
      delete updatedMeta.resolved_by;
    }

    const isSupplierRtvRow = (payload.rma_type || existing?.rma_type) === 'supplier_outbound';
    const prevFollowUp = (existingMeta.follow_up && typeof existingMeta.follow_up === 'object')
      ? { ...existingMeta.follow_up }
      : {};
    const isPickupRecorded = payload.status === 'picked_up' || Boolean(payload.metadataPatch?.supplier_pickup?.picked_up_at);

    if (isSupplierRtvRow) {
      if (isPickupRecorded) {
        updatedMeta.follow_up = {
          ...prevFollowUp,
          enabled: false,
          picked_up_at: payload.metadataPatch?.supplier_pickup?.picked_up_at || prevFollowUp.picked_up_at || nowIso,
          case_closed_at: prevFollowUp.case_closed_at || nowIso,
          ...(payload.markCaseClosedEmailSent ? { case_closed_email_sent_at: prevFollowUp.case_closed_email_sent_at || nowIso } : {}),
          case_status: 'picked_up_closed'
        };
      } else if (prevFollowUp.manually_disabled !== true && prevFollowUp.enabled !== false) {
        updatedMeta.follow_up = {
          ...prevFollowUp,
          enabled: true,
          started_at: prevFollowUp.started_at || nowIso
        };
      }
    } else {
      // Customer Hub RMAs NEVER run the Supplier RTV 10-day pickup countdown or attach supplier emails
      updatedMeta.follow_up = {
        ...prevFollowUp,
        enabled: false
      };
      delete updatedMeta.follow_up.supplier_name;
      delete updatedMeta.follow_up.supplier_email_to;
      delete updatedMeta.follow_up.supplier_email_cc;
    }

    let baseNotes = String(existing?.notes || '').replace(/\s*\[REORDER:[^\]]*\]/gi, '').trim();
    const preservedNotes = recordIsTest
      ? (baseNotes.includes('[TEST_MODE]')
        ? baseNotes
        : `${baseNotes ? `${baseNotes} ` : ''}[TEST_MODE] Sandbox Return`)
      : baseNotes;

    const updates = {
      disposition: payload.disposition ?? existing?.disposition,
      status: payload.status ?? existing?.status,
      warehouse_location: payload.warehouse_location ?? existing?.warehouse_location,
      inspected_by: payload.inspected_by || payload.actorName || existing?.inspected_by || 'Staff',
      inspected_at: nowIso,
      ai_document_metadata: updatedMeta,
      ...(preservedNotes !== undefined ? { notes: preservedNotes } : {})
    };

    if (isSupplierRtvRow && payload.supplier_name && String(payload.supplier_name).trim()) {
      updates.supplier_name = String(payload.supplier_name).trim();
      Object.assign(updatedMeta, syncSupplierNameAcrossMetadata(updatedMeta, updates.supplier_name));
    } else if (!isSupplierRtvRow) {
      updates.supplier_name = null;
      if (updatedMeta.supplier_pickup && typeof updatedMeta.supplier_pickup === 'object') {
        updatedMeta.supplier_pickup = {
          ...updatedMeta.supplier_pickup,
          supplier_name: ''
        };
      }
    }
    if (payload.google_drive_folder_url) {
      updates.google_drive_folder_url = payload.google_drive_folder_url;
    }
    if (payload.google_drive_folder_id) {
      updates.google_drive_folder_id = payload.google_drive_folder_id;
    }

    // Append any newly uploaded pickup photos cleanly onto the report's photos array too (remote URLs only)
    if (Array.isArray(payload.appendPhotoUrls) && payload.appendPhotoUrls.length > 0) {
      const prevPhotos = Array.isArray(existing?.photos) ? existing.photos : [];
      updates.photos = sanitizeRemotePhotoList([...prevPhotos, ...payload.appendPhotoUrls]);
    }
    if (updates.ai_document_metadata && typeof updates.ai_document_metadata === 'object') {
      updates.ai_document_metadata = stripInlineBase64FromMetadata(updates.ai_document_metadata);
    }

    const existingAudit = Array.isArray(existing?.audit_trail) ? existing.audit_trail : [];
    updates.audit_trail = [
      ...existingAudit,
      {
        timestamp: nowIso,
        action: payload.auditAction || 'SUPPLIER_RTV_WORKFLOW_UPDATE',
        stage: String(updates.status || 'UNDER_INSPECTION').toUpperCase(),
        actor: payload.actorName || 'Staff',
        note: payload.auditNote || `Updated disposition to ${updates.disposition}`
      }
    ];

    let { data: savedRows, error: updateErr } = await supabase
      .from('rma_reports')
      .update(updates)
      .eq('id', resolvedId)
      .select();

    if (updateErr) {
      const fallback = { ...updates };
      const colMatch = updateErr.message.match(/Could not find the '([^']+)' column/i) ||
        updateErr.message.match(/column rma_reports\.([a-zA-Z0-9_]+) does not exist/i);
      if (colMatch && colMatch[1]) {
        delete fallback[colMatch[1]];
      }
      if (String(updateErr.message || '').includes('rma_reports_status_check')) {
        fallback.status = 'under_inspection';
      }
      delete fallback.google_drive_folder_id;
      const { data: retryRows, error: retryErr } = await supabase
        .from('rma_reports')
        .update(fallback)
        .eq('id', resolvedId)
        .select();
      if (retryErr) throw retryErr;
      savedRows = retryRows;
    }

    const savedRow = Array.isArray(savedRows) && savedRows.length > 0 ? savedRows[0] : null;

    try {
      const supForDir = updates.supplier_name || existing?.supplier_name;
      const toForDir = updatedMeta?.supplier_pickup?.supplier_email_to;
      const ccForDir = updatedMeta?.supplier_pickup?.supplier_email_cc;
      const phoneForDir = updatedMeta?.supplier_pickup?.contact_phone || updatedMeta?.follow_up?.supplier_contact_phone || '';
      const effectiveStream = updates.rma_type || existing?.rma_type || '';
      const dispLower = String(updates.disposition || payload?.disposition || '').toLowerCase();
      const isSupplierRtvAction = effectiveStream === 'supplier_outbound' && !dispLower.startsWith('customer_');
      if (isSupplierRtvAction && supForDir && (toForDir || ccForDir || phoneForDir)) {
        supplierDirectoryService.upsertFromSubmission(
          {
            supplier_name: supForDir,
            supplier_email_to: toForDir,
            supplier_email_cc: ccForDir,
            contact_phone: phoneForDir
          },
          { isTestMode: recordIsTest }
        ).catch(() => { });
      }
    } catch { }

    this.notifyChange('triage-updated', { id: resolvedId, rmaNumber, status: savedRow?.status || updates.status });
    return savedRow || { ...existing, ...updates, id: resolvedId };
  },

  /**
   * Lightweight, egress-safe unit price patch for 4-Choice Resolution & Accounting Form safeguards.
   * Patches ONLY `price`, `price_with_vat`, and `audit_trail` on the changed `rma_reports` row(s)
   * without triggering any full-table reloads.
   */
  async patchReportUnitPrices(edits = [], actorName = 'Staff') {
    const list = Array.isArray(edits) ? edits.filter(Boolean) : [];
    if (list.length === 0) return [];

    const nowIso = new Date().toISOString();
    const cleanActor = String(actorName || 'Staff').trim() || 'Staff';
    const patchedRows = [];

    for (const entry of list) {
      const rep = entry.report;
      if (!rep) continue;

      const pair = resolveVatPricePair({
        price: entry.price ?? 0,
        priceWithVat: entry.price_with_vat ?? entry.priceWithVat ?? 0
      });
      if (!Number.isFinite(pair.unitPriceWithVat) || pair.unitPriceWithVat <= 0) {
        throw new Error(`Unit price for ${rep.rma_number || rep.name || 'item'} must be greater than ₱0.00.`);
      }

      const prevPrice = Number(rep.price || 0);
      const prevPriceWithVat = Number(rep.price_with_vat || 0);
      if (
        Math.abs(prevPrice - pair.unitPriceNonVat) < 0.005 &&
        Math.abs(prevPriceWithVat - pair.unitPriceWithVat) < 0.005
      ) {
        patchedRows.push({
          id: rep.id,
          rma_number: rep.rma_number || rep.rmaNumber,
          rma_type: rep.rma_type,
          price: pair.unitPriceNonVat,
          price_with_vat: pair.unitPriceWithVat,
          audit_trail: Array.isArray(rep.audit_trail) ? rep.audit_trail : []
        });
        continue;
      }

      const existingAudit = Array.isArray(rep.audit_trail) ? rep.audit_trail : [];
      const nextAudit = [
        ...existingAudit,
        {
          timestamp: nowIso,
          action: 'UNIT_PRICE_PATCHED_FOR_ACCOUNTING_FORM',
          stage: String(rep.status || 'UNDER_INSPECTION').toUpperCase(),
          actor: cleanActor,
          note: `Updated unit price to ₱${pair.unitPriceWithVat.toFixed(2)} (w/ 12% VAT) / ₱${pair.unitPriceNonVat.toFixed(2)} (Non-VAT) before releasing accounting form.`
        }
      ];

      const minimalUpdates = {
        price: pair.unitPriceNonVat,
        price_with_vat: pair.unitPriceWithVat,
        audit_trail: nextAudit
      };

      const hasNumericOrUuidId = rep.id !== undefined && rep.id !== null && String(rep.id).trim() !== '';
      let query = supabase.from('rma_reports').update(minimalUpdates);
      if (hasNumericOrUuidId) {
        query = query.eq('id', rep.id);
      } else if (rep.rma_number) {
        query = query.eq('rma_number', rep.rma_number);
        if (rep.rma_type) query = query.eq('rma_type', rep.rma_type);
      } else {
        throw new Error('Cannot patch unit price: missing RMA record identifier.');
      }

      const { data: savedRow, error: patchErr } = await query
        .select('id, rma_number, rma_type, price, price_with_vat, audit_trail')
        .single();

      if (patchErr) {
        throw new Error(patchErr.message || `Failed updating unit price for ${rep.rma_number || 'item'}.`);
      }

      patchedRows.push(savedRow || {
        id: rep.id,
        rma_number: rep.rma_number || rep.rmaNumber,
        rma_type: rep.rma_type,
        ...minimalUpdates
      });
    }

    return patchedRows;
  },

  /**
   * Persist Supplier Name, Email (TO/CC), and 10-Calendar-Day Auto Follow-Up toggle for a single-item RMA.
   */
  async saveSupplierAndFollowUpSettings(report, payload = {}) {
    const { existing, resolvedId, rmaNumber } = await this._resolveLatestRmaParentRow(report);
    const existingMeta = (existing?.ai_document_metadata && typeof existing.ai_document_metadata === 'object')
      ? { ...existing.ai_document_metadata }
      : {};
    const prevFollowUp = (existingMeta.follow_up && typeof existingMeta.follow_up === 'object')
      ? { ...existingMeta.follow_up }
      : {};
    const prevPickup = (existingMeta.supplier_pickup && typeof existingMeta.supplier_pickup === 'object')
      ? { ...existingMeta.supplier_pickup }
      : {};
    const recordIsTest = Boolean(isTestRecord(existing) || isTestRecord(report));
    const nowIso = new Date().toISOString();

    const followUpEnabled = payload.followUpEnabled !== undefined
      ? Boolean(payload.followUpEnabled)
      : (prevFollowUp.enabled ?? true);

    const cleanSupplier = String(payload.supplier_name || '').trim();
    const toEmailStr = String(payload.supplier_email_to ?? prevFollowUp.supplier_email_to ?? '').trim();
    const ccEmailStr = String(payload.supplier_email_cc ?? prevFollowUp.supplier_email_cc ?? '').trim();
    const phoneStr = String(payload.supplier_contact_phone ?? prevFollowUp.supplier_contact_phone ?? '').trim();

    const nextFollowUp = {
      ...prevFollowUp,
      supplier_name: cleanSupplier || prevFollowUp.supplier_name || existing?.supplier_name || '',
      supplier_email_to: toEmailStr,
      supplier_email_cc: ccEmailStr,
      ...(payload.supplier_contact_phone !== undefined ? { supplier_contact_phone: phoneStr } : {}),
      supplier_email_cleared: !toEmailStr,
      enabled: followUpEnabled,
      manually_disabled: !followUpEnabled,
      updated_at: nowIso
    };
    delete nextFollowUp.by_supplier;
    delete nextFollowUp.item_emails;

    if (followUpEnabled && (!nextFollowUp.started_at || payload.resetTimer)) {
      nextFollowUp.started_at = nowIso;
    }
    if (payload.reopenCase) {
      delete nextFollowUp.case_closed_at;
      delete nextFollowUp.case_status;
      delete nextFollowUp.auto_disposed_at;
      delete nextFollowUp.close_reason;
    }

    const updatedMeta = {
      ...existingMeta,
      ...(recordIsTest ? { is_test: true, test_mode: true } : {}),
      supplier_pickup: {
        ...prevPickup,
        ...(cleanSupplier ? { supplier_name: cleanSupplier } : {}),
        ...(payload.supplier_contact_phone !== undefined ? { contact_phone: phoneStr } : {}),
        supplier_email_to: toEmailStr,
        supplier_email_cc: ccEmailStr
      },
      follow_up: nextFollowUp
    };

    const existingAudit = Array.isArray(existing?.audit_trail) ? existing.audit_trail : [];
    const auditSummaryNote = `Supplier: ${cleanSupplier || existing?.supplier_name || 'Pending'} | Email TO: ${toEmailStr || 'None (Internal Only)'} | Auto Follow-Up: ${followUpEnabled ? 'ON (10-Day SLA)' : 'OFF'}`;
    const updates = {
      ...(cleanSupplier ? { supplier_name: cleanSupplier } : {}),
      ai_document_metadata: updatedMeta,
      audit_trail: [
        ...existingAudit,
        {
          timestamp: nowIso,
          action: 'SUPPLIER_FOLLOWUP_CONFIG_UPDATED',
          stage: String(existing?.status || 'FOLLOW_UP').toUpperCase(),
          actor: payload.actorName || 'Admin',
          note: auditSummaryNote
        }
      ]
    };

    let { data: savedRows, error: updateErr } = await supabase
      .from('rma_reports')
      .update(updates)
      .eq('id', resolvedId)
      .select();

    if (updateErr) {
      const fallback = { ...updates };
      if (String(updateErr.message || '').includes('updated_at')) delete fallback.updated_at;
      const retry = await supabase.from('rma_reports').update(fallback).eq('id', resolvedId).select();
      if (retry.error) throw retry.error;
      savedRows = retry.data;
    }

    const savedRow = Array.isArray(savedRows) && savedRows.length > 0 ? savedRows[0] : null;
    try {
      const effectiveSup = cleanSupplier || existing?.supplier_name || '';
      if (effectiveSup && !this._isPlaceholderSupplier(effectiveSup) && (toEmailStr || ccEmailStr || phoneStr)) {
        supplierDirectoryService.upsertFromSubmission(
          {
            supplier_name: effectiveSup,
            supplier_email_to: toEmailStr,
            supplier_email_cc: ccEmailStr,
            contact_phone: phoneStr
          },
          { isTestMode: recordIsTest }
        ).catch(() => { });
      }
    } catch { }
    this.notifyChange('triage-updated', { id: resolvedId, rmaNumber, status: savedRow?.status || existing?.status });
    return savedRow || { ...existing, ...updates, id: resolvedId };
  },

  /**
   * Save Customer / Store Branch & Customer Email details on a Customer Hub RMA
   * without ever writing to `supplier_name` or activating the Supplier RTV 10-day SLA.
   */
  async saveCustomerContactDetails(report, payload = {}) {
    const { existing, resolvedId, rmaNumber } = await this._resolveLatestRmaParentRow(report);
    const existingMeta = (existing?.ai_document_metadata && typeof existing.ai_document_metadata === 'object')
      ? { ...existing.ai_document_metadata }
      : {};
    const prevCustomerPickup = (existingMeta.customer_pickup && typeof existingMeta.customer_pickup === 'object')
      ? { ...existingMeta.customer_pickup }
      : {};
    const prevPickup = (existingMeta.supplier_pickup && typeof existingMeta.supplier_pickup === 'object')
      ? { ...existingMeta.supplier_pickup }
      : {};
    const recordIsTest = Boolean(isTestRecord(existing) || isTestRecord(report));
    const nowIso = new Date().toISOString();

    const cleanCustomer = String(payload.customer_name || '').trim();
    const cleanAddress = String(payload.customer_address || '').trim();
    const cleanPhone = String(payload.contact_phone || '').trim();
    const toEmailStr = String(payload.customer_email_to || '').trim();
    const ccEmailStr = String(payload.customer_email_cc || '').trim();

    const updatedMeta = {
      ...existingMeta,
      ...(recordIsTest ? { is_test: true, test_mode: true } : {}),
      customer_pickup: {
        ...prevCustomerPickup,
        ...(cleanCustomer ? { destination_name: cleanCustomer } : {}),
        ...(cleanAddress ? { destination_address: cleanAddress } : {}),
        ...(cleanPhone ? { destination_contact_phone: cleanPhone } : {}),
        customer_email_to: toEmailStr,
        customer_email_cc: ccEmailStr,
        updated_at: nowIso
      },
      supplier_pickup: {
        ...prevPickup,
        supplier_name: '',
        supplier_email_to: '',
        supplier_email_cc: '',
        ...(cleanCustomer ? { customer_name: cleanCustomer } : {}),
        ...(cleanAddress ? { customer_address: cleanAddress } : {}),
        ...(cleanPhone ? { contact_phone: cleanPhone } : {}),
        customer_email_to: toEmailStr,
        customer_email_cc: ccEmailStr
      }
    };

    const existingAudit = Array.isArray(existing?.audit_trail) ? existing.audit_trail : [];
    const auditSummaryNote = `Customer: ${cleanCustomer || existing?.store_branch || 'Customer'} | Email TO: ${toEmailStr || 'None'}${ccEmailStr ? ` | CC: ${ccEmailStr}` : ''}`;
    const updates = {
      ...(cleanCustomer ? { store_branch: cleanCustomer } : {}),
      supplier_name: null,
      ai_document_metadata: updatedMeta,
      audit_trail: [
        ...existingAudit,
        {
          timestamp: nowIso,
          action: 'CUSTOMER_CONTACT_UPDATED',
          stage: String(existing?.status || 'CUSTOMER_HUB').toUpperCase(),
          actor: payload.actorName || 'Admin',
          note: auditSummaryNote
        }
      ]
    };

    let { data: savedRows, error: updateErr } = await supabase
      .from('rma_reports')
      .update(updates)
      .eq('id', resolvedId)
      .select();

    if (updateErr) {
      const fallback = { ...updates };
      if (String(updateErr.message || '').includes('updated_at')) delete fallback.updated_at;
      const retry = await supabase.from('rma_reports').update(fallback).eq('id', resolvedId).select();
      if (retry.error) throw retry.error;
      savedRows = retry.data;
    }

    const savedRow = Array.isArray(savedRows) && savedRows.length > 0 ? savedRows[0] : null;
    this.notifyChange('triage-updated', { id: resolvedId, rmaNumber, status: savedRow?.status || existing?.status });
    return savedRow || { ...existing, ...updates, id: resolvedId };
  },

  /**
   * Explicitly close the 4-Step Follow-Up workflow for a single-item RMA.
   */
  async closeFollowUpCase(report, { reason = 'Picked Up — Case Closed', markPickedUp = true, actorName = 'Admin', sendThankYouEmail = true } = {}) {
    const { existing, resolvedId, rmaNumber } = await this._resolveLatestRmaParentRow(report);
    const existingMeta = (existing?.ai_document_metadata && typeof existing.ai_document_metadata === 'object')
      ? { ...existing.ai_document_metadata }
      : {};
    const prevFollowUp = (existingMeta.follow_up && typeof existingMeta.follow_up === 'object')
      ? { ...existingMeta.follow_up }
      : {};
    const prevPickup = (existingMeta.supplier_pickup && typeof existingMeta.supplier_pickup === 'object')
      ? { ...existingMeta.supplier_pickup }
      : {};
    const recordIsTest = Boolean(isTestRecord(existing) || isTestRecord(report));
    const nowIso = new Date().toISOString();

    const pickedUpTimestamp = markPickedUp ? (prevPickup.picked_up_at || prevFollowUp.picked_up_at || nowIso) : prevFollowUp.picked_up_at;
    const cleanFollowUp = { ...prevFollowUp };
    delete cleanFollowUp.by_supplier;
    delete cleanFollowUp.item_emails;

    const shouldSendCloseThankYou = Boolean(
      markPickedUp &&
      sendThankYouEmail !== false &&
      !prevFollowUp.case_closed_email_sent_at
    );
    const updatedMeta = {
      ...existingMeta,
      ...(recordIsTest ? { is_test: true, test_mode: true } : {}),
      ...(markPickedUp ? {
        supplier_pickup: {
          ...prevPickup,
          picked_up_at: pickedUpTimestamp
        }
      } : {}),
      follow_up: {
        ...cleanFollowUp,
        enabled: false,
        ...(pickedUpTimestamp ? { picked_up_at: pickedUpTimestamp } : {}),
        case_closed_at: nowIso,
        ...(shouldSendCloseThankYou ? { case_closed_email_sent_at: nowIso } : {}),
        case_status: markPickedUp ? 'picked_up_closed' : 'manual_closed',
        close_reason: reason,
        closed_by: actorName
      }
    };

    const nextStatus = markPickedUp && existing?.rma_type === 'supplier_outbound' ? 'picked_up' : 'resolved';
    const existingAudit = Array.isArray(existing?.audit_trail) ? existing.audit_trail : [];
    const updates = {
      status: nextStatus,
      ai_document_metadata: updatedMeta,
      audit_trail: [
        ...existingAudit,
        {
          timestamp: nowIso,
          action: 'FOLLOWUP_CASE_CLOSED',
          stage: String(nextStatus).toUpperCase(),
          actor: actorName,
          note: reason
        }
      ]
    };

    let { data: savedRows, error: updateErr } = await supabase
      .from('rma_reports')
      .update(updates)
      .eq('id', resolvedId)
      .select();

    if (updateErr) {
      const fallback = { ...updates };
      if (String(updateErr.message || '').includes('rma_reports_status_check')) {
        fallback.status = 'resolved';
      }
      if (String(updateErr.message || '').includes('updated_at')) delete fallback.updated_at;
      const retry = await supabase.from('rma_reports').update(fallback).eq('id', resolvedId).select();
      if (retry.error) {
        if (String(retry.error.message || '').includes('rma_reports_status_check')) {
          fallback.status = 'under_inspection';
          const retry2 = await supabase.from('rma_reports').update(fallback).eq('id', resolvedId).select();
          if (retry2.error) throw retry2.error;
          savedRows = retry2.data;
        } else {
          throw retry.error;
        }
      } else {
        savedRows = retry.data;
      }
    }

    const savedRow = Array.isArray(savedRows) && savedRows.length > 0 ? savedRows[0] : null;
    const finalRecord = savedRow || { ...existing, ...updates, id: resolvedId };
    if (shouldSendCloseThankYou && typeof window !== 'undefined') {
      notificationService.sendCaseClosedThankYouEmail({
        report: finalRecord,
        actorName,
        pickedUpBy: actorName,
        closeReason: reason,
        isTestMode: recordIsTest
      }).catch((e) => console.warn('Non-blocking case closed Thank You email error:', e?.message || e));
    }
    this.notifyChange('triage-updated', { id: resolvedId, rmaNumber, status: savedRow?.status || nextStatus });
    return finalRecord;
  },

  /**
   * Minimal-column fallback fetch of pending Customer Hub RMAs for the Dispatch Pickup modal
   * (used only if parent component did not pass preloaded `availableReports`).
   */
  async fetchPendingCustomerRmasForDispatch({ isTestMode = false, limit = 200 } = {}) {
    const modeFlag = Boolean(isTestMode);
    const { data, error } = await supabase
      .from('rma_reports')
      .select('id, rma_number, rma_type, status, name, code, sku, barcode, quantity, total_quantity, unit_name, reason, store_branch, reporter_name, ae_name, ae_email, photos, ai_document_metadata, created_at')
      .eq('rma_type', 'customer_inbound')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    return data.filter((r) => {
      if (!r || isTrashedRecord(r)) return false;
      const meta = (r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {};
      const rowIsTest = Boolean(
        meta.is_test === true ||
          meta.test_mode === true ||
          String(r.notes || '').includes('[TEST_MODE]') ||
          String(r.rma_number || '').toUpperCase().includes('-TEST-')
      );
      return rowIsTest === modeFlag;
    });
  },

  /**
   * Customer Hub Stage B: Dispatch Pickup Team for single, multi-RMA, or multi-customer/multi-stop batch.
   * Assigns shared pickup_batch_id (plus per-stop pickup_stop_id when multi-stop), stores per-stop destination &
   * contact details (including destination_contact_email), sets status='pickup_dispatched', and executes DB updates
   * in concurrent chunks with narrowed column projection to minimize Supabase egress.
   */
  async dispatchCustomerPickupBatch(reports = [], dispatchPayload = {}, { isTestMode = false, currentUser = null } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) throw new Error('Select at least one Customer Hub RMA to dispatch.');

    const nowIso = new Date().toISOString();
    const year = new Date().getFullYear();
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    const pickupBatchId = String(dispatchPayload.pickup_batch_id || `PICKUP-${isTestMode ? 'TEST-' : ''}${year}-${rand}`).trim();
    const actorName = String(dispatchPayload.dispatched_by || currentUser?.name || currentUser?.email || 'Admin').trim();

    // Build per-report stop lookup if caller supplied `stops[]`
    const stopsArr = Array.isArray(dispatchPayload.stops) && dispatchPayload.stops.length > 0
      ? dispatchPayload.stops
      : null;
    const stopByReportId = new Map();
    const stopByRmaNumber = new Map();
    if (stopsArr) {
      stopsArr.forEach((s, idx) => {
        const stopMeta = {
          ...s,
          stop_index: Number(s.stop_index || idx + 1),
          stop_count: stopsArr.length
        };
        (Array.isArray(s.reportIds) ? s.reportIds : []).forEach((id) => {
          stopByReportId.set(String(id), stopMeta);
        });
        (Array.isArray(s.rmaNumbers) ? s.rmaNumbers : []).forEach((num) => {
          stopByRmaNumber.set(String(num).trim().toUpperCase(), stopMeta);
        });
      });
    }

    const totalStops = stopsArr ? stopsArr.length : 1;
    const isMultiStop = totalStops > 1;

    const updateOneReport = async (rep) => {
      const matchedStop =
        stopByReportId.get(String(rep.id)) ||
        stopByRmaNumber.get(String(rep.rma_number || '').trim().toUpperCase()) ||
        null;
      const stopSrc = matchedStop || dispatchPayload;
      const stopIndex = Number(matchedStop?.stop_index || 1);
      const pickupStopId = isMultiStop ? `${pickupBatchId}-S${stopIndex}` : pickupBatchId;

      const destName = String(stopSrc.destination_name || rep.store_branch || '').trim();
      const destAddr = String(stopSrc.destination_address || '').trim();
      const destContactPerson = String(stopSrc.destination_contact_person || '').trim();
      const destContactEmail = String(stopSrc.destination_contact_email || '').trim();
      const destContactPhone = String(stopSrc.destination_contact_phone || '').trim();
      const customerDirId = String(stopSrc.customer_directory_id || '').trim();
      const custEmailTo = String(stopSrc.customer_email_to || '').trim();
      const custEmailCc = String(stopSrc.customer_email_cc || '').trim();

      const prevMeta = (rep?.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
        ? rep.ai_document_metadata
        : {};
      const nextMeta = {
        ...prevMeta,
        customer_pickup: {
          ...(prevMeta.customer_pickup && typeof prevMeta.customer_pickup === 'object' ? prevMeta.customer_pickup : {}),
          pickup_batch_id: pickupBatchId,
          pickup_stop_id: pickupStopId,
          stop_index: stopIndex,
          stop_count: totalStops,
          is_multi_stop: isMultiStop,
          stage: 'pickup_dispatched',
          dispatched_at: dispatchPayload.dispatched_at || nowIso,
          dispatched_by: actorName,
          destination_name: destName,
          destination_address: destAddr,
          destination_contact_person: destContactPerson,
          destination_contact_email: destContactEmail,
          destination_contact_phone: destContactPhone,
          customer_directory_id: customerDirId,
          driver_name: String(dispatchPayload.driver_name || '').trim(),
          driver_id_type: String(dispatchPayload.driver_id_type || '').trim(),
          driver_license_no: String(dispatchPayload.driver_license_no || '').trim(),
          truck_plate: String(dispatchPayload.truck_plate || '').trim(),
          notes: String(dispatchPayload.notes || '').trim(),
          customer_email_to: custEmailTo,
          customer_email_cc: custEmailCc,
          dispatch_photos: dispatchPayload.photos || {},
          expected_quantity: Number(rep.quantity || rep.total_quantity || 1)
        }
      };

      const destAuditLabel = [destName, destAddr].filter(Boolean).join(' — ');
      const stopTag = isMultiStop ? ` [Stop ${stopIndex}/${totalStops}]` : '';
      const auditEntry = {
        action: 'customer_pickup_dispatched',
        stage: 'Being Picked Up',
        by: actorName,
        at: nowIso,
        notes: `Pickup Team dispatched (${pickupBatchId}${stopTag}) — Driver: ${dispatchPayload.driver_name || 'Assigned'}, Plate: ${dispatchPayload.truck_plate || 'N/A'}${destAuditLabel ? `, Destination: ${destAuditLabel}` : ''}`
      };
      const nextAudit = [...(Array.isArray(rep.audit_trail) ? rep.audit_trail : []), auditEntry];

      const updates = {
        status: 'pickup_dispatched',
        ai_document_metadata: stripInlineBase64FromMetadata(nextMeta),
        audit_trail: nextAudit
      };

      let saved = null;
      const { data, error } = await supabase
        .from('rma_reports')
        .update(updates)
        .eq('id', rep.id)
        .select('id, status, ai_document_metadata, audit_trail');
      if (error && String(error.message || '').includes('rma_reports_status_check')) {
        const retry = await supabase
          .from('rma_reports')
          .update({ ...updates, status: 'under_inspection' })
          .eq('id', rep.id)
          .select('id, status, ai_document_metadata, audit_trail');
        if (retry.error) throw retry.error;
        saved = retry.data?.[0];
      } else if (error) {
        throw error;
      } else {
        saved = data?.[0];
      }
      return { ...rep, ...updates, ...(saved || {}) };
    };

    // Execute updates in concurrent chunks (max 5 in-flight) instead of sequential N+1 round-trips
    const updatedReports = [];
    const CHUNK_SIZE = 5;
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(chunk.map(updateOneReport));
      updatedReports.push(...chunkResults);
    }

    this.notifyChange('customer-pickup-dispatched', {
      pickupBatchId,
      count: updatedReports.length,
      stopCount: totalStops
    });
    return { pickupBatchId, updatedReports, stopCount: totalStops };
  },

  /**
   * Customer Hub Stage C: Confirm Warehouse Arrival & Completeness Verification.
   * Updates each RMA with actual received qty, warehouse damaged-item photos, optional reorder flag,
   * and marks Complete ('received_at_dock') or Incomplete ('partial_received').
   */
  async confirmCustomerWarehouseReceipt(reports = [], receiptPayload = {}, { isTestMode = false, currentUser = null } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) throw new Error('No RMAs provided for warehouse receipt confirmation.');

    const nowIso = new Date().toISOString();
    const actorName = String(receiptPayload.received_by || currentUser?.name || currentUser?.email || 'Warehouse Staff').trim();
    const qtyById = receiptPayload.receivedQtyById || {};
    const reorderById = receiptPayload.needsReorderById || {};
    const finalizeShortage = Boolean(receiptPayload.finalizeShortage);
    const warehousePhotos = Array.isArray(receiptPayload.warehousePhotos) ? receiptPayload.warehousePhotos : [];
    const notes = String(receiptPayload.notes || '').trim();

    const updatedReports = [];
    const receiptSummary = [];

    for (const rep of list) {
      const expectedQty = Math.max(1, Number(rep.quantity || rep.total_quantity || 1));
      const rawReceived = qtyById[rep.id] ?? qtyById[rep.rma_number] ?? expectedQty;
      const receivedQty = Math.max(0, Math.floor(Number(rawReceived) || 0));
      const isComplete = receivedQty >= expectedQty || (finalizeShortage && receivedQty > 0);
      const shortageQty = Math.max(0, expectedQty - receivedQty);
      const nextStage = isComplete ? 'complete_received' : 'incomplete_received';
      const nextStatus = isComplete ? 'received_at_dock' : 'partial_received';

      const prevMeta = (rep?.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
        ? rep.ai_document_metadata
        : {};
      const prevPickup = (prevMeta.customer_pickup && typeof prevMeta.customer_pickup === 'object')
        ? prevMeta.customer_pickup
        : {};
      const prevReorder = (prevMeta.reorder && typeof prevMeta.reorder === 'object')
        ? prevMeta.reorder
        : {};
      const rawReorderChoice = receiptPayload.reorderStatusById
        ? (receiptPayload.reorderStatusById[rep.id] ?? receiptPayload.reorderStatusById[rep.rma_number])
        : undefined;
      let nextReorderStatus;
      if (['none', 'needs_reorder', 'reordered'].includes(String(rawReorderChoice || '').toLowerCase())) {
        nextReorderStatus = String(rawReorderChoice).toLowerCase();
      } else {
        const flaggedReorder = Boolean(reorderById[rep.id] ?? reorderById[rep.rma_number]);
        nextReorderStatus = flaggedReorder
          ? (prevReorder.status === 'reordered' ? 'reordered' : 'needs_reorder')
          : (prevReorder.status === 'reordered' ? 'reordered' : 'none');
      }

      const preservePerReportContact = Boolean(receiptPayload.preservePerReportContact);
      const nextMeta = {
        ...prevMeta,
        needs_reorder: nextReorderStatus === 'needs_reorder',
        customer_pickup: {
          ...prevPickup,
          ...(!preservePerReportContact && String(receiptPayload.destination_name || '').trim()
            ? { destination_name: String(receiptPayload.destination_name).trim() }
            : {}),
          ...(!preservePerReportContact && receiptPayload.customer_email_to !== undefined
            ? { customer_email_to: String(receiptPayload.customer_email_to || '').trim() }
            : {}),
          ...(!preservePerReportContact && receiptPayload.customer_email_cc !== undefined
            ? { customer_email_cc: String(receiptPayload.customer_email_cc || '').trim() }
            : {}),
          ...(!preservePerReportContact && receiptPayload.destination_contact_phone !== undefined
            ? { destination_contact_phone: String(receiptPayload.destination_contact_phone || '').trim() }
            : {}),
          stage: nextStage,
          receipt_status: isComplete ? 'complete' : 'incomplete',
          received_at: nowIso,
          received_by: actorName,
          expected_quantity: expectedQty,
          received_quantity: receivedQty,
          shortage_quantity: shortageQty,
          shortage_finalized: finalizeShortage && shortageQty > 0,
          warehouse_received_photos: warehousePhotos.length > 0
            ? warehousePhotos
            : (prevPickup.warehouse_received_photos || []),
          receipt_notes: notes
        },
        reorder: {
          ...prevReorder,
          status: nextReorderStatus,
          updated_at: nowIso,
          updated_by: actorName,
          ...(nextReorderStatus === 'needs_reorder' ? { flagged_at: prevReorder.flagged_at || nowIso, flagged_by: prevReorder.flagged_by || actorName } : {}),
          ...(nextReorderStatus === 'reordered' ? { reordered_at: prevReorder.reordered_at || nowIso, reordered_by: prevReorder.reordered_by || actorName } : {})
        }
      };

      const auditEntry = {
        action: 'customer_warehouse_received',
        stage: isComplete ? 'Complete Received at Warehouse' : `Incomplete Receipt (${receivedQty}/${expectedQty})`,
        by: actorName,
        at: nowIso,
        notes: `${receivedQty} of ${expectedQty} unit(s) received${shortageQty > 0 ? ` (Short by ${shortageQty}${finalizeShortage ? ' — adjusted to received qty' : ''})` : ' — Complete'}. ${notes}`.trim()
      };
      const nextAudit = [...(Array.isArray(rep.audit_trail) ? rep.audit_trail : []), auditEntry];

      const updates = {
        status: nextStatus,
        warehouse_location: 'Receiving Area',
        ai_document_metadata: stripInlineBase64FromMetadata(nextMeta),
        audit_trail: nextAudit,
        ...(finalizeShortage && receivedQty > 0 && shortageQty > 0
          ? { quantity: receivedQty, total_quantity: receivedQty }
          : {})
      };

      let saved = null;
      const { data, error } = await supabase.from('rma_reports').update(updates).eq('id', rep.id).select();
      if (error && String(error.message || '').includes('rma_reports_status_check')) {
        const retry = await supabase.from('rma_reports').update({ ...updates, status: 'received_at_dock' }).eq('id', rep.id).select();
        if (retry.error) throw retry.error;
        saved = retry.data?.[0];
      } else if (error) {
        throw error;
      } else {
        saved = data?.[0];
      }

      const finalRow = saved || { ...rep, ...updates };
      updatedReports.push(finalRow);
      receiptSummary.push({
        id: rep.id,
        rma_number: rep.rma_number,
        name: rep.name,
        sku: rep.code || rep.sku || rep.barcode || '',
        expectedQty,
        receivedQty,
        shortageQty,
        isComplete,
        shortageFinalized: Boolean(finalizeShortage && shortageQty > 0)
      });
    }

    this.notifyChange('customer-warehouse-received', {
      count: updatedReports.length,
      reports: updatedReports,
      skipBackgroundRefresh: true
    });
    return { updatedReports, receiptSummary };
  },

  /**
   * Appends a lightweight SMS send/dry-run entry into the existing rma_reports.audit_trail JSONB array.
   * Zero new Supabase tables or polling queries (Supabase Free-Tier Egress Guardrail).
   */
  async appendSmsAuditEntry(report, smsResult = {}, actorName = 'Admin') {
    try {
      const { existing, resolvedId } = await this._resolveLatestRmaParentRow(report);
      if (!resolvedId) return null;
      const nowIso = new Date().toISOString();
      const existingAudit = Array.isArray(existing?.audit_trail) ? existing.audit_trail : [];
      const action = smsResult?.dryRun
        ? 'SMS_DRY_RUN'
        : (smsResult?.success ? 'SMS_SENT' : 'SMS_FAILED');
      const target = smsResult?.sentTo || smsResult?.intendedNumber || 'N/A';
      const note = smsResult?.dryRun
        ? `[TEST DRY-RUN] Would text ${smsResult?.intendedNumber || 'N/A'} (0 credits): ${String(smsResult?.message || '').slice(0, 160)}`
        : smsResult?.success
          ? `SMS sent to ${target} (${smsResult?.creditsUsed ?? 1} credit, Sender: ${smsResult?.senderName || 'Pingcon'}): ${String(smsResult?.message || '').slice(0, 160)}`
          : `SMS failed for ${target}: ${smsResult?.error || 'Unknown error'}`;

      const nextAudit = [
        ...existingAudit,
        {
          timestamp: nowIso,
          action,
          stage: String(existing?.status || 'NOTIFICATION').toUpperCase(),
          actor: actorName || 'Admin',
          note
        }
      ];
      await supabase
        .from('rma_reports')
        .update({ audit_trail: nextAudit })
        .eq('id', resolvedId);
      return nextAudit;
    } catch (err) {
      console.warn('[catalogService] Non-blocking SMS audit log warning:', err?.message || err);
      return null;
    }
  },

  /**
   * Egress-safe single-record patch: attaches background-uploaded Google Drive
   * warehouse arrival photo URLs to `ai_document_metadata.customer_pickup.warehouse_received_photos`
   * without triggering a full list refetch or polling loop.
   */
  async patchCustomerWarehousePhotos(reports = [], newPhotoUrls = []) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter((r) => r && r.id);
    const cleanUrls = sanitizeRemotePhotoList(Array.isArray(newPhotoUrls) ? newPhotoUrls : [newPhotoUrls]);
    if (list.length === 0 || cleanUrls.length === 0) return list;

    const patchedReports = [];
    for (const rep of list) {
      const prevMeta = (rep?.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
        ? rep.ai_document_metadata
        : {};
      const prevPickup = (prevMeta.customer_pickup && typeof prevMeta.customer_pickup === 'object')
        ? prevMeta.customer_pickup
        : {};
      const mergedPhotos = sanitizeRemotePhotoList([
        ...(Array.isArray(prevPickup.warehouse_received_photos) ? prevPickup.warehouse_received_photos : []),
        ...cleanUrls
      ]);

      const nextMeta = stripInlineBase64FromMetadata({
        ...prevMeta,
        customer_pickup: {
          ...prevPickup,
          warehouse_received_photos: mergedPhotos
        }
      });

      const { data, error } = await supabase
        .from('rma_reports')
        .update({ ai_document_metadata: nextMeta })
        .eq('id', rep.id)
        .select();

      if (error) throw error;
      const saved = data?.[0] || { ...rep, ai_document_metadata: nextMeta };
      patchedReports.push(saved);
    }

    this.notifyChange('report-photos-patched', {
      reports: patchedReports,
      skipBackgroundRefresh: true
    });
    return patchedReports;
  },

  /**
   * Customer Hub Stage D5: Reject Claim (single or multi-RMA batch for the same customer).
   */
  async rejectCustomerClaimBatch(reports = [], { rejectionReason = '', notes = '', proofPhotos = [], customerEmailTo = '', customerEmailCc = '' } = {}, { currentUser = null } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) throw new Error('Select at least one RMA to reject.');
    const cleanReason = String(rejectionReason || '').trim();
    if (!cleanReason) throw new Error('Please provide a reason for rejecting this claim.');

    const nowIso = new Date().toISOString();
    const actorName = String(currentUser?.name || currentUser?.email || 'Admin').trim();
    const updatedReports = [];

    for (const rep of list) {
      const prevMeta = (rep?.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
        ? rep.ai_document_metadata
        : {};
      const nextMeta = {
        ...prevMeta,
        rejection_reason: cleanReason,
        rejection_notes: String(notes || '').trim(),
        rejection_photos: Array.isArray(proofPhotos) ? proofPhotos : [],
        rejected_at: nowIso,
        rejected_by: actorName,
        customer_email_to: String(customerEmailTo || prevMeta?.customer_pickup?.customer_email_to || '').trim(),
        customer_email_cc: String(customerEmailCc || prevMeta?.customer_pickup?.customer_email_cc || '').trim()
      };
      const auditEntry = {
        action: 'claim_rejected',
        stage: 'Claim Rejected',
        by: actorName,
        at: nowIso,
        notes: `Rejected: ${cleanReason}${notes ? ` — ${notes}` : ''}`
      };
      const updates = {
        status: 'rejected',
        disposition: '8- Rejected',
        ai_document_metadata: stripInlineBase64FromMetadata(nextMeta),
        audit_trail: [...(Array.isArray(rep.audit_trail) ? rep.audit_trail : []), auditEntry]
      };
      const { data, error } = await supabase.from('rma_reports').update(updates).eq('id', rep.id).select();
      if (error) throw error;
      updatedReports.push(data?.[0] || { ...rep, ...updates });
    }

    this.notifyChange('customer-claim-rejected', { count: updatedReports.length });
    return updatedReports;
  },

  /**
   * Customer Hub Stage E: Non-Destructive Forward/Link to Supplier RTV.
   * Keeps the Customer Hub record intact and creates a linked supplier_outbound RMA record.
   */
  async forwardCustomerRmaToSupplierRtv(reports = [], { isTestMode = false, currentUser = null } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) throw new Error('Select at least one Customer Hub RMA to forward to Supplier RTV.');

    const nowIso = new Date().toISOString();
    const actorName = String(currentUser?.name || currentUser?.email || 'Admin').trim();
    const createdSupplierRmas = [];
    const updatedCustomerRmas = [];

    for (const custRep of list) {
      const prevMeta = (custRep?.ai_document_metadata && typeof custRep.ai_document_metadata === 'object')
        ? custRep.ai_document_metadata
        : {};
      if (prevMeta?.linked_supplier_rtv?.rma_number) {
        updatedCustomerRmas.push(custRep);
        continue;
      }

      const recordIsTest = Boolean(isTestMode || isTestRecord(custRep));
      // Reuse the exact original Customer RMA number for the linked Supplier RTV row (distinguished by rma_type & id)
      const newRtvNumber = String(custRep.rma_number || '').trim() || await this.generateAtomicRMANumber(null, recordIsTest);

      // Guard against duplicate supplier_outbound row with the same rma_number
      const { data: existingSupRows } = await supabase
        .from('rma_reports')
        .select('*')
        .eq('rma_number', newRtvNumber)
        .eq('rma_type', 'supplier_outbound')
        .limit(5);
      const existingActiveSup = (existingSupRows || []).find(
        (r) => String(r?.status || '').toLowerCase() !== 'deleted' && !r?.ai_document_metadata?.is_trashed
      );
      if (existingActiveSup) {
        createdSupplierRmas.push(existingActiveSup);
        const syncedCustMeta = {
          ...prevMeta,
          linked_supplier_rtv: {
            id: existingActiveSup.id || null,
            rma_number: existingActiveSup.rma_number,
            forwarded_at: prevMeta?.linked_supplier_rtv?.forwarded_at || nowIso,
            forwarded_by: prevMeta?.linked_supplier_rtv?.forwarded_by || actorName
          }
        };
        const { data: syncedRows } = await supabase
          .from('rma_reports')
          .update({ ai_document_metadata: syncedCustMeta })
          .eq('id', custRep.id)
          .select();
        updatedCustomerRmas.push(syncedRows?.[0] || { ...custRep, ai_document_metadata: syncedCustMeta });
        continue;
      }
      const warehousePhotos = prevMeta?.customer_pickup?.warehouse_received_photos;
      const effectivePhotos = Array.isArray(warehousePhotos) && warehousePhotos.length > 0
        ? warehousePhotos
        : getRealPhotos(custRep.photos);
      const verifiedQty = Number(prevMeta?.customer_pickup?.received_quantity || custRep.quantity || custRep.total_quantity || 1);

      // Only when explicitly forwarded to Supplier RTV should the resulting supplier_outbound record
      // resolve a supplier_name (prioritizing Warehouse Receiving System SKU lookup, then catalog, else 'Pending Assignment').
      let resolvedRtvSupplier = isRealSupplierName(custRep.supplier_name) ? custRep.supplier_name.trim() : '';
      let rtvReceivingLookupMeta = null;
      let resolvedRtvPoNumber = custRep.po_number || null;

      if (!resolvedRtvSupplier && custRep.code) {
        try {
          const rcvSel = await receivingLookupService.resolveInitialSupplierForSku(custRep.code);
          if (rcvSel?.matched && isRealSupplierName(rcvSel.supplier_name)) {
            resolvedRtvSupplier = rcvSel.supplier_name.trim();
            rtvReceivingLookupMeta = rcvSel.receiving_lookup;
            if (!resolvedRtvPoNumber && rcvSel.po_number) {
              resolvedRtvPoNumber = rcvSel.po_number;
            }
          }
        } catch { }
      }
      if (!resolvedRtvSupplier && custRep.barcode && !isUnlabeledBarcode(custRep.barcode)) {
        try {
          const matchedProd = await this.findProduct(custRep.barcode);
          const prodSup = matchedProd?.supplier_name || matchedProd?.supplierName || '';
          if (isRealSupplierName(prodSup)) {
            resolvedRtvSupplier = prodSup.trim();
          }
        } catch { }
      }
      const finalRtvSupplier = resolvedRtvSupplier || 'Pending Assignment';

      let rtvFollowUpMeta = null;
      if (isRealSupplierName(finalRtvSupplier)) {
        try {
          await withTimeout(
            supplierDirectoryService.loadDirectory({ isTestMode: recordIsTest }),
            2000,
            'Supplier directory load'
          ).catch(() => { });
          const dirMatch = supplierDirectoryService.findBySupplierName(finalRtvSupplier, { isTestMode: recordIsTest });
          if (dirMatch) {
            rtvFollowUpMeta = {
              enabled: true,
              started_at: nowIso,
              supplier_name: finalRtvSupplier,
              ...(dirMatch.email_to ? { supplier_email_to: String(dirMatch.email_to).trim() } : {}),
              ...(dirMatch.email_cc ? { supplier_email_cc: String(dirMatch.email_cc).trim() } : {})
            };
          } else if (rtvReceivingLookupMeta) {
            supplierDirectoryService.ensureSupplierEntry(finalRtvSupplier, {
              isTestMode: recordIsTest,
              notes: 'Auto-discovered from Warehouse Receiving System'
            }).catch(() => { });
          }
        } catch { }
      }

      const supplierPayload = {
        rma_number: newRtvNumber,
        rma_type: 'supplier_outbound',
        barcode: custRep.barcode || 'UNLABELED',
        code: custRep.code || null,
        name: custRep.name || 'Returned Product',
        quantity: verifiedQty,
        total_quantity: verifiedQty,
        total_items: 1,
        unit_name: custRep.unit_name || 'pc',
        supplier_name: finalRtvSupplier,
        price: Number(custRep.price || 0),
        price_with_vat: Number(custRep.price_with_vat || 0),
        status: 'pending',
        disposition: 'Pending',
        warehouse_location: 'Supplier Return Area (RTV)',
        reason: custRep.reason || '1- Damaged Box / Damaged Packaging',
        explanation: custRep.explanation || `Forwarded from Customer Hub RMA ${custRep.rma_number}`,
        photos: effectivePhotos,
        paperwork_photos: custRep.paperwork_photos || [],
        si_number: custRep.si_number || null,
        dr_number: custRep.dr_number || null,
        po_number: resolvedRtvPoNumber,
        invoice_dr_number: custRep.invoice_dr_number || null,
        expiry_date: custRep.expiry_date || null,
        batch_lot_number: custRep.batch_lot_number || null,
        reporter_name: actorName,
        reporter_contact: currentUser?.email || custRep.reporter_contact || 'Warehouse',
        reported_by: `${actorName} (Forwarded from ${custRep.rma_number})`,
        gps_latitude: custRep.gps_latitude ?? null,
        gps_longitude: custRep.gps_longitude ?? null,
        gps_accuracy: custRep.gps_accuracy ?? null,
        notes: recordIsTest
          ? `[TEST_MODE] Forwarded from Customer Hub ${custRep.rma_number}`
          : `Forwarded from Customer Hub ${custRep.rma_number}`,
        ai_document_metadata: {
          ...(recordIsTest ? { is_test: true, test_mode: true } : {}),
          ...(prevMeta.gps_address ? { gps_address: prevMeta.gps_address } : {}),
          ...(rtvReceivingLookupMeta ? { receiving_lookup: rtvReceivingLookupMeta } : {}),
          ...(rtvFollowUpMeta ? { follow_up: rtvFollowUpMeta } : {}),
          linked_customer_rma: {
            id: custRep.id,
            rma_number: custRep.rma_number,
            store_branch: custRep.store_branch || '',
            forwarded_at: nowIso,
            forwarded_by: actorName
          },
          reorder: { status: 'none' }
        },
        items: [],
        audit_trail: [
          {
            action: 'created_from_customer_hub',
            stage: 'Supplier RTV Queued',
            by: actorName,
            at: nowIso,
            notes: `Created from Customer Hub RMA ${custRep.rma_number}`
          }
        ]
      };

      const { data: insertedRows, error: insertErr } = await supabase
        .from('rma_reports')
        .insert([supplierPayload])
        .select();
      if (insertErr) throw insertErr;
      const createdRtv = insertedRows?.[0] || supplierPayload;
      createdSupplierRmas.push(createdRtv);

      // Update Customer Hub RMA metadata with non-destructive link badge
      const nextCustMeta = {
        ...prevMeta,
        linked_supplier_rtv: {
          id: createdRtv.id || null,
          rma_number: createdRtv.rma_number,
          forwarded_at: nowIso,
          forwarded_by: actorName
        }
      };
      const nextCustAudit = [
        ...(Array.isArray(custRep.audit_trail) ? custRep.audit_trail : []),
        {
          action: 'forwarded_to_supplier_rtv',
          stage: `In Supplier RTV (${createdRtv.rma_number})`,
          by: actorName,
          at: nowIso,
          notes: `Linked Supplier RTV ${createdRtv.rma_number} created (Customer Hub record preserved).`
        }
      ];
      const { data: updatedCustRows, error: updErr } = await supabase
        .from('rma_reports')
        .update({ ai_document_metadata: nextCustMeta, audit_trail: nextCustAudit })
        .eq('id', custRep.id)
        .select();
      if (updErr) throw updErr;
      updatedCustomerRmas.push(updatedCustRows?.[0] || { ...custRep, ai_document_metadata: nextCustMeta });
    }

    this.notifyChange('customer-forwarded-to-supplier-rtv', { count: createdSupplierRmas.length });
    return { createdSupplierRmas, updatedCustomerRmas };
  },

  /**
   * Customer Hub & Supplier RTV Stage F: Independent Reorder Flag (default: 'none' / No).
   * Never modifies pickup, warehouse receipt, or resolution status.
   */
  async updateIndependentReorderFlag(report, { status = 'none', po_number = '', notes = '', actor = 'Admin' } = {}) {
    if (!report?.id) throw new Error('Invalid RMA record.');
    const nowIso = new Date().toISOString();
    const validStatus = ['none', 'needs_reorder', 'reordered'].includes(status) ? status : 'none';
    const prevMeta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
      ? report.ai_document_metadata
      : {};
    const prevReorder = (prevMeta.reorder && typeof prevMeta.reorder === 'object') ? prevMeta.reorder : {};

    const nextReorder = {
      ...prevReorder,
      status: validStatus,
      po_number: String(po_number ?? prevReorder.po_number ?? '').trim(),
      notes: String(notes ?? prevReorder.notes ?? '').trim(),
      updated_at: nowIso,
      updated_by: actor,
      ...(validStatus === 'reordered' ? { reordered_at: prevReorder.reordered_at || nowIso, reordered_by: actor } : {}),
      ...(validStatus === 'needs_reorder' ? { flagged_at: prevReorder.flagged_at || nowIso, flagged_by: actor } : {})
    };

    const nextMeta = {
      ...prevMeta,
      needs_reorder: validStatus === 'needs_reorder',
      reorder: nextReorder
    };

    const { data, error } = await supabase
      .from('rma_reports')
      .update({ ai_document_metadata: nextMeta })
      .eq('id', report.id)
      .select();
    if (error) throw error;
    const saved = data?.[0] || { ...report, ai_document_metadata: nextMeta };
    this.notifyChange('reorder-flag-updated', { id: report.id, status: validStatus });
    return saved;
  }
};

