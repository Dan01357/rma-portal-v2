import { isPlaceholderSupplierName, normalizeSupplierDirectoryKey } from './supplierDirectoryHelpers.js';

export const RECEIVING_MAX_MATCHED_SUPPLIERS = 25;

/**
 * Normalizes a SKU for case-insensitive exact comparison.
 */
export function normalizeSkuForReceiving(rawSku) {
  return String(rawSku || '').trim().toUpperCase();
}

/**
 * Checks whether a receiving record status is voided or cancelled.
 */
function isVoidedReceivingStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return s === 'void' || s === 'voided' || s === 'cancelled' || s === 'canceled' || s === 'deleted';
}

/**
 * Safely parses a date/timestamp string into epoch ms for sorting (0 if invalid).
 */
function parseTimestampMs(raw) {
  if (!raw) return 0;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Checks whether a receiving supplier/record has a non-empty PO number.
 */
function hasNonEmptyPo(entry) {
  return Boolean(entry && entry.po_number != null && String(entry.po_number).trim() !== '');
}

/**
 * Extracts unique matched suppliers from a Warehouse Receiving System API payload
 * (`{ data: [ { id, reference_number, status, received_at, supplier_id, supplier_name, sales_invoice_number, po_number, items: [...] } ] }`).
 *
 * Defense-in-depth rules:
 * 1. Excludes voided/cancelled receiving records and freebie line items.
 * 2. Requires an exact (case-insensitive, trimmed) SKU match against `record.items[].sku`
 *    so partial/substring API matches never produce false-positive supplier assignments.
 * 3. Deduplicates multiple deliveries from the same supplier (by normalized supplier name)
 *    with PO-FIRST preservation: if a supplier has any PO-bearing delivery, keep that supplier's
 *    most recent PO-bearing transaction (`delivered_at`, `po_number`, `reference_number`,
 *    `sales_invoice_number` all from that same PO transaction) even if a newer non-PO transaction
 *    exists. Fall back to the most recent non-PO transaction only if that supplier has zero POs.
 * 4. Sorts PO-bearing suppliers first (newest `delivered_at` first), then non-PO suppliers
 *    (newest `delivered_at` first), capped at `RECEIVING_MAX_MATCHED_SUPPLIERS` (25).
 */
export function extractMatchedSuppliersFromReceivingPayload(payload, requestedSku) {
  const targetSku = normalizeSkuForReceiving(requestedSku);
  if (!targetSku) return [];

  const records = Array.isArray(payload?.data)
    ? payload.data
    : (Array.isArray(payload) ? payload : []);

  if (records.length === 0) return [];

  const bySupplier = new Map();

  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    if (isVoidedReceivingStatus(rec.status)) continue;

    const rawSupplierName = String(rec.supplier_name || '').trim();
    if (isPlaceholderSupplierName(rawSupplierName)) continue;

    const items = Array.isArray(rec.items) ? rec.items : [];
    const hasExactSku = items.some((it) => {
      if (!it || typeof it !== 'object') return false;
      if (it.is_freebie === true || it.freebie === true) return false;
      return normalizeSkuForReceiving(it.sku) === targetSku;
    });
    if (!hasExactSku) continue;

    const key = normalizeSupplierDirectoryKey(rawSupplierName);
    if (!key) continue;

    const receivedAt = rec.received_at ? String(rec.received_at).trim() : null;
    const receivedMs = parseTimestampMs(receivedAt);
    const poNumber = rec.po_number != null && String(rec.po_number).trim()
      ? String(rec.po_number).trim()
      : null;
    const referenceNumber = rec.reference_number != null && String(rec.reference_number).trim()
      ? String(rec.reference_number).trim()
      : null;
    const salesInvoiceNumber = rec.sales_invoice_number != null && String(rec.sales_invoice_number).trim()
      ? String(rec.sales_invoice_number).trim()
      : null;

    const candidate = {
      supplier_id: rec.supplier_id ?? null,
      supplier_name: rawSupplierName,
      delivered_at: receivedAt,
      po_number: poNumber,
      reference_number: referenceNumber,
      sales_invoice_number: salesInvoiceNumber,
      _received_ms: receivedMs
    };

    const existing = bySupplier.get(key);
    if (!existing) {
      bySupplier.set(key, {
        latestPo: poNumber ? candidate : null,
        latestAny: candidate,
        delivery_count: 1
      });
    } else {
      existing.delivery_count += 1;
      if (receivedMs > existing.latestAny._received_ms) {
        existing.latestAny = candidate;
      }
      if (poNumber && (!existing.latestPo || receivedMs > existing.latestPo._received_ms)) {
        existing.latestPo = candidate;
      }
    }
  }

  return Array.from(bySupplier.values())
    .map((entry) => {
      const chosen = entry.latestPo || entry.latestAny;
      return {
        supplier_id: chosen.supplier_id,
        supplier_name: chosen.supplier_name,
        delivered_at: chosen.delivered_at,
        po_number: chosen.po_number,
        reference_number: chosen.reference_number,
        sales_invoice_number: chosen.sales_invoice_number,
        delivery_count: entry.delivery_count,
        has_po: Boolean(chosen.po_number),
        _received_ms: chosen._received_ms
      };
    })
    .sort((a, b) => {
      const poDiff = (b.has_po ? 1 : 0) - (a.has_po ? 1 : 0);
      if (poDiff !== 0) return poDiff;
      if (b._received_ms !== a._received_ms) return b._received_ms - a._received_ms;
      return a.supplier_name.localeCompare(b.supplier_name);
    })
    .slice(0, RECEIVING_MAX_MATCHED_SUPPLIERS)
    .map(({ _received_ms, ...clean }) => clean);
}

/**
 * Extracts exact-SKU-matched receiving delivery records (non-voided, non-freebie)
 * for on-demand operator inspection without storing them in Supabase.
 */
export function extractMatchedReceivingRecordsFromPayload(payload, requestedSku) {
  const targetSku = normalizeSkuForReceiving(requestedSku);
  if (!targetSku) return [];

  const records = Array.isArray(payload?.data)
    ? payload.data
    : (Array.isArray(payload) ? payload : []);

  const matched = [];
  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    if (isVoidedReceivingStatus(rec.status)) continue;

    const items = Array.isArray(rec.items) ? rec.items : [];
    const matchedItems = items
      .filter((it) => {
        if (!it || typeof it !== 'object') return false;
        if (it.is_freebie === true || it.freebie === true) return false;
        return normalizeSkuForReceiving(it.sku) === targetSku;
      })
      .map((it) => ({
        id: it.id ?? null,
        sku: String(it.sku || '').trim(),
        catalog_name: String(it.catalog_name || '').trim() || null,
        item_name: String(it.item_name || '').trim() || null,
        barcode: it.barcode ? String(it.barcode).trim() : null,
        quantity: Number(it.quantity ?? 0),
        unit: String(it.unit || 'pc').trim(),
        pieces_per_unit: it.pieces_per_unit != null ? Number(it.pieces_per_unit) : null,
        total_pieces: it.total_pieces != null ? Number(it.total_pieces) : null
      }));

    if (matchedItems.length === 0) continue;

    const receivedAt = rec.received_at ? String(rec.received_at).trim() : null;
    matched.push({
      id: rec.id ?? null,
      reference_number: rec.reference_number ? String(rec.reference_number).trim() : null,
      status: rec.status ? String(rec.status).trim() : 'received',
      received_at: receivedAt,
      supplier_id: rec.supplier_id ?? null,
      supplier_name: String(rec.supplier_name || '').trim() || 'Unknown Supplier',
      sales_invoice_number: rec.sales_invoice_number ? String(rec.sales_invoice_number).trim() : null,
      po_number: rec.po_number ? String(rec.po_number).trim() : null,
      matched_items: matchedItems,
      _received_ms: parseTimestampMs(receivedAt)
    });
  }

  return matched
    .sort((a, b) => b._received_ms - a._received_ms)
    .slice(0, RECEIVING_MAX_MATCHED_SUPPLIERS)
    .map(({ _received_ms, ...clean }) => clean);
}

/**
 * Selects the initial supplier from a list of matched unique receiving suppliers (PO-First).
 * - 0 matches  -> Pending Assignment (no receiving_lookup metadata)
 * - Priority 1 -> Most recent transaction that has a non-empty `po_number` across all matched suppliers
 *                 (`selection_mode: 'single'` if 1 supplier, `'latest_po_multi'` if 2+ suppliers).
 * - Priority 2 -> Only if NO matched supplier has a `po_number`, falls back to the most recent
 *                 delivered transaction (`selection_mode: 'single'` or `'latest_multi'`).
 */
export function selectInitialReceivingSupplier(suppliers = [], sku = '') {
  const list = Array.isArray(suppliers)
    ? suppliers.filter((s) => s && !isPlaceholderSupplierName(s.supplier_name))
    : [];

  if (list.length === 0) {
    return {
      matched: false,
      supplier_name: 'Pending Assignment',
      po_number: null,
      delivered_at: null,
      selection_mode: 'none',
      receiving_lookup: null
    };
  }

  const sorted = [...list].sort((a, b) => {
    const poDiff = (hasNonEmptyPo(b) ? 1 : 0) - (hasNonEmptyPo(a) ? 1 : 0);
    if (poDiff !== 0) return poDiff;
    const msDiff = parseTimestampMs(b.delivered_at) - parseTimestampMs(a.delivered_at);
    if (msDiff !== 0) return msDiff;
    return String(a.supplier_name || '').localeCompare(String(b.supplier_name || ''));
  });

  const selected = sorted[0];
  const selectedHasPo = hasNonEmptyPo(selected);
  const selectedPo = selectedHasPo ? String(selected.po_number).trim() : null;
  const selectionMode = sorted.length === 1
    ? 'single'
    : (selectedHasPo ? 'latest_po_multi' : 'latest_multi');

  return {
    matched: true,
    supplier_name: selected.supplier_name,
    po_number: selectedPo,
    delivered_at: selected.delivered_at || null,
    selection_mode: selectionMode,
    receiving_lookup: buildReceivingLookupMetadata({
      sku,
      selected: { ...selected, po_number: selectedPo },
      suppliers: sorted,
      selectionMode
    })
  };
}

/**
 * Constructs the compact JSONB object persisted at `rma_reports.ai_document_metadata.receiving_lookup`.
 */
export function buildReceivingLookupMetadata({
  sku = '',
  selected = null,
  suppliers = [],
  selectionMode = 'single',
  lookedUpAt = new Date().toISOString()
} = {}) {
  const cleanSuppliers = (Array.isArray(suppliers) ? suppliers : [])
    .filter((s) => s && !isPlaceholderSupplierName(s.supplier_name))
    .slice(0, RECEIVING_MAX_MATCHED_SUPPLIERS)
    .map((s) => ({
      supplier_id: s.supplier_id ?? null,
      supplier_name: String(s.supplier_name).trim(),
      delivered_at: s.delivered_at || null,
      po_number: s.po_number || null,
      reference_number: s.reference_number || null,
      sales_invoice_number: s.sales_invoice_number || null,
      delivery_count: Number(s.delivery_count || 1)
    }));

  return {
    matched_sku: String(sku || '').trim() || null,
    selection_mode: selectionMode,
    selected_supplier_name: selected?.supplier_name ? String(selected.supplier_name).trim() : null,
    delivered_at: selected?.delivered_at || null,
    po_number: selected?.po_number || null,
    reference_number: selected?.reference_number || null,
    sales_invoice_number: selected?.sales_invoice_number || null,
    matched_suppliers: cleanSuppliers,
    looked_up_at: lookedUpAt
  };
}

/**
 * Returns the receiving_lookup object from an RMA report (or null).
 */
export function getReceivingLookupMeta(report) {
  const meta = report?.ai_document_metadata;
  if (!meta || typeof meta !== 'object') return null;
  const rl = meta.receiving_lookup;
  return rl && typeof rl === 'object' ? rl : null;
}

/**
 * Returns the delivered_at ISO string for a SKU-matched RMA (null for unmatched / Pending Assignment).
 */
export function getReceivingDeliveredAt(report) {
  if (!report) return null;
  if (isPlaceholderSupplierName(report.supplier_name || report.supplierName)) return null;
  const rl = getReceivingLookupMeta(report);
  return rl?.delivered_at || null;
}

/**
 * Returns the array of matched suppliers stored on an RMA report.
 */
export function getReceivingMatchedSuppliers(report) {
  const rl = getReceivingLookupMeta(report);
  return Array.isArray(rl?.matched_suppliers) ? rl.matched_suppliers : [];
}

/**
 * Finds a matched supplier entry on an RMA by supplier name (case-insensitive normalized).
 */
export function findMatchedReceivingSupplier(reportOrList, supplierName) {
  const key = normalizeSupplierDirectoryKey(supplierName);
  if (!key) return null;
  const list = Array.isArray(reportOrList)
    ? reportOrList
    : getReceivingMatchedSuppliers(reportOrList);
  return list.find((s) => normalizeSupplierDirectoryKey(s?.supplier_name) === key) || null;
}

/**
 * Formats a receiving delivered_at timestamp as YYYY-MM-DD in Asia/Manila timezone.
 * Returns '' if missing or invalid.
 */
export function formatReceivingDeliveredDateYmd(rawDate) {
  if (!rawDate) return '';
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return dt.toISOString().slice(0, 10);
}
