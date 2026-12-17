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

test('Milestone cadence: Day 0 skips -> Day 1 sends Step 2 ONCE -> Days 2-10 skip with 0 egress -> Day 11 auto-disposes', async () => {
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

  // 1. Simulated Day 0 (+10s): skipped, 0 products queries, 0 settings upserts
  const resDay0 = await runTickAt(10);
  assert.equal(resDay0.body.summary.followUpsSent, 0);
  assert.equal(resDay0.body.skippedItems[0].reason, 'WAITING_FOR_SIMULATED_DAY_1');
  assert.equal(db.telemetry.productsQueries, 0);
  assert.equal(db.telemetry.settingsUpserts.length, 0);
  assert.ok(!db.telemetry.rmaReportSelects[0].includes('photos'), 'Phase 1 scan must NOT select photos');
  assert.ok(!db.telemetry.rmaReportSelects[0].includes('audit_trail'), 'Phase 1 scan must NOT select audit_trail');

  // 2. Simulated Day 1 (+35s): sends Step 2 email ONCE
  const resDay1 = await runTickAt(35);
  assert.equal(resDay1.body.summary.followUpsSent, 1);
  assert.equal(sentMails.length, 1);
  assert.match(sentMails[0].html, /sent once at the start of Step 2/i);
  assert.ok(db.reportRows[0].ai_document_metadata.follow_up.step2_email_sent_at);

  const productsAfterDay1 = db.telemetry.productsQueries;
  const upsertsAfterDay1 = db.telemetry.settingsUpserts.length;

  // 3. Simulated Days 2, 5, 10 (+65s, +155s, +305s): NEVER sends daily email, 0 products queries, 0 settings upserts!
  for (const sec of [65, 155, 305]) {
    const resMid = await runTickAt(sec);
    assert.equal(resMid.body.summary.followUpsSent, 0);
    assert.equal(resMid.body.summary.autoDisposed, 0);
    assert.equal(resMid.body.skippedItems[0].reason, 'STEP2_ALREADY_SENT');
  }
  assert.equal(sentMails.length, 1, 'Days 2-10 must NOT send repeated daily emails');
  assert.equal(db.telemetry.productsQueries, productsAfterDay1, 'Idle Days 2-10 ticks must NOT query products');
  assert.equal(db.telemetry.settingsUpserts.length, upsertsAfterDay1, 'Idle cron ticks must NOT write rma_settings');

  // 4. Simulated Day 11 (+335s): Auto-Disposes! Since rma_auto_disposed defaults to OFF, supplier is suppressed.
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
