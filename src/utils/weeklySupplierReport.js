/**
 * Weekly Consolidated Supplier RMA Report — Pure Shared Module
 * Safe for BOTH browser React components and Vercel Node.js serverless handlers.
 *
 * Groups Supplier RTV (`supplier_outbound`) RMAs into ONE consolidated email + unencrypted `.xlsx`
 * per supplier, scheduled by default for every Tuesday at 1:00 PM Asia/Manila (PHT) covering
 * the past 7 days (plus any currently open/awaiting-pickup RMAs when enabled).
 *
 * Auto-Scrapped vs. Manually Scrapped Distinction:
 * - Auto-Scrapped / Auto-Disposed (>10 days): Presented in dedicated Section C
 *   ("Items Past the 10-Day Pickup Window — Still Held at Warehouse, Available for Pickup")
 *   with diplomatic wording reassuring the supplier that physical units are still held for collection.
 * - Manually Scrapped / Disposed: Treated as totally scrapped and no longer available for pickup,
 *   shown in Section B (Completed / Resolved) with explicit status "Scrapped / Disposed (No Longer Available for Pickup)".
 */
import {
  buildTableWorksheetXml,
  buildMultiSheetWorkbookBytes,
  buildTableStylesXml
} from './exportXlsx.js';
import {
  formatDateYmd,
  formatDateTimeYmdHm,
  formatPeso,
  formatTestEmailSubject,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  isRealSupplierName,
  cleanExplanationText,
  computeItemPiecesAndValue,
  resolveVatPricePair
} from './rmaHelpers.js';
import {
  normalizeLedgerStatus,
  formatLedgerStatusLabel,
  normalizeDeductionSiNumbers
} from './ledgerHelpers.js';
import { resolveCanonicalSupplierName } from './supplierIntegrity.js';
import {
  normalizeTimeHhmm,
  formatTime12hFromHhmm,
  getManilaDateYmd,
  getManilaTimeHhmm,
  hasReachedManilaSchedule,
  addManilaCalendarDaysYmd,
  formatMonthDayYear,
  computeFourStepWorkflow
} from './followUpWorkflow.js';
import {
  normalizeSupplierDirectoryKey
} from './supplierDirectoryHelpers.js';

export const WEEKLY_SUPPLIER_REPORT_CONFIG_KEY = 'weekly_supplier_report_config';
export const TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY = 'test_weekly_supplier_report_config';
export const WEEKLY_SUPPLIER_REPORT_STORAGE_KEY = 'rma_portal_weekly_supplier_report_config';
export const TEST_WEEKLY_SUPPLIER_REPORT_STORAGE_KEY = 'rma_portal_test_weekly_supplier_report_config';
export const WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY = 'weekly_supplier_report_last_sent_pht_date';
export const TEST_WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY = 'test_weekly_supplier_report_last_sent_pht_date';
export const WEEKLY_SUPPLIER_REPORT_STATUS_KEY = 'weekly_supplier_report_run_status';
export const TEST_WEEKLY_SUPPLIER_REPORT_STATUS_KEY = 'test_weekly_supplier_report_run_status';
export const WEEKLY_SUPPLIER_REPORT_LOGS_KEY = 'weekly_supplier_report_run_logs';
export const TEST_WEEKLY_SUPPLIER_REPORT_LOGS_KEY = 'test_weekly_supplier_report_run_logs';

export function getWeeklySupplierReportStatusKey(isTestMode = false) {
  return isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_STATUS_KEY : WEEKLY_SUPPLIER_REPORT_STATUS_KEY;
}

export function getWeeklySupplierReportLogsKey(isTestMode = false) {
  return isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_LOGS_KEY : WEEKLY_SUPPLIER_REPORT_LOGS_KEY;
}

export const DAY_OF_WEEK_OPTIONS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' }
];

export const DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG = {
  enabled: true,
  dayOfWeek: 2, // Tuesday (default)
  sendTimePht: '13:00', // 1:00 PM Asia/Manila (PHT)
  rangeMode: 'rolling_days', // 'rolling_days' | 'all_time' | 'custom'
  rollingDays: 7, // Past 7 days (weekly)
  customStartDate: '',
  customEndDate: '',
  includeAllActivePending: true, // Also include open/awaiting-pickup RMAs filed >7 days ago
  includeAutoScrappedHeldSection: true, // Dedicated Section C for Auto-Scrapped items still held at warehouse
  supplierOverrides: {} // { [normalizedSupplierKey]: { includedInWeekly, rangeMode, rollingDays, customStartDate, customEndDate } }
};

export function getWeeklySupplierReportConfigSettingsKey(isTestMode = false) {
  return isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY : WEEKLY_SUPPLIER_REPORT_CONFIG_KEY;
}

export function getWeeklySupplierReportConfigStorageKey(isTestMode = false) {
  return isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_STORAGE_KEY : WEEKLY_SUPPLIER_REPORT_STORAGE_KEY;
}

export function getWeeklySupplierReportLastSentKey(isTestMode = false) {
  return isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY : WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY;
}

function sanitizeYmd(raw) {
  const s = String(raw || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function sanitizeRangeMode(raw, { allowInherit = false } = {}) {
  const s = String(raw || '').trim().toLowerCase();
  if (allowInherit && (!s || s === 'inherit' || s === 'default')) return 'inherit';
  if (s === 'custom') return 'custom';
  if (s === 'all_time' || s === 'alltime' || s === 'all') return 'all_time';
  return 'rolling_days';
}

export function normalizeSupplierReportOverride(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      includedInWeekly: true,
      rangeMode: 'inherit',
      rollingDays: 7,
      customStartDate: '',
      customEndDate: ''
    };
  }
  return {
    includedInWeekly: raw.includedInWeekly !== false,
    rangeMode: sanitizeRangeMode(raw.rangeMode, { allowInherit: true }),
    rollingDays: Math.max(1, Math.min(365, parseInt(raw.rollingDays, 10) || 7)),
    customStartDate: sanitizeYmd(raw.customStartDate),
    customEndDate: sanitizeYmd(raw.customEndDate)
  };
}

export function resolveEffectiveSupplierReportConfig(globalConfig, supplierKeyOrName) {
  const cfg = parseWeeklySupplierReportConfig(globalConfig);
  const key = normalizeSupplierDirectoryKey(supplierKeyOrName);
  const override = key ? cfg.supplierOverrides?.[key] : null;
  if (!override) {
    return {
      includedInWeekly: true,
      isCustomOverride: false,
      rangeMode: cfg.rangeMode,
      rollingDays: cfg.rollingDays,
      customStartDate: cfg.customStartDate,
      customEndDate: cfg.customEndDate
    };
  }
  const usesOwnRange = override.rangeMode && override.rangeMode !== 'inherit';
  return {
    includedInWeekly: override.includedInWeekly !== false,
    isCustomOverride: usesOwnRange || override.includedInWeekly === false,
    rangeMode: usesOwnRange ? override.rangeMode : cfg.rangeMode,
    rollingDays: usesOwnRange ? override.rollingDays : cfg.rollingDays,
    customStartDate: usesOwnRange ? override.customStartDate : cfg.customStartDate,
    customEndDate: usesOwnRange ? override.customEndDate : cfg.customEndDate
  };
}

export function parseWeeklySupplierReportConfig(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, supplierOverrides: {} };
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, supplierOverrides: {} };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, supplierOverrides: {} };
  }
  const dayNum = Number(obj.dayOfWeek);
  const validDay = Number.isInteger(dayNum) && dayNum >= 0 && dayNum <= 6 ? dayNum : 2;
  const rollingDays = Math.max(1, Math.min(365, parseInt(obj.rollingDays, 10) || 7));
  const rangeMode = sanitizeRangeMode(obj.rangeMode);

  const supplierOverrides = {};
  if (obj.supplierOverrides && typeof obj.supplierOverrides === 'object' && !Array.isArray(obj.supplierOverrides)) {
    for (const [rawKey, rawVal] of Object.entries(obj.supplierOverrides)) {
      const key = normalizeSupplierDirectoryKey(rawKey);
      if (!key || !rawVal || typeof rawVal !== 'object') continue;
      const norm = normalizeSupplierReportOverride(rawVal);
      // Only store non-default entries to keep JSON compact even with 1,000+ suppliers
      if (norm.includedInWeekly === false || norm.rangeMode !== 'inherit') {
        supplierOverrides[key] = norm;
      }
    }
  }

  return {
    enabled: obj.enabled !== false,
    dayOfWeek: validDay,
    sendTimePht: normalizeTimeHhmm(obj.sendTimePht, '13:00'),
    rangeMode,
    rollingDays,
    customStartDate: sanitizeYmd(obj.customStartDate),
    customEndDate: sanitizeYmd(obj.customEndDate),
    includeAllActivePending: obj.includeAllActivePending !== false,
    includeAutoScrappedHeldSection: obj.includeAutoScrappedHeldSection !== false,
    supplierOverrides
  };
}

export function getDayOfWeekLabel(dayNum) {
  const found = DAY_OF_WEEK_OPTIONS.find((d) => d.value === Number(dayNum));
  return found ? found.label : 'Tuesday';
}

/**
 * Returns Asia/Manila day of week: 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
 */
export function getManilaDayOfWeek(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  if (Number.isNaN(d.getTime())) return 0;
  try {
    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      weekday: 'short'
    }).format(d);
    const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    if (weekday in map) return map[weekday];
  } catch {}
  const pht = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  return pht.getUTCDay();
}

export function shouldRunWeeklySupplierReportNow({
  config = DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
  lastSentPhtDate = '',
  nowDate = new Date(),
  force = false
} = {}) {
  const cfg = parseWeeklySupplierReportConfig(config);
  const todayManila = getManilaDateYmd(nowDate);
  const currentDayOfWeek = getManilaDayOfWeek(nowDate);
  const currentHhmm = getManilaTimeHhmm(nowDate);

  if (force) {
    return {
      shouldRun: true,
      reason: 'FORCED',
      todayManila,
      currentDayOfWeek,
      currentHhmm,
      targetDayOfWeek: cfg.dayOfWeek,
      targetTimePht: cfg.sendTimePht
    };
  }
  if (!cfg.enabled) {
    return {
      shouldRun: false,
      reason: 'AUTO_DISABLED',
      todayManila,
      currentDayOfWeek,
      currentHhmm,
      targetDayOfWeek: cfg.dayOfWeek,
      targetTimePht: cfg.sendTimePht
    };
  }
  if (currentDayOfWeek !== cfg.dayOfWeek) {
    return {
      shouldRun: false,
      reason: 'WRONG_DAY_OF_WEEK',
      todayManila,
      currentDayOfWeek,
      currentHhmm,
      targetDayOfWeek: cfg.dayOfWeek,
      targetTimePht: cfg.sendTimePht
    };
  }
  if (!hasReachedManilaSchedule(cfg.sendTimePht, nowDate)) {
    return {
      shouldRun: false,
      reason: 'BEFORE_SCHEDULED_TIME',
      todayManila,
      currentDayOfWeek,
      currentHhmm,
      targetDayOfWeek: cfg.dayOfWeek,
      targetTimePht: cfg.sendTimePht
    };
  }
  if (String(lastSentPhtDate || '').trim() === todayManila) {
    return {
      shouldRun: false,
      reason: 'ALREADY_SENT_TODAY',
      todayManila,
      currentDayOfWeek,
      currentHhmm,
      targetDayOfWeek: cfg.dayOfWeek,
      targetTimePht: cfg.sendTimePht
    };
  }

  return {
    shouldRun: true,
    reason: 'SCHEDULE_MATCHED',
    todayManila,
    currentDayOfWeek,
    currentHhmm,
    targetDayOfWeek: cfg.dayOfWeek,
    targetTimePht: cfg.sendTimePht
  };
}

export function resolveWeeklyReportDateWindow({
  config = DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
  overrideStartDate = '',
  overrideEndDate = '',
  overrideRangeMode = '',
  overrideRollingDays = null,
  earliestDateYmd = '',
  nowDate = new Date()
} = {}) {
  const cfg = parseWeeklySupplierReportConfig(config);
  const todayManila = getManilaDateYmd(nowDate);
  const cleanOverrideStart = sanitizeYmd(overrideStartDate);
  const cleanOverrideEnd = sanitizeYmd(overrideEndDate);
  const effectiveMode = sanitizeRangeMode(overrideRangeMode || cfg.rangeMode || 'rolling_days');

  if (effectiveMode === 'all_time') {
    const cleanEarliest = sanitizeYmd(earliestDateYmd);
    const startDate = cleanEarliest && cleanEarliest <= todayManila ? cleanEarliest : '2000-01-01';
    const periodLabel = cleanEarliest && cleanEarliest <= todayManila
      ? `${formatMonthDayYear(startDate)} – ${formatMonthDayYear(todayManila)} (All Time)`
      : `All Time (Earliest Record – ${formatMonthDayYear(todayManila)})`;
    return {
      rangeMode: 'all_time',
      rollingDays: cfg.rollingDays,
      startDate,
      endDate: todayManila,
      periodLabel
    };
  }

  if (cleanOverrideStart && cleanOverrideEnd) {
    const startDate = cleanOverrideStart <= cleanOverrideEnd ? cleanOverrideStart : cleanOverrideEnd;
    const endDate = cleanOverrideStart <= cleanOverrideEnd ? cleanOverrideEnd : cleanOverrideStart;
    return {
      rangeMode: 'custom',
      rollingDays: cfg.rollingDays,
      startDate,
      endDate,
      periodLabel: `${formatMonthDayYear(startDate)} – ${formatMonthDayYear(endDate)} (Custom Range)`
    };
  }

  if (effectiveMode === 'custom' && cfg.customStartDate && cfg.customEndDate) {
    const startDate = cfg.customStartDate <= cfg.customEndDate ? cfg.customStartDate : cfg.customEndDate;
    const endDate = cfg.customStartDate <= cfg.customEndDate ? cfg.customEndDate : cfg.customStartDate;
    return {
      rangeMode: 'custom',
      rollingDays: cfg.rollingDays,
      startDate,
      endDate,
      periodLabel: `${formatMonthDayYear(startDate)} – ${formatMonthDayYear(endDate)} (Custom Range)`
    };
  }

  const days = Math.max(1, Math.min(365, parseInt(overrideRollingDays ?? cfg.rollingDays, 10) || 7));
  const endDate = todayManila;
  const startDate = addManilaCalendarDaysYmd(endDate, -(days - 1));
  return {
    rangeMode: 'rolling_days',
    rollingDays: days,
    startDate,
    endDate,
    periodLabel: `${formatMonthDayYear(startDate)} – ${formatMonthDayYear(endDate)} (Past ${days} Day${days === 1 ? '' : 's'})`
  };
}

/**
 * Returns TRUE strictly for RMAs that were auto-scrapped / auto-disposed after the 10-day window.
 * Manually scrapped RMAs return FALSE (they are truly disposed and no longer available for pickup).
 */
export function isAutoScrappedReport(report) {
  if (!report || typeof report !== 'object') return false;
  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const fu = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};
  if (fu.auto_disposed_at) return true;
  if (String(fu.case_status || '').toLowerCase() === 'auto_disposed_after_10_days') return true;
  const audit = Array.isArray(report.audit_trail) ? report.audit_trail : [];
  if (audit.some((a) => String(a?.action || '').toUpperCase() === 'AUTO_DISPOSED_AFTER_10_DAYS')) {
    return true;
  }
  return false;
}

export function isManuallyScrappedReport(report) {
  if (!report || typeof report !== 'object') return false;
  if (isAutoScrappedReport(report)) return false;
  const statusLower = String(report.status || '').toLowerCase().trim();
  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const simpleDisp = String(meta.simple_rtv_disposition || '').toLowerCase().trim();
  const res = String(meta.workflow_resolution || '').toLowerCase().trim();
  // Strict Scrap Rule: only explicit admin-assigned scrap counts as manually scrapped.
  // Raw intake-suggested `report.disposition` scrap text is NEVER treated as manually disposed.
  return (
    statusLower === 'scrapped' ||
    statusLower === 'disposed' ||
    res === 'scrapped' ||
    res === 'scrapped_no_reorder' ||
    res === 'scrapped_reorder' ||
    simpleDisp === 'scrap' ||
    simpleDisp === 'scrapped' ||
    simpleDisp === 'dispose' ||
    simpleDisp === 'disposed'
  );
}

function isReportInDateWindow(report, startDate, endDate, { matchedClaim = null, matchedReplacement = null } = {}) {
  const meta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const candidates = [
    report?.created_at,
    report?.updated_at,
    report?.inspected_at,
    meta?.resolved_at,
    meta?.supplier_pickup?.picked_up_at,
    meta?.follow_up?.auto_disposed_at,
    matchedClaim?.created_at,
    matchedClaim?.updated_at,
    matchedReplacement?.created_at,
    matchedReplacement?.updated_at
  ]
    .map((v) => (v ? formatDateYmd(v) : ''))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return candidates.some((d) => d >= startDate && d <= endDate);
}

/**
 * Merges Supplier Debit Claims from public.supplier_claims + rma_settings.supplier_claims_store,
 * excludes voided claims, enforces strict Live vs. Test Mode isolation, and synthesizes legacy
 * RTV- pickup claims from rma_reports.ai_document_metadata.supplier_pickup (100% parity with
 * api/_lib/ledgerReportEmailHandler.js and SupplierClaimsTab / DebitClaimsTab).
 */
export function mergeSupplierDebitClaimsForReport({
  dbClaims = [],
  storeClaims = [],
  voidedClaimNumbers = [],
  rmaReports = [],
  catalogProducts = [],
  isTestMode = false
} = {}) {
  const voidedSet = new Set(
    (Array.isArray(voidedClaimNumbers) ? voidedClaimNumbers : [])
      .map((v) => String(v || '').trim().toUpperCase())
      .filter(Boolean)
  );
  const map = new Map();

  const mergeIn = (c) => {
    if (!c || typeof c !== 'object') return;
    const no = String(c.claim_number || c.claimNumber || c.claim_ref || '').trim();
    if (!no) return;
    const key = no.toUpperCase();
    if (voidedSet.has(key)) return;
    if (Boolean(isTestRecord(c)) !== Boolean(isTestMode)) return;
    const prev = map.get(key) || {};
    map.set(key, {
      ...prev,
      ...c,
      claim_number: no,
      status: normalizeLedgerStatus(c.status ?? prev.status),
      deduction_si_numbers: normalizeDeductionSiNumbers(
        c.deduction_si_numbers ?? c.deduction_si_number ?? prev.deduction_si_numbers
      )
    });
  };

  (Array.isArray(dbClaims) ? dbClaims : []).forEach(mergeIn);
  (Array.isArray(storeClaims) ? storeClaims : []).forEach(mergeIn);

  for (const r of (Array.isArray(rmaReports) ? rmaReports : [])) {
    if (!r || typeof r !== 'object') continue;
    if (isTrashedRecord(r) || isArchivedRecord(r)) continue;
    if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) continue;
    if (String(r.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;
    const pu = r?.ai_document_metadata?.supplier_pickup || {};
    const disp = String(pu.disposition || r?.ai_document_metadata?.simple_rtv_disposition || '').toLowerCase();
    if (disp === 'supplier_exchange' || disp === 'replacement') continue;
    const claimNo = String(pu.claim_number || '').trim();
    if (!claimNo || (!claimNo.toUpperCase().startsWith('RTV-') && disp !== 'supplier_credit')) continue;
    const key = claimNo.toUpperCase();
    if (voidedSet.has(key)) continue;
    if (map.has(key)) {
      const existing = map.get(key);
      const rmaNum = String(r.rma_number || '').trim();
      const existingItems = Array.isArray(existing.items) ? existing.items : [];
      if (rmaNum && !existingItems.some((it) => String(it?.rma_number || '').trim().toUpperCase() === rmaNum.toUpperCase())) {
        existing.items = [...existingItems, r];
      }
      continue;
    }
    const calc = computeItemPiecesAndValue(r, catalogProducts);
    map.set(key, {
      claim_number: claimNo,
      supplier_name: pu.supplier_name || r.supplier_name || '',
      status: normalizeLedgerStatus(r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated'),
      deduction_si_numbers: [],
      generated_by: pu.processed_by || r.inspected_by || 'Staff',
      created_at: pu.picked_up_at || r.created_at,
      updated_at: pu.picked_up_at || r.inspected_at || r.created_at,
      total_quantity: calc.totalPieces || Number(r.quantity || 1),
      total_claim_amount: calc.totalWithVat || 0,
      items: [r]
    });
  }

  return Array.from(map.values()).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

/**
 * Synthesizes Supplier Replacements from supplier_outbound RMAs + rma_settings.replacement_ledger_meta_store
 * (100% parity with api/_lib/ledgerReportEmailHandler.js and ReplacementsLedgerTab).
 */
export function buildSupplierReplacementsForReport({
  rmaReports = [],
  replacementMetaMap = {},
  catalogProducts = [],
  isTestMode = false
} = {}) {
  const metaMap = (replacementMetaMap && typeof replacementMetaMap === 'object') ? replacementMetaMap : {};
  const grouped = new Map();

  for (const r of (Array.isArray(rmaReports) ? rmaReports : [])) {
    if (!r || typeof r !== 'object') continue;
    if (isTrashedRecord(r) || isArchivedRecord(r)) continue;
    if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) continue;
    if (String(r.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;

    const meta = (r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {};
    const pu = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};
    const disp = String(pu.disposition || meta.simple_rtv_disposition || r.disposition || '').toLowerCase();
    const workflowRes = String(meta.workflow_resolution || '').toLowerCase();
    const isMatch = disp === 'supplier_exchange' || disp === 'replacement' || workflowRes === 'replaced';
    if (!isMatch) continue;

    const rmaNum = String(r.rma_number || '').trim();
    const claimNo = String(pu.claim_number || '').trim();
    const refNumber = claimNo || (rmaNum ? `RTV-${rmaNum}` : '');
    if (!refNumber) continue;
    const key = refNumber.toUpperCase();
    const savedMeta = metaMap[key] || {};

    if (!grouped.has(key)) {
      grouped.set(key, {
        ref_number: refNumber,
        replacement_ref: refNumber,
        supplier_name: pu.supplier_name || r.supplier_name || '',
        status: normalizeLedgerStatus(
          savedMeta.status || (r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated')
        ),
        deduction_si_numbers: normalizeDeductionSiNumbers(savedMeta.deduction_si_numbers || ''),
        prepared_by: pu.processed_by || r.inspected_by || 'Staff',
        created_at: pu.picked_up_at || r.created_at,
        updated_at: savedMeta.updated_at || pu.picked_up_at || r.inspected_at || r.created_at,
        total_quantity: 0,
        total_value: 0,
        linked_rmas: []
      });
    }
    const entry = grouped.get(key);
    const calc = computeItemPiecesAndValue(r, catalogProducts);
    entry.total_quantity += calc.totalPieces || Number(r.quantity || 1);
    entry.total_value += calc.totalWithVat || 0;
    if (rmaNum && !entry.linked_rmas.includes(rmaNum)) entry.linked_rmas.push(rmaNum);
  }

  return Array.from(grouped.values()).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

export function resolveSupplierNameForReport(report, catalogProducts = []) {
  const canonical = resolveCanonicalSupplierName(report, { fallback: '' });
  if (canonical) return canonical;
  const barcode = String(report?.barcode || '').trim();
  const sku = String(report?.code || report?.sku || '').trim().toLowerCase();
  if (Array.isArray(catalogProducts) && catalogProducts.length > 0) {
    const match = catalogProducts.find((p) => {
      if (barcode && String(p?.barcode || '').trim() === barcode) return true;
      if (sku && String(p?.code || p?.sku || '').trim().toLowerCase() === sku) return true;
      return false;
    });
    if (match && isRealSupplierName(match.supplier_name || match.supplierName)) {
      return String(match.supplier_name || match.supplierName).trim();
    }
  }
  return '';
}

/**
 * Filters Supplier Reports table rows to hide orphaned Supplier Directory entries
 * that have 0 active Supplier RTV RMAs in the current mode (Live vs. Test Sandbox).
 */
export function filterActiveSupplierReportRows(rows = []) {
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    if (!row || typeof row !== 'object') return false;
    const allTimeCount = Number(row.allTimeRmaCount || 0);
    const inWindowCount = Number(row.group?.allItems?.length || 0);
    return allTimeCount > 0 || inWindowCount > 0;
  });
}

function normalizeClaimStatusLabel(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'picked up') return 'Picked Up';
  return formatLedgerStatusLabel(s);
}

function findMatchedClaimItem(matchedClaim, report) {
  if (!matchedClaim || !Array.isArray(matchedClaim.items) || matchedClaim.items.length === 0) return null;
  const rmaUpper = String(report?.rma_number || '').trim().toUpperCase();
  const reportId = String(report?.id || '').trim();
  const barcode = String(report?.barcode || '').trim();
  const skuUpper = String(report?.code || report?.sku || '').trim().toUpperCase();
  return matchedClaim.items.find((it) => {
    if (!it || typeof it !== 'object') return false;
    if (rmaUpper && String(it.rma_number || it.rmaNumber || '').trim().toUpperCase() === rmaUpper) return true;
    if (reportId && String(it.id || it.report_id || '').trim() === reportId) return true;
    if (barcode && String(it.barcode || '').trim() === barcode) return true;
    if (skuUpper && String(it.code || it.sku || '').trim().toUpperCase() === skuUpper) return true;
    return false;
  }) || (matchedClaim.items.length === 1 ? matchedClaim.items[0] : null);
}

export function projectRmaForWeeklySupplierReport(report, {
  catalogProducts = [],
  supplierClaimsByRma = new Map(),
  replacementsByRma = new Map(),
  supplierDirectory = [],
  nowDate = new Date()
} = {}) {
  const meta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};
  const fu = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};

  const wf = computeFourStepWorkflow(report, catalogProducts, {
    now: nowDate,
    directory: supplierDirectory
  });

  const rmaNum = String(report?.rma_number || '').trim();
  const rmaKey = rmaNum.toUpperCase();
  const matchedClaim = supplierClaimsByRma.get(rmaKey) || supplierClaimsByRma.get(rmaNum) || null;
  const matchedReplacement = replacementsByRma.get(rmaKey) || replacementsByRma.get(rmaNum) || null;

  // Canonical quantity, pieces, and Non-VAT / 12% VAT pricing (matching Debit Claims Ledger & Excel Reports Guide)
  const calc = computeItemPiecesAndValue(report, catalogProducts);
  const qty = Math.max(1, calc.rawQty || Number(report?.quantity || report?.total_quantity || 1) || 1);
  const totalPieces = Math.max(qty, calc.totalPieces || qty);
  const unitName = calc.unitName || String(report?.unit_name || 'pc').trim() || 'pc';

  let unitPriceNonVat = calc.unitPriceNonVat || 0;
  let unitPriceWithVat = calc.unitPriceWithVat || 0;

  // Fallback to matched supplier_claims.items or single-item claim amount when RMA & catalog prices are 0
  if (unitPriceNonVat === 0 && unitPriceWithVat === 0 && matchedClaim) {
    const claimItem = findMatchedClaimItem(matchedClaim, report);
    if (claimItem) {
      const claimItemPrice = Number(claimItem.price || 0) || 0;
      const claimItemVat = Number(claimItem.price_with_vat || claimItem.priceWithVat || claimItem.unit_price || 0) || 0;
      const claimItemTotal = Number(claimItem.total_price || claimItem.total_amount || claimItem.line_total || 0) || 0;
      const pair = resolveVatPricePair({
        price: claimItemPrice,
        priceWithVat: claimItemVat || (claimItemTotal > 0 ? claimItemTotal / qty : 0)
      });
      unitPriceNonVat = pair.unitPriceNonVat;
      unitPriceWithVat = pair.unitPriceWithVat;
    }
    if (unitPriceNonVat === 0 && unitPriceWithVat === 0) {
      const claimTotal = Number(matchedClaim.total_claim_amount || 0) || 0;
      const claimQty = Number(matchedClaim.total_quantity || 0) || 0;
      const claimItemsCount = Array.isArray(matchedClaim.items) ? matchedClaim.items.length : 1;
      if (claimTotal > 0 && claimItemsCount <= 1) {
        const pair = resolveVatPricePair({
          priceWithVat: claimTotal / Math.max(1, claimQty || qty)
        });
        unitPriceNonVat = pair.unitPriceNonVat;
        unitPriceWithVat = pair.unitPriceWithVat;
      }
    }
  }

  // Fallback to meta.unit_price / report.unit_price for legacy test fixtures
  if (unitPriceNonVat === 0 && unitPriceWithVat === 0) {
    const legacyPrice = Number(report?.unit_price || meta?.unit_price || 0) || 0;
    const legacyTotal = Number(report?.total_cost || report?.total_amount || 0) || 0;
    if (legacyPrice > 0 || legacyTotal > 0) {
      const pair = resolveVatPricePair({
        priceWithVat: legacyPrice > 0 ? legacyPrice : (legacyTotal / qty)
      });
      unitPriceNonVat = pair.unitPriceNonVat;
      unitPriceWithVat = pair.unitPriceWithVat;
    }
  }

  const totalValueNonVat = Number((qty * unitPriceNonVat).toFixed(2));
  const totalValueWithVat = Number((qty * unitPriceWithVat).toFixed(2));
  const unitPrice = unitPriceWithVat;
  const totalValue = totalValueWithVat;
  const isUnpriced = unitPriceNonVat <= 0 && unitPriceWithVat <= 0;
  const priceStatus = isUnpriced ? 'MISSING PRICE (₱0.00)' : 'Priced';

  // Canonical pickup & closure status (fixes wf.step4?.isClosed bug & intake-scrap false positive)
  const statusLower = String(report?.status || '').toLowerCase().trim();
  const workflowRes = String(meta.workflow_resolution || '').toLowerCase().trim();
  const pickedUpAtIso =
    pickup.picked_up_at ||
    fu.picked_up_at ||
    wf.step3?.dateIso ||
    (['picked_up', 'picked_up_by_supplier', 'buffer_replacement_dispatched', 'buffer_dispatched'].includes(statusLower)
      ? (pickup.updated_at || meta.simple_rtv_updated_at || report?.updated_at || '')
      : '');
  const isPickedUp = Boolean(
    pickedUpAtIso ||
    wf.isPickedUp ||
    ['picked_up', 'picked_up_by_supplier', 'buffer_replacement_dispatched', 'buffer_dispatched'].includes(statusLower)
  );

  // If a previously auto-scrapped item was later picked up by the supplier, it belongs to Already Picked Up.
  const autoScrapped = !isPickedUp && isAutoScrappedReport(report);
  const manuallyScrapped = !isPickedUp && isManuallyScrappedReport(report);
  const isRestocked = statusLower === 'restocked' || workflowRes === 'restocked';
  const isCreditMemo = statusLower === 'credit_memo_issued' || Boolean(report?.credit_memo_number || report?.credit_memo_no);
  const isRejected = statusLower === 'rejected';

  // Guard wf.isClosed against raw intake `disposition` scrap false positives
  const wfClosedSafe = Boolean(wf.isClosed || wf.step4?.done) && !(wf.isScrapped && !manuallyScrapped && !autoScrapped);
  const isResolved =
    isPickedUp ||
    manuallyScrapped ||
    isRestocked ||
    isCreditMemo ||
    isRejected ||
    (!autoScrapped && (statusLower === 'resolved' || statusLower === 'closed' || wfClosedSafe));

  const isPast10DaysHeld =
    !isResolved &&
    (autoScrapped || Boolean(wf.step2?.exceededAfter10) || (wf.isCountdownActive && Number(wf.calendarDay || 0) > Number(wf.maxDays || 10)));

  let section = 'pending_pickup';
  if (isResolved) {
    section = 'completed_resolved';
  } else if (isPast10DaysHeld) {
    section = 'auto_scrapped_held';
  }
  const pickupGroup = section === 'completed_resolved' ? 'already_picked_up' : 'not_picked_up';

  // Resolution / Claim / Replacement / Credit status & references
  const disp = String(pickup.disposition || meta.simple_rtv_disposition || report?.disposition || '').trim();
  const dispLower = disp.toLowerCase();
  let resolutionType = 'Awaiting Supplier Pickup';
  if (isPast10DaysHeld) {
    resolutionType = 'Past 10-Day Window (Still Held at Warehouse)';
  } else if (manuallyScrapped) {
    resolutionType = 'Scrapped / Disposed (No Longer Available for Pickup)';
  } else if (workflowRes.includes('debit') || dispLower.includes('debit') || dispLower === 'supplier_credit' || matchedClaim) {
    resolutionType = 'Debit Claim';
  } else if (workflowRes.includes('replace') || dispLower.includes('replace') || dispLower === 'supplier_exchange' || matchedReplacement) {
    resolutionType = 'Replacement';
  } else if (isCreditMemo || workflowRes.includes('credit') || dispLower.includes('credit')) {
    resolutionType = 'Credit Memo';
  } else if (isRestocked || workflowRes.includes('restock') || dispLower.includes('restock')) {
    resolutionType = 'Restocked to Good Stock';
  } else if (isPickedUp) {
    resolutionType = 'Picked Up by Supplier';
  } else if (isResolved) {
    resolutionType = disp || 'Resolved / Closed';
  }

  const matchedClaimNumber = String(matchedClaim?.claim_number || matchedClaim?.claimNumber || '').trim();
  const matchedReplacementRef = String(
    matchedReplacement?.ref_number || matchedReplacement?.replacement_ref || matchedReplacement?.claim_number || ''
  ).trim();

  const refNumbers = Array.from(new Set([
    matchedClaimNumber,
    matchedClaim?.claim_ref,
    matchedClaim?.rtv_number,
    matchedReplacementRef,
    pickup.claim_number,
    pickup.claim_ref,
    pickup.rtv_number,
    pickup.debit_claim_ref,
    pickup.replacement_ref,
    meta.rtv_number,
    meta.debit_claim_ref,
    meta.credit_memo_ref,
    report?.credit_memo_number,
    report?.credit_memo_no
  ].map((v) => String(v || '').trim()).filter(Boolean)));

  const siNumbers = Array.from(new Set([
    ...normalizeDeductionSiNumbers(matchedClaim?.deduction_si_numbers),
    ...normalizeDeductionSiNumbers(matchedClaim?.deduction_si_number),
    ...normalizeDeductionSiNumbers(matchedReplacement?.deduction_si_numbers),
    pickup.si_number,
    report?.si_number,
    report?.dr_number
  ].map((v) => String(v || '').trim()).filter(Boolean)));

  const claimStatus = normalizeClaimStatusLabel(
    matchedClaim?.status || matchedReplacement?.status || (isPickedUp ? 'Picked Up' : '')
  );

  // Expiration Date (always required by suppliers)
  const matchedClaimItem = matchedClaim ? findMatchedClaimItem(matchedClaim, report) : null;
  const rawExpiry =
    report?.expiry_date ||
    meta?.expiry_date ||
    meta?.expiration_date ||
    matchedClaimItem?.expiry_date ||
    '';
  const expiryDate = formatDateYmd(rawExpiry) || 'N/A';

  // Dedicated Driver Name & Pickup Date/Time
  const driverName = String(
    pickup.driver_name ||
    matchedClaim?.driver_name ||
    matchedReplacement?.driver_name ||
    ''
  ).trim();
  const truckPlate = String(
    pickup.truck_plate ||
    matchedClaim?.truck_plate ||
    matchedReplacement?.truck_plate ||
    ''
  ).trim();
  const driverDisplay = driverName
    ? (truckPlate ? `${driverName} (${truckPlate})` : driverName)
    : (truckPlate ? `Plate: ${truckPlate}` : '—');
  const pickupDateTime = pickedUpAtIso ? (formatDateTimeYmdHm(pickedUpAtIso) || formatDateYmd(pickedUpAtIso) || '—') : '—';

  const calendarDayNum = Math.max(0, Number(wf.calendarDay ?? 0));
  const maxDaysNum = Math.max(1, Number(wf.maxDays ?? 10));
  const pickupStatusLabel = isPast10DaysHeld
    ? 'Past 10-Day Window — Still Held at Warehouse'
    : (pickupGroup === 'not_picked_up'
        ? `Waiting for Pickup (Day ${Math.min(calendarDayNum, maxDaysNum)} of ${maxDaysNum})`
        : resolutionType);

  const warehouseLocation = isPast10DaysHeld
    ? `${report?.warehouse_location || 'Warehouse Holding Area'} (Still Physically Held — Available for Pickup)`
    : (manuallyScrapped
        ? 'Disposed / No Longer Held'
        : (report?.warehouse_location || 'Warehouse'));

  const warehouseNote = isPast10DaysHeld
    ? 'Past 10-day window — physical units still held at warehouse; please coordinate pickup'
    : (pickupGroup === 'not_picked_up'
        ? `Ready for supplier pickup (Day ${Math.min(calendarDayNum, maxDaysNum)} of ${maxDaysNum})`
        : (manuallyScrapped
            ? 'Manually disposed — no longer available for pickup'
            : (isPickedUp
                ? `Picked up ${pickupDateTime}${driverName ? ` by ${driverDisplay}` : ''}`
                : resolutionType)));

  const pickupDetailsParts = [];
  if (pickedUpAtIso) {
    pickupDetailsParts.push(`Picked up ${pickupDateTime}`);
  }
  if (driverName) pickupDetailsParts.push(`Driver: ${driverName}`);
  if (truckPlate) pickupDetailsParts.push(`Plate: ${truckPlate}`);
  if (!pickedUpAtIso && !manuallyScrapped) {
    pickupDetailsParts.push(warehouseNote);
  }

  return {
    id: report?.id || rmaNum,
    rmaNumber: rmaNum || 'N/A',
    section,
    pickupGroup,
    isPickedUp,
    isPast10DaysHeld,
    autoScrapped,
    manuallyScrapped,
    isResolved,
    isUnpriced,
    priceStatus,
    reportDate: formatDateYmd(report?.created_at) || '—',
    resolvedDate: formatDateYmd(
      pickedUpAtIso ||
      meta.resolved_at ||
      fu.auto_disposed_at ||
      matchedClaim?.updated_at ||
      matchedClaim?.created_at ||
      matchedReplacement?.updated_at ||
      matchedReplacement?.created_at ||
      (isResolved ? (report?.updated_at || report?.inspected_at) : '')
    ) || '—',
    productName: String(report?.name || 'Unnamed Product').trim(),
    expiryDate,
    sku: String(report?.code || report?.sku || '—').trim(),
    barcode: String(report?.barcode || '—').trim(),
    qty,
    totalPieces,
    unitName,
    unitPriceNonVat,
    unitPriceWithVat,
    totalValueNonVat,
    totalValueWithVat,
    unitPrice,
    totalValue,
    matchedClaimNumber,
    matchedReplacementRef,
    reason: String(report?.reason || 'Damaged / Defective').trim(),
    explanation: cleanExplanationText(report?.explanation || meta?.explanation || ''),
    currentStatus: resolutionType,
    pickupStatusLabel,
    driverName: driverName || '—',
    truckPlate,
    driverDisplay,
    pickupDateTime,
    step1Text: wf.step1?.dateDisplay || formatDateYmd(report?.created_at) || '—',
    step2Text: wf.step2?.text || '—',
    step3Text: wf.step3?.dateDisplay || 'Pending',
    step4Text: wf.step4?.dateDisplay || (isResolved ? 'Closed' : 'Open'),
    claimStatus: claimStatus || (isResolved ? 'Closed' : 'Pending'),
    referenceNumbers: refNumbers.join(', ') || '—',
    siNumbers: siNumbers.join(', ') || '—',
    warehouseLocation,
    warehouseNote,
    pickupDetails: pickupDetailsParts.join(' • ') || '—'
  };
}

/**
 * Filters and groups supplier_outbound RMAs into one consolidated bucket per supplier.
 */
export function groupSupplierRmasForWeeklyReport({
  reports = [],
  catalogProducts = [],
  supplierClaims = [],
  replacementLedger = [],
  supplierDirectory = [],
  config = DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
  dateWindow = null,
  isTestMode = false,
  targetSupplierName = '',
  targetSupplierNames = null,
  respectSupplierInclusion = null,
  ignoreSupplierRangeOverrides = false,
  nowDate = new Date()
} = {}) {
  const cfg = parseWeeklySupplierReportConfig(config);
  const windowObj = dateWindow || resolveWeeklyReportDateWindow({ config: cfg, nowDate });
  const targetKey = targetSupplierName ? normalizeSupplierDirectoryKey(targetSupplierName) : '';
  const targetKeySet = new Set();
  if (targetKey) targetKeySet.add(targetKey);
  if (Array.isArray(targetSupplierNames)) {
    for (const n of targetSupplierNames) {
      const k = normalizeSupplierDirectoryKey(n);
      if (k) targetKeySet.add(k);
    }
  }
  const hasExplicitTargets = targetKeySet.size > 0;
  const shouldEnforceInclusion = respectSupplierInclusion !== null
    ? Boolean(respectSupplierInclusion)
    : !hasExplicitTargets;

  const supplierClaimsByRma = new Map();
  for (const c of (Array.isArray(supplierClaims) ? supplierClaims : [])) {
    if (!c || typeof c !== 'object') continue;
    const isCancelled = normalizeLedgerStatus(c.status) === 'cancelled';
    const rmaNums = [
      c.rma_number,
      ...(Array.isArray(c.rma_numbers) ? c.rma_numbers : []),
      ...(Array.isArray(c.linked_rmas) ? c.linked_rmas : []),
      ...(Array.isArray(c.items) ? c.items.map((it) => it?.rma_number || it?.rmaNumber) : [])
    ].filter(Boolean);
    for (const rn of rmaNums) {
      const k = String(rn).trim().toUpperCase();
      if (!k) continue;
      // Prefer active (non-cancelled) claims if multiple exist for the same RMA
      const prev = supplierClaimsByRma.get(k);
      if (!prev || (normalizeLedgerStatus(prev.status) === 'cancelled' && !isCancelled)) {
        supplierClaimsByRma.set(k, c);
      }
    }
  }

  const replacementsByRma = new Map();
  for (const rep of (Array.isArray(replacementLedger) ? replacementLedger : [])) {
    if (!rep || typeof rep !== 'object') continue;
    const rmaNums = [
      rep.rma_number,
      ...(Array.isArray(rep.linked_rmas) ? rep.linked_rmas : []),
      ...(Array.isArray(rep.items) ? rep.items.map((it) => it?.rma_number || it?.rmaNumber) : [])
    ].filter(Boolean);
    for (const rn of rmaNums) {
      const k = String(rn).trim().toUpperCase();
      if (k) replacementsByRma.set(k, rep);
    }
  }

  // First pass: collect eligible supplier_outbound reports and track each supplier's earliest recorded date
  const candidateRecords = [];
  const earliestDateBySupplier = new Map();
  let skippedUnassignedCount = 0;
  let skippedExcludedSupplierCount = 0;
  const skippedExcludedKeys = new Set();

  for (const report of (Array.isArray(reports) ? reports : [])) {
    if (!report || typeof report !== 'object') continue;
    if (isTrashedRecord(report) || isArchivedRecord(report)) continue;
    if (Boolean(isTestRecord(report)) !== Boolean(isTestMode)) continue;
    if (String(report.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;

    const supplierName = resolveSupplierNameForReport(report, catalogProducts);
    if (!supplierName) {
      skippedUnassignedCount += 1;
      continue;
    }
    const supplierKey = normalizeSupplierDirectoryKey(supplierName);
    if (hasExplicitTargets && !targetKeySet.has(supplierKey)) continue;

    const effectiveSupCfg = resolveEffectiveSupplierReportConfig(cfg, supplierKey);
    if (shouldEnforceInclusion && !effectiveSupCfg.includedInWeekly) {
      if (!skippedExcludedKeys.has(supplierKey)) {
        skippedExcludedKeys.add(supplierKey);
        skippedExcludedSupplierCount += 1;
      }
      continue;
    }

    const createdYmd = formatDateYmd(report?.created_at);
    if (createdYmd && /^\d{4}-\d{2}-\d{2}$/.test(createdYmd)) {
      const prev = earliestDateBySupplier.get(supplierKey);
      if (!prev || createdYmd < prev) {
        earliestDateBySupplier.set(supplierKey, createdYmd);
      }
    }

    candidateRecords.push({ report, supplierName, supplierKey, effectiveSupCfg });
  }

  const groups = new Map();
  const effectiveWindowBySupplier = new Map();

  const getSupplierWindow = (supplierKey, effectiveSupCfg) => {
    if (effectiveWindowBySupplier.has(supplierKey)) {
      return effectiveWindowBySupplier.get(supplierKey);
    }
    const earliestYmd = earliestDateBySupplier.get(supplierKey) || '';
    let win = windowObj;
    if (!ignoreSupplierRangeOverrides && effectiveSupCfg.isCustomOverride && effectiveSupCfg.rangeMode !== 'inherit') {
      win = resolveWeeklyReportDateWindow({
        config: {
          ...cfg,
          rangeMode: effectiveSupCfg.rangeMode,
          rollingDays: effectiveSupCfg.rollingDays,
          customStartDate: effectiveSupCfg.customStartDate,
          customEndDate: effectiveSupCfg.customEndDate
        },
        earliestDateYmd: earliestYmd,
        nowDate
      });
    } else if (windowObj.rangeMode === 'all_time') {
      win = resolveWeeklyReportDateWindow({
        config: { ...cfg, rangeMode: 'all_time' },
        earliestDateYmd: earliestYmd,
        nowDate
      });
    }
    effectiveWindowBySupplier.set(supplierKey, win);
    return win;
  };

  for (const { report, supplierName, supplierKey, effectiveSupCfg } of candidateRecords) {
    const supWindow = getSupplierWindow(supplierKey, effectiveSupCfg);
    const rmaKey = String(report?.rma_number || '').trim().toUpperCase();
    const matchedClaim = supplierClaimsByRma.get(rmaKey) || null;
    const matchedReplacement = replacementsByRma.get(rmaKey) || null;

    const projected = projectRmaForWeeklySupplierReport(report, {
      catalogProducts,
      supplierClaimsByRma,
      replacementsByRma,
      supplierDirectory,
      nowDate
    });

    const inWindow = supWindow.rangeMode === 'all_time'
      ? true
      : isReportInDateWindow(report, supWindow.startDate, supWindow.endDate, {
          matchedClaim,
          matchedReplacement
        });

    // Inclusion rules:
    // 1. Always include if activity falls inside the configured date window (or All Time)
    // 2. If includeAllActivePending is ON, include any still-open/awaiting-pickup RMA regardless of age
    // 3. If includeAutoScrappedHeldSection is ON, include past-10-day held items still at warehouse
    if (!inWindow) {
      if (cfg.includeAllActivePending && projected.section === 'pending_pickup') {
        // include still-open awaiting pickup item
      } else if (cfg.includeAutoScrappedHeldSection && projected.section === 'auto_scrapped_held') {
        // include past-10-day item still physically held at warehouse
      } else {
        continue;
      }
    }
    if (projected.section === 'auto_scrapped_held' && !cfg.includeAutoScrappedHeldSection) {
      continue;
    }

    if (!groups.has(supplierKey)) {
      groups.set(supplierKey, {
        supplierKey,
        supplierName,
        effectiveDateWindow: supWindow,
        pendingPickup: [],
        completedResolved: [],
        autoScrappedHeld: [],
        notPickedUp: [],
        alreadyPickedUp: [],
        allItems: [],
        sourceReports: [],
        totalValueNonVat: 0,
        totalValueWithVat: 0,
        notPickedUpValueNonVat: 0,
        notPickedUpValueWithVat: 0,
        alreadyPickedUpValueNonVat: 0,
        alreadyPickedUpValueWithVat: 0,
        unpricedCount: 0,
        notPickedUpUnpricedCount: 0,
        alreadyPickedUpUnpricedCount: 0,
        debitClaimsCount: 0,
        replacementsCount: 0,
        _claimNums: new Set(),
        _replacementRefs: new Set()
      });
    }

    const grp = groups.get(supplierKey);
    grp.allItems.push(projected);
    grp.sourceReports.push(report);
    const valNonVat = Number(projected.totalValueNonVat) || 0;
    const valWithVat = Number(projected.totalValueWithVat) || 0;
    grp.totalValueNonVat = Number((grp.totalValueNonVat + valNonVat).toFixed(2));
    grp.totalValueWithVat = Number((grp.totalValueWithVat + valWithVat).toFixed(2));
    if (projected.isUnpriced) {
      grp.unpricedCount += 1;
    }
    if (projected.matchedClaimNumber) {
      grp._claimNums.add(projected.matchedClaimNumber);
      grp.debitClaimsCount = grp._claimNums.size;
    }
    if (projected.matchedReplacementRef) {
      grp._replacementRefs.add(projected.matchedReplacementRef);
      grp.replacementsCount = grp._replacementRefs.size;
    }
    if (projected.section === 'pending_pickup') {
      grp.pendingPickup.push(projected);
      grp.notPickedUpValueNonVat = Number((grp.notPickedUpValueNonVat + valNonVat).toFixed(2));
      grp.notPickedUpValueWithVat = Number((grp.notPickedUpValueWithVat + valWithVat).toFixed(2));
      if (projected.isUnpriced) grp.notPickedUpUnpricedCount += 1;
    } else if (projected.section === 'auto_scrapped_held') {
      grp.autoScrappedHeld.push(projected);
      grp.notPickedUpValueNonVat = Number((grp.notPickedUpValueNonVat + valNonVat).toFixed(2));
      grp.notPickedUpValueWithVat = Number((grp.notPickedUpValueWithVat + valWithVat).toFixed(2));
      if (projected.isUnpriced) grp.notPickedUpUnpricedCount += 1;
    } else {
      grp.completedResolved.push(projected);
      grp.alreadyPickedUp.push(projected);
      grp.alreadyPickedUpValueNonVat = Number((grp.alreadyPickedUpValueNonVat + valNonVat).toFixed(2));
      grp.alreadyPickedUpValueWithVat = Number((grp.alreadyPickedUpValueWithVat + valWithVat).toFixed(2));
      if (projected.isUnpriced) grp.alreadyPickedUpUnpricedCount += 1;
    }
  }

  const sortedGroups = Array.from(groups.values())
    .map(({ _claimNums, _replacementRefs, ...rest }) => ({
      ...rest,
      // Within-window items first, followed by past-10-day held items
      notPickedUp: [...rest.pendingPickup, ...rest.autoScrappedHeld]
    }))
    .sort((a, b) => a.supplierName.localeCompare(b.supplierName));

  return {
    groups: sortedGroups,
    dateWindow: windowObj,
    skippedUnassignedCount,
    skippedExcludedSupplierCount
  };
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPriceCellHtml(it) {
  const pcsNote = it.totalPieces && it.totalPieces !== it.qty
    ? `<div style="font-size:10px;color:#64748b;">(${it.totalPieces} pcs)</div>`
    : '';
  if (it.isUnpriced) {
    return `
      <div style="font-weight:700;color:#0f172a;">${it.qty} ${escapeHtml(it.unitName)}</div>
      ${pcsNote}
      <div style="display:inline-block;margin-top:3px;padding:2px 6px;border-radius:4px;background:#ffe4e6;border:1px solid #fda4af;color:#9f1239;font-size:10px;font-weight:700;">
        &#9888; Price Pending (₱0.00)
      </div>
    `;
  }
  return `
    <div style="font-weight:700;color:#0f172a;">${it.qty} ${escapeHtml(it.unitName)}</div>
    ${pcsNote}
    <div style="font-size:11px;color:#475569;">@${escapeHtml(formatPeso(it.unitPriceWithVat))}</div>
    <div style="font-size:11px;font-weight:700;color:#0f172a;">${escapeHtml(formatPeso(it.totalValueWithVat))}</div>
  `;
}

function renderNotPickedUpTableHtml(items = [], { emptyLabel = 'No items currently waiting for pickup.', accentBorder = '#93c5fd', headerBg = '#eff6ff', startSn = 1 } = {}) {
  if (!items.length) {
    return `<p style="font-size:12px;color:#64748b;font-style:italic;margin:6px 0 0 0;">${escapeHtml(emptyLabel)}</p>`;
  }
  const rows = items.map((it, idx) => {
    const rowBg = it.isUnpriced ? '#fff1f2' : (it.isPast10DaysHeld ? '#fffbeb' : '#ffffff');
    const statusBadgeBg = it.isPast10DaysHeld ? '#fef3c7' : '#dbeafe';
    const statusBadgeColor = it.isPast10DaysHeld ? '#92400e' : '#1e40af';
    const statusBadgeBorder = it.isPast10DaysHeld ? '#f59e0b' : '#93c5fd';
    return `
      <tr style="border-bottom:1px solid #e2e8f0;vertical-align:top;background:${rowBg};">
        <td style="padding:8px 6px;font-weight:700;color:#475569;text-align:center;white-space:nowrap;">${startSn + idx}</td>
        <td style="padding:8px 6px;font-family:monospace;font-weight:700;white-space:nowrap;color:#0f172a;">
          ${escapeHtml(it.rmaNumber)}<br/>
          <span style="font-size:10px;font-weight:400;color:#64748b;">Filed: ${escapeHtml(it.reportDate)}</span>
        </td>
        <td style="padding:8px 6px;color:#0f172a;">
          <div style="font-weight:700;">${escapeHtml(it.productName)}</div>
          <div style="font-size:11px;color:#475569;font-family:monospace;">SKU: ${escapeHtml(it.sku)} | Barcode: ${escapeHtml(it.barcode)}</div>
          <div style="font-size:11px;color:#334155;margin-top:2px;"><strong>Exp:</strong> ${escapeHtml(it.expiryDate || 'N/A')} &nbsp;|&nbsp; <strong>Reason:</strong> ${escapeHtml(it.reason)}${it.explanation ? ` — ${escapeHtml(it.explanation)}` : ''}</div>
        </td>
        <td style="padding:8px 6px;text-align:right;white-space:nowrap;">
          ${renderPriceCellHtml(it)}
        </td>
        <td style="padding:8px 6px;font-size:11px;color:#1e293b;">
          <span style="display:inline-block;padding:2px 7px;border-radius:6px;background:${statusBadgeBg};border:1px solid ${statusBadgeBorder};color:${statusBadgeColor};font-weight:700;font-size:10px;">
            ${escapeHtml(it.pickupStatusLabel)}
          </span>
          <div style="font-size:11px;color:#475569;margin-top:4px;">${escapeHtml(it.warehouseNote)}</div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div style="overflow-x:auto;border:1px solid ${accentBorder};border-radius:10px;margin-top:8px;">
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:${headerBg};text-align:left;color:#334155;font-size:11px;text-transform:uppercase;">
            <th style="padding:8px 6px;text-align:center;width:36px;">SN</th>
            <th style="padding:8px 6px;">RMA # &amp; Filed</th>
            <th style="padding:8px 6px;">Product / SKU / Expiry / Reason</th>
            <th style="padding:8px 6px;text-align:right;">Qty &amp; Value (w/ VAT)</th>
            <th style="padding:8px 6px;">Pickup Status</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderAlreadyPickedUpTableHtml(items = [], { emptyLabel = 'No items picked up or resolved in this reporting period.', accentBorder = '#a7f3d0', headerBg = '#ecfdf5' } = {}) {
  if (!items.length) {
    return `<p style="font-size:12px;color:#64748b;font-style:italic;margin:6px 0 0 0;">${escapeHtml(emptyLabel)}</p>`;
  }
  const rows = items.map((it, idx) => {
    const rowBg = it.isUnpriced ? '#fff1f2' : '#ffffff';
    return `
      <tr style="border-bottom:1px solid #e2e8f0;vertical-align:top;background:${rowBg};">
        <td style="padding:8px 6px;font-weight:700;color:#475569;text-align:center;white-space:nowrap;">${idx + 1}</td>
        <td style="padding:8px 6px;font-family:monospace;font-weight:700;white-space:nowrap;color:#0f172a;">
          ${escapeHtml(it.rmaNumber)}<br/>
          <span style="font-size:10px;font-weight:400;color:#64748b;">Filed: ${escapeHtml(it.reportDate)}</span>
        </td>
        <td style="padding:8px 6px;color:#0f172a;">
          <div style="font-weight:700;">${escapeHtml(it.productName)}</div>
          <div style="font-size:11px;color:#475569;font-family:monospace;">SKU: ${escapeHtml(it.sku)} | Barcode: ${escapeHtml(it.barcode)}</div>
          <div style="font-size:11px;color:#334155;margin-top:2px;"><strong>Exp:</strong> ${escapeHtml(it.expiryDate || 'N/A')} &nbsp;|&nbsp; <strong>Reason:</strong> ${escapeHtml(it.reason)}</div>
        </td>
        <td style="padding:8px 6px;text-align:right;white-space:nowrap;">
          ${renderPriceCellHtml(it)}
        </td>
        <td style="padding:8px 6px;font-size:11px;color:#1e293b;">
          <span style="display:inline-block;padding:2px 7px;border-radius:6px;background:#dcfce7;border:1px solid #86efac;color:#166534;font-weight:700;font-size:10px;">
            ${escapeHtml(it.currentStatus)}
          </span>
          ${it.referenceNumbers && it.referenceNumbers !== '—' ? `<div style="margin-top:4px;"><strong>Ref #:</strong> <span style="font-family:monospace;">${escapeHtml(it.referenceNumbers)}</span></div>` : ''}
          ${it.siNumbers && it.siNumbers !== '—' ? `<div><strong>SI/DR #:</strong> <span style="font-family:monospace;">${escapeHtml(it.siNumbers)}</span></div>` : ''}
          ${it.claimStatus ? `<div style="color:#475569;"><strong>Status:</strong> ${escapeHtml(it.claimStatus)}</div>` : ''}
        </td>
        <td style="padding:8px 6px;font-size:11px;color:#334155;white-space:nowrap;">
          <div><strong>Driver:</strong> ${escapeHtml(it.driverDisplay || '—')}</div>
          <div style="margin-top:2px;"><strong>Picked Up:</strong> ${escapeHtml(it.pickupDateTime || '—')}</div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div style="overflow-x:auto;border:1px solid ${accentBorder};border-radius:10px;margin-top:8px;">
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:${headerBg};text-align:left;color:#334155;font-size:11px;text-transform:uppercase;">
            <th style="padding:8px 6px;text-align:center;width:36px;">SN</th>
            <th style="padding:8px 6px;">RMA # &amp; Filed</th>
            <th style="padding:8px 6px;">Product / SKU / Expiry / Reason</th>
            <th style="padding:8px 6px;text-align:right;">Qty &amp; Value (w/ VAT)</th>
            <th style="padding:8px 6px;">Resolution &amp; Ref / SI #</th>
            <th style="padding:8px 6px;">Driver &amp; Pickup Date/Time</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

export function buildWeeklySupplierReportEmailContent({
  group,
  dateWindow,
  isTestMode = false,
  nowDate = new Date(),
  attachFilename = ''
} = {}) {
  const supplierName = group?.supplierName || 'Supplier';
  const pending = group?.pendingPickup || [];
  const autoScrapped = group?.autoScrappedHeld || [];
  const notPickedUp = Array.isArray(group?.notPickedUp) ? group.notPickedUp : [...pending, ...autoScrapped];
  const alreadyPickedUp = Array.isArray(group?.alreadyPickedUp) ? group.alreadyPickedUp : (group?.completedResolved || []);
  const allItems = group?.allItems || [];

  const sumValue = (arr) => arr.reduce((acc, it) => acc + (Number(it.totalValueWithVat ?? it.totalValue) || 0), 0);
  const sumPieces = (arr) => arr.reduce((acc, it) => acc + (Number(it.totalPieces ?? it.qty) || 0), 0);

  const totalCount = allItems.length;
  const pendingCount = pending.length;
  const autoScrappedCount = autoScrapped.length;
  const notPickedUpCount = notPickedUp.length;
  const notPickedUpPieces = sumPieces(notPickedUp);
  const notPickedUpValue = sumValue(notPickedUp);
  const alreadyPickedUpCount = alreadyPickedUp.length;
  const alreadyPickedUpPieces = sumPieces(alreadyPickedUp);
  const alreadyPickedUpValue = sumValue(alreadyPickedUp);
  const unpricedCount = allItems.filter((it) => it.isUnpriced).length;

  const generatedAtDisplay = `${formatDateTimeYmdHm(nowDate)} PHT`;
  const rawSubject = `[Weekly RMA Summary] ${supplierName} — ${totalCount} RMA${totalCount === 1 ? '' : 's'} (${dateWindow?.startDate || ''} to ${dateWindow?.endDate || ''})`;
  const subject = formatTestEmailSubject(rawSubject, isTestMode);

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:900px;margin:0 auto;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#ffffff;padding:20px 24px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.8px;opacity:0.85;font-weight:700;">
          Pingcon Marketing Corp. &bull; Consolidated Weekly Supplier RMA Report
        </div>
        <h2 style="margin:6px 0 4px 0;font-size:20px;font-weight:800;">${escapeHtml(supplierName)}</h2>
        <div style="font-size:12px;opacity:0.9;">
          Report Period: <strong>${escapeHtml(dateWindow?.periodLabel || '')}</strong> &nbsp;|&nbsp; Generated: <strong>${escapeHtml(generatedAtDisplay)}</strong>
        </div>
      </div>

      <div style="padding:20px 20px;">
        <p style="margin:0 0 14px 0;font-size:13px;line-height:1.55;color:#334155;">
          Good day <strong>${escapeHtml(supplierName)}</strong> team,<br/>
          Below is your consolidated Return Merchandise Authorization (RMA) report, clearly organized into <strong>1. Not Picked Up Yet (Action Required)</strong> and <strong>2. Already Picked Up (Resolved &amp; Claimed)</strong>.
        </p>

        <!-- Responsive 2-Card Primary KPI Summary (Mobile-Safe: wraps cleanly on 390px viewports) -->
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
          <div style="flex:1 1 240px;background:#fff7ed;border:2px solid #f59e0b;border-radius:12px;padding:12px 14px;">
            <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:#9a3412;letter-spacing:0.4px;">
              1. Not Picked Up Yet (Action Required)
            </div>
            <div style="font-size:22px;font-weight:800;color:#7c2d12;margin-top:2px;">
              ${notPickedUpCount} <span style="font-size:13px;font-weight:600;color:#9a3412;">RMA${notPickedUpCount === 1 ? '' : 's'}</span>
            </div>
            <div style="font-size:12px;color:#7c2d12;font-weight:700;margin-top:2px;">
              ${notPickedUpPieces} pcs &bull; ${escapeHtml(formatPeso(notPickedUpValue))} (w/ VAT)
            </div>
            <div style="font-size:11px;color:#b45309;margin-top:4px;">
              ${pendingCount} within 10-day window &bull; ${autoScrappedCount} past 10-day (still held at warehouse)
            </div>
          </div>

          <div style="flex:1 1 240px;background:#ecfdf5;border:1px solid #6ee7b7;border-radius:12px;padding:12px 14px;">
            <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:#047857;letter-spacing:0.4px;">
              2. Already Picked Up (Resolved &amp; Claimed)
            </div>
            <div style="font-size:22px;font-weight:800;color:#065f46;margin-top:2px;">
              ${alreadyPickedUpCount} <span style="font-size:13px;font-weight:600;color:#047857;">RMA${alreadyPickedUpCount === 1 ? '' : 's'}</span>
            </div>
            <div style="font-size:12px;color:#065f46;font-weight:700;margin-top:2px;">
              ${alreadyPickedUpPieces} pcs &bull; ${escapeHtml(formatPeso(alreadyPickedUpValue))} (w/ VAT)
            </div>
            <div style="font-size:11px;color:#047857;margin-top:4px;">
              Debit Claims, Replacements, Credit Memos &amp; Closed
            </div>
          </div>
        </div>

        ${unpricedCount > 0 ? `
          <!-- Missing Price Warning Banner -->
          <div style="background:#fff1f2;border:1px solid #fda4af;border-left:4px solid #e11d48;border-radius:10px;padding:10px 14px;margin-bottom:18px;font-size:12px;color:#881337;line-height:1.5;">
            <strong>&#9888; Price Notice:</strong> <strong>${unpricedCount}</strong> item${unpricedCount === 1 ? '' : 's'} in this report currently ${unpricedCount === 1 ? 'has' : 'have'} no unit price recorded (<strong>₱0.00</strong>). Totals shown exclude unpriced items until pricing is updated.
          </div>
        ` : ''}

        <!-- GROUP 1: NOT PICKED UP YET (Prominently Highlighted) -->
        <div style="margin-bottom:22px;background:#fffbeb;border:2px solid #f59e0b;border-radius:12px;padding:14px 16px;">
          <h3 style="margin:0 0 6px 0;font-size:15px;font-weight:800;color:#92400e;">
            1. NOT PICKED UP YET &mdash; Action Required (${notPickedUpCount})
          </h3>
          <p style="margin:0 0 10px 0;font-size:12px;line-height:1.5;color:#78350f;">
            The items below are physically held at our warehouse and still need supplier driver collection.
          </p>

          ${pendingCount > 0 ? `
            <div style="margin-bottom:${autoScrappedCount > 0 ? '14px' : '0'};">
              <div style="font-size:12px;font-weight:800;color:#1e3a8a;border-left:4px solid #2563eb;padding-left:8px;margin-bottom:6px;">
                1A. Ready for Pickup &mdash; Within 10-Day Window (${pendingCount})
              </div>
              ${renderNotPickedUpTableHtml(pending, {
                accentBorder: '#93c5fd',
                headerBg: '#eff6ff',
                startSn: 1
              })}
            </div>
          ` : (autoScrappedCount === 0 ? `
            <p style="font-size:12px;color:#64748b;font-style:italic;margin:4px 0 0 0;">No pending items currently waiting for supplier pickup.</p>
          ` : '')}

          ${autoScrappedCount > 0 ? `
            <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:10px;padding:12px 14px;">
              <div style="font-size:12px;font-weight:800;color:#92400e;margin-bottom:4px;">
                1B. Past the 10-Day Pickup Window &mdash; Still Held at Warehouse, Available for Pickup (${autoScrappedCount})
              </div>
              <p style="margin:0 0 8px 0;font-size:11px;line-height:1.5;color:#78350f;">
                These item(s) have exceeded our standard 10-calendar-day pickup window. However, <strong>these physical units are still safely held at our warehouse and remain available for your team to pick up</strong>. Please coordinate with our warehouse team to schedule collection at your earliest convenience.
              </p>
              ${renderNotPickedUpTableHtml(autoScrapped, {
                accentBorder: '#f59e0b',
                headerBg: '#fde68a',
                startSn: pendingCount + 1
              })}
            </div>
          ` : ''}
        </div>

        <!-- GROUP 2: ALREADY PICKED UP (Resolved & Claimed) -->
        <div style="margin-bottom:20px;">
          <h3 style="margin:0;font-size:15px;font-weight:800;color:#065f46;border-left:4px solid #10b981;padding-left:10px;">
            2. ALREADY PICKED UP &mdash; Resolved &amp; Claimed (${alreadyPickedUpCount})
          </h3>
          ${renderAlreadyPickedUpTableHtml(alreadyPickedUp, {
            emptyLabel: 'No items picked up or resolved in this reporting period.',
            accentBorder: '#a7f3d0',
            headerBg: '#ecfdf5'
          })}
        </div>

        ${attachFilename ? `
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;font-size:12px;color:#475569;margin-top:12px;">
            &#128206; <strong>Attached Excel Summary:</strong> <span style="font-family:monospace;">${escapeHtml(attachFilename)}</span> (2 tabs: <strong>Not Picked Up</strong> &amp; <strong>Already Picked Up</strong>, unencrypted for convenient supplier reconciliation).
          </div>
        ` : ''}

        <div style="margin-top:18px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
          For pickup scheduling or reconciliation inquiries, please reply directly to this email thread.<br/>
          Pingcon Marketing Corp. &mdash; RMA &amp; Warehouse Operations
        </div>
      </div>
    </div>
  `;

  const textLines = [
    subject,
    `Report Period: ${dateWindow?.periodLabel || ''}`,
    `Generated: ${generatedAtDisplay}`,
    `Summary: Total ${totalCount} RMAs | Not Picked Up Yet: ${notPickedUpCount} (${pendingCount} within 10d, ${autoScrappedCount} past 10d still held) | Already Picked Up: ${alreadyPickedUpCount}${unpricedCount > 0 ? ` | WARNING: ${unpricedCount} item(s) missing price (₱0.00)` : ''}`,
    ...(unpricedCount > 0
      ? ['', `PRICE NOTICE: ${unpricedCount} item(s) currently have no unit price recorded (₱0.00). Totals exclude unpriced items until pricing is updated.`]
      : []),
    '',
    `--- 1. NOT PICKED UP YET — ACTION REQUIRED (${notPickedUpCount}) ---`,
    ...(notPickedUp.length > 0
      ? notPickedUp.map((it, idx) => `${idx + 1}. ${it.rmaNumber} | ${it.productName} (SKU: ${it.sku}, Exp: ${it.expiryDate}) | Qty: ${it.qty} ${it.unitName} (${it.isUnpriced ? 'PRICE PENDING ₱0.00' : formatPeso(it.totalValueWithVat)}) | ${it.pickupStatusLabel}`)
      : ['  None']),
    ...(autoScrappedCount > 0
      ? ['Note: Items past the 10-day window are still safely held at our warehouse and remain available for your team to pick up.']
      : []),
    '',
    `--- 2. ALREADY PICKED UP — RESOLVED & CLAIMED (${alreadyPickedUpCount}) ---`,
    ...(alreadyPickedUp.length > 0
      ? alreadyPickedUp.map((it, idx) => `${idx + 1}. ${it.rmaNumber} | ${it.productName} (SKU: ${it.sku}, Exp: ${it.expiryDate}) | Qty: ${it.qty} ${it.unitName} (${it.isUnpriced ? 'PRICE PENDING ₱0.00' : formatPeso(it.totalValueWithVat)}) | ${it.currentStatus} | Driver: ${it.driverDisplay} | Picked Up: ${it.pickupDateTime} | Ref: ${it.referenceNumbers}`)
      : ['  None'])
  ];

  return {
    subject,
    html,
    text: textLines.join('\n')
  };
}

function uint8ArrayToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...slice);
  }
  return btoa(bin);
}

/**
 * Builds an unencrypted, unfrozen, unmerged 2-tab `.xlsx` workbook as raw Uint8Array bytes:
 * - Tab 1: `Not Picked Up` (Column A = SN, within-window + past-10-day held items)
 * - Tab 2: `Already Picked Up` (Column A = SN, dedicated Driver Name & Pickup Date & Time)
 * Safe for direct browser Blob downloads and Node.js SMTP base64 attachment encoding.
 */
export function buildWeeklySupplierReportXlsxBytes({
  group,
  dateWindow,
  isTestMode = false,
  nowDate = new Date()
} = {}) {
  const supplierName = group?.supplierName || 'Supplier';
  const safeSupplier = supplierName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_').slice(0, 60);
  const endDate = dateWindow?.endDate || getManilaDateYmd(nowDate);
  const filename = `${isTestMode ? 'TEST_' : ''}Weekly_Supplier_RMA_Report_${safeSupplier}_${endDate}.xlsx`;

  const pending = Array.isArray(group?.pendingPickup) ? group.pendingPickup : [];
  const autoScrapped = Array.isArray(group?.autoScrappedHeld) ? group.autoScrappedHeld : [];
  const notPickedUpItems = Array.isArray(group?.notPickedUp) ? group.notPickedUp : [...pending, ...autoScrapped];
  const alreadyPickedUpItems = Array.isArray(group?.alreadyPickedUp)
    ? group.alreadyPickedUp
    : (Array.isArray(group?.completedResolved) ? group.completedResolved : []);

  const periodStr = dateWindow?.periodLabel || `${dateWindow?.startDate || ''} to ${endDate}`;
  const generatedStr = `${formatDateTimeYmdHm(nowDate)} PHT`;

  // TAB 1: Not Picked Up (Columns A-R)
  const notPickedUpColumns = [
    { header: 'SN', width: 7, type: 'number' },
    { header: 'Pickup Status', width: 32, type: 'text' },
    { header: 'RMA #', width: 22, type: 'text' },
    { header: 'Date Filed', width: 14, type: 'text' },
    { header: 'Product Name', width: 38, type: 'text' },
    { header: 'Expiration Date', width: 16, type: 'text' },
    { header: 'SKU', width: 16, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Qty', width: 10, type: 'number' },
    { header: 'Unit', width: 10, type: 'text' },
    { header: 'Total Pcs', width: 12, type: 'number' },
    { header: 'Unit Price (Non-VAT, PHP)', width: 22, type: 'currency' },
    { header: 'Unit Price (w/ 12% VAT, PHP)', width: 24, type: 'currency' },
    { header: 'Total Price (Non-VAT, PHP)', width: 22, type: 'currency' },
    { header: 'Total Price (w/ 12% VAT, PHP)', width: 24, type: 'currency' },
    { header: 'Price Status', width: 24, type: 'text' },
    { header: 'Defect / Return Reason', width: 26, type: 'text' },
    { header: 'Warehouse / Pickup Notes', width: 40, type: 'text' }
  ];

  let npQty = 0;
  let npPcs = 0;
  let npNonVat = 0;
  let npWithVat = 0;
  let npUnpriced = 0;
  const npRows = [];
  const npTints = [];

  notPickedUpItems.forEach((it, idx) => {
    const qty = Number(it.qty) || 0;
    const totalPcs = Number(it.totalPieces ?? it.qty) || 0;
    const uNonVat = Number(it.unitPriceNonVat ?? 0) || 0;
    const uWithVat = Number(it.unitPriceWithVat ?? it.unitPrice ?? 0) || 0;
    const tNonVat = Number(it.totalValueNonVat ?? 0) || 0;
    const tWithVat = Number(it.totalValueWithVat ?? it.totalValue ?? 0) || 0;
    npQty += qty;
    npPcs += totalPcs;
    npNonVat += tNonVat;
    npWithVat += tWithVat;
    if (it.isUnpriced) npUnpriced += 1;

    npRows.push([
      idx + 1,
      it.pickupStatusLabel || it.currentStatus,
      it.rmaNumber,
      it.reportDate,
      it.productName,
      it.expiryDate || 'N/A',
      it.sku,
      it.barcode,
      qty,
      it.unitName,
      totalPcs,
      Number(uNonVat.toFixed(2)),
      Number(uWithVat.toFixed(2)),
      Number(tNonVat.toFixed(2)),
      Number(tWithVat.toFixed(2)),
      it.priceStatus || (it.isUnpriced ? 'MISSING PRICE (₱0.00)' : 'Priced'),
      it.reason,
      it.warehouseNote || it.pickupDetails
    ]);
    npTints.push(it.isUnpriced ? 'rose' : (it.isPast10DaysHeld ? 'amber' : ''));
  });

  if (npRows.length > 0) {
    npRows.push([
      '',
      'TOTAL',
      `${notPickedUpItems.length} RMA(s)`,
      '',
      '',
      '',
      '',
      '',
      npQty,
      '',
      npPcs,
      '',
      '',
      Number(npNonVat.toFixed(2)),
      Number(npWithVat.toFixed(2)),
      npUnpriced > 0 ? `${npUnpriced} UNPRICED` : 'All Priced',
      '',
      ''
    ]);
    npTints.push('total');
  } else {
    npRows.push(['', 'No items currently waiting for supplier pickup.', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    npTints.push('');
  }

  const npSubtitle = `Period: ${periodStr} | Generated: ${generatedStr} | Not Picked Up: ${notPickedUpItems.length} (${pending.length} within 10d, ${autoScrapped.length} past 10d still held)${npUnpriced > 0 ? ` | WARNING: ${npUnpriced} unpriced item(s) — totals exclude unpriced items until priced` : ''}`;

  const notPickedUpSheetXml = buildTableWorksheetXml({
    title: `${isTestMode ? '[TEST] ' : ''}NOT PICKED UP YET — ${supplierName}`,
    subtitle: npSubtitle,
    columns: notPickedUpColumns,
    rows: npRows,
    rowTints: npTints,
    tabSelected: true
  });

  // TAB 2: Already Picked Up (Columns A-V)
  const alreadyPickedUpColumns = [
    { header: 'SN', width: 7, type: 'number' },
    { header: 'Resolution / Pickup Type', width: 28, type: 'text' },
    { header: 'RMA #', width: 22, type: 'text' },
    { header: 'Date Filed', width: 14, type: 'text' },
    { header: 'Pickup Date & Time', width: 20, type: 'text' },
    { header: 'Driver Name', width: 26, type: 'text' },
    { header: 'Reference / Claim #', width: 24, type: 'text' },
    { header: 'SI / DR #(s)', width: 22, type: 'text' },
    { header: 'Claim Status', width: 16, type: 'text' },
    { header: 'Product Name', width: 38, type: 'text' },
    { header: 'Expiration Date', width: 16, type: 'text' },
    { header: 'SKU', width: 16, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Qty', width: 10, type: 'number' },
    { header: 'Unit', width: 10, type: 'text' },
    { header: 'Total Pcs', width: 12, type: 'number' },
    { header: 'Unit Price (Non-VAT, PHP)', width: 22, type: 'currency' },
    { header: 'Unit Price (w/ 12% VAT, PHP)', width: 24, type: 'currency' },
    { header: 'Total Price (Non-VAT, PHP)', width: 22, type: 'currency' },
    { header: 'Total Price (w/ 12% VAT, PHP)', width: 24, type: 'currency' },
    { header: 'Price Status', width: 24, type: 'text' },
    { header: 'Defect / Return Reason', width: 26, type: 'text' }
  ];

  let apQty = 0;
  let apPcs = 0;
  let apNonVat = 0;
  let apWithVat = 0;
  let apUnpriced = 0;
  const apRows = [];
  const apTints = [];

  alreadyPickedUpItems.forEach((it, idx) => {
    const qty = Number(it.qty) || 0;
    const totalPcs = Number(it.totalPieces ?? it.qty) || 0;
    const uNonVat = Number(it.unitPriceNonVat ?? 0) || 0;
    const uWithVat = Number(it.unitPriceWithVat ?? it.unitPrice ?? 0) || 0;
    const tNonVat = Number(it.totalValueNonVat ?? 0) || 0;
    const tWithVat = Number(it.totalValueWithVat ?? it.totalValue ?? 0) || 0;
    apQty += qty;
    apPcs += totalPcs;
    apNonVat += tNonVat;
    apWithVat += tWithVat;
    if (it.isUnpriced) apUnpriced += 1;

    apRows.push([
      idx + 1,
      it.currentStatus,
      it.rmaNumber,
      it.reportDate,
      it.pickupDateTime || '—',
      it.driverDisplay || '—',
      it.referenceNumbers || '—',
      it.siNumbers || '—',
      it.claimStatus || 'Closed',
      it.productName,
      it.expiryDate || 'N/A',
      it.sku,
      it.barcode,
      qty,
      it.unitName,
      totalPcs,
      Number(uNonVat.toFixed(2)),
      Number(uWithVat.toFixed(2)),
      Number(tNonVat.toFixed(2)),
      Number(tWithVat.toFixed(2)),
      it.priceStatus || (it.isUnpriced ? 'MISSING PRICE (₱0.00)' : 'Priced'),
      it.reason
    ]);
    apTints.push(it.isUnpriced ? 'rose' : '');
  });

  if (apRows.length > 0) {
    apRows.push([
      '',
      'TOTAL',
      `${alreadyPickedUpItems.length} RMA(s)`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      apQty,
      '',
      apPcs,
      '',
      '',
      Number(apNonVat.toFixed(2)),
      Number(apWithVat.toFixed(2)),
      apUnpriced > 0 ? `${apUnpriced} UNPRICED` : 'All Priced',
      ''
    ]);
    apTints.push('total');
  } else {
    apRows.push(['', 'No items picked up or resolved in this reporting period.', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    apTints.push('');
  }

  const apSubtitle = `Period: ${periodStr} | Generated: ${generatedStr} | Already Picked Up / Resolved: ${alreadyPickedUpItems.length}${apUnpriced > 0 ? ` | WARNING: ${apUnpriced} unpriced item(s) — totals exclude unpriced items until priced` : ''}`;

  const alreadyPickedUpSheetXml = buildTableWorksheetXml({
    title: `${isTestMode ? '[TEST] ' : ''}ALREADY PICKED UP & RESOLVED — ${supplierName}`,
    subtitle: apSubtitle,
    columns: alreadyPickedUpColumns,
    rows: apRows,
    rowTints: apTints,
    tabSelected: false
  });

  const bytes = buildMultiSheetWorkbookBytes({
    sheets: [
      { name: 'Not Picked Up', sheetXml: notPickedUpSheetXml },
      { name: 'Already Picked Up', sheetXml: alreadyPickedUpSheetXml }
    ],
    stylesXml: buildTableStylesXml()
  });

  return {
    filename,
    bytes,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };
}

/**
 * Builds an unencrypted, unfrozen, unmerged `.xlsx` email attachment (base64)
 * summarizing all RMAs in the supplier's weekly report.
 */
export function buildWeeklySupplierReportXlsxAttachment({
  group,
  dateWindow,
  isTestMode = false,
  nowDate = new Date()
} = {}) {
  const { filename, bytes, contentType } = buildWeeklySupplierReportXlsxBytes({
    group,
    dateWindow,
    isTestMode,
    nowDate
  });
  return {
    filename,
    content: uint8ArrayToBase64(bytes),
    encoding: 'base64',
    contentType
  };
}
