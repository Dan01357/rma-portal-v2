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
    poNumber: String(reorderMeta.po_number || item?.reorder_po_number || (isReordered ? (item?.po_number || '') : '')).trim() || null,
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
  return Boolean(
    item.is_test === true ||
    item.ai_document_metadata?.is_test === true ||
    item.ai_document_metadata?.test_mode === true ||
    String(item.notes || '').includes('[TEST_MODE]') ||
    String(item.rma_number || '').toUpperCase().includes('-TEST-')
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

export function isBatchManifestRow(row) {
  if (!row || typeof row !== 'object') return false;
  const parsedItems = parseItemsArray(row.items);
  return Boolean(
    row.is_parent === true ||
    parsedItems.length > 1 ||
    String(row.name || '').toLowerCase().startsWith('batch return manifest')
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
  const unitExcl = Number(
    source?.price ??
    matchedProd?.price ??
    source?.price_with_vat ??
    matchedProd?.price_with_vat ??
    0
  ) || 0;
  const unitIncl = Number(
    source?.price_with_vat ??
    source?.priceWithVat ??
    matchedProd?.price_with_vat ??
    unitExcl
  ) || 0;
  return {
    price: Number(unitExcl.toFixed(2)),
    price_with_vat: Number(unitIncl.toFixed(2))
  };
}

/**
 * Matches a child `rma_reports` row to a batch item cleanly using `usedChildIds`
 * so duplicate-barcode lines inside the same batch resolve to distinct child rows.
 */
function findMatchingChildRow(parentRow, item, lineIdx, allRows, usedChildIds) {
  const itemBc = String(item?.barcode || '').trim();
  const itemName = String(item?.name || item?.productName || '').trim().toLowerCase();
  const itemQty = Number(item?.quantity ?? item?.qty ?? 1) || 1;

  const candidates = (allRows || []).filter((other) => (
    other &&
    other.id !== parentRow.id &&
    !other.is_parent &&
    !usedChildIds.has(other.id) &&
    (other.parent_rma_id === parentRow.id || other.rma_number === parentRow.rma_number)
  ));

  // Prefer exact barcode + name + quantity match, then barcode match, then positional fallback
  const exactMatch = candidates.find((c) => (
    String(c.barcode || '').trim() === itemBc &&
    (!itemName || String(c.name || '').trim().toLowerCase() === itemName) &&
    (Number(c.quantity || 1) === itemQty)
  ));
  if (exactMatch) return exactMatch;

  const barcodeMatch = itemBc ? candidates.find((c) => String(c.barcode || '').trim() === itemBc) : null;
  if (barcodeMatch) return barcodeMatch;

  return candidates[lineIdx] || null;
}

/**
 * Normalizes a single line item cleanly without redundant aliases (`code`, `productName`, `unit`).
 */
export function normalizeRmaLineItem(item = {}, {
  parent = null,
  childRow = null,
  productByBarcode = new Map(),
  lineIndex = 0
} = {}) {
  const barcode = String(item?.barcode || childRow?.barcode || parent?.barcode || '').trim();
  const matchedProd = barcode ? productByBarcode.get(barcode) : null;
  const sku = cleanValidSku(
    item?.sku || item?.code || childRow?.code || childRow?.sku || matchedProd?.code,
    barcode
  );
  const rawName = item?.name || item?.productName || childRow?.name || matchedProd?.name || `Item #${lineIndex + 1}`;
  const name = String(rawName).trim();
  const quantity = Math.max(1, parseInt(item?.quantity ?? item?.qty ?? childRow?.quantity ?? parent?.quantity ?? 1, 10) || 1);
  const unitName = String(item?.unit_name || item?.unit || childRow?.unit_name || parent?.unit_name || 'pc').trim() || 'pc';
  const rawSup = item?.supplier_name || item?.supplierName || childRow?.supplier_name || matchedProd?.supplier_name || parent?.supplier_name || 'Pending Assignment';
  const supplierName = (rawSup && rawSup !== 'Pending Assignment' && rawSup !== 'Mixed Suppliers')
    ? rawSup
    : (matchedProd?.supplier_name || childRow?.supplier_name || rawSup || 'Pending Assignment');

  const prices = computeNormalizedUnitPrices(childRow || item, matchedProd);
  const effectiveRowForReorder = childRow || item || parent;
  const reorderInfo = resolveApiReorderStatus({
    ...parent,
    ...item,
    ...(childRow || {}),
    ai_document_metadata: {
      ...(parent?.ai_document_metadata || {}),
      ...(childRow?.ai_document_metadata || {}),
      ...(item?.reorder_status ? { reorder: { ...(parent?.ai_document_metadata?.reorder || {}), status: item.reorder_status } } : {})
    }
  });

  const effectiveStatus = item?.status || childRow?.status || (
    (parent?.status === 'restocked' || parent?.status === 'scrapped' || parent?.status === 'closed' || parent?.status === 'resolved')
      ? parent.status
      : (parent?.status || 'received_at_dock')
  );

  const resolveDocField = (field) => {
    const fromItem = String(item?.[field] || '').trim();
    if (fromItem) return fromItem;
    const fromChild = String(childRow?.[field] || '').trim();
    if (fromChild) return fromChild;
    const parentVal = String(parent?.[field] || '').trim();
    if (parentVal && (!parent || !isBatchManifestRow(parent) || !parentVal.includes(','))) {
      return parentVal;
    }
    return null;
  };

  return {
    line_number: lineIndex + 1,
    ...(childRow?.id ? { id: childRow.id } : {}),
    sku,
    barcode,
    name,
    quantity,
    unit_name: unitName,
    pieces_per_case: item?.pieces_per_case ?? item?.piecesPerCase ?? childRow?.pieces_per_case ?? matchedProd?.pieces_per_case ?? null,
    price: prices.price,
    price_with_vat: prices.price_with_vat,
    po_number: resolveDocField('po_number'),
    si_number: resolveDocField('si_number'),
    dr_number: resolveDocField('dr_number'),
    expiry_date: item?.expiry_date || childRow?.expiry_date || parent?.expiry_date || null,
    batch_lot_number: item?.batch_lot_number || childRow?.batch_lot_number || parent?.batch_lot_number || null,
    reason: item?.reason || childRow?.reason || parent?.reason || '1- Damaged Box / Crushed Packaging',
    explanation: item?.explanation ?? childRow?.explanation ?? parent?.explanation ?? '',
    supplier_name: supplierName,
    condition_grade: item?.condition_grade || childRow?.condition_grade || parent?.condition_grade || 'B - Damaged Packaging Only',
    disposition: item?.disposition || childRow?.disposition || parent?.disposition || 'Pending',
    warehouse_location: item?.warehouse_location || childRow?.warehouse_location || parent?.warehouse_location || null,
    status: effectiveStatus,
    needs_reorder: getItemNeedsReorder(effectiveRowForReorder),
    reorder_status: reorderInfo.status,
    reorder_po_number: reorderInfo.poNumber,
    photos: Array.isArray(item?.photos) ? item.photos : (Array.isArray(childRow?.photos) ? childRow.photos : [])
  };
}

/**
 * Builds one clean flat item-level record (used by default `GET /api/v1/rma` & queues).
 * Never emits an `items` array and never leaks parent batch `total_items` / `total_quantity`.
 */
export function buildFlatRmaItemRecord({
  parent = null,
  item = null,
  childRow = null,
  productByBarcode = new Map(),
  lineIndex = 0,
  isBatch = false,
  includeRecoverySource = false
} = {}) {
  const baseTicket = parent || childRow || {};
  const line = normalizeRmaLineItem(item || childRow || parent || {}, {
    parent: baseTicket,
    childRow: childRow || (parent ? null : baseTicket),
    productByBarcode,
    lineIndex
  });

  const isSupplier = baseTicket.rma_type === 'supplier_outbound';
  const reorderInfo = resolveApiReorderStatus({
    ...baseTicket,
    ...(childRow || {}),
    ...(item || {})
  });
  const effectiveMeta = childRow?.ai_document_metadata || baseTicket.ai_document_metadata || {};

  const flat = {
    id: childRow?.id || baseTicket.id,
    rma_number: baseTicket.rma_number,
    rma_type: baseTicket.rma_type || 'customer_inbound',
    is_batch: Boolean(isBatch),
    is_parent: false,
    parent_rma_id: childRow?.parent_rma_id ?? (parent ? parent.id : (baseTicket.parent_rma_id ?? null)),
    line_number: line.line_number,
    ...(isBatch ? { manifest_item_id: item?.id || `${baseTicket.rma_number}::${line.barcode || lineIndex}::${lineIndex}` } : {}),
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
    notes: childRow?.notes ?? baseTicket.notes ?? null,
    is_test: Boolean(isTestRecord(baseTicket) || isTestRecord(childRow)),
    is_trashed: Boolean(isTrashedRecord(baseTicket) || isTrashedRecord(childRow)),
    is_archived: Boolean(isArchivedRecord(baseTicket) || isArchivedRecord(childRow)),
    ai_document_metadata: effectiveMeta,
    audit_trail: Array.isArray(baseTicket.audit_trail) ? baseTicket.audit_trail : [],
    created_at: childRow?.created_at || baseTicket.created_at
  };

  if (includeRecoverySource) {
    flat.recovery_source = getRecoverySource(flat);
  }
  return flat;
}

/**
 * Projects a flat item-level RMA record into the ultra-lightweight PO-Deduction view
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
  const itemKey = String(
    flat.manifest_item_id ||
    `${flat.rma_number || 'RMA'}::${flat.barcode || lineRef}::${lineRef - 1}`
  );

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
 * Builds one clean grouped ticket record (`?view=grouped` / `GET /api/v1/rma/{rma_number}`).
 * Top-level strictly contains ticket header metadata & totals; all per-item product fields live in `items[]`.
 */
export function buildGroupedRmaTicketRecord({
  parentRow,
  allRows = [],
  productByBarcode = new Map()
} = {}) {
  const isBatch = isBatchManifestRow(parentRow);
  const rawItems = parseItemsArray(parentRow.items);
  const childRows = (allRows || []).filter((other) => (
    other &&
    other.id !== parentRow.id &&
    !other.is_parent &&
    (other.parent_rma_id === parentRow.id || other.rma_number === parentRow.rma_number)
  ));

  const usedChildIds = new Set();
  let normalizedItems = [];

  if (rawItems.length > 0) {
    normalizedItems = rawItems.map((it, idx) => {
      const matchedChild = isBatch
        ? findMatchingChildRow(parentRow, it, idx, allRows, usedChildIds)
        : null;
      if (matchedChild?.id) usedChildIds.add(matchedChild.id);
      return normalizeRmaLineItem(it, {
        parent: parentRow,
        childRow: matchedChild,
        productByBarcode,
        lineIndex: idx
      });
    });
  } else if (childRows.length > 0) {
    normalizedItems = childRows.map((ch, idx) => normalizeRmaLineItem(ch, {
      parent: parentRow,
      childRow: ch,
      productByBarcode,
      lineIndex: idx
    }));
  } else {
    normalizedItems = [
      normalizeRmaLineItem(parentRow, {
        parent: null,
        childRow: parentRow,
        productByBarcode,
        lineIndex: 0
      })
    ];
  }

  const totalItems = normalizedItems.length;
  const totalQuantity = normalizedItems.reduce((sum, it) => sum + Number(it.quantity || 1), 0);
  const totalPrice = Number(normalizedItems.reduce((sum, it) => sum + ((Number(it.price) || 0) * (Number(it.quantity) || 1)), 0).toFixed(2));
  const totalPriceWithVat = Number(normalizedItems.reduce((sum, it) => sum + ((Number(it.price_with_vat) || 0) * (Number(it.quantity) || 1)), 0).toFixed(2));

  const isSupplier = parentRow.rma_type === 'supplier_outbound';
  const reorderInfo = resolveApiReorderStatus(parentRow);

  return {
    id: parentRow.id,
    rma_number: parentRow.rma_number,
    rma_type: parentRow.rma_type || 'customer_inbound',
    is_batch: isBatch,
    is_parent: Boolean(parentRow.is_parent || isBatch),
    po_number: parentRow.po_number || null,
    si_number: parentRow.si_number || null,
    dr_number: parentRow.dr_number || null,
    invoice_dr_number: parentRow.invoice_dr_number || null,
    store_branch: isSupplier ? null : (parentRow.store_branch || null),
    supplier_name: parentRow.supplier_name || (normalizedItems[0]?.supplier_name || 'Pending Assignment'),
    status: parentRow.status || 'pending',
    condition_grade: parentRow.condition_grade || 'B - Damaged Packaging Only',
    disposition: parentRow.disposition || 'Pending',
    warehouse_location: parentRow.warehouse_location || null,
    total_items: totalItems,
    total_quantity: totalQuantity,
    total_price: totalPrice,
    total_price_with_vat: totalPriceWithVat,
    needs_reorder: getItemNeedsReorder(parentRow),
    reorder_status: reorderInfo.status,
    reordered_at: reorderInfo.reorderedAt,
    reordered_by: reorderInfo.reorderedBy,
    reorder_po_number: reorderInfo.poNumber,
    reorder_notes: reorderInfo.notes,
    reporter_name: parentRow.reporter_name || null,
    reporter_contact: parentRow.reporter_contact || null,
    reported_by: parentRow.reported_by || null,
    ae_name: parentRow.ae_name || null,
    ae_email: parentRow.ae_email || null,
    gps_latitude: parentRow.gps_latitude ?? null,
    gps_longitude: parentRow.gps_longitude ?? null,
    gps_address: parentRow.gps_address || null,
    notes: parentRow.notes || null,
    is_test: Boolean(isTestRecord(parentRow)),
    is_trashed: Boolean(isTrashedRecord(parentRow)),
    is_archived: Boolean(isArchivedRecord(parentRow)),
    ai_document_metadata: parentRow.ai_document_metadata || {},
    audit_trail: Array.isArray(parentRow.audit_trail) ? parentRow.audit_trail : [],
    created_at: parentRow.created_at,
    items: normalizedItems
  };
}

/**
 * Unpacks or groups `rma_reports` rows into consistent API entities with zero double-counting.
 */
export function serializeRmaListRows(allRows = [], {
  view = 'flat',
  isParentOnly = false,
  productByBarcode = new Map(),
  queue = ''
} = {}) {
  const cleanQueue = String(queue || '').trim().toLowerCase();
  const includeRecovery = cleanQueue === 'reorder' || cleanQueue === 'scrap' || cleanQueue === 'scrapped';

  if (view === 'grouped' || isParentOnly) {
    const grouped = [];
    const seenChildIds = new Set();

    // Index parent rows first so children of batches aren't emitted separately
    allRows.forEach((r) => {
      if (!r) return;
      if (isBatchManifestRow(r)) {
        if (isParentOnly && r.is_parent !== true) return;
        const ticket = buildGroupedRmaTicketRecord({ parentRow: r, allRows, productByBarcode });
        ticket.items.forEach((it) => { if (it.id) seenChildIds.add(it.id); });
        grouped.push(ticket);
      }
    });

    if (!isParentOnly) {
      allRows.forEach((r) => {
        if (!r || isBatchManifestRow(r)) return;
        if (r.parent_rma_id || seenChildIds.has(r.id)) return;
        grouped.push(buildGroupedRmaTicketRecord({ parentRow: r, allRows, productByBarcode }));
      });
    }

    grouped.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    return grouped;
  }

  // Default flat item-level mode
  const flatList = [];
  const usedChildIds = new Set();
  const seenManifestLineKeys = new Set();

  // Pass 1: Unpack every multi-item batch manifest cleanly
  allRows.forEach((r) => {
    if (!r || !isBatchManifestRow(r)) return;
    const parsedItems = parseItemsArray(r.items);
    if (parsedItems.length === 0) return;

    parsedItems.forEach((childItem, idx) => {
      const matchedChild = findMatchingChildRow(r, childItem, idx, allRows, usedChildIds);
      if (matchedChild?.id) usedChildIds.add(matchedChild.id);
      const bc = String(childItem?.barcode || matchedChild?.barcode || '').trim();
      if (bc) seenManifestLineKeys.add(`${r.rma_number}::${bc}`);

      flatList.push(buildFlatRmaItemRecord({
        parent: r,
        item: childItem,
        childRow: matchedChild,
        productByBarcode,
        lineIndex: idx,
        isBatch: true,
        includeRecoverySource: includeRecovery
      }));
    });
  });

  // Pass 2: Add standalone single-item tickets and unlinked child rows (no duplicates)
  allRows.forEach((r) => {
    if (!r || isBatchManifestRow(r)) return;
    if (usedChildIds.has(r.id)) return;

    const rBarcode = String(r.barcode || '').trim();
    const dedupKey = `${r.rma_number}::${rBarcode}`;
    if (seenManifestLineKeys.has(dedupKey) && !/-[B-Z]$/i.test(String(r.rma_number || ''))) {
      return;
    }

    const rowItems = parseItemsArray(r.items);
    const singleItem = rowItems.length === 1 ? rowItems[0] : null;
    flatList.push(buildFlatRmaItemRecord({
      parent: null,
      item: singleItem,
      childRow: r,
      productByBarcode,
      lineIndex: 0,
      isBatch: false,
      includeRecoverySource: includeRecovery
    }));
  });

  if (view === 'po_items' || view === 'compact') {
    return flatList.map((item) => buildPoItemRecord(item));
  }

  return flatList;
}
