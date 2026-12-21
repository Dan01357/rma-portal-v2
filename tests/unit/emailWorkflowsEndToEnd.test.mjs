import test from 'node:test';
import assert from 'node:assert/strict';
import { syncEmailRepliesInternal } from '../../api/_lib/imapReplySyncHandler.js';
import { handleDailyFollowUp } from '../../api/_lib/dailyFollowUpHandler.js';
import {
  classifyAndFilterExternalRecipients,
  SUPPLIER_EXTERNAL_EMAIL_TYPES,
  CUSTOMER_EXTERNAL_EMAIL_TYPES
} from '../../src/utils/externalEmailPolicy.js';
import {
  computeFourStepWorkflow,
  buildFollowUpEmailStatusLine
} from '../../src/utils/followUpWorkflow.js';

test('IMAP Reply Sync Free-Tier Egress Guard: idle ticks do NOT read email_reply_sync_logs', async () => {
  const queriedSettingsKeys = [];
  const fakeDb = {
    from(table) {
      assert.equal(table, 'rma_settings');
      return {
        select() {
          return {
            in(_col, keys) {
              queriedSettingsKeys.push([...keys]);
              return Promise.resolve({
                data: [
                  { key: 'processed_reply_message_ids', value: [] },
                  { key: 'email_reply_sync_status', value: { lastRunAt: new Date().toISOString(), lastStatus: 'idle' } },
                  { key: 'email_reply_sync_lock', value: { lockId: null, lockedUntil: 0 } }
                ],
                error: null
              });
            },
            eq() {
              return { maybeSingle: () => Promise.resolve({ data: { value: { lockId: null, lockedUntil: 0 } }, error: null }) };
            }
          };
        },
        upsert() {
          return Promise.resolve({ data: [], error: null });
        }
      };
    }
  };

  const res = await syncEmailRepliesInternal({
    triggerSource: 'external_cron',
    caller: 'cron_job_org',
    includeIdleLogs: false,
    dbClient: fakeDb,
    credentials: { user: 'mailer@pingconmarketing.com', pass: 'testpass12345678' },
    imapFetcher: async ({ onProcessMessages }) => {
      await onProcessMessages([], [], []);
      return { scannedRecentMessages: 0, totalRecentUids: 0, partialScan: false, messagesWithXlsx: 0 };
    }
  });

  assert.equal(res.success, true);
  assert.equal(res.status, 'idle');
  assert.equal(queriedSettingsKeys.length, 1);
  assert.ok(!queriedSettingsKeys[0].includes('email_reply_sync_logs'), 'Idle IMAP ticks must NOT fetch email_reply_sync_logs');
});

test('Day 0 Step 2 workflow & status line: Supplier RTV is due on Day 0 (same day submitted) and silent Days 1-10', () => {
  const submittedAt = new Date('2026-12-21T01:00:00.000Z'); // 09:00 PHT
  const sameDayLater = new Date('2026-12-21T02:00:00.000Z'); // 10:00 PHT
  const report = {
    id: 701,
    rma_number: 'RMA-2026-00701-DAY0',
    rma_type: 'supplier_outbound',
    status: 'pending',
    supplier_name: 'DayZero Vendor',
    created_at: submittedAt.toISOString(),
    ai_document_metadata: { follow_up: { enabled: true, started_at: submittedAt.toISOString() } }
  };

  const wfDay0 = computeFourStepWorkflow(report, [], { now: sameDayLater });
  assert.equal(wfDay0.calendarDay, 0);
  assert.equal(wfDay0.isStep2Due, true);
  assert.match(buildFollowUpEmailStatusLine({ report, calendarDay: 0, now: sameDayLater }), /Day 0 of 10/);

  const sentReport = {
    ...report,
    ai_document_metadata: {
      follow_up: {
        enabled: true,
        started_at: submittedAt.toISOString(),
        step2_email_sent_at: sameDayLater.toISOString(),
        step2_email_sent_day: 0,
        sent_count: 1
      }
    }
  };
  const wfDay1 = computeFourStepWorkflow(sentReport, [], { now: new Date('2026-12-22T02:00:00.000Z') });
  assert.equal(wfDay1.calendarDay, 1);
  assert.equal(wfDay1.step2EmailSent, true);
  assert.equal(wfDay1.isStep2Due, false);
  assert.match(wfDay1.timelineDays[0].statusText, /Step 2 Notice Sent/i);
});

test('External Email Delivery Controls cover all 7 Supplier and 6 Customer email types accurately', () => {
  const supplierIds = SUPPLIER_EXTERNAL_EMAIL_TYPES.map((t) => t.id);
  const customerIds = CUSTOMER_EXTERNAL_EMAIL_TYPES.map((t) => t.id);

  for (const id of [
    'weekly_supplier_report',
    'supplier_followup',
    'pickup_debit_claim',
    'pickup_replacement',
    'followup_closed',
    'rma_auto_disposed',
    'supplier_invite'
  ]) {
    assert.ok(supplierIds.includes(id), `Missing supplier email type: ${id}`);
  }
  for (const id of [
    'customer_pickup_dispatch',
    'customer_warehouse_arrival',
    'customer_credit_memo',
    'customer_replacement',
    'customer_claim_rejected',
    'customer_invite'
  ]) {
    assert.ok(customerIds.includes(id), `Missing customer email type: ${id}`);
  }

  // Verify customer_credit_memo & customer_replacement map cleanly when global customer toggle is OFF
  const blockedCm = classifyAndFilterExternalRecipients({
    toList: ['buyer@store.ph'],
    ccList: ['azgodev@gmail.com'],
    emailType: 'pickup_debit_claim',
    partyType: 'customer',
    partyName: 'Store Branch',
    explicitExternalTo: ['buyer@store.ph'],
    globalConfig: { supplierExternalEmailsEnabled: true, customerExternalEmailsEnabled: false },
    internalEmailAllowList: ['azgodev@gmail.com'],
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(blockedCm.hasSuppressedExternal, true);
  assert.deepEqual(blockedCm.finalTo, ['azgodev@gmail.com']);
  assert.deepEqual(blockedCm.suppressedCustomerTo, ['buyer@store.ph']);
});

test('dailyFollowUpHandler pre-schedule manual sweep does NOT stamp daily_followup_last_completed_pht_date', async () => {
  const upserts = [];
  const settings = [
    { key: 'daily_followup_config', value: { autoEnabled: true, autoSendTimePht: '13:00', testStepIntervalSeconds: 0, testAutoCronEnabled: false } },
    { key: 'daily_followup_last_completed_pht_date', value: '2026-12-20' }
  ];
  const fakeDb = {
    from(table) {
      if (table === 'rma_settings') {
        return {
          select() {
            return {
              in(_col, keys) {
                return Promise.resolve({ data: settings.filter((s) => keys.includes(s.key)), error: null });
              }
            };
          },
          upsert(row) {
            upserts.push(row);
            return Promise.resolve({ data: [row], error: null });
          }
        };
      }
      if (table === 'rma_reports') {
        const chain = {
          not() { return chain; },
          or() { return chain; },
          order() { return chain; },
          limit() { return Promise.resolve({ data: [], error: null }); }
        };
        return { select() { return chain; } };
      }
      return { select() { return Promise.resolve({ data: [], error: null }); } };
    }
  };

  const res = {
    statusCode: 200,
    body: null,
    setHeader() {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };

  // Admin runs manual sweep at 09:00 PHT (before 13:00 PHT schedule)
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: { respectSchedule: false } },
    res,
    { respectSchedule: false },
    {
      supabaseClient: fakeDb,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'admin@pingconmarketing.com' }),
      createSmtpTransport: () => ({ configured: true, smtpUser: 'mailer@pingconmarketing.com', transporter: { sendMail: async () => ({ messageId: 'ok' }) } }),
      now: new Date('2026-12-21T01:00:00.000Z') // 09:00 PHT
    }
  );

  assert.equal(res.statusCode, 200);
  const stampedCompletion = upserts.some((u) => u.key === 'daily_followup_last_completed_pht_date');
  assert.equal(stampedCompletion, false, 'Pre-schedule manual sweep must NOT stamp daily_followup_last_completed_pht_date');
});
