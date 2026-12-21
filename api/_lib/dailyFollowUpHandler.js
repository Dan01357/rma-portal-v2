import { supabase } from './supabase.js';
import { authorizeCronOrAdmin } from './cronAuth.js';
import {
  XLSX_PROTECTION_SETTINGS_KEY,
  parseXlsxProtectionValue,
  protectXlsxAttachment
} from './xlsxCrypto.js';
import {
  createSmtpTransport,
  DEFAULT_EMAIL_RECIPIENTS,
  DEFAULT_SANDBOX_EMAIL,
  normalizeSandboxEmail
} from './smtpMailer.js';
import {
  isTrashedRecord,
  isArchivedRecord,
  isTestRecord,
  collectIntakePhotosFromReports
} from '../../src/utils/rmaHelpers.js';
import {
  FOLLOW_UP_MAX_DAYS,
  DEFAULT_FOLLOWUP_CONFIG,
  normalizeTestStepIntervalSeconds,
  normalizeTimeHhmm,
  getManilaDateYmd,
  getManilaTimeHhmm,
  hasReachedManilaSchedule,
  splitEmailStringOrList,
  normalizeSupplierGroupKey,
  lookupSupplierDirectoryContact,
  computeFourStepWorkflow,
  buildFollowUpEmailSubject,
  buildFollowUpEmailContent,
  buildAutoDisposedEmailContent
} from '../../src/utils/followUpWorkflow.js';

import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  normalizeSupplierDirectoryKey,
  parseSupplierDirectoryValue,
  isSyntheticUnroutableEmail
} from '../../src/utils/supplierDirectoryHelpers.js';
import {
  EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
  TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
  parseExternalEmailConfig,
  classifyAndFilterExternalRecipients,
  injectSuppressedExternalBanner
} from '../../src/utils/externalEmailPolicy.js';
import {
  TEST_SANDBOX_PHONE_SETTINGS_KEY,
  normalizePhMobileNumber,
  buildRmaSmsTemplate
} from '../../src/utils/smsHelpers.js';

const EMAIL_RECIPIENTS_KEY = 'email_recipients';
const EMAIL_RECIPIENTS_BY_TYPE_KEY = 'email_recipients_by_type';
const TEST_EMAIL_RECIPIENTS_KEY = 'test_email_recipients';
const TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY = 'test_email_recipients_by_type';
const DAILY_FOLLOWUP_CONFIG_KEY = 'daily_followup_config';
const DAILY_FOLLOWUP_STATUS_KEY = 'daily_followup_run_status';
const DAILY_FOLLOWUP_LOGS_KEY = 'daily_followup_run_logs';
const DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY = 'daily_followup_last_completed_pht_date';
const MAX_FOLLOWUP_LOG_ENTRIES = 40;
const TEST_SANDBOX_EMAIL_KEY = 'test_sandbox_email';
const SUPPLIER_DIRECTORY_KEY = SUPPLIER_DIRECTORY_SETTINGS_KEY;

function parseSettingJson(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return fallback; }
  }
  return raw;
}

async function persistFollowUpRunOutcome({
  db,
  nowIso,
  durationMs,
  triggerSource,
  caller,
  modeLabel,
  runStatus,
  scannedCount = 0,
  followUpsSent = [],
  autoDisposed = [],
  skippedItems = [],
  errors = [],
  skipReason = null
}) {
  try {
    const { data: rows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [DAILY_FOLLOWUP_STATUS_KEY, DAILY_FOLLOWUP_LOGS_KEY]);
    const map = new Map((rows || []).map((r) => [r.key, r.value]));
    const prevStatus = parseSettingJson(map.get(DAILY_FOLLOWUP_STATUS_KEY), {});
    const prevLogs = parseSettingJson(map.get(DAILY_FOLLOWUP_LOGS_KEY), []);
    const logs = Array.isArray(prevLogs) ? [...prevLogs] : [];

    const sentCount = followUpsSent.length;
    const disposedCount = autoDisposed.length;
    const errCount = errors.length;
    const firstErr = errCount > 0
      ? `${errors[0]?.rmaNumber ? `${errors[0].rmaNumber}: ` : ''}${errors[0]?.message || 'Follow-up dispatch failed'}`
      : null;

    const nextStatus = {
      lastRunAt: nowIso,
      lastStatus: runStatus,
      lastTriggerSource: triggerSource,
      lastCaller: caller,
      lastMode: modeLabel,
      durationMs,
      lastDispatchAt: (sentCount > 0 || disposedCount > 0) ? nowIso : (prevStatus?.lastDispatchAt || null),
      lastErrorAt: errCount > 0 ? nowIso : (prevStatus?.lastErrorAt || null),
      lastErrorMessage: firstErr,
      lastStats: {
        scanned: scannedCount,
        followUpsSent: sentCount,
        autoDisposed: disposedCount,
        skippedCount: skippedItems.length,
        errorCount: errCount
      }
    };

    await db
      .from('rma_settings')
      .upsert({ key: DAILY_FOLLOWUP_STATUS_KEY, value: nextStatus, updated_at: nowIso }, { onConflict: 'key' });

    const shouldRecordLog = sentCount > 0 || disposedCount > 0 || errCount > 0 || triggerSource !== 'cron_auto_sweep';
    if (!shouldRecordLog) return;

    const compactDetails = [
      ...followUpsSent.slice(0, 12).map((s) => ({
        type: 'followup',
        rmaNumber: s.rmaNumber,
        supplierName: s.supplierName,
        calendarDay: s.calendarDay,
        to: Array.isArray(s.to) ? s.to.join(', ') : '',
        status: 'sent'
      })),
      ...autoDisposed.slice(0, 12).map((d) => ({
        type: 'auto_dispose',
        rmaNumber: d.rmaNumber,
        supplierName: d.supplierName,
        calendarDay: d.calendarDay,
        to: Array.isArray(d.to) ? d.to.join(', ') : '',
        status: 'auto_disposed'
      })),
      ...errors.slice(0, 8).map((e) => ({
        type: 'error',
        rmaNumber: e.rmaNumber || null,
        supplierName: e.supplierName || null,
        status: 'error',
        error: e.message || 'Dispatch failed'
      }))
    ];

    logs.unshift({
      id: `fu_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      triggerSource,
      caller,
      mode: modeLabel,
      status: runStatus,
      durationMs,
      scanned: scannedCount,
      followUpsSent: sentCount,
      autoDisposed: disposedCount,
      skippedCount: skippedItems.length,
      errorCount: errCount,
      skipReason: skipReason || null,
      error: firstErr,
      details: compactDetails
    });

    await db
      .from('rma_settings')
      .upsert({ key: DAILY_FOLLOWUP_LOGS_KEY, value: logs.slice(0, MAX_FOLLOWUP_LOG_ENTRIES), updated_at: nowIso }, { onConflict: 'key' });
  } catch (err) {
    console.warn('[dailyFollowUpHandler] Non-blocking telemetry log error:', err?.message || err);
  }
}

export async function handleGetDailyFollowUpLogs(req, res, deps = {}) {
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

  try {
    const { data: rows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [DAILY_FOLLOWUP_STATUS_KEY, DAILY_FOLLOWUP_LOGS_KEY]);
    const map = new Map((rows || []).map((r) => [r.key, r.value]));
    const statusSummary = parseSettingJson(map.get(DAILY_FOLLOWUP_STATUS_KEY), null);
    const rawLogs = parseSettingJson(map.get(DAILY_FOLLOWUP_LOGS_KEY), []);
    const logs = Array.isArray(rawLogs) ? rawLogs : [];
    return res.status(200).json({
      success: true,
      statusSummary,
      logs
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed loading daily follow-up logs.',
      statusSummary: null,
      logs: []
    });
  }
}

function normalizeDirKey(name) {
  return normalizeSupplierDirectoryKey(name);
}

function buildDirectoryLookupMap(rawDir) {
  const map = new Map();
  const list = parseSupplierDirectoryValue(rawDir);
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const k = normalizeDirKey(entry.supplier_name || entry.supplierName);
    if (!k) continue;
    map.set(k, {
      emailToList: splitEmailStringOrList(entry.email_to || entry.supplier_email_to || ''),
      emailCcList: splitEmailStringOrList(entry.email_cc || entry.supplier_email_cc || ''),
      contactPhone: normalizePhMobileNumber(entry.contact_phone || entry.contactPhone || entry.phone || ''),
      emailEnabled: entry.email_enabled !== false
    });
  }
  return map;
}

export async function safeUpdateRmaReport(reportId, updates, db = supabase) {
  const currentUpdates = { ...updates };
  const maxAttempts = Object.keys(currentUpdates).length + 3;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const { data, error } = await db
      .from('rma_reports')
      .update(currentUpdates)
      .eq('id', reportId)
      .select('id, status');

    if (!error) {
      return Array.isArray(data) && data.length > 0 ? data[0] : null;
    }

    const msg = String(error.message || '');
    const colMatch = msg.match(/Could not find the '([^']+)' column/i)
      || msg.match(/column (?:rma_reports\.)?([a-zA-Z0-9_]+) does not exist/i);

    let modified = false;
    if (colMatch && colMatch[1] && Object.prototype.hasOwnProperty.call(currentUpdates, colMatch[1])) {
      delete currentUpdates[colMatch[1]];
      modified = true;
    }
    if (msg.includes('rma_reports_status_check') && currentUpdates.status && currentUpdates.status !== 'under_inspection') {
      currentUpdates.status = 'under_inspection';
      modified = true;
    }

    if (!modified) {
      throw error;
    }
  }

  return null;
}

/**
 * Handles automated & manual 10-Calendar-Day Pickup Follow-Up emails and Auto-Dispose (>10 days).
 * Invoked via /api/send-email?action=daily-followup to stay within Vercel's 12-function cap.
 */
export async function handleDailyFollowUp(req, res, preParsedBody = null, deps = {}) {
  const db = deps.supabaseClient || supabase;
  const authorize = deps.authorizeCronOrAdmin || authorizeCronOrAdmin;
  const createSmtp = deps.createSmtpTransport || createSmtpTransport;
  const syncReplies = deps.syncEmailRepliesInternal || (async (opts) => {
    const { syncEmailRepliesInternal } = await import('./imapReplySyncHandler.js');
    return syncEmailRepliesInternal(opts);
  });
  const sendSmsFn = deps.sendSmsFn || (async (opts) => {
    const { sendSemaphoreSmsInternal } = await import('./semaphoreSmsHandler.js');
    return sendSemaphoreSmsInternal(opts);
  });

  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const auth = await authorize(req);
  if (!auth.authorized) {
    return res.status(auth.status).json({
      error: auth.error,
      message: auth.message
    });
  }

  const body = (preParsedBody && typeof preParsedBody === 'object')
    ? preParsedBody
    : (typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
      : (req.body || {}));

  const operation = String(body.operation || req.query?.operation || 'run_all').trim().toLowerCase();
  const targetRmaNumber = String(body.rmaNumber || req.query?.rmaNumber || '').trim();
  const isTestMode =
    auth.callerType !== 'cron' &&
    Boolean(
      body.isTestMode === true ||
      body.isTestMode === 'true' ||
      req.query?.testMode === 'true' ||
      req.query?.test === '1' ||
      targetRmaNumber.toUpperCase().startsWith('TEST-')
    );
  const alsoSyncReplies = Boolean(
    req.query?.syncReplies === '1' ||
    req.query?.syncReplies === 'true' ||
    body.syncReplies === true
  );
  const force = Boolean(
    body.force === true ||
    body.force === 'true' ||
    req.query?.force === 'true' ||
    req.query?.force === '1'
  );
  const dryRun = Boolean(
    body.dryRun === true ||
    body.dryRun === 'true' ||
    req.query?.dryRun === 'true' ||
    req.query?.dryRun === '1'
  );
  const respectSchedule = Boolean(
    body.respectSchedule === true ||
    body.respectSchedule === 'true' ||
    req.query?.respectSchedule === 'true' ||
    req.query?.respectSchedule === '1'
  );

  const startedWallMs = Date.now();
  const nowDate = deps.now instanceof Date ? deps.now : new Date();
  const nowIso = nowDate.toISOString();
  const todayManila = getManilaDateYmd(nowDate);
  const currentHhmm = getManilaTimeHhmm(nowDate);
  const triggerSourceLabel = auth.callerType === 'cron'
    ? 'cron_auto_sweep'
    : (targetRmaNumber ? 'admin_single_rma' : 'admin_manual_sweep');

  // 0. Ultra-Lightweight 2-Key Preflight Query (Supabase Free-Tier Egress Guardrail):
  // Read ONLY `daily_followup_config` + `daily_followup_last_completed_pht_date` (~300 bytes)
  // BEFORE loading Supplier/Customer Directories or other rma_settings rows so skipped cron ticks transfer near-zero bytes.
  const settingsMap = new Map();
  try {
    const { data: preflightRows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', [DAILY_FOLLOWUP_CONFIG_KEY, DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY]);

    if (Array.isArray(preflightRows)) {
      for (const row of preflightRows) {
        if (row?.key) settingsMap.set(row.key, row.value);
      }
    }
  } catch (err) {
    console.warn('[dailyFollowUpHandler] Failed preflight read of rma_settings:', err?.message);
  }

  const rawFollowUpCfg = parseSettingJson(settingsMap.get(DAILY_FOLLOWUP_CONFIG_KEY), {});
  const followUpConfig = {
    ...DEFAULT_FOLLOWUP_CONFIG,
    ...(rawFollowUpCfg && typeof rawFollowUpCfg === 'object' ? rawFollowUpCfg : {})
  };
  const autoEnabled = followUpConfig.autoEnabled !== false;
  const targetTimePht = normalizeTimeHhmm(followUpConfig.autoSendTimePht, '13:00');
  const customerFollowUpDefaultEnabled = Number(followUpConfig.defaultPolicyVersion || 0) >= 2
    ? followUpConfig.customerFollowUpDefaultEnabled !== false
    : true;
  const testStepIntervalSeconds = normalizeTestStepIntervalSeconds(
    followUpConfig.testStepIntervalSeconds ?? DEFAULT_FOLLOWUP_CONFIG.testStepIntervalSeconds
  );
  const testAutoCronEnabled = followUpConfig.testAutoCronEnabled === true && testStepIntervalSeconds > 0;
  const catchUpRequestedAt = String(followUpConfig.catchUpRequestedAt || '').trim();
  const hasSameDayCatchUpRequest = Boolean(
    catchUpRequestedAt && !Number.isNaN(new Date(catchUpRequestedAt).getTime())
  );

  let replySyncSummary = null;
  if (alsoSyncReplies && !dryRun) {
    try {
      replySyncSummary = await syncReplies({
        triggerSource: auth.callerType === 'cron' ? 'cron_followup_sweep' : 'admin_followup',
        caller: auth.actor
      });
    } catch (syncErr) {
      replySyncSummary = { success: false, error: syncErr?.message || 'Reply sync failed' };
    }
  }

  const lastCompletedPhtDate = String(settingsMap.get(DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY) || '').trim();
  let liveSkipReason = null;
  if (respectSchedule && operation === 'run_all' && !force) {
    if (!autoEnabled) {
      liveSkipReason = 'AUTO_DISABLED';
    } else if (!hasReachedManilaSchedule(targetTimePht, nowDate) && !hasSameDayCatchUpRequest) {
      liveSkipReason = 'BEFORE_SCHEDULED_TIME';
    } else if (lastCompletedPhtDate === todayManila && !hasSameDayCatchUpRequest) {
      liveSkipReason = 'ALREADY_RAN_TODAY';
    }
  }

  // Cron requests skip Live Lane if before scheduled PHT time, disabled, or already completed today
  // (unless a same-day catch-up was requested for a newly submitted/unblocked Supplier RTV),
  // EXCEPT when Test Sandbox Auto-Cron is enabled with an accelerated speed
  const runLiveLane = auth.callerType === 'cron'
    ? !liveSkipReason
    : !isTestMode && !liveSkipReason;
  const runTestLane = auth.callerType === 'cron'
    ? testAutoCronEnabled
    : isTestMode && !liveSkipReason;

  if (!runLiveLane && !runTestLane && liveSkipReason) {
    // Avoid unnecessary rma_settings WAL writes/day on skipped cron ticks
    if (!dryRun && triggerSourceLabel !== 'cron_auto_sweep') {
      await persistFollowUpRunOutcome({
        db,
        nowIso,
        durationMs: Math.max(0, Date.now() - startedWallMs),
        triggerSource: triggerSourceLabel,
        caller: auth.actor || auth.callerType || 'system',
        modeLabel: isTestMode ? 'Test Sandbox' : 'Live Production',
        runStatus: 'skipped',
        skipReason: liveSkipReason
      });
    }
    return res.status(200).json({
      success: true,
      skipped: true,
      preflightOnly: true,
      reason: liveSkipReason,
      phtDate: todayManila,
      phtTime: currentHhmm,
      targetTimePht,
      testStepIntervalSeconds,
      testAutoCronEnabled,
      ...(replySyncSummary ? { emailReplySync: replySyncSummary } : {})
    });
  }

  // 1. Load remaining configuration from rma_settings ONLY when at least one lane is active.
  // When ONLY the Test lane is active, defer Live Supplier/Customer Directories until >= 1 RMA is actually due.
  const isTestOnlyCronSweep = Boolean(runTestLane && !runLiveLane);
  const fullSettingsKeys = isTestOnlyCronSweep
    ? [
        TEST_EMAIL_RECIPIENTS_KEY,
        TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY,
        TEST_SANDBOX_EMAIL_KEY,
        TEST_SANDBOX_PHONE_SETTINGS_KEY,
        TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
        TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
        TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
        XLSX_PROTECTION_SETTINGS_KEY
      ]
    : [
        EMAIL_RECIPIENTS_KEY,
        EMAIL_RECIPIENTS_BY_TYPE_KEY,
        TEST_EMAIL_RECIPIENTS_KEY,
        TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY,
        TEST_SANDBOX_EMAIL_KEY,
        TEST_SANDBOX_PHONE_SETTINGS_KEY,
        SUPPLIER_DIRECTORY_KEY,
        TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
        CUSTOMER_DIRECTORY_SETTINGS_KEY,
        TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
        EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
        TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
        XLSX_PROTECTION_SETTINGS_KEY
      ];

  try {
    const { data: settingsRows } = await db
      .from('rma_settings')
      .select('key, value')
      .in('key', fullSettingsKeys);

    if (Array.isArray(settingsRows)) {
      for (const row of settingsRows) {
        if (row?.key) settingsMap.set(row.key, row.value);
      }
    }
  } catch (err) {
    console.warn('[dailyFollowUpHandler] Failed to read remaining rma_settings:', err?.message);
  }

  const sandboxEmail = normalizeSandboxEmail(
    body.sandboxEmail || settingsMap.get(TEST_SANDBOX_EMAIL_KEY) || DEFAULT_SANDBOX_EMAIL
  );
  const xlsxProtCfg = parseXlsxProtectionValue(settingsMap.get(XLSX_PROTECTION_SETTINGS_KEY));
  const liveExternalEmailCfg = parseExternalEmailConfig(settingsMap.get(EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY));
  const testExternalEmailCfg = parseExternalEmailConfig(settingsMap.get(TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY));
  let liveCustomerDirRaw = parseSupplierDirectoryValue(settingsMap.get(CUSTOMER_DIRECTORY_SETTINGS_KEY));
  const testCustomerDirRaw = parseSupplierDirectoryValue(settingsMap.get(TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY));

  // 2. Resolve recipient profiles (recomputable after Phase 2 deferred Live load in Test-only cron sweeps)
  const defaultTo = splitEmailStringOrList(
    DEFAULT_EMAIL_RECIPIENTS?.toList ?? DEFAULT_EMAIL_RECIPIENTS?.toEmail ?? DEFAULT_EMAIL_RECIPIENTS?.to
  );
  const defaultCc = splitEmailStringOrList(
    DEFAULT_EMAIL_RECIPIENTS?.baseCcList ?? DEFAULT_EMAIL_RECIPIENTS?.ccList ?? DEFAULT_EMAIL_RECIPIENTS?.cc
  );
  let newRmaToList = [];
  let newRmaCcList = [];
  let rmaAutoDisposedTo = [];
  let rmaAutoDisposedCc = [];
  let rmaScrappedTo = [];
  let rmaScrappedCc = [];
  let followUpProfileTo = [];
  let followUpProfileCc = [];

  const hydrateLiveRecipientProfiles = () => {
    const legacyRecipients = settingsMap.get(EMAIL_RECIPIENTS_KEY);
    const recipientsByType = settingsMap.get(EMAIL_RECIPIENTS_BY_TYPE_KEY);
    const newRmaProfile = recipientsByType?.new_rma || legacyRecipients || {};
    const rawNewRmaTo = splitEmailStringOrList(newRmaProfile?.to ?? newRmaProfile?.toList ?? newRmaProfile?.toEmail);
    newRmaToList = rawNewRmaTo.length > 0 ? rawNewRmaTo : defaultTo;
    const rawNewRmaCc = splitEmailStringOrList(newRmaProfile?.cc ?? newRmaProfile?.ccList ?? newRmaProfile?.baseCcList);
    newRmaCcList = (rawNewRmaCc.length > 0 || rawNewRmaTo.length > 0 ? rawNewRmaCc : defaultCc)
      .filter((e) => !newRmaToList.includes(e));

    const rmaAutoDisposedProfile = recipientsByType?.rma_auto_disposed || {};
    rmaAutoDisposedTo = splitEmailStringOrList(rmaAutoDisposedProfile?.to ?? rmaAutoDisposedProfile?.toList ?? rmaAutoDisposedProfile?.toEmail);
    rmaAutoDisposedCc = splitEmailStringOrList(rmaAutoDisposedProfile?.cc ?? rmaAutoDisposedProfile?.ccList);

    const rmaScrappedProfile = recipientsByType?.rma_scrapped || {};
    rmaScrappedTo = splitEmailStringOrList(rmaScrappedProfile?.to ?? rmaScrappedProfile?.toList ?? rmaScrappedProfile?.toEmail);
    rmaScrappedCc = splitEmailStringOrList(rmaScrappedProfile?.cc ?? rmaScrappedProfile?.ccList);

    const followUpProfile = recipientsByType?.supplier_followup || {};
    followUpProfileTo = splitEmailStringOrList(followUpProfile?.to ?? followUpProfile?.toList ?? followUpProfile?.toEmail);
    followUpProfileCc = splitEmailStringOrList(followUpProfile?.cc ?? followUpProfile?.ccList);
  };
  hydrateLiveRecipientProfiles();
  let liveDirectoryMap = buildDirectoryLookupMap(settingsMap.get(SUPPLIER_DIRECTORY_KEY));
  const testDirectoryMap = buildDirectoryLookupMap(settingsMap.get(TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY));

  // Build set of all Live Directory emails (both Suppliers AND Customers) so Test Mode SMTP can NEVER deliver to real Live external parties
  const liveDirectoryEmailSet = new Set();
  const populateLiveDirectoryEmailSet = () => {
    liveDirectoryEmailSet.clear();
    liveDirectoryMap.forEach((dirHit) => {
      (dirHit.emailToList || []).forEach((e) => liveDirectoryEmailSet.add(e));
      (dirHit.emailCcList || []).forEach((e) => liveDirectoryEmailSet.add(e));
    });
    (liveCustomerDirRaw || []).forEach((entry) => {
      splitEmailStringOrList(entry?.email_to || entry?.emailTo || '').forEach((e) => liveDirectoryEmailSet.add(e));
      splitEmailStringOrList(entry?.email_cc || entry?.emailCc || '').forEach((e) => liveDirectoryEmailSet.add(e));
    });
  };
  populateLiveDirectoryEmailSet();

  const sanitizeSmtpRecipients = (toArr = [], ccArr = [], isTest = false) => {
    const isSafe = (raw) => {
      const e = String(raw || '').trim().toLowerCase();
      if (!e || !e.includes('@') || isSyntheticUnroutableEmail(e)) return false;
      if (isTest && liveDirectoryEmailSet.has(e) && e !== sandboxEmail) return false;
      return true;
    };
    const safeTo = Array.from(new Set((toArr || []).map((e) => String(e || '').trim().toLowerCase()).filter(isSafe)));
    const effectiveTo = safeTo.length > 0 ? safeTo : (isTest ? [sandboxEmail] : []);
    const safeCc = Array.from(new Set((ccArr || []).map((e) => String(e || '').trim().toLowerCase()).filter((e) => isSafe(e) && !effectiveTo.includes(e))));
    return { smtpTo: effectiveTo, smtpCc: safeCc };
  };

  // Helper: collect all known external supplier emails for a report so scrap/auto-dispose emails NEVER reach suppliers
  const collectReportSupplierEmailsSet = (report, allRows = [], catalogProducts = [], activeDirMap = null) => {
    const blocked = new Set();
    const addRaw = (raw) => splitEmailStringOrList(raw).forEach((e) => blocked.add(e));
    const addFromRow = (row) => {
      if (!row) return;
      addRaw(row.supplier_email_to);
      addRaw(row.supplier_email_cc);
      const rMeta = (row.ai_document_metadata && typeof row.ai_document_metadata === 'object')
        ? row.ai_document_metadata
        : {};
      const rPickup = (rMeta.supplier_pickup && typeof rMeta.supplier_pickup === 'object') ? rMeta.supplier_pickup : {};
      const rFu = (rMeta.follow_up && typeof rMeta.follow_up === 'object') ? rMeta.follow_up : {};
      addRaw(rPickup.supplier_email_to);
      addRaw(rPickup.supplier_email_cc);
      addRaw(rFu.supplier_email_to);
      addRaw(rFu.supplier_email_cc);
    };
    addFromRow(report);
    (allRows || []).forEach(addFromRow);
    [activeDirMap, liveDirectoryMap, testDirectoryMap].forEach((dMap) => {
      if (!dMap) return;
      dMap.forEach((dirHit) => {
        (dirHit.emailToList || []).forEach((e) => blocked.add(e));
        (dirHit.emailCcList || []).forEach((e) => blocked.add(e));
      });
    });
    return blocked;
  };

  // Isolated Test Mode recipient profiles (never leaks Live recipients or Live defaults)
  const testGlobalRecipients = settingsMap.get(TEST_EMAIL_RECIPIENTS_KEY);
  const testRecipientsByType = (settingsMap.get(TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY) && typeof settingsMap.get(TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY) === 'object')
    ? settingsMap.get(TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY)
    : {};
  const resolveTestRecipients = (profileKey, { overrideTo = [], overrideCc = [] } = {}) => {
    const prof = testRecipientsByType?.[profileKey] || {};
    const profTo = splitEmailStringOrList(prof?.toList ?? prof?.toEmail ?? prof?.to);
    const profCc = splitEmailStringOrList(prof?.ccList ?? prof?.cc);
    const globTo = splitEmailStringOrList(testGlobalRecipients?.toList ?? testGlobalRecipients?.toEmail);
    const globCc = splitEmailStringOrList(testGlobalRecipients?.baseCcList ?? testGlobalRecipients?.ccList);

    const toList = overrideTo.length > 0
      ? overrideTo
      : profTo.length > 0
        ? profTo
        : globTo.length > 0
          ? globTo
          : [sandboxEmail];
    const ccSource = overrideTo.length > 0
      ? overrideCc
      : profTo.length > 0
        ? profCc
        : globTo.length > 0
          ? globCc
          : [];
    const ccList = Array.from(new Set(ccSource)).filter((e) => !toList.includes(e));
    return { toList, ccList };
  };

  // 3. Prepare SMTP transport if sending real emails
  let transporter = null;
  let smtpUser = String(process.env.SMTP_USER || process.env.GMAIL_USER || 'finance2@keysysincorporated.com').trim();
  if (!dryRun) {
    const smtp = createSmtp() || {};
    if (!smtp.configured || !smtp.transporter) {
      return res.status(500).json({
        error: 'SMTP_NOT_CONFIGURED',
        message: 'Server email credentials (GMAIL_USER / GMAIL_APP_PASSWORD) are missing.'
      });
    }
    transporter = smtp.transporter;
    smtpUser = smtp.smtpUser || smtpUser;
  }

  // 4. Two-Phase Minimal-Egress Query Strategy (Supabase Free Tier Guardrail):
  // Phase 1 scans ONLY lightweight eligibility columns (no photos, explanation, audit_trail, etc.).
  // Phase 2 hydrates full email columns + audit_trail + targeted products ONLY for due RMAs.
  const FOLLOWUP_SCAN_COLUMNS =
    'id, rma_number, rma_type, status, disposition, supplier_name, store_branch, created_at, inspected_at, ai_document_metadata, notes, ae_email';
  const FOLLOWUP_REPORT_COLUMNS =
    'id, rma_number, rma_type, barcode, code, name, quantity, supplier_name, price, price_with_vat, unit_name, status, reason, explanation, photos, si_number, dr_number, po_number, invoice_dr_number, store_branch, expiry_date, batch_lot_number, ai_document_metadata, google_drive_folder_url, google_drive_folder_id, reporter_name, reporter_contact, reported_by, notes, disposition, warehouse_location, inspected_by, inspected_at, ae_name, ae_email, company, created_at, audit_trail';
  const CLOSED_OR_DELETED_STATUSES_IN =
    '(deleted,resolved,closed,scrapped,disposed,restocked,rejected,picked_up,picked_up_by_supplier,buffer_replacement_dispatched,buffer_dispatched,trashed,archived)';

  const fetchExistingAuditTrail = async (report) => {
    if (Array.isArray(report?.audit_trail)) {
      return report.audit_trail;
    }
    try {
      const sel = db.from('rma_reports').select('audit_trail');
      if (sel && typeof sel.eq === 'function' && report?.id !== undefined && report?.id !== null) {
        const q = sel.eq('id', report.id);
        const res = typeof q.maybeSingle === 'function'
          ? await q.maybeSingle()
          : (typeof q.single === 'function' ? await q.single() : await q);
        const row = Array.isArray(res?.data) ? res.data[0] : res?.data;
        if (Array.isArray(row?.audit_trail)) {
          return row.audit_trail;
        }
      }
    } catch (err) {
      console.warn('[dailyFollowUpHandler] Failed reading audit_trail for row mutation:', err?.message || err);
    }
    return [];
  };

  const targetReportId = body?.reportId || body?.report_id || req.query?.reportId || null;
  const targetRmaType = String(body?.rmaType || body?.rma_type || req.query?.rmaType || '').trim() || null;
  const isTargetedSingleLookup = Boolean((targetReportId && /^\d+$/.test(String(targetReportId))) || targetRmaNumber);
  const buildReportsQuery = () => {
    let q = db.from('rma_reports').select(isTargetedSingleLookup ? FOLLOWUP_REPORT_COLUMNS : FOLLOWUP_SCAN_COLUMNS);
    if (targetReportId && /^\d+$/.test(String(targetReportId))) {
      if (typeof q.not === 'function') q = q.not('status', 'eq', 'deleted');
      return q.eq('id', Number(targetReportId));
    }
    if (targetRmaNumber) {
      if (typeof q.not === 'function') q = q.not('status', 'eq', 'deleted');
      q = q.ilike('rma_number', targetRmaNumber);
      if (targetRmaType && typeof q.eq === 'function') {
        q = q.eq('rma_type', targetRmaType);
      }
      return q;
    }
    // Exclude already closed, resolved, scrapped, picked-up, trashed, archived & deleted rows in SQL
    if (typeof q.not === 'function') {
      q = q.not('status', 'in', CLOSED_OR_DELETED_STATUSES_IN);
    }
    // 10-day pickup follow-ups are Supplier RTV only — exclude customer_inbound rows in SQL
    if (typeof q.or === 'function') {
      q = q.or('rma_type.is.null,rma_type.eq.supplier_outbound');
    }
    // When ONLY Test Mode lane is active (not Live lane), filter at DB level so Live rma_reports are NEVER downloaded
    if (runTestLane && !runLiveLane && typeof q.or === 'function') {
      q = q.or(
        'rma_number.ilike.RMA-TEST-%,notes.ilike.%[TEST_MODE]%,ai_document_metadata->>is_test.eq.true,ai_document_metadata->>test_mode.eq.true'
      );
    }
    q = q.order('created_at', { ascending: false });
    if (typeof q.limit === 'function') {
      q = q.limit(1000);
    }
    return q;
  };

  const reportsRes = await buildReportsQuery();

  if (reportsRes.error) {
    return res.status(500).json({
      error: 'DB_QUERY_FAILED',
      message: reportsRes.error.message || 'Failed to query rma_reports'
    });
  }

  const allRows = Array.isArray(reportsRes.data) ? reportsRes.data : [];
  let activeRows = allRows.filter((r) => !isTrashedRecord(r) && !isArchivedRecord(r));

  // Phase 1 pre-scan: identify strictly which candidate IDs are actually due for Step 2 notice or Auto-Dispose
  const dueReportIds = new Set();
  const checkLaneDue = (laneIsTestMode) => {
    const laneStepSeconds = laneIsTestMode ? testStepIntervalSeconds : 0;
    for (const r of activeRows) {
      if (targetRmaNumber) {
        if (String(r.rma_number || '').trim().toUpperCase() !== targetRmaNumber.toUpperCase()) continue;
        if (auth.callerType === 'cron' && Boolean(isTestRecord(r)) !== Boolean(laneIsTestMode)) continue;
      } else if (Boolean(isTestRecord(r)) !== Boolean(laneIsTestMode)) {
        continue;
      }
      const effectiveTest = Boolean(laneIsTestMode || isTestRecord(r));
      const activeDirRaw = settingsMap.get(effectiveTest ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_KEY);
      const wf = computeFourStepWorkflow(r, [], {
        now: nowDate,
        customerFollowUpDefaultEnabled,
        testStepIntervalSeconds: effectiveTest ? laneStepSeconds : 0,
        directory: activeDirRaw
      });
      if (wf.isClosed) continue;
      const shouldDispose = !wf.isAutoDisposed && wf.isExpiredAfter10Days;
      const shouldStep2 = operation !== 'check_dispose_only' && wf.isCountdownActive && !wf.isExpiredAfter10Days && (
        force || !wf.step2EmailSent
      );
      if (shouldDispose || shouldStep2) {
        if (r.id !== undefined && r.id !== null) dueReportIds.add(r.id);
      }
    }
  };
  if (runLiveLane) checkLaneDue(false);
  if (runTestLane) checkLaneDue(true);

  // Phase 2 targeted hydration: fetch full columns, Live directories (if deferred in Test-only lane),
  // & matching products ONLY when >= 1 RMA is actually due
  let catalogProducts = [];
  if (dueReportIds.size > 0) {
    if (isTestOnlyCronSweep) {
      try {
        const { data: liveDirRows } = await db
          .from('rma_settings')
          .select('key, value')
          .in('key', [
            EMAIL_RECIPIENTS_KEY,
            EMAIL_RECIPIENTS_BY_TYPE_KEY,
            SUPPLIER_DIRECTORY_KEY,
            CUSTOMER_DIRECTORY_SETTINGS_KEY
          ]);
        if (Array.isArray(liveDirRows)) {
          for (const row of liveDirRows) {
            if (row?.key) settingsMap.set(row.key, row.value);
          }
          liveDirectoryMap = buildDirectoryLookupMap(settingsMap.get(SUPPLIER_DIRECTORY_KEY));
          liveCustomerDirRaw = parseSupplierDirectoryValue(settingsMap.get(CUSTOMER_DIRECTORY_SETTINGS_KEY));
          populateLiveDirectoryEmailSet();
          hydrateLiveRecipientProfiles();
        }
      } catch (liveDirErr) {
        console.warn('[dailyFollowUpHandler] Deferred Live directory load warning:', liveDirErr?.message || liveDirErr);
      }
    }
    const dueIdList = Array.from(dueReportIds);
    const needsDetailHydration = !isTargetedSingleLookup && activeRows.some(
      (r) => dueReportIds.has(r.id) && r.name === undefined && r.barcode === undefined
    );
    if (needsDetailHydration) {
      try {
        const detailSel = db.from('rma_reports').select(FOLLOWUP_REPORT_COLUMNS);
        if (detailSel && typeof detailSel.in === 'function') {
          const detailRes = await detailSel.in('id', dueIdList);
          if (!detailRes?.error && Array.isArray(detailRes?.data) && detailRes.data.length > 0) {
            const detailMap = new Map(detailRes.data.map((row) => [row.id, row]));
            activeRows = activeRows.map((row) => detailMap.get(row.id) || row);
          }
        }
      } catch (hydrateErr) {
        console.warn('[dailyFollowUpHandler] Phase 2 detail hydration fallback:', hydrateErr?.message || hydrateErr);
      }
    }

    const dueBarcodes = Array.from(new Set(
      activeRows
        .filter((r) => dueReportIds.has(r.id))
        .map((r) => String(r.barcode || '').trim())
        .filter(Boolean)
    ));
    try {
      const prodSel = db.from('products').select('id, barcode, code, name, supplier_name');
      const prodRes = (dueBarcodes.length > 0 && prodSel && typeof prodSel.in === 'function')
        ? await prodSel.in('barcode', dueBarcodes)
        : await prodSel;
      if (!prodRes?.error && Array.isArray(prodRes?.data)) {
        catalogProducts = prodRes.data;
      }
    } catch (prodErr) {
      console.warn('[dailyFollowUpHandler] Targeted products lookup warning:', prodErr?.message || prodErr);
    }
  }

  const followUpsSent = [];
  const autoDisposed = [];
  const skippedItems = [];
  const errors = [];

  const executeFollowUpLane = async (laneIsTestMode) => {
    const laneStepSeconds = laneIsTestMode ? testStepIntervalSeconds : 0;
    const candidates = activeRows.filter((r) => {
      if (targetRmaNumber) {
        const matchesNum = String(r.rma_number || '').trim().toUpperCase() === targetRmaNumber.toUpperCase();
        if (!matchesNum) return false;
        if (auth.callerType === 'cron') return Boolean(isTestRecord(r)) === Boolean(laneIsTestMode);
        return true;
      }
      return Boolean(isTestRecord(r)) === Boolean(laneIsTestMode);
    });

    for (const report of candidates) {
      const rmaNumber = report.rma_number || String(report.id);
      const effectiveTestRecord = Boolean(laneIsTestMode || isTestRecord(report));
      const activeDirRaw = settingsMap.get(effectiveTestRecord ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_KEY);
      const activeDirMap = effectiveTestRecord ? testDirectoryMap : liveDirectoryMap;

      const wf = computeFourStepWorkflow(report, catalogProducts, {
        now: nowDate,
        customerFollowUpDefaultEnabled,
        testStepIntervalSeconds: effectiveTestRecord ? laneStepSeconds : 0,
        directory: activeDirRaw
      });

      if (wf.isClosed) {
        if (targetRmaNumber) {
          skippedItems.push({ rmaNumber, reason: 'CASE_ALREADY_CLOSED' });
        }
        continue;
      }

      // Check Auto-Dispose (> 10 days or > 10 simulated intervals in accelerated Test Mode) first
      const shouldAutoDispose = !wf.isAutoDisposed && wf.isExpiredAfter10Days;
      if (shouldAutoDispose) {
        const existingMeta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
          ? report.ai_document_metadata
          : {};
        const prevFollowUp = (existingMeta.follow_up && typeof existingMeta.follow_up === 'object')
          ? existingMeta.follow_up
          : {};

        const cleanPrevFu = { ...prevFollowUp };
        delete cleanPrevFu.by_supplier;
        delete cleanPrevFu.item_emails;

        const nextMeta = {
          ...existingMeta,
          workflow_resolution: 'scrapped_no_reorder',
          resolved_at: nowIso,
          simple_rtv_disposition: '5- Scrap / Dispose',
          follow_up: {
            ...cleanPrevFu,
            enabled: false,
            started_at: wf.startedAtIso,
            auto_disposed_at: nowIso,
            case_closed_at: nowIso,
            case_status: 'auto_disposed_after_10_days'
          }
        };

        const simDisposeSuffix = wf.isAcceleratedTestSla
          ? ` [Simulated >10 Days @ ${wf.testStepIntervalSeconds}s/day]`
          : '';
        const autoDisposeAuditEntry = {
          timestamp: nowIso,
          action: 'AUTO_DISPOSED_AFTER_10_DAYS',
          stage: 'RESOLVED',
          actor: auth.actor || '10-Day SLA Auto-Dispose',
          note: `Auto-disposed on ${todayManila} after >${FOLLOW_UP_MAX_DAYS} ${wf.isAcceleratedTestSla ? 'simulated ' : 'calendar '}days (${wf.calendarDay} days elapsed without pickup)${simDisposeSuffix}`
        };

        const updatedReportPreview = {
          ...report,
          status: 'resolved',
          disposition: '5- Scrap / Dispose',
          warehouse_location: 'Disposal / Scrap Area',
          ai_document_metadata: nextMeta,
          updated_at: nowIso
        };

        // External supplier delivery for Auto-Dispose is governed by External Email Delivery Controls
        // (`rma_auto_disposed` defaults to DISABLED / internal-only unless explicitly enabled by admin).
        const blockedSupplierEmails = collectReportSupplierEmailsSet(report, activeRows, catalogProducts, activeDirMap);
        const testAutoDisposeProf = effectiveTestRecord ? (testRecipientsByType?.rma_auto_disposed || {}) : {};
        const testHasCustomAutoDispose = effectiveTestRecord && Boolean(
          splitEmailStringOrList(testAutoDisposeProf?.toList ?? testAutoDisposeProf?.toEmail ?? testAutoDisposeProf?.to).length > 0
        );
        const testScrappedProf = effectiveTestRecord ? (testRecipientsByType?.rma_scrapped || {}) : {};
        const testHasCustomScrapped = effectiveTestRecord && Boolean(
          splitEmailStringOrList(testScrappedProf?.toList ?? testScrappedProf?.toEmail ?? testScrappedProf?.to).length > 0
        );
        const testDisposeProfileKey = testHasCustomAutoDispose
          ? 'rma_auto_disposed'
          : (testHasCustomScrapped ? 'rma_scrapped' : 'new_rma');
        const testDisposeRec = effectiveTestRecord
          ? resolveTestRecipients(testDisposeProfileKey)
          : null;

        const hasLiveAutoDispose = rmaAutoDisposedTo.length > 0;
        const hasLiveScrapped = rmaScrappedTo.length > 0;
        const liveBaseDisposeTo = hasLiveAutoDispose
          ? rmaAutoDisposedTo
          : (hasLiveScrapped ? rmaScrappedTo : newRmaToList);
        const liveBaseDisposeCc = hasLiveAutoDispose
          ? rmaAutoDisposedCc
          : (hasLiveScrapped ? rmaScrappedCc : newRmaCcList);

        const rawDisposeTo = effectiveTestRecord
          ? testDisposeRec.toList
          : liveBaseDisposeTo;
        const rawDisposeCc = effectiveTestRecord
          ? testDisposeRec.ccList
          : Array.from(new Set([
            ...liveBaseDisposeCc,
            ...(wf.party.aeEmail ? [wf.party.aeEmail] : [])
          ]));

        const internalDisposeToFiltered = rawDisposeTo.filter((e) => !blockedSupplierEmails.has(e));
        const internalDisposeTo = internalDisposeToFiltered.length > 0
          ? internalDisposeToFiltered
          : (effectiveTestRecord
            ? [sandboxEmail].filter((e) => !blockedSupplierEmails.has(e) || e === sandboxEmail)
            : (newRmaToList.filter((e) => !blockedSupplierEmails.has(e)).length > 0
              ? newRmaToList.filter((e) => !blockedSupplierEmails.has(e))
              : defaultTo.filter((e) => !blockedSupplierEmails.has(e))));
        const internalDisposeCc = rawDisposeCc.filter((e) => !blockedSupplierEmails.has(e) && !internalDisposeTo.includes(e));

        const disposeSupplierName = wf.party?.hasValidSupplier ? wf.party.supplierName : 'Pending Assignment';
        const disposeSupplierKey = normalizeSupplierGroupKey(disposeSupplierName);
        const disposeIsUnassigned = !wf.party?.hasValidSupplier || disposeSupplierKey === '__unassigned__';
        const disposeDirContact = (!disposeIsUnassigned && activeDirMap.get(normalizeDirKey(disposeSupplierName))) || null;
        const disposeSupplierTo = disposeIsUnassigned
          ? []
          : Array.from(new Set([
            ...(wf.party?.toEmails || []),
            ...(disposeDirContact?.emailToList || [])
          ]));
        const disposeSupplierCc = disposeIsUnassigned
          ? []
          : Array.from(new Set([
            ...(wf.party?.ccEmails || []),
            ...(disposeDirContact?.emailCcList || [])
          ])).filter((e) => !disposeSupplierTo.includes(e));

        const activeDisposeExtCfg = effectiveTestRecord ? testExternalEmailCfg : liveExternalEmailCfg;
        const activeDisposeCustDirRaw = effectiveTestRecord ? testCustomerDirRaw : liveCustomerDirRaw;
        const candidateDisposeTo = disposeSupplierTo.length > 0 ? disposeSupplierTo : internalDisposeTo;
        const candidateDisposeCc = disposeSupplierTo.length > 0
          ? Array.from(new Set([...disposeSupplierCc, ...internalDisposeTo, ...internalDisposeCc])).filter((e) => !candidateDisposeTo.includes(e))
          : internalDisposeCc;

        const extDisposePolicy = classifyAndFilterExternalRecipients({
          toList: candidateDisposeTo,
          ccList: candidateDisposeCc,
          emailType: 'rma_auto_disposed',
          partyType: 'supplier',
          partyName: disposeSupplierName,
          explicitExternalTo: disposeSupplierTo,
          explicitExternalCc: disposeSupplierCc,
          globalConfig: activeDisposeExtCfg,
          supplierDirectory: activeDirRaw,
          customerDirectory: activeDisposeCustDirRaw,
          internalEmailAllowList: [...internalDisposeTo, ...internalDisposeCc, ...(effectiveTestRecord ? [sandboxEmail] : [])],
          internalFallbackTo: internalDisposeTo,
          internalFallbackCc: internalDisposeCc,
          sandboxEmail: effectiveTestRecord ? sandboxEmail : ''
        });

        const finalTo = extDisposePolicy.finalTo;
        const finalCc = extDisposePolicy.finalCc;
        const externalSupplierIncluded = Boolean(
          disposeSupplierTo.length > 0 &&
          !extDisposePolicy.hasSuppressedExternal &&
          finalTo.some((e) => disposeSupplierTo.includes(e))
        );

        const liveDisposeTo = liveBaseDisposeTo.filter((e) => !blockedSupplierEmails.has(e));
        const liveDisposeToFinal = liveDisposeTo.length > 0
          ? liveDisposeTo
          : (newRmaToList.filter((e) => !blockedSupplierEmails.has(e)).length > 0
            ? newRmaToList.filter((e) => !blockedSupplierEmails.has(e))
            : defaultTo.filter((e) => !blockedSupplierEmails.has(e)));
        const liveDisposeCcFinal = Array.from(new Set([
          ...liveBaseDisposeCc,
          ...(wf.party.aeEmail ? [wf.party.aeEmail] : [])
        ])).filter((e) => !blockedSupplierEmails.has(e) && !liveDisposeToFinal.includes(e));

        const disposedWf = computeFourStepWorkflow(updatedReportPreview, catalogProducts, {
          now: nowDate,
          customerFollowUpDefaultEnabled,
          testStepIntervalSeconds: effectiveTestRecord ? laneStepSeconds : 0,
          directory: activeDirRaw
        });

        const rawDisposePayload = buildAutoDisposedEmailContent({
          report: updatedReportPreview,
          allReports: activeRows,
          catalogProducts,
          workflow: disposedWf,
          actualRecipients: { toList: finalTo, ccList: finalCc },
          liveRecipientsPreview: effectiveTestRecord
            ? { toList: liveDisposeToFinal, ccList: liveDisposeCcFinal }
            : null,
          externalSupplierIncluded,
          isTestMode: effectiveTestRecord,
          sandboxEmail,
          now: nowDate
        });
        const injectedDispose = injectSuppressedExternalBanner(
          rawDisposePayload.html,
          rawDisposePayload.text,
          extDisposePolicy
        );
        const emailPayload = {
          ...rawDisposePayload,
          html: injectedDispose.html,
          text: injectedDispose.text
        };

        try {
          let disposeSmsResult = null;
          const disposeSupplierPhone = disposeIsUnassigned
            ? ''
            : normalizePhMobileNumber(
                disposeDirContact?.contactPhone ||
                wf.party?.contactPhone ||
                prevFollowUp.supplier_phone ||
                ''
              );
          const disposeExternalEmails = [...disposeSupplierTo, ...disposeSupplierCc];

          if (!dryRun) {
            if (disposeExternalEmails.length === 0 && disposeSupplierPhone) {
              try {
                const smsMsg = buildRmaSmsTemplate(
                  'rma_auto_disposed',
                  {
                    rmaNumber,
                    productName: report.name || '',
                    qtySummary: `${report.quantity || 1} ${report.unit_name || 'pc'}`
                  },
                  { isTestMode: effectiveTestRecord }
                );
                disposeSmsResult = await sendSmsFn(
                  {
                    to: disposeSupplierPhone,
                    message: smsMsg,
                    rmaNumber,
                    isTestMode: effectiveTestRecord,
                    partyType: 'supplier',
                    partyName: disposeSupplierName,
                    emailType: 'rma_auto_disposed',
                    externalEmails: disposeExternalEmails
                  },
                  { preloadedSettings: settingsMap, supabaseClient: db }
                );
              } catch (smsErr) {
                disposeSmsResult = { success: false, creditsUsed: 0, error: smsErr?.message || 'SMS fallback failed.' };
              }
            }

            const existingAudit = await fetchExistingAuditTrail(report);
            const nextAudit = [...existingAudit, autoDisposeAuditEntry];
            if (disposeSmsResult && !disposeSmsResult.skipped) {
              nextAudit.push({
                timestamp: nowIso,
                action: disposeSmsResult.dryRun ? 'SMS_DRY_RUN' : (disposeSmsResult.success ? 'SMS_SENT' : 'SMS_FAILED'),
                stage: 'RESOLVED',
                actor: auth.actor || '10-Day SLA Auto-Dispose',
                note: disposeSmsResult.dryRun
                  ? `SMS fallback dry-run (0 credits, auto-dispose): ${disposeSmsResult.reason || 'Test sandbox phone blank'}`
                  : (disposeSmsResult.success
                      ? `SMS fallback sent to ${disposeSmsResult.sentTo} (1 credit, auto-dispose)`
                      : `SMS fallback failed: ${disposeSmsResult.error || 'Unknown error'}`)
              });
            }
            await safeUpdateRmaReport(report.id, {
              status: 'resolved',
              disposition: '5- Scrap / Dispose',
              warehouse_location: 'Disposal / Scrap Area',
              ai_document_metadata: nextMeta,
              audit_trail: nextAudit
            }, db);

            if (finalTo.length > 0 && transporter) {
              const { smtpTo, smtpCc } = sanitizeSmtpRecipients(finalTo, finalCc, effectiveTestRecord);
              if (smtpTo.length === 0) {
                throw new Error(`No deliverable SMTP recipients remained for Auto-Dispose (${finalTo.join(', ')})`);
              }
              const { inlineCidEmailImages } = await import('./emailCidImages.js');
              const cidPayload = await inlineCidEmailImages({
                html: emailPayload.html,
                attachments: []
              });
              await transporter.sendMail({
                from: `Pingcon Marketing RMA <${smtpUser}>`,
                to: smtpTo.join(', '),
                ...(smtpCc.length > 0 ? { cc: smtpCc.join(', ') } : {}),
                subject: emailPayload.subject,
                html: cidPayload.html,
                text: emailPayload.text,
                ...(cidPayload.attachments.length > 0 ? { attachments: cidPayload.attachments } : {})
              });
            }
          }

          autoDisposed.push({
            rmaNumber,
            supplierName: wf.party.supplierName,
            calendarDay: wf.calendarDay,
            isAcceleratedTestSla: wf.isAcceleratedTestSla,
            testStepIntervalSeconds: wf.testStepIntervalSeconds,
            externalSupplierIncluded,
            externalSuppressed: Boolean(extDisposePolicy?.hasSuppressedExternal),
            suppressedExternalRecipients: extDisposePolicy?.suppressedExternalEmails || [],
            to: finalTo,
            cc: finalCc,
            subject: emailPayload.subject,
            ...(disposeSmsResult ? { smsResult: disposeSmsResult } : {}),
            dryRun
          });
        } catch (err) {
          errors.push({ rmaNumber, step: 'auto_dispose', message: err?.message || 'Failed auto-dispose' });
        }
        continue;
      }

      if (operation === 'check_dispose_only') {
        continue;
      }

      // Always merge saved `new_rma` internal recipients + `supplier_followup` ("Extra Internal CCs") in BOTH Live & Test Modes
      const overrideTo = splitEmailStringOrList(body.overrideToEmail ?? body.overrideTo ?? body.to);
      const overrideCc = splitEmailStringOrList(body.overrideCcEmail ?? body.overrideCc ?? body.cc);
      const explicitTestOverride = Boolean(effectiveTestRecord && body.isTestModeExplicitRecipients);
      const explicitTestTo = explicitTestOverride ? splitEmailStringOrList(body.toList ?? body.to) : overrideTo;
      const explicitTestCc = explicitTestOverride ? splitEmailStringOrList(body.ccList ?? body.cc) : overrideCc;

      const testFollowUpProf = testRecipientsByType?.supplier_followup || {};
      const testNewRmaProf = testRecipientsByType?.new_rma || {};
      const testGlobalTo = splitEmailStringOrList(testGlobalRecipients?.toList ?? testGlobalRecipients?.toEmail);
      const testGlobalCc = splitEmailStringOrList(testGlobalRecipients?.baseCcList ?? testGlobalRecipients?.ccList);

      const testMergedInternalTo = Array.from(new Set([
        ...splitEmailStringOrList(testFollowUpProf?.toList ?? testFollowUpProf?.toEmail ?? testFollowUpProf?.to),
        ...splitEmailStringOrList(testNewRmaProf?.toList ?? testNewRmaProf?.toEmail ?? testNewRmaProf?.to)
      ]));
      const testInternalTo = testMergedInternalTo.length > 0
        ? testMergedInternalTo
        : (testGlobalTo.length > 0 ? testGlobalTo : [sandboxEmail]);
      const testInternalCc = Array.from(new Set([
        ...splitEmailStringOrList(testFollowUpProf?.ccList ?? testFollowUpProf?.cc),
        ...splitEmailStringOrList(testNewRmaProf?.ccList ?? testNewRmaProf?.cc),
        ...testGlobalCc
      ]));

      const liveInternalTo = Array.from(new Set([
        ...followUpProfileTo,
        ...newRmaToList
      ]));
      const liveInternalCc = Array.from(new Set([
        ...followUpProfileCc,
        ...newRmaCcList,
        ...(wf.party.aeEmail ? [wf.party.aeEmail] : [])
      ]));

      const existingMeta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
        ? report.ai_document_metadata
        : {};
      const prevFollowUp = (existingMeta.follow_up && typeof existingMeta.follow_up === 'object')
        ? existingMeta.follow_up
        : {};

      const supplierName = wf.party?.hasValidSupplier
        ? wf.party.supplierName
        : 'Pending Assignment';
      const supplierKey = normalizeSupplierGroupKey(supplierName);
      const isUnassigned = !wf.party?.hasValidSupplier || supplierKey === '__unassigned__';

      if (!wf.isCountdownActive || wf.calendarDay > FOLLOW_UP_MAX_DAYS) {
        if (targetRmaNumber) {
          skippedItems.push({
            rmaNumber,
            supplierName,
            reason: !wf.followUpEnabled ? 'FOLLOW_UP_DISABLED' : 'OUTSIDE_COUNTDOWN_WINDOW'
          });
        }
        continue;
      }

      // Guard against Step A -> Step B submission media upload race condition:
      // Never dispatch a Day 0 follow-up with 0 photos while proof-of-damage uploads are still in flight.
      if (!force) {
        const intakePhotos = collectIntakePhotosFromReports([report], activeRows);
        const createdMs = report?.created_at ? new Date(report.created_at).getTime() : NaN;
        const reportAgeMs = Number.isFinite(createdMs) ? (nowDate.getTime() - createdMs) : Infinity;
        if (existingMeta.media_upload_pending === true && intakePhotos.length === 0 && reportAgeMs < 10 * 60 * 1000) {
          skippedItems.push({ rmaNumber, supplierName, reason: 'MEDIA_UPLOAD_PENDING' });
          continue;
        }
        if (!wf.isAcceleratedTestSla && intakePhotos.length === 0 && reportAgeMs >= 0 && reportAgeMs < 3 * 60 * 1000) {
          skippedItems.push({ rmaNumber, supplierName, reason: 'WAITING_FOR_MEDIA_SYNC' });
          continue;
        }
      }

      // Milestone Cadence: Step 2 (10-Day Pickup Window) email is sent ONCE on the same day the report is submitted (Day 0+, after media sync) and not repeated on subsequent days.
      if (wf.step2EmailSent && !force) {
        skippedItems.push({
          rmaNumber,
          supplierName,
          reason: 'STEP2_ALREADY_SENT',
          step2EmailSentAt: wf.step2EmailSentAt,
          step2EmailSentDay: wf.step2EmailSentDay,
          lastSentPhtDate: wf.lastSentPhtDate,
          lastSentSimDay: wf.lastSentSimDay
        });
        continue;
      }

      const dirContact = (!isUnassigned && activeDirMap.get(normalizeDirKey(supplierName))) || null;
      // Strict guard: NEVER look up or route to external suppliers when supplier is Pending Assignment
      const supplierTo = isUnassigned
        ? []
        : Array.from(new Set([
          ...(wf.party?.toEmails || []),
          ...(dirContact?.emailToList || [])
        ]));
      const supplierCc = isUnassigned
        ? []
        : Array.from(new Set([
          ...(wf.party?.ccEmails || []),
          ...(dirContact?.emailCcList || [])
        ])).filter((e) => !supplierTo.includes(e));

      const baseInternalTo = effectiveTestRecord ? testInternalTo : liveInternalTo;
      const baseInternalCc = effectiveTestRecord ? testInternalCc : liveInternalCc;

      let finalTo = [];
      let finalCc = [];
      let internalOnly = false;

      if (explicitTestOverride && explicitTestTo.length > 0) {
        finalTo = explicitTestTo;
        finalCc = Array.from(new Set([...explicitTestCc, ...baseInternalTo, ...baseInternalCc]))
          .filter((e) => !finalTo.includes(e));
        internalOnly = supplierTo.length === 0;
      } else if (overrideTo.length > 0) {
        finalTo = overrideTo;
        finalCc = Array.from(new Set([...overrideCc, ...supplierCc, ...baseInternalTo, ...baseInternalCc]))
          .filter((e) => !finalTo.includes(e));
        internalOnly = supplierTo.length === 0;
      } else if (supplierTo.length > 0) {
        finalTo = supplierTo;
        finalCc = Array.from(new Set([...supplierCc, ...baseInternalTo, ...baseInternalCc]))
          .filter((e) => !finalTo.includes(e));
        internalOnly = false;
      } else {
        internalOnly = true;
        finalTo = baseInternalTo.length > 0 ? baseInternalTo : baseInternalCc;
        finalCc = baseInternalCc.filter((e) => !finalTo.includes(e));
      }

      if (finalTo.length === 0) {
        skippedItems.push({ rmaNumber, supplierName, reason: 'NO_RECIPIENTS' });
        continue;
      }

      const isSupplierStreamRma = report?.rma_type === 'supplier_outbound';
      const rmaPrefix = isSupplierStreamRma ? 'RMASTATUS' : 'RMA';

      // Enforce Global + Per-Supplier / Per-Customer External Email Delivery Controls
      const activeExtCfg = effectiveTestRecord ? testExternalEmailCfg : liveExternalEmailCfg;
      const activeCustDirRaw = effectiveTestRecord ? testCustomerDirRaw : liveCustomerDirRaw;
      const extFollowUpPolicy = classifyAndFilterExternalRecipients({
        toList: finalTo,
        ccList: finalCc,
        emailType: 'supplier_followup',
        partyType: isSupplierStreamRma ? 'supplier' : 'customer',
        partyName: isSupplierStreamRma ? supplierName : (report?.store_branch || report?.reporter_name || ''),
        explicitExternalTo: supplierTo,
        explicitExternalCc: supplierCc,
        globalConfig: activeExtCfg,
        supplierDirectory: activeDirRaw,
        customerDirectory: activeCustDirRaw,
        internalEmailAllowList: [...baseInternalTo, ...baseInternalCc, ...(effectiveTestRecord ? [sandboxEmail] : [])],
        internalFallbackTo: baseInternalTo,
        internalFallbackCc: baseInternalCc,
        sandboxEmail: effectiveTestRecord ? sandboxEmail : ''
      });
      if (extFollowUpPolicy.hasSuppressedExternal) {
        finalTo = extFollowUpPolicy.finalTo;
        finalCc = extFollowUpPolicy.finalCc;
        internalOnly = true;
      }

      let liveFollowUpPreview = null;
      if (effectiveTestRecord) {
        const liveDirHit = (!isUnassigned && liveDirectoryMap.get(normalizeDirKey(supplierName))) || null;
        const liveSupTo = Array.from(new Set(liveDirHit?.emailToList || []));
        const liveSupCc = Array.from(new Set(liveDirHit?.emailCcList || [])).filter((e) => !liveSupTo.includes(e));
        const previewLiveTo = liveSupTo.length > 0
          ? liveSupTo
          : (liveInternalTo.length > 0 ? liveInternalTo : liveInternalCc);
        const previewLiveCc = liveSupTo.length > 0
          ? Array.from(new Set([...liveSupCc, ...liveInternalTo, ...liveInternalCc])).filter((e) => !previewLiveTo.includes(e))
          : liveInternalCc.filter((e) => !previewLiveTo.includes(e));
        liveFollowUpPreview = {
          toList: previewLiveTo,
          ccList: previewLiveCc,
          supplierToList: liveSupTo,
          supplierCcList: liveSupCc
        };
      }

      // Compute email subject first so the attached Excel filename matches the exact email subject (no trailing date/time)
      const draftEmailPayload = buildFollowUpEmailContent({
        report,
        allReports: activeRows,
        catalogProducts,
        workflow: wf,
        actualRecipients: { toList: finalTo, ccList: finalCc },
        liveRecipientsPreview: liveFollowUpPreview,
        internalOnly,
        attachFilename: '',
        prefix: rmaPrefix,
        isTestMode: effectiveTestRecord,
        sandboxEmail,
        now: nowDate
      });

      const { buildFollowUpScopedXlsxAttachment } = await import('../../src/utils/rmaAlertXlsx.js');
      let scopedXlsxAttachment = buildFollowUpScopedXlsxAttachment(report, {
        prefix: rmaPrefix,
        subject: draftEmailPayload.subject,
        workflow: wf,
        isTestMode: effectiveTestRecord,
        now: nowDate
      });
      // Supplier-facing Excel files (RMASTATUS / external supplier recipients) are never password-protected
      const shouldEncryptFollowUpXlsx = !isSupplierStreamRma && internalOnly;
      if (shouldEncryptFollowUpXlsx && xlsxProtCfg?.enabled && xlsxProtCfg?.password) {
        scopedXlsxAttachment = await protectXlsxAttachment(scopedXlsxAttachment, xlsxProtCfg);
      }

      const rawEmailPayload = buildFollowUpEmailContent({
        report,
        allReports: activeRows,
        catalogProducts,
        workflow: wf,
        actualRecipients: { toList: finalTo, ccList: finalCc },
        liveRecipientsPreview: liveFollowUpPreview,
        internalOnly,
        attachFilename: scopedXlsxAttachment?.filename || '',
        prefix: rmaPrefix,
        isTestMode: effectiveTestRecord,
        sandboxEmail,
        now: nowDate
      });
      const injectedFollowUp = injectSuppressedExternalBanner(
        rawEmailPayload.html,
        rawEmailPayload.text,
        extFollowUpPolicy
      );
      const emailPayload = {
        ...rawEmailPayload,
        html: injectedFollowUp.html,
        text: injectedFollowUp.text
      };

      try {
        let followUpSmsResult = null;
        const followUpPartyPhone = isUnassigned
          ? ''
          : normalizePhMobileNumber(
              dirContact?.contactPhone ||
              wf.party?.contactPhone ||
              prevFollowUp.supplier_phone ||
              ''
            );
        const followUpExternalEmails = [...supplierTo, ...supplierCc];

        if (!dryRun && transporter && finalTo.length > 0) {
          const { smtpTo, smtpCc } = sanitizeSmtpRecipients(finalTo, finalCc, effectiveTestRecord);
          if (smtpTo.length === 0) {
            throw new Error(`No deliverable SMTP recipients remained for Step 2 notice (${finalTo.join(', ')})`);
          }
          const { inlineCidEmailImages } = await import('./emailCidImages.js');
          const cidPayload = await inlineCidEmailImages({
            html: emailPayload.html,
            attachments: scopedXlsxAttachment ? [scopedXlsxAttachment] : []
          });
          await transporter.sendMail({
            from: `Pingcon Marketing RMA <${smtpUser}>`,
            to: smtpTo.join(', '),
            ...(smtpCc.length > 0 ? { cc: smtpCc.join(', ') } : {}),
            subject: emailPayload.subject,
            html: cidPayload.html,
            text: emailPayload.text,
            ...(cidPayload.attachments.length > 0 ? { attachments: cidPayload.attachments } : {})
          });
        }

        if (!dryRun && followUpExternalEmails.length === 0 && followUpPartyPhone) {
          try {
            const smsMsg = buildRmaSmsTemplate(
              'supplier_followup',
              {
                rmaNumber,
                productName: report.name || '',
                partyName: supplierName,
                qtySummary: `${report.quantity || 1} ${report.unit_name || 'pc'}`
              },
              { isTestMode: effectiveTestRecord }
            );
            followUpSmsResult = await sendSmsFn(
              {
                to: followUpPartyPhone,
                message: smsMsg,
                rmaNumber,
                isTestMode: effectiveTestRecord,
                partyType: isSupplierStreamRma ? 'supplier' : 'customer',
                partyName: isSupplierStreamRma ? supplierName : (report?.store_branch || report?.reporter_name || ''),
                emailType: 'supplier_followup',
                externalEmails: followUpExternalEmails
              },
              { preloadedSettings: settingsMap, supabaseClient: db }
            );
          } catch (smsErr) {
            followUpSmsResult = { success: false, creditsUsed: 0, error: smsErr?.message || 'SMS fallback failed.' };
          }
        }

        if (!dryRun) {
          const prevSimDays = Array.isArray(prevFollowUp.sent_sim_days) ? prevFollowUp.sent_sim_days : [];
          const sameSimCfg = Number(prevFollowUp.last_sent_sim_interval_sec || 0) === wf.testStepIntervalSeconds;
          const nextSimDays = wf.isAcceleratedTestSla
            ? Array.from(new Set([...(sameSimCfg ? prevSimDays : []), wf.calendarDay])).slice(-15)
            : prevSimDays;

          const cleanPrevFu = { ...prevFollowUp };
          delete cleanPrevFu.by_supplier;
          delete cleanPrevFu.item_emails;

          const nextMeta = {
            ...existingMeta,
            follow_up: {
              ...cleanPrevFu,
              supplier_name: supplierName,
              supplier_email_to: supplierTo.join(', '),
              supplier_email_cc: supplierCc.join(', '),
              enabled: true,
              started_at: wf.startedAtIso,
              step2_email_sent_at: prevFollowUp.step2_email_sent_at || nowIso,
              step2_email_sent_day: prevFollowUp.step2_email_sent_day ?? wf.calendarDay,
              last_sent_at: nowIso,
              last_sent_pht_date: todayManila,
              last_sent_day: wf.calendarDay,
              ...(wf.isAcceleratedTestSla ? {
                last_sent_sim_day: wf.calendarDay,
                last_sent_sim_interval_sec: wf.testStepIntervalSeconds,
                sent_sim_days: nextSimDays
              } : {}),
              sent_count: Number(prevFollowUp.sent_count || 0) + 1
            }
          };

          const simNoteTag = wf.isAcceleratedTestSla
            ? ` [Simulated @ ${wf.testStepIntervalSeconds}s/day]`
            : '';
          const existingAudit = await fetchExistingAuditTrail(report);
          const nextAudit = [
            ...existingAudit,
            {
              timestamp: nowIso,
              action: 'FOLLOWUP_EMAIL_SENT',
              stage: 'FOLLOW_UP',
              actor: auth.actor || '10-Day SLA Milestone Scheduler',
              note: `Sent Step 2 10-Day Pickup Window notice (Day ${wf.calendarDay} of ${FOLLOW_UP_MAX_DAYS}, ${supplierName}${internalOnly ? ' — Internal Reminder' : ''}) to ${finalTo.join(', ')}${finalCc.length ? ` (CC: ${finalCc.join(', ')})` : ''}${simNoteTag}`
            }
          ];
          if (followUpSmsResult && !followUpSmsResult.skipped) {
            nextAudit.push({
              timestamp: nowIso,
              action: followUpSmsResult.dryRun ? 'SMS_DRY_RUN' : (followUpSmsResult.success ? 'SMS_SENT' : 'SMS_FAILED'),
              stage: 'FOLLOW_UP',
              actor: auth.actor || '10-Day SLA Milestone Scheduler',
              note: followUpSmsResult.dryRun
                ? `SMS fallback dry-run (0 credits, Step 2): ${followUpSmsResult.reason || 'Test sandbox phone blank'}`
                : (followUpSmsResult.success
                    ? `SMS fallback sent to ${followUpSmsResult.sentTo} (1 credit, Step 2)`
                    : `SMS fallback failed: ${followUpSmsResult.error || 'Unknown error'}`)
            });
          }

          await safeUpdateRmaReport(report.id, {
            ai_document_metadata: nextMeta,
            audit_trail: nextAudit
          }, db);
        }

        followUpsSent.push({
          rmaNumber,
          supplierKey,
          supplierName,
          internalOnly,
          externalSuppressed: Boolean(extFollowUpPolicy?.hasSuppressedExternal),
          suppressedExternalRecipients: extFollowUpPolicy?.suppressedExternalEmails || [],
          attachmentFilename: scopedXlsxAttachment?.filename || null,
          calendarDay: wf.calendarDay,
          isAcceleratedTestSla: wf.isAcceleratedTestSla,
          testStepIntervalSeconds: wf.testStepIntervalSeconds,
          to: finalTo,
          cc: finalCc,
          ...(followUpSmsResult ? { smsResult: followUpSmsResult } : {}),
          subject: emailPayload.subject,
          dryRun
        });
      } catch (err) {
        errors.push({
          rmaNumber,
          supplierName,
          step: 'send_followup',
          message: err?.message || 'Failed sending follow-up'
        });
      }
    }

    return candidates.length;
  };

  let candidatesScanned = 0;
  if (runLiveLane) {
    candidatesScanned += await executeFollowUpLane(false);
  }
  if (runTestLane) {
    candidatesScanned += await executeFollowUpLane(true);
  }

  if (!dryRun) {
    const modeLabel = runLiveLane && runTestLane
      ? 'Live + Test Sandbox'
      : (runTestLane ? 'Test Sandbox' : 'Live Production');
    const runStatus = errors.length > 0 && (followUpsSent.length > 0 || autoDisposed.length > 0)
      ? 'partial'
      : errors.length > 0
        ? 'error'
        : autoDisposed.length > 0 && followUpsSent.length === 0
          ? 'auto_disposed'
          : followUpsSent.length > 0
            ? 'dispatched'
            : 'idle';
    // Free-Tier Egress Guardrail: skip rma_settings read/upsert on idle automated cron ticks
    const isIdleCronTick =
      triggerSourceLabel === 'cron_auto_sweep' &&
      followUpsSent.length === 0 &&
      autoDisposed.length === 0 &&
      errors.length === 0;
    if (!isIdleCronTick) {
      await persistFollowUpRunOutcome({
        db,
        nowIso,
        durationMs: Math.max(0, Date.now() - startedWallMs),
        triggerSource: triggerSourceLabel,
        caller: auth.actor || auth.callerType || 'system',
        modeLabel,
        runStatus,
        scannedCount: candidatesScanned,
        followUpsSent,
        autoDisposed,
        skippedItems,
        errors
      });
    }

    // Record daily live-sweep completion once per PHT day ONLY after the scheduled PHT time has been reached
    // AND no RMAs were deferred waiting for in-flight photo uploads (so early manual sweeps or pending media never lock out Step 2).
    const hasDeferredMediaSync = skippedItems.some(
      (s) => s.reason === 'MEDIA_UPLOAD_PENDING' || s.reason === 'WAITING_FOR_MEDIA_SYNC'
    );
    if (
      runLiveLane &&
      operation === 'run_all' &&
      !targetRmaNumber &&
      !targetReportId &&
      errors.length === 0 &&
      !hasDeferredMediaSync
    ) {
      if (hasReachedManilaSchedule(targetTimePht, nowDate) && lastCompletedPhtDate !== todayManila) {
        try {
          await db.from('rma_settings').upsert({
            key: DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY,
            value: todayManila,
            updated_at: nowIso
          }, { onConflict: 'key' });
        } catch { }
      }
      // Clear same-day catch-up flag once processed cleanly so subsequent cron ticks return to 2-key preflight skips
      if (hasSameDayCatchUpRequest) {
        try {
          const nextCfg = {
            ...(rawFollowUpCfg && typeof rawFollowUpCfg === 'object' ? rawFollowUpCfg : {}),
            catchUpRequestedAt: null
          };
          await db.from('rma_settings').upsert({
            key: DAILY_FOLLOWUP_CONFIG_KEY,
            value: nextCfg,
            updated_at: nowIso
          }, { onConflict: 'key' });
        } catch { }
      }
    }
  }

  return res.status(200).json({
    success: errors.length === 0,
    ...(errors.length > 0 ? {
      error: `${errors[0]?.rmaNumber ? `${errors[0].rmaNumber}: ` : ''}${errors[0]?.message || 'Failed processing follow-up tick.'}${errors.length > 1 ? ` (+${errors.length - 1} more error(s))` : ''}`
    } : {}),
    dryRun,
    skipped: false,
    ...(liveSkipReason ? { liveSkipped: true, liveSkipReason } : {}),
    operation,
    phtDate: todayManila,
    phtTime: currentHhmm,
    targetTimePht,
    isTestMode: Boolean(isTestMode || (runTestLane && !runLiveLane)),
    testStepIntervalSeconds,
    testAutoCronEnabled,
    sandboxEmail,
    caller: auth.actor,
    summary: {
      scanned: candidatesScanned,
      followUpsSent: followUpsSent.length,
      autoDisposed: autoDisposed.length,
      skippedCount: skippedItems.length,
      errorCount: errors.length
    },
    followUpsSent,
    autoDisposed,
    skippedItems,
    errors,
    ...(replySyncSummary ? { emailReplySync: replySyncSummary } : {})
  });
}
