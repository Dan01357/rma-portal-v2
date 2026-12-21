import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tryCronPreflightSkip, isWithinManilaWindow } from '../../api/_lib/cronPreflight.js';

const ROOT = process.cwd();

function makeMockDb({ settings = {}, openRmaCount = 5 } = {}) {
  const queries = [];
  return {
    queries,
    from(table) {
      return {
        select(cols, opts) {
          return {
            in(col, keys) {
              queries.push({ table, cols, col, keys });
              const data = keys
                .filter((k) => Object.prototype.hasOwnProperty.call(settings, k))
                .map((k) => ({ key: k, value: settings[k] }));
              return Promise.resolve({ data, error: null });
            },
            not(col, op, val) {
              queries.push({ table, cols, opts, col, op, val });
              return Promise.resolve({ count: openRmaCount, data: null, error: null });
            }
          };
        }
      };
    }
  };
}

const cronAuthOk = async () => ({ authorized: true, callerType: 'cron', actor: 'Scheduled Cron Runner', role: 'cron' });
const adminAuthOk = async () => ({ authorized: true, callerType: 'admin', actor: 'finance2@keysysincorporated.com', role: 'super_admin' });

test('Vercel Hobby guardrails: strictly 12 serverless functions and 2 crons', () => {
  const apiDir = path.join(ROOT, 'api');
  const routeFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('_')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) routeFiles.push(path.relative(ROOT, full));
    }
  };
  walk(apiDir);
  assert.equal(routeFiles.length, 12, `Expected 12 Vercel API functions, found ${routeFiles.length}: ${routeFiles.join(', ')}`);

  const vercelJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.equal((vercelJson.crons || []).length, 2, 'Expected strictly 2 Vercel crons in vercel.json');
});

test('Static import guard: api/send-email.js, api/upload-photo.js, api/docs.js, and xlsxCrypto.js have zero heavy static imports', () => {
  const sendEmailSrc = fs.readFileSync(path.join(ROOT, 'api/send-email.js'), 'utf8');
  assert.doesNotMatch(sendEmailSrc, /^import\s+/m, 'api/send-email.js should not have static top-level imports');

  const uploadPhotoSrc = fs.readFileSync(path.join(ROOT, 'api/upload-photo.js'), 'utf8');
  assert.doesNotMatch(uploadPhotoSrc, /^import\s+.*geminiInspector/m, 'api/upload-photo.js should lazy-import geminiInspector.js');

  const docsSrc = fs.readFileSync(path.join(ROOT, 'api/docs.js'), 'utf8');
  assert.doesNotMatch(docsSrc, /^import\s+.*openapiRegistry/m, 'api/docs.js should lazy-import openapiRegistry.js');

  const xlsxCryptoSrc = fs.readFileSync(path.join(ROOT, 'api/_lib/xlsxCrypto.js'), 'utf8');
  assert.doesNotMatch(xlsxCryptoSrc, /^import\s+.*officecrypto-tool/m, 'api/_lib/xlsxCrypto.js should lazy-import officecrypto-tool');

  const imapSrc = fs.readFileSync(path.join(ROOT, 'api/_lib/imapReplySyncHandler.js'), 'utf8');
  assert.doesNotMatch(imapSrc, /^import\s+.*xlsxCrypto/m, 'api/_lib/imapReplySyncHandler.js should lazy-import xlsxCrypto.js');
  assert.doesNotMatch(imapSrc, /^import\s+.*smtpMailer/m, 'api/_lib/imapReplySyncHandler.js should not statically import smtpMailer.js');
});

test('cronPreflight: daily-followup fast-skips before schedule & already ran today, but allows catchUpRequestedAt and testAutoCronEnabled', async () => {
  // 2026-12-21 10:00 PHT = 02:00 UTC
  const beforeNoon = new Date('2026-12-21T02:00:00.000Z');
  const db1 = makeMockDb({
    settings: {
      daily_followup_config: { autoEnabled: true, autoSendTimePht: '13:00', testAutoCronEnabled: false, testStepIntervalSeconds: 0 },
      daily_followup_last_completed_pht_date: '2026-12-20'
    }
  });
  const res1 = await tryCronPreflightSkip(
    'daily-followup',
    { method: 'POST', query: { respectSchedule: 'true' } },
    { action: 'daily-followup', respectSchedule: true },
    { supabaseClient: db1, authorizeCronOrAdmin: cronAuthOk, now: beforeNoon }
  );
  assert.equal(res1.handled, true);
  assert.equal(res1.body.skipped, true);
  assert.equal(res1.body.preflightOnly, true);
  assert.equal(res1.body.reason, 'BEFORE_SCHEDULED_TIME');
  assert.deepEqual(db1.queries[0].keys, ['daily_followup_config', 'daily_followup_last_completed_pht_date']);

  // Already ran today (14:00 PHT = 06:00 UTC)
  const afterNoon = new Date('2026-12-21T06:00:00.000Z');
  const db2 = makeMockDb({
    settings: {
      daily_followup_config: { autoEnabled: true, autoSendTimePht: '13:00', testAutoCronEnabled: false },
      daily_followup_last_completed_pht_date: '2026-12-21'
    }
  });
  const res2 = await tryCronPreflightSkip(
    'daily-followup',
    { method: 'POST', query: { respectSchedule: 'true' } },
    {},
    { supabaseClient: db2, authorizeCronOrAdmin: cronAuthOk, now: afterNoon }
  );
  assert.equal(res2.handled, true);
  assert.equal(res2.body.reason, 'ALREADY_RAN_TODAY');

  // Same-day catchUpRequestedAt must NOT skip
  const db3 = makeMockDb({
    settings: {
      daily_followup_config: {
        autoEnabled: true,
        autoSendTimePht: '13:00',
        catchUpRequestedAt: '2026-12-21T06:15:00.000Z'
      },
      daily_followup_last_completed_pht_date: '2026-12-21'
    }
  });
  const res3 = await tryCronPreflightSkip(
    'daily-followup',
    { method: 'POST', query: { respectSchedule: 'true' } },
    {},
    { supabaseClient: db3, authorizeCronOrAdmin: cronAuthOk, now: afterNoon }
  );
  assert.equal(res3.handled, false);

  // testAutoCronEnabled with testStepIntervalSeconds > 0 must NOT skip for cron
  const db4 = makeMockDb({
    settings: {
      daily_followup_config: {
        autoEnabled: true,
        autoSendTimePht: '13:00',
        testAutoCronEnabled: true,
        testStepIntervalSeconds: 60
      },
      daily_followup_last_completed_pht_date: '2026-12-21'
    }
  });
  const res4 = await tryCronPreflightSkip(
    'daily-followup',
    { method: 'POST', query: { respectSchedule: 'true' } },
    {},
    { supabaseClient: db4, authorizeCronOrAdmin: cronAuthOk, now: beforeNoon }
  );
  assert.equal(res4.handled, false);
});

test('cronPreflight: daily-matrix fast-skips when all reports done, but proceeds when companion summary or enabled ledger is due', async () => {
  const at1400Pht = new Date('2026-12-21T06:00:00.000Z');
  const dbAllDone = makeMockDb({
    settings: {
      daily_matrix_config: {
        autoMatrixEnabled: true,
        autoSummaryEnabled: true,
        autoAuditMatrixEnabled: true,
        autoSendTimePht: '13:00'
      },
      daily_matrix_last_sent_pht_date: '2026-12-21',
      daily_summary_last_sent_pht_date: '2026-12-21',
      daily_audit_matrix_last_sent_pht_date: '2026-12-21',
      ledger_reports_schedule_config: { debit_claims: { enabled: false, sendTimePht: '13:00' } },
      ledger_reports_last_sent_pht: {}
    }
  });
  const resDone = await tryCronPreflightSkip(
    'daily-matrix',
    { method: 'POST', query: { respectSchedule: 'true' } },
    {},
    { supabaseClient: dbAllDone, authorizeCronOrAdmin: cronAuthOk, now: at1400Pht }
  );
  assert.equal(resDone.handled, true);
  assert.equal(resDone.body.preflightOnly, true);
  assert.equal(resDone.body.reason, 'ALREADY_SENT_TODAY');

  // Enabled ledger due -> must NOT skip
  const dbLedgerDue = makeMockDb({
    settings: {
      daily_matrix_config: {
        autoMatrixEnabled: true,
        autoSummaryEnabled: true,
        autoAuditMatrixEnabled: true,
        autoSendTimePht: '13:00'
      },
      daily_matrix_last_sent_pht_date: '2026-12-21',
      daily_summary_last_sent_pht_date: '2026-12-21',
      daily_audit_matrix_last_sent_pht_date: '2026-12-21',
      ledger_reports_schedule_config: { debit_claims: { enabled: true, sendTimePht: '13:00' } },
      ledger_reports_last_sent_pht: {}
    }
  });
  const resLedgerDue = await tryCronPreflightSkip(
    'daily-matrix',
    { method: 'POST', query: { respectSchedule: 'true' } },
    {},
    { supabaseClient: dbLedgerDue, authorizeCronOrAdmin: cronAuthOk, now: at1400Pht }
  );
  assert.equal(resLedgerDue.handled, false);
});

test('cronPreflight: weekly-supplier-report reads only 2 keys and fast-skips off-day ticks', async () => {
  // 2026-12-21 is Monday (dayOfWeek = 1); default schedule is Tuesday (2)
  const mondayPht = new Date('2026-12-21T06:00:00.000Z');
  const db = makeMockDb({
    settings: {
      weekly_supplier_report_config: { enabled: true, dayOfWeek: 2, sendTimePht: '13:00' },
      weekly_supplier_report_last_sent_pht_date: '2026-12-15'
    }
  });
  const res = await tryCronPreflightSkip(
    'weekly-supplier-report',
    { method: 'POST', query: { respectSchedule: 'true' } },
    {},
    { supabaseClient: db, authorizeCronOrAdmin: cronAuthOk, now: mondayPht }
  );
  assert.equal(res.handled, true);
  assert.equal(res.body.preflightOnly, true);
  assert.equal(res.body.reason, 'NOT_SCHEDULED_DAY');
  assert.equal(db.queries.length, 1);
  assert.deepEqual(db.queries[0].keys, ['weekly_supplier_report_config', 'weekly_supplier_report_last_sent_pht_date']);
});

test('cronPreflight: sync-email-replies enforces PHT quiet hours, 10-min cooldown, and 0-open-RMA fast-skip, while allowing manual Admin sync', async () => {
  const prevUser = process.env.SMTP_USER;
  const prevPass = process.env.GMAIL_APP_PASSWORD;
  process.env.SMTP_USER = 'test@example.com';
  process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
  try {
    assert.equal(isWithinManilaWindow('22:00', '07:00', '20:00'), false);
    assert.equal(isWithinManilaWindow('13:30', '07:00', '20:00'), true);

    // 1. Quiet hours (22:00 PHT = 14:00 UTC)
    const lateNightPht = new Date('2026-12-21T14:00:00.000Z');
    const dbQuiet = makeMockDb({ settings: {}, openRmaCount: 5 });
    const resQuiet = await tryCronPreflightSkip(
      'sync-email-replies',
      { method: 'POST', query: { source: 'cron_job_org' } },
      {},
      { supabaseClient: dbQuiet, authorizeCronOrAdmin: cronAuthOk, now: lateNightPht }
    );
    assert.equal(resQuiet.handled, true);
    assert.equal(resQuiet.body.reason, 'QUIET_HOURS_PHT');

    // 2. Cooldown within 10 minutes during active hours (14:00 PHT = 06:00 UTC)
    const activePht = new Date('2026-12-21T06:00:00.000Z');
    const dbCooldown = makeMockDb({
      settings: {
        email_reply_sync_status: { lastRunAt: '2026-12-21T05:55:00.000Z' }
      },
      openRmaCount: 5
    });
    const resCooldown = await tryCronPreflightSkip(
      'sync-email-replies',
      { method: 'POST', query: { source: 'admin_auto_poll' } },
      {},
      { supabaseClient: dbCooldown, authorizeCronOrAdmin: adminAuthOk, now: activePht }
    );
    assert.equal(resCooldown.handled, true);
    assert.equal(resCooldown.body.reason, 'SYNC_COOLDOWN');

    // 3. Zero active open RMAs fast-skip (no IMAP TLS socket opened)
    const dbZero = makeMockDb({
      settings: {
        email_reply_sync_status: { lastRunAt: '2026-12-21T05:00:00.000Z' }
      },
      openRmaCount: 0
    });
    const resZero = await tryCronPreflightSkip(
      'sync-email-replies',
      { method: 'POST', query: { source: 'cron_job_org' } },
      {},
      { supabaseClient: dbZero, authorizeCronOrAdmin: cronAuthOk, now: activePht }
    );
    assert.equal(resZero.handled, true);
    assert.equal(resZero.body.reason, 'NO_ACTIVE_RMAS_AWAITING_REPLY');
    assert.equal(resZero.body.openRmaCount, 0);

    // 4. Manual Admin "Sync Now" click bypasses quiet hours and 0-open-RMA fast-skip
    const resManual = await tryCronPreflightSkip(
      'sync-email-replies',
      { method: 'POST', query: { source: 'admin_manual' } },
      {},
      { supabaseClient: dbQuiet, authorizeCronOrAdmin: adminAuthOk, now: lateNightPht }
    );
    assert.equal(resManual.handled, false);
  } finally {
    if (prevUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = prevUser;
    if (prevPass === undefined) delete process.env.GMAIL_APP_PASSWORD;
    else process.env.GMAIL_APP_PASSWORD = prevPass;
  }
});
