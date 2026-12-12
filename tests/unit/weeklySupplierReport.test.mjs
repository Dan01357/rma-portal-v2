import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
  shouldRunWeeklySupplierReportNow,
  resolveWeeklyReportDateWindow,
  isAutoScrappedReport,
  isManuallyScrappedReport,
  groupSupplierRmasForWeeklyReport,
  buildWeeklySupplierReportEmailContent,
  buildWeeklySupplierReportXlsxAttachment
} from '../../src/utils/weeklySupplierReport.js';

test('enforces default Tuesday 1:00 PM Asia/Manila schedule and idempotency', () => {
  assert.equal(DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG.dayOfWeek, 2); // Tuesday
  assert.equal(DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG.sendTimePht, '13:00');
  assert.equal(DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG.rollingDays, 7);

  // 2026-12-08 is a Tuesday. 05:05 UTC = 13:05 PHT (Asia/Manila)
  const tue1305Pht = new Date('2026-12-08T05:05:00.000Z');
  const tue1250Pht = new Date('2026-12-08T04:50:00.000Z');
  const wed1305Pht = new Date('2026-12-09T05:05:00.000Z');

  assert.equal(
    shouldRunWeeklySupplierReportNow({ config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, nowDate: tue1250Pht }).reason,
    'BEFORE_SCHEDULED_TIME'
  );
  assert.equal(
    shouldRunWeeklySupplierReportNow({ config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, nowDate: wed1305Pht }).reason,
    'WRONG_DAY_OF_WEEK'
  );
  const due = shouldRunWeeklySupplierReportNow({ config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, nowDate: tue1305Pht });
  assert.equal(due.shouldRun, true);
  assert.equal(due.reason, 'SCHEDULE_MATCHED');

  const alreadySent = shouldRunWeeklySupplierReportNow({
    config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
    lastSentPhtDate: '2026-12-08',
    nowDate: tue1305Pht
  });
  assert.equal(alreadySent.shouldRun, false);
  assert.equal(alreadySent.reason, 'ALREADY_SENT_TODAY');
});

test('distinguishes Auto-Scrapped (Section C — Still Held at Warehouse) from Manually Scrapped (Section B — Truly Disposed)', () => {
  const nowDate = new Date('2026-12-12T05:00:00.000Z');
  const reports = [
    {
      id: 'r1',
      rma_number: 'RMA-2026-90001',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Oreo 137g',
      code: 'SKU-OREO',
      barcode: '4800001',
      quantity: 12,
      unit_name: 'pc',
      unit_price: 50,
      status: 'pending',
      reason: 'Damaged Box',
      warehouse_location: 'RTV Rack A',
      created_at: '2026-12-10T02:00:00.000Z',
      ai_document_metadata: { is_test: true }
    },
    {
      id: 'r2',
      rma_number: 'RMA-2026-90002',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Toblerone 100g',
      code: 'SKU-TOB',
      barcode: '4800002',
      quantity: 5,
      unit_name: 'pc',
      unit_price: 120,
      status: 'resolved',
      disposition: '5- Scrap / Dispose',
      warehouse_location: 'Disposal / Scrap Area',
      created_at: '2026-11-28T02:00:00.000Z',
      updated_at: '2026-12-10T05:00:00.000Z',
      ai_document_metadata: {
        is_test: true,
        workflow_resolution: 'scrapped_no_reorder',
        follow_up: {
          auto_disposed_at: '2026-12-10T05:00:00.000Z',
          case_status: 'auto_disposed_after_10_days'
        }
      },
      audit_trail: [{ action: 'AUTO_DISPOSED_AFTER_10_DAYS' }]
    },
    {
      id: 'r3',
      rma_number: 'RMA-2026-90003',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Tang Orange 25g',
      code: 'SKU-TANG',
      barcode: '4800003',
      quantity: 20,
      unit_name: 'pc',
      unit_price: 25,
      status: 'resolved',
      disposition: '5- Scrap / Dispose',
      warehouse_location: 'Disposal / Scrap Area',
      created_at: '2026-12-09T02:00:00.000Z',
      updated_at: '2026-12-11T05:00:00.000Z',
      ai_document_metadata: {
        is_test: true,
        workflow_resolution: 'scrapped_no_reorder',
        resolved_at: '2026-12-11T05:00:00.000Z'
      }
    }
  ];

  assert.equal(isAutoScrappedReport(reports[1]), true);
  assert.equal(isManuallyScrappedReport(reports[1]), false);
  assert.equal(isAutoScrappedReport(reports[2]), false);
  assert.equal(isManuallyScrappedReport(reports[2]), true);

  const dateWindow = resolveWeeklyReportDateWindow({ config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, nowDate });
  const { groups } = groupSupplierRmasForWeeklyReport({
    reports,
    config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
    dateWindow,
    isTestMode: true,
    nowDate
  });

  assert.equal(groups.length, 1);
  const g = groups[0];
  assert.equal(g.supplierName, 'Mondelez');
  assert.equal(g.pendingPickup.length, 1);
  assert.equal(g.completedResolved.length, 1); // Manually scrapped item belongs in Section B
  assert.equal(g.completedResolved[0].rmaNumber, 'RMA-2026-90003');
  assert.ok(g.completedResolved[0].currentStatus.includes('No Longer Available for Pickup'));
  assert.equal(g.autoScrappedHeld.length, 1); // Auto-scrapped item belongs in Section C
  assert.equal(g.autoScrappedHeld[0].rmaNumber, 'RMA-2026-90002');

  const email = buildWeeklySupplierReportEmailContent({
    group: g,
    dateWindow,
    isTestMode: true,
    nowDate,
    attachFilename: 'TEST_Weekly_Supplier_RMA_Report_Mondelez_2026-12-12.xlsx'
  });

  assert.ok(email.subject.startsWith('[TEST] [Weekly RMA Summary] Mondelez'));
  assert.ok(email.html.includes('Section A: Action Required'));
  assert.ok(email.html.includes('Section B: Completed / Resolved RMAs'));
  assert.ok(email.html.includes('Section C: Items Past the 10-Day Pickup Window (Still Held at Warehouse — Available for Pickup)'));
  assert.ok(email.html.includes('these physical units are still safely held at our warehouse'));
  assert.ok(email.html.includes('No Longer Available for Pickup'));

  const xlsx = buildWeeklySupplierReportXlsxAttachment({ group: g, dateWindow, isTestMode: true });
  assert.ok(xlsx.filename.endsWith('.xlsx'));
  assert.ok(xlsx.content.length > 200);
});

test('handleWeeklySupplierReport enforces external suppression & injects Intended External Recipients banner in dryRun and live send', async () => {
  const { handleWeeklySupplierReport } = await import('../../api/_lib/weeklySupplierReportHandler.js');
  const sentMails = [];
  const fakeDb = {
    from(table) {
      if (table === 'rma_settings') {
        return {
          select() {
            return {
              in(_col, keys) {
                const rows = [
                  { key: 'test_external_email_delivery_config', value: { supplierExternalEmailsEnabled: false, customerExternalEmailsEnabled: false } },
                  { key: 'test_supplier_directory_store', value: [{ supplier_name: 'Mondelez', email_to: 'claims@mondelez-vendor.com', email_cc: 'ap@mondelez-vendor.com', email_enabled: true }] },
                  { key: 'test_email_recipients', value: { toList: ['sandbox@pingconmarketing.com'], baseCcList: [] } },
                  { key: 'test_sandbox_email', value: 'sandbox@pingconmarketing.com' }
                ].filter((r) => keys.includes(r.key));
                return Promise.resolve({ data: rows, error: null });
              }
            };
          },
          upsert() {
            return Promise.resolve({ error: null });
          }
        };
      }
      if (table === 'rma_reports') {
        return {
          select() {
            return {
              eq() {
                return {
                  order() {
                    return {
                      limit() {
                        return Promise.resolve({
                          data: [{
                            id: 'r-test-1',
                            rma_number: 'RMA-2026-99001',
                            rma_type: 'supplier_outbound',
                            supplier_name: 'Mondelez',
                            name: 'Oreo 137g',
                            code: 'OREO-137',
                            barcode: '4800999',
                            quantity: 10,
                            unit_name: 'pc',
                            unit_price: 45,
                            status: 'pending',
                            reason: 'Damaged',
                            created_at: '2026-12-11T02:00:00.000Z',
                            ai_document_metadata: { is_test: true }
                          }],
                          error: null
                        });
                      }
                    };
                  }
                };
              }
            };
          }
        };
      }
      return {
        select() {
          return {
            limit() {
              return Promise.resolve({ data: [], error: null });
            }
          };
        }
      };
    }
  };

  let responsePayload = null;
  const fakeRes = {
    status() { return this; },
    json(body) { responsePayload = body; return this; }
  };

  await handleWeeklySupplierReport(
    { query: {}, headers: {} },
    fakeRes,
    { isTestMode: true, dryRun: false, force: true },
    {
      supabaseClient: fakeDb,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa' }),
      nowDate: new Date('2026-12-12T05:00:00.000Z'),
      smtpTransport: {
        configured: true,
        smtpUser: 'finance2@keysysincorporated.com',
        transporter: {
          async sendMail(opts) {
            sentMails.push(opts);
            return { messageId: 'mock-id' };
          }
        }
      }
    }
  );

  assert.equal(responsePayload.success, true);
  assert.equal(responsePayload.emailsSent, 1);
  assert.equal(sentMails.length, 1);
  assert.equal(sentMails[0].to, 'sandbox@pingconmarketing.com');
  assert.equal(String(sentMails[0].to).includes('claims@mondelez-vendor.com'), false);
  assert.equal(String(sentMails[0].cc || '').includes('ap@mondelez-vendor.com'), false);
  assert.ok(sentMails[0].html.includes('Intended External Recipients (Not Sent'));
  assert.ok(sentMails[0].html.includes('claims@mondelez-vendor.com'));
  assert.ok(sentMails[0].html.includes('ap@mondelez-vendor.com'));
  assert.equal(sentMails[0].attachments.length, 1);
  assert.ok(sentMails[0].attachments[0].filename.endsWith('.xlsx'));
});
