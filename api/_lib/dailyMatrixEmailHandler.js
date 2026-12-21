import { supabase } from './supabase.js';
import { sendJson, setCorsHeaders } from './auth.js';
import { authorizeCronOrAdmin } from './cronAuth.js';
import {
  createSmtpTransport,
  formatTestEmailSubject,
  escapeEmailHtml,
  getDiagnosticHelp,
  DEFAULT_EMAIL_RECIPIENTS,
  DEFAULT_SANDBOX_EMAIL,
  normalizeSandboxEmail
} from './smtpMailer.js';
import {
  DEFAULT_MATRIX_START_DATE,
  buildRmaMatrixXlsxBytes,
  toManilaDateKey,
  formatManilaTimestampDisplay
} from '../../src/utils/exportMatrixXlsx.js';
import { isTestRecord, formatSaveFileTimestamp, generateExcelReportRefNumber } from '../../src/utils/rmaHelpers.js';
import {
  normalizeTimeHhmm,
  formatTime12hFromHhmm,
  hasReachedManilaSchedule,
  getManilaTimeHhmm,
  normalizeSupplierGroupKey,
  isPlaceholderSupplier
} from '../../src/utils/followUpWorkflow.js';
import { resolveCanonicalSupplierName } from '../../src/utils/supplierIntegrity.js';
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  parseSupplierDirectoryValue
} from '../../src/utils/supplierDirectoryHelpers.js';
import {
  XLSX_PROTECTION_SETTINGS_KEY,
  parseXlsxProtectionValue,
  protectXlsxAttachment,
  encryptXlsxBuffer
} from './xlsxCrypto.js';

const EMAIL_RECIPIENTS_KEY = 'email_recipients';
const EMAIL_RECIPIENTS_BY_TYPE_KEY = 'email_recipients_by_type';
const TEST_EMAIL_RECIPIENTS_KEY = 'test_email_recipients';
const TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY = 'test_email_recipients_by_type';
const DAILY_MATRIX_CONFIG_KEY = 'daily_matrix_config';
const LAST_SENT_PHT_KEY = 'daily_matrix_last_sent_pht_date';
const LAST_SUMMARY_SENT_PHT_KEY = 'daily_summary_last_sent_pht_date';
const LAST_AUDIT_SENT_PHT_KEY = 'daily_audit_matrix_last_sent_pht_date';
const TEST_SANDBOX_EMAIL_KEY = 'test_sandbox_email';
const EXCEL_REPORT_REF_COUNTERS_KEY = 'excel_report_ref_counters';
export const SECOND_PARTY_COUNTS_KEY = 'second_party_audit_counts';

async function allocateExcelReportRefNumber(reportCode, isTestMode = false) {
  const cleanCode = String(reportCode || 'RMA-MATRIX').trim().toUpperCase();
  const now = new Date();
  let year = String(now.getFullYear());
  try {
    year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric' }).format(now);
  } catch { /* fallback */ }
  const counterKey = `${cleanCode}${isTestMode ? '_TEST' : ''}_${year}`;
  let nextSeq = 1;
  try {
    const { data } = await supabase
      .from('rma_settings')
      .select('value')
      .eq('key', EXCEL_REPORT_REF_COUNTERS_KEY)
      .maybeSingle();
    const counters = parseJsonSetting(data?.value, {});
    const prev = parseInt(counters?.[counterKey] || '0', 10) || 0;
    nextSeq = prev + 1;
    const updated = { ...(counters && typeof counters === 'object' ? counters : {}), [counterKey]: nextSeq };
    await supabase.from('rma_settings').upsert({
      key: EXCEL_REPORT_REF_COUNTERS_KEY,
      value: JSON.stringify(updated),
      updated_at: now.toISOString()
    }, { onConflict: 'key' });
  } catch {
    nextSeq = Math.max(1, Math.floor((Date.now() % 90000) + 1));
  }
  return generateExcelReportRefNumber({
    reportCode: cleanCode,
    isTestMode,
    sequenceNumber: nextSeq,
    date: now
  });
}

function splitEmailList(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const unique = new Set();
  for (const entry of arr) {
    const clean = String(entry || '').trim().toLowerCase();
    if (clean && clean.includes('@') && clean.includes('.') && !clean.endsWith('.test')) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

function sanitizeYmd(val) {
  const s = String(val || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function subtractCalendarDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() - days);
  return utc.toISOString().slice(0, 10);
}

/**
 * Resolve startDate / endDate / useAllRecords for Overall RMA Matrix and 3-Tab Audit Matrix,
 * honoring explicit request overrides first, then saved rma_settings.daily_matrix_config
 * (All Time, Rolling Days, or Custom Date Range).
 */
function resolveMatrixDateWindow({
  requestedStartDate = '',
  requestedEndDate = '',
  body = {},
  query = {},
  matrixConfig = {},
  scopedReports = [],
  todayManila
}) {
  const hasExplicitDateOverride = Boolean(requestedStartDate && requestedEndDate);
  const explicitAllFlag = body.includeAllRecords !== undefined
    ? Boolean(body.includeAllRecords)
    : (query?.includeAllRecords !== undefined ? query.includeAllRecords === 'true' : undefined);
  const useAllRecords = !hasExplicitDateOverride && (
    explicitAllFlag !== undefined
      ? explicitAllFlag
      : (Number(matrixConfig.defaultPolicyVersion || 0) >= 2 ? matrixConfig.includeAllRecords !== false : true)
  );

  let endDate = requestedEndDate;
  let startDate = requestedStartDate;

  if (useAllRecords) {
    const dateCandidates = (scopedReports || [])
      .map((r) => toManilaDateKey(r?.created_at || r?.updated_at))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const earliestCandidate = dateCandidates[0];
    startDate = startDate || (earliestCandidate && earliestCandidate < DEFAULT_MATRIX_START_DATE ? earliestCandidate : DEFAULT_MATRIX_START_DATE);
    const latestYmd = dateCandidates[dateCandidates.length - 1] || todayManila;
    endDate = endDate || (latestYmd > todayManila ? latestYmd : todayManila);
  } else if (!startDate || !endDate) {
    const resolvedRangeMode = String(body.rangeMode || query?.rangeMode || matrixConfig.rangeMode || 'rolling').toLowerCase();
    if (resolvedRangeMode === 'custom' && sanitizeYmd(matrixConfig.startDate) && sanitizeYmd(matrixConfig.endDate)) {
      startDate = startDate || sanitizeYmd(matrixConfig.startDate);
      endDate = endDate || sanitizeYmd(matrixConfig.endDate);
    } else {
      endDate = endDate || todayManila;
      const rawRolling = body.rollingDays ?? query?.rollingDays ?? matrixConfig.rollingDays;
      const parsedRolling = Math.max(1, Math.min(365, parseInt(rawRolling, 10) || 14));
      startDate = startDate || subtractCalendarDaysYmd(endDate, parsedRolling - 1);
    }
  }

  return { startDate, endDate, useAllRecords };
}

function parseJsonSetting(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }
  return raw;
}

function buildReportEmailHtml({
  badgeLabel,
  headlineTitle,
  subtitleText,
  kpis = [],
  breakdownHtml = '',
  startDate,
  endDate,
  generatedManila,
  filename,
  reportRefNumber = '',
  toEmail,
  ccList,
  liveRecipientsPreview = null,
  isTestMode,
  triggeredBy,
  sandboxEmail = DEFAULT_SANDBOX_EMAIL,
  footerLabel = 'Pingcon Marketing Operations • Automated RMA Report Scheduler'
}) {
  const kpiCells = kpis.slice(0, 3).map((k) => `
    <td class="kpi-box" width="33%">
      <div class="kpi-label">${escapeEmailHtml(k.label)}</div>
      <div class="kpi-val">${escapeEmailHtml(k.value)}</div>
    </td>
  `).join('');

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .container { max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
        .header { background: ${isTestMode ? '#92400e' : '#065f46'}; padding: 24px 28px; color: #ffffff; }
        .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; background: rgba(255,255,255,0.2); color: #ffffff; margin-bottom: 8px; }
        .title { margin: 0; font-size: 20px; font-weight: 800; line-height: 1.3; }
        .content { padding: 26px; }
        .kpi-grid { width: 100%; border-collapse: separate; border-spacing: 8px; margin: 12px 0 18px; }
        .kpi-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; text-align: center; }
        .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.04em; }
        .kpi-val { font-size: 18px; font-weight: 900; color: #0f172a; margin-top: 4px; }
        .meta-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; font-size: 12px; line-height: 1.6; color: #334155; }
        .footer { background: #f1f5f9; padding: 14px 24px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <span class="badge">${escapeEmailHtml(badgeLabel)}</span>
          <h1 class="title">${isTestMode ? '[TEST] ' : ''}${escapeEmailHtml(headlineTitle)}</h1>
          <div style="font-size: 12px; opacity: 0.9; margin-top: 4px;">
            ${escapeEmailHtml(subtitleText)}
          </div>
        </div>
        <div class="content">
          ${isTestMode ? `
          <div style="background: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 12px 14px; border-radius: 10px; margin-bottom: 16px; font-weight: 700; font-size: 12px; line-height: 1.55;">
            🧪 [TEST] Sandbox Simulation Run — Routed exclusively to <span style="font-family: monospace;">${escapeEmailHtml(toEmail)}</span>${ccList.length > 0 ? ` (CC: <span style="font-family: monospace;">${escapeEmailHtml(ccList.join(', '))}</span>)` : ''} (Sandbox: ${escapeEmailHtml(sandboxEmail)}). Live production stakeholders were NOT emailed.
            ${liveRecipientsPreview ? `
            <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #f59e0b; font-size: 11px; color: #78350f; font-weight: 600;">
              <strong>📋 If Live Production — Would Send To:</strong><br/>
              • <strong>Live Production TO:</strong> <span style="font-family: monospace;">${escapeEmailHtml((liveRecipientsPreview.toList || []).join(', ') || 'None configured')}</span><br/>
              • <strong>Live Production CC:</strong> <span style="font-family: monospace;">${escapeEmailHtml((liveRecipientsPreview.ccList || []).join(', ') || 'None')}</span>
            </div>` : ''}
          </div>` : ''}

          <div style="background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; font-size: 13px; font-weight: 700;">
            📎 Attached Excel Workbook: <span style="font-family: monospace;">${escapeEmailHtml(filename)}</span>
          </div>

          <table class="kpi-grid">
            <tr>${kpiCells}</tr>
            ${breakdownHtml ? `<tr><td class="kpi-box" colspan="3" style="text-align: left; font-size: 12px; color: #334155;">${breakdownHtml}</td></tr>` : ''}
          </table>

          <div class="meta-card">
            ${reportRefNumber ? `<div><strong>Report Reference #:</strong> <span style="font-family: monospace; font-weight: 800; color: #0f172a;">${escapeEmailHtml(reportRefNumber)}</span></div>` : ''}
            <div><strong>Reporting Window (YYYY-MM-DD):</strong> ${escapeEmailHtml(startDate)} to ${escapeEmailHtml(endDate)}</div>
            <div><strong>Generated At (YYYY-MM-DD HH:mm):</strong> ${escapeEmailHtml(generatedManila)}</div>
            <div><strong>Dispatched To:</strong> <span style="font-family: monospace;">${escapeEmailHtml(toEmail)}</span></div>
            ${ccList.length > 0 ? `<div><strong>CC Recipients:</strong> <span style="font-family: monospace;">${escapeEmailHtml(ccList.join(', '))}</span></div>` : ''}
            <div><strong>Triggered By:</strong> ${escapeEmailHtml(triggeredBy)}</div>
          </div>
        </div>
        <div class="footer">${escapeEmailHtml(footerLabel)}</div>
      </div>
    </body>
    </html>
  `;
}

function buildDailyMatrixEmailHtml(opts) {
  const { dataset, targetTimePht = '08:00', isTestMode } = opts;
  return buildReportEmailHtml({
    ...opts,
    badgeLabel: isTestMode ? '[TEST] DAILY MATRIX SANDBOX' : `DAILY ${formatTime12hFromHhmm(targetTimePht)} PHT REPORT`,
    headlineTitle: 'Daily Overall RMA Matrix Report',
    subtitleText: 'Customer Hub + Supplier RTV Combined Matrix (RMA-MATRIX)',
    kpis: [
      { label: 'Line Items / SKUs', value: `${dataset.lineCount.toLocaleString()} / ${dataset.monitoredSkuCount.toLocaleString()}` },
      { label: 'Total Returned Pcs', value: dataset.grandTotalPcs.toLocaleString() },
      { label: 'Total Value (PHP)', value: `PHP ${dataset.grandTotalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }
    ],
    breakdownHtml: `
      <strong>Stock Condition &amp; Follow-Up Breakdown:</strong>
      Bad Stock = <strong>${dataset.totalBadStockPcs.toLocaleString()} pcs</strong> •
      Good Stock = <strong>${dataset.totalGoodStockPcs.toLocaleString()} pcs</strong> •
      Not Returned = <strong>${Number(dataset.grandNotReturnedPcs || 0).toLocaleString()} pcs</strong>
    `,
    footerLabel: 'Pingcon Marketing Operations • Automated Daily RMA-MATRIX (.xlsx) Scheduler'
  });
}

function resolveRecipientsForReport({
  requestedTestMode,
  caller,
  body,
  savedRecipients,
  profilesByType,
  testSavedRecipients,
  testProfilesByType,
  matrixConfig,
  sandboxEmail
}) {
  if (requestedTestMode) {
    const testAutoProfile = testProfilesByType?.daily_matrix_auto;
    const testManualProfile = testProfilesByType?.manual_matrix;
    const activeTestProfile = caller.callerType === 'cron'
      ? (testAutoProfile || testManualProfile)
      : (testManualProfile || testAutoProfile);

    const hasExplicitTestOverride = Boolean(body.isTestModeExplicitRecipients) && caller.callerType !== 'cron';
    const reqTestToOverride = hasExplicitTestOverride ? splitEmailList(body.toList ?? body.to) : [];
    const testProfileToList = splitEmailList(activeTestProfile?.toList ?? activeTestProfile?.toEmail);
    const testGlobalToList = splitEmailList(testSavedRecipients?.toList ?? testSavedRecipients?.toEmail);

    const resolvedTestToList = reqTestToOverride.length > 0
      ? reqTestToOverride
      : testProfileToList.length > 0
        ? testProfileToList
        : testGlobalToList.length > 0
          ? testGlobalToList
          : [sandboxEmail];

    const hasExplicitTestCc = hasExplicitTestOverride && (body.cc !== undefined || body.ccList !== undefined);
    const rawTestCcSource = hasExplicitTestCc
      ? (body.ccList ?? body.cc)
      : (activeTestProfile && Array.isArray(activeTestProfile.ccList))
        ? activeTestProfile.ccList
        : Array.isArray(testSavedRecipients?.baseCcList)
          ? testSavedRecipients.baseCcList
          : Array.isArray(testSavedRecipients?.ccList)
            ? testSavedRecipients.ccList
            : [];

    const testToSet = new Set(resolvedTestToList);
    const finalCc = splitEmailList(rawTestCcSource).filter((e) => !testToSet.has(e));
    return {
      finalToList: resolvedTestToList,
      finalTo: resolvedTestToList.join(', '),
      finalCc
    };
  }

  const autoProfile = profilesByType?.daily_matrix_auto;
  const manualProfile = profilesByType?.manual_matrix;
  const activeProfile = caller.callerType === 'cron'
    ? (autoProfile || manualProfile)
    : (manualProfile || autoProfile);

  const reqToOverride = caller.callerType !== 'cron' ? splitEmailList(body.toList ?? body.to) : [];
  const profileToList = splitEmailList(activeProfile?.toList ?? activeProfile?.toEmail);
  const matrixCfgToList = splitEmailList(matrixConfig?.toList ?? matrixConfig?.toEmail);
  const globalToList = splitEmailList(savedRecipients?.toList ?? savedRecipients?.toEmail);

  const configuredToList = reqToOverride.length > 0
    ? reqToOverride
    : profileToList.length > 0
      ? profileToList
      : matrixCfgToList.length > 0
        ? matrixCfgToList
        : globalToList.length > 0
          ? globalToList
          : [DEFAULT_EMAIL_RECIPIENTS.toEmail];

  const hasExplicitCcOverride = caller.callerType !== 'cron' && (body.cc !== undefined || body.ccList !== undefined);
  const rawCcSource = hasExplicitCcOverride
    ? (body.ccList ?? body.cc)
    : (activeProfile && Array.isArray(activeProfile.ccList))
      ? activeProfile.ccList
      : Array.isArray(matrixConfig?.ccList)
        ? matrixConfig.ccList
        : Array.isArray(savedRecipients?.baseCcList)
          ? savedRecipients.baseCcList
          : DEFAULT_EMAIL_RECIPIENTS.baseCcList;

  const configuredToSet = new Set(configuredToList);
  return {
    finalToList: configuredToList,
    finalTo: configuredToList.join(', '),
    finalCc: splitEmailList(rawCcSource).filter((e) => !configuredToSet.has(e))
  };
}

function collectSupplierStatusGroups(scopedReports = [], supplierDirEntries = []) {
  const dirByKey = new Map();
  (supplierDirEntries || []).forEach((ent) => {
    const k = normalizeSupplierGroupKey(ent?.supplier_name || ent?.supplierName || '');
    if (k && k !== 'UNASSIGNED' && k !== '__unassigned__') dirByKey.set(k, ent);
  });

  const groups = new Map();
  (scopedReports || []).forEach((r) => {
    if (r?.rma_type !== 'supplier_outbound') return;
    const metaSup = r?.ai_document_metadata?.supplier_pickup || {};
    const fuSup = r?.ai_document_metadata?.follow_up || {};
    const cand = {
      supplierName: resolveCanonicalSupplierName(r, { fallback: '' }) || '',
      to: fuSup?.supplier_email_to || metaSup?.supplier_email_to || r?.supplier_email_to || '',
      cc: fuSup?.supplier_email_cc || metaSup?.supplier_email_cc || r?.supplier_email_cc || ''
    };
    if (!cand.supplierName || isPlaceholderSupplier(cand.supplierName)) return;
    const key = normalizeSupplierGroupKey(cand.supplierName);
    if (!key || key === 'UNASSIGNED' || key === '__unassigned__') return;
    const existing = groups.get(key) || {
      supplierKey: key,
      supplierName: cand.supplierName,
      toSet: new Set(),
      ccSet: new Set()
    };
    splitEmailList(cand.to).forEach((e) => existing.toSet.add(e));
    splitEmailList(cand.cc).forEach((e) => existing.ccSet.add(e));
    const dirEnt = dirByKey.get(key);
    if (dirEnt) {
      splitEmailList(dirEnt.email_to).forEach((e) => existing.toSet.add(e));
      splitEmailList(dirEnt.email_cc).forEach((e) => existing.ccSet.add(e));
    }
    groups.set(key, existing);
  });

  return Array.from(groups.values())
    .map((g) => ({
      supplierKey: g.supplierKey,
      supplierName: g.supplierName,
      toList: Array.from(g.toSet),
      ccList: Array.from(g.ccSet).filter((e) => !g.toSet.has(e))
    }))
    .filter((g) => g.toList.length > 0);
}

async function loadReportRuntimeContext(req, body, lastSentKey, reportType = 'matrix') {
  const force = req.query?.force === 'true' || req.query?.force === '1' || body.force === true;
  const dryRun = req.query?.dryRun === 'true' || req.query?.dryRun === '1' || body.dryRun === true;
  const respectSchedule = req.query?.respectSchedule === 'true' || req.query?.respectSchedule === '1' || body.respectSchedule === true;
  const includeAttachmentBase64 =
    req.query?.includeAttachmentBase64 === 'true' ||
    req.query?.includeAttachmentBase64 === '1' ||
    body.includeAttachmentBase64 === true;

  const caller = await authorizeCronOrAdmin(req);
  if (!caller.authorized) {
    return { authError: caller };
  }

  const requestedTestMode =
    caller.callerType !== 'cron' &&
    Boolean(body.isTestMode === true || req.query?.isTestMode === 'true' || req.query?.mode === 'test');

  const todayManila = toManilaDateKey(new Date());
  const { data: settingsRows, error: settingsErr } = await supabase
    .from('rma_settings')
    .select('key, value')
    .in('key', [
      EMAIL_RECIPIENTS_KEY,
      EMAIL_RECIPIENTS_BY_TYPE_KEY,
      TEST_EMAIL_RECIPIENTS_KEY,
      TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY,
      DAILY_MATRIX_CONFIG_KEY,
      lastSentKey,
      TEST_SANDBOX_EMAIL_KEY,
      SECOND_PARTY_COUNTS_KEY,
      SUPPLIER_DIRECTORY_SETTINGS_KEY,
      TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
      XLSX_PROTECTION_SETTINGS_KEY
    ]);

  if (settingsErr) {
    return { settingsErr };
  }

  const settingsMap = new Map((settingsRows || []).map((row) => [row.key, row.value]));
  const savedRecipients = parseJsonSetting(settingsMap.get(EMAIL_RECIPIENTS_KEY), null);
  const profilesByType = parseJsonSetting(settingsMap.get(EMAIL_RECIPIENTS_BY_TYPE_KEY), {});
  const testSavedRecipients = parseJsonSetting(settingsMap.get(TEST_EMAIL_RECIPIENTS_KEY), null);
  const testProfilesByType = parseJsonSetting(settingsMap.get(TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY), {});
  const matrixConfig = parseJsonSetting(settingsMap.get(DAILY_MATRIX_CONFIG_KEY), {});
  const sandboxEmail = normalizeSandboxEmail(
    body.sandboxEmail || settingsMap.get(TEST_SANDBOX_EMAIL_KEY) || DEFAULT_SANDBOX_EMAIL
  );
  const legacyAutoEnabled = matrixConfig.autoEnabled !== false;
  const autoMatrixEnabled = matrixConfig.autoMatrixEnabled !== undefined ? Boolean(matrixConfig.autoMatrixEnabled) : legacyAutoEnabled;
  const autoSummaryEnabled = matrixConfig.autoSummaryEnabled !== undefined ? Boolean(matrixConfig.autoSummaryEnabled) : legacyAutoEnabled;
  const autoAuditMatrixEnabled = matrixConfig.autoAuditMatrixEnabled !== undefined ? Boolean(matrixConfig.autoAuditMatrixEnabled) : legacyAutoEnabled;
  const autoEnabled = Boolean(autoMatrixEnabled || autoSummaryEnabled || autoAuditMatrixEnabled);
  const thisReportAutoEnabled = reportType === 'summary'
    ? autoSummaryEnabled
    : reportType === 'audit_matrix'
      ? autoAuditMatrixEnabled
      : autoMatrixEnabled;
  const fallbackSchedule = normalizeTimeHhmm(matrixConfig.autoSendTimePht, '08:00');
  const targetTimePht = reportType === 'summary'
    ? normalizeTimeHhmm(matrixConfig.summaryAutoSendTimePht, fallbackSchedule)
    : reportType === 'audit_matrix'
      ? normalizeTimeHhmm(matrixConfig.auditMatrixAutoSendTimePht, fallbackSchedule)
      : normalizeTimeHhmm(matrixConfig.matrixAutoSendTimePht, fallbackSchedule);
  const lastSentPhtDate = String(settingsMap.get(lastSentKey) || '').trim();
  const secondPartyCounts = parseJsonSetting(settingsMap.get(SECOND_PARTY_COUNTS_KEY), []);
  const supplierDirEntries = parseSupplierDirectoryValue(
    settingsMap.get(requestedTestMode ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_SETTINGS_KEY)
  );
  const xlsxProtCfg = parseXlsxProtectionValue(settingsMap.get(XLSX_PROTECTION_SETTINGS_KEY));

  if (respectSchedule && !force && !dryRun && !requestedTestMode) {
    const currentPhtTime = getManilaTimeHhmm(new Date());
    if (!thisReportAutoEnabled) {
      return {
        skipResponse: {
          success: true,
          skipped: true,
          reason: autoEnabled ? 'REPORT_AUTO_DISABLED' : 'AUTO_DISABLED',
          reportType,
          phtDate: todayManila,
          phtTime: currentPhtTime,
          targetTimePht
        }
      };
    }
    if (!hasReachedManilaSchedule(targetTimePht, new Date())) {
      return { skipResponse: { success: true, skipped: true, reason: 'BEFORE_SCHEDULED_TIME', phtDate: todayManila, phtTime: currentPhtTime, targetTimePht } };
    }
  }

  if (!force && !dryRun && !requestedTestMode && lastSentPhtDate === todayManila) {
    return {
      skipResponse: {
        success: true,
        skipped: true,
        reason: 'ALREADY_SENT_TODAY',
        phtDate: todayManila,
        message: `Report already dispatched for Manila date ${todayManila}.`
      }
    };
  }

  const MATRIX_REPORT_COLUMNS =
    'id, rma_number, rma_type, barcode, code, name, quantity, supplier_name, price, price_with_vat, unit_name, status, reason, explanation, si_number, dr_number, po_number, invoice_dr_number, store_branch, expiry_date, batch_lot_number, ai_document_metadata, reporter_name, reporter_contact, reported_by, notes, disposition, warehouse_location, inspected_by, inspected_at, ae_name, ae_email, company, created_at';

  const CREDIT_MEMO_COLUMNS =
    'id, credit_memo_number, rma_number, report_id, barcode, product_name, sku, supplier_name, company, customer_ae_name, customer_ae_email, quantity, unit_name, unit_price, amount, pull_out_ref, pull_out_date, credit_amount, credit_issued_by, credit_issued_by_email, credit_issued_at, notes, status, created_at, updated_at';

  let reportsQuery = supabase
    .from('rma_reports')
    .select(MATRIX_REPORT_COLUMNS)
    .not('status', 'eq', 'deleted');
  if (requestedTestMode) {
    reportsQuery = reportsQuery.or(
      'rma_number.ilike.RMA-TEST-%,notes.ilike.%[TEST_MODE]%,ai_document_metadata->>is_test.eq.true,ai_document_metadata->>test_mode.eq.true'
    );
  }
  reportsQuery = reportsQuery.order('created_at', { ascending: false }).limit(5000);

  const productsQuery = supabase
    .from('products')
    .select('id, barcode, code, name, supplier_name, price, price_with_vat, unit_name, brand_name, is_verified')
    .limit(5000);

  const memosQuery = reportType === 'matrix'
    ? supabase.from('credit_memos').select(CREDIT_MEMO_COLUMNS).limit(3000)
    : Promise.resolve({ data: [], error: null });

  const [reportsRes, productsRes, memosRes] = await Promise.all([
    reportsQuery,
    productsQuery,
    memosQuery
  ]);

  if (reportsRes.error) {
    return { reportsErr: reportsRes.error };
  }

  const allReports = Array.isArray(reportsRes.data) ? reportsRes.data : [];
  const allProducts = Array.isArray(productsRes.data) ? productsRes.data : [];
  const allMemos = Array.isArray(memosRes.data) ? memosRes.data : [];

  const scopedReports = allReports.filter((r) => Boolean(isTestRecord(r)) === requestedTestMode);
  const scopedMemos = allMemos.filter((m) => Boolean(isTestRecord(m)) === requestedTestMode);

  const recipients = resolveRecipientsForReport({
    requestedTestMode,
    caller,
    body,
    savedRecipients,
    profilesByType,
    testSavedRecipients,
    testProfilesByType,
    matrixConfig,
    sandboxEmail
  });

  const liveRecipientsPreview = requestedTestMode
    ? (() => {
        const liveRes = resolveRecipientsForReport({
          requestedTestMode: false,
          caller: { callerType: 'cron' },
          body: {},
          savedRecipients,
          profilesByType,
          testSavedRecipients,
          testProfilesByType,
          matrixConfig,
          sandboxEmail
        });
        return { toList: liveRes.finalToList, ccList: liveRes.finalCc };
      })()
    : null;

  const validStreams = ['overall', 'customer_inbound', 'supplier_outbound'];
  const requestedStreamRaw = String(body.stream || req.query?.stream || '').trim();
  const resolvedStream = validStreams.includes(requestedStreamRaw)
    ? requestedStreamRaw
    : (validStreams.includes(matrixConfig.stream) ? matrixConfig.stream : 'overall');

  const sendSupplierStatusReports =
    body.sendSupplierStatusReports === true ||
    req.query?.sendSupplierStatusReports === 'true' ||
    (matrixConfig.supplierStatusReportsEnabled === true && body.sendSupplierStatusReports !== false);

  return {
    caller,
    force,
    dryRun,
    respectSchedule,
    includeAttachmentBase64,
    requestedTestMode,
    todayManila,
    matrixConfig,
    sandboxEmail,
    autoEnabled,
    autoMatrixEnabled,
    autoSummaryEnabled,
    autoAuditMatrixEnabled,
    targetTimePht,
    secondPartyCounts: Array.isArray(secondPartyCounts) ? secondPartyCounts : [],
    supplierDirEntries,
    allProducts,
    scopedReports,
    scopedMemos,
    resolvedStream,
    sendSupplierStatusReports,
    xlsxProtCfg,
    liveRecipientsPreview,
    ...recipients
  };
}

export async function handleDailyMatrixEmail(req, res, payload = {}) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: 'Use GET (Vercel Cron) or POST (Manual Admin Dispatch).' }, req);
  }

  const body = (payload && typeof payload === 'object') ? payload : {};
  const requestedStartDate = sanitizeYmd(body.startDate || req.query?.startDate);
  const requestedEndDate = sanitizeYmd(body.endDate || req.query?.endDate);

  try {
    const ctx = await loadReportRuntimeContext(req, body, LAST_SENT_PHT_KEY, 'matrix');
    if (ctx.authError) return sendJson(res, ctx.authError.status, { success: false, error: ctx.authError.error, message: ctx.authError.message }, req);
    if (ctx.settingsErr) return sendJson(res, 500, { success: false, error: 'SETTINGS_QUERY_FAILED', message: ctx.settingsErr.message }, req);
    if (ctx.reportsErr) return sendJson(res, 500, { success: false, error: 'REPORTS_QUERY_FAILED', message: ctx.reportsErr.message }, req);

    const shouldRunAllDailyReports = Boolean(
      body.includeAllDailyReports === true ||
      body.includeCompanionReports === true ||
      req.query?.includeAllDailyReports === 'true' ||
      (ctx.caller?.callerType === 'cron' && body.includeAllDailyReports !== false)
    );

    const runCompanionReports = async () => {
      if (!shouldRunAllDailyReports) return undefined;
      let summaryOut = null;
      let auditOut = null;
      try {
        summaryOut = await executeDailySummaryEmail(req, body);
      } catch (e) {
        summaryOut = { status: 500, data: { success: false, error: 'DAILY_SUMMARY_ERROR', message: e.message } };
      }
      try {
        auditOut = await executeDailyAuditMatrixEmail(req, body);
      } catch (e) {
        auditOut = { status: 500, data: { success: false, error: 'DAILY_AUDIT_MATRIX_ERROR', message: e.message } };
      }
      let ledgerReportsOut = null;
      try {
        const { dispatchScheduledLedgerReports } = await import('./ledgerReportEmailHandler.js');
        ledgerReportsOut = await dispatchScheduledLedgerReports(req);
      } catch (e) {
        ledgerReportsOut = { error: e.message };
      }
      return {
        dailySummary: summaryOut?.data || null,
        dailyAuditMatrix: auditOut?.data || null,
        ledgerReports: ledgerReportsOut
      };
    };

    if (ctx.skipResponse) {
      if (
        (ctx.skipResponse.reason === 'ALREADY_SENT_TODAY' ||
          ctx.skipResponse.reason === 'REPORT_AUTO_DISABLED' ||
          ctx.skipResponse.reason === 'BEFORE_SCHEDULED_TIME') &&
        shouldRunAllDailyReports
      ) {
        const companionReports = await runCompanionReports();
        return sendJson(res, 200, { ...ctx.skipResponse, companionReports }, req);
      }
      return sendJson(res, 200, ctx.skipResponse, req);
    }

    const {
      caller, dryRun, includeAttachmentBase64, requestedTestMode, todayManila,
      matrixConfig, sandboxEmail, autoEnabled, targetTimePht, allProducts,
      scopedReports, scopedMemos, resolvedStream, finalTo, finalToList, finalCc,
      supplierDirEntries, sendSupplierStatusReports, liveRecipientsPreview
    } = ctx;

    const explicitZeroFlag = body.includeZeroCatalogSkus !== undefined
      ? body.includeZeroCatalogSkus
      : (req.query?.includeZeroCatalogSkus !== undefined ? req.query.includeZeroCatalogSkus === 'true' : undefined);
    const resolvedIncludeZero = explicitZeroFlag !== undefined ? Boolean(explicitZeroFlag) : Boolean(matrixConfig.includeZeroCatalogSkus);

    const { startDate, endDate, useAllRecords } = resolveMatrixDateWindow({
      requestedStartDate,
      requestedEndDate,
      body,
      query: req.query,
      matrixConfig,
      scopedReports,
      todayManila
    });

    const matrixReportRef = await allocateExcelReportRefNumber('RMA-MATRIX', requestedTestMode);
    const { bytes, dataset } = buildRmaMatrixXlsxBytes({
      reports: scopedReports,
      catalogProducts: allProducts,
      creditMemos: scopedMemos,
      startDate,
      endDate,
      stream: resolvedStream,
      isTestMode: requestedTestMode,
      includeAllRecords: useAllRecords,
      includeZeroCatalogSkus: resolvedIncludeZero,
      reportRefNumber: matrixReportRef
    });

    const nowDate = new Date();
    const generatedManila = formatManilaTimestampDisplay(nowDate);
    const streamTitle = resolvedStream === 'supplier_outbound'
      ? 'Supplier RTV'
      : resolvedStream === 'customer_inbound'
        ? 'Customer Hub'
        : 'Overall RMA';
    const baseSubject = `${matrixReportRef} (${startDate} to ${endDate}) — ${streamTitle} (${dataset.grandTotalPcs} pcs)`;
    const finalSubject = formatTestEmailSubject(baseSubject, requestedTestMode);
    const filename = `${String(finalSubject || matrixReportRef).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}.xlsx`;
    const finalFromName = requestedTestMode ? '[TEST] Pingcon RMA Operations Portal' : 'Pingcon RMA Operations Portal';

    const htmlBody = buildDailyMatrixEmailHtml({
      dataset, startDate, endDate, generatedManila, filename, reportRefNumber: matrixReportRef,
      toEmail: finalTo, ccList: finalCc, liveRecipientsPreview, isTestMode: requestedTestMode,
      triggeredBy: caller.actor, sandboxEmail, targetTimePht
    });
    const livePreviewLine = requestedTestMode && liveRecipientsPreview
      ? `\n[IF LIVE PRODUCTION -> TO: ${(liveRecipientsPreview.toList || []).join(', ') || 'None'}${(liveRecipientsPreview.ccList || []).length ? ` | CC: ${liveRecipientsPreview.ccList.join(', ')}` : ''}]`
      : '';
    const textBody = `${finalSubject}\nReport Ref #: ${matrixReportRef}\nLine Items: ${dataset.lineCount}, SKUs: ${dataset.monitoredSkuCount}, Total Pcs: ${dataset.grandTotalPcs}, Not Returned: ${Number(dataset.grandNotReturnedPcs || 0)}, Total Value: PHP ${dataset.grandTotalValue.toFixed(2)}\nGenerated (PHT): ${generatedManila}\nTo: ${finalTo}${finalCc.length ? `\nCC: ${finalCc.join(', ')}` : ''}${livePreviewLine}`;

    const smtp = createSmtpTransport();
    let emailMessageId = null;
    const supplierDispatches = [];

    if (!dryRun) {
      if (!smtp.configured) {
        return sendJson(res, 200, { success: false, notConfigured: true, user: smtp.smtpUser, message: 'SMTP credentials (GMAIL_APP_PASSWORD) not configured in Vercel environment variables.' }, req);
      }

      try {
        const mainMatrixAttachment = await protectXlsxAttachment(
          { filename, content: Buffer.from(bytes), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
          ctx.xlsxProtCfg
        );
        const info = await smtp.transporter.sendMail({
          from: `"${finalFromName}" <${smtp.smtpUser}>`,
          to: finalTo,
          cc: finalCc.length > 0 ? finalCc : undefined,
          subject: finalSubject,
          html: htmlBody,
          text: textBody,
          attachments: [mainMatrixAttachment]
        });
        emailMessageId = info?.messageId || null;
      } catch (smtpErr) {
        return sendJson(res, 500, { success: false, error: 'SMTP_SEND_FAILED', message: smtpErr.message, diagnostic: getDiagnosticHelp(smtpErr.message, smtp.smtpUser, smtp.cleanPass) }, req);
      }

      if (sendSupplierStatusReports) {
        const supGroups = collectSupplierStatusGroups(scopedReports, supplierDirEntries);
        for (const sg of supGroups) {
          const supRef = await allocateExcelReportRefNumber('RMASTATUS-MATRIX', requestedTestMode);
          const supRes = buildRmaMatrixXlsxBytes({
            reports: scopedReports.filter((r) => r?.rma_type === 'supplier_outbound' && normalizeSupplierGroupKey(resolveCanonicalSupplierName(r, { fallback: '' }) || '') === sg.supplierKey),
            catalogProducts: [],
            creditMemos: scopedMemos,
            startDate,
            endDate,
            stream: 'supplier_outbound',
            isTestMode: requestedTestMode,
            includeAllRecords: useAllRecords,
            includeZeroCatalogSkus: false,
            isSupplierStatusReport: true,
            reportRefNumber: supRef
          });
          if (supRes.dataset.lineCount === 0) continue;
          const supTo = requestedTestMode ? sandboxEmail : sg.toList.join(', ');
          const supCc = requestedTestMode ? [] : sg.ccList;
          const supSub = formatTestEmailSubject(`${supRef} (${startDate} to ${endDate}) — ${sg.supplierName} (${supRes.dataset.grandTotalPcs} pcs)`, requestedTestMode);
          const supFile = `${String(supSub || supRef).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}.xlsx`;
          try {
            // Supplier-facing Excel files are intentionally unencrypted so suppliers can open them directly
            const supMatrixAttachment = {
              filename: supFile,
              content: Buffer.from(supRes.bytes),
              contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            };
            await smtp.transporter.sendMail({
              from: `"${finalFromName}" <${smtp.smtpUser}>`,
              to: supTo,
              cc: supCc.length > 0 ? supCc : undefined,
              subject: supSub,
              text: `${supSub}\nReport Ref #: ${supRef}\nSupplier: ${sg.supplierName}\nTotal Pcs: ${supRes.dataset.grandTotalPcs}\nNot Returned: ${Number(supRes.dataset.grandNotReturnedPcs || 0)}`,
              attachments: [supMatrixAttachment]
            });
            supplierDispatches.push({ supplierName: sg.supplierName, reportRefNumber: supRef, subject: supSub, to: supTo, lineCount: supRes.dataset.lineCount });
          } catch {}
        }
      }

      if (!requestedTestMode) {
        await supabase.from('rma_settings').upsert({ key: LAST_SENT_PHT_KEY, value: todayManila, updated_at: new Date().toISOString() });
      }
    }

    const companionReports = await runCompanionReports();

    const rawAttachmentBuf = Buffer.from(bytes);
    const exportAttachmentBuf = (includeAttachmentBase64 && ctx.xlsxProtCfg?.enabled && ctx.xlsxProtCfg?.password)
      ? await encryptXlsxBuffer(rawAttachmentBuf, ctx.xlsxProtCfg.password)
      : rawAttachmentBuf;

    return sendJson(res, 200, {
      success: true, dryRun, isTestMode: requestedTestMode, stream: resolvedStream,
      includeAllRecords: useAllRecords, includeZeroCatalogSkus: resolvedIncludeZero,
      phtDate: todayManila, startDate, endDate, to: finalTo, toList: finalToList,
      sandboxEmail, targetTimePht, autoEnabled, cc: finalCc, subject: finalSubject,
      fromName: finalFromName, filename, reportRefNumber: matrixReportRef, messageId: emailMessageId, triggeredBy: caller.actor,
      supplierDispatches,
      ...(companionReports ? { companionReports } : {}),
      dataset: {
        lineCount: dataset.lineCount,
        monitoredSkuCount: dataset.monitoredSkuCount,
        grandTotalPcs: dataset.grandTotalPcs,
        totalBadStockPcs: dataset.totalBadStockPcs,
        totalGoodStockPcs: dataset.totalGoodStockPcs,
        grandNotReturnedPcs: Number(dataset.grandNotReturnedPcs || 0),
        grandTotalValue: dataset.grandTotalValue
      },
      ...(includeAttachmentBase64 ? { attachmentBase64: exportAttachmentBuf.toString('base64') } : {})
    }, req);
  } catch (err) {
    console.error('[Daily Matrix Handler Error]:', err);
    return sendJson(res, 500, { success: false, error: 'DAILY_MATRIX_ERROR', message: err.message || 'Failed to generate or dispatch Daily Overall RMA Matrix.' }, req);
  }
}

async function executeDailySummaryEmail(req, payload = {}) {
  const body = (payload && typeof payload === 'object') ? payload : {};
  try {
    const ctx = await loadReportRuntimeContext(req, body, LAST_SUMMARY_SENT_PHT_KEY, 'summary');
    if (ctx.authError) return { status: ctx.authError.status, data: { success: false, error: ctx.authError.error, message: ctx.authError.message } };
    if (ctx.settingsErr) return { status: 500, data: { success: false, error: 'SETTINGS_QUERY_FAILED', message: ctx.settingsErr.message } };
    if (ctx.reportsErr) return { status: 500, data: { success: false, error: 'REPORTS_QUERY_FAILED', message: ctx.reportsErr.message } };
    if (ctx.skipResponse) return { status: 200, data: ctx.skipResponse };

    const {
      caller, dryRun, includeAttachmentBase64, requestedTestMode, todayManila, matrixConfig,
      sandboxEmail, targetTimePht, scopedReports, resolvedStream, finalTo, finalToList, finalCc,
      supplierDirEntries, sendSupplierStatusReports, liveRecipientsPreview
    } = ctx;

    const explicitSummaryDate = sanitizeYmd(body.targetDate || body.dateYmd || req.query?.targetDate || req.query?.dateYmd);
    const resolvedSummaryMode = String(body.summaryDateMode || req.query?.summaryDateMode || matrixConfig?.summaryDateMode || 'yesterday').toLowerCase();
    const summaryDateYmd = explicitSummaryDate || (
      resolvedSummaryMode === 'custom' && sanitizeYmd(matrixConfig?.summaryCustomDate)
        ? sanitizeYmd(matrixConfig.summaryCustomDate)
        : (resolvedSummaryMode === 'today' ? todayManila : subtractCalendarDaysYmd(todayManila, 1))
    );
    const summaryReportRef = await allocateExcelReportRefNumber('RMA-SUMMARY', requestedTestMode);
    const { buildRmaDailySummaryXlsxBytes } = await import('../../src/utils/exportSummaryXlsx.js');
    const { bytes, dataset } = buildRmaDailySummaryXlsxBytes({
      reports: scopedReports,
      catalogProducts: ctx.allProducts || [],
      targetDate: summaryDateYmd,
      dateYmd: summaryDateYmd,
      stream: resolvedStream,
      isTestMode: requestedTestMode,
      reportRefNumber: summaryReportRef
    });

    const nowDate = new Date();
    const generatedManila = formatManilaTimestampDisplay(nowDate);
    const baseSubject = `${summaryReportRef} (${summaryDateYmd}) — ${dataset.lineCount} items (${dataset.totalReturnedPcs} pcs)`;
    const finalSubject = formatTestEmailSubject(baseSubject, requestedTestMode);
    const filename = `${String(finalSubject || summaryReportRef).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}.xlsx`;
    const finalFromName = requestedTestMode ? '[TEST] Pingcon RMA Operations Portal' : 'Pingcon RMA Operations Portal';

    const htmlBody = buildReportEmailHtml({
      badgeLabel: requestedTestMode ? '[TEST] DAILY RMA-SUMMARY' : `DAILY ${formatTime12hFromHhmm(targetTimePht)} PHT SUMMARY`,
      headlineTitle: 'Daily RMA Summary Report (00:00 – 23:59)',
      subtitleText: `In-House Daily Snapshot for ${summaryDateYmd} (${summaryReportRef})`,
      kpis: [
        { label: 'Line Items', value: dataset.lineCount.toLocaleString() },
        { label: 'Returned Pcs', value: dataset.totalReturnedPcs.toLocaleString() },
        { label: 'Not Returned Pcs', value: dataset.totalNotReturnedPcs.toLocaleString() }
      ],
      breakdownHtml: `<strong>Scope:</strong> ${summaryDateYmd} 00:00 to ${summaryDateYmd} 23:59 • Total Value (w/ 12% VAT): <strong>PHP ${dataset.totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>`,
      startDate: summaryDateYmd,
      endDate: summaryDateYmd,
      generatedManila,
      filename,
      reportRefNumber: summaryReportRef,
      toEmail: finalTo,
      ccList: finalCc,
      liveRecipientsPreview,
      isTestMode: requestedTestMode,
      triggeredBy: caller.actor,
      sandboxEmail,
      footerLabel: 'Pingcon Marketing Operations • Automated Daily RMA-SUMMARY (.xlsx)'
    });
    const textBody = `${finalSubject}\nReport Ref #: ${summaryReportRef}\nScope: ${summaryDateYmd} 00:00–23:59\nLines: ${dataset.lineCount}, Total Pcs: ${dataset.totalReturnedPcs}, Not Returned: ${dataset.totalNotReturnedPcs}\nTo: ${finalTo}${requestedTestMode && liveRecipientsPreview ? `\n[IF LIVE PRODUCTION -> TO: ${(liveRecipientsPreview.toList || []).join(', ') || 'None'}${(liveRecipientsPreview.ccList || []).length ? ` | CC: ${liveRecipientsPreview.ccList.join(', ')}` : ''}]` : ''}`;

    const smtp = createSmtpTransport();
    let emailMessageId = null;
    const supplierDispatches = [];

    if (!dryRun) {
      if (!smtp.configured) {
        return { status: 200, data: { success: false, notConfigured: true, user: smtp.smtpUser, message: 'SMTP credentials not configured.' } };
      }
      const mainSummaryAttachment = await protectXlsxAttachment(
        { filename, content: Buffer.from(bytes), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        ctx.xlsxProtCfg
      );
      const info = await smtp.transporter.sendMail({
        from: `"${finalFromName}" <${smtp.smtpUser}>`,
        to: finalTo,
        cc: finalCc.length > 0 ? finalCc : undefined,
        subject: finalSubject,
        html: htmlBody,
        text: textBody,
        attachments: [mainSummaryAttachment]
      });
      emailMessageId = info?.messageId || null;

      if (sendSupplierStatusReports) {
        const supGroups = collectSupplierStatusGroups(scopedReports, supplierDirEntries);
        for (const sg of supGroups) {
          const supRef = await allocateExcelReportRefNumber('RMASTATUS-SUMMARY', requestedTestMode);
          const supRes = buildRmaDailySummaryXlsxBytes({
            reports: scopedReports,
            catalogProducts: ctx.allProducts || [],
            targetDate: summaryDateYmd,
            dateYmd: summaryDateYmd,
            stream: 'supplier_outbound',
            supplierKeyFilter: sg.supplierKey,
            isTestMode: requestedTestMode,
            reportRefNumber: supRef
          });
          if (supRes.dataset.lineCount === 0) continue;
          const supTo = requestedTestMode ? sandboxEmail : sg.toList.join(', ');
          const supCc = requestedTestMode ? [] : sg.ccList;
          const supSub = formatTestEmailSubject(`${supRef} (${summaryDateYmd}) — ${sg.supplierName} (${supRes.dataset.totalReturnedPcs} pcs)`, requestedTestMode);
          const supFile = `${String(supSub || supRef).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}.xlsx`;
          try {
            // Supplier-facing Excel files are intentionally unencrypted so suppliers can open them directly
            const supSummaryAttachment = {
              filename: supFile,
              content: Buffer.from(supRes.bytes),
              contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            };
            await smtp.transporter.sendMail({
              from: `"${finalFromName}" <${smtp.smtpUser}>`,
              to: supTo,
              cc: supCc.length > 0 ? supCc : undefined,
              subject: supSub,
              text: `${supSub}\nReport Ref #: ${supRef}\nSupplier: ${sg.supplierName}\nItems: ${supRes.dataset.lineCount}, Total Pcs: ${supRes.dataset.totalReturnedPcs}, Not Returned: ${supRes.dataset.totalNotReturnedPcs}`,
              attachments: [supSummaryAttachment]
            });
            supplierDispatches.push({ supplierName: sg.supplierName, reportRefNumber: supRef, subject: supSub, to: supTo, lineCount: supRes.dataset.lineCount });
          } catch {}
        }
      }

      if (!requestedTestMode) {
        await supabase.from('rma_settings').upsert({ key: LAST_SUMMARY_SENT_PHT_KEY, value: todayManila, updated_at: new Date().toISOString() });
      }
    }

    const rawSummaryBuf = Buffer.from(bytes);
    const exportSummaryBuf = (includeAttachmentBase64 && ctx.xlsxProtCfg?.enabled && ctx.xlsxProtCfg?.password)
      ? await encryptXlsxBuffer(rawSummaryBuf, ctx.xlsxProtCfg.password)
      : rawSummaryBuf;

    return {
      status: 200,
      data: {
        success: true, dryRun, isTestMode: requestedTestMode, dateYmd: summaryDateYmd,
        subject: finalSubject, filename, reportRefNumber: summaryReportRef, to: finalTo, cc: finalCc, messageId: emailMessageId,
        supplierDispatches, dataset,
        ...(includeAttachmentBase64 ? { attachmentBase64: exportSummaryBuf.toString('base64') } : {})
      }
    };
  } catch (err) {
    console.error('[Daily Summary Handler Error]:', err);
    return { status: 500, data: { success: false, error: 'DAILY_SUMMARY_ERROR', message: err.message || 'Failed to generate Daily Summary.' } };
  }
}

export async function handleDailySummaryEmail(req, res, payload = {}) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' }, req);
  }
  const out = await executeDailySummaryEmail(req, payload);
  return sendJson(res, out.status, out.data, req);
}

async function executeDailyAuditMatrixEmail(req, payload = {}) {
  const body = (payload && typeof payload === 'object') ? payload : {};
  try {
    const ctx = await loadReportRuntimeContext(req, body, LAST_AUDIT_SENT_PHT_KEY, 'audit_matrix');
    if (ctx.authError) return { status: ctx.authError.status, data: { success: false, error: ctx.authError.error, message: ctx.authError.message } };
    if (ctx.settingsErr) return { status: 500, data: { success: false, error: 'SETTINGS_QUERY_FAILED', message: ctx.settingsErr.message } };
    if (ctx.reportsErr) return { status: 500, data: { success: false, error: 'REPORTS_QUERY_FAILED', message: ctx.reportsErr.message } };
    if (ctx.skipResponse) return { status: 200, data: ctx.skipResponse };

    const {
      caller, dryRun, includeAttachmentBase64, requestedTestMode, todayManila, matrixConfig,
      sandboxEmail, targetTimePht, secondPartyCounts, allProducts,
      scopedReports, resolvedStream, finalTo, finalCc,
      supplierDirEntries, sendSupplierStatusReports, liveRecipientsPreview
    } = ctx;

    const { startDate, endDate } = resolveMatrixDateWindow({
      requestedStartDate: sanitizeYmd(body.startDate || req.query?.startDate),
      requestedEndDate: sanitizeYmd(body.endDate || req.query?.endDate),
      body,
      query: req.query,
      matrixConfig,
      scopedReports,
      todayManila
    });
    const effectiveSecondParty = Array.isArray(body.secondPartyCounts) ? body.secondPartyCounts : secondPartyCounts;

    const auditReportRef = await allocateExcelReportRefNumber('RMA-AUDITMATRIX', requestedTestMode);
    const { buildRmaAuditMatrixXlsxBytes } = await import('../../src/utils/exportAuditMatrixXlsx.js');
    const { bytes, dataset } = buildRmaAuditMatrixXlsxBytes({
      reports: scopedReports,
      catalogProducts: allProducts,
      secondPartyCounts: effectiveSecondParty,
      startDate,
      endDate,
      stream: resolvedStream,
      isTestMode: requestedTestMode,
      reportRefNumber: auditReportRef
    });

    const nowDate = new Date();
    const generatedManila = formatManilaTimestampDisplay(nowDate);
    const baseSubject = `${auditReportRef} (${startDate} to ${endDate}) — ${dataset.lineCount} lines (Self ${dataset.selfTotals.returned} vs 2nd Party ${dataset.secondPartyTotals.returned})`;
    const finalSubject = formatTestEmailSubject(baseSubject, requestedTestMode);
    const filename = `${String(finalSubject || auditReportRef).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}.xlsx`;
    const finalFromName = requestedTestMode ? '[TEST] Pingcon RMA Operations Portal' : 'Pingcon RMA Operations Portal';

    const htmlBody = buildReportEmailHtml({
      badgeLabel: requestedTestMode ? '[TEST] 3-TAB AUDIT MATRIX' : `DAILY ${formatTime12hFromHhmm(targetTimePht)} PHT AUDIT MATRIX`,
      headlineTitle: 'RMA 3-Tab Audit Matrix (Result = Self - Second Party)',
      subtitleText: `Reconciliation Workbook (${auditReportRef}): Tab 1 (Result), Tab 2 (Self), Tab 3 (Second Party)`,
      kpis: [
        { label: 'Audit Lines', value: dataset.lineCount.toLocaleString() },
        { label: 'Self Total Pcs', value: dataset.selfTotals.returned.toLocaleString() },
        { label: 'Net Variance Pcs', value: dataset.resultTotals.returned.toLocaleString() }
      ],
      breakdownHtml: `<strong>3-Tab Reconciliation:</strong> Result (=Self - Second Party) across Returned=${dataset.resultTotals.returned.toLocaleString()}, Picked Up Self=${dataset.selfTotals.pickedUp.toLocaleString()}, Not Returned Self=${dataset.selfTotals.notReturned.toLocaleString()}, Manually Scrapped Self=${(dataset.selfTotals.manuallyScrapped || 0).toLocaleString()}, Second Party=${dataset.secondPartyTotals.returned.toLocaleString()}`,
      startDate,
      endDate,
      generatedManila,
      filename,
      reportRefNumber: auditReportRef,
      toEmail: finalTo,
      ccList: finalCc,
      liveRecipientsPreview,
      isTestMode: requestedTestMode,
      triggeredBy: caller.actor,
      sandboxEmail,
      footerLabel: 'Pingcon Marketing Operations • Automated Daily RMA-AUDITMATRIX (.xlsx)'
    });
    const textBody = `${finalSubject}\nReport Ref #: ${auditReportRef}\n3 Tabs: Result (=Self - Second Party), Self, Second Party (Balance: H = I + J + K + L)\nLines: ${dataset.lineCount}, Self Returned: ${dataset.selfTotals.returned}, Self Picked Up: ${dataset.selfTotals.pickedUp}, Self Not Returned: ${dataset.selfTotals.notReturned}, Self Manual Scrap: ${dataset.selfTotals.manuallyScrapped || 0}, Second Party Pcs: ${dataset.secondPartyTotals.returned}, Net Variance: ${dataset.resultTotals.returned}\nTo: ${finalTo}${requestedTestMode && liveRecipientsPreview ? `\n[IF LIVE PRODUCTION -> TO: ${(liveRecipientsPreview.toList || []).join(', ') || 'None'}${(liveRecipientsPreview.ccList || []).length ? ` | CC: ${liveRecipientsPreview.ccList.join(', ')}` : ''}]` : ''}`;

    const smtp = createSmtpTransport();
    let emailMessageId = null;
    const supplierDispatches = [];

    if (!dryRun) {
      if (!smtp.configured) {
        return { status: 200, data: { success: false, notConfigured: true, user: smtp.smtpUser, message: 'SMTP credentials not configured.' } };
      }
      const mainSummaryAttachment = await protectXlsxAttachment(
        { filename, content: Buffer.from(bytes), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        ctx.xlsxProtCfg
      );
      const info = await smtp.transporter.sendMail({
        from: `"${finalFromName}" <${smtp.smtpUser}>`,
        to: finalTo,
        cc: finalCc.length > 0 ? finalCc : undefined,
        subject: finalSubject,
        html: htmlBody,
        text: textBody,
        attachments: [mainSummaryAttachment]
      });
      emailMessageId = info?.messageId || null;

      if (sendSupplierStatusReports) {
        const supGroups = collectSupplierStatusGroups(scopedReports, supplierDirEntries);
        for (const sg of supGroups) {
          const supRef = await allocateExcelReportRefNumber('RMASTATUS-AUDITMATRIX', requestedTestMode);
          const supRes = buildRmaAuditMatrixXlsxBytes({
            reports: scopedReports,
            catalogProducts: allProducts,
            secondPartyCounts: effectiveSecondParty,
            startDate,
            endDate,
            stream: 'supplier_outbound',
            supplierKeyFilter: sg.supplierKey,
            isTestMode: requestedTestMode,
            reportRefNumber: supRef
          });
          if (supRes.dataset.lineCount === 0) continue;
          const supTo = requestedTestMode ? sandboxEmail : sg.toList.join(', ');
          const supCc = requestedTestMode ? [] : sg.ccList;
          const supSub = formatTestEmailSubject(`${supRef} (${startDate} to ${endDate}) — ${sg.supplierName}`, requestedTestMode);
          const supFile = `${String(supSub || supRef).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}.xlsx`;
          try {
            // Supplier-facing Excel files are intentionally unencrypted so suppliers can open them directly
            const supAuditAttachment = {
              filename: supFile,
              content: Buffer.from(supRes.bytes),
              contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            };
            await smtp.transporter.sendMail({
              from: `"${finalFromName}" <${smtp.smtpUser}>`,
              to: supTo,
              cc: supCc.length > 0 ? supCc : undefined,
              subject: supSub,
              text: `${supSub}\nReport Ref #: ${supRef}\nSupplier: ${sg.supplierName}\nLines: ${supRes.dataset.lineCount}, Self Pcs: ${supRes.dataset.selfTotals.returned}, Variance: ${supRes.dataset.resultTotals.returned}`,
              attachments: [supAuditAttachment]
            });
            supplierDispatches.push({ supplierName: sg.supplierName, reportRefNumber: supRef, subject: supSub, to: supTo, lineCount: supRes.dataset.lineCount });
          } catch {}
        }
      }

      if (!requestedTestMode) {
        await supabase.from('rma_settings').upsert({ key: LAST_AUDIT_SENT_PHT_KEY, value: todayManila, updated_at: new Date().toISOString() });
      }
    }

    const rawAuditBuf = Buffer.from(bytes);
    const exportAuditBuf = (includeAttachmentBase64 && ctx.xlsxProtCfg?.enabled && ctx.xlsxProtCfg?.password)
      ? await encryptXlsxBuffer(rawAuditBuf, ctx.xlsxProtCfg.password)
      : rawAuditBuf;

    return {
      status: 200,
      data: {
        success: true, dryRun, isTestMode: requestedTestMode, startDate, endDate,
        subject: finalSubject, filename, reportRefNumber: auditReportRef, to: finalTo, cc: finalCc, messageId: emailMessageId,
        supplierDispatches, dataset,
        ...(includeAttachmentBase64 ? { attachmentBase64: exportAuditBuf.toString('base64') } : {})
      }
    };
  } catch (err) {
    console.error('[Daily Audit Matrix Handler Error]:', err);
    return { status: 500, data: { success: false, error: 'DAILY_AUDIT_MATRIX_ERROR', message: err.message || 'Failed to generate Audit Matrix.' } };
  }
}

export async function handleDailyAuditMatrixEmail(req, res, payload = {}) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' }, req);
  }
  const out = await executeDailyAuditMatrixEmail(req, payload);
  return sendJson(res, out.status, out.data, req);
}

export async function handleSecondPartyCounts(req, res, payload = {}) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const caller = await authorizeCronOrAdmin(req);
  if (!caller.authorized) {
    return sendJson(res, caller.status, { success: false, error: caller.error, message: caller.message }, req);
  }

  try {
    if (req.method === 'GET' || payload?.operation === 'get') {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', SECOND_PARTY_COUNTS_KEY)
        .maybeSingle();
      if (error) {
        return sendJson(res, 500, { success: false, error: error.message }, req);
      }
      const counts = parseJsonSetting(data?.value, []);
      return sendJson(res, 200, { success: true, counts: Array.isArray(counts) ? counts : [] }, req);
    }

    const entries = Array.isArray(payload?.counts) ? payload.counts : [];
    const normalized = entries
      .filter((e) => e && typeof e === 'object')
      .map((e) => ({
        key: String(e.key || e.sku || e.barcode || '').trim(),
        sku: String(e.sku || '').trim(),
        barcode: String(e.barcode || '').trim(),
        productName: String(e.productName || e.name || '').trim(),
        partyName: String(e.partyName || '').trim(),
        pcsReturned: Number(e.pcsReturned || 0),
        pcsNotReturned: Number(e.pcsNotReturned || 0),
        totalPcs: Number(e.totalPcs || (Number(e.pcsReturned || 0) + Number(e.pcsNotReturned || 0))),
        updatedAt: new Date().toISOString()
      }));

    const { error } = await supabase
      .from('rma_settings')
      .upsert({
        key: SECOND_PARTY_COUNTS_KEY,
        value: normalized,
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

    if (error) {
      return sendJson(res, 500, { success: false, error: error.message }, req);
    }
    return sendJson(res, 200, { success: true, counts: normalized }, req);
  } catch (err) {
    return sendJson(res, 500, { success: false, error: err.message }, req);
  }
}
