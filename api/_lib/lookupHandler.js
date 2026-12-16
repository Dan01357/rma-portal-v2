import { supabase } from './supabase.js';
import { sendJson, setCorsHeaders } from './auth.js';
import { INITIAL_PRODUCTS } from './mockProducts.js';
import { applyDefaultVersionToProduct } from './productVersioning.js';

const DEFAULT_KNOWN_GPS_LOCATIONS = [
  {
    name: 'Pingcon Warehouse',
    street: '64 Mendez Rd',
    barangay: 'Baesa',
    city: 'Quezon City',
    region: 'Metro Manila',
    zip: '1106',
    formatted: '64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106',
    lat: 14.6683,
    lon: 121.0114,
    radiusMeters: 250
  }
];

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every((v) => Number.isFinite(Number(v)))) {
    return Infinity;
  }
  const R = 6371000;
  const dLat = toRadians(Number(lat2) - Number(lat1));
  const dLon = toRadians(Number(lon2) - Number(lon1));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(Number(lat1))) * Math.cos(toRadians(Number(lat2))) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatStructuredAddress({ street = '', barangay = '', city = '', region = '', zip = '' }) {
  const cleanStreet = String(street || '').trim();
  const cleanBarangay = String(barangay || '').trim();
  const cleanCity = String(city || '').trim();
  const cleanRegion = String(region || '').trim();
  const cleanZip = String(zip || '').trim();

  const regionZip = [
    cleanRegion && cleanRegion.toLowerCase() !== cleanCity.toLowerCase() ? cleanRegion : '',
    cleanZip
  ].filter(Boolean).join(' ').trim();

  const uniqueParts = [];
  for (const part of [
    cleanStreet,
    cleanBarangay && cleanBarangay.toLowerCase() !== cleanCity.toLowerCase() ? cleanBarangay : '',
    cleanCity,
    regionZip
  ]) {
    const clean = String(part || '').trim();
    if (!clean) continue;
    if (!uniqueParts.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      uniqueParts.push(clean);
    }
  }

  const formatted = uniqueParts.join(', ');
  const line1 = [
    cleanStreet,
    cleanBarangay && cleanBarangay.toLowerCase() !== cleanStreet.toLowerCase() ? cleanBarangay : ''
  ].filter(Boolean).join(', ') || cleanCity || formatted;

  const line2Parts = [];
  if (cleanCity && cleanCity.toLowerCase() !== line1.toLowerCase()) {
    line2Parts.push(cleanCity);
  }
  if (regionZip && regionZip.toLowerCase() !== line1.toLowerCase()) {
    line2Parts.push(regionZip);
  }
  const line2 = line2Parts.join(', ');
  const lines = [line1, line2].filter(Boolean);

  return { formatted, lines };
}

async function loadKnownGpsAnchors() {
  try {
    const queryPromise = supabase
      .from('rma_settings')
      .select('value')
      .eq('key', 'known_gps_locations')
      .maybeSingle();
    const { data, error } = await Promise.race([
      queryPromise,
      new Promise((resolve) => setTimeout(() => resolve({ data: null, error: { message: 'timeout' } }), 3000))
    ]);

    if (!error && data && data.value != null) {
      let parsed = data.value;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          parsed = null;
        }
      }
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.filter((a) => a && Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lon ?? a.lng)));
        if (valid.length > 0) return valid;
      }
    }
  } catch {
    // Quiet fallback to default warehouse anchor
  }
  return DEFAULT_KNOWN_GPS_LOCATIONS;
}

let _cachedCatalogApiKey = null;
let _cachedCatalogApiKeyAt = 0;
const CATALOG_API_KEY_TTL_MS = 5 * 60 * 1000;
const SUPABASE_LOOKUP_TIMEOUT_MS = 2500;
const SUPABASE_RETRY_DELAY_MS = 250;
const ERPLY_TOTAL_TIMEOUT_MS = 3500;
const CACHE_WRITE_TIMEOUT_MS = 1000;

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRealCatalogApiKey(val) {
  const s = String(val || '').trim();
  return Boolean(s && s !== 'pk_live_po_cloud_db_2026_dev_key');
}

/**
 * Retrieve the Laravel Cloud API Key:
 * 1. Checks server environment variables (EXTERNAL_CATALOG_API_KEY, etc.)
 * 2. Returns warm-lambda cached key (5 min TTL)
 * 3. Parallel fallback to Supabase products (__CONFIG_PO_API_KEY__) and rma_settings
 */
async function getCatalogApiKey(supabaseClient = supabase) {
  const envKey = process.env.EXTERNAL_CATALOG_API_KEY ||
                 process.env.EXTERNAL_API_KEY_DANILO ||
                 process.env.VITE_EXTERNAL_API_KEY_DANILO ||
                 process.env.PO_API_KEY ||
                 process.env.VITE_PO_API_KEY;

  if (isRealCatalogApiKey(envKey)) {
    return envKey.trim();
  }

  const now = Date.now();
  if (_cachedCatalogApiKey && now - _cachedCatalogApiKeyAt < CATALOG_API_KEY_TTL_MS) {
    return _cachedCatalogApiKey;
  }

  const withTimeout = (p, ms = 1500) => Promise.race([
    p.catch(() => ({ data: null })),
    new Promise((resolve) => setTimeout(() => resolve({ data: null }), ms))
  ]);

  try {
    const [prodRes, settingRes] = await Promise.all([
      withTimeout(
        supabaseClient
          .from('products')
          .select('code')
          .eq('barcode', '__CONFIG_PO_API_KEY__')
          .maybeSingle(),
        1500
      ),
      withTimeout(
        supabaseClient
          .from('rma_settings')
          .select('value')
          .eq('key', 'EXTERNAL_API_KEY_DANILO')
          .maybeSingle(),
        1500
      )
    ]);

    if (isRealCatalogApiKey(prodRes?.data?.code)) {
      _cachedCatalogApiKey = prodRes.data.code.trim();
      _cachedCatalogApiKeyAt = Date.now();
      return _cachedCatalogApiKey;
    }

    if (typeof settingRes?.data?.value === 'string' && isRealCatalogApiKey(settingRes.data.value)) {
      _cachedCatalogApiKey = settingRes.data.value.trim();
      _cachedCatalogApiKeyAt = Date.now();
      return _cachedCatalogApiKey;
    }
  } catch (e) {
    // Quiet catch
  }

  return envKey || 'pk_live_po_cloud_db_2026_dev_key';
}

function extractPcsPerCase(item) {
  const rawBrand = item?.brand_name || item?.brandName || '';
  const pcsMatch = String(rawBrand).match(/\[Pcs\/Cs:(\d+)\]/);
  const parsedBrandPcs = pcsMatch ? parseInt(pcsMatch[1], 10) : null;
  const rawPcs = item?.pieces_per_case ?? item?.piecesPerCase ?? parsedBrandPcs ?? null;
  const numPcs = Number(rawPcs);
  return Number.isFinite(numPcs) && numPcs > 0 ? numPcs : null;
}

function normalizeLookupItem(rawInput, source, fallbackBarcode = null) {
  if (!rawInput) return null;
  const raw = source === 'database' ? applyDefaultVersionToProduct(rawInput) : rawInput;
  const isErply = source === 'erply_api';
  const isMock = source === 'verified_catalog';
  const barcodeVal = isErply
    ? (raw.ean_code || raw.code2 || raw.barcode || fallbackBarcode || null)
    : (raw.barcode || fallbackBarcode || null);
  const rawSku = raw.code || raw.sku || null;
  const cleanSku = (rawSku && rawSku !== barcodeVal) ? rawSku : null;
  const rawBrand = raw.brand_name || raw.brandName || raw.brand || '';
  const cleanBrand = String(rawBrand).replace(/\s*\[Pcs\/Cs:\d+\]/g, '').trim() || null;
  const parsedPcs = extractPcsPerCase(raw);

  const rawPrice = Number(isMock ? (raw.unit_price || 0) : (raw.price || 0));
  const priceWithVat = isMock
    ? rawPrice * 1.12
    : (parseFloat(raw.priceWithVat) || parseFloat(raw.price_with_vat) || parseFloat(raw.price) || 0);
  const netPrice = isMock
    ? rawPrice
    : (parseFloat(raw.price) || (priceWithVat > 0 ? priceWithVat / 1.12 : 0));

  const supplierVal = raw.supplierName || raw.supplier_name || raw.supplier || 'Savemore';
  const unitVal = raw.unitName || raw.unit_name || 'pc';

  return {
    id: String(raw.id || cleanSku || barcodeVal || ''),
    barcode: barcodeVal || cleanSku || null,
    code: cleanSku,
    sku: cleanSku,
    ean_code: raw.ean_code || (!isErply && !isMock ? raw.barcode : null) || null,
    name: raw.name || '',
    price: netPrice,
    price_with_vat: priceWithVat,
    priceWithVat: priceWithVat,
    supplier_name: supplierVal,
    supplierName: supplierVal,
    supplier: supplierVal,
    brand_name: cleanBrand,
    brandName: cleanBrand,
    brand: cleanBrand,
    unit_name: unitVal,
    unitName: unitVal,
    pieces_per_case: parsedPcs,
    piecesPerCase: parsedPcs,
    has_serial_numbers: Boolean(raw.hasSerialNumbers || raw.has_serial_numbers || raw.requires_serial),
    hasSerialNumbers: Boolean(raw.hasSerialNumbers || raw.has_serial_numbers || raw.requires_serial),
    image_url: raw.image_url || raw.imageUrl || null,
    imageUrl: raw.imageUrl || raw.image_url || null,
    ae_name: raw.ae_name || null,
    ae_email: raw.ae_email || null,
    company: raw.company || null,
    is_verified: isErply || isMock ? true : (raw.is_verified !== false),
    isVerified: isErply || isMock ? true : (raw.is_verified !== false),
    sku_versions: Array.isArray(raw.sku_versions) ? raw.sku_versions : [],
    default_version_id: raw.default_version_id || null,
    versions_count: Number(raw.versions_count ?? raw.versionsCount ?? (Array.isArray(raw.sku_versions) ? raw.sku_versions.length : 1)) || 1,
    versionsCount: Number(raw.versionsCount ?? raw.versions_count ?? (Array.isArray(raw.sku_versions) ? raw.sku_versions.length : 1)) || 1,
    barcode_role: raw.barcode_role || 'active',
    replaces_barcode: raw.replaces_barcode || null,
    replaced_by_barcode: raw.replaced_by_barcode || null,
    source
  };
}

function selectBestProductMatch(rows, cleanQuery) {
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
}

async function cacheErplyProductSafely(normalized, supabaseClient = supabase) {
  const cleanBarcode = String(normalized?.barcode || '').trim();
  if (!cleanBarcode) return;
  const cleanCode = normalized?.code ? String(normalized.code).trim() : null;

  const { data: existingRows } = await supabaseClient
    .from('products')
    .select('id')
    .eq('barcode', cleanBarcode)
    .limit(1);

  const payload = {
    barcode: cleanBarcode,
    code: cleanCode,
    name: normalized.name,
    supplier_name: normalized.supplier_name,
    price: normalized.price,
    price_with_vat: normalized.price_with_vat,
    brand_name: normalized.brand_name,
    unit_name: normalized.unit_name,
    is_verified: true,
    updated_at: new Date().toISOString()
  };

  if (existingRows && existingRows.length > 0) {
    await supabaseClient.from('products').update(payload).eq('id', existingRows[0].id);
    return;
  }

  await supabaseClient.from('products').insert(payload);
}

/**
 * Query Supabase `products` for a trimmed barcode or case-insensitive SKU (`code`).
 * Runs two clean indexed queries in parallel with a bounded timeout and retries ONCE
 * on transient DB errors/timeouts so a momentary glitch never masquerades as "not registered".
 */
export async function querySupabaseProductsWithRetry(
  cleanBarcode,
  {
    supabaseClient = supabase,
    timeoutMs = SUPABASE_LOOKUP_TIMEOUT_MS,
    retryDelayMs = SUPABASE_RETRY_DELAY_MS
  } = {}
) {
  const runOnce = async () => {
    let timerId = null;
    try {
      const queryWork = Promise.all([
        supabaseClient
          .from('products')
          .select('*')
          .eq('barcode', cleanBarcode)
          .limit(50),
        supabaseClient
          .from('products')
          .select('*')
          .ilike('code', cleanBarcode)
          .limit(50)
      ]);

      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => reject(new Error('Supabase product lookup timed out')), timeoutMs);
      });

      const [byBarcodeRes, byCodeRes] = await Promise.race([queryWork, timeoutPromise]);

      if (byBarcodeRes?.error || byCodeRes?.error) {
        const err = byBarcodeRes?.error || byCodeRes?.error;
        return { rows: [], error: err };
      }

      const merged = [];
      const seen = new Set();
      for (const row of [...(byBarcodeRes?.data || []), ...(byCodeRes?.data || [])]) {
        if (!row) continue;
        const dedupeKey = row.id != null
          ? `id:${row.id}`
          : `${String(row.barcode || '').trim()}::${String(row.code || '').trim().toLowerCase()}`;
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          merged.push(row);
        }
      }
      return { rows: merged, error: null };
    } catch (err) {
      return { rows: [], error: err };
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  };

  let attempt = await runOnce();
  if (attempt.error) {
    if (retryDelayMs > 0) {
      await sleepMs(retryDelayMs);
    }
    attempt = await runOnce();
  }

  return {
    rows: attempt.rows || [],
    dbHealthy: !attempt.error,
    dbError: attempt.error ? (attempt.error.message || String(attempt.error)) : null
  };
}

/**
 * Parallelized ERPLY `erply_products` lookup bounded by a single safe total timeout budget.
 * Probes `ean_code` (priority 0), `code2` (priority 1), and `code` (priority 2) across
 * deduplicated case variations simultaneously, returning the highest-priority match and
 * reporting whether ERPLY was actually reachable (`erplyHealthy`).
 */
export async function queryErplyCatalogParallel(
  cleanBarcode,
  {
    apiKey,
    baseUrl,
    fetchImpl = fetch,
    totalTimeoutMs = ERPLY_TOTAL_TIMEOUT_MS
  } = {}
) {
  const cols = 'id,code,code2,ean_code,name,priceWithVat,price,supplierName,brandName,unitName,hasSerialNumbers';
  const codeCandidates = Array.from(new Set([cleanBarcode, cleanBarcode.toUpperCase(), cleanBarcode.toLowerCase()]));
  const fields = ['ean_code', 'code2', 'code'];

  const probes = [];
  fields.forEach((field, priority) => {
    codeCandidates.forEach((code, candidateIdx) => {
      probes.push({
        field,
        code,
        priority,
        candidateIdx,
        url: `${baseUrl}/data/erply_products?${field}=${encodeURIComponent(code)}&columns=${cols}`
      });
    });
  });

  const controller = new AbortController();
  let timedOut = false;
  const timerId = setTimeout(() => {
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
          const response = await fetchImpl(probe.url, {
            headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
            signal: controller.signal
          });

          if (!response || !response.ok) {
            lastError = `ERPLY HTTP ${response?.status || 'UNKNOWN'}`;
            return;
          }

          const json = await response.json();
          anyHealthyResponse = true;
          if (Array.isArray(json?.data) && json.data.length > 0) {
            matches.push({
              priority: probe.priority,
              candidateIdx: probe.candidateIdx,
              item: json.data[0]
            });
            // Top-priority exact ean_code match on the primary candidate: abort slower lower-priority probes
            if (probe.priority === 0 && probe.candidateIdx === 0) {
              controller.abort();
            }
          }
        } catch (err) {
          if (err?.name === 'AbortError' && !timedOut) {
            return;
          }
          lastError = timedOut ? 'ERPLY lookup timed out' : (err?.message || 'ERPLY network error');
        }
      })
    );
  } finally {
    clearTimeout(timerId);
  }

  matches.sort((a, b) => (a.priority - b.priority) || (a.candidateIdx - b.candidateIdx));
  return {
    matchedItem: matches[0]?.item || null,
    erplyHealthy: anyHealthyResponse,
    erplyError: anyHealthyResponse ? null : (lastError || 'ERPLY catalog unavailable')
  };
}

function isUsablePendingDescription(rawName, cleanBarcode) {
  const s = String(rawName || '').trim();
  if (!s) return false;
  if (cleanBarcode && s.toLowerCase() === String(cleanBarcode).trim().toLowerCase()) return false;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('unidentified') ||
    lower.startsWith('unknown item') ||
    lower.startsWith('awaiting') ||
    lower.startsWith('[deleted]') ||
    lower === 'n/a' ||
    lower === 'unknown'
  ) {
    return false;
  }
  return true;
}

function isExcludedReportForPendingLookup(row) {
  if (!row) return true;
  const status = String(row.status || '').toLowerCase();
  if (status === 'deleted' || status === 'trashed') return true;
  const rmaNum = String(row.rma_number || '').toUpperCase();
  if (rmaNum.includes('-TEST-')) return true;
  const notes = String(row.notes || '');
  if (/\[TEST_MODE\]|\[TRASHED\]/i.test(notes)) return true;
  const meta = row.ai_document_metadata && typeof row.ai_document_metadata === 'object' ? row.ai_document_metadata : null;
  if (meta && (meta.is_test === true || meta.test_mode === true || meta.is_trashed === true || meta.trashed_at)) {
    return true;
  }
  return false;
}

/**
 * Column-scoped, bounded lookup on Live `rma_reports` for an unregistered barcode's
 * most recently reported real item description so Public Portal reporters don't retype it.
 */
export async function findPreviousPendingDescription(
  cleanBarcode,
  { supabaseClient = supabase, timeoutMs = 1200 } = {}
) {
  if (!cleanBarcode || !supabaseClient || typeof supabaseClient.from !== 'function') return null;
  let timerId = null;
  try {
    const queryWork = supabaseClient
      .from('rma_reports')
      .select('name, unit_name, status, rma_number, notes, ai_document_metadata, created_at')
      .eq('barcode', cleanBarcode)
      .not('status', 'eq', 'deleted')
      .order('created_at', { ascending: false })
      .limit(10);

    const timeoutPromise = new Promise((resolve) => {
      timerId = setTimeout(() => resolve({ data: [], error: null }), timeoutMs);
    });

    const res = await Promise.race([queryWork, timeoutPromise]);
    const rows = Array.isArray(res?.data) ? res.data : [];
    for (const row of rows) {
      if (isExcludedReportForPendingLookup(row)) continue;
      if (isUsablePendingDescription(row.name, cleanBarcode)) {
        return {
          name: String(row.name).trim(),
          unit_name: row.unit_name ? String(row.unit_name).trim() : null
        };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

/**
 * Public Secure Product Lookup Endpoint:
 * GET /api/v1/products/lookup?barcode=[barcode]&search=[search]
 * 
 * Securely proxies external Laravel Cloud catalog calls on the server
 * so anonymous dock workers, mobile phones, and incognito sessions
 * never need client-side credentials.
 */
export function createLookupHandler(deps = {}) {
  const supabaseClient = deps.supabaseClient || supabase;
  const fetchImpl = deps.fetchImpl || fetch;
  const supabaseTimeoutMs = deps.supabaseTimeoutMs ?? SUPABASE_LOOKUP_TIMEOUT_MS;
  const supabaseRetryDelayMs = deps.supabaseRetryDelayMs ?? SUPABASE_RETRY_DELAY_MS;
  const erplyTotalTimeoutMs = deps.erplyTotalTimeoutMs ?? ERPLY_TOTAL_TIMEOUT_MS;
  const cacheWriteTimeoutMs = deps.cacheWriteTimeoutMs ?? CACHE_WRITE_TIMEOUT_MS;
  const resolveApiKey = deps.getCatalogApiKey || (() => getCatalogApiKey(supabaseClient));

  return async function handler(req, res) {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    if (req.method !== 'GET') {
      return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: `Method ${req.method} not allowed.` });
    }

  const actionParam = String(req.query?.action || '').trim().toLowerCase();
  if (actionParam === 'reverse-geocode') {
    const rawLat = Number(req.query?.lat ?? req.query?.latitude);
    const rawLon = Number(req.query?.lon ?? req.query?.lng ?? req.query?.longitude);

    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon) || rawLat < -90 || rawLat > 90 || rawLon < -180 || rawLon > 180) {
      return sendJson(res, 400, {
        success: false,
        error: 'INVALID_COORDINATES',
        message: 'Provide valid numeric lat (-90..90) and lon (-180..180) parameters.'
      });
    }

    const fallbackFormatted = `${rawLat.toFixed(5)}, ${rawLon.toFixed(5)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);

    try {
      // Priority 1: Known Warehouse / Dock Geofence Anchors (exact warehouse street & ZIP)
      const anchors = await loadKnownGpsAnchors();
      let matchedAnchor = null;
      let matchedDist = Infinity;
      for (const anchor of anchors) {
        const anchorLat = Number(anchor.lat);
        const anchorLon = Number(anchor.lon ?? anchor.lng);
        const radius = Number(anchor.radiusMeters) > 0 ? Number(anchor.radiusMeters) : 250;
        const dist = haversineMeters(rawLat, rawLon, anchorLat, anchorLon);
        if (dist <= radius && dist < matchedDist) {
          matchedAnchor = anchor;
          matchedDist = dist;
        }
      }

      if (matchedAnchor) {
        const street = String(matchedAnchor.street || '').trim();
        const barangay = String(matchedAnchor.barangay || '').trim();
        const city = String(matchedAnchor.city || '').trim();
        const region = String(matchedAnchor.region || '').trim();
        const zip = String(matchedAnchor.zip || '').trim();
        const { formatted: builtFormatted, lines: builtLines } = formatStructuredAddress({
          street,
          barangay,
          city,
          region,
          zip
        });
        const formatted = String(matchedAnchor.formatted || '').trim() || builtFormatted || fallbackFormatted;
        const lines = builtLines.length > 0 ? builtLines : [formatted];

        return sendJson(res, 200, {
          success: true,
          source: 'known_gps_anchor',
          anchorName: String(matchedAnchor.name || '').trim(),
          distanceMeters: Math.round(matchedDist),
          latitude: rawLat,
          longitude: rawLon,
          street,
          barangay,
          city,
          region,
          zip,
          country: 'Philippines',
          formatted,
          lines,
          display_name: formatted
        });
      }

      // Priority 2: Google Maps Geocoding API (if configured in env)
      const googleMapsKey = String(
        process.env.GOOGLE_MAPS_API_KEY ||
        process.env.GOOGLE_GEOCODING_API_KEY ||
        ''
      ).trim();

      if (googleMapsKey) {
        try {
          const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(rawLat)},${encodeURIComponent(rawLon)}&key=${encodeURIComponent(googleMapsKey)}`;
          const gRes = await fetch(gUrl, { signal: controller.signal });
          if (gRes.ok) {
            const gData = await gRes.json();
            if (gData?.status === 'OK' && Array.isArray(gData.results) && gData.results.length > 0) {
              const preferred =
                gData.results.find((r) => Array.isArray(r.types) && r.types.includes('street_address')) ||
                gData.results.find((r) => Array.isArray(r.types) && r.types.includes('premise')) ||
                gData.results[0];
              const comps = Array.isArray(preferred?.address_components) ? preferred.address_components : [];
              const getComp = (...types) => {
                for (const t of types) {
                  const found = comps.find((c) => Array.isArray(c.types) && c.types.includes(t));
                  if (found?.long_name) return String(found.long_name).trim();
                }
                return '';
              };
              const streetNum = getComp('street_number');
              const route = getComp('route');
              const street = [streetNum, route].filter(Boolean).join(' ').trim();
              const barangay = getComp('sublocality_level_2', 'sublocality_level_1', 'sublocality', 'neighborhood');
              const city = getComp('locality', 'administrative_area_level_2');
              const rawRegion = getComp('administrative_area_level_1');
              const region = /^national capital region$/i.test(rawRegion) ? 'Metro Manila' : rawRegion;
              const zip = getComp('postal_code');
              const country = getComp('country');
              const { formatted: builtFormatted, lines: builtLines } = formatStructuredAddress({
                street,
                barangay,
                city,
                region,
                zip
              });
              const formatted = builtFormatted || String(preferred?.formatted_address || '').trim() || fallbackFormatted;
              if (street || city || zip) {
                return sendJson(res, 200, {
                  success: true,
                  source: 'google_maps',
                  latitude: rawLat,
                  longitude: rawLon,
                  street,
                  barangay,
                  city,
                  region,
                  zip,
                  country,
                  formatted,
                  lines: builtLines.length > 0 ? builtLines : [formatted],
                  display_name: preferred?.formatted_address || formatted
                });
              }
            }
          }
        } catch {
          // Fall through cleanly to Priority 3 (Nominatim)
        }
      }

      // Priority 3: Nominatim Zoom-18 fallback prioritizing house_number + road -> barangay -> city -> region -> ZIP
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(rawLat)}&lon=${encodeURIComponent(rawLon)}&addressdetails=1&zoom=18`;
      const geoRes = await fetch(url, {
        headers: {
          'User-Agent': 'Wholesale-RMA-Portal/2.0 (finance2@keysysincorporated.com)',
          Accept: 'application/json',
          'Accept-Language': 'en'
        },
        signal: controller.signal
      });

      if (!geoRes.ok) {
        throw new Error(`Nominatim responded HTTP ${geoRes.status}`);
      }

      const data = await geoRes.json();
      const addr = data?.address || {};
      const primaryRoad = String(
        addr.road ||
        addr.pedestrian ||
        addr.residential ||
        addr.footway ||
        addr.path ||
        addr.building ||
        ''
      ).trim();
      const street = [addr.house_number, primaryRoad].filter(Boolean).join(' ').trim();
      const barangay = String(
        addr.suburb ||
        addr.quarter ||
        addr.city_district ||
        addr.neighbourhood ||
        addr.village ||
        addr.hamlet ||
        ''
      ).trim();
      const city = String(addr.city || addr.town || addr.municipality || addr.county || '').trim();
      const rawRegion = String(addr.state || addr.region || '').trim();
      const isNcrCity = /^(quezon city|manila|makati|pasig|taguig|mandaluyong|caloocan|paranaque|para\u00f1aque|las pinas|las pi\u00f1as|marikina|pasay|valenzuela|malabon|navotas|san juan|muntinlupa|pateros)$/i.test(city);
      const region = rawRegion || (isNcrCity ? 'Metro Manila' : '');
      const zip = String(addr.postcode || '').trim();
      const country = String(addr.country || '').trim();

      const { formatted: builtFormatted, lines } = formatStructuredAddress({
        street,
        barangay,
        city,
        region,
        zip
      });
      const formatted = builtFormatted || String(data?.display_name || '').trim() || fallbackFormatted;

      return sendJson(res, 200, {
        success: true,
        source: 'nominatim',
        latitude: rawLat,
        longitude: rawLon,
        street,
        barangay,
        city,
        region,
        zip,
        country,
        formatted,
        lines: lines.length > 0 ? lines : [formatted],
        display_name: data?.display_name || formatted
      });
    } catch (err) {
      return sendJson(res, 200, {
        success: false,
        fallback: true,
        error: err?.message || 'Reverse geocode unavailable',
        latitude: rawLat,
        longitude: rawLon,
        street: '',
        barangay: '',
        city: '',
        region: '',
        zip: '',
        formatted: fallbackFormatted,
        lines: [fallbackFormatted]
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const barcodeParam = req.query.barcode || req.query.code || req.query.ean_code;
  const searchParam = req.query.search || req.query.q;
  const limitParam = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);

  // --------------------------------------------------------------------------
  // MODE 1: SINGLE BARCODE / SKU LOOKUP
  // --------------------------------------------------------------------------
  if (barcodeParam) {
    const cleanBarcode = String(barcodeParam).trim();
    if (!cleanBarcode) {
      return sendJson(res, 400, { success: false, error: 'BAD_REQUEST', message: 'Barcode is required.' });
    }
    if (/^(RMA-|MANIFEST|NO-?LABEL-)/i.test(cleanBarcode)) {
      return sendJson(res, 200, { success: true, found: false, source: 'synthetic' });
    }

    try {
      // 1. Check Supabase 'products' table first (Priority 1) with 1 automatic retry on transient DB error
      const {
        rows: supaProds,
        dbHealthy,
        dbError
      } = await querySupabaseProductsWithRetry(cleanBarcode, {
        supabaseClient,
        timeoutMs: supabaseTimeoutMs,
        retryDelayMs: supabaseRetryDelayMs
      });

      if (dbHealthy && supaProds.length > 0) {
        const { primary, alternates, matchedBy } = selectBestProductMatch(supaProds, cleanBarcode);
        if (primary) {
          const normalizedPrimary = normalizeLookupItem(primary, 'database');
          const normalizedAlternates = alternates.map((alt) => normalizeLookupItem(alt, 'database'));

          // Case B: fetch sibling barcodes sharing the same SKU (bounded so it never stalls lookup)
          let linkedBarcodes = [];
          try {
            if (normalizedPrimary.code) {
              const siblingQuery = supabaseClient
                .from('products')
                .select('id, barcode, code, name, barcode_role, replaces_barcode, replaced_by_barcode, created_at')
                .ilike('code', normalizedPrimary.code)
                .limit(25);
              const { data: skuSiblings } = await Promise.race([
                siblingQuery,
                new Promise((resolve) => setTimeout(() => resolve({ data: [] }), 1200))
              ]);
              if (Array.isArray(skuSiblings)) {
                linkedBarcodes = skuSiblings
                  .filter((s) => s && String(s.barcode || '').trim() !== String(normalizedPrimary.barcode || '').trim() && !s.name?.startsWith('[DELETED]'))
                  .map((s) => ({
                    id: s.id,
                    barcode: String(s.barcode || '').trim(),
                    name: s.name || '',
                    barcode_role: s.barcode_role || 'active',
                    replaces_barcode: s.replaces_barcode || null,
                    replaced_by_barcode: s.replaced_by_barcode || null
                  }));
              }
            }
          } catch {}

          return sendJson(res, 200, {
            success: true,
            found: true,
            source: 'database',
            matchedBy,
            alternateMatchesCount: normalizedAlternates.length,
            alternateMatches: normalizedAlternates,
            linkedBarcodes,
            product: {
              ...normalizedPrimary,
              matchedBy,
              alternateMatchesCount: normalizedAlternates.length,
              alternateMatches: normalizedAlternates,
              linkedBarcodes
            }
          });
        }
      }

      // 2. Query Coworker's Live Catalog API (erply_products) in parallel with bounded total timeout
      const key = await resolveApiKey();
      const baseUrl = process.env.PO_API_URL || process.env.VITE_PO_API_URL || 'https://purchase-order-db-production-ff1oho.laravel.cloud/api/v1';
      const {
        matchedItem,
        erplyHealthy,
        erplyError
      } = await queryErplyCatalogParallel(cleanBarcode, {
        apiKey: key,
        baseUrl,
        fetchImpl,
        totalTimeoutMs: erplyTotalTimeoutMs
      });

      if (matchedItem) {
        const normalized = normalizeLookupItem(matchedItem, 'erply_api', cleanBarcode);

        // Cache into Supabase safely (bounded timeout, only when DB is healthy)
        if (dbHealthy) {
          try {
            await Promise.race([
              cacheErplyProductSafely(normalized, supabaseClient),
              sleepMs(cacheWriteTimeoutMs)
            ]);
          } catch (err) {}
        }

        return sendJson(res, 200, {
          success: true,
          found: true,
          source: 'erply_api',
          product: normalized
        });
      }

      // 3. Wholesale Verified Catalog Fallback (INITIAL_PRODUCTS)
      const mock = INITIAL_PRODUCTS.find(p =>
        p.barcode === cleanBarcode ||
        (p.sku && p.sku.toLowerCase() === cleanBarcode.toLowerCase())
      );

      if (mock) {
        return sendJson(res, 200, {
          success: true,
          found: true,
          source: 'verified_catalog',
          product: normalizeLookupItem(mock, 'verified_catalog')
        });
      }

      // 4. Never masquerade a DB or Live Catalog outage as "not registered"
      if (!dbHealthy || !erplyHealthy) {
        const degradedSources = [];
        if (!dbHealthy) degradedSources.push('database');
        if (!erplyHealthy) degradedSources.push('erply_api');
        console.warn('Product lookup degraded (returning 503):', {
          barcode: cleanBarcode,
          degradedSources,
          dbError,
          erplyError
        });
        return sendJson(res, 503, {
          success: false,
          found: false,
          error: 'LOOKUP_UNAVAILABLE',
          retryable: true,
          degradedSources,
          product: null,
          message: 'Product catalog lookup is temporarily unavailable. Please retry lookup.'
        });
      }

      // 5. Confirmed not registered in BOTH Saved Products & Live Catalog API
      // Check if this barcode was previously reported in a Live pending/unknown-barcode RMA
      // so Public Portal reporters don't have to retype the description repeatedly.
      const previousPendingReport = await findPreviousPendingDescription(cleanBarcode, {
        supabaseClient,
        timeoutMs: 1200
      });

      return sendJson(res, 200, {
        success: true,
        found: false,
        confirmedUnregistered: true,
        product: null,
        previousPendingReport: previousPendingReport || null,
        message: `Barcode "${cleanBarcode}" is not registered in the catalog.`
      });
    } catch (err) {
      console.error('Error during product lookup proxy:', err);
      return sendJson(res, 503, {
        success: false,
        found: false,
        error: 'LOOKUP_UNAVAILABLE',
        retryable: true,
        product: null,
        message: err?.message || 'Product catalog lookup failed. Please retry lookup.'
      });
    }
  }

  // --------------------------------------------------------------------------
  // MODE 2: MULTI-PRODUCT KEYWORD / BARCODE / SKU SEARCH
  // --------------------------------------------------------------------------
  if (searchParam) {
    const cleanSearch = String(searchParam).trim();
    if (!cleanSearch) {
      return sendJson(res, 200, { success: true, count: 0, products: [] });
    }

    try {
      const results = [];
      const seenKeys = new Set();

      const hasNoSpaces = !/\s/.test(cleanSearch);
      const isNumericCode = /^\d{4,}$/.test(cleanSearch);
      const capitalized = cleanSearch.charAt(0).toUpperCase() + cleanSearch.slice(1);
      const uppercase = cleanSearch.toUpperCase();
      const lowercase = cleanSearch.toLowerCase();

      const baseUrl = process.env.PO_API_URL || process.env.VITE_PO_API_URL || 'https://purchase-order-db-production-ff1oho.laravel.cloud/api/v1';
      const cols = 'id,code,code2,ean_code,name,priceWithVat,price,supplierName,brandName,unitName,hasSerialNumbers';

      const erplyUrls = [];
      if (isNumericCode) {
        // Numeric barcode: 4 targeted probes (ean_code, code2, code, search) — zero redundant case variants
        const encoded = encodeURIComponent(cleanSearch);
        erplyUrls.push(
          `${baseUrl}/data/erply_products?ean_code=${encoded}&per_page=25&columns=${cols}`,
          `${baseUrl}/data/erply_products?code2=${encoded}&per_page=25&columns=${cols}`,
          `${baseUrl}/data/erply_products?code=${encoded}&per_page=25&columns=${cols}`,
          `${baseUrl}/data/erply_products?search=${encoded}&per_page=25&columns=${cols}`
        );
      } else {
        const searchVariations = Array.from(new Set([cleanSearch, capitalized, uppercase, lowercase]));
        for (const term of searchVariations) {
          erplyUrls.push(`${baseUrl}/data/erply_products?search=${encodeURIComponent(term)}&per_page=25&columns=${cols}`);
        }
        if (hasNoSpaces) {
          const codeVariations = Array.from(new Set([cleanSearch, uppercase, lowercase]));
          for (const codeTerm of codeVariations) {
            erplyUrls.push(`${baseUrl}/data/erply_products?code=${encodeURIComponent(codeTerm)}&per_page=25&columns=${cols}`);
          }
          const barcodeVariations = Array.from(new Set([cleanSearch, uppercase]));
          for (const bcTerm of barcodeVariations) {
            erplyUrls.push(
              `${baseUrl}/data/erply_products?ean_code=${encodeURIComponent(bcTerm)}&per_page=25&columns=${cols}`,
              `${baseUrl}/data/erply_products?code2=${encodeURIComponent(bcTerm)}&per_page=25&columns=${cols}`
            );
          }
        }
      }

      // Run Supabase products search & Coworker ERPLY API probes in parallel with bounded timeout
      const erplyController = new AbortController();
      const erplyTimer = setTimeout(() => erplyController.abort(), erplyTotalTimeoutMs);

      const supaSearchPromise = (async () => {
        try {
          const { data } = await Promise.race([
            supabaseClient
              .from('products')
              .select('*')
              .or(`name.ilike.%${cleanSearch}%,barcode.ilike.%${cleanSearch}%,code.ilike.%${cleanSearch}%`)
              .order('is_verified', { ascending: false })
              .limit(limitParam),
            new Promise((resolve) => setTimeout(() => resolve({ data: [] }), supabaseTimeoutMs))
          ]);
          return Array.isArray(data) ? data : [];
        } catch {
          return [];
        }
      })();

      const erplySearchPromise = (async () => {
        try {
          const key = await resolveApiKey();
          const responses = await Promise.all(
            erplyUrls.map(async (url) => {
              try {
                const r = await fetchImpl(url, {
                  headers: { 'X-API-Key': key, Accept: 'application/json' },
                  signal: erplyController.signal
                });
                if (!r || !r.ok) return [];
                const j = await r.json();
                return Array.isArray(j?.data) ? j.data : [];
              } catch {
                return [];
              }
            })
          );
          return responses.flat();
        } catch {
          return [];
        } finally {
          clearTimeout(erplyTimer);
        }
      })();

      const [supaItems, erplyItems] = await Promise.all([supaSearchPromise, erplySearchPromise]);

      // 1. Saved Products (Supabase) first for canonical priority
      for (const item of supaItems) {
        if (!item || item.name?.startsWith('[DELETED]') || item.barcode?.startsWith('__CONFIG_')) continue;
        const key = `${String(item.barcode || '').trim().toLowerCase()}::${String(item.code || '').trim().toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          results.push(normalizeLookupItem(item, 'database'));
        }
      }

      // 2. Coworker Live Catalog API (ERPLY)
      for (const item of erplyItems) {
        if (!item) continue;
        const normalized = normalizeLookupItem(item, 'erply_api');
        if (!normalized) continue;
        const prodKey = `${String(normalized.barcode || '').trim().toLowerCase()}::${String(normalized.code || '').trim().toLowerCase()}`;
        if (!seenKeys.has(prodKey)) {
          seenKeys.add(prodKey);
          results.push(normalized);
        }
      }

      // 3. Search Mock Catalog
      for (const mock of INITIAL_PRODUCTS) {
        const matchText = `${mock.name} ${mock.brand || ''} ${mock.category || ''} ${mock.sku || ''} ${mock.barcode || ''}`.toLowerCase();
        if (matchText.includes(lowercase)) {
          const mockKey = `${String(mock.barcode || '').trim().toLowerCase()}::${String(mock.sku || '').trim().toLowerCase()}`;
          if (!seenKeys.has(mockKey)) {
            seenKeys.add(mockKey);
            results.push(normalizeLookupItem(mock, 'verified_catalog'));
          }
        }
      }

      return sendJson(res, 200, {
        success: true,
        count: results.length,
        products: results.slice(0, limitParam)
      });
    } catch (err) {
      console.error('Error during product search proxy:', err);
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  return sendJson(res, 400, {
    success: false,
    error: 'BAD_REQUEST',
    message: 'Provide either ?barcode=[code] or ?search=[term].'
  });
  };
}

const defaultLookupHandler = createLookupHandler();
export default defaultLookupHandler;
