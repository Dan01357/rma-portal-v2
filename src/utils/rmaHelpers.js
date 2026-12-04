// Utility functions for RMA Portal

/**
 * Generate RMA Ticket ID matching format: RMA-2026-#####-[5 alphanumeric chars]
 * Example: RMA-2026-00004-3YNZK
 */
export function generateTicketId(existingCount = 0) {
  const currentYear = new Date().getFullYear(); // e.g. 2026
  const seqNum = String(existingCount + 1).padStart(5, '0');

  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // exclude ambiguous 0,1,I,O
  let randomSuffix = '';
  for (let i = 0; i < 5; i++) {
    randomSuffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }

  return `RMA-${currentYear}-${seqNum}-${randomSuffix}`;
}

/**
 * Generate a provisional tracking identifier for unlabeled / missing-barcode items.
 * Example: NO-LABEL-2026-K9P2
 */
export function generateUnlabeledBarcode() {
  const currentYear = new Date().getFullYear();
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let randomSuffix = '';
  for (let i = 0; i < 4; i++) {
    randomSuffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `NO-LABEL-${currentYear}-${randomSuffix}`;
}

/**
 * Checks whether a barcode string is a provisional unlabeled tracking tag.
 */
export function isUnlabeledBarcode(barcode) {
  if (!barcode) return false;
  return /^NO-LABEL/i.test(String(barcode).trim());
}

/**
 * Automatically maps a user-selected defect reason to its corresponding condition grade.
 */
export function mapReasonToConditionGrade(reason) {
  if (!reason) return 'B - Damaged Packaging Only';
  const r = String(reason).toLowerCase();
  if (r.includes('wrong item') || r.includes('pull-out') || r.includes('unsold') || r.includes('resellable') || r.includes('like new') || r.includes('incorrect shipment')) {
    return 'A - Like New / Resellable';
  }
  if (r.includes('expired') || r.includes('expiry') || r.includes('spoiled') || r.includes('leaking') || r.includes('broken seal') || r.includes('total loss') || r.includes('scrap')) {
    return 'D - Total Loss / Scrap';
  }
  if (r.includes('factory defect') || r.includes('not working') || r.includes('parts only') || r.includes('other defect') || r.includes('defective')) {
    return 'C - Defective / Parts Only';
  }
  if (r.includes('box') || r.includes('packaging') || r.includes('crushed') || r.includes('dent') || r.includes('damaged box')) {
    return 'B - Damaged Packaging Only';
  }
  return 'B - Damaged Packaging Only';
}

/**
 * Warehouse scanner audio confirmation beep (Web Audio API)
 */
export function playBeep(type = 'success') {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1760, audioCtx.currentTime); // A6
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.12);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.12);
    } else if (type === 'increment') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1318.5, audioCtx.currentTime); // E6
      gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.09);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.09);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(350, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.25);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    }
  } catch (e) {
    // Audio context not allowed before gesture or not supported
    console.debug('Audio play skipped:', e);
  }
}

/**
 * Format Philippine Peso Currency (₱)
 */
export function formatPeso(amount) {
  const num = Number(amount) || 0;
  return '₱' + num.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/**
 * Format email recipient based on Test Mode toggle
 * Appends .test to any email address if testMode is active
 */
export function applyEmailTestMode(email, isTestMode, sandboxEmail = 'mgan@pingconmarketing.com') {
  if (!email) return '';
  const clean = email.trim();
  if (!isTestMode) return clean;
  const safeSandbox = String(sandboxEmail || 'mgan@pingconmarketing.com').trim() || 'mgan@pingconmarketing.com';
  return `${safeSandbox} (Sandbox)`;
}

/**
 * Compute the complete email routing payload for an RMA ticket
 */
export function getEmailRoutingPayload(ticket, isTestMode = false) {
  const isGroup1 = ticket.group && ticket.group.includes('KEYSYS');

  // Group 1 Routing
  if (isGroup1) {
    const sender = 'finance2@a2z2go.net';
    const rawTo = 'azgodev@gmail.com';
    const rawCC = [
      'mgan@pingconmarketing.com',
      'AZGan@a2z2go.net',
      'marketing@a2z2go.net',
      'jaezelle.benito@pingconmarketing.com',
      ticket.ae_email,
      ticket.supervisor_email
    ].filter(Boolean);

    return {
      groupName: 'Group 1 (KEYSYS & A2Z2GO)',
      sender,
      to: applyEmailTestMode(rawTo, isTestMode),
      cc: rawCC.map(email => applyEmailTestMode(email, isTestMode)),
      rawTo,
      rawCC,
      subject: `[RMA FILED] ${ticket.id} - ${ticket.customer_name} | ${ticket.product_name} (${ticket.quantity} units)`,
      isTestMode
    };
  }

  // Group 2 Routing (Default - Pingcon & Bonita)
  const sender = 'finance@pingconmarketing.com';
  const rawTo = 'azgodev@gmail.com';
  const rawCC = [
    'mgan@pingconmarketing.com',
    'AZGan@pingconmarketing.com',
    'marketing@pingconmarketing.com',
    'jaezelle.benito@pingconmarketing.com',
    ticket.ae_email,
    ticket.supervisor_email
  ].filter(Boolean);

  return {
    groupName: 'Group 2 (PINGCON & BONITA TISSUE)',
    sender,
    to: applyEmailTestMode(rawTo, isTestMode),
    cc: rawCC.map(email => applyEmailTestMode(email, isTestMode)),
    rawTo,
    rawCC,
    subject: `[RMA FILED] ${ticket.id} - ${ticket.customer_name} | ${ticket.product_name} (${ticket.quantity} units)`,
    isTestMode
  };
}

/**
 * Simulated AI Defect Diagnostics Generator
 */
export function generateAiDiagnosis(productName, defectCategory, photosCount = 0) {
  const pName = productName || 'Merchandise';
  const category = defectCategory || 'General Defect';

  const diagnoses = [
    `[AI Diagnostics: Verified 98.7% Confidence] Defect Category: ${category}. Spectral & structural scan reveals micro-fracture along primary carton corrugate and edge collapse. Product contents (${pName}) compromised by humidity ingress. Batch seal integrity breached. Unsellable for premium retail display. Recommendation: Immediate pull-out, issue Credit Memo, and forward batch lot to Quality Control.`,
    `[AI Diagnostics: Computer Vision Verified] Optical surface analysis detected crush deformities exceeding ISO-2233 drop-stress parameters. Retail packaging for ${pName} shows severe seal deformation. Internal hygiene/protective film violated. Recommended Action: Authorize Warehouse Inventory Buffer stock replenishment and supplier debit claim.`,
    `[AI Diagnostics: Automated Inspection Result] Batch defect inspection: Irregular dimensional tolerance detected on packaging unit. ${pName} failed retail shelf scanning alignment. Root cause traced to transit vibration fatigue during primary distributor logistics. Credit authorization approved pending repacker physical audit.`
  ];

  return diagnoses[Math.floor(Math.random() * diagnoses.length)];
}

/**
 * Helper to identify whether a ticket is a split child ticket (Part 2 of 2)
 * Robustly checks:
 * 1. RMA number ends with split suffix (e.g. -B, -C, -D)
 * 2. Or ticket explicitly references parent RMA ID with a split explanation/note
 */
export function isSplitChildTicket(item) {
  if (!item) return false;
  const num = String(item.rma_number || '');
  const hasSplitSuffix = /-[B-Z]$/i.test(num);
  const hasSplitNote = String(item.explanation || '').toLowerCase().includes('split from') ||
    String(item.notes || '').toLowerCase().includes('split from parent');
  return Boolean(hasSplitSuffix || (item.parent_rma_id && hasSplitNote));
}

/**
 * Helper to identify whether a ticket is a split parent ticket (Part 1 of 2)
 */
export function isSplitParentTicket(item, allReports = []) {
  if (!item) return false;
  const num = String(item.rma_number || '');
  if (/-[B-Z]$/i.test(num)) return false; // Child cannot be parent Part 1
  const hasChildInList = Array.isArray(allReports) && allReports.some(other => (
    (other.parent_rma_id === item.id || String(other.parent_rma_id) === String(item.id)) &&
    other.rma_number !== item.rma_number &&
    /-[B-Z]$/i.test(String(other.rma_number || ''))
  ));
  const hasSplitAudit = Array.isArray(item.audit_trail) && item.audit_trail.some(a => a.stage === 'SPLIT_EXECUTED');
  const hasSplitNotes = String(item.notes || '').includes('Split: Kept');
  return Boolean(hasChildInList || hasSplitAudit || hasSplitNotes);
}

/**
 * Validates whether a return report or product has an official assigned SKU and non-zero unit price.
 * Barcode and SKU are strictly distinct:
 * - A barcode value (e.g. 214124124) is NOT a valid SKU.
 * - Placeholders like "Awaiting SKU" or "Unidentified" are NOT valid SKUs.
 * - Unit price must be > 0.
 * Used as a Financial Validation & Safety Guard for Credit Memos & Claims.
 */
export function hasAssignedSku(report, savedProductsList = []) {
  if (!report) return false;
  const barcodeStr = report.barcode ? String(report.barcode).trim() : '';

  // Look up matched catalog product if available
  const matched = (barcodeStr && Array.isArray(savedProductsList))
    ? savedProductsList.find(p => p.barcode && String(p.barcode).trim() === barcodeStr)
    : null;

  // Check matched product SKU
  const matchedCode = matched?.code || matched?.sku || '';
  const matchedCodeStr = String(matchedCode).trim();
  const isMatchedCodeValid = Boolean(
    matchedCodeStr &&
    matchedCodeStr !== barcodeStr &&
    !matchedCodeStr.toLowerCase().includes('awaiting') &&
    !matchedCodeStr.toLowerCase().includes('unidentified')
  );

  // Check report SKU
  const reportCode = report.code || report.sku || '';
  const reportCodeStr = String(reportCode).trim();
  const isReportCodeValid = Boolean(
    reportCodeStr &&
    reportCodeStr !== barcodeStr &&
    !reportCodeStr.toLowerCase().includes('awaiting') &&
    !reportCodeStr.toLowerCase().includes('unidentified')
  );

  // Must have a real SKU assigned either directly on report or in catalog
  const hasValidSku = isMatchedCodeValid || isReportCodeValid;
  if (!hasValidSku) return false;

  // Price validation: Credit memo / claim requires price > 0
  const price = Number(report.price_with_vat ?? report.price ?? matched?.price_with_vat ?? matched?.price ?? 0);
  if (price <= 0) return false;

  return true;
}

/**
 * Returns true if a string is a wrapped multi-supplier parent summary
 * e.g. "Multiple Suppliers (Supplier A, Suysing)".
 */
export function isMixedSuppliersSummary(val) {
  return /^multiple suppliers\s*\(/i.test(String(val || '').trim());
}

/**
 * Pure check for whether a supplier string represents an assigned vendor
 * (ignoring empty strings, placeholders, and wrapped multi-supplier summaries).
 */
export function isRealSupplierName(val) {
  const s = String(val || '').trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (
    lower === 'pending assignment' ||
    lower === 'pending' ||
    lower === 'unassigned' ||
    lower === 'unknown' ||
    lower === 'warehouse' ||
    lower === 'n/a' ||
    lower === 'direct return' ||
    isMixedSuppliersSummary(s)
  ) {
    return false;
  }
  return true;
}

/**
 * Computes total item quantity across normalized manifest line items.
 */
export function sumManifestQuantity(items = [], fallback = 1) {
  if (!Array.isArray(items) || items.length === 0) {
    return Math.max(1, Number(fallback) || 1);
  }
  return items.reduce((sum, it) => sum + Math.max(1, Number(it?.quantity ?? it?.qty) || 1), 0);
}

/**
 * Extracts deduplicated, non-placeholder supplier names from manifest line items
 * while preserving first-seen display casing.
 */
export function extractDistinctSuppliersFromItems(items = []) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const seen = new Set();
  const out = [];
  items.forEach((it) => {
    const cand = [it?.supplier_name, it?.supplierName, it?.supplier].find((v) => isRealSupplierName(v));
    if (!cand) return;
    const clean = String(cand).trim();
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  });
  return out;
}

/**
 * Produces parent rma_reports.supplier_name summary from manifest line items:
 * - Single unique supplier -> that supplier name
 * - Multiple unique suppliers -> "Multiple Suppliers (Supplier A, Suysing)"
 * - None -> fallbackSupplier (if real) or 'Pending Assignment'
 */
export function summarizeBatchSuppliers(items = [], fallbackSupplier = '') {
  const unique = extractDistinctSuppliersFromItems(items);
  if (unique.length === 1) return unique[0];
  if (unique.length > 1) return `Multiple Suppliers (${unique.join(', ')})`;
  if (isRealSupplierName(fallbackSupplier)) return String(fallbackSupplier).trim();
  return 'Pending Assignment';
}

/**
 * Summarizes distinct per-item commercial document numbers (si_number, dr_number, po_number)
 * across manifest line items into a clean single value or comma-joined string.
 */
export function summarizeBatchDocNumbers(items = [], field = 'po_number', fallback = '') {
  if (!Array.isArray(items) || items.length === 0) {
    const cleanFb = String(fallback || '').trim();
    return cleanFb || null;
  }
  const seen = new Set();
  const distinct = [];
  items.forEach((it) => {
    const raw = String(it?.[field] || '').trim();
    if (!raw) return;
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      distinct.push(raw);
    }
  });
  if (distinct.length > 0) return distinct.join(', ');
  const cleanFb = String(fallback || '').trim();
  return cleanFb || null;
}

/**
 * Resolves the full batch manifest items (and canonical parent record) for a report,
 * including unpacked child rows from Supplier Claims or DB child rma_reports rows.
 */
export function resolveBatchManifestForQr(report, allReports = []) {
  if (!report) return { parentReport: report, items: [] };

  const direct = getReportManifestItems(report, allReports);
  if (direct.length > 1) {
    return { parentReport: report, items: direct };
  }

  if (Array.isArray(report.manifest_items) && report.manifest_items.length > 1) {
    return { parentReport: report, items: report.manifest_items };
  }

  const rawList = Array.isArray(allReports) ? allReports : [];
  const seenListKeys = new Set();
  const list = rawList.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const dedupKey = item.id != null
      ? `id:${String(item.id)}`
      : `row:${String(item.rma_number || '').toUpperCase()}::${String(item.barcode || '').toUpperCase()}::${item.is_parent ? 'P' : 'C'}`;
    if (seenListKeys.has(dedupKey)) return false;
    seenListKeys.add(dedupKey);
    return true;
  });
  const parentMatch = list.find((p) => {
    if (!p || String(p.id) === String(report.id)) return false;
    if (report.parent_rma_id != null && String(p.id) === String(report.parent_rma_id)) return true;
    if (report.rma_number && p.rma_number === report.rma_number) {
      const pItems = Array.isArray(p.items) ? p.items : [];
      return (
        p.is_parent === true ||
        pItems.length > 1 ||
        Number(p.total_items || 0) > 1 ||
        String(p.name || '').toLowerCase().startsWith('batch return manifest')
      );
    }
    return false;
  });

  if (parentMatch) {
    const parentItems = getReportManifestItems(parentMatch, list);
    if (parentItems.length > 1) {
      return { parentReport: parentMatch, items: parentItems };
    }
  }

  if (report.rma_number && !isSplitChildTicket(report) && list.length > 0) {
    const rawSiblings = list.filter((s) => (
      s &&
      s.rma_number === report.rma_number &&
      !s.is_parent &&
      !isSplitChildTicket(s)
    ));
    const persistentBarcodes = new Set(
      rawSiblings
        .filter((s) => s.id != null && s.barcode)
        .map((s) => String(s.barcode).trim().toUpperCase())
    );
    const siblings = rawSiblings.filter((s) => (
      s.id != null ||
      !s.barcode ||
      !persistentBarcodes.has(String(s.barcode).trim().toUpperCase())
    ));
    if (siblings.length > 1) {
      return { parentReport: parentMatch || report, items: siblings };
    }
  }

  return { parentReport: parentMatch || report, items: direct };
}

/**
 * Safely extracts child line items from a batch manifest report
 */
export function getReportManifestItems(report, allReports = []) {
  if (!report) return [];
  if (Array.isArray(report.items) && report.items.length > 0) return report.items;
  if (typeof report.items === 'string' && report.items.trim()) {
    try {
      const parsed = JSON.parse(report.items);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (e) { }
  }
  if (Array.isArray(allReports) && allReports.length > 0 && report.id) {
    const children = allReports.filter(r => (
      (r.parent_rma_id === report.id || String(r.parent_rma_id) === String(report.id)) &&
      r.id !== report.id &&
      !r.is_parent
    ));
    if (children.length > 0) return children;
  }
  // Robust fallback: Match child records by rma_number if parent_rma_id was unpopulated
  if (Array.isArray(allReports) && allReports.length > 0 && report.rma_number) {
    const childrenByRma = allReports.filter(r => (
      r &&
      r.rma_number === report.rma_number &&
      r.id !== report.id &&
      !r.is_parent &&
      r.barcode !== report.barcode
    ));
    if (childrenByRma.length > 0) return childrenByRma;
  }
  return [];
}

/**
 * Checks whether an RMA return ticket is a multi-item batch manifest
 */
export function isBatchManifest(report, allReports = []) {
  if (!report) return false;
  if (report.is_parent) return true;
  const items = getReportManifestItems(report, allReports);
  if (items.length > 1) return true;
  const nameStr = String(report.name || '');
  if (nameStr.toLowerCase().startsWith('batch return manifest')) return true;
  return false;
}

/**
 * Checks if a report item is a child line item of a batch manifest
 */
export function isManifestSubItem(item, allReports = []) {
  if (!item) return false;
  // Standalone split tickets (e.g. -B, -C, -D) must ALWAYS be visible in the table
  if (/-(?:B|C|D|E)$/i.test(String(item.rma_number || ''))) {
    return false;
  }
  // Only collapse child items that share the EXACT same rma_number as an existing parent manifest container
  if (Array.isArray(allReports) && item.rma_number) {
    const parent = allReports.find(p => (
      p && p.rma_number === item.rma_number &&
      (p.is_parent === true || String(p.name || '').toLowerCase().startsWith('batch return manifest'))
    ));
    if (parent && String(parent.id) !== String(item.id)) {
      return true;
    }
  }
  return false;
}

/**
 * Safely extracts clean SKU decoupling it strictly from barcode.
 * Returns empty string if sku matches barcode, or is empty/placeholder.
 */
export function getCleanSku(skuOrCode, barcode) {
  if (!skuOrCode) return '';
  const cleanCode = String(skuOrCode).trim();
  const cleanBarcode = String(barcode || '').trim();
  if (cleanBarcode && cleanCode === cleanBarcode) return '';
  if (cleanCode.toLowerCase().includes('awaiting') || cleanCode.toLowerCase().includes('unidentified')) return '';
  return cleanCode;
}

/**
 * Format quantity and unit, appending pack size when unit is 'case' and pieces_per_case is available
 */
export function formatQuantityWithPackSize(quantity, unitName, piecesPerCase) {
  const qty = Number(quantity) || 1;
  const unit = String(unitName || 'pc').trim().toLowerCase();
  const pcs = Number(piecesPerCase || 0);

  if ((unit === 'case' || unit === 'cases' || unit === 'cs') && pcs > 0) {
    const totalPcs = qty * pcs;
    return `${qty} case${qty === 1 ? '' : 's'} (${totalPcs} pcs total)`;
  }
  return `${qty} ${unitName || 'pc'}`;
}

/**
 * Formats a multi-item manifest quantity breakdown by UOM without summing mixed units.
 * e.g., "3 Line Items (2 pcs, 24 cases)" or "2 pcs, 24 cases"
 */
export function formatManifestBreakdown(items = [], includeLineCount = true) {
  if (!Array.isArray(items) || items.length === 0) {
    return includeLineCount ? '0 Line Items' : '0 pcs';
  }
  let totalPcs = 0;
  let totalCases = 0;
  const otherUnits = {};

  items.forEach(it => {
    const q = Number(it?.quantity ?? it?.qty) || 1;
    const rawUnit = String(it?.unit_name || it?.unit || 'pc').trim().toLowerCase();
    if (rawUnit === 'case' || rawUnit === 'cases' || rawUnit === 'cs') {
      totalCases += q;
    } else if (rawUnit === 'pc' || rawUnit === 'pcs' || rawUnit === 'piece' || rawUnit === 'pieces' || !rawUnit) {
      totalPcs += q;
    } else {
      otherUnits[rawUnit] = (otherUnits[rawUnit] || 0) + q;
    }
  });

  const parts = [];
  if (totalPcs > 0) {
    parts.push(`${totalPcs} ${totalPcs === 1 ? 'pc' : 'pcs'}`);
  }
  if (totalCases > 0) {
    parts.push(`${totalCases} ${totalCases === 1 ? 'case' : 'cases'}`);
  }
  Object.entries(otherUnits).forEach(([u, count]) => {
    parts.push(`${count} ${u}`);
  });

  const breakdownStr = parts.join(', ') || '1 pc';
  if (includeLineCount) {
    return `${items.length} Line Item${items.length === 1 ? '' : 's'} (${breakdownStr})`;
  }
  return breakdownStr;
}

/**
 * Format any date input strictly as unambiguous YYYY-MM-DD in Asia/Manila timezone.
 */
export function formatDateYmd(val) {
  if (!val) return '';
  const trimmed = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
}

/**
 * Format any date/time input strictly as unambiguous YYYY-MM-DD HH:mm (24h Asia/Manila).
 */
export function formatDateTimeYmdHm(val) {
  if (!val) return '';
  const trimmed = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed} 00:00`;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(d);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    const hh = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day} ${hh}:${map.minute}`;
  } catch {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }
}

export function formatDateTimeMinute(val) {
  return formatDateTimeYmdHm(val);
}

/**
 * Format current or given Date strictly as "YYYY-MM-DD HH:mm:ss PHT" (Asia/Manila)
 * for live camera viewfinders and stamped photo corner watermarks.
 */
export function formatCameraTimestamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(valid);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    const hh = map.hour === '24' ? '00' : String(map.hour || '00').padStart(2, '0');
    return `${map.year}-${map.month}-${map.day} ${hh}:${map.minute}:${map.second} PHT`;
  } catch {
    return `${formatDateTimeYmdHm(valid)}:00 PHT`;
  }
}

export const DEFAULT_KNOWN_GPS_LOCATIONS = [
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

/**
 * Formats structured GPS address parts (street, barangay, city, region, zip) into
 * clean display string and wrapped corner lines.
 */
export function formatGpsAddressParts(parts) {
  if (!parts || typeof parts !== 'object') return '';
  if (typeof parts.formatted === 'string' && parts.formatted.trim()) {
    return parts.formatted.trim();
  }
  const street = String(parts.street || '').trim();
  const barangay = String(parts.barangay || '').trim();
  const city = String(parts.city || '').trim();
  const region = String(parts.region || '').trim();
  const zip = String(parts.zip || '').trim();
  const regionZip = [
    region && region.toLowerCase() !== city.toLowerCase() ? region : '',
    zip
  ].filter(Boolean).join(' ').trim();
  return [
    street,
    barangay && barangay.toLowerCase() !== city.toLowerCase() ? barangay : '',
    city,
    regionZip
  ].filter(Boolean).join(', ');
}

/**
 * Extracts clean street/barangay/city/ZIP address string stored on a report or GPS object.
 */
export function getGpsAddressDisplay(record) {
  if (!record || typeof record !== 'object') return '';
  const direct = record.gps_address ?? record.address ?? '';
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  if (direct && typeof direct === 'object') {
    const formattedDirect = formatGpsAddressParts(direct);
    if (formattedDirect) return formattedDirect;
  }
  if (record.addressParts && typeof record.addressParts === 'object') {
    const formattedFromParts = formatGpsAddressParts(record.addressParts);
    if (formattedFromParts) return formattedFromParts;
  }
  const meta = (record.ai_document_metadata && typeof record.ai_document_metadata === 'object')
    ? record.ai_document_metadata
    : {};
  const metaAddr = meta.gps_address;
  if (typeof metaAddr === 'string' && metaAddr.trim()) return metaAddr.trim();
  if (metaAddr && typeof metaAddr === 'object') {
    const formattedMeta = formatGpsAddressParts(metaAddr);
    if (formattedMeta) return formattedMeta;
  }
  return '';
}

/**
 * Returns formatted raw decimal GPS coordinates if present on the record.
 */
export function getGpsCoordinatesText(record) {
  const meta = (record?.ai_document_metadata && typeof record.ai_document_metadata === 'object')
    ? record.ai_document_metadata
    : {};
  const rawLat = record?.gps_latitude ?? record?.latitude ?? meta.gps_latitude;
  const rawLng = record?.gps_longitude ?? record?.longitude ?? meta.gps_longitude;
  if (rawLat === null || rawLat === undefined || rawLat === '' || rawLng === null || rawLng === undefined || rawLng === '') {
    return '';
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
  return '';
}

/**
 * Builds the Google Maps URL anchoring the formatted street/city/ZIP label to exact GPS
 * coordinates via /maps/place/{address}/@{lat},{lon},18z so Google Maps never snaps
 * onto an unrelated subdivision. Falls back cleanly to search query or raw coordinates.
 */
export function getGpsMapUrl(record) {
  const addr = getGpsAddressDisplay(record);
  const meta = (record?.ai_document_metadata && typeof record.ai_document_metadata === 'object')
    ? record.ai_document_metadata
    : {};
  const rawLat = record?.gps_latitude ?? record?.latitude ?? meta.gps_latitude;
  const rawLng = record?.gps_longitude ?? record?.longitude ?? meta.gps_longitude;
  const hasCoordVals = rawLat !== null && rawLat !== undefined && rawLat !== '' &&
    rawLng !== null && rawLng !== undefined && rawLng !== '';
  const lat = hasCoordVals ? Number(rawLat) : NaN;
  const lng = hasCoordVals ? Number(rawLng) : NaN;
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  const isRawCoordAddr = Boolean(addr) && /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(addr);

  if (addr && !isRawCoordAddr && hasCoords) {
    return `https://www.google.com/maps/place/${encodeURIComponent(addr)}/@${lat},${lng},18z`;
  }
  if (addr && !isRawCoordAddr) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
  }
  if (hasCoords) {
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }
  return null;
}

/**
 * Formats a date/time as "Nov 25, 2026 0832" (Asia/Manila, zero colons)
 * so downloaded PDF, XLSX, and PNG files never collide on local drives.
 */
export function formatSaveFileTimestamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(valid);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    const hh = map.hour === '24' ? '00' : String(map.hour || '00').padStart(2, '0');
    const min = String(map.minute || '00').padStart(2, '0');
    const dd = String(map.day || '01').padStart(2, '0');
    return `${map.month || 'Jan'} ${dd}, ${map.year || valid.getFullYear()} ${hh}${min}`;
  } catch {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const m = months[valid.getMonth()] || 'Jan';
    const dd = String(valid.getDate()).padStart(2, '0');
    const hh = String(valid.getHours()).padStart(2, '0');
    const min = String(valid.getMinutes()).padStart(2, '0');
    return `${m} ${dd}, ${valid.getFullYear()} ${hh}${min}`;
  }
}

export function appendSaveTimestampToFilename(filename, date = new Date()) {
  const raw = String(filename || 'Export').trim();
  const ts = formatSaveFileTimestamp(date);
  if (/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{2},\s+\d{4}\s+\d{4}\b/.test(raw)) {
    return raw;
  }
  const m = raw.match(/^(.*?)(\.[a-z0-9]{2,5})$/i);
  if (m) {
    return `${m[1]} ${ts}${m[2]}`;
  }
  return `${raw} ${ts}`;
}

/**
 * Formats an RMA report's 4-Choice decision / pickup status into a human-readable label
 * with exact YYYY-MM-DD HH:mm date/time and normalized metadata flags.
 * Strictly avoids inferring Scrapped from condition_grade or intake reason.
 */
export function formatFourChoiceOutcome(item) {
  const meta = (item?.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
    ? meta.supplier_pickup
    : {};
  const isCustomerStream = item?.rma_type !== 'supplier_outbound';

  const simpleDisp = String(meta.simple_rtv_disposition || '').trim();
  const rawDisp = String(simpleDisp || pickup.disposition || item?.disposition || '').trim();
  const dispLower = rawDisp.toLowerCase();
  const statusLower = String(item?.status || '').toLowerCase().trim();
  const workflowResolution = String(meta.workflow_resolution || '').toLowerCase().trim();

  const pickedUpAt = pickup.picked_up_at || null;
  const isPickedUp =
    Boolean(pickedUpAt) ||
    statusLower === 'picked_up' ||
    statusLower === 'picked_up_by_supplier' ||
    statusLower === 'buffer_replacement_dispatched' ||
    statusLower === 'buffer_dispatched';

  const notesMatch = String(item?.notes || '').match(/\[(?:RTV|BUF):\s*([^\]]+)\]/i);
  const auditRtv = Array.isArray(item?.audit_trail)
    ? item.audit_trail.find((a) => a?.rtv_number || a?.buf_number)
    : null;
  const claimNumber = pickup.claim_number || item?.claim_number || meta.claim_number || (notesMatch && notesMatch[1]?.trim()) || auditRtv?.rtv_number || auditRtv?.buf_number || null;

  const decisionTs =
    pickedUpAt ||
    pickup.updated_at ||
    meta.simple_rtv_updated_at ||
    meta.resolved_at ||
    item?.inspected_at ||
    item?.updated_at ||
    item?.created_at ||
    null;
  const formattedTime = formatDateTimeMinute(decisionTs);
  const tsSuffix = formattedTime ? ` (${formattedTime})` : '';

  const pendingTs = item?.created_at || item?.updated_at || null;
  const pendingFormattedTime = formatDateTimeMinute(pendingTs);
  const pendingTsSuffix = pendingFormattedTime ? ` (${pendingFormattedTime})` : '';

  if (workflowResolution === 'restocked' || statusLower === 'restocked') {
    return {
      choiceKey: 'restock',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus: 'Restocked',
      label: `Restocked${tsSuffix}`,
      badgeColor: 'bg-teal-50 text-teal-800 border-teal-300 dark:bg-teal-950/70 dark:text-teal-300 dark:border-teal-700'
    };
  }

  if (
    workflowResolution === 'scrapped_no_reorder' ||
    statusLower === 'scrapped' ||
    statusLower === 'disposed'
  ) {
    return {
      choiceKey: 'scrap',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus: 'Scrapped',
      label: `Scrapped${tsSuffix}`,
      badgeColor: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700'
    };
  }

  if (
    dispLower === 'supplier_credit' ||
    dispLower === 'customer_credit' ||
    dispLower.includes('debit claim') ||
    dispLower.includes('vendor credit') ||
    dispLower.includes('ap deduction') ||
    dispLower.includes('debit / credit') ||
    dispLower.includes('credit return')
  ) {
    if (isPickedUp) {
      const shortStatus = isCustomerStream ? 'Credit Return Handover' : 'Picked Up — Debit Claim';
      return {
        choiceKey: 'debit',
        formType: 'debit',
        isPickedUp: true,
        hasDecision: true,
        claimNumber,
        timestamp: decisionTs,
        formattedTime,
        shortStatus,
        label: `${shortStatus}${tsSuffix}`,
        badgeColor: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700'
      };
    }
    const shortStatus = isCustomerStream ? 'Credit Return Pending' : 'Waiting Pickup — Debit Claim';
    return {
      choiceKey: 'debit',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus,
      label: `${shortStatus}${tsSuffix}`,
      badgeColor: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700'
    };
  }

  if (
    dispLower === 'supplier_exchange' ||
    dispLower === 'customer_exchange' ||
    dispLower.includes('replacement') ||
    dispLower.includes('exchange')
  ) {
    if (isPickedUp) {
      const shortStatus = isCustomerStream ? 'Buffer Replaced' : 'Picked Up — Replacement';
      return {
        choiceKey: 'replacement',
        formType: 'replacement',
        isPickedUp: true,
        hasDecision: true,
        claimNumber,
        timestamp: decisionTs,
        formattedTime,
        shortStatus,
        label: `${shortStatus}${tsSuffix}`,
        badgeColor: 'bg-sky-50 text-sky-800 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-700'
      };
    }
    const shortStatus = isCustomerStream ? 'Buffer Replacement Pending' : 'Waiting Pickup — Replacement';
    return {
      choiceKey: 'replacement',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus,
      label: `${shortStatus}${tsSuffix}`,
      badgeColor: 'bg-sky-50 text-sky-800 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-700'
    };
  }

  if (
    dispLower === 'scrap' ||
    dispLower.includes('scrap') ||
    dispLower.includes('dispose') ||
    dispLower.includes('claim rejected by vendor')
  ) {
    return {
      choiceKey: 'scrap',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus: 'Scrapped',
      label: `Scrapped${tsSuffix}`,
      badgeColor: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700'
    };
  }

  if (dispLower === 'restock_good' || dispLower.includes('restock')) {
    return {
      choiceKey: 'restock',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus: 'Restocked',
      label: `Restocked${tsSuffix}`,
      badgeColor: 'bg-teal-50 text-teal-800 border-teal-300 dark:bg-teal-950/70 dark:text-teal-300 dark:border-teal-700'
    };
  }

  if (isPickedUp) {
    const shortStatus = isCustomerStream ? 'Credit Return Handover' : 'Picked Up — Debit Claim';
    return {
      choiceKey: 'debit',
      formType: 'debit',
      isPickedUp: true,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus,
      label: `${shortStatus}${tsSuffix}`,
      badgeColor: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700'
    };
  }

  if (dispLower.includes('quarantine') || dispLower.includes('hold') || statusLower === 'quarantine' || statusLower === 'hold') {
    return {
      choiceKey: 'hold',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus: 'On Hold / Quarantine',
      label: `On Hold / Quarantine${tsSuffix}`,
      badgeColor: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700'
    };
  }

  if (statusLower === 'rejected' || dispLower.includes('8- rejected')) {
    return {
      choiceKey: 'rejected',
      formType: null,
      isPickedUp: false,
      hasDecision: true,
      claimNumber,
      timestamp: decisionTs,
      formattedTime,
      shortStatus: 'Rejected',
      label: `Rejected${tsSuffix}`,
      badgeColor: 'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
    };
  }

  return {
    choiceKey: 'pending',
    formType: null,
    isPickedUp: false,
    hasDecision: false,
    claimNumber,
    timestamp: pendingTs,
    formattedTime: pendingFormattedTime,
    shortStatus: 'Pending',
    label: `Pending${pendingTsSuffix}`,
    badgeColor: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  };
}

/**
 * Dynamically resolves parent batch manifest lifecycle status from child line item dispositions.
 * - All child items 'Restock to Inventory' -> '6- Restocked' (status: 'restocked')
 * - All child items 'Scrap / Dispose' -> '7- Scrapped / Disposed' (status: 'scrapped')
 * - Child items have mixed completed dispositions -> 'Partially Completed' (status: 'partially_completed')
 * - Child items are pending inspection -> Pending outcome label
 */
export function resolveBatchManifestLifecycle(report, allReports = []) {
  const outcome = formatFourChoiceOutcome(report);
  if (outcome.isPickedUp) {
    return {
      status: 'picked_up',
      label: outcome.label,
      color: outcome.badgeColor
    };
  }

  const items = getReportManifestItems(report, allReports);
  if (!Array.isArray(items) || items.length === 0) {
    if (outcome.hasDecision) {
      return {
        status: outcome.choiceKey,
        label: outcome.label,
        color: outcome.badgeColor
      };
    }
    return {
      status: 'pending',
      label: outcome.label,
      color: outcome.badgeColor
    };
  }

  let restockCount = 0;
  let scrapCount = 0;
  let pendingCount = 0;
  let otherCompletedCount = 0;

  items.forEach(child => {
    const disp = String(child?.disposition || '').toLowerCase().trim();
    const st = String(child?.status || '').toLowerCase().trim();

    if (disp.includes('restock') || disp.includes('replacement stock received') || st === 'restocked') {
      restockCount += 1;
    } else if (disp.includes('scrap') || disp.includes('dispose') || st === 'scrapped' || st === 'disposed') {
      scrapCount += 1;
    } else if (
      (!disp || disp.includes('pending triage') || disp.includes('pending vendor pickup') || disp === 'pending') &&
      st !== 'credit_memo_issued' &&
      st !== 'buffer_replacement_dispatched'
    ) {
      pendingCount += 1;
    } else {
      otherCompletedCount += 1;
    }
  });

  const total = items.length;

  if (restockCount === total) {
    return {
      status: 'restocked',
      label: '6- Restocked',
      color: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border-teal-200 dark:border-teal-800'
    };
  }

  if (scrapCount === total) {
    return {
      status: 'scrapped',
      label: '7- Scrapped / Disposed',
      color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800'
    };
  }

  if (pendingCount === total) {
    return {
      status: 'pending',
      label: outcome.label,
      color: outcome.badgeColor
    };
  }

  return {
    status: 'partially_completed',
    label: 'Partially Completed',
    color: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 border-purple-300 dark:border-purple-800'
  };
}

/**
 * Strips internal operational bracket tags (e.g. [REORDER: NO], [HOLD REASON: ...], [REJECTED: ...])
 * from customer explanation or notes strings so UI displays clean human-readable text.
 */
export function cleanExplanationText(text) {
  if (!text) return '';
  return String(text)
    .replace(/\s*\[(REORDER|HOLD REASON|REJECTED):[^\]]*\]/gi, '')
    .trim();
}

/**
 * Standardized Lifecycle Stage Formatter supporting 4-Pillar Resolutions
 */
export function formatLifecycleStage(status, item = null) {
  if (item) {
    const outcome = formatFourChoiceOutcome(item);
    if (
      outcome.isPickedUp &&
      !['closed', 'resolved', 'restocked', 'scrapped', 'disposed', 'credit_memo_issued'].includes(String(status || '').toLowerCase())
    ) {
      return { label: outcome.shortStatus, color: outcome.badgeColor };
    }
    if (
      outcome.hasDecision &&
      ['scrap', 'restock', 'debit', 'replacement'].includes(outcome.choiceKey) &&
      !['closed', 'resolved', 'credit_memo_issued'].includes(String(status || '').toLowerCase())
    ) {
      return { label: outcome.shortStatus, color: outcome.badgeColor };
    }
  }
  if (!status) return { label: '2- Received at Dock', color: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border-blue-200 dark:border-blue-800' };
  const s = String(status).toLowerCase();

  if (s === 'resolved' || s === 'closed') {
    const resolution = item?.ai_document_metadata?.workflow_resolution;
    const disp = String(item?.disposition || '').toLowerCase();
    if (resolution === 'scrapped_no_reorder' || (resolution !== 'restocked' && resolution !== 'reordered' && (disp.includes('scrap') || disp.includes('dispose')))) {
      return { label: '7- Scrapped / Written Off', color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800' };
    }
    if (resolution === 'restocked' || disp.includes('restock') || disp.includes('replacement')) {
      return { label: '6- Restocked', color: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border-teal-200 dark:border-teal-800' };
    }
    const resolvedOutcome = formatFourChoiceOutcome(item);
    if (resolvedOutcome.hasDecision) {
      return { label: resolvedOutcome.shortStatus, color: resolvedOutcome.badgeColor };
    }
    return { label: 'Closed', color: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700' };
  }

  switch (s) {
    case 'draft':
      return { label: '1- Draft / Intake', color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700' };
    case 'pending':
    case 'received_at_dock':
      return { label: '2- Received at Dock', color: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border-blue-200 dark:border-blue-800' };
    case 'under_inspection':
      return { label: '3- Under Inspection', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800' };
    case 'pending_finance_approval':
      return { label: '4- Pending Finance Approval', color: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 border-purple-200 dark:border-purple-800' };
    case 'credit_memo_issued':
      return { label: '5- Credit Memo Issued', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' };
    case 'restocked':
      return { label: '6- Restocked', color: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border-teal-200 dark:border-teal-800' };
    case 'scrapped':
    case 'disposed':
      return { label: '7- Scrapped / Disposed', color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800' };
    case 'partially_completed':
      return { label: 'Partially Completed', color: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 border-purple-300 dark:border-purple-800' };
    case 'buffer_replacement_dispatched':
    case 'buffer_dispatched':
      return { label: '🚚 Buffer Dispatched', color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' };
    case 'picked_up':
    case 'picked_up_by_supplier':
      return { label: '🚚 Picked Up', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700' };
    case 'rejected':
      return { label: '8- Rejected / Invalid Claim', color: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700' };
    case 'vendor_claimed':
      return { label: 'RTV Claimed', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700' };
    case 'triaged':
      return { label: 'Triaged / Staged', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300 dark:border-amber-700' };
    case 'pending_admin_details':
      return { label: 'Awaiting SKU', color: 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300 border-orange-200 dark:border-orange-800' };
    default:
      return { label: s.replace(/_/g, ' '), color: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border-slate-300' };
  }
}

/**
 * Resolves the independent Reorder / Replacement PO status ('pending' | 'reordered')
 * strictly orthogonal to the 4-Choice Outcome and 10-day pickup SLA.
 */
export function resolveReorderStatus(item) {
  const meta = (item?.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const reorderMeta = (meta.reorder && typeof meta.reorder === 'object') ? meta.reorder : {};
  const workflowRes = String(meta.workflow_resolution || item?.workflow_resolution || '').toLowerCase().trim();
  const explicitStatus = String(
    reorderMeta.status || item?.reorder_status || ''
  ).toLowerCase().trim();

  const hasPendingReset = explicitStatus === 'pending' || explicitStatus === 'pending_reorder';
  const isReordered = !hasPendingReset && (
    explicitStatus === 'reordered' ||
    Boolean(reorderMeta.reordered_at || item?.reordered_at) ||
    workflowRes === 'reordered'
  );

  const reorderedAt = isReordered
    ? (reorderMeta.reordered_at || item?.reordered_at || (workflowRes === 'reordered' ? meta.resolved_at : null) || null)
    : null;
  const reorderedBy = isReordered
    ? (reorderMeta.reordered_by || item?.reordered_by || (workflowRes === 'reordered' ? meta.resolved_by : null) || null)
    : null;
  const poNumber = String(
    reorderMeta.po_number ||
    item?.reorder_po_number ||
    item?.reordered_po_number ||
    ''
  ).trim();
  const notes = String(reorderMeta.notes || item?.reorder_notes || '').trim();
  const formattedTime = reorderedAt ? formatDateTimeMinute(reorderedAt) : '';

  return {
    status: isReordered ? 'reordered' : 'pending',
    isReordered,
    label: isReordered ? 'Reordered' : 'Pending',
    reorderedAt,
    reorderedBy,
    formattedTime,
    poNumber,
    notes,
    badgeColor: isReordered
      ? 'bg-indigo-50 text-indigo-800 border-indigo-300 dark:bg-indigo-950/70 dark:text-indigo-200 dark:border-indigo-700'
      : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  };
}

/**
 * Resolves the explicit or inferred purchasing replenishment flag (needs_reorder).
 * Returns true if the lost stock should be reordered from supplier, false otherwise.
 */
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
  // Default for Scrap / RTV / Buffer Swap / Vendor Rejected is true
  return true;
}

/**
 * Computes recovery source for items flagged for replenishment: 'scrap' | 'vendor_rtv' | 'buffer_swap'
 */
export function getRecoverySource(item) {
  const disp = String(item?.disposition || '').toLowerCase();
  if (disp.includes('buffer')) return 'buffer_swap';
  if (disp.includes('rtv') || disp.includes('vendor') || item?.rma_type === 'supplier_outbound') return 'vendor_rtv';
  return 'scrap';
}

/**
 * Helper to check if an item (or child items in a batch manifest) belongs to the Ready to Restock queue:
 * disposition: 'Restock to Inventory' OR 'Vendor Replacement Stock Received'
 * and status !== 'restocked' and not finalized/resolved.
 */
export function isItemReadyToRestock(item, allReports = []) {
  if (!item) return false;
  if (!item.is_unpacked_manifest_item && (item.is_parent || (Array.isArray(item.items) && item.items.length > 1))) {
    const children = Array.isArray(item.items) && item.items.length > 0 ? item.items : [];
    return children.some(c => isItemReadyToRestock(c, allReports));
  }
  const disp = String(item.disposition || '').toLowerCase();
  const st = String(item.status || '').toLowerCase();
  const resolution = String(item?.ai_document_metadata?.workflow_resolution || '').toLowerCase();
  if (resolution === 'restocked' || resolution === 'scrapped_no_reorder' || ['restocked', 'closed', 'resolved', 'scrapped', 'disposed', 'rejected'].includes(st)) {
    return false;
  }
  const isRestockDisp = disp.includes('restock') || disp.includes('replacement stock received');
  return isRestockDisp;
}

/**
 * Helper to check if an item belongs to the Pending Supplier Re-Order queue:
 * disposition: Scrap / RTV / Buffer Swap / Claim Rejected by Vendor
 * AND needs_reorder !== false
 * AND not yet marked Reordered (and not finalized/restocked).
 */
export function isItemReorderNeeded(item, allReports = []) {
  if (!item) return false;
  if (!item.is_unpacked_manifest_item && (item.is_parent || (Array.isArray(item.items) && item.items.length > 1))) {
    const children = Array.isArray(item.items) && item.items.length > 0 ? item.items : [];
    return children.some(c => isItemReorderNeeded(c, allReports));
  }
  if (resolveReorderStatus(item).isReordered) {
    return false;
  }
  const disp = String(item.disposition || '').toLowerCase();
  const st = String(item.status || '').toLowerCase();
  const resolution = String(item?.ai_document_metadata?.workflow_resolution || '').toLowerCase();
  if (resolution === 'restocked' || resolution === 'scrapped_no_reorder' || ['scrapped', 'disposed', 'closed', 'resolved', 'restocked', 'rejected'].includes(st)) {
    return false;
  }

  if (
    disp.includes('restock') ||
    disp.includes('replacement stock received') ||
    disp.includes('quarantine') ||
    disp.includes('hold') ||
    st === 'rejected' ||
    disp.includes('8- rejected')
  ) {
    return false;
  }

  const isLossDisp =
    disp.includes('scrap') ||
    disp.includes('dispose') ||
    disp.includes('reorder') ||
    disp.includes('rtv') ||
    disp.includes('vendor') ||
    disp.includes('buffer') ||
    disp.includes('claim rejected by vendor') ||
    disp.includes('pending vendor pickup');

  const needsReorder = getItemNeedsReorder(item);
  return isLossDisp && needsReorder !== false;
}

/**
 * Helper to check if an item is Scrapped with No Re-Order / Write-Off:
 * Any item in Scrap, RTV, Pending Vendor Pickup, Buffer Swap, or Vendor Rejected
 * where needs_reorder === false AND not finalized/resolved.
 */
export function isItemScrappedNoReorder(item, allReports = []) {
  if (!item) return false;
  if (!item.is_unpacked_manifest_item && (item.is_parent || (Array.isArray(item.items) && item.items.length > 1))) {
    const children = Array.isArray(item.items) && item.items.length > 0 ? item.items : [];
    return children.some(c => isItemScrappedNoReorder(c, allReports));
  }
  const disp = String(item.disposition || '').toLowerCase();
  const st = String(item.status || '').toLowerCase();
  const resolution = String(item?.ai_document_metadata?.workflow_resolution || '').toLowerCase();
  if (resolution === 'restocked' || resolution === 'scrapped_no_reorder' || ['scrapped', 'disposed', 'closed', 'resolved', 'rejected', 'restocked'].includes(st)) {
    return false;
  }

  if (
    disp.includes('restock') ||
    disp.includes('replacement stock received') ||
    disp.includes('quarantine') ||
    disp.includes('hold') ||
    st === 'rejected' ||
    disp.includes('8- rejected')
  ) {
    return false;
  }

  const isLossDisp =
    disp.includes('scrap') ||
    disp.includes('dispose') ||
    disp.includes('reorder') ||
    disp.includes('rtv') ||
    disp.includes('vendor') ||
    disp.includes('buffer') ||
    disp.includes('claim rejected by vendor') ||
    disp.includes('pending vendor pickup');

  const needsReorder = getItemNeedsReorder(item);
  return isLossDisp && needsReorder === false;
}

/**
 * Helper to check if an item is On Hold / Quarantine:
 * disposition includes Quarantine or Hold or status is quarantine / hold
 */
export function isItemOnHold(item, allReports = []) {
  if (!item) return false;
  if (!item.is_unpacked_manifest_item && (item.is_parent || (Array.isArray(item.items) && item.items.length > 1))) {
    const children = Array.isArray(item.items) && item.items.length > 0 ? item.items : [];
    return children.some(c => isItemOnHold(c, allReports));
  }
  const disp = String(item.disposition || '').toLowerCase();
  const st = String(item.status || '').toLowerCase();
  return (disp.includes('quarantine') || disp.includes('hold') || st === 'quarantine' || st === 'hold') && !['closed', 'resolved', 'rejected', 'deleted'].includes(st);
}

/**
 * Helper to check if an item is Rejected:
 * status === 'rejected' OR disposition includes '8- Rejected / Return to Customer' OR 'Claim Rejected by Vendor'
 */
export function isItemRejected(item, allReports = []) {
  if (!item) return false;
  if (!item.is_unpacked_manifest_item && (item.is_parent || (Array.isArray(item.items) && item.items.length > 1))) {
    const children = Array.isArray(item.items) && item.items.length > 0 ? item.items : [];
    return children.some(c => isItemRejected(c, allReports));
  }
  const disp = String(item.disposition || '').toLowerCase();
  const st = String(item.status || '').toLowerCase();
  return (st === 'rejected' || disp.includes('8- rejected') || disp.includes('claim rejected by vendor')) && !['closed', 'resolved', 'deleted'].includes(st);
}

/**
 * Filter out fake Unsplash stock photos and parse input cleanly.
 */
export function getRealPhotos(photosInput) {
  if (!photosInput) return [];
  let list = [];
  if (Array.isArray(photosInput)) {
    list = photosInput;
  } else if (typeof photosInput === 'string') {
    const trimmed = photosInput.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        list = JSON.parse(trimmed);
      } catch (e) {
        list = [trimmed];
      }
    } else if (trimmed) {
      list = [trimmed];
    }
  }
  return list.filter(url => typeof url === 'string' && url.trim().length > 0 && !url.includes('images.unsplash.com'));
}

/**
 * Collect deduplicated real intake/damage photo URLs across single reports, batch manifests,
 * child rows, and parent fallback records (excluding any provided URLs such as pickup photos).
 */
export function collectIntakePhotosFromReports(reports = [], allReports = [], excludedUrls = []) {
  const excluded = excludedUrls instanceof Set
    ? excludedUrls
    : new Set(Array.isArray(excludedUrls) ? excludedUrls : []);
  const seen = new Set();
  const pushPhotos = (raw) => {
    getRealPhotos(raw).forEach((u) => {
      if (u && !excluded.has(u) && !seen.has(u)) {
        seen.add(u);
      }
    });
  };

  const reportList = Array.isArray(reports) ? reports : (reports ? [reports] : []);
  const catalogList = Array.isArray(allReports) ? allReports : [];

  reportList.forEach((r) => {
    if (!r || typeof r !== 'object') return;
    const beforeCount = seen.size;
    pushPhotos(r.photos);

    if (Array.isArray(r.items)) {
      r.items.forEach((it) => pushPhotos(it?.photos));
    } else if (typeof r.items === 'string' && r.items.trim()) {
      try {
        const parsed = JSON.parse(r.items);
        if (Array.isArray(parsed)) parsed.forEach((it) => pushPhotos(it?.photos));
      } catch {}
    }

    const manifestChildren = getReportManifestItems(r, catalogList);
    manifestChildren.forEach((child) => pushPhotos(child?.photos));

    if (!r._isPartialBatchSelection && r.id && catalogList.length > 0) {
      catalogList.forEach((child) => {
        if (child && String(child.parent_rma_id) === String(r.id) && String(child.id) !== String(r.id)) {
          pushPhotos(child.photos);
        }
      });
    }

    if (seen.size === beforeCount && r.parent_rma_id && catalogList.length > 0) {
      const parent = catalogList.find((p) => p && String(p.id) === String(r.parent_rma_id));
      if (parent) pushPhotos(parent.photos);
    }
  });

  return Array.from(seen);
}

/**
 * Standardized, Plain-English Warehouse Locations
 */
export const DEFAULT_WAREHOUSE_LOCATIONS = [
  'Receiving Area',
  'Good Stock Area',
  'Supplier Return Area (RTV)',
  'Customer Return Area',
  'Hold / Inspection Area',
  'Disposal / Scrap Area'
];

/**
 * Map legacy or messy location strings to clean, standard names.
 */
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

/**
 * Load customized warehouse locations from localStorage (with fallback).
 */
export function getWarehouseLocations() {
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('rma_warehouse_locations');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse stored warehouse locations:', e);
    }
  }
  return [...DEFAULT_WAREHOUSE_LOCATIONS];
}

/**
 * Save customized warehouse locations to localStorage and broadcast change.
 */
export function saveWarehouseLocations(list) {
  if (!Array.isArray(list) || list.length === 0) return;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('rma_warehouse_locations', JSON.stringify(list));
      window.dispatchEvent(new CustomEvent('rma-locations-changed', { detail: { locations: list } }));
    } catch (e) {
      console.warn('Failed to save warehouse locations:', e);
    }
  }
}

/**
 * Test Mode helper: Check if an RMA report, Credit Memo, or Supplier Claim is a sandbox test record.
 */
export function isTestRecord(item) {
  if (!item) return false;
  const rmaNum = String(item.rma_number || item.rmaNumber || '');
  const cmNum = String(item.credit_memo_number || item.creditMemoNumber || '');
  const rtvNum = String(item.claim_number || item.claimNumber || '');
  const itemArrayHasTestRef = Array.isArray(item.items) && item.items.some((sub) =>
    /^RMA-TEST-/i.test(String(sub?.rma_number || sub?.rmaNumber || '')) ||
    sub?.is_test === true ||
    sub?.test_mode === true ||
    sub?.ai_document_metadata?.is_test === true ||
    sub?.ai_document_metadata?.test_mode === true
  );
  return Boolean(
    item.is_test === true ||
    item.test_mode === true ||
    item.ai_document_metadata?.is_test === true ||
    item.ai_document_metadata?.test_mode === true ||
    String(item.notes || '').includes('[TEST_MODE]') ||
    /^RMA-TEST-/i.test(rmaNum) ||
    /^CM-TEST-/i.test(cmNum) ||
    /^RTV-TEST-/i.test(rtvNum) ||
    itemArrayHasTestRef
  );
}

export const DEFECT_REASONS = [
  '1- Damaged Box / Damaged Packaging',
  '2- Crushed / Dented Can',
  '3- Expired / Near Expiry Date',
  '4- Spoiled / Broken Seal / Leaking',
  '5- Wrong Item / Incorrect Shipment',
  '6- Customer Pull-out / Unsold',
  '7- Other Defect'
];

/**
 * Strictly resolves the Delivery Receipt (DR) # without bleeding PO or SI numbers
 * from legacy `invoice_dr_number` or stale OCR metadata.
 */
export function resolveStrictDrNumber(item, metaOverride = null) {
  if (!item && !metaOverride) return '';
  const meta = (metaOverride && typeof metaOverride === 'object')
    ? metaOverride
    : ((item?.ai_document_metadata && typeof item.ai_document_metadata === 'object') ? item.ai_document_metadata : {});

  const explicitDr = item?.dr_number !== undefined && item?.dr_number !== null
    ? String(item.dr_number).trim()
    : '';
  if (explicitDr) return explicitDr;
  if (meta.dr_cleared === true) return '';

  const cleanSi = String(item?.si_number || meta.si_number || '').trim();
  const cleanPo = String(item?.po_number || meta.po_number || '').trim();

  const legacyCandidates = [
    item?.invoice_dr_number,
    meta.dr_number,
    meta.invoice_dr_number
  ];
  for (const raw of legacyCandidates) {
    const cand = String(raw || '').trim();
    if (!cand) continue;
    if (/^(?:PO|SI)(?:[\s#-]|$)/i.test(cand)) continue;
    if (cleanPo && cand.toLowerCase() === cleanPo.toLowerCase()) continue;
    if (cleanSi && cand.toLowerCase() === cleanSi.toLowerCase()) continue;
    if ((cleanSi || cleanPo) && item?.dr_number === null) continue;
    return cand;
  }
  return '';
}

/**
 * Resolve cleanly separated SI / DR / PO document numbers with strict legacy fallback.
 */
export function getDocumentNumbers(item) {
  if (!item) return { si: 'N/A', dr: 'N/A', po: 'N/A' };

  let si = item.si_number ? String(item.si_number).trim() : null;
  let dr = resolveStrictDrNumber(item) || null;
  let po = item.po_number ? String(item.po_number).trim() : null;

  const legacy = item.invoice_dr_number ? String(item.invoice_dr_number).trim() : null;
  if (legacy) {
    if (!si && /^SI/i.test(legacy)) {
      si = legacy;
    } else if (!po && /^PO/i.test(legacy)) {
      po = legacy;
    } else if (!dr && !si && !po && item?.ai_document_metadata?.dr_cleared !== true) {
      dr = legacy;
    }
  }

  return {
    si: si || 'N/A',
    dr: dr || 'N/A',
    po: po || 'N/A'
  };
}

/**
 * Generates an internal, non-URL QR payload scoped cleanly by mode (TEST vs LIVE).
 * Prevents external Google Lens / standard phone camera scanners from opening portal routes.
 */
export function buildPortalQrPayload(rmaNumber, isTestMode = false) {
  const cleanRma = String(rmaNumber || '').trim();
  if (!cleanRma) return '';
  const inferredTest = Boolean(isTestMode || /^RMA-TEST-/i.test(cleanRma));
  const scope = inferredTest ? 'TEST' : 'LIVE';
  return `PINGCON-RMA:${scope}:${cleanRma}`;
}

/**
 * Parses an internal portal QR code or legacy RMA scan into normalized RMA identity + mode.
 * Returns null if the scanned code is a regular product barcode.
 */
export function parsePortalQrPayload(rawText) {
  if (!rawText) return null;
  const str = String(rawText).trim();

  // Preferred internal format: PINGCON-RMA:TEST:<RMA> or PINGCON-RMA:LIVE:<RMA>
  const privateMatch = str.match(/^PINGCON-RMA:\s*(TEST|LIVE)\s*:\s*(.+)$/i);
  if (privateMatch) {
    const scope = privateMatch[1].toUpperCase();
    const rmaNumber = privateMatch[2].trim();
    if (!rmaNumber) return null;
    return {
      rmaNumber,
      qrMode: scope === 'TEST' ? 'test' : 'live',
      isPrivatePayload: true
    };
  }

  // Legacy URL or JSON or raw RMA string formats (fallback for older printed labels)
  if (str.includes('rma=') || str.includes('rma_number=')) {
    try {
      const url = new URL(str.startsWith('http') ? str : `https://example.com/${str.replace(/^\/?/, '')}`);
      const val = url.searchParams.get('rma') || url.searchParams.get('rma_number');
      if (val) {
        return {
          rmaNumber: val.trim(),
          qrMode: /^RMA-TEST-/i.test(val.trim()) ? 'test' : 'live',
          isPrivatePayload: false
        };
      }
    } catch { }
  }

  if (str.startsWith('{') && str.endsWith('}')) {
    try {
      const parsed = JSON.parse(str);
      if (parsed.rma) {
        const clean = String(parsed.rma).trim();
        return {
          rmaNumber: clean,
          qrMode: (parsed.mode === 'test' || /^RMA-TEST-/i.test(clean)) ? 'test' : 'live',
          isPrivatePayload: true
        };
      }
    } catch { }
  }

  if (/^RMA-TEST-/i.test(str) || /^RMA-\d{4}-\d+/i.test(str) || /^RMA-/i.test(str)) {
    return {
      rmaNumber: str,
      qrMode: /^RMA-TEST-/i.test(str) ? 'test' : 'live',
      isPrivatePayload: false
    };
  }

  return null;
}

/**
 * Extracts a Google Drive folder ID from either a raw folder ID or folder URL.
 */
export function extractGoogleDriveFolderId(folderUrlOrId) {
  if (!folderUrlOrId) return null;
  const s = String(folderUrlOrId).trim();
  if (!s) return null;
  const match = s.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(s) && !s.includes('http')) return s;
  return null;
}

/**
 * Trash helper: Check if an item is moved to 30-day soft trash bin.
 */
export function isTrashedRecord(item) {
  if (!item) return false;
  return Boolean(
    item.is_trashed === true ||
    item.ai_document_metadata?.is_trashed === true ||
    String(item.notes || '').includes('[TRASHED]')
  );
}

/**
 * Archive helper: Check if an item is stored in the Enterprise Archive Vault.
 */
export function isArchivedRecord(item) {
  if (!item) return false;
  if (isTrashedRecord(item)) return false;
  return Boolean(
    item.is_archived === true ||
    item.ai_document_metadata?.is_archived === true ||
    String(item.notes || '').includes('[ARCHIVED]')
  );
}

/**
 * Calculate remaining days before 30-day auto-purge for trashed items.
 */
export function getTrashDaysRemaining(item) {
  if (!item) return 0;
  const purgeAfterStr = item.purge_after || item.ai_document_metadata?.purge_after;
  const trashedAtStr = item.trashed_at || item.ai_document_metadata?.trashed_at;
  let targetDate;
  if (purgeAfterStr) {
    targetDate = new Date(purgeAfterStr).getTime();
  } else if (trashedAtStr) {
    targetDate = new Date(trashedAtStr).getTime() + (30 * 24 * 60 * 60 * 1000);
  } else {
    return 30;
  }
  const diffMs = targetDate - Date.now();
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return days > 0 ? days : 0;
}

/**
 * Resolve piece conversion & monetary totals for a single RMA item or manifest child.
 * Converts case/box/carton quantities to pieces using pieces_per_case (or pack-size patterns like x24).
 */
export function computeItemPiecesAndValue(item, catalogProducts = []) {
  if (!item) {
    return {
      rawQty: 0,
      unitName: 'pc',
      isCaseUnit: false,
      piecesPerCase: 1,
      totalPieces: 0,
      recordedUnitPrice: 0,
      pricePerPiece: 0,
      lineTotal: 0
    };
  }

  const rawQty = Math.max(0, Number(item.quantity) || 0);
  const unitName = String(item.unit_name || item.unit || 'pc').trim() || 'pc';
  const unitLower = unitName.toLowerCase();
  const isCaseUnit =
    /^(case|cs|box|bx|ctn|carton|pack|pk|tray|sack|bag|bndl|bundle)s?$/i.test(unitLower) ||
    unitLower.includes('case') ||
    unitLower.includes('carton') ||
    unitLower.includes('box') ||
    unitLower.includes('pack');

  let matchedProduct = null;
  if (Array.isArray(catalogProducts) && catalogProducts.length > 0) {
    const itemBc = String(item.barcode || '').trim();
    const itemSku = String(item.code || item.sku || '').trim();
    matchedProduct = catalogProducts.find((p) => (
      (itemBc && String(p.barcode || '').trim() === itemBc) ||
      (itemSku && String(p.code || p.sku || '').trim() === itemSku)
    )) || null;
  }

  let piecesPerCase = Number(
    item.pieces_per_case ||
    item.piecesPerCase ||
    matchedProduct?.pieces_per_case ||
    matchedProduct?.piecesPerCase ||
    0
  );

  if (!piecesPerCase || piecesPerCase <= 0) {
    const nameStr = String(item.name || item.product_name || matchedProduct?.name || '');
    const packMatch =
      nameStr.match(/\bx\s*(\d+)\b/i) ||
      nameStr.match(/(\d+)\s*(?:pcs|pc|s)\b/i);
    if (packMatch) {
      const parsed = parseInt(packMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > 1) piecesPerCase = parsed;
    }
  }
  if (!piecesPerCase || piecesPerCase <= 0) piecesPerCase = 1;

  const totalPieces = isCaseUnit && piecesPerCase > 1
    ? rawQty * piecesPerCase
    : rawQty;

  const recordedUnitPrice = Number(
    item.price_with_vat ??
    item.price ??
    item.unit_price ??
    matchedProduct?.price_with_vat ??
    matchedProduct?.price ??
    0
  ) || 0;

  const lineTotal = Number((rawQty * recordedUnitPrice).toFixed(2));
  const pricePerPiece = totalPieces > 0
    ? Number((lineTotal / totalPieces).toFixed(4))
    : recordedUnitPrice;

  return {
    rawQty,
    unitName,
    isCaseUnit,
    piecesPerCase,
    totalPieces,
    recordedUnitPrice,
    pricePerPiece,
    lineTotal
  };
}

const CM_META_REGEX = /\s*\[CM_META:([\s\S]*?)\]$/;

/**
 * Remove hidden [CM_META:...] JSON suffix so human-visible Credit Memo notes stay clean.
 */
export function stripCreditMemoMetaTag(rawNotes) {
  if (!rawNotes) return '';
  return String(rawNotes).replace(CM_META_REGEX, '').trim();
}

/**
 * Parse embedded [CM_META:{...}] payload from a Credit Memo's notes field.
 */
export function parseCreditMemoMeta(rawNotes) {
  if (!rawNotes || typeof rawNotes !== 'string') return null;
  const match = rawNotes.match(CM_META_REGEX);
  if (!match || !match[1]) return null;
  try {
    const parsed = JSON.parse(match[1]);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Resolve consolidated line items attached to a Credit Memo record.
 */
export function getCreditMemoConsolidatedItems(memo) {
  if (!memo) return [];
  if (Array.isArray(memo.consolidated_items) && memo.consolidated_items.length > 0) {
    return memo.consolidated_items;
  }
  if (Array.isArray(memo.items) && memo.items.length > 0) {
    return memo.items;
  }
  const meta = parseCreditMemoMeta(memo.notes);
  if (meta && Array.isArray(meta.consolidated_items) && meta.consolidated_items.length > 0) {
    return meta.consolidated_items;
  }
  return [];
}

/**
 * Extract all RMA numbers associated with a single or consolidated Credit Memo.
 */
export function getCreditMemoRmaNumbers(memo) {
  if (!memo) return [];
  const set = new Set();
  if (Array.isArray(memo.consolidated_rma_numbers)) {
    memo.consolidated_rma_numbers.forEach((n) => {
      const clean = String(n || '').trim();
      if (clean) set.add(clean);
    });
  }
  const meta = parseCreditMemoMeta(memo.notes);
  if (meta && Array.isArray(meta.rma_numbers)) {
    meta.rma_numbers.forEach((n) => {
      const clean = String(n || '').trim();
      if (clean) set.add(clean);
    });
  }
  getCreditMemoConsolidatedItems(memo).forEach((it) => {
    const clean = String(it?.rma_number || '').trim();
    if (clean) set.add(clean);
  });
  String(memo.rma_number || '')
    .split(',')
    .map((part) => part.replace(/\s*\(\+\d+[^)]*\)$/i, '').trim())
    .filter(Boolean)
    .forEach((n) => set.add(n));
  return Array.from(set);
}

/**
 * Checks if a (single or consolidated) Credit Memo is linked to a given RMA report.
 */
export function doesCreditMemoLinkReport(memo, report) {
  if (!memo || !report) return false;
  if (report.id != null) {
    if (memo.report_id != null && String(memo.report_id) === String(report.id)) return true;
    const meta = parseCreditMemoMeta(memo.notes);
    if (Array.isArray(meta?.report_ids) && meta.report_ids.some((rid) => String(rid) === String(report.id))) {
      return true;
    }
    if (Array.isArray(memo.consolidated_report_ids) && memo.consolidated_report_ids.some((rid) => String(rid) === String(report.id))) {
      return true;
    }
  }
  const rma = String(report.rma_number || '').trim();
  if (!rma) return false;
  return getCreditMemoRmaNumbers(memo).includes(rma);
}

/**
 * Deterministic key for an individual line item within an RMA batch manifest.
 */
export function getReportLineItemKey(item, idx = 0) {
  const lineRef = Number(item?._parentLineRef || (idx + 1));
  return String(item?._itemKey || item?.id || item?.item_id || `line_${lineRef}`).trim();
}

/**
 * Deterministic selection key scoped to an RMA number + line item key.
 */
export function getBatchItemSelectionKey(rmaNumber, item, idx = 0) {
  return `${String(rmaNumber || '').trim()}::${getReportLineItemKey(item, idx)}`;
}

/**
 * Look up per-item outcome metadata for a single batch line item without leaking sibling/parent outcomes
 * when the batch has per-item partial updates (`has_partial_item_outcomes` or `item_outcomes`).
 */
export function resolveBatchItemOutcomeMeta(item, parentReport = null, idx = 0) {
  const parentMeta = (parentReport?.ai_document_metadata && typeof parentReport.ai_document_metadata === 'object')
    ? parentReport.ai_document_metadata
    : {};
  const itemOutcomesMap = (parentMeta.item_outcomes && typeof parentMeta.item_outcomes === 'object')
    ? parentMeta.item_outcomes
    : {};
  const key = getReportLineItemKey(item, idx);
  const lineKey = `line_${Number(item?._parentLineRef || (idx + 1))}`;
  const storedOutcome = itemOutcomesMap[key] || itemOutcomesMap[lineKey] || null;
  const itemOwnMeta = (item?.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};

  const hasPartialTracking = Boolean(
    parentMeta.has_partial_item_outcomes ||
    Object.keys(itemOutcomesMap).length > 0
  );

  const itemPickup =
    (item?.supplier_pickup && typeof item.supplier_pickup === 'object' ? item.supplier_pickup : null) ||
    (storedOutcome?.supplier_pickup && typeof storedOutcome.supplier_pickup === 'object' ? storedOutcome.supplier_pickup : null) ||
    (itemOwnMeta.supplier_pickup && typeof itemOwnMeta.supplier_pickup === 'object' ? itemOwnMeta.supplier_pickup : null) ||
    (!hasPartialTracking && parentMeta.supplier_pickup && typeof parentMeta.supplier_pickup === 'object' ? parentMeta.supplier_pickup : null);

  const simpleDisp = String(
    item?.simple_rtv_disposition ||
    storedOutcome?.simple_rtv_disposition ||
    itemOwnMeta.simple_rtv_disposition ||
    (!hasPartialTracking ? (parentMeta.simple_rtv_disposition || '') : '')
  ).trim();

  const simpleLabel = String(
    item?.simple_rtv_label ||
    storedOutcome?.simple_rtv_label ||
    itemOwnMeta.simple_rtv_label ||
    (!hasPartialTracking ? (parentMeta.simple_rtv_label || '') : '')
  ).trim();

  const workflowResolution = String(
    item?.workflow_resolution ||
    storedOutcome?.workflow_resolution ||
    itemOwnMeta.workflow_resolution ||
    (!hasPartialTracking ? (parentMeta.workflow_resolution || '') : '')
  ).trim();

  const status = String(
    storedOutcome?.status ||
    item?.status ||
    (!hasPartialTracking ? (parentReport?.status || 'pending') : 'pending')
  ).trim() || 'pending';

  const disposition = String(
    storedOutcome?.disposition ||
    item?.disposition ||
    simpleDisp ||
    (!hasPartialTracking ? (parentReport?.disposition || 'Pending') : 'Pending')
  ).trim() || 'Pending';

  const claimNumber = String(
    item?.claim_number ||
    storedOutcome?.claim_number ||
    itemPickup?.claim_number ||
    (!hasPartialTracking ? (parentMeta.supplier_pickup?.claim_number || '') : '')
  ).trim() || null;

  const pickedUpAt =
    item?.picked_up_at ||
    storedOutcome?.picked_up_at ||
    itemPickup?.picked_up_at ||
    (!hasPartialTracking ? (parentMeta.supplier_pickup?.picked_up_at || parentMeta.follow_up?.picked_up_at || null) : null);

  const updatedAt =
    storedOutcome?.simple_rtv_updated_at ||
    storedOutcome?.updated_at ||
    item?.simple_rtv_updated_at ||
    item?.updated_at ||
    pickedUpAt ||
    (!hasPartialTracking ? (parentMeta.simple_rtv_updated_at || parentReport?.inspected_at || parentReport?.updated_at || parentReport?.created_at || null) : (parentReport?.created_at || null));

  return {
    key,
    lineKey,
    hasPartialTracking,
    hasOwnOutcome: Boolean(storedOutcome || item?.supplier_pickup || item?.simple_rtv_disposition || item?.workflow_resolution || item?.picked_up_at || (item?.status && String(item.status).toLowerCase() !== 'pending')),
    status,
    disposition,
    simple_rtv_disposition: simpleDisp,
    simple_rtv_label: simpleLabel,
    workflow_resolution: workflowResolution,
    supplier_pickup: itemPickup,
    claim_number: claimNumber,
    picked_up_at: pickedUpAt,
    updated_at: updatedAt,
    needs_reorder: item?.needs_reorder ?? storedOutcome?.needs_reorder ?? (!hasPartialTracking ? parentMeta.needs_reorder : false),
    warehouse_location: storedOutcome?.warehouse_location || item?.warehouse_location || parentReport?.warehouse_location || null
  };
}

/**
 * Construct an isolated single-item report-like view for a batch line item so outcome formatters,
 * tables, and modals evaluate that item independently from its batch siblings.
 */
export function buildItemScopedReportView(item, parentReport = null, idx = 0) {
  const info = resolveBatchItemOutcomeMeta(item, parentReport, idx);
  const parentMeta = (parentReport?.ai_document_metadata && typeof parentReport.ai_document_metadata === 'object')
    ? parentReport.ai_document_metadata
    : {};
  const effectivePickupMeta = info.supplier_pickup
    ? {
        ...info.supplier_pickup,
        ...(info.claim_number && !info.supplier_pickup.claim_number ? { claim_number: info.claim_number } : {}),
        ...(info.picked_up_at && !info.supplier_pickup.picked_up_at ? { picked_up_at: info.picked_up_at } : {})
      }
    : ((info.claim_number || info.picked_up_at)
        ? {
            ...(info.claim_number ? { claim_number: info.claim_number } : {}),
            ...(info.picked_up_at ? { picked_up_at: info.picked_up_at } : {})
          }
        : undefined);
  const scopedMeta = {
    ...parentMeta,
    simple_rtv_disposition: info.simple_rtv_disposition || undefined,
    simple_rtv_label: info.simple_rtv_label || undefined,
    simple_rtv_updated_at: info.updated_at || undefined,
    workflow_resolution: info.workflow_resolution || undefined,
    needs_reorder: info.needs_reorder,
    ...(info.claim_number ? { claim_number: info.claim_number } : {}),
    supplier_pickup: effectivePickupMeta
  };
  if (!info.simple_rtv_disposition) delete scopedMeta.simple_rtv_disposition;
  if (!info.simple_rtv_label) delete scopedMeta.simple_rtv_label;
  if (!info.workflow_resolution) delete scopedMeta.workflow_resolution;
  if (!effectivePickupMeta) delete scopedMeta.supplier_pickup;

  return {
    ...(parentReport || {}),
    ...(item || {}),
    rma_type: item?.rma_type || parentReport?.rma_type,
    rma_number: item?.rma_number || parentReport?.rma_number,
    created_at: item?.created_at || parentReport?.created_at,
    status: info.status,
    disposition: info.disposition,
    warehouse_location: info.warehouse_location,
    notes: info.hasPartialTracking && !info.claim_number
      ? String(parentReport?.notes || '').replace(/\[(?:RTV|BUF):[^\]]+\]/gi, '').trim()
      : (item?.notes ?? parentReport?.notes ?? ''),
    ai_document_metadata: scopedMeta
  };
}

/**
 * Computes an individual batch line item's 4-Choice outcome independently of its siblings.
 */
export function getBatchItemOutcome(item, parentReport = null, idx = 0) {
  return formatFourChoiceOutcome(buildItemScopedReportView(item, parentReport, idx));
}

/**
 * Returns true if an individual batch line item has been picked up, restocked, scrapped, or closed.
 */
export function isBatchItemClosed(item, parentReport = null, idx = 0) {
  const info = resolveBatchItemOutcomeMeta(item, parentReport, idx);
  const statusLower = String(info.status || '').toLowerCase().trim();
  const wfRes = String(info.workflow_resolution || '').toLowerCase().trim();
  return Boolean(
    info.picked_up_at ||
    ['picked_up', 'picked_up_by_supplier', 'buffer_replacement_dispatched', 'buffer_dispatched', 'restocked', 'scrapped', 'disposed', 'resolved', 'closed', 'rejected'].includes(statusLower) ||
    ['restocked', 'scrapped_no_reorder', 'scrapped'].includes(wfRes)
  );
}

/**
 * Build a scoped view of a batch RMA containing strictly the selected line items (by key or 1-based line ref).
 * Single-item RMAs are returned unchanged unless explicitly excluded.
 */
export function buildScopedBatchReport(report, selectedKeysInput = null, allReports = []) {
  if (!report) return null;
  const manifestChildren = getReportManifestItems(report, allReports);
  if (manifestChildren.length <= 1) {
    if (selectedKeysInput && selectedKeysInput.size === 0) return null;
    return report;
  }

  const keySet = selectedKeysInput instanceof Set
    ? selectedKeysInput
    : (Array.isArray(selectedKeysInput) ? new Set(selectedKeysInput) : null);

  if (!keySet) return report;

  const selectedEntries = [];
  manifestChildren.forEach((it, idx) => {
    const key = getReportLineItemKey(it, idx);
    const lineKey = `line_${idx + 1}`;
    if (keySet.has(key) || keySet.has(lineKey) || keySet.has(String(idx + 1))) {
      selectedEntries.push({
        item: {
          ...it,
          _itemKey: key,
          _parentLineRef: Number(it?._parentLineRef || (idx + 1))
        },
        key,
        lineRef: Number(it?._parentLineRef || (idx + 1)),
        idx
      });
    }
  });

  if (selectedEntries.length === 0) return null;

  const selectedLines = selectedEntries.map((e) => e.item);
  const isPartial = selectedLines.length < manifestChildren.length;
  const single = selectedLines.length === 1 ? selectedLines[0] : null;
  const singleScopedMeta = single
    ? buildItemScopedReportView(single, report, selectedEntries[0].idx).ai_document_metadata
    : report.ai_document_metadata;
  const selectedSups = extractDistinctSuppliersFromItems(selectedLines);

  return {
    ...report,
    is_parent: selectedLines.length > 1,
    items: selectedLines,
    total_items: selectedLines.length,
    quantity: sumManifestQuantity(selectedLines, 1),
    total_quantity: sumManifestQuantity(selectedLines, 1),
    ...(selectedSups.length === 1 ? { supplier_name: selectedSups[0] } : {}),
    ...(single ? {
      name: single.name || single.productName || single.product_name || report.name,
      barcode: single.barcode || report.barcode,
      code: single.code || single.sku || '',
      sku: single.sku || single.code || '',
      unit_name: single.unit_name || single.unit || report.unit_name || 'pc',
      pieces_per_case: single.pieces_per_case || single.piecesPerCase || null,
      price: single.price ?? report.price,
      price_with_vat: single.price_with_vat ?? single.priceWithVat ?? report.price_with_vat,
      expiry_date: single.expiry_date || report.expiry_date || null,
      reason: single.reason || report.reason,
      explanation: single.explanation || report.explanation,
      warehouse_location: single.warehouse_location || report.warehouse_location,
      si_number: single.si_number || (!String(report.si_number || '').includes(',') ? report.si_number : null),
      dr_number: single.dr_number || (!String(report.dr_number || '').includes(',') ? report.dr_number : null),
      po_number: single.po_number || (!String(report.po_number || '').includes(',') ? report.po_number : null),
      ai_document_metadata: singleScopedMeta
    } : {}),
    _selectedItemKeys: selectedEntries.map((e) => e.key),
    _selectedLineRefs: selectedEntries.map((e) => e.lineRef),
    _isPartialBatchSelection: isPartial,
    _totalBatchItemsCount: manifestChildren.length,
    _fullBatchReport: report
  };
}

/**
 * Find all RMA reports sharing the same consolidated Debit Claim / Replacement batch.
 * Respects per-item claim scoping on partial batch RMAs so unrelated sibling items are never pulled in.
 */
export function findConsolidatedRtvBatchReports(targetReport, allReports = []) {
  if (!targetReport) return [];
  const list = Array.isArray(allReports) ? allReports : [];
  const targetIsTest = isTestRecord(targetReport);
  const pickup = targetReport.ai_document_metadata?.supplier_pickup || {};

  const targetHasPartial = Boolean(
    targetReport.is_unpacked_manifest_item ||
    targetReport.ai_document_metadata?.has_partial_item_outcomes
  );

  const targetClaim = String(
    pickup.claim_number ||
    targetReport.claim_number ||
    (!targetHasPartial ? (String(targetReport.notes || '').match(/\[RTV:\s*([^\]]+)\]/i)?.[1] || '') : '')
  ).trim();

  if (targetReport.is_unpacked_manifest_item && !targetClaim) {
    return [targetReport];
  }

  const listedRmas = new Set(
    (Array.isArray(pickup.consolidated_rma_numbers) ? pickup.consolidated_rma_numbers : [])
      .map((n) => String(n || '').trim())
      .filter(Boolean)
  );
  if (targetReport.rma_number) {
    listedRmas.add(String(targetReport.rma_number).trim());
  }

  const scopeCandidateToClaim = (cand) => {
    if (!targetClaim) return cand;
    const children = getReportManifestItems(cand, list);
    if (children.length <= 1) return cand;
    const matchingKeys = new Set();
    children.forEach((it, idx) => {
      const meta = resolveBatchItemOutcomeMeta(it, cand, idx);
      if (meta.claim_number && meta.claim_number === targetClaim) {
        matchingKeys.add(meta.key);
      }
    });
    if (matchingKeys.size > 0 && matchingKeys.size < children.length) {
      return buildScopedBatchReport(cand, matchingKeys, list) || cand;
    }
    return cand;
  };

  const matched = list.filter((cand) => {
    if (!cand || isTrashedRecord(cand) || isTestRecord(cand) !== targetIsTest) return false;
    if (isManifestSubItem(cand, list)) return false;
    if (cand.id && targetReport.id && String(cand.id) === String(targetReport.id)) return true;
    const candRma = String(cand.rma_number || '').trim();
    if (candRma && listedRmas.has(candRma)) return true;

    if (targetClaim) {
      const candPickup = cand.ai_document_metadata?.supplier_pickup || {};
      const candClaim = String(
        candPickup.claim_number ||
        String(cand.notes || '').match(/\[RTV:\s*([^\]]+)\]/i)?.[1] ||
        ''
      ).trim();
      if (candClaim && candClaim === targetClaim) return true;
      const candOutcomes = cand.ai_document_metadata?.item_outcomes;
      if (candOutcomes && typeof candOutcomes === 'object') {
        if (Object.values(candOutcomes).some((ov) => String(ov?.claim_number || ov?.supplier_pickup?.claim_number || '').trim() === targetClaim)) {
          return true;
        }
      }
    }
    return false;
  });

  if (matched.length === 0) return [targetReport];
  // Deduplicate by rma_number/id while keeping targetReport's freshest snapshot
  const byKey = new Map();
  matched.forEach((r) => {
    const scoped = scopeCandidateToClaim(r);
    const key = String(scoped.rma_number || scoped.id || '');
    if (key) byKey.set(key, scoped);
  });
  const targetKey = String(targetReport.rma_number || targetReport.id || '');
  if (targetKey && (!byKey.has(targetKey) || targetReport.is_unpacked_manifest_item)) {
    byKey.set(targetKey, targetReport.is_unpacked_manifest_item ? scopeCandidateToClaim(byKey.get(targetKey) || targetReport) : targetReport);
  }
  return Array.from(byKey.values());
}

/**
 * Normalizes a photo field (`string | string[] | null | undefined`) into a clean non-empty string array.
 */
export function normalizePhotoUrlArray(val) {
  if (Array.isArray(val)) {
    return val.map((u) => String(u || '').trim()).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return [val.trim()];
  }
  return [];
}

/**
 * Summarizes supplier pickup photos across legacy string slots and multi-photo string[] slots.
 */
export function getPickupPhotosSummary(photosObj) {
  if (!photosObj || typeof photosObj !== 'object') {
    return { totalPhotos: 0, slotCount: 0, entriesBySlot: {} };
  }
  let totalPhotos = 0;
  let slotCount = 0;
  const entriesBySlot = {};
  Object.entries(photosObj).forEach(([slotKey, rawVal]) => {
    const urls = Array.from(new Set(normalizePhotoUrlArray(rawVal)));
    if (urls.length > 0) {
      entriesBySlot[slotKey] = urls;
      slotCount += 1;
      totalPhotos += urls.length;
    }
  });
  return { totalPhotos, slotCount, entriesBySlot };
}

/**
 * Build normalized item rows for 1 or many consolidated RMA reports,
 * supporting automatic combination of identical items (SKU + Price + Expiry Date).
 */
export function getConsolidatedPickupItems({
  report = null,
  reports = [],
  allReports = [],
  catalogProducts = [],
  combineIdentical = false
}) {
  const sourceReports = Array.isArray(reports) && reports.length > 0
    ? reports
    : (report ? [report] : []);

  const flatRows = [];
  sourceReports.forEach((rep) => {
    if (!rep) return;
    const repRma = rep.rma_number || rep.rmaNumber || String(rep.id || 'N/A');
    const manifestChildren = getReportManifestItems(rep, allReports);
    const lines = manifestChildren.length > 0 ? manifestChildren : [rep];

    lines.forEach((it, idx) => {
      const calc = computeItemPiecesAndValue(it, catalogProducts);
      const rawExp = String(it.expiry_date || it.ai_document_metadata?.expiry_date || rep.expiry_date || '').trim();
      const expiry = formatDateYmd(rawExp) || rawExp || '—';
      const sku = getCleanSku(it.code || it.sku || rep.code || rep.sku, it.barcode || rep.barcode);
      const barcode = String(it.barcode || rep.barcode || '').trim();
      const displaySku = sku || barcode || '—';
      const name = it.name || it.product_name || it.productName || rep.name || `Item ${barcode || idx + 1}`;
      const explanation = cleanExplanationText(it.explanation) || cleanExplanationText(rep.explanation) || '';
      const reason = String(it.reason || rep.reason || '').trim();
      const unitPricePerPiece = calc.totalPieces > 0
        ? Number((calc.lineTotal / calc.totalPieces).toFixed(4))
        : Number(calc.recordedUnitPrice || 0);

      // Grouping identity: SKU (or barcode/name fallback) + Price + Expiry Date
      const identityCode = (sku || barcode || name).trim().toUpperCase();
      const groupKey = `${identityCode}|${unitPricePerPiece.toFixed(2)}|${expiry}`;

      const supplierName = [
        it.supplier_name,
        it.supplierName,
        it.supplier,
        !isMixedSuppliersSummary(rep.supplier_name) ? rep.supplier_name : ''
      ].find((s) => isRealSupplierName(s)) || '';
      const childSi = String(it.si_number || '').trim() || (!String(rep.si_number || '').includes(',') ? String(rep.si_number || '').trim() : '');
      const childDr = String(it.dr_number || '').trim() || (!String(rep.dr_number || '').includes(',') ? String(rep.dr_number || '').trim() : '');
      const childPo = String(it.po_number || '').trim() || (!String(rep.po_number || '').includes(',') ? String(rep.po_number || '').trim() : '');
      const childLot = String(it.batch_lot_number || '').trim() || (lines.length === 1 && !String(rep.batch_lot_number || '').includes(',') ? String(rep.batch_lot_number || '').trim() : '');

      flatRows.push({
        idx: flatRows.length + 1,
        rmaNumber: repRma,
        rmaNumbers: [repRma],
        name,
        sku: displaySku,
        cleanSku: sku,
        barcode,
        supplierName,
        expiry,
        expiry_date: expiry !== '—' ? expiry : '',
        batch_lot_number: childLot,
        si_number: childSi,
        dr_number: childDr,
        po_number: childPo,
        explanation,
        reason,
        rawQty: calc.rawQty,
        unitName: calc.unitName,
        piecesPerCase: calc.piecesPerCase,
        isCaseUnit: calc.isCaseUnit,
        totalPieces: calc.totalPieces,
        recordedUnitPrice: calc.recordedUnitPrice,
        pricePerPiece: unitPricePerPiece,
        lineTotal: calc.lineTotal,
        groupKey
      });
    });
  });

  const groupCounts = new Map();
  flatRows.forEach((row) => {
    groupCounts.set(row.groupKey, (groupCounts.get(row.groupKey) || 0) + 1);
  });
  const hasCombinableDuplicates = Array.from(groupCounts.values()).some((cnt) => cnt > 1);

  if (!combineIdentical) {
    return {
      items: flatRows,
      rawCount: flatRows.length,
      hasCombinableDuplicates
    };
  }

  const combinedMap = new Map();
  flatRows.forEach((row) => {
    if (!combinedMap.has(row.groupKey)) {
      combinedMap.set(row.groupKey, {
        ...row,
        rmaNumbers: [...row.rmaNumbers],
        _explanations: row.explanation ? [row.explanation] : [],
        _reasons: row.reason ? [row.reason] : []
      });
      return;
    }
    const existing = combinedMap.get(row.groupKey);
    existing.totalPieces += row.totalPieces;
    existing.lineTotal = Number((existing.lineTotal + row.lineTotal).toFixed(2));
    if (existing.isCaseUnit && row.isCaseUnit && existing.piecesPerCase === row.piecesPerCase) {
      existing.rawQty += row.rawQty;
    } else {
      existing.isCaseUnit = false;
      existing.piecesPerCase = 1;
      existing.rawQty = existing.totalPieces;
      existing.unitName = 'pc';
      existing.recordedUnitPrice = existing.pricePerPiece;
    }
    if (row.explanation && !existing._explanations.includes(row.explanation)) {
      existing._explanations.push(row.explanation);
    }
    if (row.reason && !existing._reasons.includes(row.reason)) {
      existing._reasons.push(row.reason);
    }
    if (!existing.rmaNumbers.includes(row.rmaNumber)) {
      existing.rmaNumbers.push(row.rmaNumber);
    }
    existing.rmaNumber = existing.rmaNumbers.join(', ');
  });

  const combinedItems = Array.from(combinedMap.values()).map((it, idx) => {
    const { _explanations = [], _reasons = [], ...rest } = it;
    return {
      ...rest,
      explanation: _explanations.join(' | '),
      reason: _reasons.join(' | ') || rest.reason || '',
      idx: idx + 1
    };
  });

  return {
    items: combinedItems,
    rawCount: flatRows.length,
    hasCombinableDuplicates
  };
}

/**
 * Normalizes email subjects in Test Mode so "[TEST]" is strictly the first word
 * without duplicate "[TEST]" / "[TEST MODE]" / "Test -" prefixes.
 */
export function formatTestEmailSubject(subject, isTestMode = false) {
  const raw = String(subject || '').trim();
  if (!isTestMode) return raw;
  let clean = raw;
  while (/^(?:\[test(?:\s+mode)?\]|test\s*[-:])\s*/i.test(clean)) {
    clean = clean.replace(/^(?:\[test(?:\s+mode)?\]|test\s*[-:])\s*/i, '').trim();
  }
  return clean ? `[TEST] ${clean}` : '[TEST] Notification';
}

/**
 * Parses an RMA identifier into structured numeric components so 4-digit (`0149`)
 * and 5-digit (`00150`) sequence numbers sort naturally instead of lexicographically.
 */
export function parseRmaSortKey(rmaOrRecord) {
  const raw = typeof rmaOrRecord === 'string'
    ? rmaOrRecord
    : String(rmaOrRecord?.rma_number || rmaOrRecord?.rmaNumber || '');
  const trimmed = raw.trim().toUpperCase();
  const match = trimmed.match(/^(?:(RMASTATUS|RMA)-)?(TEST-)?(\d{4})-(\d+)(?:-([A-Z0-9-]+))?$/i);
  if (!match) {
    return { matched: false, raw: trimmed, year: 0, seq: 0, isTest: 0, prefix: '', suffix: '' };
  }
  return {
    matched: true,
    raw: trimmed,
    prefix: (match[1] || 'RMA').toUpperCase(),
    isTest: match[2] ? 1 : 0,
    year: parseInt(match[3], 10) || 0,
    seq: parseInt(match[4], 10) || 0,
    suffix: (match[5] || '').toUpperCase()
  };
}

/**
 * Natural comparator for RMA numbers (handles mixed 4-digit and 5-digit sequence padding).
 */
export function compareRmaNumbers(a, b) {
  const ka = parseRmaSortKey(a);
  const kb = parseRmaSortKey(b);

  if (ka.matched && kb.matched) {
    if (ka.year !== kb.year) return ka.year - kb.year;
    if (ka.seq !== kb.seq) return ka.seq - kb.seq;
    if (ka.isTest !== kb.isTest) return ka.isTest - kb.isTest;
    if (ka.prefix !== kb.prefix) return ka.prefix.localeCompare(kb.prefix);
    if (ka.suffix !== kb.suffix) return ka.suffix.localeCompare(kb.suffix);
  } else if (ka.matched !== kb.matched) {
    return ka.matched ? -1 : 1;
  } else {
    const cmp = ka.raw.localeCompare(kb.raw, undefined, { numeric: true, sensitivity: 'base' });
    if (cmp !== 0) return cmp;
  }

  const lineA = Number(a?._parentLineRef ?? a?.manifest_line_index ?? 0);
  const lineB = Number(b?._parentLineRef ?? b?.manifest_line_index ?? 0);
  if (lineA !== lineB) return lineA - lineB;
  return 0;
}



