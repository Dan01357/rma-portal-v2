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
import { buildTableXlsxBytes } from './exportXlsx.js';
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
  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const disp = String(report.disposition || meta.simple_rtv_disposition || '').toLowerCase();
  const res = String(meta.workflow_resolution || '').toLowerCase();
  return disp.includes('scrap') || disp.includes('dispose') || res.startsWith('scrapped');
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

function resolveSupplierNameForReport(report, catalogProducts = []) {
  const meta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const candidates = [
    report?.supplier_name,
    meta?.supplier_pickup?.supplier_name,
    meta?.follow_up?.supplier_name
  ];
  for (const c of candidates) {
    if (isRealSupplierName(c)) return String(c).trim();
  }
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

  const autoScrapped = isAutoScrappedReport(report);
  const manuallyScrapped = isManuallyScrappedReport(report);
  const isResolved = String(report?.status || '').toLowerCase() === 'resolved' ||
    String(report?.status || '').toLowerCase() === 'closed' ||
    Boolean(wf.step4?.isClosed);

  let section = 'pending_pickup';
  if (autoScrapped) {
    section = 'auto_scrapped_held';
  } else if (isResolved || manuallyScrapped) {
    section = 'completed_resolved';
  }

  // Resolution / Claim / Replacement / Credit status & references
  const workflowRes = String(meta.workflow_resolution || '').toLowerCase();
  const disp = String(report?.disposition || pickup.disposition || meta.simple_rtv_disposition || '').trim();
  let resolutionType = 'Awaiting Supplier Pickup';
  if (autoScrapped) {
    resolutionType = 'Past 10-Day Window (Auto-Closed — Still Held at Warehouse)';
  } else if (manuallyScrapped) {
    resolutionType = 'Scrapped / Disposed (No Longer Available for Pickup)';
  } else if (workflowRes.includes('debit') || disp.toLowerCase().includes('debit') || disp.toLowerCase() === 'supplier_credit' || matchedClaim) {
    resolutionType = 'Debit Claim';
  } else if (workflowRes.includes('replace') || disp.toLowerCase().includes('replace') || disp.toLowerCase() === 'supplier_exchange' || matchedReplacement) {
    resolutionType = 'Replacement';
  } else if (workflowRes.includes('credit') || disp.toLowerCase().includes('credit')) {
    resolutionType = 'Credit Memo';
  } else if (workflowRes.includes('restock') || disp.toLowerCase().includes('restock')) {
    resolutionType = 'Restocked to Good Stock';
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
    meta.credit_memo_ref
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
    matchedClaim?.status || matchedReplacement?.status || (pickup.picked_up_at ? 'Picked Up' : '')
  );

  const warehouseLocation = autoScrapped
    ? `${report?.warehouse_location || 'Warehouse Holding Area'} (Still Physically Held — Available for Pickup)`
    : (manuallyScrapped
        ? 'Disposed / No Longer Held'
        : (report?.warehouse_location || 'Receiving / Warehouse'));

  const pickupDetailsParts = [];
  if (pickup.picked_up_at) {
    pickupDetailsParts.push(`Picked up ${formatDateTimeYmdHm(pickup.picked_up_at)}`);
  }
  if (pickup.driver_name) pickupDetailsParts.push(`Driver: ${pickup.driver_name}`);
  if (pickup.truck_plate) pickupDetailsParts.push(`Plate: ${pickup.truck_plate}`);
  if (!pickup.picked_up_at && !manuallyScrapped) {
    pickupDetailsParts.push(autoScrapped
      ? 'Past 10-day window — physically held at warehouse, coordinate pickup'
      : `Ready for pickup (${wf.step2?.text || 'Waiting for Pickup'})`);
  }

  return {
    id: report?.id || rmaNum,
    rmaNumber: rmaNum || 'N/A',
    section,
    autoScrapped,
    manuallyScrapped,
    isResolved,
    reportDate: formatDateYmd(report?.created_at) || '—',
    resolvedDate: formatDateYmd(
      pickup.picked_up_at ||
      meta.resolved_at ||
      fu.auto_disposed_at ||
      matchedClaim?.updated_at ||
      matchedClaim?.created_at ||
      matchedReplacement?.updated_at ||
      matchedReplacement?.created_at ||
      (isResolved ? (report?.updated_at || report?.inspected_at) : '')
    ) || '—',
    productName: String(report?.name || 'Unnamed Product').trim(),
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
    step1Text: wf.step1?.dateDisplay || formatDateYmd(report?.created_at) || '—',
    step2Text: wf.step2?.text || '—',
    step3Text: wf.step3?.dateDisplay || 'Pending',
    step4Text: wf.step4?.dateDisplay || (isResolved ? 'Closed' : 'Open'),
    claimStatus: claimStatus || (isResolved ? 'Closed' : 'Pending'),
    referenceNumbers: refNumbers.join(', ') || '—',
    siNumbers: siNumbers.join(', ') || '—',
    warehouseLocation,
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
    const autoScrapped = isAutoScrappedReport(report);
    const isResolved = String(report.status || '').toLowerCase() === 'resolved' ||
      String(report.status || '').toLowerCase() === 'closed';
    const rmaKey = String(report?.rma_number || '').trim().toUpperCase();
    const matchedClaim = supplierClaimsByRma.get(rmaKey) || null;
    const matchedReplacement = replacementsByRma.get(rmaKey) || null;

    const inWindow = supWindow.rangeMode === 'all_time'
      ? true
      : isReportInDateWindow(report, supWindow.startDate, supWindow.endDate, {
          matchedClaim,
          matchedReplacement
        });

    // Inclusion rules:
    // 1. Always include if activity falls inside the configured date window (or All Time)
    // 2. If includeAllActivePending is ON, include any still-open/awaiting-pickup RMA regardless of age
    // 3. If includeAutoScrappedHeldSection is ON, include auto-scrapped items still physically held at warehouse
    if (!inWindow) {
      if (cfg.includeAllActivePending && !isResolved && !autoScrapped) {
        // include still-open awaiting pickup item
      } else if (cfg.includeAutoScrappedHeldSection && autoScrapped) {
        // include auto-scrapped item still physically held at warehouse
      } else {
        continue;
      }
    }
    if (autoScrapped && !cfg.includeAutoScrappedHeldSection) {
      continue;
    }

    const projected = projectRmaForWeeklySupplierReport(report, {
      catalogProducts,
      supplierClaimsByRma,
      replacementsByRma,
      supplierDirectory,
      nowDate
    });

    if (!groups.has(supplierKey)) {
      groups.set(supplierKey, {
        supplierKey,
        supplierName,
        effectiveDateWindow: supWindow,
        pendingPickup: [],
        completedResolved: [],
        autoScrappedHeld: [],
        allItems: [],
        sourceReports: [],
        totalValueNonVat: 0,
        totalValueWithVat: 0,
        debitClaimsCount: 0,
        replacementsCount: 0,
        _claimNums: new Set(),
        _replacementRefs: new Set()
      });
    }

    const grp = groups.get(supplierKey);
    grp.allItems.push(projected);
    grp.sourceReports.push(report);
    grp.totalValueNonVat = Number((grp.totalValueNonVat + (Number(projected.totalValueNonVat) || 0)).toFixed(2));
    grp.totalValueWithVat = Number((grp.totalValueWithVat + (Number(projected.totalValueWithVat) || 0)).toFixed(2));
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
    } else if (projected.section === 'auto_scrapped_held') {
      grp.autoScrappedHeld.push(projected);
    } else {
      grp.completedResolved.push(projected);
    }
  }

  const sortedGroups = Array.from(groups.values())
    .map(({ _claimNums, _replacementRefs, ...rest }) => rest)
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

function renderSectionTableHtml(items = [], { emptyLabel = 'None', accentBorder = '#cbd5e1', headerBg = '#f1f5f9' } = {}) {
  if (!items.length) {
    return `<p style="font-size:12px;color:#64748b;font-style:italic;margin:6px 0 0 0;">${escapeHtml(emptyLabel)}</p>`;
  }
  const rows = items.map((it) => `
    <tr style="border-bottom:1px solid #e2e8f0;vertical-align:top;">
      <td style="padding:8px 6px;font-family:monospace;font-weight:700;white-space:nowrap;color:#0f172a;">
        ${escapeHtml(it.rmaNumber)}<br/>
        <span style="font-size:10px;font-weight:400;color:#64748b;">Filed: ${escapeHtml(it.reportDate)}</span>
      </td>
      <td style="padding:8px 6px;color:#0f172a;">
        <div style="font-weight:700;">${escapeHtml(it.productName)}</div>
        <div style="font-size:11px;color:#475569;font-family:monospace;">SKU: ${escapeHtml(it.sku)} | Barcode: ${escapeHtml(it.barcode)}</div>
        <div style="font-size:11px;color:#64748b;margin-top:2px;">Reason: ${escapeHtml(it.reason)}${it.explanation ? ` — ${escapeHtml(it.explanation)}` : ''}</div>
      </td>
      <td style="padding:8px 6px;text-align:right;white-space:nowrap;">
        <div style="font-weight:700;">${it.qty} ${escapeHtml(it.unitName)}</div>
        <div style="font-size:11px;color:#475569;">@${escapeHtml(formatPeso(it.unitPrice))}</div>
        <div style="font-size:11px;font-weight:700;color:#0f172a;">${escapeHtml(formatPeso(it.totalValue))}</div>
      </td>
      <td style="padding:8px 6px;font-size:11px;color:#1e293b;">
        <div style="font-weight:700;margin-bottom:3px;">${escapeHtml(it.currentStatus)}</div>
        <div><strong>1.</strong> Filed: ${escapeHtml(it.step1Text)}</div>
        <div><strong>2.</strong> Follow-Up: ${escapeHtml(it.step2Text)}</div>
        <div><strong>3.</strong> Pickup: ${escapeHtml(it.step3Text)}</div>
        <div><strong>4.</strong> Closure: ${escapeHtml(it.step4Text)}</div>
      </td>
      <td style="padding:8px 6px;font-size:11px;color:#334155;">
        <div><strong>Claim/Ref:</strong> ${escapeHtml(it.referenceNumbers)}</div>
        ${it.siNumbers && it.siNumbers !== '—' ? `<div><strong>SI/DR:</strong> ${escapeHtml(it.siNumbers)}</div>` : ''}
        <div><strong>Ledger:</strong> ${escapeHtml(it.claimStatus)}</div>
        <div style="margin-top:3px;"><strong>Location:</strong> ${escapeHtml(it.warehouseLocation)}</div>
        <div style="color:#475569;">${escapeHtml(it.pickupDetails)}</div>
      </td>
    </tr>
  `).join('');

  return `
    <div style="overflow-x:auto;border:1px solid ${accentBorder};border-radius:10px;margin-top:8px;">
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:${headerBg};text-align:left;color:#334155;font-size:11px;text-transform:uppercase;">
            <th style="padding:8px 6px;">RMA # &amp; Date</th>
            <th style="padding:8px 6px;">Product / SKU / Defect</th>
            <th style="padding:8px 6px;text-align:right;">Qty &amp; Value</th>
            <th style="padding:8px 6px;">Status &amp; Step 1–4</th>
            <th style="padding:8px 6px;">Claim / Pickup / Warehouse</th>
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
  const completed = group?.completedResolved || [];
  const autoScrapped = group?.autoScrappedHeld || [];
  const allItems = group?.allItems || [];

  const sumValue = (arr) => arr.reduce((acc, it) => acc + (Number(it.totalValue) || 0), 0);
  const sumQty = (arr) => arr.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);

  const totalCount = allItems.length;
  const totalValue = sumValue(allItems);
  const pendingCount = pending.length;
  const pendingValue = sumValue(pending);
  const completedCount = completed.length;
  const autoScrappedCount = autoScrapped.length;

  const generatedAtDisplay = `${formatDateTimeYmdHm(nowDate)} PHT`;
  const rawSubject = `[Weekly RMA Summary] ${supplierName} — ${totalCount} RMA${totalCount === 1 ? '' : 's'} (${dateWindow?.startDate || ''} to ${dateWindow?.endDate || ''})`;
  const subject = formatTestEmailSubject(rawSubject, isTestMode);

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:860px;margin:0 auto;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#ffffff;padding:20px 24px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.8px;opacity:0.85;font-weight:700;">
          Pingcon Marketing Corp. • Consolidated Weekly Supplier RMA Report
        </div>
        <h2 style="margin:6px 0 4px 0;font-size:20px;font-weight:800;">${escapeHtml(supplierName)}</h2>
        <div style="font-size:12px;opacity:0.9;">
          Report Period: <strong>${escapeHtml(dateWindow?.periodLabel || '')}</strong> &nbsp;|&nbsp; Generated: <strong>${escapeHtml(generatedAtDisplay)}</strong>
        </div>
      </div>

      <div style="padding:20px 24px;">
        <p style="margin:0 0 14px 0;font-size:13px;line-height:1.55;color:#334155;">
          Good day <strong>${escapeHtml(supplierName)}</strong> team,<br/>
          Below is your consolidated weekly Return Merchandise Authorization (RMA) status report summarizing all active items awaiting pickup, recently resolved claims/replacements, and any items past the 10-day window still physically held at our warehouse.
        </p>

        <!-- KPI Strip -->
        <table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 18px -8px;">
          <tr>
            <td style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;width:25%;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#64748b;">Total RMAs</div>
              <div style="font-size:18px;font-weight:800;color:#0f172a;">${totalCount}</div>
              <div style="font-size:11px;color:#475569;">${sumQty(allItems)} pcs • ${escapeHtml(formatPeso(totalValue))}</div>
            </td>
            <td style="background:#eff6ff;border:1px solid #93c5fd;border-radius:10px;padding:10px 12px;width:25%;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#1d4ed8;">Ready / Waiting Pickup</div>
              <div style="font-size:18px;font-weight:800;color:#1e3a8a;">${pendingCount}</div>
              <div style="font-size:11px;color:#1e40af;">${escapeHtml(formatPeso(pendingValue))}</div>
            </td>
            <td style="background:#ecfdf5;border:1px solid #6ee7b7;border-radius:10px;padding:10px 12px;width:25%;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#047857;">Completed / Resolved</div>
              <div style="font-size:18px;font-weight:800;color:#065f46;">${completedCount}</div>
              <div style="font-size:11px;color:#047857;">Claims / Replacements / Closed</div>
            </td>
            <td style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:10px 12px;width:25%;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#b45309;">Past 10-Day (Still Held)</div>
              <div style="font-size:18px;font-weight:800;color:#92400e;">${autoScrappedCount}</div>
              <div style="font-size:11px;color:#92400e;">Available at Warehouse</div>
            </td>
          </tr>
        </table>

        <!-- Section A -->
        <div style="margin-bottom:20px;">
          <h3 style="margin:0;font-size:14px;font-weight:800;color:#1e3a8a;border-left:4px solid #2563eb;padding-left:10px;">
            Section A: Action Required — Items Ready / Waiting for Supplier Pickup (${pendingCount})
          </h3>
          ${renderSectionTableHtml(pending, {
            emptyLabel: 'No pending items currently waiting for supplier pickup.',
            accentBorder: '#bfdbfe',
            headerBg: '#eff6ff'
          })}
        </div>

        <!-- Section B -->
        <div style="margin-bottom:20px;">
          <h3 style="margin:0;font-size:14px;font-weight:800;color:#065f46;border-left:4px solid #10b981;padding-left:10px;">
            Section B: Completed / Resolved RMAs — Debit Claim, Replacement, Credit &amp; Closed (${completedCount})
          </h3>
          ${renderSectionTableHtml(completed, {
            emptyLabel: 'No completed or resolved RMAs in this reporting period.',
            accentBorder: '#a7f3d0',
            headerBg: '#ecfdf5'
          })}
        </div>

        <!-- Section C (Auto-Scrapped Only — Physically Held at Warehouse) -->
        ${autoScrappedCount > 0 ? `
          <div style="margin-bottom:20px;background:#fffbeb;border:1px solid #f59e0b;border-radius:12px;padding:14px 16px;">
            <h3 style="margin:0 0 8px 0;font-size:14px;font-weight:800;color:#92400e;">
              Section C: Items Past the 10-Day Pickup Window (Still Held at Warehouse — Available for Pickup) (${autoScrappedCount})
            </h3>
            <p style="margin:0 0 10px 0;font-size:12px;line-height:1.55;color:#78350f;">
              The following RMA item(s) have exceeded our standard 10-calendar-day pickup window and were automatically closed in our system (status: <strong>Past Retention Window / Auto-Closed</strong>). However, <strong>these physical units are still safely held at our warehouse and remain available for your team to pick up</strong>. Please coordinate with our warehouse team to schedule collection at your earliest convenience so we can release them to your driver.
            </p>
            ${renderSectionTableHtml(autoScrapped, {
              emptyLabel: '',
              accentBorder: '#fcd34d',
              headerBg: '#fef3c7'
            })}
          </div>
        ` : ''}

        ${attachFilename ? `
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;font-size:12px;color:#475569;margin-top:12px;">
            📎 <strong>Attached Excel Summary:</strong> <span style="font-family:monospace;">${escapeHtml(attachFilename)}</span> (unencrypted for convenient supplier reconciliation).
          </div>
        ` : ''}

        <div style="margin-top:18px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
          For pickup scheduling or reconciliation inquiries, please reply directly to this email thread.<br/>
          Pingcon Marketing Corp. — RMA &amp; Warehouse Operations
        </div>
      </div>
    </div>
  `;

  const textLines = [
    subject,
    `Report Period: ${dateWindow?.periodLabel || ''}`,
    `Generated: ${generatedAtDisplay}`,
    `Totals: ${totalCount} RMAs | Waiting Pickup: ${pendingCount} | Completed/Resolved: ${completedCount} | Past 10-Day (Still Held at Warehouse): ${autoScrappedCount}`,
    '',
    `--- SECTION A: ACTION REQUIRED — READY / WAITING FOR PICKUP (${pendingCount}) ---`,
    ...(pending.length > 0
      ? pending.map((it) => `• ${it.rmaNumber} | ${it.productName} (SKU: ${it.sku}) | Qty: ${it.qty} ${it.unitName} (${formatPeso(it.totalValue)}) | ${it.step2Text} | Loc: ${it.warehouseLocation}`)
      : ['  None']),
    '',
    `--- SECTION B: COMPLETED / RESOLVED RMAs (${completedCount}) ---`,
    ...(completed.length > 0
      ? completed.map((it) => `• ${it.rmaNumber} | ${it.productName} (SKU: ${it.sku}) | Qty: ${it.qty} ${it.unitName} (${formatPeso(it.totalValue)}) | ${it.currentStatus} | Ref: ${it.referenceNumbers} | Ledger: ${it.claimStatus}`)
      : ['  None'])
  ];

  if (autoScrappedCount > 0) {
    textLines.push(
      '',
      `--- SECTION C: ITEMS PAST 10-DAY PICKUP WINDOW (STILL HELD AT WAREHOUSE — AVAILABLE FOR PICKUP) (${autoScrappedCount}) ---`,
      'Note: Although these items were auto-closed after 10 days, the physical units are still safely held at our warehouse and remain available for your team to pick up.',
      ...autoScrapped.map((it) => `• ${it.rmaNumber} | ${it.productName} (SKU: ${it.sku}) | Qty: ${it.qty} ${it.unitName} (${formatPeso(it.totalValue)}) | Auto-Closed: ${it.resolvedDate} | Loc: ${it.warehouseLocation}`)
    );
  }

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
 * Builds an unencrypted, unfrozen, unmerged `.xlsx` workbook as raw Uint8Array bytes
 * using the repo's verified zero-dependency OOXML builder (`buildTableXlsxBytes`).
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

  const columns = [
    { header: 'Section', width: 32, type: 'text' },
    { header: 'RMA #', width: 22, type: 'text' },
    { header: 'Report Date', width: 14, type: 'text' },
    { header: 'Resolved / Auto-Closed Date', width: 18, type: 'text' },
    { header: 'Product Name', width: 34, type: 'text' },
    { header: 'SKU', width: 16, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Qty', width: 10, type: 'number' },
    { header: 'Unit', width: 10, type: 'text' },
    { header: 'Total Pcs', width: 12, type: 'number' },
    { header: 'Unit Price (Non-VAT, PHP)', width: 20, type: 'currency' },
    { header: 'Unit Price (w/ 12% VAT, PHP)', width: 22, type: 'currency' },
    { header: 'Total Price (Non-VAT, PHP)', width: 22, type: 'currency' },
    { header: 'Total Price (w/ 12% VAT, PHP)', width: 24, type: 'currency' },
    { header: 'Defect Reason', width: 22, type: 'text' },
    { header: 'Current Status', width: 32, type: 'text' },
    { header: 'Step 1 (Filed)', width: 16, type: 'text' },
    { header: 'Step 2 (Follow-Up)', width: 24, type: 'text' },
    { header: 'Step 3 (Pickup)', width: 18, type: 'text' },
    { header: 'Step 4 (Closure)', width: 18, type: 'text' },
    { header: 'Claim / Ledger Status', width: 18, type: 'text' },
    { header: 'Reference #(s)', width: 24, type: 'text' },
    { header: 'SI / DR #(s)', width: 22, type: 'text' },
    { header: 'Warehouse Location', width: 28, type: 'text' },
    { header: 'Pickup / Warehouse Notes', width: 36, type: 'text' }
  ];

  const sectionLabelMap = {
    pending_pickup: 'A - Waiting for Pickup',
    completed_resolved: 'B - Completed / Resolved',
    auto_scrapped_held: 'C - Past 10-Day Window (Still Held at Warehouse)'
  };

  const items = Array.isArray(group?.allItems) ? group.allItems : [];
  let sumQty = 0;
  let sumPieces = 0;
  let sumNonVat = 0;
  let sumWithVat = 0;

  const dataRows = items.map((it) => {
    const qty = Number(it.qty) || 0;
    const totalPcs = Number(it.totalPieces ?? it.qty) || 0;
    const uNonVat = Number(it.unitPriceNonVat ?? 0) || 0;
    const uWithVat = Number(it.unitPriceWithVat ?? it.unitPrice ?? 0) || 0;
    const tNonVat = Number(it.totalValueNonVat ?? 0) || 0;
    const tWithVat = Number(it.totalValueWithVat ?? it.totalValue ?? 0) || 0;
    sumQty += qty;
    sumPieces += totalPcs;
    sumNonVat += tNonVat;
    sumWithVat += tWithVat;

    return [
      sectionLabelMap[it.section] || it.section,
      it.rmaNumber,
      it.reportDate,
      it.resolvedDate,
      it.productName,
      it.sku,
      it.barcode,
      qty,
      it.unitName,
      totalPcs,
      Number(uNonVat.toFixed(2)),
      Number(uWithVat.toFixed(2)),
      Number(tNonVat.toFixed(2)),
      Number(tWithVat.toFixed(2)),
      it.reason,
      it.currentStatus,
      it.step1Text,
      it.step2Text,
      it.step3Text,
      it.step4Text,
      it.claimStatus,
      it.referenceNumbers,
      it.siNumbers,
      it.warehouseLocation,
      it.pickupDetails
    ];
  });

  if (dataRows.length > 0) {
    dataRows.push([
      'TOTAL',
      `${items.length} RMA(s)`,
      '',
      '',
      '',
      '',
      '',
      sumQty,
      '',
      sumPieces,
      '',
      '',
      Number(sumNonVat.toFixed(2)),
      Number(sumWithVat.toFixed(2)),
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
      ''
    ]);
  }

  const pendingCount = group?.pendingPickup?.length || 0;
  const completedCount = group?.completedResolved?.length || 0;
  const heldCount = group?.autoScrappedHeld?.length || 0;

  const bytes = buildTableXlsxBytes({
    sheetName: 'Weekly RMA Report',
    title: `${isTestMode ? '[TEST] ' : ''}Weekly Consolidated Supplier RMA Report — ${supplierName}`,
    subtitle: `Period: ${dateWindow?.periodLabel || `${dateWindow?.startDate || ''} to ${endDate}`} | Generated: ${formatDateTimeYmdHm(nowDate)} PHT | Waiting Pickup: ${pendingCount} | Completed/Resolved: ${completedCount} | Past 10-Day Held: ${heldCount}`,
    columns,
    rows: dataRows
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
