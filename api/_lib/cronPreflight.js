import { supabase } from './supabase.js';
import { authorizeCronOrAdmin } from './cronAuth.js';

const DAILY_MATRIX_CONFIG_KEY = 'daily_matrix_config';
const LAST_MATRIX_SENT_PHT_KEY = 'daily_matrix_last_sent_pht_date';
const LAST_SUMMARY_SENT_PHT_KEY = 'daily_summary_last_sent_pht_date';
const LAST_AUDIT_SENT_PHT_KEY = 'daily_audit_matrix_last_sent_pht_date';
const LEDGER_SCHEDULES_KEY = 'ledger_reports_schedule_config';
const LEDGER_LAST_SENT_KEY = 'ledger_reports_last_sent_pht';

const DAILY_FOLLOWUP_CONFIG_KEY = 'daily_followup_config';
const DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY = 'daily_followup_last_completed_pht_date';

const WEEKLY_SUPPLIER_REPORT_CONFIG_KEY = 'weekly_supplier_report_config';
const TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY = 'test_weekly_supplier_report_config';
const WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY = 'weekly_supplier_report_last_sent_pht_date';
const TEST_WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY = 'test_weekly_supplier_report_last_sent_pht_date';

const IMAP_SYNC_CONFIG_KEY = 'imap_sync_config';
const SYNC_STATUS_KEY = 'email_reply_sync_status';
const SYNC_LOCK_KEY = 'email_reply_sync_lock';

const LEDGER_TYPES = [
  'debit_claims',
  'supplier_replacements',
  'credit_memos',
  'customer_replacements'
];

const AUTOMATED_IMAP_SOURCES = new Set([
  'external_cron',
  'cron_job_org',
  'github_actions_cron',
  'admin_auto_poll',
  'cron_followup_sweep'
]);

export const DEFAULT_IMAP_ACTIVE_START_PHT = '07:00';
export const DEFAULT_IMAP_ACTIVE_END_PHT = '20:00';
export const DEFAULT_IMAP_COOLDOWN_SECONDS = 600; // 10 minutes

function parseSettingJson(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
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

export function normalizeTimeHhmm(raw, fallback = '13:00') {
  const s = String(raw || '').trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getManilaDateYmd(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
}

export function getManilaTimeHhmm(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(date);
    const hh = parts.find((p) => p.type === 'hour')?.value || '00';
    const mm = parts.find((p) => p.type === 'minute')?.value || '00';
    return `${hh === '24' ? '00' : hh}:${mm}`;
  } catch {
    const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
    return `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
  }
}

export function getManilaDayOfWeek(date = new Date()) {
  const ymd = getManilaDateYmd(date);
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function hasReachedManilaSchedule(targetHhmm, date = new Date()) {
  const cleanTarget = normalizeTimeHhmm(targetHhmm, '13:00');
  const current = getManilaTimeHhmm(date);
  return current >= cleanTarget;
}

export function isWithinManilaWindow(currentHhmm, startHhmm = DEFAULT_IMAP_ACTIVE_START_PHT, endHhmm = DEFAULT_IMAP_ACTIVE_END_PHT) {
  const cur = normalizeTimeHhmm(currentHhmm, '00:00');
  const start = normalizeTimeHhmm(startHhmm, DEFAULT_IMAP_ACTIVE_START_PHT);
  const end = normalizeTimeHhmm(endHhmm, DEFAULT_IMAP_ACTIVE_END_PHT);
  if (start <= end) {
    return cur >= start && cur <= end;
  }
  // Overnight window (e.g., 22:00 - 06:00)
  return cur >= start || cur <= end;
}

async function readSettingsMap(db, keys) {
  const map = new Map();
  const { data, error } = await db
    .from('rma_settings')
    .select('key, value')
    .in('key', keys);
  if (error) {
    throw error;
  }
  for (const row of data || []) {
    if (row?.key) map.set(row.key, row.value);
  }
  return map;
}

function isTruthyFlag(val) {
  return val === true || val === 'true' || val === '1' || val === 1;
}

/**
 * Ultra-fast pre-import cron preflight gate for `api/send-email.js`.
 * Executes BEFORE importing any heavy XLSX, crypto, SMTP, or IMAP modules so skipped
 * cron ticks return `200 { skipped: true, preflightOnly: true }` in <50ms Fluid Active CPU
 * with minimal (~100–500 bytes) Supabase egress.
 */
export async function tryCronPreflightSkip(action, req, payload = {}, deps = {}) {
  const cleanAction = String(action || '').trim().toLowerCase();
  const supportedActions = new Set([
    'daily-matrix',
    'daily-summary',
    'daily-audit-matrix',
    'daily-followup',
    'weekly-supplier-report',
    'sync-email-replies'
  ]);
  if (!supportedActions.has(cleanAction)) {
    return { handled: false };
  }

  const db = deps.supabaseClient || supabase;
  const authorize = deps.authorizeCronOrAdmin || authorizeCronOrAdmin;
  const nowDate = deps.now instanceof Date ? deps.now : new Date();
  const query = req?.query || {};
  const body = payload && typeof payload === 'object' ? payload : {};

  const force = isTruthyFlag(body.force) || isTruthyFlag(query.force);
  const dryRun = isTruthyFlag(body.dryRun) || isTruthyFlag(query.dryRun);
  const respectSchedule = isTruthyFlag(body.respectSchedule) || isTruthyFlag(query.respectSchedule);

  // 1. DAILY MATRIX / SUMMARY / AUDIT MATRIX
  if (
    cleanAction === 'daily-matrix' ||
    cleanAction === 'daily-summary' ||
    cleanAction === 'daily-audit-matrix'
  ) {
    if (!respectSchedule || force || dryRun) {
      return { handled: false };
    }
    if (!['GET', 'POST'].includes(String(req?.method || 'GET').toUpperCase())) {
      return { handled: false };
    }

    const auth = await authorize(req);
    if (!auth?.authorized) {
      return {
        handled: true,
        status: auth?.status || 401,
        body: { success: false, error: auth?.error || 'UNAUTHORIZED', message: auth?.message || 'Unauthorized' }
      };
    }

    const requestedTestMode =
      auth.callerType !== 'cron' &&
      (isTruthyFlag(body.isTestMode) || isTruthyFlag(query.isTestMode) || String(query.mode || '').toLowerCase() === 'test');
    if (requestedTestMode) {
      return { handled: false };
    }

    const reportType =
      cleanAction === 'daily-summary'
        ? 'summary'
        : cleanAction === 'daily-audit-matrix'
          ? 'audit_matrix'
          : 'matrix';

    const shouldCheckCompanions =
      reportType === 'matrix' &&
      Boolean(
        isTruthyFlag(body.includeAllDailyReports) ||
        isTruthyFlag(body.includeCompanionReports) ||
        isTruthyFlag(query.includeAllDailyReports) ||
        (auth.callerType === 'cron' && body.includeAllDailyReports !== false)
      );

    const keysToFetch = shouldCheckCompanions
      ? [
          DAILY_MATRIX_CONFIG_KEY,
          LAST_MATRIX_SENT_PHT_KEY,
          LAST_SUMMARY_SENT_PHT_KEY,
          LAST_AUDIT_SENT_PHT_KEY,
          LEDGER_SCHEDULES_KEY,
          LEDGER_LAST_SENT_KEY
        ]
      : [
          DAILY_MATRIX_CONFIG_KEY,
          reportType === 'summary'
            ? LAST_SUMMARY_SENT_PHT_KEY
            : reportType === 'audit_matrix'
              ? LAST_AUDIT_SENT_PHT_KEY
              : LAST_MATRIX_SENT_PHT_KEY
        ];

    let settingsMap;
    try {
      settingsMap = await readSettingsMap(db, keysToFetch);
    } catch {
      return { handled: false };
    }

    const todayManila = getManilaDateYmd(nowDate);
    const currentPhtTime = getManilaTimeHhmm(nowDate);
    const matrixConfig = parseSettingJson(settingsMap.get(DAILY_MATRIX_CONFIG_KEY), {});
    const legacyAutoEnabled = matrixConfig.autoEnabled !== false;
    const autoMatrixEnabled = matrixConfig.autoMatrixEnabled !== undefined ? Boolean(matrixConfig.autoMatrixEnabled) : legacyAutoEnabled;
    const autoSummaryEnabled = matrixConfig.autoSummaryEnabled !== undefined ? Boolean(matrixConfig.autoSummaryEnabled) : legacyAutoEnabled;
    const autoAuditMatrixEnabled = matrixConfig.autoAuditMatrixEnabled !== undefined ? Boolean(matrixConfig.autoAuditMatrixEnabled) : legacyAutoEnabled;
    const anyMatrixAutoEnabled = Boolean(autoMatrixEnabled || autoSummaryEnabled || autoAuditMatrixEnabled);

    const fallbackSchedule = normalizeTimeHhmm(matrixConfig.autoSendTimePht, '08:00');
    const matrixTarget = normalizeTimeHhmm(matrixConfig.matrixAutoSendTimePht, fallbackSchedule);
    const summaryTarget = normalizeTimeHhmm(matrixConfig.summaryAutoSendTimePht, fallbackSchedule);
    const auditTarget = normalizeTimeHhmm(matrixConfig.auditMatrixAutoSendTimePht, fallbackSchedule);

    const evalMatrixReport = (enabled, target, lastSentKey) => {
      const lastSent = String(settingsMap.get(lastSentKey) || '').trim();
      if (!enabled) return { due: false, reason: anyMatrixAutoEnabled ? 'REPORT_AUTO_DISABLED' : 'AUTO_DISABLED', target };
      if (!hasReachedManilaSchedule(target, nowDate)) return { due: false, reason: 'BEFORE_SCHEDULED_TIME', target };
      if (lastSent === todayManila) return { due: false, reason: 'ALREADY_SENT_TODAY', target };
      return { due: true, reason: null, target };
    };

    const primaryEval =
      reportType === 'summary'
        ? evalMatrixReport(autoSummaryEnabled, summaryTarget, LAST_SUMMARY_SENT_PHT_KEY)
        : reportType === 'audit_matrix'
          ? evalMatrixReport(autoAuditMatrixEnabled, auditTarget, LAST_AUDIT_SENT_PHT_KEY)
          : evalMatrixReport(autoMatrixEnabled, matrixTarget, LAST_MATRIX_SENT_PHT_KEY);

    if (primaryEval.due) {
      return { handled: false };
    }

    if (shouldCheckCompanions) {
      const summaryEval = evalMatrixReport(autoSummaryEnabled, summaryTarget, LAST_SUMMARY_SENT_PHT_KEY);
      const auditEval = evalMatrixReport(autoAuditMatrixEnabled, auditTarget, LAST_AUDIT_SENT_PHT_KEY);
      if (summaryEval.due || auditEval.due) {
        return { handled: false };
      }

      const savedLedgerSchedules = parseSettingJson(settingsMap.get(LEDGER_SCHEDULES_KEY), {});
      const ledgerLastSentMap = parseSettingJson(settingsMap.get(LEDGER_LAST_SENT_KEY), {});
      for (const ledgerType of LEDGER_TYPES) {
        const cfg = savedLedgerSchedules?.[ledgerType];
        if (!cfg || cfg.enabled !== true) continue;
        if (ledgerLastSentMap?.[ledgerType] === todayManila) continue;
        if (cfg.scheduleDate && cfg.scheduleDate !== todayManila) continue;
        const targetTime = normalizeTimeHhmm(cfg.sendTimePht, '13:00');
        if (hasReachedManilaSchedule(targetTime, nowDate)) {
          return { handled: false };
        }
      }
    }

    return {
      handled: true,
      status: 200,
      body: {
        success: true,
        skipped: true,
        preflightOnly: true,
        reason: primaryEval.reason,
        reportType,
        phtDate: todayManila,
        phtTime: currentPhtTime,
        targetTimePht: primaryEval.target
      }
    };
  }

  // 2. DAILY FOLLOW-UP & AUTO-DISPOSE
  if (cleanAction === 'daily-followup') {
    const operation = String(body.operation || query.operation || 'run_all').trim().toLowerCase();
    const targetRmaNumber = String(body.rmaNumber || query.rmaNumber || '').trim();
    const alsoSyncReplies = isTruthyFlag(query.syncReplies) || isTruthyFlag(body.syncReplies);

    if (!respectSchedule || force || dryRun || operation !== 'run_all' || targetRmaNumber || alsoSyncReplies) {
      return { handled: false };
    }
    if (!['GET', 'POST'].includes(String(req?.method || 'GET').toUpperCase())) {
      return { handled: false };
    }

    const auth = await authorize(req);
    if (!auth?.authorized) {
      return {
        handled: true,
        status: auth?.status || 401,
        body: { error: auth?.error || 'UNAUTHORIZED', message: auth?.message || 'Unauthorized' }
      };
    }

    const isTestMode =
      auth.callerType !== 'cron' &&
      (isTruthyFlag(body.isTestMode) || isTruthyFlag(query.testMode) || isTruthyFlag(query.test));
    if (isTestMode) {
      return { handled: false };
    }

    let settingsMap;
    try {
      settingsMap = await readSettingsMap(db, [
        DAILY_FOLLOWUP_CONFIG_KEY,
        DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY
      ]);
    } catch {
      return { handled: false };
    }

    const todayManila = getManilaDateYmd(nowDate);
    const currentHhmm = getManilaTimeHhmm(nowDate);
    const rawCfg = parseSettingJson(settingsMap.get(DAILY_FOLLOWUP_CONFIG_KEY), {});
    const cfg = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};

    const autoEnabled = cfg.autoEnabled !== false;
    const targetTimePht = normalizeTimeHhmm(cfg.autoSendTimePht, '13:00');
    const rawInterval = Number(cfg.testStepIntervalSeconds);
    const testStepIntervalSeconds = Number.isFinite(rawInterval) && rawInterval > 0 ? rawInterval : 0;
    const testAutoCronEnabled = cfg.testAutoCronEnabled === true && testStepIntervalSeconds > 0;
    const catchUpRequestedAt = String(cfg.catchUpRequestedAt || '').trim();
    const hasSameDayCatchUpRequest = Boolean(
      catchUpRequestedAt && !Number.isNaN(new Date(catchUpRequestedAt).getTime())
    );
    const lastCompletedPhtDate = String(settingsMap.get(DAILY_FOLLOWUP_LAST_COMPLETED_PHT_KEY) || '').trim();

    let liveSkipReason = null;
    if (!autoEnabled) {
      liveSkipReason = 'AUTO_DISABLED';
    } else if (!hasReachedManilaSchedule(targetTimePht, nowDate) && !hasSameDayCatchUpRequest) {
      liveSkipReason = 'BEFORE_SCHEDULED_TIME';
    } else if (lastCompletedPhtDate === todayManila && !hasSameDayCatchUpRequest) {
      liveSkipReason = 'ALREADY_RAN_TODAY';
    }

    const runLiveLane = !liveSkipReason;
    const runTestLane = auth.callerType === 'cron' ? testAutoCronEnabled : false;

    if (!runLiveLane && !runTestLane && liveSkipReason) {
      return {
        handled: true,
        status: 200,
        body: {
          success: true,
          skipped: true,
          preflightOnly: true,
          reason: liveSkipReason,
          phtDate: todayManila,
          phtTime: currentHhmm,
          targetTimePht,
          testStepIntervalSeconds,
          testAutoCronEnabled
        }
      };
    }

    return { handled: false };
  }

  // 3. WEEKLY CONSOLIDATED SUPPLIER RMA REPORT
  if (cleanAction === 'weekly-supplier-report') {
    if (!respectSchedule || force) {
      return { handled: false };
    }

    const auth = await authorize(req);
    if (!auth?.authorized) {
      return {
        handled: true,
        status: 401,
        body: {
          success: false,
          error: 'UNAUTHORIZED',
          message: 'Unauthorized caller. Provide CRON_SECRET or Admin Bearer JWT.'
        }
      };
    }

    const isTestMode = isTruthyFlag(body.isTestMode) || isTruthyFlag(query.isTestMode);
    const cfgKey = isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY : WEEKLY_SUPPLIER_REPORT_CONFIG_KEY;
    const lastSentKey = isTestMode ? TEST_WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY : WEEKLY_SUPPLIER_REPORT_LAST_SENT_KEY;

    let settingsMap;
    try {
      settingsMap = await readSettingsMap(db, [cfgKey, lastSentKey]);
    } catch {
      return { handled: false };
    }

    const rawCfg = parseSettingJson(settingsMap.get(cfgKey), {});
    const cfg = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
    const enabled = cfg.enabled !== false;
    const targetDayOfWeek = Number.isInteger(Number(cfg.dayOfWeek))
      ? Math.max(0, Math.min(6, Number(cfg.dayOfWeek)))
      : 2; // Tuesday default
    const targetTimePht = normalizeTimeHhmm(cfg.sendTimePht, '13:00');
    const lastSentPhtDate = String(settingsMap.get(lastSentKey) || '').trim();

    const todayManila = getManilaDateYmd(nowDate);
    const currentHhmm = getManilaTimeHhmm(nowDate);
    const currentDow = getManilaDayOfWeek(nowDate);

    let skipReason = null;
    if (!enabled) {
      skipReason = 'WEEKLY_REPORT_DISABLED';
    } else if (lastSentPhtDate === todayManila) {
      skipReason = 'ALREADY_SENT_TODAY';
    } else if (currentDow !== targetDayOfWeek) {
      skipReason = 'NOT_SCHEDULED_DAY';
    } else if (!hasReachedManilaSchedule(targetTimePht, nowDate)) {
      skipReason = 'BEFORE_SCHEDULED_TIME';
    }

    if (skipReason) {
      return {
        handled: true,
        status: 200,
        body: {
          success: true,
          skipped: true,
          preflightOnly: true,
          reason: skipReason,
          mode: isTestMode ? 'Test Sandbox' : 'Live Production',
          schedule: {
            shouldRun: false,
            reason: skipReason,
            phtDate: todayManila,
            phtTime: currentHhmm,
            phtDayOfWeek: currentDow,
            targetDayOfWeek,
            targetTimePht,
            lastSentPhtDate
          }
        }
      };
    }

    return { handled: false };
  }

  // 4. IMAP EMAIL REPLY SYNC (QUIET HOURS + COOLDOWN + LOCK + 0-OPEN-RMA FAST-SKIP)
  if (cleanAction === 'sync-email-replies') {
    const ignoreQuietHours =
      force ||
      isTruthyFlag(body.ignoreQuietHours) ||
      isTruthyFlag(query.ignoreQuietHours);

    const auth = await authorize(req);
    if (!auth?.authorized) {
      return {
        handled: true,
        status: 401,
        body: {
          success: false,
          error: 'UNAUTHORIZED',
          message: 'Unauthorized IMAP sync caller. Provide CRON_SECRET or Admin JWT.'
        }
      };
    }

    const triggerSource = String(
      query.source || body.source || (auth.callerType === 'cron' ? 'external_cron' : 'admin_manual_or_poll')
    ).trim();

    const isAutomatedBgTrigger =
      auth.callerType === 'cron' || AUTOMATED_IMAP_SOURCES.has(triggerSource);

    // Never block explicit manual Admin "Sync Now" clicks or forced runs
    if (!isAutomatedBgTrigger || ignoreQuietHours) {
      return { handled: false };
    }

    const smtpUser = String(process.env.SMTP_USER || process.env.GMAIL_USER || '').trim();
    const cleanPass = String(process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASSWORD || '')
      .replace(/\s+/g, '')
      .trim();
    if (!smtpUser || !cleanPass) {
      return {
        handled: true,
        status: 200,
        body: {
          success: false,
          skipped: true,
          preflightOnly: true,
          configured: false,
          message: 'Gmail IMAP/SMTP credentials not configured in server environment.'
        }
      };
    }

    let settingsMap;
    try {
      settingsMap = await readSettingsMap(db, [
        IMAP_SYNC_CONFIG_KEY,
        SYNC_STATUS_KEY,
        SYNC_LOCK_KEY
      ]);
    } catch {
      return { handled: false };
    }

    const rawImapCfg = parseSettingJson(settingsMap.get(IMAP_SYNC_CONFIG_KEY), {});
    const imapCfg = rawImapCfg && typeof rawImapCfg === 'object' ? rawImapCfg : {};

    const quietHoursEnabled = imapCfg.quietHoursEnabled !== false;
    const activeStartPht = normalizeTimeHhmm(
      imapCfg.activeStartPht || process.env.IMAP_SYNC_ACTIVE_START_PHT,
      DEFAULT_IMAP_ACTIVE_START_PHT
    );
    const activeEndPht = normalizeTimeHhmm(
      imapCfg.activeEndPht || process.env.IMAP_SYNC_ACTIVE_END_PHT,
      DEFAULT_IMAP_ACTIVE_END_PHT
    );
    const currentHhmm = getManilaTimeHhmm(nowDate);
    const todayManila = getManilaDateYmd(nowDate);

    // Guard A: PHT Quiet Hours (default active 07:00–20:00 PHT)
    if (quietHoursEnabled && !isWithinManilaWindow(currentHhmm, activeStartPht, activeEndPht)) {
      return {
        handled: true,
        status: 200,
        body: {
          success: true,
          skipped: true,
          preflightOnly: true,
          reason: 'QUIET_HOURS_PHT',
          phtDate: todayManila,
          phtTime: currentHhmm,
          activeWindow: `${activeStartPht}-${activeEndPht} PHT`,
          message: `Automated IMAP reply sync paused during PHT quiet hours (active ${activeStartPht}-${activeEndPht} PHT).`
        }
      };
    }

    // Guard B: Active Lock or Minimum Cooldown (default 10 minutes / 600s)
    const lockNow = nowDate.getTime();
    const existingLock = parseSettingJson(settingsMap.get(SYNC_LOCK_KEY), null);
    if (existingLock && Number(existingLock.lockedUntil) > lockNow) {
      return {
        handled: true,
        status: 200,
        body: {
          success: true,
          skipped: true,
          preflightOnly: true,
          reason: 'SYNC_IN_PROGRESS',
          lockedUntil: existingLock.lockedUntil,
          message: `Another IMAP reply sync (${existingLock.triggerSource || 'active'}) is already in progress.`
        }
      };
    }

    const rawCooldown = Number(imapCfg.cooldownSeconds ?? process.env.IMAP_SYNC_COOLDOWN_SECONDS);
    const cooldownSeconds = Number.isFinite(rawCooldown) && rawCooldown >= 0
      ? rawCooldown
      : DEFAULT_IMAP_COOLDOWN_SECONDS;
    const prevSyncStatus = parseSettingJson(settingsMap.get(SYNC_STATUS_KEY), null);
    const prevSyncMs = prevSyncStatus?.lastRunAt ? new Date(prevSyncStatus.lastRunAt).getTime() : 0;
    if (cooldownSeconds > 0 && Number.isFinite(prevSyncMs) && prevSyncMs > 0 && lockNow - prevSyncMs < cooldownSeconds * 1000) {
      return {
        handled: true,
        status: 200,
        body: {
          success: true,
          skipped: true,
          preflightOnly: true,
          reason: 'SYNC_COOLDOWN',
          cooldownSeconds,
          syncStatus: prevSyncStatus,
          message: `Recent IMAP sync already completed within the last ${cooldownSeconds} seconds.`
        }
      };
    }

    // Guard C: Zero Active Open RMAs Fast-Skip (head-only count query, ~100 bytes egress)
    if (imapCfg.skipWhenNoOpenRmas !== false) {
      try {
        const { count, error: countErr } = await db
          .from('rma_reports')
          .select('id', { count: 'exact', head: true })
          .not('status', 'in', '("resolved","deleted")');
        if (!countErr && typeof count === 'number' && count === 0) {
          return {
            handled: true,
            status: 200,
            body: {
              success: true,
              skipped: true,
              preflightOnly: true,
              reason: 'NO_ACTIVE_RMAS_AWAITING_REPLY',
              openRmaCount: 0,
              phtDate: todayManila,
              phtTime: currentHhmm,
              message: 'No active open RMAs awaiting email reply; skipped IMAP TLS connection.'
            }
          };
        }
      } catch {
        // Fail open to IMAP sync if count query encounters transient error
      }
    }

    return { handled: false };
  }

  return { handled: false };
}
