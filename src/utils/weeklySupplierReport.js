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
import { escapeXml, colToLetter, buildStoredZip } from './exportXlsx.js';
import {
  formatDateYmd,
  formatDateTimeYmdHm,
  formatPeso,
  formatTestEmailSubject,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  isRealSupplierName,
  cleanExplanationText
} from './rmaHelpers.js';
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
export const WEEKLY_SUPPLIER_REPORT_LOGS_KEY = 'weekly_supplier_report_run_logs';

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
  rangeMode: 'rolling_days', // 'rolling_days' | 'custom'
  rollingDays: 7, // Past 7 days (weekly)
  customStartDate: '',
  customEndDate: '',
  includeAllActivePending: true, // Also include open/awaiting-pickup RMAs filed >7 days ago
  includeAutoScrappedHeldSection: true // Dedicated Section C for Auto-Scrapped items still held at warehouse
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

export function parseWeeklySupplierReportConfig(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG };
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG };
  }
  const dayNum = Number(obj.dayOfWeek);
  const validDay = Number.isInteger(dayNum) && dayNum >= 0 && dayNum <= 6 ? dayNum : 2;
  const rollingDays = Math.max(1, Math.min(365, parseInt(obj.rollingDays, 10) || 7));
  const rangeMode = String(obj.rangeMode || 'rolling_days').toLowerCase() === 'custom' ? 'custom' : 'rolling_days';

  return {
    enabled: obj.enabled !== false,
    dayOfWeek: validDay,
    sendTimePht: normalizeTimeHhmm(obj.sendTimePht, '13:00'),
    rangeMode,
    rollingDays,
    customStartDate: sanitizeYmd(obj.customStartDate),
    customEndDate: sanitizeYmd(obj.customEndDate),
    includeAllActivePending: obj.includeAllActivePending !== false,
    includeAutoScrappedHeldSection: obj.includeAutoScrappedHeldSection !== false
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
  nowDate = new Date()
} = {}) {
  const cfg = parseWeeklySupplierReportConfig(config);
  const todayManila = getManilaDateYmd(nowDate);
  const cleanOverrideStart = sanitizeYmd(overrideStartDate);
  const cleanOverrideEnd = sanitizeYmd(overrideEndDate);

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

  const effectiveMode = String(overrideRangeMode || cfg.rangeMode || 'rolling_days').toLowerCase();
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

function isReportInDateWindow(report, startDate, endDate) {
  const meta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const candidates = [
    report?.created_at,
    report?.updated_at,
    meta?.resolved_at,
    meta?.supplier_pickup?.picked_up_at,
    meta?.follow_up?.auto_disposed_at
  ]
    .map((v) => (v ? formatDateYmd(v) : ''))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return candidates.some((d) => d >= startDate && d <= endDate);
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
  if (s === 'settled' || s === 'deducted' || s === 'completed' || s === 'received' || s === 'closed') return 'Settled';
  if (s === 'generated' || s === 'pending' || s === 'issued' || s === 'open') return 'Generated / Pending Settlement';
  if (s === 'cancelled' || s === 'void' || s === 'voided') return 'Cancelled';
  return rawStatus;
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

  const qty = Math.max(1, Number(report?.quantity || report?.total_quantity || 1) || 1);
  const unitName = String(report?.unit_name || 'pc').trim();
  const unitPrice = Number(report?.unit_price || meta?.unit_price || 0) || 0;
  const totalValue = Number(report?.total_cost || report?.total_amount || (unitPrice * qty)) || 0;

  const rmaNum = String(report?.rma_number || '').trim();
  const matchedClaim = supplierClaimsByRma.get(rmaNum) || null;
  const matchedReplacement = replacementsByRma.get(rmaNum) || null;

  const autoScrapped = isAutoScrappedReport(report);
  const manuallyScrapped = isManuallyScrappedReport(report);
  const isResolved = String(report?.status || '').toLowerCase() === 'resolved' || Boolean(wf.step4?.isClosed);

  let section = 'pending_pickup';
  if (autoScrapped) {
    section = 'auto_scrapped_held';
  } else if (isResolved || manuallyScrapped) {
    section = 'completed_resolved';
  }

  // Resolution / Claim / Replacement / Credit status & references
  const workflowRes = String(meta.workflow_resolution || '').toLowerCase();
  const disp = String(report?.disposition || meta.simple_rtv_disposition || '').trim();
  let resolutionType = 'Awaiting Supplier Pickup';
  if (autoScrapped) {
    resolutionType = 'Past 10-Day Window (Auto-Closed — Still Held at Warehouse)';
  } else if (manuallyScrapped) {
    resolutionType = 'Scrapped / Disposed (No Longer Available for Pickup)';
  } else if (workflowRes.includes('debit') || disp.toLowerCase().includes('debit') || matchedClaim) {
    resolutionType = 'Debit Claim';
  } else if (workflowRes.includes('replace') || disp.toLowerCase().includes('replace') || matchedReplacement) {
    resolutionType = 'Replacement';
  } else if (workflowRes.includes('credit') || disp.toLowerCase().includes('credit')) {
    resolutionType = 'Credit Memo';
  } else if (workflowRes.includes('restock') || disp.toLowerCase().includes('restock')) {
    resolutionType = 'Restocked to Good Stock';
  } else if (isResolved) {
    resolutionType = disp || 'Resolved / Closed';
  }

  const refNumbers = Array.from(new Set([
    matchedClaim?.claim_ref,
    matchedClaim?.rtv_number,
    matchedReplacement?.replacement_ref,
    pickup.claim_ref,
    pickup.rtv_number,
    pickup.debit_claim_ref,
    pickup.replacement_ref,
    meta.rtv_number,
    meta.debit_claim_ref,
    meta.credit_memo_ref
  ].map((v) => String(v || '').trim()).filter(Boolean)));

  const siNumbers = Array.from(new Set([
    ...(Array.isArray(matchedClaim?.deduction_si_numbers) ? matchedClaim.deduction_si_numbers : []),
    matchedClaim?.deduction_si_number,
    pickup.si_number,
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
    resolvedDate: formatDateYmd(pickup.picked_up_at || meta.resolved_at || fu.auto_disposed_at || (isResolved ? report?.updated_at : '')) || '—',
    productName: String(report?.name || 'Unnamed Product').trim(),
    sku: String(report?.code || report?.sku || '—').trim(),
    barcode: String(report?.barcode || '—').trim(),
    qty,
    unitName,
    unitPrice,
    totalValue,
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
  nowDate = new Date()
} = {}) {
  const cfg = parseWeeklySupplierReportConfig(config);
  const windowObj = dateWindow || resolveWeeklyReportDateWindow({ config: cfg, nowDate });
  const targetKey = targetSupplierName ? normalizeSupplierDirectoryKey(targetSupplierName) : '';

  const supplierClaimsByRma = new Map();
  for (const c of (Array.isArray(supplierClaims) ? supplierClaims : [])) {
    if (!c || typeof c !== 'object') continue;
    const rmaNums = [
      c.rma_number,
      ...(Array.isArray(c.rma_numbers) ? c.rma_numbers : []),
      ...(Array.isArray(c.items) ? c.items.map((it) => it?.rma_number) : [])
    ].filter(Boolean);
    for (const rn of rmaNums) {
      supplierClaimsByRma.set(String(rn).trim(), c);
    }
  }

  const replacementsByRma = new Map();
  for (const rep of (Array.isArray(replacementLedger) ? replacementLedger : [])) {
    if (!rep || typeof rep !== 'object') continue;
    const rn = String(rep.rma_number || '').trim();
    if (rn) replacementsByRma.set(rn, rep);
  }

  const groups = new Map();
  let skippedUnassignedCount = 0;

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
    if (targetKey && supplierKey !== targetKey) continue;

    const autoScrapped = isAutoScrappedReport(report);
    const isResolved = String(report.status || '').toLowerCase() === 'resolved';
    const inWindow = isReportInDateWindow(report, windowObj.startDate, windowObj.endDate);

    // Inclusion rules:
    // 1. Always include if activity falls inside the configured date window (default: past 7 days)
    // 2. If includeAllActivePending is ON, include any still-open/awaiting-pickup RMA regardless of age
    // 3. If includeAutoScrappedHeldSection is ON, include auto-scrapped items in window (or recent)
    if (!inWindow) {
      if (cfg.includeAllActivePending && !isResolved && !autoScrapped) {
        // include still-open awaiting pickup item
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
        pendingPickup: [],
        completedResolved: [],
        autoScrappedHeld: [],
        allItems: [],
        sourceReports: []
      });
    }

    const grp = groups.get(supplierKey);
    grp.allItems.push(projected);
    grp.sourceReports.push(report);
    if (projected.section === 'pending_pickup') {
      grp.pendingPickup.push(projected);
    } else if (projected.section === 'auto_scrapped_held') {
      grp.autoScrappedHeld.push(projected);
    } else {
      grp.completedResolved.push(projected);
    }
  }

  const sortedGroups = Array.from(groups.values()).sort((a, b) =>
    a.supplierName.localeCompare(b.supplierName)
  );

  return {
    groups: sortedGroups,
    dateWindow: windowObj,
    skippedUnassignedCount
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

/**
 * Builds an unencrypted, unfrozen, unmerged `.xlsx` attachment summarizing all RMAs in the supplier's weekly report.
 */
export function buildWeeklySupplierReportXlsxAttachment({
  group,
  dateWindow,
  isTestMode = false
} = {}) {
  const supplierName = group?.supplierName || 'Supplier';
  const safeSupplier = supplierName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_').slice(0, 60);
  const endDate = dateWindow?.endDate || getManilaDateYmd(new Date());
  const filename = `${isTestMode ? 'TEST_' : ''}Weekly_Supplier_RMA_Report_${safeSupplier}_${endDate}.xlsx`;

  const headers = [
    'Section',
    'RMA #',
    'Report Date',
    'Resolved / Auto-Closed Date',
    'Product Name',
    'SKU',
    'Barcode',
    'Qty',
    'Unit',
    'Unit Price (PHP)',
    'Total Value (PHP)',
    'Defect Reason',
    'Current Status',
    'Step 1 (Filed)',
    'Step 2 (Follow-Up)',
    'Step 3 (Pickup)',
    'Step 4 (Closure)',
    'Claim / Ledger Status',
    'Reference #(s)',
    'SI / DR #(s)',
    'Warehouse Location',
    'Pickup / Warehouse Notes'
  ];

  const sectionLabelMap = {
    pending_pickup: 'A - Waiting for Pickup',
    completed_resolved: 'B - Completed / Resolved',
    auto_scrapped_held: 'C - Past 10-Day Window (Still Held at Warehouse)'
  };

  const rows = [
    headers,
    ...(group?.allItems || []).map((it) => [
      sectionLabelMap[it.section] || it.section,
      it.rmaNumber,
      it.reportDate,
      it.resolvedDate,
      it.productName,
      it.sku,
      it.barcode,
      Number(it.qty) || 0,
      it.unitName,
      Number(it.unitPrice) || 0,
      Number(it.totalValue) || 0,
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
    ])
  ];

  const sheetRowsXml = rows.map((row, rIdx) => {
    const rNum = rIdx + 1;
    const cells = row.map((val, cIdx) => {
      const ref = `${colToLetter(cIdx)}${rNum}`;
      const styleIdx = rIdx === 0 ? 1 : 0;
      if (rIdx > 0 && typeof val === 'number' && Number.isFinite(val)) {
        return `<c r="${ref}" s="${styleIdx}"><v>${val}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t>${escapeXml(String(val ?? ''))}</t></is></c>`;
    }).join('');
    return `<row r="${rNum}">${cells}</row>`;
  }).join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Weekly RMA Report" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const zipBytes = buildStoredZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRelsXml },
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml }
  ]);

  let base64Content = '';
  if (typeof Buffer !== 'undefined') {
    base64Content = Buffer.from(zipBytes).toString('base64');
  } else {
    let bin = '';
    for (let i = 0; i < zipBytes.length; i++) bin += String.fromCharCode(zipBytes[i]);
    base64Content = btoa(bin);
  }

  return {
    filename,
    content: base64Content,
    encoding: 'base64',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };
}
