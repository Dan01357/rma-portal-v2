/**
 * Weekly Consolidated Supplier RMA Report Handler
 * Invoked via:
 * - POST/GET /api/send-email?action=weekly-supplier-report
 * - GET      /api/send-email?action=weekly-supplier-report-logs
 *
 * Sends ONE consolidated email (with unencrypted `.xlsx` summary) per supplier,
 * respecting Asia/Manila day-of-week + HH:mm schedule (default: Tuesday 1:00 PM PHT),
 * strict Live vs. Test Mode isolation, and Global + Per-Supplier external email controls.
 */
import { supabase } from './supabase.js';
import { authorizeCronOrAdmin } from './cronAuth.js';
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  normalizeSupplierDirectoryKey,
  parseSupplierDirectoryValue,
  isSyntheticUnroutableEmail
} from '../../src/utils/supplierDirectoryHelpers.js';
import { splitEmailStringOrList, getManilaDateYmd } from '../../src/utils/followUpWorkflow.js';
import {
  getExternalEmailConfigSettingsKey,
  parseExternalEmailConfig,
  classifyAndFilterExternalRecipients,
  injectSuppressedExternalBanner,
  evaluateExternalSmsFallbackPolicy
} from '../../src/utils/externalEmailPolicy.js';
import {
  TEST_SANDBOX_PHONE_SETTINGS_KEY,
  normalizePhMobileNumber,
  buildRmaSmsTemplate
} from '../../src/utils/smsHelpers.js';
import {
  WEEKLY_SUPPLIER_REPORT_CONFIG_KEY,
  TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY,
  WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY,
  TEST_WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY,
  WEEKLY_SUPPLIER_REPORT_STATUS_KEY,
  WEEKLY_SUPPLIER_REPORT_LOGS_KEY,
  getWeeklySupplierReportConfigSettingsKey,
  getWeeklySupplierReportLastSentKey,
  getWeeklySupplierReportStatusKey,
  getWeeklySupplierReportLogsKey,
  parseWeeklySupplierReportConfig,
  shouldRunWeeklySupplierReportNow,
  resolveWeeklyReportDateWindow,
  mergeSupplierDebitClaimsForReport,
  buildSupplierReplacementsForReport,
  groupSupplierRmasForWeeklyReport,
  buildWeeklySupplierReportEmailContent,
  buildWeeklySupplierReportXlsxAttachment
} from '../../src/utils/weeklySupplierReport.js';

const MAX_WEEKLY_LOG_ENTRIES = 30;

function parseMaybeJson(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  return raw;
}

function buildSupplierDirLookup(rawDir) {
  const map = new Map();
  const list = parseSupplierDirectoryValue(rawDir);
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const key = normalizeSupplierDirectoryKey(entry.supplier_name || entry.supplierName);
    if (!key) continue;
    map.set(key, {
      supplierName: String(entry.supplier_name || entry.supplierName || '').trim(),
      emailToList: splitEmailStringOrList(entry.email_to || entry.supplier_email_to || ''),
      emailCcList: splitEmailStringOrList(entry.email_cc || entry.supplier_email_cc || ''),
      contactPhone: normalizePhMobileNumber(entry.contact_phone || entry.contactPhone || entry.phone || ''),
      emailEnabled: entry.email_enabled !== false
    });
  }
  return map;
}

async function persistWeeklyReportRunOutcome({
  db,
  nowIso,
  durationMs,
  triggerSource,
  caller,
  isTestMode = false,
  modeLabel,
  runStatus,
  dateWindow,
  suppliersProcessed = [],
  errors = [],
  skipReason = null
}) {
  try {
    const statusKey = getWeeklySupplierReportStatusKey(isTestMode);
    const logsKey = getWeeklySupplierReportLogsKey(isTestMode);
    const { data: rows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [statusKey, logsKey]);
    const map = new Map((rows || []).map((r) => [r.key, r.value]));
    const prevLogs = parseMaybeJson(map.get(logsKey), []);
    const logs = Array.isArray(prevLogs) ? [...prevLogs] : [];

    const sentCount = suppliersProcessed.filter((s) => s.status === 'sent').length;
    const suppressedCount = suppliersProcessed.filter((s) => s.externalSuppressed).length;
    const errCount = errors.length;

    const statusSummary = {
      lastRunAt: nowIso,
      lastStatus: runStatus,
      lastTriggerSource: triggerSource,
      lastCaller: caller,
      lastMode: modeLabel,
      isTestMode: Boolean(isTestMode),
      durationMs,
      periodLabel: dateWindow?.periodLabel || null,
      skipReason: skipReason || null,
      lastStats: {
        suppliersGrouped: suppliersProcessed.length,
        emailsSent: sentCount,
        externalSuppressedCount: suppressedCount,
        errorCount: errCount
      }
    };

    await db
      .from('rma_settings')
      .upsert({ key: statusKey, value: statusSummary, updated_at: nowIso }, { onConflict: 'key' });

    if (runStatus === 'skipped' && triggerSource === 'cron_scheduler') {
      return;
    }

    logs.unshift({
      id: `wsr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      triggerSource,
      caller,
      mode: modeLabel,
      isTestMode: Boolean(isTestMode),
      status: runStatus,
      durationMs,
      periodLabel: dateWindow?.periodLabel || null,
      suppliersGrouped: suppliersProcessed.length,
      emailsSent: sentCount,
      externalSuppressedCount: suppressedCount,
      errorCount: errCount,
      skipReason: skipReason || null,
      details: suppliersProcessed.slice(0, 15).map((s) => ({
        supplierName: s.supplierName,
        totalRmas: s.totalRmas,
        pendingPickup: s.pendingPickupCount,
        completedResolved: s.completedResolvedCount,
        autoScrappedHeld: s.autoScrappedHeldCount,
        notPickedUp: s.notPickedUpCount,
        alreadyPickedUp: s.alreadyPickedUpCount,
        unpricedCount: s.unpricedCount,
        deliveredTo: (s.deliveredTo || []).join(', '),
        externalSuppressed: Boolean(s.externalSuppressed),
        status: s.status
      }))
    });

    await db
      .from('rma_settings')
      .upsert({
        key: logsKey,
        value: logs.slice(0, MAX_WEEKLY_LOG_ENTRIES),
        updated_at: nowIso
      }, { onConflict: 'key' });
  } catch (err) {
    console.warn('[weeklySupplierReportHandler] Non-blocking telemetry error:', err?.message || err);
  }
}

export async function handleGetWeeklySupplierReportLogs(req, res, deps = {}) {
  const db = deps.supabaseClient || supabase;
  const authorize = deps.authorizeCronOrAdmin || authorizeCronOrAdmin;
  const auth = await authorize(req);
  if (!auth?.authorized) {
    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Unauthorized caller. Provide CRON_SECRET or Admin Bearer JWT.'
    });
  }

  const query = req.query || {};
  const isTestMode = String(query.isTestMode || '').toLowerCase() === 'true';
  const statusKey = getWeeklySupplierReportStatusKey(isTestMode);
  const logsKey = getWeeklySupplierReportLogsKey(isTestMode);

  try {
    const { data: rows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [statusKey, logsKey]);
    const map = new Map((rows || []).map((r) => [r.key, r.value]));
    const statusSummary = parseMaybeJson(map.get(statusKey), null);
    const rawLogs = parseMaybeJson(map.get(logsKey), []);
    return res.status(200).json({
      success: true,
      isTestMode,
      statusSummary,
      logs: Array.isArray(rawLogs) ? rawLogs : []
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed loading weekly supplier report logs.',
      statusSummary: null,
      logs: []
    });
  }
}

export async function handleWeeklySupplierReport(req, res, payload = {}, deps = {}) {
  const startedWallMs = Date.now();
  const db = deps.supabaseClient || supabase;
  const authorize = deps.authorizeCronOrAdmin || authorizeCronOrAdmin;
  const sendSmsFn = deps.sendSmsFn || (async (opts) => {
    const { sendSemaphoreSmsInternal } = await import('./semaphoreSmsHandler.js');
    return sendSemaphoreSmsInternal(opts);
  });
  const nowDate = deps.nowDate instanceof Date ? deps.nowDate : new Date();
  const nowIso = nowDate.toISOString();

  const auth = await authorize(req);
  if (!auth?.authorized) {
    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Unauthorized caller. Provide CRON_SECRET or Admin Bearer JWT.'
    });
  }

  const body = (payload && typeof payload === 'object') ? payload : {};
  const query = req.query || {};

  const isTestMode = Boolean(
    body.isTestMode === true ||
    String(query.isTestMode || '').toLowerCase() === 'true'
  );
  const dryRun = Boolean(
    body.dryRun === true ||
    String(query.dryRun || '').toLowerCase() === 'true'
  );
  const force = Boolean(
    body.force === true ||
    String(query.force || '').toLowerCase() === 'true'
  );
  const respectSchedule = Boolean(
    body.respectSchedule === true ||
    String(query.respectSchedule || '').toLowerCase() === 'true'
  );
  const targetSupplierName = String(body.supplierName || query.supplierName || '').trim();
  const targetSupplierNames = Array.isArray(body.supplierNames)
    ? body.supplierNames.map((n) => String(n || '').trim()).filter(Boolean)
    : null;
  const hasExplicitRangeOverride = Boolean(
    body.rangeMode || query.rangeMode || body.startDate || query.startDate || body.endDate || query.endDate
  );
  const triggerSource = auth.callerType === 'cron'
    ? 'cron_scheduler'
    : (dryRun ? 'admin_dry_run_preview' : 'admin_manual_dispatch');
  const modeLabel = isTestMode ? 'Test Sandbox' : 'Live Production';

  const cfgKey = getWeeklySupplierReportConfigSettingsKey(isTestMode);
  const lastSentKey = getWeeklySupplierReportLastSentKey(isTestMode);
  const extCfgKey = getExternalEmailConfigSettingsKey(isTestMode);
  const supDirKey = isTestMode ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_SETTINGS_KEY;
  const custDirKey = isTestMode ? TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY : CUSTOMER_DIRECTORY_SETTINGS_KEY;
  const intGlobalKey = isTestMode ? 'test_email_recipients' : 'email_recipients';
  const intByTypeKey = isTestMode ? 'test_email_recipients_by_type' : 'email_recipients_by_type';

  // 0. Ultra-Lightweight 2-Key Preflight Query (Supabase Free-Tier Egress & Fluid CPU Guardrail):
  // Read ONLY `cfgKey` + `lastSentKey` (~250 bytes) BEFORE loading Supplier/Customer Directories or claims stores.
  const settingsMap = new Map();
  try {
    const { data: preflightRows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [cfgKey, lastSentKey]);
    for (const row of preflightRows || []) {
      if (row?.key) settingsMap.set(row.key, row.value);
    }
  } catch (err) {
    console.warn('[weeklySupplierReportHandler] Preflight settings read warning:', err?.message || err);
  }

  const reportConfig = parseWeeklySupplierReportConfig(settingsMap.get(cfgKey));
  const lastSentPhtDate = String(settingsMap.get(lastSentKey) || '').trim();

  // Schedule guard (used by cron-job.org / GitHub Actions hourly PHT cron)
  if (respectSchedule && !force) {
    const sched = shouldRunWeeklySupplierReportNow({
      config: reportConfig,
      lastSentPhtDate,
      nowDate,
      force: false
    });
    if (!sched.shouldRun) {
      return res.status(200).json({
        success: true,
        skipped: true,
        preflightOnly: true,
        reason: sched.reason,
        mode: modeLabel,
        schedule: sched
      });
    }
  }

  // 1. Load remaining 12 settings keys ONLY when the weekly report is actually due to run
  try {
    const { data: settingsRows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [
        extCfgKey,
        supDirKey,
        custDirKey,
        SUPPLIER_DIRECTORY_SETTINGS_KEY,
        CUSTOMER_DIRECTORY_SETTINGS_KEY,
        intGlobalKey,
        intByTypeKey,
        'test_sandbox_email',
        TEST_SANDBOX_PHONE_SETTINGS_KEY,
        'supplier_claims_store',
        'voided_supplier_claims_store',
        'replacement_ledger_meta_store'
      ]);
    for (const row of settingsRows || []) {
      if (row?.key) settingsMap.set(row.key, row.value);
    }
  } catch (err) {
    console.warn('[weeklySupplierReportHandler] Settings read warning:', err?.message || err);
  }

  const {
    createSmtpTransport,
    DEFAULT_EMAIL_RECIPIENTS,
    DEFAULT_SANDBOX_EMAIL,
    normalizeSandboxEmail,
    escapeEmailHtml
  } = await import('./smtpMailer.js');

  const extEmailConfig = parseExternalEmailConfig(settingsMap.get(extCfgKey));
  const sandboxEmail = normalizeSandboxEmail(
    body.sandboxEmail || settingsMap.get('test_sandbox_email') || DEFAULT_SANDBOX_EMAIL
  );

  const rawOverrideStart = String(body.startDate || query.startDate || '').trim();
  const rawOverrideEnd = String(body.endDate || query.endDate || '').trim();
  if (rawOverrideStart && rawOverrideEnd && rawOverrideStart > rawOverrideEnd) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_DATE_RANGE',
      message: 'startDate must be on or before endDate (YYYY-MM-DD).'
    });
  }

  const dateWindow = resolveWeeklyReportDateWindow({
    config: reportConfig,
    overrideStartDate: rawOverrideStart,
    overrideEndDate: rawOverrideEnd,
    overrideRangeMode: body.rangeMode || query.rangeMode || '',
    overrideRollingDays: body.rollingDays ?? query.rollingDays ?? null,
    nowDate
  });

  // Load RMAs, catalog products, and supplier claims (explicit lightweight columns only; no non-existent tables/columns)
  const WEEKLY_RMA_REPORT_COLUMNS =
    'id, rma_number, rma_type, barcode, code, name, quantity, supplier_name, price, price_with_vat, unit_name, status, reason, explanation, si_number, dr_number, po_number, invoice_dr_number, store_branch, expiry_date, batch_lot_number, ai_document_metadata, notes, disposition, warehouse_location, inspected_by, inspected_at, ae_name, ae_email, company, audit_trail, created_at';
  const WEEKLY_SUPPLIER_CLAIM_COLUMNS =
    'id, claim_number, supplier_name, generated_by, total_quantity, total_claim_amount, items, status, notes, created_at, updated_at';

  let rmaRows = [];
  let catalogProducts = [];
  let dbSupplierClaims = [];

  try {
    let q = db
      .from('rma_reports')
      .select(WEEKLY_RMA_REPORT_COLUMNS)
      .eq('rma_type', 'supplier_outbound');
    if (typeof q.not === 'function') {
      q = q.not('status', 'eq', 'deleted');
    }
    if (isTestMode && typeof q.or === 'function') {
      q = q.or(
        'rma_number.ilike.RMA-TEST-%,notes.ilike.%[TEST_MODE]%,ai_document_metadata->>is_test.eq.true,ai_document_metadata->>test_mode.eq.true'
      );
    }
    const { data, error } = await q
      .order('created_at', { ascending: false })
      .limit(3000);
    if (error) throw error;
    rmaRows = Array.isArray(data) ? data : [];
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: `Failed loading RMA reports: ${err?.message || err}`
    });
  }

  try {
    const { data } = await db.from('products').select('id, barcode, code, name, supplier_name, price, price_with_vat, unit_name').limit(3000);
    if (Array.isArray(data)) catalogProducts = data;
  } catch {}

  try {
    const { data } = await db.from('supplier_claims').select(WEEKLY_SUPPLIER_CLAIM_COLUMNS).limit(2000);
    if (Array.isArray(data)) dbSupplierClaims = data;
  } catch {}

  // Merge Debit Claims (public.supplier_claims + rma_settings.supplier_claims_store - voided + legacy pickup claims)
  // and synthesize Supplier Replacements (rma_reports + rma_settings.replacement_ledger_meta_store)
  // with 100% parity to api/_lib/ledgerReportEmailHandler.js and live Admin Ledgers.
  const storeClaims = parseMaybeJson(settingsMap.get('supplier_claims_store'), []);
  const voidedClaimNumbers = parseMaybeJson(settingsMap.get('voided_supplier_claims_store'), []);
  const replacementMetaMap = parseMaybeJson(settingsMap.get('replacement_ledger_meta_store'), {});

  const supplierClaims = mergeSupplierDebitClaimsForReport({
    dbClaims: dbSupplierClaims,
    storeClaims,
    voidedClaimNumbers,
    rmaReports: rmaRows,
    catalogProducts,
    isTestMode
  });

  const replacementLedger = buildSupplierReplacementsForReport({
    rmaReports: rmaRows,
    replacementMetaMap,
    catalogProducts,
    isTestMode
  });

  const activeSupDirRaw = parseSupplierDirectoryValue(settingsMap.get(supDirKey));
  const activeCustDirRaw = parseSupplierDirectoryValue(settingsMap.get(custDirKey));
  const activeSupDirMap = buildSupplierDirLookup(activeSupDirRaw);

  // Live directory emails set (for strict Test Mode SMTP leak protection)
  const liveDirEmailSet = new Set();
  if (isTestMode) {
    [
      ...parseSupplierDirectoryValue(settingsMap.get(SUPPLIER_DIRECTORY_SETTINGS_KEY)),
      ...parseSupplierDirectoryValue(settingsMap.get(CUSTOMER_DIRECTORY_SETTINGS_KEY))
    ].forEach((entry) => {
      splitEmailStringOrList(entry?.email_to ?? entry?.emailTo).forEach((e) => liveDirEmailSet.add(e));
      splitEmailStringOrList(entry?.email_cc ?? entry?.emailCc).forEach((e) => liveDirEmailSet.add(e));
    });
  }

  // Internal recipients resolution
  const savedIntGlobal = parseMaybeJson(settingsMap.get(intGlobalKey), null);
  const savedIntByType = parseMaybeJson(settingsMap.get(intByTypeKey), null);
  const weeklyProf = savedIntByType?.weekly_supplier_report || {};
  const followUpProf = savedIntByType?.supplier_followup || {};
  const newRmaProf = savedIntByType?.new_rma || {};

  const defaultIntTo = isTestMode
    ? [sandboxEmail]
    : splitEmailStringOrList(DEFAULT_EMAIL_RECIPIENTS?.toEmail);
  const defaultIntCc = isTestMode
    ? []
    : splitEmailStringOrList(DEFAULT_EMAIL_RECIPIENTS?.baseCcList);

  const internalTo = Array.from(new Set([
    ...splitEmailStringOrList(weeklyProf?.toList ?? weeklyProf?.toEmail ?? weeklyProf?.to),
    ...splitEmailStringOrList(followUpProf?.toList ?? followUpProf?.toEmail ?? followUpProf?.to),
    ...splitEmailStringOrList(newRmaProf?.toList ?? newRmaProf?.toEmail ?? newRmaProf?.to),
    ...splitEmailStringOrList(savedIntGlobal?.toList ?? savedIntGlobal?.toEmail)
  ]));
  const baseInternalTo = internalTo.length > 0 ? internalTo : defaultIntTo;

  const baseInternalCc = Array.from(new Set([
    ...splitEmailStringOrList(weeklyProf?.ccList ?? weeklyProf?.cc),
    ...splitEmailStringOrList(followUpProf?.ccList ?? followUpProf?.cc),
    ...splitEmailStringOrList(newRmaProf?.ccList ?? newRmaProf?.cc),
    ...splitEmailStringOrList(savedIntGlobal?.baseCcList ?? savedIntGlobal?.ccList),
    ...(internalTo.length === 0 ? defaultIntCc : [])
  ])).filter((e) => !baseInternalTo.includes(e));

  const { groups, skippedUnassignedCount, skippedExcludedSupplierCount } = groupSupplierRmasForWeeklyReport({
    reports: rmaRows,
    catalogProducts,
    supplierClaims,
    replacementLedger,
    supplierDirectory: activeSupDirRaw,
    config: reportConfig,
    dateWindow,
    isTestMode,
    targetSupplierName,
    targetSupplierNames,
    ignoreSupplierRangeOverrides: hasExplicitRangeOverride,
    nowDate
  });

  let smtp = null;
  if (!dryRun) {
    smtp = deps.smtpTransport || createSmtpTransport();
    if (!smtp?.configured || !smtp?.transporter) {
      return res.status(200).json({
        success: false,
        notConfigured: true,
        message: 'SMTP credentials (GMAIL_APP_PASSWORD) not configured.'
      });
    }
  }

  const suppliersProcessed = [];
  const errors = [];

  for (const group of groups) {
    const dirHit = activeSupDirMap.get(group.supplierKey) || null;
    const reportMetaSupTo = [];
    const reportMetaSupCc = [];
    for (const r of group.sourceReports || []) {
      const fu = r?.ai_document_metadata?.follow_up;
      if (fu?.supplier_email_to) splitEmailStringOrList(fu.supplier_email_to).forEach((e) => reportMetaSupTo.push(e));
      if (fu?.supplier_email_cc) splitEmailStringOrList(fu.supplier_email_cc).forEach((e) => reportMetaSupCc.push(e));
    }

    const intendedSupplierTo = Array.from(new Set([
      ...(dirHit?.emailToList || []),
      ...reportMetaSupTo
    ]));
    const intendedSupplierCc = Array.from(new Set([
      ...(dirHit?.emailCcList || []),
      ...reportMetaSupCc
    ])).filter((e) => !intendedSupplierTo.includes(e));

    // Initial recipient list before External Email Policy & Test Mode Isolation
    let rawTo = intendedSupplierTo.length > 0 ? [...intendedSupplierTo] : [...baseInternalTo];
    let rawCc = intendedSupplierTo.length > 0
      ? Array.from(new Set([...intendedSupplierCc, ...baseInternalTo, ...baseInternalCc])).filter((e) => !rawTo.includes(e))
      : [...baseInternalCc];

    // Enforce Global + Per-Supplier External Email Policy
    const policy = classifyAndFilterExternalRecipients({
      toList: rawTo,
      ccList: rawCc,
      emailType: 'weekly_supplier_report',
      partyType: 'supplier',
      partyName: group.supplierName,
      explicitExternalTo: intendedSupplierTo,
      explicitExternalCc: intendedSupplierCc,
      globalConfig: extEmailConfig,
      supplierDirectory: activeSupDirRaw,
      customerDirectory: activeCustDirRaw,
      internalEmailAllowList: [...baseInternalTo, ...baseInternalCc, ...(isTestMode ? [sandboxEmail] : [])],
      internalFallbackTo: baseInternalTo,
      internalFallbackCc: baseInternalCc,
      sandboxEmail: isTestMode ? sandboxEmail : ''
    });

    let deliveredTo = policy.finalTo;
    let deliveredCc = policy.finalCc;

    // Test Mode defense-in-depth: never send to Live directory emails or synthetic unroutable domains
    if (isTestMode) {
      const safeTestFilter = (e) => !isSyntheticUnroutableEmail(e) && (!liveDirEmailSet.has(e) || e === sandboxEmail);
      deliveredTo = deliveredTo.filter(safeTestFilter);
      deliveredCc = deliveredCc.filter(safeTestFilter).filter((e) => !deliveredTo.includes(e));
      if (deliveredTo.length === 0) {
        deliveredTo = [sandboxEmail];
        deliveredCc = deliveredCc.filter((e) => e !== sandboxEmail);
      }
    } else {
      deliveredTo = deliveredTo.filter((e) => !isSyntheticUnroutableEmail(e));
      deliveredCc = deliveredCc.filter((e) => !isSyntheticUnroutableEmail(e) && !deliveredTo.includes(e));
    }

    const groupDateWindow = group.effectiveDateWindow || dateWindow;

    const xlsxAttachment = buildWeeklySupplierReportXlsxAttachment({
      group,
      dateWindow: groupDateWindow,
      isTestMode,
      nowDate
    });

    const content = buildWeeklySupplierReportEmailContent({
      group,
      dateWindow: groupDateWindow,
      isTestMode,
      nowDate,
      attachFilename: xlsxAttachment?.filename || ''
    });

    let finalHtml = content.html;
    let finalText = content.text;

    // Inject Intended External Recipients suppression banner if suppressed
    if (policy.hasSuppressedExternal) {
      const injected = injectSuppressedExternalBanner(finalHtml, finalText, policy);
      finalHtml = injected.html;
      finalText = injected.text;
    }

    // Inject Test Mode banner at top when in Test Mode
    if (isTestMode) {
      const testBanner = `
        <div style="background-color:#fef3c7;border:2px dashed #f59e0b;color:#92400e;padding:14px 18px;border-radius:12px;margin-bottom:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;">
          <div style="font-weight:800;font-size:14px;margin-bottom:6px;">🧪 TEST MODE — Weekly Consolidated Supplier RMA Report (Safe Sandbox Delivery)</div>
          <div>Routed exclusively to Test Mode recipient(s): <strong>${escapeEmailHtml(deliveredTo.join(', '))}</strong>${deliveredCc.length ? ` (CC: <strong>${escapeEmailHtml(deliveredCc.join(', '))}</strong>)` : ''}. Live suppliers were NOT emailed.</div>
          <div style="margin-top:6px;font-size:11px;color:#78350f;">
            • <strong>Supplier:</strong> ${escapeEmailHtml(group.supplierName)} &nbsp;|&nbsp;
            <strong>Intended Supplier Emails:</strong> <span style="font-family:monospace;">${escapeEmailHtml(intendedSupplierTo.join(', ') || 'None configured')}</span>${intendedSupplierCc.length ? ` (CC: <span style="font-family:monospace;">${escapeEmailHtml(intendedSupplierCc.join(', '))}</span>)` : ''}
          </div>
        </div>
      `;
      finalHtml = testBanner + finalHtml;
      finalText = `[TEST MODE - Weekly Consolidated Supplier RMA Report -> TO: ${deliveredTo.join(', ')}]\n\n${finalText}`;
    }

    const intendedExternalEmails = [...intendedSupplierTo, ...intendedSupplierCc];
    const supplierPhone = dirHit?.contactPhone || '';
    const smsPolicy = evaluateExternalSmsFallbackPolicy({
      partyType: 'supplier',
      partyName: group.supplierName,
      emailType: 'weekly_supplier_report',
      externalEmails: intendedExternalEmails,
      phoneNumber: supplierPhone,
      globalConfig: extEmailConfig,
      supplierDirectory: activeSupDirRaw,
      customerDirectory: activeCustDirRaw
    });

    const summaryEntry = {
      supplierName: group.supplierName,
      totalRmas: group.allItems.length,
      pendingPickupCount: group.pendingPickup.length,
      completedResolvedCount: group.completedResolved.length,
      autoScrappedHeldCount: group.autoScrappedHeld.length,
      notPickedUpCount: group.notPickedUp?.length ?? (group.pendingPickup.length + group.autoScrappedHeld.length),
      alreadyPickedUpCount: group.alreadyPickedUp?.length ?? group.completedResolved.length,
      unpricedCount: group.unpricedCount || 0,
      totalValueNonVat: group.totalValueNonVat || 0,
      totalValueWithVat: group.totalValueWithVat || 0,
      debitClaimsCount: group.debitClaimsCount || 0,
      replacementsCount: group.replacementsCount || 0,
      intendedSupplierTo,
      intendedSupplierCc,
      supplierPhone,
      deliveredTo,
      deliveredCc,
      externalSuppressed: Boolean(policy.hasSuppressedExternal),
      suppressedExternalRecipients: policy.suppressedExternalEmails || [],
      suppressionReasons: policy.suppressionReasons || [],
      smsFallback: {
        eligible: smsPolicy.allowed,
        reasonCode: smsPolicy.reasonCode,
        reason: smsPolicy.reason || ''
      },
      subject: content.subject,
      dateWindow: groupDateWindow,
      attachmentFilename: xlsxAttachment?.filename || null,
      status: dryRun ? 'preview' : 'pending',
      ...(dryRun ? { previewHtml: finalHtml } : {})
    };

    if (!dryRun) {
      try {
        await smtp.transporter.sendMail({
          from: `Pingcon Marketing RMA <${smtp.smtpUser}>`,
          to: deliveredTo.join(', '),
          ...(deliveredCc.length > 0 ? { cc: deliveredCc.join(', ') } : {}),
          subject: content.subject,
          html: finalHtml,
          text: finalText,
          attachments: xlsxAttachment ? [xlsxAttachment] : []
        });
        summaryEntry.status = 'sent';

        // Semaphore SMS fallback ONLY when supplier has NO email + valid PH mobile + External Delivery Controls ON
        if (smsPolicy.allowed) {
          try {
            const smsMsg = buildRmaSmsTemplate(
              'weekly_supplier_report',
              {
                periodLabel: groupDateWindow?.periodLabel || 'Weekly',
                totalRmas: group.allItems.length,
                pendingPickupCount: group.pendingPickup.length,
                resolvedCount: group.completedResolved.length,
                totalAmount: group.totalValueWithVat || group.totalValueNonVat || 0
              },
              { isTestMode }
            );
            const smsRes = await sendSmsFn(
              {
                to: supplierPhone,
                message: smsMsg,
                isTestMode,
                partyType: 'supplier',
                partyName: group.supplierName,
                emailType: 'weekly_supplier_report',
                externalEmails: intendedExternalEmails
              },
              { preloadedSettings: settingsMap, supabaseClient: db }
            );
            summaryEntry.smsFallback = {
              ...summaryEntry.smsFallback,
              ...smsRes
            };
          } catch (smsErr) {
            summaryEntry.smsFallback = {
              ...summaryEntry.smsFallback,
              success: false,
              creditsUsed: 0,
              error: smsErr?.message || 'SMS fallback failed.'
            };
          }
        }
      } catch (sendErr) {
        summaryEntry.status = 'error';
        summaryEntry.error = sendErr?.message || 'SMTP send failed';
        errors.push({ supplierName: group.supplierName, message: summaryEntry.error });
      }
    }

    suppliersProcessed.push(summaryEntry);
  }

  // Record idempotent last-sent PHT date for scheduled runs (strictly today in Asia/Manila, never dateWindow.endDate)
  const sentCount = suppliersProcessed.filter((s) => s.status === 'sent').length;
  if (!dryRun && respectSchedule && errors.length === 0) {
    try {
      const todayPht = getManilaDateYmd(nowDate);
      await db
        .from('rma_settings')
        .upsert({ key: lastSentKey, value: todayPht, updated_at: nowIso }, { onConflict: 'key' });
    } catch {}
  }

  if (!dryRun) {
    await persistWeeklyReportRunOutcome({
      db,
      nowIso,
      durationMs: Math.max(0, Date.now() - startedWallMs),
      triggerSource,
      caller: auth.actor || auth.callerType || 'system',
      isTestMode,
      modeLabel,
      runStatus: errors.length > 0 ? (sentCount > 0 ? 'partial' : 'error') : 'success',
      dateWindow,
      suppliersProcessed,
      errors
    });
  }

  return res.status(200).json({
    success: errors.length === 0,
    dryRun,
    isTestMode,
    mode: modeLabel,
    dateWindow,
    config: reportConfig,
    externalEmailConfig: extEmailConfig,
    suppliersCount: suppliersProcessed.length,
    emailsSent: sentCount,
    skippedUnassignedCount,
    skippedExcludedSupplierCount,
    suppliers: suppliersProcessed,
    errors
  });
}
