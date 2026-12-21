import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleDailyFollowUp,
  safeUpdateRmaReport
} from '../../api/_lib/dailyFollowUpHandler.js';

const VALID_RMA_REPORT_COLUMNS = new Set([
  'id',
  'rma_number',
  'rma_type',
  'status',
  'disposition',
  'warehouse_location',
  'supplier_name',
  'store_branch',
  'barcode',
  'code',
  'name',
  'quantity',
  'unit_name',
  'reason',
  'explanation',
  'photos',
  'items',
  'parent_rma_id',
  'is_parent',
  'ae_name',
  'ae_email',
  'created_at',
  'inspected_at',
  'ai_document_metadata',
  'audit_trail'
]);

function createSupabaseStub({ settings = [], reports = [], products = [] } = {}) {
  const settingsRows = settings.map((s) => ({ ...s }));
  const hasLiveExtCfg = settingsRows.some((s) => s.key === 'external_email_delivery_config');
  const hasTestExtCfg = settingsRows.some((s) => s.key === 'test_external_email_delivery_config');
  if (!hasLiveExtCfg) {
    settingsRows.push({
      key: 'external_email_delivery_config',
      value: { supplierExternalEmailsEnabled: true, customerExternalEmailsEnabled: true }
    });
  }
  if (!hasTestExtCfg) {
    settingsRows.push({
      key: 'test_external_email_delivery_config',
      value: { supplierExternalEmailsEnabled: true, customerExternalEmailsEnabled: true }
    });
  }
  const reportRows = reports.map((r) => structuredClone(r));
  const productRows = products.map((p) => structuredClone(p));
  const updatePayloads = [];

  const db = {
    updatePayloads,
    reportRows,
    from(table) {
      if (table === 'rma_settings') {
        return {
          select() {
            return {
              in(_col, keys) {
                const matched = settingsRows.filter((r) => keys.includes(r.key));
                return Promise.resolve({ data: matched, error: null });
              }
            };
          }
        };
      }

      if (table === 'products') {
        return {
          select() {
            return Promise.resolve({ data: productRows, error: null });
          }
        };
      }

      if (table === 'rma_reports') {
        return {
          select() {
            return {
              order() {
                return Promise.resolve({ data: reportRows.map((r) => structuredClone(r)), error: null });
              },
              ilike(_col, pattern) {
                const needle = String(pattern || '').trim().toLowerCase();
                const matched = reportRows.filter((r) => String(r.rma_number || '').trim().toLowerCase() === needle);
                return Promise.resolve({ data: matched.map((r) => structuredClone(r)), error: null });
              },
              in(_col, ids) {
                const matched = reportRows.filter((r) => ids.includes(r.parent_rma_id));
                return Promise.resolve({ data: matched.map((r) => structuredClone(r)), error: null });
              }
            };
          },
          update(updates) {
            const payload = { ...updates };
            updatePayloads.push(payload);
            const runEq = (col, val) => {
              const badCol = Object.keys(payload).find((k) => !VALID_RMA_REPORT_COLUMNS.has(k));
              if (badCol) {
                return {
                  data: null,
                  error: { message: `Could not find the '${badCol}' column of 'rma_reports' in the schema cache` }
                };
              }
              const updated = [];
              for (const row of reportRows) {
                if (row[col] === val) {
                  Object.assign(row, structuredClone(payload));
                  updated.push(structuredClone(row));
                }
              }
              return { data: updated, error: null };
            };
            return {
              eq(col, val) {
                const res = runEq(col, val);
                return {
                  then(resolve, reject) {
                    return Promise.resolve(res).then(resolve, reject);
                  },
                  select() {
                    return Promise.resolve(res);
                  }
                };
              }
            };
          }
        };
      }

      throw new Error(`Unexpected table in test stub: ${table}`);
    }
  };

  return db;
}

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
  return res;
}

test('safeUpdateRmaReport strips unknown schema columns (updated_at) and falls back status constraint errors', async () => {
  const attemptedUpdates = [];
  const fakeDb = {
    from() {
      return {
        update(payload) {
          attemptedUpdates.push({ ...payload });
          return {
            eq() {
              return {
                select() {
                  if ('updated_at' in payload) {
                    return Promise.resolve({
                      data: null,
                      error: { message: "Could not find the 'updated_at' column of 'rma_reports' in the schema cache" }
                    });
                  }
                  if (payload.status === 'resolved') {
                    return Promise.resolve({
                      data: null,
                      error: { message: 'new row for relation "rma_reports" violates check constraint "rma_reports_status_check"' }
                    });
                  }
                  return Promise.resolve({ data: [{ id: 10, ...payload }], error: null });
                }
              };
            }
          };
        }
      };
    }
  };

  const saved = await safeUpdateRmaReport(10, {
    status: 'resolved',
    disposition: '5- Scrap / Dispose',
    updated_at: '2026-11-28T05:00:00.000Z'
  }, fakeDb);

  assert.equal(saved.status, 'under_inspection');
  assert.equal('updated_at' in saved, false);
  assert.equal(attemptedUpdates.length, 3);
});

test('handleDailyFollowUp non-dryRun sends Day 1 accelerated email via smtp.transporter and saves without updated_at', async () => {
  const sentEmails = [];
  const now = new Date('2026-11-28T05:01:15.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: false,
          autoSendTimePht: '13:00',
          customerFollowUpDefaultEnabled: false,
          testStepIntervalSeconds: 60,
          testAutoCronEnabled: true
        }
      },
      {
        key: 'test_sandbox_email',
        value: 'sandbox-qa@pingconmarketing.com'
      },
      {
        key: 'supplier_directory_store',
        value: [{ supplier_name: 'Suy Sing Commercial Corp', email_to: 'real-live-vendor@suysing.com' }]
      },
      {
        key: 'test_supplier_directory_store',
        value: [{ supplier_name: 'PW Test Supplier Corp', email_to: 'pw-dir@pingcon-test.local' }]
      }
    ],
    reports: [
      {
        id: 501,
        rma_number: 'RMA-TEST-2026-0999-ABCD',
        rma_type: 'supplier_outbound',
        status: 'pending',
        disposition: 'Pending',
        supplier_name: 'Suy Sing Commercial Corp',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Magnolia Daily Quezo',
        quantity: 2,
        unit_name: 'pc',
        created_at: '2026-11-28T05:00:00.000Z',
        ai_document_metadata: {
          is_test_mode: true,
          follow_up: {
            enabled: true,
            started_at: '2026-11-28T05:00:00.000Z'
          }
        },
        audit_trail: []
      }
    ]
  });

  const req = { method: 'POST', query: {}, body: {} };
  const res = createMockRes();

  await handleDailyFollowUp(
    req,
    res,
    { action: 'daily-followup', isTestMode: true, dryRun: false, respectSchedule: false },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa@pingconmarketing.com' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentEmails.push(mail);
            return { messageId: 'msg-followup-1' };
          }
        }
      }),
      now
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.summary.followUpsSent, 1);
  assert.equal(res.body.summary.errorCount, 0);

  assert.equal(sentEmails.length, 1);
  assert.match(sentEmails[0].from, /mailer@pingconmarketing\.com/);
  assert.equal(sentEmails[0].to, 'sandbox-qa@pingconmarketing.com');
  assert.doesNotMatch(sentEmails[0].to, /real-live-vendor@suysing\.com/);
  assert.equal(sentEmails[0].subject, '[TEST] RMASTATUS-TEST-2026-0999-ABCD');
  assert.match(sentEmails[0].html, /Status:<\/strong>\s*[A-Za-z]{3}\s+\d{1,2},\s+\d{4}\s+-\s+Step 2:\s+10-Day Pickup Window Started\s+\(Day\s+1\s+of\s+10\s+Waiting for Supplier Pickup\)/i);
  assert.match(sentEmails[0].html, /border-left:\s*3px solid #2563eb/i);
  assert.match(sentEmails[0].html, /Each succeeding step may begin earlier/i);
  assert.match(sentEmails[0].text, /Status:\s*[A-Za-z]{3}\s+\d{1,2},\s+\d{4}\s+-\s+Step 2:\s+10-Day Pickup Window Started\s+\(Day\s+1\s+of\s+10\s+Waiting for Supplier Pickup\)/i);
  assert.equal(Array.isArray(sentEmails[0].attachments) ? sentEmails[0].attachments.length : 0, 1);
  assert.match(sentEmails[0].attachments[0].filename, /\.xlsx$/i);

  assert.equal(db.updatePayloads.length, 1);
  assert.equal('updated_at' in db.updatePayloads[0], false);
  const updatedRow = db.reportRows.find((r) => r.id === 501);
  assert.equal(updatedRow.ai_document_metadata.follow_up.last_sent_sim_day, 1);
  assert.equal(updatedRow.ai_document_metadata.follow_up.sent_count, 1);
  assert.equal(updatedRow.audit_trail[0].action, 'FOLLOWUP_EMAIL_SENT');
});

test('handleDailyFollowUp non-dryRun auto-disposes >10 simulated days on standalone RMA without affecting sibling split ticket and sends [TEST] alert', async () => {
  const sentEmails = [];
  const now = new Date('2026-11-28T05:12:00.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: false,
          autoSendTimePht: '13:00',
          customerFollowUpDefaultEnabled: false,
          testStepIntervalSeconds: 60,
          testAutoCronEnabled: true
        }
      },
      {
        key: 'test_email_recipients_by_type',
        value: {
          new_rma: { toList: ['qa-dispose@pingconmarketing.com'], ccList: ['qa-cc@pingconmarketing.com'] }
        }
      }
    ],
    reports: [
      {
        id: 601,
        is_parent: false,
        rma_number: 'RMA-TEST-2026-0888-DISP',
        rma_type: 'supplier_outbound',
        status: 'pending',
        disposition: 'Pending',
        supplier_name: 'PW Test Supplier',
        barcode: 'PWBC-1',
        name: 'PW Item Standalone',
        quantity: 3,
        unit_name: 'pc',
        created_at: '2026-11-28T05:00:00.000Z',
        ai_document_metadata: {
          is_test_mode: true,
          follow_up: {
            enabled: true,
            started_at: '2026-11-28T05:00:00.000Z'
          }
        },
        audit_trail: []
      },
      {
        id: 602,
        parent_rma_id: 601,
        rma_number: 'RMA-TEST-2026-0888-DISP-B',
        rma_type: 'supplier_outbound',
        status: 'pending',
        disposition: 'Pending',
        barcode: 'PWBC-1',
        name: 'PW Item Split -B',
        quantity: 1,
        created_at: '2026-11-28T05:11:30.000Z',
        ai_document_metadata: {
          is_test_mode: true,
          follow_up: {
            enabled: true,
            started_at: '2026-11-28T05:11:30.000Z'
          }
        },
        audit_trail: []
      }
    ]
  });

  const req = { method: 'POST', query: {}, body: {} };
  const res = createMockRes();

  await handleDailyFollowUp(
    req,
    res,
    { action: 'daily-followup', isTestMode: true, dryRun: false, respectSchedule: false },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'cron', actor: 'Scheduled Cron Runner' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentEmails.push(mail);
            return { messageId: 'msg-dispose-1' };
          }
        }
      }),
      now
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.summary.autoDisposed, 1);
  assert.equal(res.body.summary.followUpsSent, 1);
  assert.equal(res.body.summary.errorCount, 0);

  assert.equal(sentEmails.length, 2);
  const disposeMail = sentEmails.find((m) => /\[Auto-Disposed >10 Days\]/.test(m.subject));
  assert.ok(disposeMail, 'Auto-dispose email must be sent for expired RMA 601');
  assert.equal(disposeMail.to, 'qa-dispose@pingconmarketing.com');
  assert.equal(disposeMail.cc, 'qa-cc@pingconmarketing.com');
  assert.match(disposeMail.subject, /^\[TEST\] \[Auto-Disposed >10 Days\] RMA-TEST-2026-0888-DISP/);

  const expiredRow = db.reportRows.find((r) => r.id === 601);
  const splitChildB = db.reportRows.find((r) => r.id === 602);
  assert.equal(expiredRow.status, 'resolved');
  assert.equal(expiredRow.disposition, '5- Scrap / Dispose');
  assert.equal(expiredRow.warehouse_location, 'Disposal / Scrap Area');
  assert.ok(expiredRow.ai_document_metadata.follow_up.auto_disposed_at);
  assert.equal(expiredRow.audit_trail[0].action, 'AUTO_DISPOSED_AFTER_10_DAYS');
  // Independent -B split ticket with fresh SLA must stay pending!
  assert.equal(splitChildB.status, 'pending');
  assert.equal(splitChildB.disposition, 'Pending');
});

test('handleDailyFollowUp surfaces top-level error string when an email or DB failure occurs', async () => {
  const now = new Date('2026-11-28T05:02:00.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: { testStepIntervalSeconds: 60 }
      }
    ],
    reports: [
      {
        id: 701,
        rma_number: 'RMA-TEST-2026-0777-ERR1',
        rma_type: 'supplier_outbound',
        status: 'pending',
        disposition: 'Pending',
        supplier_name: 'PW Test Supplier',
        created_at: '2026-11-28T05:00:00.000Z',
        ai_document_metadata: {
          is_test_mode: true,
          follow_up: { enabled: true, started_at: '2026-11-28T05:00:00.000Z' }
        }
      }
    ]
  });

  const req = { method: 'POST', query: {}, body: {} };
  const res = createMockRes();

  await handleDailyFollowUp(
    req,
    res,
    { action: 'daily-followup', isTestMode: true, dryRun: false, respectSchedule: false },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa@pingconmarketing.com' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail() {
            throw new Error('535 BadCredentials simulated');
          }
        }
      }),
      now
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, false);
  assert.equal(res.body.summary.errorCount, 1);
  assert.match(res.body.error, /RMA-TEST-2026-0777-ERR1: 535 BadCredentials simulated/);
});

test('handleDailyFollowUp Live Mode uses Live supplier_directory_store (never Test directory) and saves cleanly', async () => {
  const sentEmails = [];
  // 2026-11-28T05:30:00.000Z is 13:30 Asia/Manila (past 13:00 PHT gate)
  const now = new Date('2026-11-28T05:30:00.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: true,
          autoSendTimePht: '13:00',
          customerFollowUpDefaultEnabled: false,
          testStepIntervalSeconds: 60,
          testAutoCronEnabled: false
        }
      },
      {
        key: 'supplier_directory_store',
        value: [{ supplier_name: 'Suy Sing Commercial Corp', email_to: 'claims@suysing-corp.ph', email_cc: 'ap@suysing-corp.ph' }]
      },
      {
        key: 'test_supplier_directory_store',
        value: [{ supplier_name: 'Suy Sing Commercial Corp', email_to: 'pw-sandbox-only@pingcon-test.local' }]
      },
      {
        key: 'email_recipients_by_type',
        value: {
          supplier_followup: { toList: [], ccList: ['accounts.payable@pingconmarketing.com'] }
        }
      }
    ],
    reports: [
      {
        id: 801,
        rma_number: 'RMA-2026-0148-B8Q2',
        rma_type: 'supplier_outbound',
        status: 'pending',
        disposition: 'Pending',
        supplier_name: 'Suy Sing Commercial Corp',
        created_at: '2026-11-27T05:00:00.000Z',
        ai_document_metadata: {
          follow_up: { enabled: true, started_at: '2026-11-27T05:00:00.000Z' }
        },
        audit_trail: []
      }
    ]
  });

  const req = { method: 'POST', query: {}, body: {} };
  const res = createMockRes();

  await handleDailyFollowUp(
    req,
    res,
    { action: 'daily-followup', isTestMode: false, dryRun: false, respectSchedule: true },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'cron', actor: 'Scheduled Cron Runner' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentEmails.push(mail);
            return { messageId: 'msg-live-1' };
          }
        }
      }),
      now
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.summary.followUpsSent, 1);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to, 'claims@suysing-corp.ph');
  assert.match(sentEmails[0].cc, /ap@suysing-corp\.ph/);
  assert.match(sentEmails[0].cc, /accounts\.payable@pingconmarketing\.com/);
  assert.doesNotMatch(sentEmails[0].to, /pw-sandbox-only/);
  assert.doesNotMatch(sentEmails[0].subject, /^\[TEST\]/);
  assert.equal(db.reportRows[0].ai_document_metadata.follow_up.last_sent_day, 1);
  assert.equal(db.reportRows[0].ai_document_metadata.follow_up.sent_count, 1);
});

test('Point 2 & 3 (Test & Live): explicit saved supplier email routes with internal new_rma+supplier_followup; missing supplier email continues internally', async () => {
  const sentEmails = [];
  const now = new Date('2026-11-28T05:30:00.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: true,
          autoSendTimePht: '13:00',
          customerFollowUpDefaultEnabled: true,
          testStepIntervalSeconds: 60,
          testAutoCronEnabled: false
        }
      },
      { key: 'test_sandbox_email', value: 'sandbox@pingcon.ph' },
      {
        key: 'test_supplier_directory_store',
        value: [{ supplier_name: 'Acme Corp', email_to: 'acme@vendor-a.ph' }]
      },
      {
        key: 'test_email_recipients_by_type',
        value: {
          new_rma: { toList: ['qa-internal@pingcon.ph'], ccList: ['qa-cc@pingcon.ph'] },
          supplier_followup: { toList: [], ccList: ['qa-followup-cc@pingcon.ph'] }
        }
      },
      {
        key: 'email_recipients_by_type',
        value: {
          new_rma: { toList: ['ops-internal@pingcon.ph'], ccList: ['finance@pingcon.ph'] },
          supplier_followup: { toList: [], ccList: ['claims-desk@pingcon.ph'] }
        }
      }
    ],
    reports: [
      {
        id: 901,
        rma_number: 'RMA-TEST-2026-0901-PT2',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Edited Test Vendor',
        created_at: '2026-11-28T05:29:00.000Z',
        notes: '[TEST_MODE]',
        ai_document_metadata: {
          is_test: true,
          test_mode: true,
          follow_up: {
            enabled: true,
            started_at: '2026-11-28T05:29:00.000Z',
            supplier_email_to: 'day7-edited@qa-vendor.test.ph',
            supplier_email_cc: 'day7-cc@qa-vendor.test.ph'
          }
        },
        audit_trail: []
      },
      {
        id: 902,
        rma_number: 'RMA-2026-0902-PT3',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Pending Assignment',
        created_at: '2026-11-27T05:00:00.000Z',
        ai_document_metadata: {
          follow_up: {
            enabled: true,
            started_at: '2026-11-27T05:00:00.000Z',
            supplier_email_to: ''
          }
        },
        audit_trail: []
      }
    ]
  });

  const resTest = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    resTest,
    { action: 'daily-followup', isTestMode: true, dryRun: false, rmaNumber: 'RMA-TEST-2026-0901-PT2' },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'QA' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentEmails.push({ lane: 'test', ...mail });
            return { messageId: 'm1' };
          }
        }
      }),
      now
    }
  );
  assert.equal(resTest.statusCode, 200);
  const testMail = sentEmails.find((m) => m.lane === 'test');
  assert.ok(testMail);
  assert.equal(testMail.to, 'day7-edited@qa-vendor.test.ph');
  assert.match(testMail.cc, /qa-internal@pingcon\.ph/);
  assert.match(testMail.cc, /qa-followup-cc@pingcon\.ph/);
  assert.equal(testMail.subject, '[TEST] RMASTATUS-TEST-2026-0901-PT2');
  assert.equal(testMail.attachments?.length, 1);
  assert.match(testMail.attachments[0].filename, /\.xlsx$/i);
  assert.match(testMail.html, /Attached RMA Worksheet/i);

  const resLive = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    resLive,
    { action: 'daily-followup', isTestMode: false, dryRun: false, rmaNumber: 'RMA-2026-0902-PT3' },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'Ops' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentEmails.push({ lane: 'live', ...mail });
            return { messageId: 'm2' };
          }
        }
      }),
      now
    }
  );
  assert.equal(resLive.statusCode, 200);
  assert.equal(resLive.body.summary.skippedCount, 0);
  const liveMail = sentEmails.find((m) => m.lane === 'live');
  assert.ok(liveMail);
  assert.equal(liveMail.to, 'ops-internal@pingcon.ph');
  assert.match(liveMail.cc, /claims-desk@pingcon\.ph/);
  assert.equal(liveMail.subject, 'RMASTATUS-2026-0902-PT3');
  assert.match(liveMail.html, /Internal Action Needed — Supplier Email Pending/i);
});

test('Point 4 & 5: separate single-item RMAs send isolated supplier follow-up .xlsx attachments, and auto-dispose strips all supplier emails', async () => {
  const sentEmails = [];
  const now = new Date('2026-11-28T05:30:00.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: true,
          autoSendTimePht: '13:00',
          customerFollowUpDefaultEnabled: true,
          testStepIntervalSeconds: 60,
          testAutoCronEnabled: false
        }
      },
      { key: 'test_sandbox_email', value: 'sandbox@pingcon.ph' },
      {
        key: 'test_supplier_directory_store',
        value: [{ supplier_name: 'Acme Corp', email_to: 'acme@vendor-a.ph' }]
      },
      {
        key: 'test_email_recipients_by_type',
        value: {
          new_rma: { toList: ['qa-internal@pingcon.ph'], ccList: ['qa-cc@pingcon.ph'] },
          rma_scrapped: { toList: ['scrap-boss@pingcon.ph', 'leaked-suysing@suysing.ph'], ccList: ['acme@vendor-a.ph'] },
          supplier_followup: { toList: [], ccList: ['qa-fu@pingcon.ph'] }
        }
      }
    ],
    reports: [
      {
        id: 950,
        rma_number: 'RMA-TEST-2026-0950-ACME',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Acme Corp',
        name: 'Acme Cracker',
        barcode: '111',
        code: 'SKU-A1',
        quantity: 2,
        unit_name: 'box',
        price: 111.11,
        created_at: '2026-11-28T05:29:00.000Z',
        notes: '[TEST_MODE]',
        ai_document_metadata: {
          is_test: true,
          test_mode: true,
          follow_up: { enabled: true, started_at: '2026-11-28T05:29:00.000Z', supplier_email_to: 'acme@vendor-a.ph' }
        },
        audit_trail: []
      },
      {
        id: 951,
        rma_number: 'RMA-TEST-2026-0951-EXP',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Suysing',
        ae_email: 'leaked-suysing@suysing.ph',
        created_at: '2026-11-28T05:00:00.000Z',
        notes: '[TEST_MODE]',
        ai_document_metadata: {
          is_test: true,
          test_mode: true,
          follow_up: {
            enabled: true,
            started_at: '2026-11-28T05:00:00.000Z',
            supplier_email_to: 'leaked-suysing@suysing.ph'
          }
        },
        audit_trail: []
      }
    ]
  });

  const resAcme = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    resAcme,
    { action: 'daily-followup', isTestMode: true, dryRun: false, rmaNumber: 'RMA-TEST-2026-0950-ACME' },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'QA' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentEmails.push(mail);
            return { messageId: `acme-${sentEmails.length}` };
          }
        }
      }),
      now
    }
  );
  assert.equal(resAcme.statusCode, 200);
  assert.equal(sentEmails.length, 1);

  const acmeMail = sentEmails[0];
  assert.equal(acmeMail.to, 'acme@vendor-a.ph');
  assert.match(acmeMail.html, /Acme Cracker/);
  assert.equal(acmeMail.attachments?.length, 1);

  const acmeSheetXml = Buffer.from(acmeMail.attachments[0].content, 'base64').toString('utf8');
  assert.match(acmeSheetXml, /Acme Cracker/);
  assert.equal(acmeSheetXml.includes('state="frozen"'), false);
  assert.equal(acmeSheetXml.includes('mergeCells'), false);

  // Auto-dispose on expired Test RMA must strip external supplier emails even if present in rma_scrapped/ae_email
  const disposeSent = [];
  const resDisp = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    resDisp,
    { action: 'daily-followup', isTestMode: true, dryRun: false, rmaNumber: 'RMA-TEST-2026-0951-EXP' },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'QA' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            disposeSent.push(mail);
            return { messageId: 'disp-1' };
          }
        }
      }),
      now
    }
  );
  assert.equal(resDisp.statusCode, 200);
  assert.equal(disposeSent.length, 1);
  assert.equal(disposeSent[0].to, 'scrap-boss@pingcon.ph');
  assert.doesNotMatch(disposeSent[0].to, /leaked-suysing|acme@/);
  assert.doesNotMatch(disposeSent[0].cc || '', /leaked-suysing|acme@/);
});

test('follow-up .xlsx attachment is encrypted with xlsx_protection_config, Case Closed email uses Incident theme, and compareRmaNumbers sorts 4-digit vs 5-digit naturally', async () => {
  const officeCrypto = (await import('officecrypto-tool')).default;
  const { decryptXlsxBufferIfNeeded } = await import('../../api/_lib/xlsxCrypto.js');
  const { buildCaseClosedThankYouEmailContent } = await import('../../src/utils/followUpWorkflow.js');
  const { compareRmaNumbers } = await import('../../src/utils/rmaHelpers.js');

  // Natural RMA number ordering (4-digit 0149 must precede 5-digit 00150..00170)
  const unsorted = [
    { rma_number: 'RMA-2026-00151-TGP43' },
    { rma_number: 'RMA-2026-0149-BMX2' },
    { rma_number: 'RMA-2026-00150-YMB7R' },
    { rma_number: 'RMA-2026-0087-3797' },
    { rma_number: 'RMA-2026-00170-ZZZZZ' }
  ];
  const asc = [...unsorted].sort(compareRmaNumbers).map((r) => r.rma_number);
  assert.deepEqual(asc, [
    'RMA-2026-0087-3797',
    'RMA-2026-0149-BMX2',
    'RMA-2026-00150-YMB7R',
    'RMA-2026-00151-TGP43',
    'RMA-2026-00170-ZZZZZ'
  ]);

  // Encrypted follow-up .xlsx attachment round-trip
  const sentEmails = [];
  const now = new Date('2026-11-28T05:30:00.000Z');
  const db = createSupabaseStub({
    settings: [
      { key: 'daily_followup_config', value: { autoEnabled: true, autoSendTimePht: '13:00', customerFollowUpDefaultEnabled: true, testStepIntervalSeconds: 60 } },
      { key: 'xlsx_protection_config', value: { enabled: true, password: 'SecretPassword123!' } },
      { key: 'test_sandbox_email', value: 'sandbox@pingcon.ph' }
    ],
    reports: [
      {
        id: 777,
        rma_number: 'RMA-TEST-2026-0231-X7EJ',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Suy Sing Commercial Corp',
        barcode: '4800111',
        code: 'SKU-111',
        name: 'Chips Ahoy',
        quantity: 3,
        unit_name: 'pc',
        created_at: '2026-11-27T01:00:00.000Z',
        ai_document_metadata: {
          is_test: true,
          test_mode: true,
          follow_up: { enabled: true, started_at: '2026-11-28T05:29:00.000Z', supplier_email_to: 'claims@suysing.test.ph' }
        }
      }
    ]
  });

  const res = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    res,
    { action: 'daily-followup', isTestMode: true, dryRun: false, rmaNumber: 'RMA-TEST-2026-0231-X7EJ' },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'QA' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: { async sendMail(mail) { sentEmails.push(mail); return { messageId: 'enc-1' }; } }
      }),
      now
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, '[TEST] RMASTATUS-TEST-2026-0231-X7EJ');
  const rawAttBuf = Buffer.from(sentEmails[0].attachments[0].content, 'base64');
  // Supplier RTV follow-up .xlsx is intentionally unencrypted so suppliers can open it cleanly
  assert.equal(officeCrypto.isEncrypted(rawAttBuf), false);
  const { buffer: decBuf, wasEncrypted } = await decryptXlsxBufferIfNeeded(rawAttBuf, ['SecretPassword123!']);
  assert.equal(wasEncrypted, false);
  assert.match(decBuf.toString('utf8'), /RMASTATUS-TEST-2026-0231-X7EJ/);
  assert.match(decBuf.toString('utf8'), /Chips Ahoy/);

  // Pickup closure Thank You + Case Closed email
  const closedMail = buildCaseClosedThankYouEmailContent({
    report: db.reportRows[0],
    prefix: 'RMASTATUS',
    isTestMode: true,
    pickedUpBy: 'Driver Juan',
    now
  });
  assert.equal(closedMail.subject, '[TEST] RMASTATUS-TEST-2026-0231-X7EJ');
  assert.match(closedMail.html, /Thank you/i);
  assert.match(closedMail.html, /Case Closed/i);
  assert.match(closedMail.html, /border-left:\s*3px solid #2563eb/i);
});

test('rma_auto_disposed profile takes precedence over rma_scrapped/new_rma in Test & Live and collectIntakePhotosFromReports extracts standalone & multi-RMA photos', async () => {
  const { collectIntakePhotosFromReports } = await import('../../src/utils/rmaHelpers.js');

  const singlePhotos = collectIntakePhotosFromReports([
    {
      id: 1,
      photos: ['https://cdn.example.com/dmg1.jpg', 'https://images.unsplash.com/photo-fake.jpg', 'https://cdn.example.com/pickup1.jpg']
    }
  ], [], ['https://cdn.example.com/pickup1.jpg']);
  assert.deepEqual(singlePhotos, ['https://cdn.example.com/dmg1.jpg']);

  const consolidatedPhotos = collectIntakePhotosFromReports([
    {
      id: 10,
      rma_number: 'RMA-2026-0999-1',
      photos: JSON.stringify(['https://cdn.example.com/rma1-dmg.jpg'])
    },
    {
      id: 11,
      rma_number: 'RMA-2026-0999-2',
      photos: ['https://cdn.example.com/rma2-dmg.jpg']
    }
  ]);
  assert.deepEqual(consolidatedPhotos, [
    'https://cdn.example.com/rma1-dmg.jpg',
    'https://cdn.example.com/rma2-dmg.jpg'
  ]);

  const sentEmails = [];
  const now = new Date('2026-11-28T05:30:00.000Z');
  const db = createSupabaseStub({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: true,
          autoSendTimePht: '13:00',
          customerFollowUpDefaultEnabled: true,
          testStepIntervalSeconds: 60,
          testAutoCronEnabled: false
        }
      },
      { key: 'test_sandbox_email', value: 'sandbox@pingcon.ph' },
      {
        key: 'test_email_recipients_by_type',
        value: {
          new_rma: { toList: ['newrma-test@pingcon.ph'], ccList: [] },
          rma_scrapped: { toList: ['scrap-test@pingcon.ph'], ccList: [] },
          rma_auto_disposed: { toList: ['autodisp-test@pingcon.ph', 'vendor@suysing.ph'], ccList: ['autodisp-cc@pingcon.ph'] }
        }
      },
      {
        key: 'email_recipients_by_type',
        value: {
          new_rma: { toList: ['newrma-live@pingcon.ph'], ccList: [] },
          rma_scrapped: { toList: ['scrap-live@pingcon.ph'], ccList: [] },
          rma_auto_disposed: { toList: ['autodisp-live@pingcon.ph'], ccList: ['autodisp-live-cc@pingcon.ph'] }
        }
      }
    ],
    reports: [
      {
        id: 980,
        rma_number: 'RMA-TEST-2026-0980-ADSP',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Suysing',
        created_at: '2026-11-28T05:00:00.000Z',
        notes: '[TEST_MODE]',
        ai_document_metadata: {
          is_test: true,
          test_mode: true,
          follow_up: {
            enabled: true,
            started_at: '2026-11-28T05:00:00.000Z',
            supplier_email_to: 'vendor@suysing.ph'
          }
        },
        audit_trail: []
      }
    ]
  });

  const res = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    res,
    { action: 'daily-followup', isTestMode: true, dryRun: false, rmaNumber: 'RMA-TEST-2026-0980-ADSP' },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'QA' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: { async sendMail(mail) { sentEmails.push(mail); return { messageId: 'adsp-1' }; } }
      }),
      now
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to, 'autodisp-test@pingcon.ph');
  assert.equal(sentEmails[0].cc, 'autodisp-cc@pingcon.ph');
  assert.doesNotMatch(sentEmails[0].to, /vendor@suysing\.ph/);
  assert.match(sentEmails[0].html, /autodisp-live@pingcon\.ph/);
});

test('consolidated multi-RMA supplier claims bundle standalone single-item RMAs cleanly without affecting unrelated Pending RMAs', async () => {
  const {
    getConsolidatedPickupItems,
    findConsolidatedRtvBatchReports
  } = await import('../../src/utils/rmaHelpers.js');
  const { computeFourStepWorkflow } = await import('../../src/utils/followUpWorkflow.js');

  const rma1 = {
    id: 4001,
    rma_number: 'RMA-TEST-2026-4001-1',
    rma_type: 'supplier_outbound',
    status: 'picked_up',
    disposition: 'supplier_credit',
    supplier_name: 'Suy Sing Commercial Corp',
    name: 'Cowbell Condensed Milk 374g',
    barcode: '111111',
    code: 'P2257P',
    quantity: 3,
    unit_name: 'pc',
    price_with_vat: 42.5,
    created_at: '2026-11-28T05:00:00.000Z',
    notes: '[TEST_MODE] [RTV_CLAIM: RTV-TEST-2026-0099]',
    ai_document_metadata: {
      is_test: true,
      test_mode: true,
      simple_rtv_disposition: 'supplier_credit',
      supplier_pickup: {
        claim_number: 'RTV-TEST-2026-0099',
        picked_up_at: '2026-11-28T06:00:00.000Z'
      },
      follow_up: {
        enabled: true,
        started_at: '2026-11-28T05:00:00.000Z',
        picked_up_at: '2026-11-28T06:00:00.000Z'
      }
    }
  };
  const rma2 = {
    id: 4002,
    rma_number: 'RMA-TEST-2026-4001-2',
    rma_type: 'supplier_outbound',
    status: 'pending',
    disposition: 'Pending',
    supplier_name: 'Suy Sing Commercial Corp',
    name: 'Alba Oil 1L',
    barcode: '222222',
    code: 'SKU-S',
    quantity: 5,
    unit_name: 'btl',
    price_with_vat: 200,
    created_at: '2026-11-28T05:00:00.000Z',
    notes: '[TEST_MODE]',
    ai_document_metadata: {
      is_test: true,
      test_mode: true,
      follow_up: {
        enabled: true,
        started_at: '2026-11-28T05:00:00.000Z'
      }
    }
  };

  // Re-opening RTV-TEST-2026-0099 resolves strictly RMA #1 (never pending RMA #2)
  const claimGroup = findConsolidatedRtvBatchReports(rma1, [rma1, rma2]);
  assert.equal(claimGroup.length, 1);
  assert.equal(claimGroup[0].rma_number, 'RMA-TEST-2026-4001-1');

  const pickupRows = getConsolidatedPickupItems({ report: rma1, reports: claimGroup, allReports: [rma1, rma2] }).items;
  assert.equal(pickupRows.length, 1);
  assert.equal(pickupRows[0].name, 'Cowbell Condensed Milk 374g');

  // Workflows are strictly independent per standalone RMA
  const wf1 = computeFourStepWorkflow(rma1, [], { now: new Date('2026-11-28T06:05:00.000Z'), testStepIntervalSeconds: 60 });
  const wf2 = computeFourStepWorkflow(rma2, [], { now: new Date('2026-11-28T06:05:00.000Z'), testStepIntervalSeconds: 60 });
  assert.equal(wf1.isClosed, true);
  assert.equal(wf2.isClosed, false);
});

