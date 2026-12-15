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
 * Determines whether an RMA report still has a missing / provisional barcode.
 * A saved real (non-empty, non-NO-LABEL) barcode ALWAYS clears the missing-barcode state,
 * even if legacy rows still carry `ai_document_metadata.is_unlabeled === true`.
 */
export function isMissingBarcodeReport(reportOrBarcode) {
  if (!reportOrBarcode) return false;
  if (typeof reportOrBarcode === 'string') {
    const trimmed = reportOrBarcode.trim();
    return !trimmed || isUnlabeledBarcode(trimmed);
  }
  const bc = String(reportOrBarcode.barcode || '').trim();
  if (bc && !isUnlabeledBarcode(bc)) return false;
  return !bc || isUnlabeledBarcode(bc) || Boolean(reportOrBarcode.ai_document_metadata?.is_unlabeled);
}

/**
 * Deprecated: Condition Grade has been removed from the operational UI.
 * Kept as a harmless no-op export for backward compatibility.
 */
export function mapReasonToConditionGrade() {
  return '';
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
 * Pure check for whether a supplier string represents an assigned vendor
 * (ignoring empty strings and placeholder values).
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
    lower === 'direct return'
  ) {
    return false;
  }
  return true;
}

/**
 * Builds an O(P + R) lookup index of all real supplier names associated with each
 * barcode and SKU across existing catalog products and RMA records (display-only).
 */
export function buildItemSuppliersIndex(savedProducts = [], reports = []) {
  const byBarcode = new Map();
  const bySku = new Map();

  const addSupplier = (map, key, rawSup) => {
    if (!key || !isRealSupplierName(rawSup)) return;
    const display = String(rawSup).trim();
    const lower = display.toLowerCase();
    let bucket = map.get(key);
    if (!bucket) {
      bucket = new Map();
      map.set(key, bucket);
    }
    if (!bucket.has(lower)) {
      bucket.set(lower, display);
    }
  };

  const ingestRecord = (rec) => {
    if (!rec) return;
    const sup = rec.supplier_name || rec.supplierName || rec.supplier;
    if (!isRealSupplierName(sup)) return;
    const b = String(rec.barcode || '').trim();
    const sku = String(rec.code || rec.sku || '').trim().toLowerCase();
    if (b) addSupplier(byBarcode, b, sup);
    if (sku) addSupplier(bySku, sku, sup);
  };

  if (Array.isArray(savedProducts)) {
    for (const p of savedProducts) ingestRecord(p);
  }
  if (Array.isArray(reports)) {
    for (const rep of reports) {
      if (!rep || isTrashedRecord(rep) || isTestRecord(rep)) continue;
      ingestRecord(rep);
    }
  }

  return { byBarcode, bySku };
}

/**
 * Returns deduplicated list of all real supplier names associated with an item
 * (primary product supplier first if real, followed by any others from existing records).
 * Strictly for display — does not alter emailing or pending assignment rules.
 */
export function getItemKnownSuppliers(item, indexOrProducts = null, reports = []) {
  const seen = new Map();
  const push = (val) => {
    if (!isRealSupplierName(val)) return;
    const display = String(val).trim();
    const lower = display.toLowerCase();
    if (!seen.has(lower)) seen.set(lower, display);
  };

  if (item) {
    push(item.supplier_name || item.supplierName || item.supplier);
  }

  const index =
    indexOrProducts && indexOrProducts.byBarcode && indexOrProducts.bySku
      ? indexOrProducts
      : buildItemSuppliersIndex(Array.isArray(indexOrProducts) ? indexOrProducts : [], reports);

  const b = String(item?.barcode || '').trim();
  const sku = String(item?.code || item?.sku || '').trim().toLowerCase();

  if (b && index.byBarcode.has(b)) {
    for (const sup of index.byBarcode.get(b).values()) push(sup);
  }
  if (sku && index.bySku.has(sku)) {
    for (const sup of index.bySku.get(sku).values()) push(sup);
  }

  return Array.from(seen.values());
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
 * Extracts unified GPS metadata for ImageLightboxModal so Admin photo previews
 * display the exact same reliable GPS address/coordinates/map URL as emails.
 */
export function buildPhotoLightboxGps(record) {
  if (!record || typeof record !== 'object') {
    return { gpsAddress: '', gpsCoordinates: '', gpsMapUrl: null, gpsAccuracy: null };
  }
  const meta = (record.ai_document_metadata && typeof record.ai_document_metadata === 'object')
    ? record.ai_document_metadata
    : {};
  const gpsAddress = getGpsAddressDisplay(record);
  const gpsCoordinates = getGpsCoordinatesText(record);
  const gpsMapUrl = getGpsMapUrl(record);
  const rawAcc = record.gps_accuracy ?? record.accuracy ?? meta.gps_accuracy ?? null;
  const gpsAccuracy = (rawAcc !== null && rawAcc !== undefined && rawAcc !== '' && Number.isFinite(Number(rawAcc)))
    ? Math.round(Number(rawAcc))
    : null;
  return { gpsAddress, gpsCoordinates, gpsMapUrl, gpsAccuracy };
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
 * Distinguishes explicit admin-assigned Manual Scrap from intake/triage auto-labeled raw `disposition` text.
 * Auto-labeled scrap items are still physically in the warehouse and are NOT real scraps.
 */
export function isManuallyScrappedRecord(item) {
  if (!item || typeof item !== 'object') return false;
  const meta = (item.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const statusLower = String(item.status || '').toLowerCase().trim();
  const workflowRes = String(meta.workflow_resolution || '').toLowerCase().trim();
  const simpleDisp = String(meta.simple_rtv_disposition || '').toLowerCase().trim();
  return (
    statusLower === 'scrapped' ||
    statusLower === 'disposed' ||
    workflowRes === 'scrapped_no_reorder' ||
    simpleDisp === 'scrap'
  );
}

/**
 * Formats an RMA report's 4-Choice decision / pickup status into a human-readable label
 * with exact YYYY-MM-DD HH:mm date/time and normalized metadata flags.
 * Strictly avoids inferring Scrapped from condition_grade, intake reason, or raw intake disposition text.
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

  if (isManuallyScrappedRecord(item)) {
    return {
      choiceKey: 'scrap',
      formType: null,
      isPickedUp: false,
      isManuallyScrapped: true,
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

  // Note: Raw intake/triage `item.disposition` strings containing "scrap" or "dispose"
  // are intentionally NOT treated as manually scrapped stock (handled strictly by isManuallyScrappedRecord above).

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
 * Unified 3-state independent Reorder status for Customer Hub & Warehouse Arrival modal.
 * Default is 'none' ("Reorder: No"), switchable to 'needs_reorder' ("Needs Reorder") or 'reordered' ("Reordered").
 */
export function resolveUnifiedReorderState(item) {
  const meta = (item?.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const reorderMeta = (meta.reorder && typeof meta.reorder === 'object') ? meta.reorder : {};
  const explicit = String(reorderMeta.status || item?.reorder_status || '').toLowerCase().trim();
  const workflowRes = String(meta.workflow_resolution || item?.workflow_resolution || '').toLowerCase().trim();

  let status = 'none';
  if (explicit === 'reordered' || (!['none', 'needs_reorder', 'pending', 'pending_reorder'].includes(explicit) && (Boolean(reorderMeta.reordered_at || item?.reordered_at) || workflowRes === 'reordered'))) {
    status = 'reordered';
  } else if (explicit === 'needs_reorder') {
    status = 'needs_reorder';
  } else {
    status = 'none';
  }

  const poNumber = String(
    reorderMeta.po_number || item?.reorder_po_number || item?.reordered_po_number || ''
  ).trim();
  const reorderedAt = status === 'reordered' ? (reorderMeta.reordered_at || item?.reordered_at || null) : null;
  const reorderedBy = status === 'reordered' ? (reorderMeta.reordered_by || item?.reordered_by || null) : null;
  const formattedTime = reorderedAt ? formatDateTimeMinute(reorderedAt) : '';

  const label = status === 'reordered'
    ? '✓ Reordered'
    : status === 'needs_reorder'
      ? 'Needs Reorder'
      : 'Reorder: No';

  const pillClass = status === 'reordered'
    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700 font-extrabold'
    : status === 'needs_reorder'
      ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700 font-black'
      : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 font-bold';

  return {
    status,
    isNone: status === 'none',
    isNeedsReorder: status === 'needs_reorder',
    isReordered: status === 'reordered',
    label,
    poNumber,
    reorderedAt,
    reorderedBy,
    formattedTime,
    pillClass
  };
}

/**
 * Normalizes the customer / store branch key for a Customer Hub RMA.
 * Used for same-customer validation on bulk actions such as Reject Claim.
 */
export function getCustomerBranchKey(item) {
  if (!item) return '';
  const rawBranch = String(item.store_branch || '').trim();
  if (rawBranch && rawBranch.toLowerCase() !== 'direct return') {
    return rawBranch.toLowerCase();
  }
  return String(item.reporter_name || item.reported_by || '').trim().toLowerCase();
}

/**
 * Single source of truth for Customer Hub stage-driven lifecycle:
 * 1. 'pending'                — Newly reported / awaiting pickup dispatch
 * 2. 'in_transit_or_incomplete' — Dispatched for pickup or partial/incomplete warehouse receipt
 * 3. 'complete_received'      — Confirmed complete at warehouse; ready for resolution
 * 4. 'resolved'               — Resolution decided, completed, closed, or rejected
 */
export function getCustomerRmaStage(item, precomputedOutcome = null) {
  if (!item) return 'pending';
  const st = String(item.status || '').toLowerCase().trim();
  const meta = (item.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const cp = (meta.customer_pickup && typeof meta.customer_pickup === 'object')
    ? meta.customer_pickup
    : {};
  const cpStage = String(cp.stage || '').toLowerCase().trim();
  const cpReceipt = String(cp.receipt_status || '').toLowerCase().trim();
  const outcome = precomputedOutcome || formatFourChoiceOutcome(item);

  const isRejected = st === 'rejected' || Boolean(meta.rejected_at);
  const isTerminalStatus = [
    'rejected',
    'closed',
    'resolved',
    'restocked',
    'scrapped',
    'disposed',
    'picked_up',
    'picked_up_by_supplier',
    'buffer_replacement_dispatched',
    'buffer_dispatched'
  ].includes(st);

  const hasLinkedCreditMemo = Boolean(item?.credit_memo_number || meta?.credit_memo_number);
  if (isRejected || isTerminalStatus || outcome?.hasDecision || hasLinkedCreditMemo) {
    return 'resolved';
  }

  if (
    st === 'pickup_dispatched' ||
    st === 'partial_received' ||
    cpStage === 'pickup_dispatched' ||
    cpStage === 'incomplete_received' ||
    cpReceipt === 'incomplete'
  ) {
    return 'in_transit_or_incomplete';
  }

  if (
    cpReceipt === 'complete' ||
    cpStage === 'complete_received'
  ) {
    return 'complete_received';
  }

  return 'pending';
}

/**
 * Returns the single canonical active Customer Hub stage badge for Rows List & Cards
 * (prevents contradictory dual badges such as "Pending" alongside "Complete Received").
 * Reads both `received_qty` and `received_quantity` (plus `expected_qty` / `expected_quantity`).
 */
export function getCustomerHubStageDisplay(item, precomputedOutcome = null) {
  const outcome = precomputedOutcome || formatFourChoiceOutcome(item);
  const stage = getCustomerRmaStage(item, outcome);
  const st = String(item?.status || '').toLowerCase().trim();
  const meta = (item?.ai_document_metadata && typeof item.ai_document_metadata === 'object')
    ? item.ai_document_metadata
    : {};
  const cp = (meta.customer_pickup && typeof meta.customer_pickup === 'object')
    ? meta.customer_pickup
    : {};
  const cpStage = String(cp.stage || '').toLowerCase().trim();
  const cpReceipt = String(cp.receipt_status || '').toLowerCase().trim();

  const receivedRaw = cp.received_qty ?? cp.received_quantity ?? 0;
  const expectedRaw = cp.expected_qty ?? cp.expected_quantity ?? item?.quantity ?? item?.total_quantity ?? 1;
  const receivedQty = Number.isFinite(Number(receivedRaw)) ? Number(receivedRaw) : 0;
  const expectedQty = Math.max(1, Number.isFinite(Number(expectedRaw)) ? Number(expectedRaw) : 1);

  const isRejected = st === 'rejected' || Boolean(meta.rejected_at);
  if (isRejected) {
    const rejTs = meta.rejected_at || item?.updated_at || null;
    const rejTime = formatDateTimeMinute(rejTs);
    return {
      key: 'rejected',
      stage: 'resolved',
      label: rejTime ? `❌ Rejected (${rejTime})` : '❌ Rejected',
      shortLabel: 'Rejected',
      badgeClass: 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-700',
      interactive: false,
      receivedQty,
      expectedQty
    };
  }

  if (stage === 'resolved') {
    const resolvedLabel = outcome?.hasDecision
      ? outcome.label
      : (item?.credit_memo_number || meta?.credit_memo_number ? '✅ Credit Memo Issued' : '✅ Resolved');
    const resolvedShort = outcome?.hasDecision
      ? outcome.shortStatus
      : (item?.credit_memo_number || meta?.credit_memo_number ? 'Credit Memo Issued' : 'Resolved');
    const resolvedBadgeClass = outcome?.hasDecision && outcome?.badgeColor
      ? outcome.badgeColor
      : 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700';
    return {
      key: 'resolved',
      stage: 'resolved',
      label: resolvedLabel,
      shortLabel: resolvedShort,
      badgeClass: resolvedBadgeClass,
      interactive: false,
      receivedQty,
      expectedQty
    };
  }

  if (stage === 'complete_received') {
    return {
      key: 'complete_received',
      stage: 'complete_received',
      label: '✅ Complete Received',
      shortLabel: 'Complete Received',
      badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700',
      interactive: false,
      receivedQty,
      expectedQty
    };
  }

  if (stage === 'in_transit_or_incomplete') {
    const isIncomplete =
      st === 'partial_received' ||
      cpStage === 'incomplete_received' ||
      cpReceipt === 'incomplete';
    if (isIncomplete) {
      return {
        key: 'incomplete_arrival',
        stage: 'in_transit_or_incomplete',
        label: `⚠️ Incomplete Arrival (${receivedQty}/${expectedQty})`,
        shortLabel: `Incomplete Arrival (${receivedQty}/${expectedQty})`,
        badgeClass: 'bg-rose-100 hover:bg-rose-200 text-rose-900 border-rose-300 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-700',
        interactive: true,
        receivedQty,
        expectedQty
      };
    }
    return {
      key: 'being_picked_up',
      stage: 'in_transit_or_incomplete',
      label: '🚚 Being Picked Up',
      shortLabel: 'Being Picked Up',
      badgeClass: 'bg-sky-100 hover:bg-sky-200 text-sky-900 border-sky-300 dark:bg-sky-950/70 dark:text-sky-200 dark:border-sky-700',
      interactive: true,
      receivedQty,
      expectedQty
    };
  }

  return {
    key: 'pending_pickup',
    stage: 'pending',
    label: 'Pending Pickup',
    shortLabel: 'Pending Pickup',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700',
    interactive: false,
    receivedQty,
    expectedQty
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
 * Helper to check if an item belongs to the Ready to Restock queue:
 * disposition: 'Restock to Inventory' OR 'Vendor Replacement Stock Received'
 * and status !== 'restocked' and not finalized/resolved.
 */
export function isItemReadyToRestock(item) {
  if (!item) return false;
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
export function isItemReorderNeeded(item) {
  if (!item) return false;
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
export function isItemScrappedNoReorder(item) {
  if (!item) return false;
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
export function isItemOnHold(item) {
  if (!item) return false;
  const disp = String(item.disposition || '').toLowerCase();
  const st = String(item.status || '').toLowerCase();
  return (disp.includes('quarantine') || disp.includes('hold') || st === 'quarantine' || st === 'hold') && !['closed', 'resolved', 'rejected', 'deleted'].includes(st);
}

/**
 * Helper to check if an item is Rejected:
 * status === 'rejected' OR disposition includes '8- Rejected / Return to Customer' OR 'Claim Rejected by Vendor'
 */
export function isItemRejected(item) {
  if (!item) return false;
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
 * Collect deduplicated real intake/damage photo URLs across standalone reports
 * (with parent fallback for single-item Split Qty tickets, excluding provided URLs such as pickup photos).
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
  const rtvNum = String(item.claim_number || item.claimNumber || item.ref_number || '');
  const pickupClaimNum = String(item.ai_document_metadata?.supplier_pickup?.claim_number || '');
  const itemArrayHasTestRef = Array.isArray(item.items) && item.items.some((sub) =>
    /^RMA-TEST-/i.test(String(sub?.rma_number || sub?.rmaNumber || '')) ||
    /^(?:RTV|BUF)-TEST-/i.test(String(sub?.claim_number || sub?.ai_document_metadata?.supplier_pickup?.claim_number || '')) ||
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
    /^(?:RTV|BUF)-TEST-/i.test(rtvNum) ||
    /^(?:RTV|BUF)-TEST-/i.test(pickupClaimNum) ||
    itemArrayHasTestRef
  );
}

export const DEFECT_REASONS = [
  '1- Damaged Box / Damaged Packaging',
  '2- Crushed / Dented Can',
  '3- Expired / Near Expiry Date',
  '4- Spoiled / Broken Seal / Leaking',
  '5- Deflated / Bloated',
  '6- Wrong Item / Incorrect Shipment',
  '7- Customer Pull-out / Unsold',
  '8- No Label / Damaged Label',
  '9- Other Defect'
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
export const VAT_RATE = 1.12;

/**
 * Resolves a consistent (Non-VAT, With 12% VAT) unit price pair.
 * If only one side is present (> 0), derives the other using exact 12% VAT math.
 */
export function resolveVatPricePair({ price = 0, priceWithVat = 0 } = {}) {
  const rawNonVat = Number(price);
  const rawWithVat = Number(priceWithVat);
  const hasNonVat = Number.isFinite(rawNonVat) && rawNonVat > 0;
  const hasWithVat = Number.isFinite(rawWithVat) && rawWithVat > 0;

  if (hasNonVat && hasWithVat) {
    return {
      unitPriceNonVat: Number(rawNonVat.toFixed(2)),
      unitPriceWithVat: Number(rawWithVat.toFixed(2))
    };
  }
  if (hasNonVat) {
    return {
      unitPriceNonVat: Number(rawNonVat.toFixed(2)),
      unitPriceWithVat: Number((rawNonVat * VAT_RATE).toFixed(2))
    };
  }
  if (hasWithVat) {
    return {
      unitPriceNonVat: Number((rawWithVat / VAT_RATE).toFixed(2)),
      unitPriceWithVat: Number(rawWithVat.toFixed(2))
    };
  }
  return { unitPriceNonVat: 0, unitPriceWithVat: 0 };
}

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
      lineTotal: 0,
      unitPriceNonVat: 0,
      unitPriceWithVat: 0,
      totalNonVat: 0,
      totalWithVat: 0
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
    const itemSkuLower = String(item.code || item.sku || '').trim().toLowerCase();
    matchedProduct = catalogProducts.find((p) => (
      (itemBc && String(p.barcode || '').trim() === itemBc) ||
      (itemSkuLower && String(p.code || p.sku || '').trim().toLowerCase() === itemSkuLower)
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

  const rawPrice = Number(item.price || matchedProduct?.price || 0) || 0;
  const rawPriceWithVat = Number(item.price_with_vat || item.unit_price || matchedProduct?.price_with_vat || 0) || 0;
  const { unitPriceNonVat, unitPriceWithVat } = resolveVatPricePair({
    price: rawPrice,
    priceWithVat: rawPriceWithVat
  });

  const recordedUnitPrice = unitPriceWithVat || unitPriceNonVat || 0;
  const totalNonVat = Number((rawQty * unitPriceNonVat).toFixed(2));
  const totalWithVat = Number((rawQty * unitPriceWithVat).toFixed(2));
  const lineTotal = totalWithVat;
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
    lineTotal,
    unitPriceNonVat,
    unitPriceWithVat,
    totalNonVat,
    totalWithVat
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
 * Find all standalone RMA reports sharing the same consolidated Debit Claim / Replacement pickup form.
 */
export function findConsolidatedRtvBatchReports(targetReport, allReports = []) {
  if (!targetReport) return [];
  const list = Array.isArray(allReports) ? allReports : [];
  const targetIsTest = isTestRecord(targetReport);
  const pickup = targetReport.ai_document_metadata?.supplier_pickup || {};

  const targetClaim = String(
    pickup.claim_number ||
    targetReport.claim_number ||
    (String(targetReport.notes || '').match(/\[(?:RTV|BUF):\s*([^\]]+)\]/i)?.[1] || '')
  ).trim();

  const listedRmas = new Set(
    (Array.isArray(pickup.consolidated_rma_numbers) ? pickup.consolidated_rma_numbers : [])
      .map((n) => String(n || '').trim())
      .filter(Boolean)
  );
  if (targetReport.rma_number) {
    listedRmas.add(String(targetReport.rma_number).trim());
  }

  const matched = list.filter((cand) => {
    if (!cand || isTrashedRecord(cand) || isTestRecord(cand) !== targetIsTest) return false;
    if (cand.id && targetReport.id && String(cand.id) === String(targetReport.id)) return true;
    const candRma = String(cand.rma_number || '').trim();
    if (candRma && listedRmas.has(candRma)) return true;

    if (targetClaim) {
      const candPickup = cand.ai_document_metadata?.supplier_pickup || {};
      const candClaim = String(
        candPickup.claim_number ||
        String(cand.notes || '').match(/\[(?:RTV|BUF):\s*([^\]]+)\]/i)?.[1] ||
        ''
      ).trim();
      if (candClaim && candClaim === targetClaim) return true;
    }
    return false;
  });

  if (matched.length === 0) return [targetReport];
  const byKey = new Map();
  matched.forEach((r) => {
    const key = String(r.rma_number || r.id || '');
    if (key) byKey.set(key, r);
  });
  const targetKey = String(targetReport.rma_number || targetReport.id || '');
  if (targetKey && !byKey.has(targetKey)) {
    byKey.set(targetKey, targetReport);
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
 * Build normalized item rows for 1 or many consolidated standalone RMA reports,
 * supporting automatic combination of identical items (SKU + Price + Expiry Date).
 */
export function getConsolidatedPickupItems({
  report = null,
  reports = [],
  catalogProducts = [],
  combineIdentical = false
}) {
  const sourceReports = Array.isArray(reports) && reports.length > 0
    ? reports
    : (report ? [report] : []);

  const flatRows = [];
  sourceReports.forEach((rep, idx) => {
    if (!rep) return;
    const repRma = rep.rma_number || rep.rmaNumber || String(rep.id || 'N/A');
    const calc = computeItemPiecesAndValue(rep, catalogProducts);
    const rawExp = String(rep.expiry_date || rep.ai_document_metadata?.expiry_date || '').trim();
    const expiry = formatDateYmd(rawExp) || rawExp || '—';
    const sku = getCleanSku(rep.code || rep.sku, rep.barcode);
    const barcode = String(rep.barcode || '').trim();
    const displaySku = sku || barcode || '—';
    const name = rep.name || rep.product_name || rep.productName || `Item ${barcode || idx + 1}`;
    const explanation = cleanExplanationText(rep.explanation) || '';
    const reason = String(rep.reason || '').trim();
    const unitPricePerPiece = calc.totalPieces > 0
      ? Number((calc.lineTotal / calc.totalPieces).toFixed(4))
      : Number(calc.recordedUnitPrice || 0);

    const identityCode = (sku || barcode || name).trim().toUpperCase();
    const groupKey = `${identityCode}|${unitPricePerPiece.toFixed(2)}|${expiry}`;

    const supplierName = [rep.supplier_name, rep.supplierName, rep.supplier].find((s) => isRealSupplierName(s)) || '';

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
      batch_lot_number: String(rep.batch_lot_number || '').trim(),
      si_number: String(rep.si_number || '').trim(),
      dr_number: resolveStrictDrNumber(rep),
      po_number: String(rep.po_number || '').trim(),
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

  return 0;
}

const REPORT_REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomReportSuffix(len = 5) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += REPORT_REF_ALPHABET[Math.floor(Math.random() * REPORT_REF_ALPHABET.length)];
  }
  return out;
}

/**
 * Generates a unique, human-readable Excel report reference number.
 * Examples:
 *  - Live: `RMA-AUDITMATRIX-2026-00001-3D45B`
 *  - Test: `RMA-AUDITMATRIX-TEST-2026-00001-3D45B`
 *  - Supplier: `RMASTATUS-SUMMARY-2026-00002-7K9P2`
 */
export function generateExcelReportRefNumber({
  reportCode = 'RMA-MATRIX',
  isTestMode = false,
  sequenceNumber = null,
  date = new Date()
} = {}) {
  const cleanCode = String(reportCode || 'RMA-MATRIX')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-');
  let year = String(date.getFullYear());
  try {
    year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric' }).format(date);
  } catch { /* fallback */ }

  const seq = Number(sequenceNumber);
  const testSeg = isTestMode ? '-TEST' : '';
  // Sequence numbers ONLY increment on official server-side Email Sends (which pass explicit sequenceNumber).
  // Client-side downloads and modal previews never increment any counter.
  if (Number.isFinite(seq) && seq >= 1) {
    const seqPadded = String(Math.floor(seq)).padStart(5, '0');
    return `${cleanCode}${testSeg}-${year}-${seqPadded}-${randomReportSuffix(5)}`;
  }

  return `${cleanCode}${testSeg}-${year}-DL-${randomReportSuffix(5)}`;
}




