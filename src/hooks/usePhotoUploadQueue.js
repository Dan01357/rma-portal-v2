import { useState, useRef, useCallback, useEffect } from 'react';
import { stampWatermarkOnImage, isFileWatermarked } from '../utils/cameraWatermark';

const DEFAULT_SLOT = 'default';

function createItemId(slotKey) {
  return `${slotKey}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Shared client-side optimistic photo queue supporting:
 * - Instant local preview thumbnails (URL.createObjectURL) with zero UI lockout
 * - Non-blocking background watermarking & Google Drive upload (/api/upload-photo)
 * - Controlled concurrency + first-upload folder-ID priming to avoid duplicate Drive folders
 * - Multi-slot support (Dispatch Pickup, Supplier RTV) & single-list mode (Warehouse Arrival, Reject, Public Portal)
 * - Per-item status: 'queued' | 'stamping' | 'uploading' | 'uploaded' | 'ready' | 'failed'
 * - Per-item retry, safe removal, waitForPending() for submit, and detachPendingTasks() for background handoff
 */
export function usePhotoUploadQueue({
  mode = 'upload', // 'upload' (stamp + upload immediately) | 'stamp-only' (stamp immediately, upload on submit)
  concurrency = 3,
  maxPerSlot = 10,
  maxTotal = 50,
  primeFirstFolder = false,
  getStampOptions = null, // (slotKey, item) => ({ addressText, addressLines, tagText, timestampText })
  uploadFn = null, // async (file, item, sharedContext) => string | { url, rmaFolderId, rmaFolderUrl, folderId, folderUrl }
  onItemComplete = null, // (item) => void
  onItemError = null // (item, err) => void
} = {}) {
  const [items, setItems] = useState([]);

  const itemsRef = useRef([]);
  const removedIdsRef = useRef(new Set());
  const objectUrlsRef = useRef(new Set());
  const detachedUrlsRef = useRef(new Set());
  const inFlightPromisesRef = useRef(new Map()); // id -> Promise<item>
  const activeCountRef = useRef(0);
  const primingPromiseRef = useRef(null);
  const sharedContextRef = useRef({ folderId: null, folderUrl: null });
  const unmountedRef = useRef(false);

  // Keep latest callbacks in refs so workers never see stale closures
  const configRef = useRef({
    mode,
    concurrency,
    maxPerSlot,
    maxTotal,
    primeFirstFolder,
    getStampOptions,
    uploadFn,
    onItemComplete,
    onItemError
  });
  configRef.current = {
    mode,
    concurrency,
    maxPerSlot,
    maxTotal,
    primeFirstFolder,
    getStampOptions,
    uploadFn,
    onItemComplete,
    onItemError
  };

  const syncItems = useCallback((updater) => {
    setItems((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      itemsRef.current = next;
      return next;
    });
  }, []);

  const patchItem = useCallback((id, patch) => {
    if (removedIdsRef.current.has(id) || unmountedRef.current) return;
    syncItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, ...(typeof patch === 'function' ? patch(it) : patch) } : it))
    );
  }, [syncItems]);

  const setSharedFolderContext = useCallback(({ folderId = null, folderUrl = null } = {}) => {
    if (folderId) sharedContextRef.current.folderId = folderId;
    if (folderUrl) sharedContextRef.current.folderUrl = folderUrl;
  }, []);

  const resetQueue = useCallback((initialEntries = [], { revokeOld = true } = {}) => {
    if (revokeOld) {
      objectUrlsRef.current.forEach((u) => {
        if (!detachedUrlsRef.current.has(u)) {
          try { URL.revokeObjectURL(u); } catch {}
        }
      });
      objectUrlsRef.current.clear();
    }
    removedIdsRef.current.clear();
    inFlightPromisesRef.current.clear();
    activeCountRef.current = 0;
    primingPromiseRef.current = null;
    sharedContextRef.current = { folderId: null, folderUrl: null };

    const normalized = (Array.isArray(initialEntries) ? initialEntries : [])
      .filter(Boolean)
      .map((entry, idx) => {
        if (typeof entry === 'string') {
          return {
            id: `existing-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            slotKey: DEFAULT_SLOT,
            file: null,
            stampedFile: null,
            previewUrl: entry,
            remoteUrl: entry,
            driveFolderId: null,
            driveFolderUrl: null,
            status: 'uploaded',
            error: '',
            isExisting: true
          };
        }
        const slotKey = entry.slotKey || DEFAULT_SLOT;
        const url = entry.remoteUrl || entry.existingUrl || entry.url || entry.previewUrl || '';
        return {
          id: entry.id || `existing-${slotKey}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          slotKey,
          file: entry.file || null,
          stampedFile: entry.stampedFile || null,
          previewUrl: entry.previewUrl || url,
          remoteUrl: entry.remoteUrl || entry.existingUrl || (entry.isExisting ? url : ''),
          driveFolderId: entry.driveFolderId || null,
          driveFolderUrl: entry.driveFolderUrl || null,
          status: entry.status || (url ? 'uploaded' : 'queued'),
          error: entry.error || '',
          isExisting: entry.isExisting !== undefined ? Boolean(entry.isExisting) : Boolean(url && !entry.file)
        };
      });

    itemsRef.current = normalized;
    setItems(normalized);
  }, []);

  const runWorkerForItem = useCallback(async (itemSnapshot) => {
    const { id, slotKey } = itemSnapshot;
    const cfg = configRef.current;

    const execute = async () => {
      try {
        if (removedIdsRef.current.has(id)) return null;

        let workingFile = itemSnapshot.stampedFile || itemSnapshot.file;
        if (!workingFile) {
          throw new Error('Missing photo file.');
        }

        // Step 1: Stamp watermark if not already stamped
        if (!isFileWatermarked(workingFile) && cfg.getStampOptions) {
          patchItem(id, { status: 'stamping', error: '' });
          const stampOpts = cfg.getStampOptions(slotKey, itemSnapshot) || {};
          if (stampOpts !== false) {
            const stamped = await stampWatermarkOnImage(workingFile, stampOpts);
            if (removedIdsRef.current.has(id)) return null;
            workingFile = stamped || workingFile;
            let nextPreview = itemSnapshot.previewUrl;
            if (workingFile !== itemSnapshot.file) {
              try {
                const stampedUrl = URL.createObjectURL(workingFile);
                objectUrlsRef.current.add(stampedUrl);
                nextPreview = stampedUrl;
              } catch {}
            }
            patchItem(id, { stampedFile: workingFile, file: workingFile, previewUrl: nextPreview });
          }
        }

        if (removedIdsRef.current.has(id)) return null;

        // Stamp-only mode (e.g., Public Portal intake where upload happens on Submit)
        if (cfg.mode === 'stamp-only' || !cfg.uploadFn) {
          const completed = {
            ...itemSnapshot,
            file: workingFile,
            stampedFile: workingFile,
            status: 'ready',
            error: ''
          };
          patchItem(id, { status: 'ready', file: workingFile, stampedFile: workingFile, error: '' });
          cfg.onItemComplete?.(completed);
          return completed;
        }

        // Step 2: Upload to Google Drive (/api/upload-photo via uploadFn)
        patchItem(id, { status: 'uploading', error: '' });
        const result = await cfg.uploadFn(workingFile, { ...itemSnapshot, file: workingFile, stampedFile: workingFile }, sharedContextRef.current);

        if (removedIdsRef.current.has(id)) return null;

        const resolvedUrl = typeof result === 'string' ? result : (result?.url || '');
        if (!resolvedUrl || typeof resolvedUrl !== 'string') {
          throw new Error('Upload did not return a valid photo URL.');
        }
        const driveFolderId = typeof result === 'object' ? (result?.rmaFolderId || result?.folderId || null) : null;
        const driveFolderUrl = typeof result === 'object' ? (result?.rmaFolderUrl || result?.folderUrl || null) : null;
        if (driveFolderId && !sharedContextRef.current.folderId) {
          sharedContextRef.current.folderId = driveFolderId;
        }
        if (driveFolderUrl && !sharedContextRef.current.folderUrl) {
          sharedContextRef.current.folderUrl = driveFolderUrl;
        }

        const completed = {
          ...itemSnapshot,
          file: workingFile,
          stampedFile: workingFile,
          remoteUrl: resolvedUrl,
          driveFolderId,
          driveFolderUrl,
          status: 'uploaded',
          error: ''
        };
        patchItem(id, {
          remoteUrl: resolvedUrl,
          driveFolderId,
          driveFolderUrl,
          status: 'uploaded',
          error: ''
        });
        cfg.onItemComplete?.(completed);
        return completed;
      } catch (err) {
        const message = err?.message || 'Photo upload failed.';
        const failed = { ...itemSnapshot, status: 'failed', error: message };
        patchItem(id, { status: 'failed', error: message });
        cfg.onItemError?.(failed, err);
        return failed;
      }
    };

    const promise = execute();
    inFlightPromisesRef.current.set(id, promise);
    return promise;
  }, [patchItem]);

  const pumpQueueRef = useRef(null);

  const pumpQueue = useCallback(() => {
    const cfg = configRef.current;
    const maxConcurrent = Math.max(1, Number(cfg.concurrency) || 3);

    // If primeFirstFolder is enabled and we don't have a folderId yet, wait for the priming upload
    if (cfg.primeFirstFolder && cfg.mode === 'upload' && !sharedContextRef.current.folderId && primingPromiseRef.current) {
      return;
    }

    while (activeCountRef.current < maxConcurrent) {
      const nextQueued = itemsRef.current.find(
        (it) => it.status === 'queued' && !inFlightPromisesRef.current.has(it.id) && !removedIdsRef.current.has(it.id)
      );
      if (!nextQueued) break;

      const isPriming = Boolean(
        cfg.primeFirstFolder &&
        cfg.mode === 'upload' &&
        !sharedContextRef.current.folderId &&
        !primingPromiseRef.current &&
        activeCountRef.current === 0
      );

      activeCountRef.current += 1;
      const workerPromise = runWorkerForItem(nextQueued).finally(() => {
        activeCountRef.current = Math.max(0, activeCountRef.current - 1);
        inFlightPromisesRef.current.delete(nextQueued.id);
        if (isPriming) {
          primingPromiseRef.current = null;
        }
        pumpQueueRef.current?.();
      });

      if (isPriming) {
        primingPromiseRef.current = workerPromise;
        break;
      }
    }
  }, [runWorkerForItem]);

  pumpQueueRef.current = pumpQueue;

  const enqueueFiles = useCallback((filesInput, slotKey = DEFAULT_SLOT) => {
    const rawFiles = Array.from(filesInput || []).filter(Boolean);
    if (rawFiles.length === 0) {
      return { added: [], skipped: 0, limitReason: '' };
    }

    const cfg = configRef.current;
    const current = itemsRef.current;
    const currentSlotCount = current.filter((it) => it.slotKey === slotKey).length;
    const currentTotalCount = current.length;

    const slotRoom = Math.max(0, (Number(cfg.maxPerSlot) || 10) - currentSlotCount);
    const totalRoom = Math.max(0, (Number(cfg.maxTotal) || 50) - currentTotalCount);
    const allowed = Math.min(slotRoom, totalRoom);

    if (allowed <= 0) {
      return {
        added: [],
        skipped: rawFiles.length,
        limitReason: slotRoom <= 0 ? 'slot_limit' : 'total_limit'
      };
    }

    const accepted = rawFiles.slice(0, allowed);
    const newEntries = accepted.map((file) => {
      let previewUrl = '';
      try {
        previewUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(previewUrl);
      } catch {}
      return {
        id: createItemId(slotKey),
        slotKey,
        file,
        stampedFile: isFileWatermarked(file) ? file : null,
        previewUrl,
        remoteUrl: '',
        driveFolderId: null,
        driveFolderUrl: null,
        status: 'queued',
        error: '',
        isExisting: false
      };
    });

    const nextList = [...itemsRef.current, ...newEntries];
    itemsRef.current = nextList;
    setItems(nextList);

    // Start workers immediately on next microtask so React state and refs are aligned
    Promise.resolve().then(() => pumpQueueRef.current?.());

    return {
      added: newEntries,
      skipped: rawFiles.length - accepted.length,
      limitReason: rawFiles.length > accepted.length ? (slotRoom < totalRoom ? 'slot_limit' : 'total_limit') : ''
    };
  }, []);

  const retryItem = useCallback((id) => {
    const target = itemsRef.current.find((it) => it.id === id);
    if (!target || target.status !== 'failed') return;
    const nextList = itemsRef.current.map((it) =>
      it.id === id ? { ...it, status: 'queued', error: '' } : it
    );
    itemsRef.current = nextList;
    setItems(nextList);
    Promise.resolve().then(() => pumpQueueRef.current?.());
  }, []);

  const retryAllFailed = useCallback(() => {
    const hasFailed = itemsRef.current.some((it) => it.status === 'failed');
    if (!hasFailed) return;
    const nextList = itemsRef.current.map((it) =>
      it.status === 'failed' ? { ...it, status: 'queued', error: '' } : it
    );
    itemsRef.current = nextList;
    setItems(nextList);
    Promise.resolve().then(() => pumpQueueRef.current?.());
  }, []);

  const removeItem = useCallback((id) => {
    removedIdsRef.current.add(id);
    const target = itemsRef.current.find((it) => it.id === id);
    if (target?.previewUrl && objectUrlsRef.current.has(target.previewUrl) && !detachedUrlsRef.current.has(target.previewUrl)) {
      try { URL.revokeObjectURL(target.previewUrl); } catch {}
      objectUrlsRef.current.delete(target.previewUrl);
    }
    const nextList = itemsRef.current.filter((it) => it.id !== id);
    itemsRef.current = nextList;
    setItems(nextList);
  }, []);

  const waitForPending = useCallback(async () => {
    // Pump any queued items and loop until no items remain queued/stamping/uploading
    let guard = 0;
    while (guard < 200) {
      guard += 1;
      pumpQueueRef.current?.();
      const activePromises = Array.from(inFlightPromisesRef.current.values());
      const hasQueued = itemsRef.current.some(
        (it) => it.status === 'queued' || it.status === 'stamping' || it.status === 'uploading'
      );
      if (activePromises.length === 0 && !hasQueued) break;
      if (activePromises.length > 0) {
        await Promise.allSettled(activePromises);
      } else {
        await new Promise((r) => setTimeout(r, 25));
      }
    }

    const finalItems = itemsRef.current;
    const uploadedUrls = finalItems.map((it) => it.remoteUrl).filter(Boolean);
    const failedItems = finalItems.filter((it) => it.status === 'failed');
    return {
      items: finalItems,
      uploadedUrls,
      failedItems,
      failedCount: failedItems.length,
      folderId: sharedContextRef.current.folderId,
      folderUrl: sharedContextRef.current.folderUrl
    };
  }, []);

  /**
   * Detaches all pending/in-flight/failed items so a closing modal can hand them off
   * to backgroundPhotoUploadService without cancelling active Drive uploads or revoking their preview URLs.
   */
  const detachPendingTasks = useCallback(() => {
    const current = itemsRef.current;
    const readyUrls = current
      .filter((it) => it.status === 'uploaded' && it.remoteUrl)
      .map((it) => it.remoteUrl);

    const pendingTasks = current
      .filter((it) => it.status === 'queued' || it.status === 'stamping' || it.status === 'uploading' || it.status === 'failed')
      .map((it) => {
        if (it.previewUrl) detachedUrlsRef.current.add(it.previewUrl);
        return {
          id: it.id,
          slotKey: it.slotKey,
          file: it.stampedFile || it.file,
          rawFile: it.file,
          previewUrl: it.previewUrl,
          status: it.status,
          inFlightPromise: inFlightPromisesRef.current.get(it.id) || null
        };
      });

    return { readyUrls, pendingTasks };
  }, []);

  // Cleanup ObjectURLs on unmount (except detached URLs owned by background service)
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      objectUrlsRef.current.forEach((u) => {
        if (!detachedUrlsRef.current.has(u)) {
          try { URL.revokeObjectURL(u); } catch {}
        }
      });
      objectUrlsRef.current.clear();
    };
  }, []);

  const getSlotItems = useCallback(
    (slotKey = DEFAULT_SLOT) => items.filter((it) => it.slotKey === slotKey),
    [items]
  );

  const pendingCount = items.filter(
    (it) => it.status === 'queued' || it.status === 'stamping' || it.status === 'uploading'
  ).length;
  const failedCount = items.filter((it) => it.status === 'failed').length;
  const uploadedCount = items.filter((it) => it.status === 'uploaded' || it.status === 'ready').length;

  return {
    items,
    itemsRef,
    pendingCount,
    failedCount,
    uploadedCount,
    hasPending: pendingCount > 0,
    hasFailed: failedCount > 0,
    getSlotItems,
    enqueueFiles,
    retryItem,
    retryAllFailed,
    removeItem,
    resetQueue,
    waitForPending,
    detachPendingTasks,
    setSharedFolderContext
  };
}
