import test from 'node:test';
import assert from 'node:assert/strict';
import { handleDailyFollowUp } from '../../api/_lib/dailyFollowUpHandler.js';
import { computeFourStepWorkflow } from '../../src/utils/followUpWorkflow.js';
import {
  parseExternalEmailConfig,
  isExternalEmailTypeEnabled,
  DEFAULT_SUPPLIER_EMAIL_TYPES
} from '../../src/utils/externalEmailPolicy.js';

function createEgressTrackingSupabase({ settings = [], reports = [], products = [] } = {}) {
  const settingsRows = settings.map((s) => structuredClone(s));
  const reportRows = reports.map((r) => structuredClone(r));
  const productRows = products.map((p) => structuredClone(p));
  const telemetry = {
    settingsSelectKeys: [],
    rmaReportSelects: [],
    productsQueries: 0,
    settingsUpserts: [],
    reportUpdates: []
  };

  const projectRow = (row, colsStr) => {
    if (!colsStr || colsStr === '*') return structuredClone(row);
    const cols = colsStr.split(',').map((c) => c.trim()).filter(Boolean);
    const out = {};
    for (const c of cols) {
      if (Object.prototype.hasOwnProperty.call(row, c)) {
        out[c] = structuredClone(row[c]);
      }
    }
    return out;
  };

  return {
    telemetry,
    reportRows,
    from(table) {
      if (table === 'rma_settings') {
        return {
          select() {
            return {
              in(_col, keys) {
                telemetry.settingsSelectKeys.push([...keys]);
                return Promise.resolve({
                  data: settingsRows.filter((r) => keys.includes(r.key)).map((r) => structuredClone(r)),
                  error: null
                });
              }
            };
          },
          upsert(row) {
            telemetry.settingsUpserts.push(structuredClone(row));
            const idx = settingsRows.findIndex((s) => s.key === row.key);
            if (idx >= 0) settingsRows[idx] = structuredClone(row);
            else settingsRows.push(structuredClone(row));
            return Promise.resolve({ data: [row], error: null });
          }
        };
      }

      if (table === 'products') {
        return {
          select(cols) {
            telemetry.productsQueries++;
            const run = (list) => Promise.resolve({
              data: list.map((p) => projectRow(p, cols)),
              error: null
            });
            return {
              in(col, vals) {
                return run(productRows.filter((p) => vals.includes(p[col])));
              },
              then(resolve, reject) {
                return run(productRows).then(resolve, reject);
              }
            };
          }
        };
      }

      if (table === 'rma_reports') {
        return {
          select(cols) {
            telemetry.rmaReportSelects.push(String(cols || '*'));
            const chain = {
              not() { return chain; },
              or() { return chain; },
              eq(col, val) {
                const matched = reportRows.filter((r) => r[col] === val).map((r) => projectRow(r, cols));
                return {
                  maybeSingle: () => Promise.resolve({ data: matched[0] || null, error: null }),
                  single: () => Promise.resolve({ data: matched[0] || null, error: null }),
                  then: (res, rej) => Promise.resolve({ data: matched, error: null }).then(res, rej)
                };
              },
              in(col, vals) {
                const matched = reportRows.filter((r) => vals.includes(r[col])).map((r) => projectRow(r, cols));
                return Promise.resolve({ data: matched, error: null });
              },
              order() { return chain; },
              limit() {
                return Promise.resolve({
                  data: reportRows.map((r) => projectRow(r, cols)),
                  error: null
                });
              },
              then(resolve, reject) {
                return Promise.resolve({
                  data: reportRows.map((r) => projectRow(r, cols)),
                  error: null
                }).then(resolve, reject);
              }
            };
            return chain;
          },
          update(updates) {
            telemetry.reportUpdates.push(structuredClone(updates));
            return {
              eq(col, val) {
                const updated = [];
                for (const row of reportRows) {
                  if (row[col] === val) {
                    Object.assign(row, structuredClone(updates));
                    updated.push(structuredClone(row));
                  }
                }
                return {
                  select(cols) {
                    return Promise.resolve({
                      data: updated.map((r) => projectRow(r, cols)),
                      error: null
                    });
                  }
                };
              }
            };
          }
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    }
  };
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
}

test('rma_auto_disposed external supplier toggle defaults to OFF (disabled) for both new and legacy configs', () => {
  assert.equal(DEFAULT_SUPPLIER_EMAIL_TYPES.rma_auto_disposed, false);
  assert.equal(DEFAULT_SUPPLIER_EMAIL_TYPES.supplier_followup, true);

  // Legacy config missing rma_auto_disposed key must still default it to false!
  const legacyCfg = parseExternalEmailConfig({
    supplierExternalEmailsEnabled: true,
    supplierEmailTypes: {
      weekly_supplier_report: true,
      supplier_followup: true,
      pickup_debit_claim: true,
      pickup_replacement: true,
      followup_closed: true,
      supplier_invite: true
    }
  });
  assert.equal(legacyCfg.supplierEmailTypes.rma_auto_disposed, false);
  assert.equal(isExternalEmailTypeEnabled(legacyCfg, 'supplier', 'rma_auto_disposed'), false);

  // Explicit admin opt-in enables it
  const enabledCfg = parseExternalEmailConfig({
    supplierExternalEmailsEnabled: true,
    supplierEmailTypes: { rma_auto_disposed: true }
  });
  assert.equal(enabledCfg.supplierEmailTypes.rma_auto_disposed, true);
  assert.equal(isExternalEmailTypeEnabled(enabledCfg, 'supplier', 'rma_auto_disposed'), true);
});

test('Milestone cadence: Day 0 sends Step 2 ONCE -> Days 1-10 skip with 0 egress -> Day 11 auto-disposes', async () => {
  const start = new Date('2026-12-01T04:00:00.000Z'); // 12:00 PHT
  const baseReport = {
    id: 901,
    rma_number: 'RMA-TEST-2026-0901-MILE',
    rma_type: 'supplier_outbound',
    status: 'pending',
    disposition: 'Pending',
    supplier_name: 'Sandbox Vendor Corp',
    barcode: '4801112223334',
    code: 'SV-01',
    name: 'Test Biscuit Pack',
    quantity: 3,
    unit_name: 'pc',
    photos: ['https://example.com/photo1.jpg'],
    created_at: start.toISOString(),
    audit_trail: [],
    ai_document_metadata: {
      is_test: true,
      test_mode: true,
      follow_up: {
        enabled: true,
        started_at: start.toISOString()
      }
    }
  };

  const db = createEgressTrackingSupabase({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: false,
          autoSendTimePht: '13:00',
          testStepIntervalSeconds: 30,
          testAutoCronEnabled: true
        }
      },
      { key: 'test_sandbox_email', value: 'sandbox@pingconmarketing.com' },
      {
        key: 'test_supplier_directory_store',
        value: [{ supplier_name: 'Sandbox Vendor Corp', email_to: 'vendor-sandbox@testcorp.com' }]
      },
      {
        key: 'test_external_email_delivery_config',
        // Master supplier toggle ON, but rma_auto_disposed omitted -> MUST default to OFF!
        value: { supplierExternalEmailsEnabled: true, supplierEmailTypes: { supplier_followup: true } }
      }
    ],
    reports: [baseReport],
    products: [{ id: 1, barcode: '4801112223334', code: 'SV-01', name: 'Test Biscuit Pack', supplier_name: 'Sandbox Vendor Corp' }]
  });

  const sentMails = [];
  const runTickAt = async (offsetSeconds) => {
    const res = createMockRes();
    await handleDailyFollowUp(
      { method: 'POST', query: {}, body: {} },
      res,
      { action: 'daily-followup', operation: 'run_all', respectSchedule: true },
      {
        supabaseClient: db,
        authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'cron', actor: 'cron' }),
        createSmtpTransport: () => ({
          configured: true,
          smtpUser: 'mailer@pingconmarketing.com',
          transporter: {
            async sendMail(mail) {
              sentMails.push(mail);
              return { messageId: `msg-${sentMails.length}` };
            }
          }
        }),
        now: new Date(start.getTime() + offsetSeconds * 1000)
      }
    );
    return res;
  };

  // 1. Simulated Day 0 (+10s): sends Step 2 email ONCE on the same day submitted (Phase 1 scan omits photos/audit_trail)
  const resDay0 = await runTickAt(10);
  assert.equal(resDay0.body.summary.followUpsSent, 1);
  assert.equal(sentMails.length, 1);
  assert.match(sentMails[0].html, /sent once at the start of Step 2/i);
  assert.ok(db.reportRows[0].ai_document_metadata.follow_up.step2_email_sent_at);
  assert.ok(!db.telemetry.rmaReportSelects[0].includes('photos'), 'Phase 1 scan must NOT select photos');
  assert.ok(!db.telemetry.rmaReportSelects[0].includes('audit_trail'), 'Phase 1 scan must NOT select audit_trail');

  const productsAfterDay0 = db.telemetry.productsQueries;
  const upsertsAfterDay0 = db.telemetry.settingsUpserts.length;

  // 2. Simulated Days 1, 2, 5, 10 (+35s, +65s, +155s, +305s): NEVER sends repeated daily email, 0 products queries, 0 settings upserts!
  for (const sec of [35, 65, 155, 305]) {
    const resMid = await runTickAt(sec);
    assert.equal(resMid.body.summary.followUpsSent, 0);
    assert.equal(resMid.body.summary.autoDisposed, 0);
    assert.equal(resMid.body.skippedItems[0].reason, 'STEP2_ALREADY_SENT');
  }
  assert.equal(sentMails.length, 1, 'Days 1-10 must NOT send repeated daily emails');
  assert.equal(db.telemetry.productsQueries, productsAfterDay0, 'Idle Days 1-10 ticks must NOT query products');
  assert.equal(db.telemetry.settingsUpserts.length, upsertsAfterDay0, 'Idle cron ticks must NOT write rma_settings');

  // 3. Simulated Day 11 (+335s): Auto-Disposes! Since rma_auto_disposed defaults to OFF, supplier is suppressed.
  const resDay11 = await runTickAt(335);
  assert.equal(resDay11.body.summary.autoDisposed, 1);
  assert.equal(sentMails.length, 2);
  assert.equal(resDay11.body.autoDisposed[0].externalSupplierIncluded, false);
  assert.equal(resDay11.body.autoDisposed[0].externalSuppressed, true);
  assert.doesNotMatch(sentMails[1].to, /vendor-sandbox@testcorp\.com/);
  assert.match(sentMails[1].html, /Intended External Recipients \(Not Sent/i);
  assert.match(sentMails[1].html, /10-Day Auto-Dispose \/ Case Closed Notices/i);
});

test('Auto-Dispose delivers to external supplier ONLY when admin explicitly enables rma_auto_disposed (and keeps Live Directory isolated in Test Mode)', async () => {
  const start = new Date('2026-12-01T04:00:00.000Z');
  const db = createEgressTrackingSupabase({
    settings: [
      {
        key: 'daily_followup_config',
        value: { autoEnabled: false, testStepIntervalSeconds: 30, testAutoCronEnabled: true }
      },
      { key: 'test_sandbox_email', value: 'sandbox@pingconmarketing.com' },
      {
        key: 'supplier_directory_store',
        value: [{ supplier_name: 'Sandbox Vendor Corp', email_to: 'real-live-vendor@livecorp.com' }]
      },
      {
        key: 'test_supplier_directory_store',
        value: [{ supplier_name: 'Sandbox Vendor Corp', email_to: 'vendor-sandbox@testcorp.com' }]
      },
      {
        key: 'test_external_email_delivery_config',
        value: {
          supplierExternalEmailsEnabled: true,
          supplierEmailTypes: { rma_auto_disposed: true }
        }
      }
    ],
    reports: [
      {
        id: 902,
        rma_number: 'RMA-TEST-2026-0902-AUTO',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Sandbox Vendor Corp',
        barcode: '4801112223334',
        name: 'Test Item',
        quantity: 1,
        created_at: start.toISOString(),
        audit_trail: [],
        ai_document_metadata: {
          is_test: true,
          test_mode: true,
          follow_up: {
            enabled: true,
            started_at: start.toISOString(),
            step2_email_sent_at: new Date(start.getTime() + 35_000).toISOString(),
            sent_count: 1
          }
        }
      }
    ]
  });

  const sentMails = [];
  const res = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: {} },
    res,
    { action: 'daily-followup', isTestMode: true, operation: 'run_all', respectSchedule: false },
    {
      supabaseClient: db,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa@pingconmarketing.com' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'mailer@pingconmarketing.com',
        transporter: {
          async sendMail(mail) {
            sentMails.push(mail);
            return { messageId: 'msg-auto-ext' };
          }
        }
      }),
      now: new Date(start.getTime() + 335_000)
    }
  );

  assert.equal(res.body.summary.autoDisposed, 1);
  assert.equal(res.body.autoDisposed[0].externalSupplierIncluded, true);
  assert.equal(sentMails.length, 1);
  assert.match(sentMails[0].to, /vendor-sandbox@testcorp\.com/);
  assert.doesNotMatch(sentMails[0].to, /real-live-vendor@livecorp\.com/);
  assert.doesNotMatch(sentMails[0].subject, /Internal Only/i);
  assert.doesNotMatch(sentMails[0].html, /Never Sent to External Suppliers/i);

  // Verify computeFourStepWorkflow marks step2EmailSent properly
  const wf = computeFourStepWorkflow(db.reportRows[0], [], { now: new Date(start.getTime() + 335_000), testStepIntervalSeconds: 30 });
  assert.equal(wf.step2EmailSent, true);
  assert.equal(wf.isAutoDisposed, true);
});

test('Supabase Free-Tier 2-Key Preflight: skipped cron ticks NEVER load Supplier/Customer Directories or rma_reports, and catchUpRequestedAt dispatches same-day Day 0 Step 2', async () => {
  const today0800Pht = new Date('2026-12-21T00:00:00.000Z'); // 08:00 PHT
  const today0730Pht = new Date('2026-12-20T23:30:00.000Z'); // 07:30 PHT (before 08:00 PHT schedule)
  const today1030Pht = new Date('2026-12-21T02:30:00.000Z'); // 10:30 PHT (after 08:00 PHT schedule)

  const db = createEgressTrackingSupabase({
    settings: [
      {
        key: 'daily_followup_config',
        value: {
          autoEnabled: true,
          autoSendTimePht: '08:00',
          testStepIntervalSeconds: 0,
          testAutoCronEnabled: false
        }
      },
      {
        key: 'daily_followup_last_completed_pht_date',
        value: '2026-12-20'
      },
      {
        key: 'supplier_directory_store',
        value: [{ supplier_name: 'Acme Live Supplier', email_to: 'acme@vendor.ph' }]
      },
      {
        key: 'external_email_delivery_config',
        value: { supplierExternalEmailsEnabled: true, supplierEmailTypes: { supplier_followup: true } }
      }
    ],
    reports: [
      {
        id: 950,
        rma_number: 'RMA-2026-00950-CATCH',
        rma_type: 'supplier_outbound',
        status: 'pending',
        supplier_name: 'Acme Live Supplier',
        barcode: '4809998887776',
        code: 'AC-950',
        name: 'Catch-Up Biscuits',
        quantity: 2,
        unit_name: 'pc',
        photos: ['https://example.com/photo-catchup.jpg'],
        created_at: new Date('2026-12-21T02:10:00.000Z').toISOString(), // 10:10 PHT (same day, >3 min ago)
        audit_trail: [],
        ai_document_metadata: {
          follow_up: { enabled: true, started_at: new Date('2026-12-21T02:10:00.000Z').toISOString() }
        }
      }
    ]
  });

  const sentMails = [];
  const makeDeps = (now) => ({
    supabaseClient: db,
    authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'cron', actor: 'cron_job_org' }),
    createSmtpTransport: () => ({
      configured: true,
      smtpUser: 'mailer@pingconmarketing.com',
      transporter: {
        async sendMail(mail) {
          sentMails.push(mail);
          return { messageId: `msg-preflight-${sentMails.length}` };
        }
      }
    }),
    now
  });

  // 1. Before 08:00 PHT -> MUST exit on 2-key preflight ONLY (0 directories, 0 rma_reports, 0 writes)
  const resEarly = createMockRes();
  await handleDailyFollowUp(
    { method: 'GET', query: { respectSchedule: 'true' }, body: {} },
    resEarly,
    null,
    makeDeps(today0730Pht)
  );
  assert.equal(resEarly.body.skipped, true);
  assert.equal(resEarly.body.preflightOnly, true);
  assert.equal(resEarly.body.reason, 'BEFORE_SCHEDULED_TIME');
  assert.equal(db.telemetry.settingsSelectKeys.length, 1);
  assert.deepEqual(db.telemetry.settingsSelectKeys[0], [
    'daily_followup_config',
    'daily_followup_last_completed_pht_date'
  ]);
  assert.equal(db.telemetry.rmaReportSelects.length, 0);
  assert.equal(db.telemetry.settingsUpserts.length, 0);

  // 2. Mark today already completed -> subsequent cron tick MUST also exit on 2-key preflight ONLY
  await db.from('rma_settings').upsert({ key: 'daily_followup_last_completed_pht_date', value: '2026-12-21' });
  db.telemetry.settingsSelectKeys.length = 0;
  db.telemetry.rmaReportSelects.length = 0;

  const resDone = createMockRes();
  await handleDailyFollowUp(
    { method: 'GET', query: { respectSchedule: 'true' }, body: {} },
    resDone,
    null,
    makeDeps(today1030Pht)
  );
  assert.equal(resDone.body.skipped, true);
  assert.equal(resDone.body.preflightOnly, true);
  assert.equal(resDone.body.reason, 'ALREADY_RAN_TODAY');
  assert.equal(db.telemetry.settingsSelectKeys.length, 1);
  assert.deepEqual(db.telemetry.settingsSelectKeys[0], [
    'daily_followup_config',
    'daily_followup_last_completed_pht_date'
  ]);
  assert.equal(db.telemetry.rmaReportSelects.length, 0);

  // 3. New Day 0 Supplier RTV submitted after 08:00 PHT sets catchUpRequestedAt -> next cron tick dispatches Step 2 same-day and clears flag!
  await db.from('rma_settings').upsert({
    key: 'daily_followup_config',
    value: {
      autoEnabled: true,
      autoSendTimePht: '08:00',
      testStepIntervalSeconds: 0,
      testAutoCronEnabled: false,
      catchUpRequestedAt: '2026-12-21T02:11:00.000Z'
    }
  });
  const resCatchUp = createMockRes();
  await handleDailyFollowUp(
    { method: 'GET', query: { respectSchedule: 'true' }, body: {} },
    resCatchUp,
    null,
    makeDeps(today1030Pht)
  );
  assert.equal(resCatchUp.body.skipped, false);
  assert.equal(resCatchUp.body.summary.followUpsSent, 1);
  assert.equal(sentMails.length, 1);
  assert.match(sentMails[0].to, /acme@vendor\.ph/);
  assert.match(sentMails[0].subject, /RMASTATUS-2026-00950-CATCH/);

  // 4. Subsequent tick after catchUpRequestedAt cleared MUST return to 2-key preflight skip!
  db.telemetry.settingsSelectKeys.length = 0;
  db.telemetry.rmaReportSelects.length = 0;
  const resAfterCatchUp = createMockRes();
  await handleDailyFollowUp(
    { method: 'GET', query: { respectSchedule: 'true' }, body: {} },
    resAfterCatchUp,
    null,
    makeDeps(new Date(today1030Pht.getTime() + 15 * 60 * 1000))
  );
  assert.equal(resAfterCatchUp.body.skipped, true);
  assert.equal(resAfterCatchUp.body.preflightOnly, true);
  assert.equal(resAfterCatchUp.body.reason, 'ALREADY_RAN_TODAY');
  assert.equal(db.telemetry.rmaReportSelects.length, 0);
  void today0800Pht;
});
