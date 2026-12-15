import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
  parseWeeklySupplierReportConfig,
  shouldRunWeeklySupplierReportNow,
  resolveWeeklyReportDateWindow,
  isAutoScrappedReport,
  isManuallyScrappedReport,
  mergeSupplierDebitClaimsForReport,
  buildSupplierReplacementsForReport,
  groupSupplierRmasForWeeklyReport,
  buildWeeklySupplierReportEmailContent,
  buildWeeklySupplierReportXlsxBytes,
  buildWeeklySupplierReportXlsxAttachment,
  getWeeklySupplierReportStatusKey,
  getWeeklySupplierReportLogsKey
} from '../../src/utils/weeklySupplierReport.js';

/**
 * Minimal strict ZIP parser (local file headers + central directory + EOCD)
 * to prove generated .xlsx buffers are genuine, uncorrupted OOXML ZIP archives.
 */
function parseStoredZipEntries(bytes) {
  assert.ok(bytes instanceof Uint8Array && bytes.length > 100, 'Expected non-empty Uint8Array ZIP');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint32(0, true), 0x04034b50, 'Missing ZIP local file header signature (PK\\x03\\x04)');

  // Locate EOCD signature from end
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset > 0, 'Missing ZIP End of Central Directory (EOCD) signature');
  const entryCount = dv.getUint16(eocdOffset + 10, true);
  const cdOffset = dv.getUint32(eocdOffset + 16, true);
  assert.ok(entryCount >= 6, `Expected at least 6 OOXML ZIP entries, got ${entryCount}`);

  const decoder = new TextDecoder('utf-8');
  const entries = new Map();
  let pos = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    assert.equal(dv.getUint32(pos, true), 0x02014b50, 'Invalid central directory header signature');
    const compSize = dv.getUint32(pos + 20, true);
    const uncompSize = dv.getUint32(pos + 24, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const extraLen = dv.getUint16(pos + 30, true);
    const commentLen = dv.getUint16(pos + 32, true);
    const localOffset = dv.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

    assert.equal(dv.getUint32(localOffset, true), 0x04034b50, `Invalid local header for ${name}`);
    const localNameLen = dv.getUint16(localOffset + 26, true);
    const localExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const content = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    assert.equal(compSize, uncompSize, `Expected stored ZIP entry for ${name}`);
    assert.notEqual(content, 'undefined', `Corrupt "undefined" payload inside ZIP entry ${name}`);
    entries.set(name, content);

    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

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
  assert.ok(email.html.includes('1. NOT PICKED UP YET'));
  assert.ok(email.html.includes('1B. Past the 10-Day Pickup Window'));
  assert.ok(email.html.includes('2. ALREADY PICKED UP'));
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

test('resolveWeeklyReportDateWindow supports All Time (Start to Finish) from earliest RMA to today', () => {
  const nowDate = new Date('2026-12-15T05:00:00.000Z'); // 1:00 PM PHT
  const win = resolveWeeklyReportDateWindow({
    config: { rangeMode: 'all_time' },
    earliestDateYmd: '2025-02-10',
    nowDate
  });
  assert.equal(win.rangeMode, 'all_time');
  assert.equal(win.startDate, '2025-02-10');
  assert.equal(win.endDate, '2026-12-15');
  assert.ok(win.periodLabel.includes('All Time'));
});

test('groupSupplierRmasForWeeklyReport enforces per-supplier inclusion toggle and per-supplier All Time override', () => {
  const nowDate = new Date('2026-12-15T05:00:00.000Z');
  const reports = [
    {
      id: '1',
      rma_number: 'RMA-2025-001',
      rma_type: 'supplier_outbound',
      supplier_name: 'Alpha Foods',
      name: 'Old Resolved Item',
      status: 'resolved',
      created_at: '2025-03-01T02:00:00.000Z'
    },
    {
      id: '2',
      rma_number: 'RMA-2026-002',
      rma_type: 'supplier_outbound',
      supplier_name: 'Beta Drinks',
      name: 'Recent Open Item',
      status: 'pending',
      created_at: '2026-12-14T02:00:00.000Z'
    }
  ];

  const cfg = parseWeeklySupplierReportConfig({
    rangeMode: 'rolling_days',
    rollingDays: 7,
    supplierOverrides: {
      'alpha foods': { includedInWeekly: true, rangeMode: 'all_time' },
      'beta drinks': { includedInWeekly: false, rangeMode: 'inherit' }
    }
  });

  const res = groupSupplierRmasForWeeklyReport({
    reports,
    config: cfg,
    isTestMode: false,
    nowDate
  });

  assert.equal(res.groups.length, 1);
  assert.equal(res.groups[0].supplierName, 'Alpha Foods');
  assert.equal(res.groups[0].allItems.length, 1);
  assert.equal(res.groups[0].effectiveDateWindow.rangeMode, 'all_time');
  assert.equal(res.groups[0].effectiveDateWindow.startDate, '2025-03-01');
  assert.equal(res.skippedExcludedSupplierCount, 1);

  const single = groupSupplierRmasForWeeklyReport({
    reports,
    config: cfg,
    isTestMode: false,
    targetSupplierName: 'Beta Drinks',
    nowDate
  });
  assert.equal(single.groups.length, 1);
  assert.equal(single.groups[0].supplierName, 'Beta Drinks');
});

test('Live vs Test Mode run telemetry keys are strictly isolated', () => {
  assert.notEqual(getWeeklySupplierReportStatusKey(false), getWeeklySupplierReportStatusKey(true));
  assert.notEqual(getWeeklySupplierReportLogsKey(false), getWeeklySupplierReportLogsKey(true));
});

test('generates genuine, parseable OOXML .xlsx with Non-VAT & 12% VAT prices, claim_number refs, and TOTAL row (fixes ₱0.00, 0 claims, and corrupt ZIP bugs)', async () => {
  const nowDate = new Date('2026-12-15T05:00:00.000Z');
  const catalogProducts = [
    {
      id: 'p-1',
      barcode: '4800111222333',
      code: 'SKU-CAT-01',
      name: 'Catalog Fallback Biscuit 100g x12',
      supplier_name: 'Mondelez',
      price: 100,
      price_with_vat: 112,
      unit_name: 'case'
    }
  ];

  const reports = [
    // 1. Direct rma_reports.price & price_with_vat (open awaiting pickup)
    {
      id: 'rma-1',
      rma_number: 'RMA-2026-10001',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Oreo 137g',
      code: 'SKU-OREO',
      barcode: '4800001',
      quantity: 10,
      unit_name: 'pc',
      price: 50,
      price_with_vat: 56,
      status: 'pending',
      reason: 'Damaged',
      created_at: '2026-12-13T02:00:00.000Z'
    },
    // 2. Zero price on rma_reports -> falls back to catalogProducts (case x12) + linked to Debit Claim in supplier_claims_store
    {
      id: 'rma-2',
      rma_number: 'RMA-2026-10002',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Catalog Fallback Biscuit 100g x12',
      code: 'SKU-CAT-01',
      barcode: '4800111222333',
      quantity: 2,
      unit_name: 'case',
      price: 0,
      price_with_vat: 0,
      status: 'resolved',
      disposition: 'Supplier Debit Claim',
      created_at: '2026-12-12T02:00:00.000Z',
      ai_document_metadata: {
        supplier_pickup: {
          disposition: 'supplier_credit',
          claim_number: 'RTV-2026-0042-ABCD',
          picked_up_at: '2026-12-14T03:00:00.000Z'
        }
      }
    },
    // 3. Zero price on rma_reports & catalog -> falls back to supplier_claims.items price
    {
      id: 'rma-3',
      rma_number: 'RMA-2026-10003',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Claim-Priced Wafer',
      code: 'SKU-WAFER',
      barcode: '480099999',
      quantity: 4,
      unit_name: 'pc',
      price: 0,
      price_with_vat: 0,
      status: 'resolved',
      disposition: 'Supplier Debit Claim',
      created_at: '2026-12-12T04:00:00.000Z'
    },
    // 4. Supplier Replacement synthesized from rma_reports + replacement_ledger_meta_store
    {
      id: 'rma-4',
      rma_number: 'RMA-2026-10004',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      name: 'Tang 25g',
      code: 'SKU-TANG',
      barcode: '480077777',
      quantity: 5,
      unit_name: 'pc',
      price: 20,
      price_with_vat: 22.4,
      status: 'resolved',
      disposition: 'Supplier Replacement',
      created_at: '2026-12-11T04:00:00.000Z',
      ai_document_metadata: {
        supplier_pickup: {
          disposition: 'supplier_exchange',
          claim_number: 'RTV-2026-0099-REPL',
          picked_up_at: '2026-12-13T06:00:00.000Z'
        }
      }
    }
  ];

  const mergedClaims = mergeSupplierDebitClaimsForReport({
    dbClaims: [
      {
        claim_number: 'RTV-2026-0042-ABCD',
        supplier_name: 'Mondelez',
        status: 'settled',
        deduction_si_numbers: ['SI-8801'],
        total_quantity: 24,
        total_claim_amount: 224,
        items: [{ rma_number: 'RMA-2026-10002' }],
        created_at: '2026-12-14T03:00:00.000Z'
      },
      {
        claim_number: 'RTV-2026-VOID-0001',
        supplier_name: 'Mondelez',
        status: 'generated',
        items: [{ rma_number: 'RMA-2026-10001' }]
      }
    ],
    storeClaims: [
      {
        claim_number: 'RTV-2026-0043-WXYZ',
        supplier_name: 'Mondelez',
        status: 'generated',
        total_quantity: 4,
        total_claim_amount: 448,
        items: [{ rma_number: 'RMA-2026-10003', price: 100, price_with_vat: 112 }],
        created_at: '2026-12-14T04:00:00.000Z'
      }
    ],
    voidedClaimNumbers: ['RTV-2026-VOID-0001'],
    rmaReports: reports,
    catalogProducts,
    isTestMode: false
  });

  // Voided claim excluded, both dbClaims & storeClaims merged
  assert.equal(mergedClaims.length, 2);

  const replacements = buildSupplierReplacementsForReport({
    rmaReports: reports,
    replacementMetaMap: {
      'RTV-2026-0099-REPL': {
        status: 'settled',
        deduction_si_numbers: ['DR-5510'],
        updated_at: '2026-12-14T05:00:00.000Z'
      }
    },
    catalogProducts,
    isTestMode: false
  });
  assert.equal(replacements.length, 1);
  assert.equal(replacements[0].ref_number, 'RTV-2026-0099-REPL');
  assert.equal(replacements[0].status, 'settled');

  const dateWindow = resolveWeeklyReportDateWindow({ config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, nowDate });
  const { groups } = groupSupplierRmasForWeeklyReport({
    reports,
    catalogProducts,
    supplierClaims: mergedClaims,
    replacementLedger: replacements,
    config: DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG,
    dateWindow,
    isTestMode: false,
    nowDate
  });

  assert.equal(groups.length, 1);
  const g = groups[0];
  assert.equal(g.debitClaimsCount, 2);
  assert.equal(g.replacementsCount, 1);

  const byRma = new Map(g.allItems.map((it) => [it.rmaNumber, it]));
  // RMA-1: 10 * 50 = 500 Non-VAT, 560 VAT
  assert.equal(byRma.get('RMA-2026-10001').totalValueNonVat, 500);
  assert.equal(byRma.get('RMA-2026-10001').totalValueWithVat, 560);
  // RMA-2: catalog fallback 2 * 100 = 200 Non-VAT, 224 VAT, 24 pcs, linked claim RTV-2026-0042-ABCD (Settled, SI-8801)
  assert.equal(byRma.get('RMA-2026-10002').totalPieces, 24);
  assert.equal(byRma.get('RMA-2026-10002').totalValueWithVat, 224);
  assert.ok(byRma.get('RMA-2026-10002').referenceNumbers.includes('RTV-2026-0042-ABCD'));
  assert.ok(byRma.get('RMA-2026-10002').siNumbers.includes('SI-8801'));
  assert.equal(byRma.get('RMA-2026-10002').claimStatus, 'Settled');
  // RMA-3: claim item price fallback 4 * 112 = 448 VAT, linked claim RTV-2026-0043-WXYZ
  assert.equal(byRma.get('RMA-2026-10003').totalValueWithVat, 448);
  assert.ok(byRma.get('RMA-2026-10003').referenceNumbers.includes('RTV-2026-0043-WXYZ'));
  // RMA-4: replacement RTV-2026-0099-REPL, DR-5510, Settled
  assert.equal(byRma.get('RMA-2026-10004').totalValueWithVat, 112);
  assert.ok(byRma.get('RMA-2026-10004').referenceNumbers.includes('RTV-2026-0099-REPL'));
  assert.ok(byRma.get('RMA-2026-10004').siNumbers.includes('DR-5510'));

  // Verify raw Uint8Array .xlsx bytes AND base64 SMTP attachment round-trip
  const xlsxPkg = buildWeeklySupplierReportXlsxBytes({ group: g, dateWindow, isTestMode: false, nowDate });
  const att = buildWeeklySupplierReportXlsxAttachment({ group: g, dateWindow, isTestMode: false, nowDate });
  const decodedFromBase64 = new Uint8Array(Buffer.from(att.content, 'base64'));
  assert.equal(decodedFromBase64.length, xlsxPkg.bytes.length);

  const entries = parseStoredZipEntries(decodedFromBase64);
  for (const requiredPart of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml'
  ]) {
    assert.ok(entries.has(requiredPart), `Missing required OOXML part: ${requiredPart}`);
    assert.ok(entries.get(requiredPart).startsWith('<?xml version="1.0"'), `Invalid XML header in ${requiredPart}`);
  }

  const sheet1Xml = entries.get('xl/worksheets/sheet1.xml');
  const sheet2Xml = entries.get('xl/worksheets/sheet2.xml');
  assert.ok(sheet1Xml.includes('Unit Price (Non-VAT, PHP)'));
  assert.ok(sheet2Xml.includes('Total Price (w/ 12% VAT, PHP)'));
  assert.ok(sheet2Xml.includes('RTV-2026-0042-ABCD'));
  assert.ok(sheet2Xml.includes('RTV-2026-0043-WXYZ'));
  assert.ok(sheet2Xml.includes('RTV-2026-0099-REPL'));
  assert.ok(sheet2Xml.includes('TOTAL'));

  // Parse the actual .xlsx buffer using ExcelJS to prove Microsoft Excel opens both tabs cleanly
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(decodedFromBase64));
  assert.equal(wb.worksheets.length, 2, 'ExcelJS expected 2 worksheets (Not Picked Up & Already Picked Up)');
  assert.equal(wb.worksheets[0].name, 'Not Picked Up');
  assert.equal(wb.worksheets[1].name, 'Already Picked Up');

  const rowsByRma = new Map();
  let combinedTotalNonVat = 0;
  let combinedTotalVat = 0;

  for (const ws of wb.worksheets) {
    let headerRowIdx = -1;
    let headers = [];
    for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
      const vals = ws.getRow(r).values.slice(1).map((v) => String(v ?? '').trim());
      if (vals[0] === 'SN' && vals.includes('RMA #')) {
        headerRowIdx = r;
        headers = vals;
        break;
      }
    }
    assert.ok(headerRowIdx >= 1, `Could not find SN header row in worksheet ${ws.name}`);
    assert.equal(headers[0], 'SN', `Column A must be SN in worksheet ${ws.name}`);
    assert.ok(headers.includes('Expiration Date'), `Missing Expiration Date in ${ws.name}`);
    assert.ok(headers.includes('Price Status'), `Missing Price Status in ${ws.name}`);
    if (ws.name === 'Already Picked Up') {
      assert.ok(headers.includes('Driver Name'), 'Missing Driver Name in Already Picked Up tab');
      assert.ok(headers.includes('Pickup Date & Time'), 'Missing Pickup Date & Time in Already Picked Up tab');
      assert.ok(headers.includes('Reference / Claim #'), 'Missing Reference / Claim # in Already Picked Up tab');
    }

    const colIdx = (name) => headers.indexOf(name) + 1;
    let seqExpected = 1;
    for (let r = headerRowIdx + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const rmaVal = String(row.getCell(colIdx('RMA #')).value ?? '').trim();
      const colBVal = String(row.getCell(2).value ?? '').trim();
      if (rmaVal.startsWith('RMA-')) {
        assert.equal(Number(row.getCell(1).value), seqExpected, `Expected sequential SN=${seqExpected} in ${ws.name}`);
        seqExpected += 1;
        rowsByRma.set(rmaVal, {
          sheet: ws.name,
          unitNonVat: Number(row.getCell(colIdx('Unit Price (Non-VAT, PHP)')).value),
          unitVat: Number(row.getCell(colIdx('Unit Price (w/ 12% VAT, PHP)')).value),
          totalNonVat: Number(row.getCell(colIdx('Total Price (Non-VAT, PHP)')).value),
          totalVat: Number(row.getCell(colIdx('Total Price (w/ 12% VAT, PHP)')).value),
          ref: headers.includes('Reference / Claim #') ? String(row.getCell(colIdx('Reference / Claim #')).value ?? '').trim() : '',
          siDr: headers.includes('SI / DR #(s)') ? String(row.getCell(colIdx('SI / DR #(s)')).value ?? '').trim() : ''
        });
      } else if (colBVal === 'TOTAL') {
        combinedTotalNonVat += Number(row.getCell(colIdx('Total Price (Non-VAT, PHP)')).value) || 0;
        combinedTotalVat += Number(row.getCell(colIdx('Total Price (w/ 12% VAT, PHP)')).value) || 0;
      }
    }
  }

  assert.equal(rowsByRma.size, 4, 'Expected all 4 RMAs across the 2 ExcelJS worksheets');
  assert.equal(rowsByRma.get('RMA-2026-10001').sheet, 'Not Picked Up');
  assert.equal(rowsByRma.get('RMA-2026-10001').totalNonVat, 500);
  assert.equal(rowsByRma.get('RMA-2026-10001').totalVat, 560);
  assert.equal(rowsByRma.get('RMA-2026-10002').sheet, 'Already Picked Up');
  assert.equal(rowsByRma.get('RMA-2026-10002').totalVat, 224);
  assert.ok(rowsByRma.get('RMA-2026-10002').ref.includes('RTV-2026-0042-ABCD'));
  assert.equal(rowsByRma.get('RMA-2026-10003').sheet, 'Already Picked Up');
  assert.equal(rowsByRma.get('RMA-2026-10003').totalVat, 448);
  assert.ok(rowsByRma.get('RMA-2026-10003').ref.includes('RTV-2026-0043-WXYZ'));
  assert.equal(rowsByRma.get('RMA-2026-10004').sheet, 'Already Picked Up');
  assert.equal(rowsByRma.get('RMA-2026-10004').totalVat, 112);
  assert.ok(rowsByRma.get('RMA-2026-10004').ref.includes('RTV-2026-0099-REPL'));
  assert.equal(combinedTotalNonVat, 1200);
  assert.equal(combinedTotalVat, 1344);
});

test('handleWeeklySupplierReport persists today PHT (not custom dateWindow.endDate) for cron idempotency and rejects invalid custom date ranges', async () => {
  const { handleWeeklySupplierReport } = await import('../../api/_lib/weeklySupplierReportHandler.js');
  const upserts = [];
  const fakeDb = {
    from(table) {
      if (table === 'rma_settings') {
        return {
          select() {
            return {
              in(_col, keys) {
                const rows = [
                  {
                    key: 'weekly_supplier_report_config',
                    value: {
                      enabled: true,
                      dayOfWeek: 2,
                      sendTimePht: '13:00',
                      rangeMode: 'custom',
                      customStartDate: '2026-11-01',
                      customEndDate: '2026-11-30'
                    }
                  },
                  { key: 'external_email_delivery_config', value: { supplierExternalEmailsEnabled: false } },
                  { key: 'email_recipients', value: { toList: ['ops@pingconmarketing.com'], baseCcList: [] } }
                ].filter((r) => keys.includes(r.key));
                return Promise.resolve({ data: rows, error: null });
              }
            };
          },
          upsert(row) {
            upserts.push(row);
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
                            id: 'r-live-1',
                            rma_number: 'RMA-2026-50001',
                            rma_type: 'supplier_outbound',
                            supplier_name: 'Mondelez',
                            name: 'Oreo',
                            code: 'OREO',
                            barcode: '48001',
                            quantity: 2,
                            unit_name: 'pc',
                            price: 50,
                            price_with_vat: 56,
                            status: 'pending',
                            created_at: '2026-11-15T02:00:00.000Z'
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
          return { limit() { return Promise.resolve({ data: [], error: null }); } };
        }
      };
    }
  };

  // 1. Invalid custom override returns 400
  let invalidStatus = 0;
  let invalidBody = null;
  await handleWeeklySupplierReport(
    { query: {}, headers: {} },
    { status(s) { invalidStatus = s; return this; }, json(b) { invalidBody = b; return this; } },
    { isTestMode: false, dryRun: true, force: true, startDate: '2026-12-20', endDate: '2026-12-01' },
    {
      supabaseClient: fakeDb,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa' }),
      nowDate: new Date('2026-12-15T05:05:00.000Z')
    }
  );
  assert.equal(invalidStatus, 400);
  assert.equal(invalidBody.error, 'INVALID_DATE_RANGE');

  // 2. Scheduled run on Tuesday 2026-12-15 13:05 PHT with custom Nov range persists '2026-12-15' (today PHT), NOT '2026-11-30'
  let runBody = null;
  await handleWeeklySupplierReport(
    { query: {}, headers: {} },
    { status() { return this; }, json(b) { runBody = b; return this; } },
    { isTestMode: false, dryRun: false, respectSchedule: true, force: false },
    {
      supabaseClient: fakeDb,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'cron', actor: 'cron' }),
      nowDate: new Date('2026-12-15T05:05:00.000Z'), // Tuesday 13:05 PHT
      smtpTransport: {
        configured: true,
        smtpUser: 'finance2@keysysincorporated.com',
        transporter: { async sendMail() { return { messageId: 'ok' }; } }
      }
    }
  );
  assert.equal(runBody.success, true);
  assert.equal(runBody.emailsSent, 1);
  const lastSentUpsert = upserts.find((u) => u.key === 'weekly_supplier_report_last_sent_pht_date');
  assert.ok(lastSentUpsert, 'Expected lastSentKey upsert on scheduled run');
  assert.equal(lastSentUpsert.value, '2026-12-15');
});


test('classifies picked-up Debit Claims under Already Picked Up (even when report.status is picked_up/pending), ignores raw intake scrap disposition, handles late pickup of auto-scrapped items, and flags Missing Prices (₱0.00)', async () => {
  const nowDate = new Date('2026-12-15T05:00:00.000Z');
  const catalogProducts = [
    { barcode: '4800111', code: 'sku-case-match', name: 'CDO Karne Norte 150g', price: 24.69, price_with_vat: 27.65 }
  ];
  const reports = [
    // 1. Picked-up Debit Claim where report.status is still 'picked_up' (previously misclassified as Waiting for Pickup!)
    {
      id: 'dc-1',
      rma_number: 'RMA-2026-88001',
      rma_type: 'supplier_outbound',
      supplier_name: 'Suy Sing Commercial Corp',
      name: 'CDO Karne Norte 150g',
      code: 'SKU-CASE-MATCH', // Different case from catalog to test case-insensitive lookup!
      barcode: '',
      quantity: 2,
      unit_name: 'pc',
      expiry_date: '2027-03-15',
      status: 'picked_up',
      reason: '2- Crushed / Dented Can',
      created_at: '2026-12-10T02:00:00.000Z',
      ai_document_metadata: {
        is_test: true,
        supplier_pickup: {
          disposition: 'supplier_credit',
          claim_number: 'RTV-2026-8801',
          driver_name: 'Juan Dela Cruz',
          truck_plate: 'ABC-1234',
          picked_up_at: '2026-12-12T06:30:00.000Z'
        }
      }
    },
    // 2. Open RMA with raw intake disposition '5- Scrap / Dispose' (MUST stay Not Picked Up, NOT Manually Scrapped!)
    {
      id: 'open-intake-scrap',
      rma_number: 'RMA-2026-88002',
      rma_type: 'supplier_outbound',
      supplier_name: 'Suy Sing Commercial Corp',
      name: 'Unpriced Sample Noodle Pack',
      code: 'SKU-UNPRICED',
      barcode: '480099999',
      quantity: 5,
      unit_name: 'pc',
      expiry_date: '2026-12-30',
      price: 0,
      price_with_vat: 0,
      status: 'pending',
      disposition: '5- Scrap / Dispose', // Raw intake suggestion only!
      reason: 'Leaking',
      created_at: '2026-12-14T02:00:00.000Z',
      ai_document_metadata: { is_test: true }
    },
    // 3. Previously auto-scrapped item that was LATER picked up by supplier driver (MUST move to Already Picked Up!)
    {
      id: 'late-pickup-1',
      rma_number: 'RMA-2026-88003',
      rma_type: 'supplier_outbound',
      supplier_name: 'Suy Sing Commercial Corp',
      name: 'Century Tuna 155g',
      code: 'SKU-TUNA',
      barcode: '4800222',
      quantity: 3,
      unit_name: 'pc',
      price: 40,
      price_with_vat: 44.8,
      expiry_date: '2027-01-20',
      status: 'resolved',
      created_at: '2026-11-25T02:00:00.000Z',
      ai_document_metadata: {
        is_test: true,
        follow_up: {
          auto_disposed_at: '2026-12-06T05:00:00.000Z',
          case_status: 'auto_disposed_after_10_days'
        },
        supplier_pickup: {
          disposition: 'supplier_exchange',
          claim_number: 'RTV-2026-8803',
          driver_name: 'Pedro Santos',
          truck_plate: 'XYZ-999',
          picked_up_at: '2026-12-13T04:00:00.000Z'
        }
      }
    }
  ];

  const supplierClaims = mergeSupplierDebitClaimsForReport({ rmaReports: reports, catalogProducts, isTestMode: true });
  const replacementLedger = buildSupplierReplacementsForReport({ rmaReports: reports, catalogProducts, isTestMode: true });
  const dateWindow = resolveWeeklyReportDateWindow({
    config: { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, rangeMode: 'all_time' },
    nowDate
  });
  const { groups } = groupSupplierRmasForWeeklyReport({
    reports,
    catalogProducts,
    supplierClaims,
    replacementLedger,
    config: { ...DEFAULT_WEEKLY_SUPPLIER_REPORT_CONFIG, rangeMode: 'all_time' },
    dateWindow,
    isTestMode: true,
    nowDate
  });

  assert.equal(groups.length, 1);
  const g = groups[0];
  assert.equal(g.notPickedUp.length, 1, 'Only raw-intake open item should be in Not Picked Up');
  assert.equal(g.notPickedUp[0].rmaNumber, 'RMA-2026-88002');
  assert.equal(g.notPickedUp[0].isUnpriced, true);
  assert.equal(g.notPickedUp[0].expiryDate, '2026-12-30');

  assert.equal(g.alreadyPickedUp.length, 2, 'Picked-up Debit Claim & late-pickup Replacement must both be in Already Picked Up');
  const dcRow = g.alreadyPickedUp.find((r) => r.rmaNumber === 'RMA-2026-88001');
  assert.ok(dcRow);
  assert.equal(dcRow.currentStatus, 'Debit Claim');
  assert.equal(dcRow.unitPriceWithVat, 27.65, 'Case-insensitive SKU catalog lookup should resolve price');
  assert.equal(dcRow.driverDisplay, 'Juan Dela Cruz (ABC-1234)');
  assert.equal(dcRow.expiryDate, '2027-03-15');
  assert.ok(dcRow.pickupDateTime.startsWith('2026-12-12'));

  assert.equal(g.unpricedCount, 1);

  const email = buildWeeklySupplierReportEmailContent({ group: g, dateWindow, isTestMode: true, nowDate });
  assert.ok(email.html.includes('Price Notice:'), 'HTML email should include Missing Price warning banner');
  assert.ok(email.html.includes('Price Pending (₱0.00)'), 'HTML email should include row-level Missing Price badge');
  assert.ok(email.html.includes('Juan Dela Cruz (ABC-1234)'), 'HTML email should show dedicated Driver Name');
  assert.ok(email.html.includes('2027-03-15'), 'HTML email should show Expiration Date');

  const xlsxPkg = buildWeeklySupplierReportXlsxBytes({ group: g, dateWindow, isTestMode: true, nowDate });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(xlsxPkg.bytes));
  const wsNotPicked = wb.getWorksheet('Not Picked Up');
  const wsPicked = wb.getWorksheet('Already Picked Up');
  assert.ok(wsNotPicked && wsPicked);
  assert.ok(String(wsNotPicked.getRow(2).getCell(1).value).includes('WARNING: 1 unpriced item(s)'));
  assert.equal(wsNotPicked.getRow(4).getCell(1).value, 1); // SN = 1
  assert.equal(wsNotPicked.getRow(4).getCell(6).value, '2026-12-30'); // Expiration Date
  assert.equal(wsNotPicked.getRow(4).getCell(16).value, 'MISSING PRICE (₱0.00)'); // Price Status

  assert.equal(wsPicked.getRow(4).getCell(1).value, 1); // SN = 1
  assert.equal(wsPicked.getRow(5).getCell(1).value, 2); // SN = 2
  assert.equal(wsPicked.getRow(4).getCell(6).value, 'Juan Dela Cruz (ABC-1234)'); // Driver Name
  assert.equal(wsPicked.getRow(4).getCell(11).value, '2027-03-15'); // Expiration Date
});
