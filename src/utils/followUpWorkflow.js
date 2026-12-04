/**
 * Shared 4-Step RMA Lifecycle Workflow, 10-Calendar-Day Pickup Follow-Up,
 * Schedule Guard (Asia/Manila HH:mm), and Email Template Builders.
 * Pure ES module safe for BOTH browser React components and Vercel Node.js handlers.
 */
import {
  formatDateYmd,
  formatDateTimeYmdHm,
  formatFourChoiceOutcome,
  formatLifecycleStage,
  formatTestEmailSubject,
  cleanExplanationText,
  getConsolidatedPickupItems,
  getRealPhotos,
  collectIntakePhotosFromReports,
  hasAssignedSku,
  isTestRecord,
  isMixedSuppliersSummary,
  isRealSupplierName,
  sumManifestQuantity,
  getReportManifestItems,
  formatPeso,
  isBatchItemClosed,
  resolveBatchItemOutcomeMeta
} from './rmaHelpers.js';

export const FOLLOW_UP_MAX_DAYS = 10;
export const DEFAULT_SANDBOX_EMAIL = 'mgan@pingconmarketing.com';
export const DEFAULT_MATRIX_SEND_TIME_PHT = '13:00';
export const DEFAULT_FOLLOWUP_SEND_TIME_PHT = '13:00';

export const DEFAULT_FOLLOWUP_CONFIG = {
  autoEnabled: true,
  autoSendTimePht: DEFAULT_FOLLOWUP_SEND_TIME_PHT,
  customerFollowUpDefaultEnabled: true,
  testStepIntervalSeconds: 0, // 0 = Normal 1 Manila Calendar Day; > 0 applies STRICTLY to Test Mode Sandbox RMAs only
  testAutoCronEnabled: false // Allows automated cron sweeps to advance Test Mode Sandbox RMAs
};

export function normalizeTestStepIntervalSeconds(raw) {
  const n = Math.floor(Number(raw) || 0);
  if (n <= 0) return 0;
  return Math.max(10, Math.min(86400, n));
}

export function formatDurationCompact(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const remSec = s % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

export function formatManilaTimeHms(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  if (Number.isNaN(d.getTime())) return '00:00:00';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(d);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    const hh = map.hour === '24' ? '00' : String(map.hour || '00').padStart(2, '0');
    const mm = String(map.minute || '00').padStart(2, '0');
    const ss = String(map.second || '00').padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  } catch {
    const pht = new Date(d.getTime() + 8 * 60 * 60 * 1000);
    return `${String(pht.getUTCHours()).padStart(2, '0')}:${String(pht.getUTCMinutes()).padStart(2, '0')}:${String(pht.getUTCSeconds()).padStart(2, '0')}`;
  }
}

export function normalizeSandboxEmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return s;
  return DEFAULT_SANDBOX_EMAIL;
}

export function normalizeTimeHhmm(raw, fallback = DEFAULT_MATRIX_SEND_TIME_PHT) {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatTime12hFromHhmm(hhmm) {
  const norm = normalizeTimeHhmm(hhmm, '13:00');
  const [hh, mm] = norm.split(':').map(Number);
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
}

export function getManilaDateYmd(dateInput = new Date()) {
  return formatDateYmd(dateInput) || new Date().toISOString().slice(0, 10);
}

export function getManilaTimeHhmm(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  if (Number.isNaN(d.getTime())) return '00:00';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(d);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    const hh = map.hour === '24' ? '00' : String(map.hour || '00').padStart(2, '0');
    const mm = String(map.minute || '00').padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    const utcMs = d.getTime() + 8 * 60 * 60 * 1000;
    const pht = new Date(utcMs);
    return `${String(pht.getUTCHours()).padStart(2, '0')}:${String(pht.getUTCMinutes()).padStart(2, '0')}`;
  }
}

export function hasReachedManilaSchedule(targetHhmm = '13:00', nowDate = new Date()) {
  const target = normalizeTimeHhmm(targetHhmm, '13:00');
  const current = getManilaTimeHhmm(nowDate);
  const [th, tm] = target.split(':').map(Number);
  const [ch, cm] = current.split(':').map(Number);
  return ch * 60 + cm >= th * 60 + tm;
}

export function formatMonthDayYear(dateInput) {
  if (!dateInput) return '';
  const ymd = formatDateYmd(dateInput);
  if (!ymd) return '';
  try {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 4, 0, 0));
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: '2-digit',
      year: 'numeric'
    }).format(dt);
  } catch {
    return ymd;
  }
}

export function formatMonthDayYearHm(dateInput) {
  if (!dateInput) return '';
  const hm = formatDateTimeYmdHm(dateInput);
  const ymd = hm ? hm.slice(0, 10) : formatDateYmd(dateInput);
  const timePart = hm && hm.length >= 16 ? hm.slice(11, 16) : '';
  const mdy = formatMonthDayYear(ymd);
  if (!mdy) return hm || '';
  return timePart ? `${mdy} ${timePart}` : mdy;
}

export function addManilaCalendarDaysYmd(ymd, offsetDays) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + Number(offsetDays || 0)));
  return utc.toISOString().slice(0, 10);
}

export function diffManilaCalendarDays(startVal, nowDate = new Date()) {
  const startYmd = getManilaDateYmd(startVal);
  const endYmd = getManilaDateYmd(nowDate);
  if (!startYmd || !endYmd) return 0;
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const sUtc = Date.UTC(sy, sm - 1, sd);
  const eUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.round((eUtc - sUtc) / 86400000));
}

export function isPlaceholderSupplier(val) {
  const s = String(val || '').trim().toLowerCase();
  return (
    !s ||
    s === 'pending assignment' ||
    s === 'pending' ||
    s === 'unassigned' ||
    s === 'warehouse' ||
    s === 'n/a' ||
    s === 'direct return'
  );
}

export function splitEmailStringOrList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const unique = new Set();
  for (const entry of items) {
    const clean = String(entry || '').trim().toLowerCase();
    if (clean && clean.includes('@') && clean.includes('.') && !clean.endsWith('.test')) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function normalizeSupplierGroupKey(val) {
  const s = String(val || '').trim();
  if (!s || isPlaceholderSupplier(s) || isMixedSuppliersSummary(s)) {
    return '__unassigned__';
  }
  const slug = s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return slug || '__unassigned__';
}

function normalizeDirectoryLookupName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildSupplierDirectoryMap(rawDirectory) {
  if (rawDirectory instanceof Map) return rawDirectory;
  const map = new Map();
  let list = [];
  if (Array.isArray(rawDirectory)) {
    list = rawDirectory;
  } else if (typeof rawDirectory === 'string' && rawDirectory.trim()) {
    try {
      const parsed = JSON.parse(rawDirectory);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  } else if (rawDirectory && typeof rawDirectory === 'object' && Array.isArray(rawDirectory.suppliers)) {
    list = rawDirectory.suppliers;
  }
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const key = normalizeDirectoryLookupName(entry.supplier_name || entry.name);
    if (!key) continue;
    const to = splitEmailStringOrList(entry.email_to ?? entry.emailTo ?? entry.email);
    const cc = splitEmailStringOrList(entry.email_cc ?? entry.emailCc).filter((e) => !to.includes(e));
    if (to.length > 0 || cc.length > 0) {
      map.set(key, {
        supplierName: String(entry.supplier_name || entry.name || '').trim(),
        emailToList: to,
        emailCcList: cc
      });
    }
  }
  return map;
}

export function lookupSupplierDirectoryContact(directory, supplierName) {
  if (!supplierName || isPlaceholderSupplier(supplierName) || isMixedSuppliersSummary(supplierName)) {
    return null;
  }
  const map = buildSupplierDirectoryMap(directory);
  return map.get(normalizeDirectoryLookupName(supplierName)) || null;
}

function firstNonEmptyEmailString(candidates = []) {
  for (const raw of candidates) {
    const clean = String(raw ?? '').trim();
    if (clean) return clean;
  }
  return '';
}

function areAllGroupItemsLocallyClosed(items = []) {
  if (!Array.isArray(items) || items.length === 0) return false;
  return items.every((it) => {
    const st = String(it?.status || '').toLowerCase().trim();
    const res = String(it?.workflow_resolution || it?.ai_document_metadata?.workflow_resolution || '').toLowerCase().trim();
    return Boolean(
      it?.picked_up_at ||
      it?.case_closed_at ||
      ['picked_up', 'picked_up_by_supplier', 'buffer_replacement_dispatched', 'buffer_dispatched', 'restocked', 'scrapped', 'disposed', 'rejected', 'resolved', 'closed'].includes(st) ||
      ['restocked', 'scrapped_no_reorder'].includes(res)
    );
  });
}

export function resolveReportPartyAndEmails(report, catalogProducts = [], options = {}) {
  const meta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
    ? meta.supplier_pickup
    : {};
  const followUp = (meta.follow_up && typeof meta.follow_up === 'object')
    ? meta.follow_up
    : {};

  const bc = String(report?.barcode || '').trim();
  const matchedCatalog = (Array.isArray(catalogProducts) && bc)
    ? catalogProducts.find((p) => p?.barcode && String(p.barcode).trim() === bc)
    : null;

  const explicitSupplier = options.supplierName;
  const rawParentSup = String(report?.supplier_name || report?.supplierName || '').trim();
  const supplierCandidate = [
    explicitSupplier,
    report?._effectiveSupplierName,
    pickup.supplier_name,
    isMixedSuppliersSummary(rawParentSup) ? '' : rawParentSup,
    report?.supplier,
    matchedCatalog?.supplier_name,
    matchedCatalog?.supplierName
  ].find((cand) => !isPlaceholderSupplier(cand) && !isMixedSuppliersSummary(cand));

  const supplierName = supplierCandidate ? String(supplierCandidate).trim() : '';
  const hasValidSupplier = Boolean(supplierName);
  const supplierKey = normalizeSupplierGroupKey(supplierName);

  const customerBranch = !isPlaceholderSupplier(pickup.customer_name)
    ? String(pickup.customer_name).trim()
    : (!isPlaceholderSupplier(report?.store_branch) ? String(report.store_branch).trim() : '');

  const bySupplierMap = (followUp.by_supplier && typeof followUp.by_supplier === 'object') ? followUp.by_supplier : {};
  const scopedBySup = supplierKey !== '__unassigned__' ? (bySupplierMap[supplierKey] || null) : null;

  const itemEmailsMap = (followUp.item_emails && typeof followUp.item_emails === 'object') ? followUp.item_emails : {};
  const itemKeyCandidate = String(options.itemKey || report?._itemKey || report?.id || report?.item_id || '').trim();
  const lineRefCandidate = options.parentLineRef || report?._parentLineRef;
  const itemEmailEntry =
    (itemKeyCandidate && itemEmailsMap[itemKeyCandidate]) ||
    (lineRefCandidate && (itemEmailsMap[`line_${lineRefCandidate}`] || itemEmailsMap[String(lineRefCandidate)])) ||
    null;

  const isExplicitlyCleared = Boolean(
    options.emailCleared ||
    report?.email_cleared ||
    itemEmailEntry?.email_cleared ||
    scopedBySup?.email_cleared ||
    (followUp.supplier_email_cleared && (!hasValidSupplier || normalizeSupplierGroupKey(followUp.supplier_name) === supplierKey))
  );

  const hasDistinctMultiSuppliersInMap = Object.keys(bySupplierMap).filter((k) => k && k !== '__unassigned__').length > 1;
  const parentSupKey = normalizeSupplierGroupKey(followUp.supplier_name || (!isMixedSuppliersSummary(rawParentSup) ? rawParentSup : ''));
  const canInheritParentFollowUp =
    !isMixedSuppliersSummary(rawParentSup) &&
    !hasDistinctMultiSuppliersInMap &&
    (supplierKey === '__unassigned__' || parentSupKey === '__unassigned__' || parentSupKey === supplierKey);

  const dirContact = options.directory
    ? lookupSupplierDirectoryContact(options.directory, supplierName)
    : null;

  const supplierEmailTo = isExplicitlyCleared && !options.supplierEmailTo && !report?.supplier_email_to && !scopedBySup?.supplier_email_to
    ? ''
    : firstNonEmptyEmailString([
        options.supplierEmailTo,
        report?.supplier_email_to,
        itemEmailEntry?.supplier_email_to,
        scopedBySup?.supplier_email_to,
        canInheritParentFollowUp ? followUp.supplier_email_to : '',
        canInheritParentFollowUp ? pickup.supplier_email_to : '',
        dirContact ? dirContact.emailToList.join(', ') : ''
      ]);

  const supplierEmailCc = isExplicitlyCleared && !options.supplierEmailCc && !report?.supplier_email_cc && !scopedBySup?.supplier_email_cc
    ? ''
    : firstNonEmptyEmailString([
        options.supplierEmailCc,
        report?.supplier_email_cc,
        itemEmailEntry?.supplier_email_cc,
        scopedBySup?.supplier_email_cc,
        canInheritParentFollowUp ? followUp.supplier_email_cc : '',
        canInheritParentFollowUp ? pickup.supplier_email_cc : '',
        dirContact ? dirContact.emailCcList.join(', ') : ''
      ]);

  const toEmails = splitEmailStringOrList(supplierEmailTo);
  const ccEmails = splitEmailStringOrList(supplierEmailCc).filter((e) => !toEmails.includes(e));

  return {
    supplierName: supplierName || 'Pending Assignment',
    supplierKey,
    hasValidSupplier,
    customerBranch: customerBranch || 'Wholesale Customer',
    supplierEmailTo,
    supplierEmailCc,
    toEmails,
    ccEmails,
    aeEmail: String(report?.ae_email || '').trim().toLowerCase(),
    pickupMeta: pickup,
    followUpMeta: followUp,
    meta
  };
}

function buildScopedReportFromGroup(report, group) {
  if (!report || !group) return report;
  const baseMeta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const baseFollowUp = (baseMeta.follow_up && typeof baseMeta.follow_up === 'object')
    ? baseMeta.follow_up
    : {};
  const bySupMap = (baseFollowUp.by_supplier && typeof baseFollowUp.by_supplier === 'object')
    ? baseFollowUp.by_supplier
    : {};
  const hasAnyBySupplierEntries = Object.keys(bySupMap).length > 0;
  const supEntry = (group.supplierFollowUpMeta && typeof group.supplierFollowUpMeta === 'object')
    ? group.supplierFollowUpMeta
    : (bySupMap[group.supplierKey] || null);

  // If other suppliers already started per-supplier tracking in `by_supplier`, a newly added supplier must NOT
  // inherit a sibling supplier's sent dates, sim step markers, pickup timestamps, or closure flags.
  const scopedFollowUp = supEntry
    ? {
        ...baseFollowUp,
        ...supEntry,
        supplier_name: group.supplierName,
        supplier_email_to: group.supplierEmailTo,
        supplier_email_cc: group.supplierEmailCc
      }
    : hasAnyBySupplierEntries
      ? {
          enabled: baseFollowUp.enabled,
          manually_disabled: baseFollowUp.manually_disabled,
          started_at: baseFollowUp.started_at,
          supplier_name: group.supplierName,
          supplier_email_to: group.supplierEmailTo,
          supplier_email_cc: group.supplierEmailCc
        }
      : {
          ...baseFollowUp,
          supplier_name: group.supplierName,
          supplier_email_to: group.supplierEmailTo,
          supplier_email_cc: group.supplierEmailCc
        };

  const singleItem = group.items.length === 1 ? group.items[0] : null;
  const itemLevelPhotos = group.items.flatMap((it) => (Array.isArray(it?.photos) ? it.photos : [])).filter(Boolean);
  const scopedPhotos = itemLevelPhotos.length > 0
    ? itemLevelPhotos
    : (Array.isArray(report.photos) ? report.photos : []);

  const scopedTotalQty = sumManifestQuantity(group.items, 1);

  const scopedSi = group.items.map((it) => String(it?.si_number || '').trim()).filter(Boolean);
  const scopedDr = group.items.map((it) => String(it?.dr_number || '').trim()).filter(Boolean);
  const scopedPo = group.items.map((it) => String(it?.po_number || '').trim()).filter(Boolean);
  const scopedLot = group.items.map((it) => String(it?.batch_lot_number || '').trim()).filter(Boolean);
  const scopedLoc = group.items.map((it) => String(it?.warehouse_location || '').trim()).filter(Boolean);
  const scopedAeName = group.items.map((it) => String(it?.ae_name || '').trim()).filter(Boolean);
  const scopedAeEmail = group.items.map((it) => String(it?.ae_email || '').trim().toLowerCase()).filter(Boolean);
  const uniqueJoin = (arr) => Array.from(new Set(arr)).join(', ');

  return {
    ...report,
    is_parent: group.items.length > 1,
    items: group.items,
    supplier_name: group.supplierName,
    supplier_email_to: group.supplierEmailTo,
    supplier_email_cc: group.supplierEmailCc,
    si_number: scopedSi.length > 0 ? uniqueJoin(scopedSi) : (!String(report.si_number || '').includes(',') ? (report.si_number || null) : null),
    dr_number: scopedDr.length > 0 ? uniqueJoin(scopedDr) : (!String(report.dr_number || '').includes(',') ? (report.dr_number || null) : null),
    po_number: scopedPo.length > 0 ? uniqueJoin(scopedPo) : (!String(report.po_number || '').includes(',') ? (report.po_number || null) : null),
    warehouse_location: scopedLoc.length > 0 ? uniqueJoin(scopedLoc) : (!String(report.warehouse_location || '').includes(',') ? (report.warehouse_location || null) : null),
    ae_name: scopedAeName.length > 0 ? uniqueJoin(scopedAeName) : (!String(report.ae_name || '').includes(',') ? (report.ae_name || null) : null),
    ae_email: scopedAeEmail.length > 0 ? uniqueJoin(scopedAeEmail) : (!String(report.ae_email || '').includes(',') ? (report.ae_email || null) : null),
    batch_lot_number: singleItem ? (singleItem.batch_lot_number || null) : (scopedLot.length > 0 ? uniqueJoin(scopedLot) : null),
    quantity: scopedTotalQty,
    total_quantity: scopedTotalQty,
    total_items: group.items.length,
    barcode: singleItem ? (singleItem.barcode ?? report.barcode) : '',
    code: singleItem ? (singleItem.code ?? singleItem.sku ?? '') : '',
    sku: singleItem ? (singleItem.sku ?? singleItem.code ?? '') : '',
    name: singleItem ? (singleItem.name || singleItem.productName || singleItem.product_name || report.name) : `Batch Return Manifest (${group.items.length} Items — ${group.supplierName})`,
    unit_name: singleItem ? (singleItem.unit_name || singleItem.unit || report.unit_name || 'pc') : 'pc',
    price: singleItem ? Number(singleItem.price ?? 0) : 0,
    price_with_vat: singleItem ? Number(singleItem.price_with_vat ?? singleItem.priceWithVat ?? 0) : 0,
    expiry_date: singleItem ? (singleItem.expiry_date || report.expiry_date || '') : '',
    reason: singleItem ? (singleItem.reason || report.reason || '') : (group.items.map((it) => it?.reason).find(Boolean) || report.reason || ''),
    explanation: singleItem ? (singleItem.explanation || report.explanation || '') : '',
    photos: scopedPhotos,
    _scopedSupplierGroup: group,
    ai_document_metadata: {
      ...baseMeta,
      follow_up: scopedFollowUp
    }
  };
}

export function createSupplierScopedReportView(report, group) {
  return buildScopedReportFromGroup(report, group);
}

/**
 * Groups an RMA report's manifest items by normalized supplier for split follow-up emails & scoped `.xlsx` generation.
 * Never leaks Supplier A items/emails to Supplier B; keeps unassigned items in a single internal-only bucket.
 */
export function groupReportItemsBySupplierForFollowUp(report, allReports = [], catalogProducts = [], options = {}) {
  if (!report) return [];
  const dirMap = buildSupplierDirectoryMap(options.directory);
  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const followUp = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};
  const itemEmailsMap = (followUp.item_emails && typeof followUp.item_emails === 'object') ? followUp.item_emails : {};
  const bySupMap = (followUp.by_supplier && typeof followUp.by_supplier === 'object') ? followUp.by_supplier : {};

  const rawManifest = getReportManifestItems(report, allReports);
  const isBatchParent =
    rawManifest.length > 1 ||
    Boolean(report.is_parent) ||
    String(report.name || '').toLowerCase().startsWith('batch return manifest');
  const rawItems = rawManifest.length > 0 ? rawManifest : [report];

  const rawParentSup = String(report.supplier_name || report.supplierName || '').trim();
  const parentSupFallback = (!isMixedSuppliersSummary(rawParentSup) && isRealSupplierName(rawParentSup))
    ? rawParentSup
    : '';

  const enrichedItems = rawItems.map((it, idx) => {
    const parentLineRef = Number(it?._parentLineRef || (idx + 1));
    const itemKey = String(it?._itemKey || it?.id || it?.item_id || `line_${parentLineRef}`).trim();
    const bc = String(it?.barcode || (!isBatchParent ? report.barcode : '') || '').trim();
    const matchedCat = (Array.isArray(catalogProducts) && bc)
      ? catalogProducts.find((p) => p?.barcode && String(p.barcode).trim() === bc)
      : null;

    const itemSupCand = [
      it?.supplier_name,
      it?.supplierName,
      it?.supplier,
      !isBatchParent ? pickup.supplier_name : '',
      !isBatchParent ? parentSupFallback : '',
      it?.supplier_name === undefined && !isMixedSuppliersSummary(rawParentSup) ? parentSupFallback : '',
      matchedCat?.supplier_name,
      matchedCat?.supplierName
    ].find((cand) => isRealSupplierName(cand));

    const effectiveSupplierName = itemSupCand ? String(itemSupCand).trim() : 'Pending Assignment';
    const supplierKey = normalizeSupplierGroupKey(effectiveSupplierName);
    const hasValidSupplier = supplierKey !== '__unassigned__';

      const hasPartialBatchTracking = Boolean(
        isBatchParent &&
        (meta.has_partial_item_outcomes || (meta.item_outcomes && Object.keys(meta.item_outcomes).length > 0))
      );
      const itemOutcomeMeta = hasPartialBatchTracking
        ? resolveBatchItemOutcomeMeta(it, report, idx)
        : null;
      const itemClosedIndependently = Boolean(
        hasPartialBatchTracking && isBatchItemClosed(it, report, idx)
      );

      return {
      item: {
        ...it,
        _parentLineRef: parentLineRef,
        _itemKey: itemKey,
        _effectiveSupplierName: effectiveSupplierName,
        _itemClosedIndependently: itemClosedIndependently,
        _itemPickedUpAt: itemOutcomeMeta?.picked_up_at || null,
        _itemClosedAt: itemOutcomeMeta?.updated_at || null
      },
      parentLineRef,
      itemKey,
      supplierKey,
      effectiveSupplierName,
      hasValidSupplier
    };
  });

  const distinctRealSupplierKeys = new Set(
    enrichedItems.filter((x) => x.supplierKey !== '__unassigned__').map((x) => x.supplierKey)
  );
  const followUpSupKey = normalizeSupplierGroupKey(followUp.supplier_name || parentSupFallback);
  const singleSupplierMatchesFollowUp =
    !isBatchParent ||
    (distinctRealSupplierKeys.size <= 1 && (followUpSupKey === '__unassigned__' || distinctRealSupplierKeys.has(followUpSupKey)));

  const bucketOrder = [];
  const buckets = new Map();

  for (const entry of enrichedItems) {
    const { item, parentLineRef, itemKey, supplierKey, effectiveSupplierName, hasValidSupplier } = entry;
    if (!buckets.has(supplierKey)) {
      buckets.set(supplierKey, {
        supplierKey,
        supplierName: effectiveSupplierName,
        hasValidSupplier,
        isUnassignedBucket: supplierKey === '__unassigned__',
        isBatchSlice: isBatchParent,
        parentLineRefs: [],
        itemKeys: [],
        items: [],
        toEmailSet: new Set(),
        ccEmailSet: new Set(),
        explicitClear: false
      });
      bucketOrder.push(supplierKey);
    }

    const bucket = buckets.get(supplierKey);
    bucket.parentLineRefs.push(parentLineRef);
    bucket.itemKeys.push(itemKey);

    const itemEmailMeta =
      itemEmailsMap[itemKey] ||
      itemEmailsMap[`line_${parentLineRef}`] ||
      itemEmailsMap[String(parentLineRef)] ||
      null;
    const bySupEntry = supplierKey !== '__unassigned__' ? (bySupMap[supplierKey] || null) : null;
    const dirContact = hasValidSupplier ? lookupSupplierDirectoryContact(dirMap, effectiveSupplierName) : null;

    const itemCleared = Boolean(
      item.email_cleared ||
      itemEmailMeta?.email_cleared ||
      bySupEntry?.email_cleared ||
      (singleSupplierMatchesFollowUp && followUp.supplier_email_cleared)
    );

    const canInheritParentScalar =
      singleSupplierMatchesFollowUp &&
      (!hasValidSupplier || followUpSupKey === '__unassigned__' || followUpSupKey === supplierKey);

    const itemFollowUp = (item.ai_document_metadata?.follow_up && typeof item.ai_document_metadata.follow_up === 'object')
      ? item.ai_document_metadata.follow_up
      : {};

    const resolvedItemToRaw = itemCleared && !item.supplier_email_to && !itemEmailMeta?.supplier_email_to && !bySupEntry?.supplier_email_to
      ? ''
      : firstNonEmptyEmailString([
          item.supplier_email_to,
          itemFollowUp.supplier_email_to,
          itemEmailMeta?.supplier_email_to,
          bySupEntry?.supplier_email_to,
          canInheritParentScalar ? followUp.supplier_email_to : '',
          canInheritParentScalar ? pickup.supplier_email_to : '',
          dirContact ? dirContact.emailToList.join(', ') : ''
        ]);

    const resolvedItemCcRaw = itemCleared && !item.supplier_email_cc && !itemEmailMeta?.supplier_email_cc && !bySupEntry?.supplier_email_cc
      ? ''
      : firstNonEmptyEmailString([
          item.supplier_email_cc,
          itemFollowUp.supplier_email_cc,
          itemEmailMeta?.supplier_email_cc,
          bySupEntry?.supplier_email_cc,
          canInheritParentScalar ? followUp.supplier_email_cc : '',
          canInheritParentScalar ? pickup.supplier_email_cc : '',
          dirContact ? dirContact.emailCcList.join(', ') : ''
        ]);

    const itemToList = splitEmailStringOrList(resolvedItemToRaw);
    const itemCcList = splitEmailStringOrList(resolvedItemCcRaw).filter((e) => !itemToList.includes(e));

    itemToList.forEach((e) => bucket.toEmailSet.add(e));
    itemCcList.forEach((e) => bucket.ccEmailSet.add(e));
    if (itemCleared) bucket.explicitClear = true;

    bucket.items.push({
      ...item,
      supplier_name: hasValidSupplier ? effectiveSupplierName : (item.supplier_name || 'Pending Assignment'),
      supplier_email_to: itemToList.join(', '),
      supplier_email_cc: itemCcList.join(', ')
    });
  }

  const rawStatusLower = String(report?.status || '').toLowerCase();
  const isClosedParentStatus = [
    'picked_up',
    'picked_up_by_supplier',
    'buffer_replacement_dispatched',
    'buffer_dispatched',
    'restocked',
    'scrapped',
    'disposed',
    'rejected',
    'resolved',
    'closed'
  ].includes(rawStatusLower);
  const parentIsExplicitlyOpen =
    !isClosedParentStatus &&
    !followUp.case_closed_at &&
    !followUp.picked_up_at &&
    !followUp.auto_disposed_at &&
    !pickup.picked_up_at;

  return bucketOrder.map((key) => {
    const b = buckets.get(key);
    const toEmails = Array.from(b.toEmailSet);
    const ccEmails = Array.from(b.ccEmailSet).filter((e) => !toEmails.includes(e));
    const rawSupMeta = (b.supplierKey !== '__unassigned__' ? bySupMap[b.supplierKey] : bySupMap.__unassigned__) || null;
    // In a single-supplier RMA (non-mixed), parent follow_up state is authoritative when explicitly reopened/reset.
    let supplierFollowUpMeta = rawSupMeta;
    if (bucketOrder.length === 1 && parentIsExplicitlyOpen && rawSupMeta && typeof rawSupMeta === 'object') {
      const sanitizedMeta = { ...rawSupMeta };
      delete sanitizedMeta.enabled;
      delete sanitizedMeta.manually_disabled;
      delete sanitizedMeta.picked_up_at;
      delete sanitizedMeta.case_closed_at;
      delete sanitizedMeta.case_status;
      delete sanitizedMeta.auto_disposed_at;
      delete sanitizedMeta.close_reason;
      delete sanitizedMeta.closed_by;
      supplierFollowUpMeta = sanitizedMeta;
    }

    const openBucketItems = b.items.filter((it) => !it._itemClosedIndependently);
    const closedBucketItems = b.items.filter((it) => it._itemClosedIndependently);
    const allBucketItemsIndividuallyClosed = b.items.length > 0 && openBucketItems.length === 0 && closedBucketItems.length > 0;
    const effectiveBucketItems = openBucketItems.length > 0 ? openBucketItems : b.items;
    if (allBucketItemsIndividuallyClosed) {
      const latestPickedAt = closedBucketItems.map((it) => it._itemPickedUpAt).filter(Boolean).sort().pop() || null;
      const latestClosedAt = closedBucketItems.map((it) => it._itemClosedAt).filter(Boolean).sort().pop() || latestPickedAt || new Date().toISOString();
      supplierFollowUpMeta = {
        ...(supplierFollowUpMeta && typeof supplierFollowUpMeta === 'object' ? supplierFollowUpMeta : {}),
        enabled: false,
        ...(latestPickedAt ? { picked_up_at: latestPickedAt } : {}),
        case_closed_at: supplierFollowUpMeta?.case_closed_at || latestClosedAt,
        case_status: supplierFollowUpMeta?.case_status || 'picked_up_closed'
      };
    }

    const groupObj = {
      supplierKey: b.supplierKey,
      supplierName: b.supplierName,
      hasValidSupplier: b.hasValidSupplier,
      isUnassignedBucket: b.isUnassignedBucket,
      isBatchSlice: b.isBatchSlice,
      parentLineRefs: effectiveBucketItems.map((it) => it._parentLineRef),
      itemKeys: effectiveBucketItems.map((it) => it._itemKey),
      items: effectiveBucketItems,
      totalQuantity: sumManifestQuantity(effectiveBucketItems, 1),
      toEmails,
      ccEmails,
      supplierEmailTo: toEmails.join(', '),
      supplierEmailCc: ccEmails.join(', '),
      internalOnly: toEmails.length === 0,
      supplierFollowUpMeta
    };

    const scopedReport = buildScopedReportFromGroup(report, groupObj);
    const groupWorkflow = computeFourStepWorkflow(scopedReport, catalogProducts, {
      ...options,
      directory: dirMap,
      supplierName: groupObj.supplierName,
      supplierEmailTo: groupObj.supplierEmailTo,
      supplierEmailCc: groupObj.supplierEmailCc,
      emailCleared: b.explicitClear
    });

    if (areAllGroupItemsLocallyClosed(groupObj.items) && !groupWorkflow.isClosed) {
      groupWorkflow.isClosed = true;
      groupWorkflow.isCountdownActive = false;
      groupWorkflow.step4 = {
        ...groupWorkflow.step4,
        done: true,
        reason: 'Items Resolved',
        dateDisplay: groupWorkflow.step4.dateDisplay === 'Open' ? 'Case Closed' : groupWorkflow.step4.dateDisplay
      };
    }

    return {
      ...groupObj,
      workflow: groupWorkflow
    };
  });
}

/**
 * Computes the complete 4-Step Workflow & 10-Calendar-Day SLA state for an RMA report.
 */
export function computeFourStepWorkflow(report, catalogProducts = [], options = {}) {
  const nowDate = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const stream = report?.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
  const isSupplierStream = stream === 'supplier_outbound';
  const party = resolveReportPartyAndEmails(report, catalogProducts, options);
  const { meta, pickupMeta, followUpMeta } = party;

  const statusLower = String(report?.status || '').toLowerCase().trim();
  const workflowRes = String(meta.workflow_resolution || '').toLowerCase().trim();
  const dispLower = String(meta.simple_rtv_disposition || pickupMeta.disposition || report?.disposition || '').toLowerCase().trim();
  const outcome = formatFourChoiceOutcome(report);

  const pickedUpAtIso =
    pickupMeta.picked_up_at ||
    followUpMeta.picked_up_at ||
    (['picked_up', 'picked_up_by_supplier', 'buffer_replacement_dispatched', 'buffer_dispatched'].includes(statusLower)
      ? (pickupMeta.updated_at || meta.simple_rtv_updated_at || report?.updated_at || null)
      : null);

  const autoDisposedAtIso =
    followUpMeta.auto_disposed_at ||
    (followUpMeta.case_status === 'auto_disposed_after_10_days'
      ? followUpMeta.case_closed_at
      : null);

  const isAutoDisposed = Boolean(followUpMeta.auto_disposed_at) || followUpMeta.case_status === 'auto_disposed_after_10_days';
  const isAutoClosed = followUpMeta.case_status === 'auto_closed_10_days' || isAutoDisposed;

  const isRestocked = workflowRes === 'restocked' || statusLower === 'restocked';
  const isScrapped =
    isAutoDisposed ||
    workflowRes === 'scrapped_no_reorder' ||
    workflowRes === 'scrapped_reorder' ||
    workflowRes === 'scrapped' ||
    statusLower === 'scrapped' ||
    statusLower === 'disposed' ||
    dispLower.includes('scrap') ||
    dispLower.includes('dispose');
  const isCreditMemoIssued =
    statusLower === 'credit_memo_issued' ||
    Boolean(report?.credit_memo_number || report?.credit_memo_no);
  const isRejected = statusLower === 'rejected' || dispLower.includes('8- rejected');

  const caseClosedAtIso =
    followUpMeta.case_closed_at ||
    pickedUpAtIso ||
    ((isRestocked || isScrapped || isRejected || statusLower === 'resolved' || statusLower === 'closed' || (stream === 'customer_inbound' && isCreditMemoIssued && !followUpMeta.updated_at))
      ? (meta.resolved_at || meta.simple_rtv_updated_at || report?.inspected_at || report?.updated_at || null)
      : null);

  const isPickedUp = Boolean(pickedUpAtIso) || outcome.isPickedUp;
  const isClosed = Boolean(
    caseClosedAtIso ||
    isPickedUp ||
    isRestocked ||
    isScrapped ||
    isRejected ||
    statusLower === 'resolved' ||
    statusLower === 'closed'
  );

  const defaultCustomerEnabled =
    options.customerFollowUpDefaultEnabled !== undefined
      ? Boolean(options.customerFollowUpDefaultEnabled)
      : Boolean(DEFAULT_FOLLOWUP_CONFIG.customerFollowUpDefaultEnabled);

  const wasExplicitlyDisabled = Boolean(
    followUpMeta.manually_disabled === true ||
    (followUpMeta.enabled === false && (
      followUpMeta.updated_at ||
      followUpMeta.case_closed_at ||
      followUpMeta.auto_disposed_at
    ))
  );

  let followUpEnabled = true;
  if (wasExplicitlyDisabled) {
    followUpEnabled = false;
  } else if (followUpMeta.enabled === true) {
    followUpEnabled = true;
  } else if (isSupplierStream) {
    followUpEnabled = true;
  } else {
    followUpEnabled = defaultCustomerEnabled;
  }

  const reportDateIso = report?.created_at || followUpMeta.started_at || meta.simple_rtv_updated_at || report?.updated_at || nowDate.toISOString();
  const startedAtIso =
    followUpMeta.started_at ||
    report?.created_at ||
    meta.simple_rtv_updated_at ||
    report?.updated_at ||
    nowDate.toISOString();

  // STRICT LIVE ISOLATION: Accelerated seconds/minutes interval ONLY activates if BOTH:
  // (1) isTestRecord(report) === true, AND (2) testStepIntervalSeconds > 0.
  // Live Production RMAs unconditionally stay on Asia/Manila 1-calendar-day logic.
  const isReportTest = isTestRecord(report);
  const rawStepOpt = options.testStepIntervalSeconds !== undefined
    ? options.testStepIntervalSeconds
    : (options.followUpConfig?.testStepIntervalSeconds !== undefined
        ? options.followUpConfig.testStepIntervalSeconds
        : (isReportTest && Number(followUpMeta.last_sent_sim_interval_sec || 0) > 0
            ? Number(followUpMeta.last_sent_sim_interval_sec)
            : 0));
  const requestedStepSeconds = normalizeTestStepIntervalSeconds(rawStepOpt);
  const testStepIntervalSeconds = isReportTest && requestedStepSeconds > 0 ? requestedStepSeconds : 0;
  const isAcceleratedTestSla = testStepIntervalSeconds > 0;

  const parsedStartMs = new Date(startedAtIso).getTime();
  const startedMs = Number.isNaN(parsedStartMs) ? nowDate.getTime() : parsedStartMs;
  const elapsedSeconds = isAcceleratedTestSla
    ? Math.max(0, Math.floor((nowDate.getTime() - startedMs) / 1000))
    : 0;

  const calendarDay = isAcceleratedTestSla
    ? Math.floor(elapsedSeconds / testStepIntervalSeconds)
    : diffManilaCalendarDays(startedAtIso, nowDate);
  const isCountdownActive = !isClosed && followUpEnabled;
  const isExpiredAfter10Days = isCountdownActive && calendarDay > FOLLOW_UP_MAX_DAYS;
  const todayManila = getManilaDateYmd(nowDate);
  const lastSentPhtDate = String(followUpMeta.last_sent_pht_date || '').trim() || null;

  const lastSentSimDay =
    followUpMeta.last_sent_sim_day !== undefined && followUpMeta.last_sent_sim_day !== null
      ? Number(followUpMeta.last_sent_sim_day)
      : null;
  const lastSentSimInterval = Number(followUpMeta.last_sent_sim_interval_sec || 0);
  const sameSimConfig = isAcceleratedTestSla && lastSentSimDay !== null && lastSentSimInterval === testStepIntervalSeconds;

  const alreadySentToday = isAcceleratedTestSla
    ? (sameSimConfig && lastSentSimDay >= calendarDay)
    : (lastSentPhtDate === todayManila);
  const sentCount = Number(followUpMeta.sent_count || 0);

  const nextStepInSeconds = isAcceleratedTestSla && isCountdownActive && !isExpiredAfter10Days
    ? Math.max(0, (calendarDay + 1) * testStepIntervalSeconds - elapsedSeconds)
    : 0;
  const autoDisposeInSeconds = isAcceleratedTestSla && isCountdownActive
    ? Math.max(0, (FOLLOW_UP_MAX_DAYS + 1) * testStepIntervalSeconds - elapsedSeconds)
    : 0;

  // Build Day 0..Day 10 timeline matrix anchored on Manila calendar dates (or exact simulated step timestamps for Test Sandbox)
  const day0Ymd = getManilaDateYmd(reportDateIso) || getManilaDateYmd(startedAtIso);
  const dispatchedPhtDates = new Set();
  const dispatchedDays = new Set();
  if (!isAcceleratedTestSla) {
    if (lastSentPhtDate) dispatchedPhtDates.add(lastSentPhtDate);
    if (followUpMeta.last_sent_day !== undefined && followUpMeta.last_sent_day !== null) {
      dispatchedDays.add(Number(followUpMeta.last_sent_day));
    }
    if (Array.isArray(report?.audit_trail)) {
      report.audit_trail.forEach((entry) => {
        if (entry?.action === 'FOLLOWUP_EMAIL_SENT' && entry?.timestamp) {
          const y = getManilaDateYmd(entry.timestamp);
          if (y) dispatchedPhtDates.add(y);
        }
      });
    }
  } else {
    if (Array.isArray(followUpMeta.sent_sim_days)) {
      followUpMeta.sent_sim_days.forEach((d) => {
        const num = Number(d);
        if (!Number.isNaN(num)) dispatchedDays.add(num);
      });
    }
    if (sameSimConfig && lastSentSimDay !== null) {
      dispatchedDays.add(lastSentSimDay);
    }
  }

  const parsedPickedUpMs = pickedUpAtIso ? new Date(pickedUpAtIso).getTime() : NaN;
  const pickedUpDayIdx = pickedUpAtIso
    ? (isAcceleratedTestSla
        ? (!Number.isNaN(parsedPickedUpMs)
            ? Math.max(0, Math.floor((parsedPickedUpMs - startedMs) / (testStepIntervalSeconds * 1000)))
            : null)
        : (day0Ymd ? diffManilaCalendarDays(`${day0Ymd}T00:00:00+08:00`, pickedUpAtIso) : null))
    : null;
  const pickedUpDisplayHm = pickedUpAtIso ? formatMonthDayYearHm(pickedUpAtIso) : '';

  const effectiveCloseIso = caseClosedAtIso || (isClosed ? (meta.resolved_at || report?.updated_at || nowDate.toISOString()) : null);
  const parsedClosedMs = effectiveCloseIso ? new Date(effectiveCloseIso).getTime() : NaN;
  const closedDayIdx = isClosed && effectiveCloseIso
    ? (isAcceleratedTestSla
        ? (!Number.isNaN(parsedClosedMs)
            ? Math.max(0, Math.floor((parsedClosedMs - startedMs) / (testStepIntervalSeconds * 1000)))
            : null)
        : (day0Ymd ? diffManilaCalendarDays(`${day0Ymd}T00:00:00+08:00`, effectiveCloseIso) : null))
    : null;
  const closedDisplayHm = effectiveCloseIso ? formatMonthDayYearHm(effectiveCloseIso) : '';
  const nonPickupCloseLabel = isRestocked
    ? 'Restocked'
    : isScrapped
      ? 'Scrapped / Disposed'
      : isRejected
        ? 'Claim Rejected'
        : isCreditMemoIssued
          ? 'Credit Memo Issued'
          : 'Case Closed';

  const currentDayFromReport = isAcceleratedTestSla
    ? calendarDay
    : (day0Ymd ? diffManilaCalendarDays(`${day0Ymd}T00:00:00+08:00`, nowDate) : calendarDay);
  const exceededAfter10 = !isPickedUp && (isAutoDisposed || (!isClosed && calendarDay > FOLLOW_UP_MAX_DAYS));

  const timelineDays = [];
  if (day0Ymd) {
    const day0DateMdy = formatMonthDayYear(startedMs) || formatMonthDayYear(day0Ymd) || day0Ymd;
    const day0Display = isAcceleratedTestSla
      ? `${day0DateMdy} ${formatManilaTimeHms(startedMs)} (+0s)`
      : (formatMonthDayYearHm(reportDateIso) || day0DateMdy);
    const closedOnDay0NonPickup = !pickedUpAtIso && isClosed && !exceededAfter10 && closedDayIdx === 0;
    timelineDays.push({
      day: 0,
      dateYmd: day0Ymd,
      dateLabel: day0Display,
      statusText: pickedUpAtIso && pickedUpDayIdx === 0
        ? `Yes — Picked up on ${pickedUpDisplayHm} (Day 0)`
        : closedOnDay0NonPickup
          ? `Closed — ${nonPickupCloseLabel} on ${closedDisplayHm} (Day 0)`
          : `Report Logged (${day0Display})`,
      state: pickedUpAtIso && pickedUpDayIdx === 0
        ? 'picked_up'
        : closedOnDay0NonPickup
          ? (isScrapped ? 'expired' : 'picked_up')
          : 'reported'
    });

    for (let d = 1; d <= FOLLOW_UP_MAX_DAYS; d++) {
      const simStepMs = startedMs + d * testStepIntervalSeconds * 1000;
      const dYmd = isAcceleratedTestSla ? getManilaDateYmd(simStepMs) : addManilaCalendarDaysYmd(day0Ymd, d);
      const dDateMdy = isAcceleratedTestSla
        ? (formatMonthDayYear(simStepMs) || dYmd)
        : (formatMonthDayYear(`${dYmd}T12:00:00+08:00`) || dYmd);
      const dDateLabel = isAcceleratedTestSla
        ? `${dDateMdy} ${formatManilaTimeHms(simStepMs)} (+${formatDurationCompact(d * testStepIntervalSeconds)})`
        : dDateMdy;
      const wasPickedUpOnDay = Boolean(pickedUpAtIso) && pickedUpDayIdx === d;
      const wasPickedUpEarlier = Boolean(pickedUpAtIso) && pickedUpDayIdx !== null && pickedUpDayIdx < d;
      const wasPickedUpLater = Boolean(pickedUpAtIso) && pickedUpDayIdx !== null && pickedUpDayIdx > d;
      const wasClosedNonPickupOnDay = !pickedUpAtIso && isClosed && !exceededAfter10 && closedDayIdx === d;
      const wasClosedNonPickupLater = !pickedUpAtIso && isClosed && !exceededAfter10 && closedDayIdx !== null && closedDayIdx > d;
      const wasDispatched = isAcceleratedTestSla
        ? dispatchedDays.has(d)
        : (dispatchedPhtDates.has(dYmd) || dispatchedDays.has(d));

      let statusText = 'Upcoming';
      let state = 'upcoming';

      if (wasPickedUpOnDay) {
        statusText = `Yes — Picked up on ${pickedUpDisplayHm} (Day ${d})`;
        state = 'picked_up';
      } else if (wasPickedUpEarlier) {
        statusText = `Halted — Picked up on ${pickedUpDisplayHm} (Day ${pickedUpDayIdx})`;
        state = 'halted';
      } else if (wasPickedUpLater) {
        statusText = wasDispatched
          ? (isAcceleratedTestSla ? 'No — Simulated follow-up dispatched' : 'No — Daily follow-up dispatched')
          : 'No — Not picked up yet';
        state = wasDispatched ? 'dispatched' : 'past';
      } else if (exceededAfter10) {
        if (d === FOLLOW_UP_MAX_DAYS) {
          const dispTimeSuffix = autoDisposedAtIso ? ` (${formatMonthDayYearHm(autoDisposedAtIso)})` : '';
          statusText = `Exceeded Day 10 — Auto-Scrapped & Case Closed${dispTimeSuffix}`;
          state = 'expired';
        } else {
          statusText = wasDispatched
            ? (isAcceleratedTestSla ? 'No — Simulated follow-up dispatched' : 'No — Daily follow-up dispatched')
            : 'No — Not picked up';
          state = 'past';
        }
      } else if (wasClosedNonPickupOnDay) {
        statusText = `Closed — ${nonPickupCloseLabel} on ${closedDisplayHm} (Day ${d})`;
        state = isScrapped ? 'expired' : 'picked_up';
      } else if (wasClosedNonPickupLater) {
        statusText = wasDispatched
          ? (isAcceleratedTestSla ? 'No — Simulated follow-up dispatched' : 'No — Daily follow-up dispatched')
          : 'No — Not picked up';
        state = wasDispatched ? 'dispatched' : 'past';
      } else if (isClosed) {
        statusText = `Halted — Case closed (${formatMonthDayYearHm(caseClosedAtIso || nowDate)})`;
        state = 'halted';
      } else if (d <= currentDayFromReport) {
        if (wasDispatched) {
          statusText = isAcceleratedTestSla ? 'No — Simulated follow-up dispatched' : 'No — Daily follow-up dispatched';
          state = 'dispatched';
        } else {
          statusText = 'No — Waiting for pickup';
          state = 'waiting';
        }
      }

      timelineDays.push({
        day: d,
        dateYmd: dYmd,
        dateLabel: dDateLabel,
        statusText,
        state
      });
    }
  }

  const step1 = {
    key: 'report_date',
    label: 'Step 1 – RMA Filed',
    dateIso: reportDateIso,
    dateYmd: formatDateYmd(reportDateIso),
    dateDisplay: formatMonthDayYearHm(reportDateIso) || 'N/A',
    done: true
  };

  const simSpeedTag = isAcceleratedTestSla ? ` (${formatDurationCompact(testStepIntervalSeconds)}/day)` : '';
  const step2Text = isClosed
    ? (isAutoDisposed ? 'Exceeded Day 10 — Auto-Scrapped' : isPickedUp ? 'Completed (Picked Up)' : 'Closed')
    : !followUpEnabled
      ? (isSupplierStream && !party.hasValidSupplier ? 'Waiting Supplier Info' : 'Waiting Pickup Tracking')
      : calendarDay > FOLLOW_UP_MAX_DAYS
        ? `Exceeded Day 10 (Day ${calendarDay})${simSpeedTag}`
        : `Day ${calendarDay} of ${FOLLOW_UP_MAX_DAYS}${simSpeedTag}`;

  const step2 = {
    key: 'waiting_pickup',
    label: isSupplierStream ? 'Step 2 – Approval (Waiting for Supplier Pickup)' : 'Step 2 – Approval (Waiting for Handover)',
    calendarDay,
    maxDays: FOLLOW_UP_MAX_DAYS,
    status: isClosed ? 'completed' : isExpiredAfter10Days ? 'expired' : (isCountdownActive ? 'active' : 'paused'),
    text: step2Text,
    exceededAfter10,
    timelineDays,
    lastSentPhtDate,
    lastSentSimDay,
    sentCount,
    isAcceleratedTestSla,
    testStepIntervalSeconds,
    elapsedSeconds,
    nextStepInSeconds,
    autoDisposeInSeconds,
    done: isClosed
  };

  const step3DateDisplay = pickedUpAtIso
    ? `Picked up on ${pickedUpDisplayHm}`
    : (isAutoDisposed || isAutoClosed || isExpiredAfter10Days
        ? 'Not Picked Up (Auto-Scrapped after Day 10)'
        : 'Pending Pickup');

  const step3 = {
    key: 'pickup_date',
    label: 'Step 3 – Health Hazard, Finished Picked Up',
    dateIso: pickedUpAtIso,
    dateYmd: pickedUpAtIso ? formatDateYmd(pickedUpAtIso) : '',
    dateDisplay: step3DateDisplay,
    done: Boolean(pickedUpAtIso)
  };

  const step4Reason = isAutoDisposed
    ? 'Auto-Scrapped (>10 Days)'
    : followUpMeta.case_status === 'auto_closed_10_days'
      ? 'Auto-Closed (>10 Days)'
      : isPickedUp
        ? 'Picked Up — Case Closed'
        : isRestocked
          ? 'Restocked'
          : isScrapped
            ? 'Scrapped / Disposed'
            : isCreditMemoIssued
              ? 'Credit Memo Issued'
              : isClosed
                ? 'Case Closed'
                : 'Open';

  const step4Display = isClosed
    ? `Case Closed (${formatMonthDayYearHm(caseClosedAtIso || nowDate)})`
    : 'Open';

  const step4 = {
    key: 'case_close',
    label: 'Step 4 – RMA Closed',
    dateIso: caseClosedAtIso,
    dateYmd: caseClosedAtIso ? formatDateYmd(caseClosedAtIso) : '',
    dateDisplay: step4Display,
    reason: step4Reason,
    done: isClosed
  };

  const activeStepNumber = isClosed ? 4 : isPickedUp ? 3 : 2;
  const stepSummary = isClosed
    ? `Step 4 – ${step4Reason}`
    : isCountdownActive
      ? (calendarDay > FOLLOW_UP_MAX_DAYS
          ? `Step 2 – Exceeded Day 10 (Day ${calendarDay})`
          : `Step 2 – Waiting (Day ${calendarDay} of 10)`)
      : (isSupplierStream && !party.hasValidSupplier
          ? 'Step 2 – Waiting Supplier Info'
          : 'Step 2 – Intake / Triage');

  return {
    stream,
    isSupplierStream,
    isAcceleratedTestSla,
    testStepIntervalSeconds,
    elapsedSeconds,
    nextStepInSeconds,
    autoDisposeInSeconds,
    party,
    startedAtIso,
    startedAtYmd: formatDateYmd(startedAtIso),
    startedAtDisplay: formatMonthDayYearHm(startedAtIso),
    calendarDay,
    maxDays: FOLLOW_UP_MAX_DAYS,
    followUpEnabled,
    isCountdownActive,
    isClosed,
    isPickedUp,
    isScrapped,
    isRestocked,
    isAutoDisposed,
    isAutoClosed,
    isCreditMemoIssued,
    isRejected,
    isExpiredAfter10Days,
    lastSentPhtDate,
    lastSentSimDay,
    alreadySentToday,
    sentCount,
    pickedUpAtIso,
    pickedUpAtYmd: step3.dateYmd,
    caseClosedAtIso,
    caseClosedAtYmd: step4.dateYmd,
    activeStepNumber,
    stepSummary,
    timelineDays,
    step1,
    step2,
    step3,
    step4,
    outcome
  };
}

/**
 * Resolves a human-readable status label (zero raw DB snake_case strings)
 * for Supplier Claims, Customer Hub, and Excel exports.
 */
export function getCleanHumanWorkflowStatus(report, catalogProducts = [], options = {}) {
  const wf = computeFourStepWorkflow(report, catalogProducts, options);
  const statusLower = String(report?.status || '').toLowerCase().trim();
  const skuAssigned = hasAssignedSku(report, catalogProducts);

  if (wf.isAutoDisposed) {
    return {
      label: 'Auto-Disposed (>10 Days)',
      badgeColor: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700',
      workflow: wf
    };
  }
  if (wf.isAutoClosed) {
    return {
      label: 'Auto-Closed (>10 Days)',
      badgeColor: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700',
      workflow: wf
    };
  }
  if (wf.isPickedUp) {
    return {
      label: wf.outcome.formType === 'replacement' ? 'Picked Up (Replaced) — Case Closed' : 'Picked Up — Case Closed',
      badgeColor: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700',
      workflow: wf
    };
  }
  if (wf.isCreditMemoIssued) {
    return {
      label: 'Credit Memo Issued',
      badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700',
      workflow: wf
    };
  }
  if (wf.isRestocked) {
    return {
      label: 'Restocked to Good Stock',
      badgeColor: 'bg-teal-50 text-teal-800 border-teal-300 dark:bg-teal-950/70 dark:text-teal-300 dark:border-teal-700',
      workflow: wf
    };
  }
  if (wf.isScrapped) {
    const resolvedStage = formatLifecycleStage(report?.status, report);
    return {
      label: resolvedStage?.label || 'Scrapped / Disposed',
      badgeColor: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700',
      workflow: wf
    };
  }
  if (wf.isRejected) {
    return {
      label: 'Claim Rejected',
      badgeColor: 'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      workflow: wf
    };
  }
  if (wf.isExpiredAfter10Days) {
    return {
      label: `10-Day Window Expired (Day ${wf.calendarDay})`,
      badgeColor: 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/80 dark:text-rose-200 dark:border-rose-700',
      workflow: wf
    };
  }
  if (wf.isCountdownActive) {
    return {
      label: wf.isSupplierStream
        ? `Waiting Pickup (Day ${wf.calendarDay} of 10)`
        : `Waiting Handover (Day ${wf.calendarDay} of 10)`,
      badgeColor: wf.calendarDay >= 8
        ? 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700'
        : 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700',
      workflow: wf
    };
  }
  if (!skuAssigned || statusLower === 'pending_admin_details') {
    return {
      label: 'Awaiting SKU',
      badgeColor: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/70 dark:text-orange-300 dark:border-orange-800',
      workflow: wf
    };
  }
  if (wf.isSupplierStream && !wf.party.hasValidSupplier) {
    return {
      label: 'Needs Supplier & Email',
      badgeColor: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700',
      workflow: wf
    };
  }
  if (wf.outcome.hasDecision) {
    return {
      label: wf.outcome.shortStatus,
      badgeColor: wf.outcome.badgeColor,
      workflow: wf
    };
  }
  const fallbackStage = formatLifecycleStage(report?.status, report);
  return {
    label: fallbackStage?.label || 'Pending Triage',
    badgeColor: fallbackStage?.color || 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    workflow: wf
  };
}

export function formatPrefixedRmaTag(rmaNumber = '', prefix = 'RMA') {
  const raw = String(rmaNumber || 'RMA-PENDING').trim();
  const normalizedPrefix = String(prefix || 'RMA').trim().toUpperCase() === 'RMASTATUS' ? 'RMASTATUS' : 'RMA';
  if (normalizedPrefix === 'RMASTATUS') {
    if (/^RMASTATUS-/i.test(raw)) return raw;
    if (/^RMA-/i.test(raw)) return raw.replace(/^RMA-/i, 'RMASTATUS-');
    return `RMASTATUS-${raw}`;
  }
  return raw;
}

export function resolvePrimaryProductName(report, fallbackLabel = 'RMA Item') {
  const items = Array.isArray(report?.items) ? report.items : [];
  const firstNamed = items.find((it) => String(it?.name || it?.product_name || '').trim())?.name
    || items.find((it) => String(it?.product_name || '').trim())?.product_name
    || report?.name
    || report?.product_name
    || report?.barcode
    || fallbackLabel;
  const cleanName = String(firstNamed || fallbackLabel).trim().replace(/\s+/g, ' ');
  return items.length > 1 ? `${cleanName} (+${items.length - 1} more)` : cleanName;
}

export function buildFollowUpEmailStatusLine({ report, calendarDay, now = new Date() }) {
  const monthDayYr = formatMonthDayYear(now);
  const clampedDay = Math.max(1, Math.min(FOLLOW_UP_MAX_DAYS, Number(calendarDay || 1)));
  const isSupplier = report?.rma_type === 'supplier_outbound';
  const rawDay = Number(calendarDay || 1);
  const actionPhrase = isSupplier ? 'Waiting for Supplier Pickup' : 'Waiting for Customer Handover';
  if (rawDay > FOLLOW_UP_MAX_DAYS) {
    return `${monthDayYr} - Day ${rawDay} of ${FOLLOW_UP_MAX_DAYS} ${actionPhrase} (SLA Window Exceeded)`;
  }
  return `${monthDayYr} - Day ${clampedDay} of ${FOLLOW_UP_MAX_DAYS} ${actionPhrase}`;
}

export function buildFollowUpEmailSubject({ report, supplierName, prefix = 'RMA', isTestMode = false }) {
  const rmaNumber = report?.rma_number || report?.rmaNumber || supplierName || 'RMA-PENDING';
  const taggedRma = formatPrefixedRmaTag(rmaNumber, prefix);
  return formatTestEmailSubject(taggedRma, isTestMode);
}

/**
 * Shared Incident-style email layout (white card on light-gray canvas, greeting,
 * left-blue-bordered callout box, itemized details, closing note, and official notice footer).
 */
export function renderIncidentEmailShell({
  testBannerHtml = '',
  internalNoticeHtml = '',
  greeting = 'Hello,',
  introHtml = '',
  calloutHtml = '',
  attachmentHtml = '',
  itemsHtml = '',
  extraHtml = '',
  closingHtml = '',
  footerNote = 'This is an official system-generated notice. Keep it for your records.'
} = {}) {
  return `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
      <div style="max-width: 660px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; padding: 28px 30px;">
        ${testBannerHtml}
        ${internalNoticeHtml}
        <p style="margin: 0 0 12px; font-size: 14px; color: #1e293b;">${greeting}</p>
        ${introHtml ? `<div style="font-size: 13.5px; line-height: 1.55; color: #334155; margin-bottom: 16px;">${introHtml}</div>` : ''}
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-left: 3px solid #2563eb; border-radius: 8px; padding: 16px 18px; margin: 16px 0; font-size: 13px; line-height: 1.55; color: #1e293b;">
          ${calloutHtml}
        </div>
        ${attachmentHtml}
        ${itemsHtml}
        ${extraHtml}
        ${closingHtml ? `<div style="margin-top: 18px; font-size: 13.5px; line-height: 1.55; color: #334155;">${closingHtml}</div>` : ''}
        <div style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b;">
          ${footerNote}
        </div>
      </div>
    </body>
    </html>
  `;
}

export function renderIncidentWorkflowBulletsHtml(wf) {
  const step1Ymd = wf?.step1?.dateYmd || getManilaDateYmd(wf?.startedAtIso || new Date());
  const step1DateLabel = formatMonthDayYear(step1Ymd) || wf?.step1?.dateDisplay || 'N/A';
  const step2StartYmd = addManilaCalendarDaysYmd(step1Ymd, 1);
  const step2EndYmd = addManilaCalendarDaysYmd(step1Ymd, FOLLOW_UP_MAX_DAYS);
  const step2Range = step2StartYmd && step2EndYmd
    ? `${formatMonthDayYear(step2StartYmd)} to ${formatMonthDayYear(step2EndYmd)}`
    : '';
  const step2Suffix = wf?.step2?.text ? ` — ${wf.step2.text}` : '';
  const step3Label = wf?.step3?.dateDisplay || 'Pending Pickup';
  const step4Label = wf?.step4?.dateDisplay || 'Open';

  return `
    <div style="border-top: 1px solid #e2e8f0; margin: 14px 0 0; padding-top: 12px;">
      <div style="font-weight: 700; color: #0f172a; margin-bottom: 4px;">Workflow</div>
      <div style="font-size: 12.5px; color: #334155; margin-bottom: 8px;">
        Each succeeding step may begin earlier if the maximum allotted number of days for the current step is not fully utilized.
      </div>
      <ul style="margin: 0; padding-left: 18px; font-size: 12.5px; color: #1e293b; line-height: 1.6;">
        <li><strong>Step 1 – RMA Filed</strong> ${escapeHtml(step1DateLabel)}</li>
        <li><strong>Step 2 – Approval</strong> ${escapeHtml(step2Range)}${escapeHtml(step2Suffix)}</li>
        <li><strong>Step 3 – Health Hazard, Finished Picked Up</strong> ${escapeHtml(step3Label)}</li>
        <li><strong>Step 4 – RMA Closed</strong> ${escapeHtml(step4Label)}</li>
      </ul>
    </div>
  `;
}

export function renderWorkflowStepsHtml(wf) {
  const step2ModeNote = wf.isAcceleratedTestSla
    ? `Simulated Day ${Math.min(wf.calendarDay, wf.maxDays)} of ${wf.maxDays} (${formatDurationCompact(wf.testStepIntervalSeconds)}/day • Asia/Manila)`
    : `Day ${Math.min(wf.calendarDay, wf.maxDays)} of ${wf.maxDays} Calendar Days (Asia/Manila)`;
  const rows = [
    { step: wf.step1.label || 'Step 1 – RMA Filed', status: wf.step1.dateDisplay, detail: `Date Format: MMM DD, YYYY • ISO: ${wf.step1.dateYmd || 'N/A'}` },
    { step: `${wf.step2.label || 'Step 2 – Approval (Waiting for Supplier Pickup)'} (10 Calendar Days Max)`, status: wf.step2.text, detail: step2ModeNote },
    { step: wf.step3.label || 'Step 3 – Health Hazard, Finished Picked Up', status: wf.step3.dateDisplay, detail: wf.step3.dateYmd ? `Date Format: MMM DD, YYYY • ISO: ${wf.step3.dateYmd}` : 'Did the RMA get picked up yet?' },
    { step: wf.step4.label || 'Step 4 – RMA Closed', status: wf.step4.dateDisplay, detail: wf.step4.reason }
  ];

  const days = Array.isArray(wf.timelineDays) ? wf.timelineDays : [];

  return `
    <table style="width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px;">
      <thead>
        <tr>
          <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase;">4-Step Workflow Stage</th>
          <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase;">Status / Date &amp; Time (MMM DD, YYYY)</th>
          <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase;">Details</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #0f172a;">${escapeHtml(r.step)}</td>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 800; color: #1e3a8a; font-family: monospace;">${escapeHtml(r.status)}</td>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #475569;">${escapeHtml(r.detail)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    ${days.length > 0 ? `
    <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #475569; margin: 14px 0 6px;">Step 2 Daily Pickup Tracker — Day 0 to Day 10 (Format: MMM DD, YYYY • Asia/Manila)</div>
    <table style="width: 100%; border-collapse: collapse; font-size: 11px; border: 1px solid #e2e8f0;">
      <thead>
        <tr>
          <th style="background: #f1f5f9; color: #334155; text-align: left; padding: 6px 8px; border-bottom: 1px solid #cbd5e1;">Day &amp; Manila Date (MMM DD, YYYY)</th>
          <th style="background: #f1f5f9; color: #334155; text-align: left; padding: 6px 8px; border-bottom: 1px solid #cbd5e1;">Did the RMA get picked up?</th>
        </tr>
      </thead>
      <tbody>
        ${days.map((d) => {
          const badgeColor = d.state === 'picked_up'
            ? '#065f46'
            : d.state === 'expired'
              ? '#9f1239'
              : d.state === 'dispatched'
                ? '#3730a3'
                : d.state === 'waiting' || d.state === 'past'
                  ? '#92400e'
                  : '#64748b';
          return `
            <tr>
              <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-weight: 700; color: #0f172a;">
                ${escapeHtml(d.day === 0 ? `Day 0 (Report Date): ${d.dateLabel}` : `Day ${d.day} (${d.dateLabel})`)}
              </td>
              <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: ${badgeColor};">
                ${escapeHtml(d.statusText)}
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>` : ''}
  `;
}

function renderItemsAndPhotosHtml(report, allReports, catalogProducts) {
  const { items: itemsTable } = getConsolidatedPickupItems({
    report,
    reports: [report],
    allReports: allReports || [report],
    catalogProducts,
    combineIdentical: false
  });
  const rows = itemsTable.length > 0 ? itemsTable : [{
    idx: 1,
    name: report?.name || report?.barcode || 'Returned Item',
    cleanSku: report?.code || report?.sku || '',
    barcode: report?.barcode || '',
    totalPieces: Number(report?.quantity || 1),
    unitName: report?.unit_name || 'pc',
    reason: report?.reason || 'Damaged / Defective',
    explanation: cleanExplanationText(report?.explanation || '')
  }];

  const rmaRefFallback = report?.rma_number || report?.rmaNumber || 'RMA-PENDING';
  const photos = collectIntakePhotosFromReports([report], allReports || [report]);
  const tableHtml = `
    <table style="width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px;">
      <thead>
        <tr>
          <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px;">RMA Serial / Ref #</th>
          <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px;">Item / SKU / Barcode</th>
          <th style="background: #0f172a; color: #ffffff; text-align: right; padding: 8px; font-size: 11px;">Qty</th>
          <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px;">Reason &amp; Explanation</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((it) => {
          const itemExp = formatDateYmd(it.expiry_date || it.expiryDate) || '';
          const itemLot = it.batch_lot_number ? `Lot: ${it.batch_lot_number}` : '';
          const itemDocs = [
            it.si_number ? `SI: ${it.si_number}` : '',
            it.dr_number ? `DR: ${it.dr_number}` : '',
            it.po_number ? `PO: ${it.po_number}` : ''
          ].filter(Boolean).join(' • ');
          const itemPriceStr = Number(it.lineTotal || 0) > 0
            ? `₱${Number(it.lineTotal).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : '';
          return `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-size: 11px; font-weight: 700; color: #334155; white-space: nowrap;">
              ${escapeHtml(it.rmaNumber || it.rma_number || rmaRefFallback)}
            </td>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">
              <div style="font-weight: 700; color: #0f172a;">${escapeHtml(it.name)}</div>
              <div style="font-size: 11px; color: #64748b; font-family: monospace;">
                ${it.cleanSku ? `SKU: ${escapeHtml(it.cleanSku)}` : ''}${it.cleanSku && it.barcode ? ' • ' : ''}${it.barcode ? `BC: ${escapeHtml(it.barcode)}` : ''}${it.supplierName && !isPlaceholderSupplier(it.supplierName) ? ` • Supplier: ${escapeHtml(it.supplierName)}` : ''}${itemExp ? ` • Exp: ${escapeHtml(itemExp)}` : ''}${itemLot ? ` • ${escapeHtml(itemLot)}` : ''}
              </div>
              ${itemDocs ? `<div style="font-size: 11px; color: #4f46e5; font-family: monospace; margin-top: 2px;">${escapeHtml(itemDocs)}</div>` : ''}
            </td>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 800; font-family: monospace; white-space: nowrap;">
              <div>${Number(it.totalPieces || 1).toLocaleString()} ${escapeHtml(it.unitName || 'pc')}</div>
              ${itemPriceStr ? `<div style="font-size: 11px; color: #047857;">${escapeHtml(itemPriceStr)}</div>` : ''}
            </td>
            <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #334155;">
              <div style="font-weight: 700; color: #be123c;">${escapeHtml(it.reason || report?.reason || 'Damaged')}</div>
              ${it.explanation ? `<div style="font-size: 11px; color: #475569; margin-top: 2px;">${escapeHtml(it.explanation)}</div>` : ''}
            </td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
  `;

  const photosHtml = photos.length > 0
    ? `
      <div style="margin-top: 16px;">
        <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 8px;">Proof Photos (${photos.length})</div>
        ${photos.slice(0, 6).map((url, idx) => `
          <div style="margin-bottom: 10px; text-align: center;">
            <img src="${escapeHtml(url)}" alt="Proof Photo ${idx + 1}" style="max-width: 100%; max-height: 280px; border-radius: 10px; border: 1px solid #cbd5e1;" />
          </div>
        `).join('')}
      </div>
    `
    : '';

  return { rows, photos, tableHtml, photosHtml };
}

function renderLivePreviewBlockHtml(liveRecipientsPreview, { internalOnlyScrap = false } = {}) {
  if (!liveRecipientsPreview || typeof liveRecipientsPreview !== 'object') return '';
  const liveTo = Array.isArray(liveRecipientsPreview.toList) ? liveRecipientsPreview.toList.filter(Boolean) : [];
  const liveCc = Array.isArray(liveRecipientsPreview.ccList) ? liveRecipientsPreview.ccList.filter(Boolean) : [];
  const liveSupTo = Array.isArray(liveRecipientsPreview.supplierToList) ? liveRecipientsPreview.supplierToList.filter(Boolean) : [];
  const liveSupCc = Array.isArray(liveRecipientsPreview.supplierCcList) ? liveRecipientsPreview.supplierCcList.filter(Boolean) : [];
  if (liveTo.length === 0 && liveCc.length === 0 && liveSupTo.length === 0 && liveSupCc.length === 0) return '';

  return `
    <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #f59e0b; font-size: 11px; color: #78350f; font-weight: 600; line-height: 1.5;">
      <div style="font-weight: 800; color: #92400e; margin-bottom: 2px;">📋 If Live Production — Would Send To (Not Actually Emailed During Test):</div>
      • <strong>Live Production TO:</strong> <span style="font-family: monospace;">${escapeHtml(liveTo.length > 0 ? liveTo.join(', ') : 'None configured')}</span><br/>
      • <strong>Live Production CC:</strong> <span style="font-family: monospace;">${escapeHtml(liveCc.length > 0 ? liveCc.join(', ') : 'None')}</span>
      ${internalOnlyScrap
        ? '<br/>• <strong>External Suppliers:</strong> Excluded (Strictly Internal Only)'
        : (liveSupTo.length > 0 || liveSupCc.length > 0
            ? `<br/>• <strong>Live Supplier Email(s) Included:</strong> <span style="font-family: monospace;">${escapeHtml(liveSupTo.join(', ') || 'Pending Assignment')}</span>${liveSupCc.length > 0 ? ` (CC: <span style="font-family: monospace;">${escapeHtml(liveSupCc.join(', '))}</span>)` : ''}`
            : '')}
    </div>
  `;
}

function formatLivePreviewPlainText(liveRecipientsPreview) {
  if (!liveRecipientsPreview || typeof liveRecipientsPreview !== 'object') return [];
  const liveTo = Array.isArray(liveRecipientsPreview.toList) ? liveRecipientsPreview.toList.filter(Boolean) : [];
  const liveCc = Array.isArray(liveRecipientsPreview.ccList) ? liveRecipientsPreview.ccList.filter(Boolean) : [];
  if (liveTo.length === 0 && liveCc.length === 0) return [];
  return [
    `LIVE PRODUCTION PREVIEW (Not sent in Test Mode) — TO: ${liveTo.join(', ') || 'None'}${liveCc.length > 0 ? ` | CC: ${liveCc.join(', ')}` : ''}`
  ];
}

export function buildFollowUpEmailContent({
  report,
  allReports = [],
  catalogProducts = [],
  workflow = null,
  supplierGroup = null,
  actualRecipients = null,
  liveRecipientsPreview = null,
  internalOnly = null,
  attachFilename = '',
  prefix = 'RMA',
  isTestMode = false,
  sandboxEmail = DEFAULT_SANDBOX_EMAIL,
  now = new Date()
}) {
  const scopedReport = supplierGroup ? buildScopedReportFromGroup(report, supplierGroup) : report;
  const wf = workflow || supplierGroup?.workflow || computeFourStepWorkflow(scopedReport, catalogProducts, { now });
  const rmaNumber = report?.rma_number || report?.rmaNumber || 'RMA-PENDING';
  const partyName = supplierGroup
    ? supplierGroup.supplierName
    : (wf.isSupplierStream ? wf.party.supplierName : (wf.party.supplierName !== 'Pending Assignment' ? wf.party.supplierName : wf.party.customerBranch));
  const isInternalReminder = internalOnly !== null
    ? Boolean(internalOnly)
    : Boolean(supplierGroup ? supplierGroup.internalOnly : (wf.party.toEmails.length === 0));

  const taggedRma = formatPrefixedRmaTag(rmaNumber, prefix);
  const subject = buildFollowUpEmailSubject({
    report: scopedReport,
    supplierName: partyName,
    prefix,
    isTestMode
  });
  const statusLine = buildFollowUpEmailStatusLine({
    report: scopedReport,
    calendarDay: wf.calendarDay,
    now
  });

  const { rows, photos, tableHtml, photosHtml } = renderItemsAndPhotosHtml(scopedReport, allReports, catalogProducts);
  const warningText = wf.isSupplierStream
    ? 'Waiting for supplier to pick up bad order for only 10 calendar days. After 10 calendar days, items will be automatically disposed of / scrapped due to health and sanitation risks.'
    : 'Waiting for pickup / handover completion within 10 calendar days. After 10 calendar days, held items may be automatically closed / disposed of due to health and sanitation risks.';

  const routedToList = Array.isArray(actualRecipients?.toList) && actualRecipients.toList.length > 0
    ? actualRecipients.toList
    : [normalizeSandboxEmail(sandboxEmail)];
  const routedCcList = Array.isArray(actualRecipients?.ccList) ? actualRecipients.ccList : [];
  const savedSupplierTo = supplierGroup ? supplierGroup.toEmails : wf.party.toEmails;
  const savedSupplierCc = supplierGroup ? supplierGroup.ccEmails : wf.party.ccEmails;

  const daysRemaining = Math.max(0, FOLLOW_UP_MAX_DAYS - wf.calendarDay);
  const step1Ymd = wf.step1.dateYmd || getManilaDateYmd(wf.startedAtIso || now);
  const step2EndYmd = addManilaCalendarDaysYmd(step1Ymd, FOLLOW_UP_MAX_DAYS);
  const dueDateDisplay = formatMonthDayYear(step2EndYmd) || 'the 10-day deadline';

  const testBannerHtml = isTestMode
    ? `
      <div style="background: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 10px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 12px; font-weight: 700; line-height: 1.5;">
        🧪 TEST MODE ACTIVE${wf.isAcceleratedTestSla ? ` (Accelerated SLA: 1 Simulated Day = ${escapeHtml(formatDurationCompact(wf.testStepIntervalSeconds))})` : ''} — Safe Sandbox Delivery (Live production emails were NOT emailed).<br/>
        Test Delivery TO: <span style="font-family: monospace;">${escapeHtml(routedToList.join(', '))}</span>${routedCcList.length > 0 ? ` • CC: <span style="font-family: monospace;">${escapeHtml(routedCcList.join(', '))}</span>` : ''}<br/>
        ${savedSupplierTo.length > 0 ? `Saved Test Supplier Email(s): <span style="font-family: monospace;">${escapeHtml(savedSupplierTo.join(', '))}</span>${savedSupplierCc.length > 0 ? ` (CC: ${escapeHtml(savedSupplierCc.join(', '))})` : ''}` : `Test Supplier Email: Pending Assignment (Internal/Sandbox Recipients Only)`}
        ${renderLivePreviewBlockHtml(liveRecipientsPreview)}
      </div>`
    : '';

  const internalNoticeHtml = isInternalReminder
    ? `
      <div style="background: #eff6ff; border: 1px solid #93c5fd; color: #1e3a8a; padding: 12px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 12px; line-height: 1.5;">
        <strong>Internal Action Needed — Supplier Email Pending:</strong> No external supplier email is assigned to <strong>${escapeHtml(partyName)}</strong> yet, so this reminder was sent strictly to your internal team. Save a Supplier Email in the Portal or reply with an updated worksheet to include the supplier automatically.
      </div>`
    : '';

  const introHtml = wf.isSupplierStream
    ? `This is a daily follow-up for RMA <strong>${escapeHtml(taggedRma)}</strong> (${daysRemaining} calendar day(s) remaining in the 10-day pickup window).`
    : `This is a daily follow-up for RMA <strong>${escapeHtml(taggedRma)}</strong> (${daysRemaining} calendar day(s) remaining in the 10-day handover window).`;

  const calloutHtml = `
    <div style="margin-bottom: 8px;"><strong>Status:</strong> ${escapeHtml(statusLine)}</div>
    <div style="margin-bottom: 6px;"><strong>${wf.isSupplierStream ? 'Supplier / Vendor' : 'Customer / Party'}:</strong> ${escapeHtml(partyName)}</div>
    <div style="margin-bottom: 10px;"><strong>RMA Reference:</strong> <span style="font-family: monospace;">${escapeHtml(taggedRma)}</span></div>
    <div style="color: #881337; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 6px; padding: 10px 12px; font-size: 12.5px;">
      <strong>10-Calendar-Day Health &amp; Sanitation Notice:</strong> ${escapeHtml(warningText)}
    </div>
    ${renderIncidentWorkflowBulletsHtml(wf)}
  `;

  const attachmentHtml = attachFilename
    ? `<div style="background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; font-size: 12px;">
        📎 Attached RMA Worksheet (<code>.xlsx</code>): <strong style="font-family: monospace;">${escapeHtml(attachFilename)}</strong>
       </div>`
    : '';

  const itemsHtml = `
    <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin: 16px 0 4px;">Items for Return (${rows.length})</div>
    ${tableHtml}
  `;

  const closingHtml = `
    <p style="margin: 0 0 10px;">Please coordinate pickup on or before <strong>${escapeHtml(dueDateDisplay)}</strong>.</p>
    <p style="margin: 0;">Thank you for your cooperation.</p>
  `;

  const html = renderIncidentEmailShell({
    testBannerHtml,
    internalNoticeHtml,
    greeting: `Hello ${escapeHtml(partyName)},`,
    introHtml,
    calloutHtml,
    attachmentHtml,
    itemsHtml,
    extraHtml: photosHtml,
    closingHtml,
    footerNote: `This is an official system-generated notice. Keep it for your records. • Pingcon Marketing Operations (${escapeHtml(getManilaDateYmd(now))} Asia/Manila)`
  });

  const timelineText = Array.isArray(wf.timelineDays)
    ? wf.timelineDays.map((d) => (
        d.day === 0
          ? `  - Day 0 (Report Date): ${d.dateLabel} => ${d.statusText}`
          : `  - Day ${d.day} (${d.dateLabel}) => ${d.statusText}`
      ))
    : [];

  const text = [
    subject,
    `Status: ${statusLine}`,
    `${wf.isSupplierStream ? 'Supplier' : 'Party'}: ${partyName}${isInternalReminder ? ' [Internal Reminder — Supplier Email Pending]' : ''}`,
    ...(isTestMode ? [
      `TEST MODE — Routed TO: ${routedToList.join(', ')}${routedCcList.length > 0 ? ` | CC: ${routedCcList.join(', ')}` : ''}`,
      ...formatLivePreviewPlainText(liveRecipientsPreview)
    ] : []),
    warningText,
    `Step 1 (RMA Filed): ${wf.step1.dateDisplay} | Step 2: ${wf.step2.text} | Step 3 (Finished Picked Up): ${wf.step3.dateDisplay} | Step 4 (RMA Closed): ${wf.step4.dateDisplay}`,
    ...timelineText,
    ...rows.map((it) => `- [${it.rmaNumber || it.rma_number || rmaNumber}] ${it.name} (${it.totalPieces} ${it.unitName}) • ${it.reason || 'Damaged'}${it.explanation ? ` | ${it.explanation}` : ''}`),
    ...(photos.length > 0 ? [`Proof Photos: ${photos.length} inline photo(s)`] : [])
  ].join('\n');

  return { subject, html, text, statusLine };
}

export function buildAutoDisposedEmailContent({
  report,
  allReports = [],
  catalogProducts = [],
  workflow = null,
  actualRecipients = null,
  liveRecipientsPreview = null,
  isTestMode = false,
  sandboxEmail = DEFAULT_SANDBOX_EMAIL,
  now = new Date()
}) {
  const wf = workflow || computeFourStepWorkflow(report, catalogProducts, { now });
  const rmaNumber = report?.rma_number || report?.rmaNumber || 'RMA-PENDING';
  const partyName = wf.isSupplierStream ? wf.party.supplierName : (wf.party.supplierName !== 'Pending Assignment' ? wf.party.supplierName : wf.party.customerBranch);
  const rawSub = wf.isSupplierStream
    ? `[Auto-Disposed >10 Days] ${rmaNumber}: Unclaimed Supplier Bad Order Disposed (${partyName}) — Internal Only`
    : `[Auto-Closed >10 Days] ${rmaNumber}: 10-Day Handover Window Elapsed (${partyName}) — Internal Only`;
  const subject = formatTestEmailSubject(rawSub, isTestMode);

  const { rows, photos, tableHtml, photosHtml } = renderItemsAndPhotosHtml(report, allReports, catalogProducts);
  const routedToStr = Array.isArray(actualRecipients?.toList) && actualRecipients.toList.length > 0
    ? actualRecipients.toList.join(', ')
    : normalizeSandboxEmail(sandboxEmail);
  const routedCcStr = Array.isArray(actualRecipients?.ccList) && actualRecipients.ccList.length > 0
    ? actualRecipients.ccList.join(', ')
    : '';
  const closedAtMdyHm = formatMonthDayYearHm(wf.caseClosedAtIso || now) || formatDateTimeYmdHm(now);
  const step1Mdy = formatMonthDayYear(wf.step1.dateYmd || wf.startedAtIso) || wf.step1.dateYmd;
  const step4Mdy = formatMonthDayYear(wf.step4.dateYmd || now) || getManilaDateYmd(now);

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
      <div style="max-width: 660px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden;">
        <div style="background: #9f1239; padding: 22px 26px; color: #ffffff;">
          <div style="display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; background: rgba(255,255,255,0.2); margin-bottom: 8px;">
            ${isTestMode ? '[TEST] 10-DAY SLA AUTO-DISPOSED • INTERNAL ONLY' : '10-DAY SLA AUTO-DISPOSED & CLOSED • INTERNAL ONLY'}
          </div>
          <h1 style="margin: 0; font-size: 19px; font-weight: 800;">${isTestMode ? '[TEST] ' : ''}RMA Auto-Disposed After 10 Calendar Days: ${escapeHtml(rmaNumber)}</h1>
          <div style="font-size: 12px; opacity: 0.9; margin-top: 4px;">
            ${wf.isSupplierStream ? 'Supplier / Vendor' : 'Customer / Party'}: <strong>${escapeHtml(partyName)}</strong> • Case automatically closed on <strong>${escapeHtml(closedAtMdyHm)} PHT</strong> (Format: MMM DD, YYYY)
          </div>
        </div>
        <div style="padding: 24px;">
          ${isTestMode ? `
          <div style="background: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 10px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 12px; font-weight: 700; line-height: 1.5;">
            🧪 TEST MODE ACTIVE${wf.isAcceleratedTestSla ? ` (Accelerated SLA: 1 Simulated Day = ${escapeHtml(formatDurationCompact(wf.testStepIntervalSeconds))})` : ''} — Routed strictly to Test internal recipients: <span style="font-family: monospace;">${escapeHtml(routedToStr)}</span>${routedCcStr ? ` (CC: <span style="font-family: monospace;">${escapeHtml(routedCcStr)}</span>)` : ''}.
            ${renderLivePreviewBlockHtml(liveRecipientsPreview, { internalOnlyScrap: true })}
          </div>` : ''}

          <div style="background: #fff1f2; border: 1px solid #fecdd3; color: #881337; padding: 14px 16px; border-radius: 12px; margin-bottom: 18px; font-size: 13px;">
            <strong>Internal Employees Only (Never Sent to External Suppliers):</strong> The 10-calendar-day pickup window (<strong>${escapeHtml(step1Mdy)}</strong> to <strong>${escapeHtml(step4Mdy)}</strong> • Format: MMM DD, YYYY) expired with no pickup recorded. This item has been automatically marked <strong>Scrapped / Disposed</strong> (<strong>Disposal / Scrap Area</strong>) due to health and sanitation risks, and <strong>Step 4 – RMA Closed</strong> is now marked <strong>Case Closed</strong>.
          </div>

          <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">4-Step Workflow &amp; Closure Audit</div>
          ${renderWorkflowStepsHtml(wf)}

          <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin: 18px 0 4px;">Disposed Item Summary</div>
          ${tableHtml}
          ${photosHtml}
        </div>
        <div style="background: #f1f5f9; padding: 14px 24px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0;">
          Pingcon Marketing Operations • Strictly Internal Employee Notice (Never Sent to Suppliers)
        </div>
      </div>
    </body>
    </html>
  `;

  const timelineText = Array.isArray(wf.timelineDays)
    ? wf.timelineDays.map((d) => (
        d.day === 0
          ? `  - Day 0 (Report Date): ${d.dateLabel} => ${d.statusText}`
          : `  - Day ${d.day} (${d.dateLabel}) => ${d.statusText}`
      ))
    : [];

  const text = [
    subject,
    'INTERNAL OPERATIONS NOTICE — Employees Only (Never Sent to External Suppliers)',
    `Party: ${partyName}`,
    ...(isTestMode ? [
      `TEST MODE — Routed TO: ${routedToStr}${routedCcStr ? ` | CC: ${routedCcStr}` : ''}`,
      ...formatLivePreviewPlainText(liveRecipientsPreview)
    ] : []),
    `10-calendar-day pickup window (${step1Mdy} to ${step4Mdy}, Format: MMM DD, YYYY) expired on ${closedAtMdyHm} PHT. Item automatically disposed & Case Closed.`,
    `Step 1 (RMA Filed): ${wf.step1.dateDisplay} | Step 2: ${wf.step2.text} | Step 3 (Finished Picked Up): ${wf.step3.dateDisplay} | Step 4 (RMA Closed): ${wf.step4.dateDisplay} (${wf.step4.reason})`,
    ...timelineText,
    ...rows.map((it) => `- [${it.rmaNumber || it.rma_number || rmaNumber}] ${it.name} (${it.totalPieces} ${it.unitName}) • ${it.reason || 'Damaged'}`)
  ].join('\n');

  return { subject, html, text };
}

export function buildCaseClosedThankYouEmailContent({
  report,
  allReports = [],
  catalogProducts = [],
  workflow = null,
  actualRecipients = null,
  liveRecipientsPreview = null,
  prefix = 'RMA',
  isTestMode = false,
  sandboxEmail = DEFAULT_SANDBOX_EMAIL,
  pickedUpBy = '',
  closeReason = '',
  now = new Date()
}) {
  const wf = workflow || computeFourStepWorkflow(report, catalogProducts, { now });
  const rmaNumber = report?.rma_number || report?.rmaNumber || 'RMA-PENDING';
  const taggedRma = formatPrefixedRmaTag(rmaNumber, prefix);
  const partyName = wf.isSupplierStream
    ? wf.party.supplierName
    : (wf.party.supplierName !== 'Pending Assignment' ? wf.party.supplierName : wf.party.customerBranch);
  const monthDayYr = formatMonthDayYear(now);
  const statusLine = `${monthDayYr} - Case Closed (Finished Picked Up)`;
  const subject = formatTestEmailSubject(taggedRma, isTestMode);

  const { rows, photos, tableHtml, photosHtml } = renderItemsAndPhotosHtml(report, allReports, catalogProducts);
  const routedToStr = Array.isArray(actualRecipients?.toList) && actualRecipients.toList.length > 0
    ? actualRecipients.toList.join(', ')
    : normalizeSandboxEmail(sandboxEmail);
  const routedCcStr = Array.isArray(actualRecipients?.ccList) && actualRecipients.ccList.length > 0
    ? actualRecipients.ccList.join(', ')
    : '';

  const closureDetail = closeReason || (pickedUpBy ? `Picked up by ${pickedUpBy}` : 'Pickup completed and confirmed by Warehouse Operations');

  const testBannerHtml = isTestMode
    ? `
      <div style="background: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 10px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 12px; font-weight: 700; line-height: 1.5;">
        🧪 TEST MODE ACTIVE — Routed TO: <span style="font-family: monospace;">${escapeHtml(routedToStr)}</span>${routedCcStr ? ` (CC: <span style="font-family: monospace;">${escapeHtml(routedCcStr)}</span>)` : ''}.
        ${renderLivePreviewBlockHtml(liveRecipientsPreview)}
      </div>`
    : '';

  const introHtml = `The pickup for RMA <strong>${escapeHtml(taggedRma)}</strong> has been completed and this case is now <strong>Case Closed</strong>.`;

  const calloutHtml = `
    <div style="margin-bottom: 8px;"><strong>Status:</strong> ${escapeHtml(statusLine)}</div>
    <div style="margin-bottom: 6px;"><strong>${wf.isSupplierStream ? 'Supplier / Vendor' : 'Customer / Party'}:</strong> ${escapeHtml(partyName)}</div>
    <div style="margin-bottom: 10px;"><strong>Closure Details:</strong> ${escapeHtml(closureDetail)}</div>
    <div style="background: #ecfdf5; border: 1px solid #86efac; color: #065f46; border-radius: 6px; padding: 10px 12px; font-size: 12.5px;">
      <strong>Thank you!</strong> Pickup is complete and <strong>Case Closed</strong> is now recorded. No further daily follow-up reminders will be sent for ${escapeHtml(taggedRma)}.
    </div>
    ${renderIncidentWorkflowBulletsHtml(wf)}
  `;

  const itemsHtml = `
    <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin: 16px 0 4px;">Closed Item Details (${rows.length})</div>
    ${tableHtml}
  `;

  const closingHtml = `
    <p style="margin: 0 0 8px;"><strong>Case Closed.</strong></p>
    <p style="margin: 0;">Thank you for your prompt coordination and cooperation.</p>
  `;

  const html = renderIncidentEmailShell({
    testBannerHtml,
    greeting: `Hello ${escapeHtml(partyName)},`,
    introHtml,
    calloutHtml,
    itemsHtml,
    extraHtml: photosHtml,
    closingHtml,
    footerNote: `This is an official system-generated notice. Keep it for your records. • Pingcon Marketing Operations (${escapeHtml(getManilaDateYmd(now))} Asia/Manila)`
  });

  const text = [
    subject,
    `Status: ${statusLine}`,
    `Thank you! Pickup under ${rmaNumber} is complete (${closureDetail}). Case Closed.`,
    `Party: ${partyName}`,
    `Step 1 (RMA Filed): ${wf.step1.dateYmd} | Step 2: Completed | Step 3 (Finished Picked Up): ${wf.step3.dateDisplay} | Step 4 (RMA Closed): ${wf.step4.dateDisplay}`,
    ...rows.map((it) => `- [${it.rmaNumber || it.rma_number || rmaNumber}] ${it.name} (${it.totalPieces} ${it.unitName}) • ${it.reason || 'Damaged'}`)
  ].join('\n');

  return { subject, html, text, statusLine };
}
