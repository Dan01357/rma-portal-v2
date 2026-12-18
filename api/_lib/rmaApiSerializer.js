import { resolveCanonicalSupplierName } from '../../src/utils/supplierIntegrity.js';

export function parseItemsArray(rawItems) {
  if (Array.isArray(rawItems)) return rawItems;
  if (typeof rawItems === 'string' && rawItems.trim()) {
    try {
      const parsed = JSON.parse(rawItems);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function resolveApiReorderStatus(item) {
  const meta = (item?.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const reorderMeta = (meta.reorder && typeof meta.reorder === 'object') ? meta.reorder : {};
  const workflowRes = String(meta.workflow_resolution || item?.workflow_resolution || '').toLowerCase().trim();
  const explicitStatus = String(reorderMeta.status || item?.reorder_status || '').toLowerCase().trim();
  const hasPendingReset = explicitStatus === 'pending' || explicitStatus === 'pending_reorder';
  const isReordered = !hasPendingReset && (
    explicitStatus === 'reordered' ||
    Boolean(reorderMeta.reordered_at || item?.reordered_at) ||
    workflowRes === 'reordered'
  );
  return {
    status: isReordered ? 'reordered' : 'pending',
    isReordered,
    reorderedAt: isReordered ? (reorderMeta.reordered_at || item?.reordered_at || (workflowRes === 'reordered' ? meta.resolved_at : null) || null) : null,
    reorderedBy: isReordered ? (reorderMeta.reordered_by || item?.reordered_by || (workflowRes === 'reordered' ? meta.resolved_by : null) || null) : null,
    poNumber: String(reorderMeta.po_number || item?.reorder_po_number || '').trim() || null,
    notes: String(reorderMeta.notes || item?.reorder_notes || '').trim() || null
  };
}

export function getItemNeedsReorder(item) {
  if (item?.needs_reorder !== undefined && item?.needs_reorder !== null) {
    return Boolean(item.needs_reorder);
  }
  if (item?.ai_document_metadata?.needs_reorder !== undefined && item?.ai_document_metadata?.needs_reorder !== null) {
    return Boolean(item.ai_document_metadata.needs_reorder);
  }
  const notes = String(item?.notes || '');
  if (notes.includes('[REORDER: NO]')) return false;
  if (notes.includes('[REORDER: YES]')) return true;
  return true;
}

export function getRecoverySource(item) {
  const disp = String(item?.disposition || '').toLowerCase();
  if (disp.includes('buffer')) return 'buffer_swap';
  if (disp.includes('rtv') || disp.includes('vendor') || item?.rma_type === 'supplier_outbound') return 'vendor_rtv';
  return 'scrap';
}

export function normalizeWarehouseLocation(loc, item = null) {
  const raw = String(loc || '').trim();
  const isSupplierOutbound = item?.rma_type === 'supplier_outbound' ||
    String(item?.disposition || '').toLowerCase().includes('rtv') ||
    String(item?.disposition || '').toLowerCase().includes('vendor');

  if (!raw || raw === '—' || raw === 'N/A' || raw.toLowerCase() === 'dock' || raw.toLowerCase() === 'dock-intake' || raw.toLowerCase() === 'rtv-dock') {
    return isSupplierOutbound ? 'Supplier Return Area (RTV)' : 'Receiving Area';
  }

  const upper = raw.toUpperCase();
  if (upper.includes('SCRAP') || upper.includes('DISPOS')) return 'Disposal / Scrap Area';
  if (upper.includes('QUARANTINE') || upper.includes('HOLD') || upper.includes('INSPECT')) return 'Hold / Inspection Area';
  if (upper.includes('OUTBOUND-RETURN') || upper.includes('CUSTOMER RETURN') || upper.includes('STORE')) return 'Customer Return Area';
  if (upper.includes('GOOD STOCK') || upper.includes('SHELF') || upper.includes('RESTOCK')) return 'Good Stock Area';
  if (upper.includes('SUPPLIER') || upper.includes('RTV') || upper.includes('VENDOR')) return 'Supplier Return Area (RTV)';
  if (upper.includes('RECEIV') || upper.includes('DOCK')) return 'Receiving Area';

  return raw;
}

export function isTestRecord(item) {
  if (!item) return false;
  const rmaNum = String(item.rma_number || item.rmaNumber || '');
  const cmNum = String(item.credit_memo_number || item.creditMemoNumber || '');
  const claimNum = String(item.claim_number || item.claimNumber || item.ref_number || '');
  const pickupClaimNum = String(item.ai_document_metadata?.supplier_pickup?.claim_number || '');
  return Boolean(
    item.is_test === true ||
    item.test_mode === true ||
    item.ai_document_metadata?.is_test === true ||
    item.ai_document_metadata?.test_mode === true ||
    String(item.notes || '').includes('[TEST_MODE]') ||
    rmaNum.toUpperCase().includes('-TEST-') ||
    /^CM-TEST-/i.test(cmNum) ||
    /^(?:RTV|BUF)-TEST-/i.test(claimNum) ||
    /^(?:RTV|BUF)-TEST-/i.test(pickupClaimNum)
  );
}

export function isTrashedRecord(item) {
  if (!item) return false;
  return Boolean(
    item.is_trashed === true ||
    item.ai_document_metadata?.is_trashed === true ||
    String(item.notes || '').includes('[TRASHED]')
  );
}

export function isArchivedRecord(item) {
  if (!item) return false;
  if (isTrashedRecord(item)) return false;
  return Boolean(
    item.is_archived === true ||
    item.ai_document_metadata?.is_archived === true ||
    String(item.notes || '').includes('[ARCHIVED]')
  );
}

function cleanValidSku(rawSku, barcode) {
  const clean = String(rawSku || '').trim();
  const cleanBc = String(barcode || '').trim();
  if (!clean || clean === cleanBc || clean.toLowerCase().includes('awaiting')) {
    return null;
  }
  return clean;
}

function computeNormalizedUnitPrices(source, matchedProd = null) {
  const rawExcl = Number(source?.price ?? matchedProd?.price ?? 0) || 0;
  const rawIncl = Number(source?.price_with_vat ?? source?.priceWithVat ?? matchedProd?.price_with_vat ?? 0) || 0;
  const unitExcl = rawExcl > 0 ? rawExcl : (rawIncl > 0 ? rawIncl / 1.12 : 0);
  const unitIncl = rawIncl > 0 ? rawIncl : (rawExcl > 0 ? rawExcl * 1.12 : 0);
  return {
    price: Number(unitExcl.toFixed(2)),
    price_with_vat: Number(unitIncl.toFixed(2))
  };
}

/**
 * Normalizes a single standalone RMA product record cleanly without redundant aliases.
 */
export function normalizeRmaLineItem(item = {}, {
  childRow = null,
  productByBarcode = new Map(),
  lineIndex = 0
} = {}) {
  const source = childRow || item || {};
  const barcode = String(item?.barcode || source?.barcode || '').trim();
  const matchedProd = barcode ? productByBarcode.get(barcode) : null;
  const sku = cleanValidSku(
    item?.sku || item?.code || source?.code || source?.sku || matchedProd?.code,
    barcode
  );
  const rawName = item?.name || item?.productName || source?.name || matchedProd?.name || `Item #${lineIndex + 1}`;
  const name = String(rawName).trim();
  const quantity = Math.max(1, parseInt(item?.quantity ?? item?.qty ?? source?.quantity ?? 1, 10) || 1);
  const unitName = String(item?.unit_name || item?.unit || source?.unit_name || 'pc').trim() || 'pc';
  const isSupplierOutboundRow = source?.rma_type === 'supplier_outbound';
  const rawSup = isSupplierOutboundRow
    ? resolveCanonicalSupplierName(source, { fallback: 'Pending Assignment' })
    : (item?.supplier_name || item?.supplierName || source?.supplier_name || 'Pending Assignment');
  const supplierName = String(rawSup || '').trim() || 'Pending Assignment';

  const prices = computeNormalizedUnitPrices(source, matchedProd);
  const reorderInfo = resolveApiReorderStatus({
    ...source,
    ...(item && item !== source ? item : {})
  });

  const effectiveStatus = item?.status || source?.status || 'received_at_dock';

  const resolveDocField = (field) => {
    const fromItem = String(item?.[field] || '').trim();
    if (fromItem) return fromItem;
    const fromRow = String(source?.[field] || '').trim();
    return fromRow || null;
  };

  return {
    line_number: lineIndex + 1,
    ...(source?.id ? { id: source.id } : {}),
    sku,
    barcode,
    name,
    quantity,
    unit_name: unitName,
    pieces_per_case: item?.pieces_per_case ?? item?.piecesPerCase ?? source?.pieces_per_case ?? matchedProd?.pieces_per_case ?? null,
    price: prices.price,
    price_with_vat: prices.price_with_vat,
    po_number: resolveDocField('po_number'),
    si_number: resolveDocField('si_number'),
    dr_number: resolveDocField('dr_number'),
    expiry_date: item?.expiry_date || source?.expiry_date || null,
    batch_lot_number: item?.batch_lot_number || source?.batch_lot_number || null,
    reason: item?.reason || source?.reason || '1- Damaged Box / Damaged Packaging',
    explanation: item?.explanation ?? source?.explanation ?? '',
    supplier_name: supplierName,
    condition_grade: item?.condition_grade || source?.condition_grade || 'B - Damaged Packaging Only',
    disposition: item?.disposition || source?.disposition || 'Pending',
    warehouse_location: item?.warehouse_location || source?.warehouse_location || null,
    status: effectiveStatus,
    needs_reorder: getItemNeedsReorder(source),
    reorder_status: reorderInfo.status,
    reorder_po_number: reorderInfo.poNumber,
    photos: Array.isArray(item?.photos) ? item.photos : (Array.isArray(source?.photos) ? source.photos : [])
  };
}

/**
 * Builds one clean flat single-item RMA record (1 RMA = 1 Product Line Item = 1 Unique QR).
 */
export function buildFlatRmaItemRecord({
  item = null,
  childRow = null,
  productByBarcode = new Map(),
  lineIndex = 0,
  includeRecoverySource = false
} = {}) {
  const baseTicket = childRow || item || {};
  const line = normalizeRmaLineItem(item || baseTicket, {
    childRow: baseTicket,
    productByBarcode,
    lineIndex
  });

  const isSupplier = baseTicket.rma_type === 'supplier_outbound';
  const reorderInfo = resolveApiReorderStatus({
    ...baseTicket,
    ...(item && item !== baseTicket ? item : {})
  });
  const effectiveMeta = baseTicket.ai_document_metadata || {};
  const isSplitChild = Boolean(
    baseTicket.parent_rma_id && /-[B-Z]$/i.test(String(baseTicket.rma_number || '').trim())
  );

  const flat = {
    id: baseTicket.id,
    rma_number: baseTicket.rma_number,
    rma_type: baseTicket.rma_type || 'customer_inbound',
    parent_rma_id: baseTicket.parent_rma_id ?? null,
    is_split_child: isSplitChild,
    line_number: line.line_number,
    po_number: line.po_number || null,
    si_number: line.si_number || null,
    dr_number: line.dr_number || null,
    invoice_dr_number: line.dr_number || line.si_number || line.po_number || baseTicket.invoice_dr_number || null,
    store_branch: isSupplier ? null : (baseTicket.store_branch || null),
    sku: line.sku,
    barcode: line.barcode,
    name: line.name,
    quantity: line.quantity,
    unit_name: line.unit_name,
    pieces_per_case: line.pieces_per_case,
    price: line.price,
    price_with_vat: line.price_with_vat,
    status: line.status,
    condition_grade: line.condition_grade,
    disposition: line.disposition,
    warehouse_location: line.warehouse_location,
    reason: line.reason,
    explanation: line.explanation,
    expiry_date: line.expiry_date,
    batch_lot_number: line.batch_lot_number,
    supplier_name: line.supplier_name,
    photos: line.photos,
    needs_reorder: line.needs_reorder,
    reorder_status: reorderInfo.status,
    reordered_at: reorderInfo.reorderedAt,
    reordered_by: reorderInfo.reorderedBy,
    reorder_po_number: reorderInfo.poNumber,
    reorder_notes: reorderInfo.notes,
    reporter_name: baseTicket.reporter_name || null,
    reporter_contact: baseTicket.reporter_contact || null,
    reported_by: baseTicket.reported_by || null,
    ae_name: baseTicket.ae_name || null,
    ae_email: baseTicket.ae_email || null,
    gps_latitude: baseTicket.gps_latitude ?? null,
    gps_longitude: baseTicket.gps_longitude ?? null,
    gps_address: baseTicket.gps_address || null,
    notes: baseTicket.notes ?? null,
    is_test: Boolean(isTestRecord(baseTicket)),
    is_trashed: Boolean(isTrashedRecord(baseTicket)),
    is_archived: Boolean(isArchivedRecord(baseTicket)),
    ai_document_metadata: effectiveMeta,
    audit_trail: Array.isArray(baseTicket.audit_trail) ? baseTicket.audit_trail : [],
    created_at: baseTicket.created_at
  };

  if (includeRecoverySource) {
    flat.recovery_source = getRecoverySource(flat);
  }
  return flat;
}

/**
 * Projects a flat single-item RMA record into the ultra-lightweight PO-Deduction view
 * (`?view=po_items` / `?view=compact`). Excludes all bloat (audit_trail, ai_document_metadata,
 * photo URLs, follow_up schedules, GPS, notes).
 */
export function buildPoItemRecord(flat = {}) {
  const qty = Math.max(1, Number(flat.quantity) || 1);
  const unitName = String(flat.unit_name || 'pc').trim() || 'pc';
  const rawPpc = Number(flat.pieces_per_case);
  const piecesPerCase = Number.isFinite(rawPpc) && rawPpc > 0 ? Math.round(rawPpc) : null;
  const isCaseUnit = /^(?:case|cases|cs|box|boxes|bx|carton|cartons|ctn|pack|packs|pk)$/i.test(unitName);
  const totalPieces = (isCaseUnit && piecesPerCase) ? (qty * piecesPerCase) : qty;
  const unitPrice = Number(flat.price) > 0
    ? Number(Number(flat.price).toFixed(2))
    : Number(Number(flat.price_with_vat || 0).toFixed(2));

  const meta = (flat.ai_document_metadata && typeof flat.ai_document_metadata === 'object')
    ? flat.ai_document_metadata
    : {};
  const statusLower = String(flat.status || '').trim().toLowerCase();
  const dispLower = String(flat.disposition || '').trim().toLowerCase();
  const workflowRes = String(meta.workflow_resolution || '').trim().toLowerCase();
  const followUp = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};

  const isPickedUp = Boolean(
    statusLower === 'picked_up' ||
    pickup.picked_up_at ||
    followUp.picked_up_at ||
    String(followUp.case_status || '').toLowerCase().includes('picked_up')
  );
  const isRestocked = Boolean(
    statusLower === 'restocked' ||
    workflowRes === 'restocked' ||
    (dispLower.includes('restock') && ['restocked', 'closed', 'resolved'].includes(statusLower))
  );
  const isScrapped = Boolean(
    statusLower === 'scrapped' ||
    statusLower === 'disposed' ||
    workflowRes === 'scrapped_no_reorder' ||
    Boolean(followUp.auto_disposed_at) ||
    ((dispLower.includes('scrap') || dispLower.includes('dispose')) && ['scrapped', 'disposed', 'closed', 'resolved'].includes(statusLower))
  );

  const lineRef = Number(flat.line_number) || 1;
  const itemKey = `${flat.rma_number || 'RMA'}::${flat.barcode || lineRef}::${lineRef - 1}`;

  return {
    // Identifiers
    rma_number: flat.rma_number || null,
    item_id: flat.id ?? null,
    line_ref: lineRef,
    item_key: itemKey,
    reported_at: flat.created_at || null,
    hub: flat.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound',
    status: flat.status || 'received_at_dock',
    disposition: flat.disposition || 'Pending',

    // Item & Qty
    sku: flat.sku || null,
    barcode: flat.barcode || null,
    product_name: flat.name || null,
    quantity: qty,
    unit_name: unitName,
    pieces_per_case: piecesPerCase,
    total_pieces: totalPieces,
    unit_price: unitPrice,

    // PO & Commercial Refs
    po_number: flat.po_number || null,
    si_number: flat.si_number || null,
    dr_number: flat.dr_number || null,
    supplier_name: flat.supplier_name || null,
    batch_lot_number: flat.batch_lot_number || null,
    expiry_date: flat.expiry_date ? String(flat.expiry_date).slice(0, 10) : null,

    // Essential Deduction Flags
    reason: flat.reason || null,
    is_picked_up: isPickedUp,
    is_restocked: isRestocked,
    is_scrapped: isScrapped,
    reorder_status: flat.reorder_status || 'pending',
    reorder_po_number: flat.reorder_po_number || null
  };
}

/**
 * Serializes `rma_reports` rows 1-to-1 into clean single-item API entities.
 * Supports `view='flat'` (default) and `view='po_items'` / `'compact'`.
 */
export function serializeRmaListRows(allRows = [], {
  view = 'flat',
  productByBarcode = new Map(),
  queue = ''
} = {}) {
  const cleanQueue = String(queue || '').trim().toLowerCase();
  const includeRecovery = cleanQueue === 'reorder' || cleanQueue === 'scrap' || cleanQueue === 'scrapped';

  const flatList = (allRows || [])
    .filter((r) => Boolean(r && typeof r === 'object'))
    .map((r) => buildFlatRmaItemRecord({
      childRow: r,
      productByBarcode,
      lineIndex: 0,
      includeRecoverySource: includeRecovery
    }));

  if (view === 'po_items' || view === 'compact') {
    return flatList.map((item) => buildPoItemRecord(item));
  }

  return flatList;
}
