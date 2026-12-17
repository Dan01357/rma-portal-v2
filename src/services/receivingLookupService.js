import {
  normalizeSkuForReceiving,
  selectInitialReceivingSupplier
} from '../utils/receivingLookupHelpers';

const CLIENT_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const CLIENT_CACHE_MAX = 150;
const CLIENT_TIMEOUT_MS = 4500;

const _clientSkuCache = new Map();
const _clientInFlight = new Map();

function readClientCache(key, now = Date.now()) {
  const entry = _clientSkuCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    _clientSkuCache.delete(key);
    return null;
  }
  _clientSkuCache.delete(key);
  _clientSkuCache.set(key, entry);
  return entry.data;
}

function writeClientCache(key, data, now = Date.now()) {
  if (_clientSkuCache.has(key)) _clientSkuCache.delete(key);
  _clientSkuCache.set(key, { data, expiresAt: now + CLIENT_CACHE_TTL_MS });
  while (_clientSkuCache.size > CLIENT_CACHE_MAX) {
    const oldest = _clientSkuCache.keys().next().value;
    _clientSkuCache.delete(oldest);
  }
}

export const receivingLookupService = {
  clearCache() {
    _clientSkuCache.clear();
    _clientInFlight.clear();
  },

  /**
   * Queries our server-side Receiving API proxy (`GET /api/receiving?sku=<SKU>`).
   * Fail-open: returns `{ matched: false, suppliers: [] }` on network/timeout/server error
   * so RMA submission is never blocked.
   */
  async lookupBySku(rawSku, { forceRefresh = false } = {}) {
    const cleanSku = String(rawSku || '').trim();
    const key = normalizeSkuForReceiving(cleanSku);
    if (!key) {
      return { success: true, matched: false, sku: '', suppliers: [] };
    }

    if (!forceRefresh) {
      const cached = readClientCache(key);
      if (cached) return { ...cached, cached: true };
      if (_clientInFlight.has(key)) return _clientInFlight.get(key);
    }

    const task = (async () => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS) : null;
      try {
        const res = await fetch(`/api/receiving?sku=${encodeURIComponent(cleanSku)}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          ...(controller ? { signal: controller.signal } : {})
        });
        if (!res.ok) {
          return { success: false, matched: false, sku: cleanSku, suppliers: [], fallback: true };
        }
        const data = await res.json();
        const suppliers = Array.isArray(data?.suppliers) ? data.suppliers : [];
        const result = {
          success: data?.success !== false,
          configured: data?.configured !== false,
          matched: suppliers.length > 0,
          sku: cleanSku,
          suppliers
        };
        if (result.success && result.configured !== false) {
          writeClientCache(key, result);
        }
        return result;
      } catch (err) {
        console.warn('[receivingLookupService] Non-blocking fallback:', err?.message || err);
        return { success: false, matched: false, sku: cleanSku, suppliers: [], fallback: true };
      } finally {
        if (timer) clearTimeout(timer);
        _clientInFlight.delete(key);
      }
    })();

    _clientInFlight.set(key, task);
    return task;
  },

  /**
   * Convenience helper: queries by SKU and applies the 0/1/N initial selection rule.
   */
  async resolveInitialSupplierForSku(rawSku, { rng = Math.random, forceRefresh = false } = {}) {
    const cleanSku = String(rawSku || '').trim();
    if (!cleanSku) {
      return selectInitialReceivingSupplier([], '');
    }
    const res = await this.lookupBySku(cleanSku, { forceRefresh });
    return selectInitialReceivingSupplier(res?.suppliers || [], cleanSku, rng);
  }
};

export default receivingLookupService;
