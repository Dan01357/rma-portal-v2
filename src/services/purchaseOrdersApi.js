/**
 * Antigravity Finance & Purchase Orders API v1 Service
 * 
 * Direct integration with Laravel Cloud database containing:
 * - erply_products: 5,793+ live SKU catalog with names, prices, VAT & suppliers
 * - auto_po_supplier_contacts: 610+ supplier directory with terms, emails & contacts
 * - proof_of_delivery_items: 554,000+ line items history
 */

import { supabase } from '../supabaseClient';

const BASE_URL = import.meta.env.VITE_PO_API_URL || 'https://purchase-order-db-production-ff1oho.laravel.cloud/api/v1';
const getApiKey = () => {
  if (typeof window !== 'undefined') {
    const storedDanilo = localStorage.getItem('EXTERNAL_API_KEY_DANILO');
    if (storedDanilo && storedDanilo.trim()) return storedDanilo.trim();
    const stored = localStorage.getItem('rma_po_api_key');
    if (stored && stored.trim()) return stored.trim();
  }
  return import.meta.env.VITE_EXTERNAL_API_KEY_DANILO || import.meta.env.VITE_PO_API_KEY || 'pk_live_po_cloud_db_2026_dev_key';
};

let isApiUnauthorized = (() => {
  try {
    return sessionStorage.getItem('rma_po_api_disabled') === 'true';
  } catch (e) {
    return false;
  }
})();

const markUnauthorized = () => {
  isApiUnauthorized = true;
  try {
    sessionStorage.setItem('rma_po_api_disabled', 'true');
  } catch (e) {}
};

const clearUnauthorized = () => {
  isApiUnauthorized = false;
  try {
    sessionStorage.removeItem('rma_po_api_disabled');
  } catch (e) {}
};

let lastCheckTime = 0;

// Routing Group inference
const inferGroup = (name = '', brand = '') => {
  const text = `${name} ${brand}`.toLowerCase();
  if (text.includes('keysys') || text.includes('a2z2go') || text.includes('terminal') || text.includes('pos')) {
    return 'Group 1 (KEYSYS & A2Z2GO)';
  }
  return 'Group 2 (PINGCON & BONITA TISSUE)';
};

// Normalize API item to app standard format
export const normalizeProduct = (item) => {
  if (!item) return null;
  const sku = item.code || item.sku || `SKU-${item.id}`;
  // In coworker's API, ean_code stores the barcode values from the items, and code stores our SKU
  const barcode = item.ean_code || item.code2 || item.barcode || sku;
  const priceWithVat = parseFloat(item.priceWithVat) || parseFloat(item.price) || 0;
  const netPrice = parseFloat(item.price) || (priceWithVat / 1.12);

  return {
    id: String(item.id || sku),
    sku: sku,
    code: sku,
    barcode: barcode,
    ean_code: item.ean_code || null,
    name: item.name || '',
    brand: item.brandName || '',
    brand_name: item.brandName || '',
    supplier: item.supplierName || 'Savemore',
    supplier_name: item.supplierName || 'Savemore',
    supplierName: item.supplierName || 'Savemore',
    unit_price: netPrice,
    price: netPrice,
    price_with_vat: priceWithVat,
    priceWithVat: priceWithVat,
    case_pack: item.unitName ? `Per ${item.unitName}` : '1 pc',
    unit_name: item.unitName || 'pc',
    unitName: item.unitName || 'pc',
    image_url: item.imageUrl || item.image_url || null, // Strictly real images only, no fake/stock photos
    group: inferGroup(item.name || '', item.brandName || ''),
    requires_serial: Boolean(item.hasSerialNumbers),
    has_serial_numbers: Boolean(item.hasSerialNumbers),
    ae_name: null,
    ae_email: null,
    is_verified: true,
    source: 'erply_api',
    raw_data: item
  };
};

export const purchaseOrdersApi = {
  /**
   * Healthcheck & table access check
  /**
   * Load API key from Supabase cloud so mobile devices automatically get the key without manual re-entry
   */
  async loadApiKeyFromCloud() {
    if (typeof window === 'undefined') return null;
    const stored = localStorage.getItem('EXTERNAL_API_KEY_DANILO') || localStorage.getItem('rma_po_api_key');
    if (stored && stored.trim() && stored.trim() !== 'pk_live_po_cloud_db_2026_dev_key') {
      return stored.trim();
    }

    try {
      // 1. Primary: Check rma_settings table where Admin stores the key
      const { data: settingData } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', 'EXTERNAL_API_KEY_DANILO')
        .maybeSingle();

      if (settingData?.value && typeof settingData.value === 'string' && settingData.value.trim() && settingData.value.trim() !== 'pk_live_po_cloud_db_2026_dev_key') {
        const cloudKey = settingData.value.trim();
        localStorage.setItem('EXTERNAL_API_KEY_DANILO', cloudKey);
        localStorage.setItem('rma_po_api_key', cloudKey);
        clearUnauthorized();
        return cloudKey;
      }

      // 2. Secondary: Check products table __CONFIG_PO_API_KEY__
      const { data } = await supabase
        .from('products')
        .select('code')
        .eq('barcode', '__CONFIG_PO_API_KEY__')
        .maybeSingle();

      if (data?.code && data.code.trim() && data.code.trim() !== 'pk_live_po_cloud_db_2026_dev_key') {
        const cloudKey = data.code.trim();
        localStorage.setItem('EXTERNAL_API_KEY_DANILO', cloudKey);
        localStorage.setItem('rma_po_api_key', cloudKey);
        clearUnauthorized();
        return cloudKey;
      }
    } catch (e) {
      console.warn('Notice loading cloud API key:', e?.message || e);
    }
    return null;
  },

  /**
   * Set API key and sync to Supabase for all devices (PC, mobile, tablet)
   */
  async setApiKey(key) {
    if (typeof window !== 'undefined') {
      if (key && key.trim()) {
        const clean = key.trim();
        localStorage.setItem('EXTERNAL_API_KEY_DANILO', clean);
        localStorage.setItem('rma_po_api_key', clean);
        clearUnauthorized();

        // Sync to cloud so mobile devices have instant access (safe select-then-update/insert without onConflict:'barcode')
        try {
          const { data: existingCfg } = await supabase
            .from('products')
            .select('id')
            .eq('barcode', '__CONFIG_PO_API_KEY__')
            .limit(1);

          if (existingCfg && existingCfg.length > 0) {
            await supabase
              .from('products')
              .update({
                name: 'System Config PO API Key',
                code: clean,
                is_verified: false,
                updated_at: new Date().toISOString()
              })
              .eq('id', existingCfg[0].id);
          } else {
            await supabase.from('products').insert({
              barcode: '__CONFIG_PO_API_KEY__',
              name: 'System Config PO API Key',
              code: clean,
              is_verified: false,
              updated_at: new Date().toISOString()
            });
          }

          await supabase.from('rma_settings').upsert({
            key: 'EXTERNAL_API_KEY_DANILO',
            value: clean,
            updated_at: new Date().toISOString()
          }, { onConflict: 'key' });
        } catch (e) {
          console.warn('Cloud API key sync notice:', e);
        }
      } else {
        localStorage.removeItem('EXTERNAL_API_KEY_DANILO');
        localStorage.removeItem('rma_po_api_key');
        clearUnauthorized();
        try {
          await supabase.from('products').delete().eq('barcode', '__CONFIG_PO_API_KEY__');
        } catch (e) {}
      }
    }
  },

  getApiKey() {
    return getApiKey();
  },

  isUnauthorized() {
    return isApiUnauthorized;
  },

  /**
   * Healthcheck & table access check
   */
  async testConnection(force = false) {
    let key = getApiKey();
    if (!key || key === 'pk_live_po_cloud_db_2026_dev_key') {
      const cloudKey = await this.loadApiKeyFromCloud();
      if (cloudKey) key = cloudKey;
    }

    if (isApiUnauthorized && !force) {
      const cloudKey = await this.loadApiKeyFromCloud();
      if (cloudKey) {
        key = cloudKey;
      } else {
        return { connected: false, error: 'Product Catalog API Key is unauthorized (HTTP 401). Update key in Settings.' };
      }
    }

    lastCheckTime = Date.now();

    try {
      const res = await fetch(`${BASE_URL}/tables`, {
        headers: {
          'X-API-Key': key,
          'Accept': 'application/json'
        }
      });
      if (!res.ok) {
        if (res.status === 401) markUnauthorized();
        return { connected: false, error: `HTTP ${res.status}: ${res.statusText}` };
      }
      clearUnauthorized();
      const data = await res.json();
      return { 
        connected: true, 
        tableCount: data.total_tables || 24,
        message: 'Connected to Live Purchase Orders API v1 (Laravel Cloud)'
      };
    } catch (err) {
      return { connected: false, error: err.message };
    }
  },

  /**
   * Fast parallelized lookup of a single product by Barcode or SKU code
   * Checks erply_products table (5,793+ items) across ean_code, code2, and code
   * with a bounded total timeout and optional AbortSignal / error propagation.
   */
  async findProductByBarcode(barcodeOrCode, { signal, throwOnError = false, totalTimeoutMs = 3000 } = {}) {
    if (!barcodeOrCode) return null;
    const clean = String(barcodeOrCode).trim();
    if (!clean) return null;

    const makeAbortError = () => {
      const err = new Error('Barcode lookup aborted');
      err.name = 'AbortError';
      return err;
    };
    if (signal?.aborted) throw makeAbortError();

    let key = getApiKey();
    if (!key || key === 'pk_live_po_cloud_db_2026_dev_key' || isApiUnauthorized) {
      const cloudKey = await this.loadApiKeyFromCloud();
      if (signal?.aborted) throw makeAbortError();
      if (cloudKey) {
        key = cloudKey;
      } else if (isApiUnauthorized) {
        if (throwOnError) {
          const err = new Error('Live catalog API authentication unavailable');
          err.code = 'ERPLY_UNAVAILABLE';
          err.retryable = true;
          throw err;
        }
        return null;
      }
    }

    const cols = 'id,code,code2,ean_code,name,priceWithVat,price,supplierName,brandName,unitName,hasSerialNumbers';
    const codeCandidates = Array.from(new Set([clean, clean.toUpperCase(), clean.toLowerCase()]));
    const fields = ['ean_code', 'code2', 'code'];
    const probes = [];
    fields.forEach((field, priority) => {
      codeCandidates.forEach((code, candidateIdx) => {
        probes.push({
          field,
          priority,
          candidateIdx,
          url: `${BASE_URL}/data/erply_products?${field}=${encodeURIComponent(code)}&columns=${cols}`
        });
      });
    });

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) throw makeAbortError();
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, totalTimeoutMs);

    let anyHealthyResponse = false;
    let lastError = null;
    const matches = [];

    try {
      await Promise.all(
        probes.map(async (probe) => {
          try {
            const res = await fetch(probe.url, {
              headers: {
                'X-API-Key': key,
                'Accept': 'application/json'
              },
              signal: controller.signal
            });

            if (res.status === 401) {
              markUnauthorized();
              lastError = 'Live catalog API unauthorized (HTTP 401)';
              return;
            }

            if (!res.ok) {
              lastError = `Live catalog API HTTP ${res.status}`;
              return;
            }

            const json = await res.json();
            anyHealthyResponse = true;
            if (Array.isArray(json?.data) && json.data.length > 0) {
              matches.push({
                priority: probe.priority,
                candidateIdx: probe.candidateIdx,
                item: json.data[0]
              });
              if (probe.priority === 0 && probe.candidateIdx === 0) {
                controller.abort();
              }
            }
          } catch (err) {
            if (signal?.aborted) return;
            if (err?.name === 'AbortError' && !timedOut) return;
            lastError = timedOut ? 'Live catalog API timed out' : (err?.message || 'Live catalog API network error');
          }
        })
      );
    } finally {
      clearTimeout(timer);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }

    if (signal?.aborted) throw makeAbortError();

    if (matches.length > 0) {
      matches.sort((a, b) => (a.priority - b.priority) || (a.candidateIdx - b.candidateIdx));
      return normalizeProduct(matches[0].item);
    }

    if (!anyHealthyResponse && throwOnError) {
      const err = new Error(lastError || 'Live catalog API unavailable');
      err.code = 'ERPLY_UNAVAILABLE';
      err.retryable = true;
      throw err;
    }

    // Confirmed not found in erply_products
    return null;
  },

  /**
   * Real-time search across live products in erply_products
   * Supports product names, SKUs (code), and barcodes (ean_code / code2), with AbortSignal cancellation.
   */
  async searchProducts(query, limit = 250, { signal } = {}) {
    if (!query || query.trim().length === 0) return [];
    if (signal?.aborted) {
      const abortErr = new Error('Product search aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const trimmed = query.trim();

    let key = getApiKey();
    if (!key || key === 'pk_live_po_cloud_db_2026_dev_key' || isApiUnauthorized) {
      const cloudKey = await this.loadApiKeyFromCloud();
      if (signal?.aborted) {
        const abortErr = new Error('Product search aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (cloudKey) {
        key = cloudKey;
      } else if (isApiUnauthorized) {
        return [];
      }
    }

    const hasNoSpaces = !/\s/.test(trimmed);
    const isNumericCode = /^\d{4,}$/.test(trimmed);
    const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    const uppercase = trimmed.toUpperCase();
    const lowercase = trimmed.toLowerCase();
    const cols = 'id,code,code2,ean_code,name,priceWithVat,price,supplierName,brandName,unitName,hasSerialNumbers';

    const queryUrls = [];
    if (isNumericCode) {
      const encoded = encodeURIComponent(trimmed);
      queryUrls.push(
        `${BASE_URL}/data/erply_products?ean_code=${encoded}&per_page=${limit}&columns=${cols}`,
        `${BASE_URL}/data/erply_products?code2=${encoded}&per_page=${limit}&columns=${cols}`,
        `${BASE_URL}/data/erply_products?code=${encoded}&per_page=${limit}&columns=${cols}`,
        `${BASE_URL}/data/erply_products?search=${encoded}&per_page=${limit}&columns=${cols}`
      );
    } else {
      const variations = Array.from(new Set([trimmed, capitalized, uppercase, lowercase]));
      variations.forEach((term) => {
        queryUrls.push(`${BASE_URL}/data/erply_products?search=${encodeURIComponent(term)}&per_page=${limit}&columns=${cols}`);
      });
      if (hasNoSpaces) {
        const codeVariations = Array.from(new Set([trimmed, uppercase, lowercase]));
        codeVariations.forEach((codeTerm) => {
          queryUrls.push(`${BASE_URL}/data/erply_products?code=${encodeURIComponent(codeTerm)}&per_page=${limit}&columns=${cols}`);
        });
        const barcodeVariations = Array.from(new Set([trimmed, uppercase]));
        barcodeVariations.forEach((bcTerm) => {
          queryUrls.push(
            `${BASE_URL}/data/erply_products?ean_code=${encodeURIComponent(bcTerm)}&per_page=${limit}&columns=${cols}`,
            `${BASE_URL}/data/erply_products?code2=${encodeURIComponent(bcTerm)}&per_page=${limit}&columns=${cols}`
          );
        });
      }
    }

    const merged = [];
    const seen = new Set();
    let sawUnauthorized = false;

    const batches = await Promise.all(
      queryUrls.map(async (url) => {
        if (isApiUnauthorized || signal?.aborted) return [];
        try {
          const res = await fetch(url, {
            headers: {
              'X-API-Key': key,
              'Accept': 'application/json'
            },
            signal
          });
          if (res.status === 401) {
            sawUnauthorized = true;
            return [];
          }
          if (res.ok) {
            const json = await res.json();
            return Array.isArray(json?.data) ? json.data : [];
          }
        } catch (err) {
          if (err?.name === 'AbortError') return [];
        }
        return [];
      })
    );

    if (signal?.aborted) {
      const abortErr = new Error('Product search aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    if (sawUnauthorized) {
      markUnauthorized();
      return [];
    }

    for (const batch of batches) {
      for (const rawItem of batch) {
        const norm = normalizeProduct(rawItem);
        const k = String(norm?.barcode || norm?.code || norm?.id || '').trim().toLowerCase();
        if (norm && !seen.has(k)) {
          seen.add(k);
          merged.push(norm);
        }
      }
    }

    merged.totalRecords = merged.length;
    merged.totalPages = 1;
    return merged.slice(0, limit);
  },

  /**
   * Fetch supplier directory from auto_po_supplier_contacts (610 records)
   */
  async getSuppliers(limit = 100) {
    try {
      const url = `${BASE_URL}/data/auto_po_supplier_contacts?per_page=${limit}&sort_by=full_company_name&sort_dir=asc`;
      const res = await fetch(url, {
        headers: {
          'X-API-Key': getApiKey(),
          'Accept': 'application/json'
        }
      });

      if (res.ok) {
        const json = await res.json();
        if (json.data && Array.isArray(json.data)) {
          return json.data;
        }
      }
    } catch (err) {
      console.warn('[PurchaseOrdersAPI] Fetch suppliers error:', err);
    }
    return [];
  }
};
