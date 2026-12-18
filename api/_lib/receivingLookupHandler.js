import { sendJson, setCorsHeaders } from './auth.js';
import {
  normalizeSkuForReceiving,
  extractMatchedSuppliersFromReceivingPayload,
  extractMatchedReceivingRecordsFromPayload
} from '../../src/utils/receivingLookupHelpers.js';

const DEFAULT_RECEIVING_API_BASE_URL = 'https://procurement-center-pingcon.laravel.cloud';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CACHE_MAX_ENTRIES = 250;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_CALLS = 50; // Stay safely under upstream 60 req/min limit
const UPSTREAM_TIMEOUT_MS = 4000;

const _skuCache = new Map(); // normalizedSku -> { data, expiresAt }
const _inFlight = new Map(); // normalizedSku -> Promise
let _upstreamCallTimestamps = [];

function stripWrappingQuotes(raw) {
  let s = String(raw || '').replace(/[\r\n]+/g, '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")) || (s.startsWith('`') && s.endsWith('`'))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function getReceivingConfig() {
  let rawBase = stripWrappingQuotes(process.env.RECEIVING_API_BASE_URL || '');
  rawBase = rawBase.replace(/^RECEIVING_API_BASE_URL\s*=\s*/i, '').trim();
  rawBase = stripWrappingQuotes(rawBase);
  if (!rawBase) {
    rawBase = DEFAULT_RECEIVING_API_BASE_URL;
  } else {
    if (!/^https?:\/\//i.test(rawBase)) {
      rawBase = `https://${rawBase}`;
    }
    rawBase = rawBase
      .replace(/\/+$/, '')
      .replace(/\/api\/v1\/receiving$/i, '')
      .replace(/\/api\/v1$/i, '')
      .replace(/\/+$/, '');
    try {
      const parsed = new URL(rawBase);
      if (!parsed.hostname || !parsed.hostname.includes('.')) {
        rawBase = DEFAULT_RECEIVING_API_BASE_URL;
      }
    } catch {
      rawBase = DEFAULT_RECEIVING_API_BASE_URL;
    }
  }

  let apiKey = stripWrappingQuotes(process.env.RECEIVING_API_KEY || '');
  apiKey = apiKey.replace(/^RECEIVING_API_KEY\s*=\s*/i, '').trim();
  apiKey = stripWrappingQuotes(apiKey);
  apiKey = apiKey.replace(/^bearer\s+/i, '').replace(/[\r\n\t]+/g, '').trim();
  return { baseUrl: rawBase, apiKey };
}

function sanitizeUpstreamError(err, apiKey) {
  let msg = String(err?.cause?.message || err?.message || err || 'Unknown error');
  if (apiKey && apiKey.length >= 6) {
    msg = msg.split(apiKey).join('[REDACTED]');
  }
  return msg.slice(0, 220);
}

function pruneRateWindow(now = Date.now()) {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  _upstreamCallTimestamps = _upstreamCallTimestamps.filter((ts) => ts > cutoff);
}

function canCallUpstream(now = Date.now()) {
  pruneRateWindow(now);
  return _upstreamCallTimestamps.length < RATE_LIMIT_MAX_CALLS;
}

function recordUpstreamCall(now = Date.now()) {
  pruneRateWindow(now);
  _upstreamCallTimestamps.push(now);
}

function readCache(key, now = Date.now()) {
  const entry = _skuCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    _skuCache.delete(key);
    return null;
  }
  // Refresh LRU order
  _skuCache.delete(key);
  _skuCache.set(key, entry);
  return entry.data;
}

function writeCache(key, data, now = Date.now()) {
  if (_skuCache.has(key)) {
    _skuCache.delete(key);
  }
  _skuCache.set(key, { data, expiresAt: now + CACHE_TTL_MS });
  while (_skuCache.size > CACHE_MAX_ENTRIES) {
    const oldestKey = _skuCache.keys().next().value;
    _skuCache.delete(oldestKey);
  }
}

/**
 * Test-only cache & rate-limit reset helper.
 */
export function _resetReceivingLookupCacheForTests() {
  _skuCache.clear();
  _inFlight.clear();
  _upstreamCallTimestamps = [];
}

/**
 * In-process helper usable by both the HTTP proxy handler and `api/v1/rma/index.js` POST.
 * Queries the Warehouse Receiving System API on-demand by SKU with in-memory TTL cache,
 * in-flight deduplication, and 50 req/min sliding-window rate-limit guard.
 */
export async function lookupReceivingBySku(rawSku, { fetchImpl = fetch } = {}) {
  const cleanSku = String(rawSku || '').trim();
  const normalizedSku = normalizeSkuForReceiving(cleanSku);
  if (!normalizedSku) {
    return {
      success: true,
      configured: true,
      cached: false,
      sku: '',
      matched: false,
      suppliers: []
    };
  }

  const cached = readCache(normalizedSku);
  if (cached) {
    return { ...cached, cached: true };
  }

  const { baseUrl, apiKey } = getReceivingConfig();
  if (!apiKey) {
    return {
      success: true,
      configured: false,
      cached: false,
      sku: cleanSku,
      matched: false,
      suppliers: []
    };
  }

  if (_inFlight.has(normalizedSku)) {
    return _inFlight.get(normalizedSku);
  }

  if (!canCallUpstream()) {
    return {
      success: true,
      configured: true,
      cached: false,
      rate_limited: true,
      sku: cleanSku,
      matched: false,
      suppliers: []
    };
  }

  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      recordUpstreamCall();
      const url = `${baseUrl}/api/v1/receiving?sku=${encodeURIComponent(cleanSku)}&per_page=25`;
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-API-Key': apiKey,
          Accept: 'application/json'
        },
        signal: controller.signal
      });

      if (!response.ok) {
        return {
          success: false,
          configured: true,
          cached: false,
          fallback: true,
          upstream_status: response.status,
          sku: cleanSku,
          matched: false,
          suppliers: []
        };
      }

      const payload = await response.json();
      const suppliers = extractMatchedSuppliersFromReceivingPayload(payload, cleanSku);
      const records = extractMatchedReceivingRecordsFromPayload(payload, cleanSku);
      const result = {
        success: true,
        configured: true,
        cached: false,
        sku: cleanSku,
        matched: suppliers.length > 0,
        suppliers,
        records,
        meta: {
          upstream_total: Number(payload?.meta?.total || 0),
          matched_supplier_count: suppliers.length,
          po_matched_supplier_count: suppliers.filter((s) => Boolean(s?.po_number && String(s.po_number).trim())).length,
          matched_record_count: records.length
        }
      };

      writeCache(normalizedSku, result);
      return result;
    } catch (err) {
      return {
        success: false,
        configured: true,
        cached: false,
        fallback: true,
        error: err?.name === 'AbortError' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR',
        error_detail: sanitizeUpstreamError(err, apiKey),
        sku: cleanSku,
        matched: false,
        suppliers: [],
        records: []
      };
    } finally {
      clearTimeout(timer);
      _inFlight.delete(normalizedSku);
    }
  })();

  _inFlight.set(normalizedSku, task);
  return task;
}

/**
 * Optional reference lookup: GET /api/v1/receiving/{reference}
 */
export async function lookupReceivingByReference(rawReference, { fetchImpl = fetch } = {}) {
  const cleanRef = String(rawReference || '').trim();
  if (!cleanRef) {
    return { success: false, error: 'VALIDATION_ERROR', message: 'reference is required.' };
  }

  const cacheKey = `REF:${cleanRef.toUpperCase()}`;
  const cached = readCache(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const { baseUrl, apiKey } = getReceivingConfig();
  if (!apiKey) {
    return { success: true, configured: false, cached: false, reference: cleanRef, data: null };
  }

  if (!canCallUpstream()) {
    return { success: true, configured: true, cached: false, rate_limited: true, reference: cleanRef, data: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    recordUpstreamCall();
    const url = `${baseUrl}/api/v1/receiving/${encodeURIComponent(cleanRef)}`;
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-API-Key': apiKey,
        Accept: 'application/json'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      return {
        success: false,
        configured: true,
        cached: false,
        upstream_status: response.status,
        reference: cleanRef,
        data: null
      };
    }
    const payload = await response.json();
    const result = {
      success: true,
      configured: true,
      cached: false,
      reference: cleanRef,
      data: payload?.data ?? payload ?? null
    };
    writeCache(cacheKey, result);
    return result;
  } catch (err) {
    return {
      success: false,
      configured: true,
      cached: false,
      error: err?.name === 'AbortError' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR',
      error_detail: sanitizeUpstreamError(err, apiKey),
      reference: cleanRef,
      data: null
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * HTTP handler multiplexed via `api/v1/products/[id].js` (`id=receiving`) and rewritten from `/api/receiving`.
 * Keeps total Vercel serverless functions strictly within the 12-function cap.
 */
export default async function receivingLookupHandler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return sendJson(res, 405, {
      success: false,
      error: 'METHOD_NOT_ALLOWED',
      message: 'Only GET is supported for Receiving API lookups.'
    });
  }

  const sku = String(req.query?.sku || '').trim();
  const reference = String(req.query?.reference || '').trim();

  if (!sku && !reference) {
    return sendJson(res, 400, {
      success: false,
      error: 'VALIDATION_ERROR',
      message: 'Query parameter "sku" or "reference" is required.'
    });
  }

  if (reference && !sku) {
    const refResult = await lookupReceivingByReference(reference);
    return sendJson(res, 200, refResult);
  }

  const result = await lookupReceivingBySku(sku);
  return sendJson(res, 200, result);
}
