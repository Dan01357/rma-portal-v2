import test from 'node:test';
import assert from 'node:assert/strict';

import { formatFourChoiceOutcome, isManuallyScrappedRecord } from '../../src/utils/rmaHelpers.js';
import { buildRmaAuditMatrixDataset, buildRmaAuditMatrixXlsxBytes } from '../../src/utils/exportAuditMatrixXlsx.js';
import { buildRmaMatrixDataset } from '../../src/utils/exportMatrixXlsx.js';
import { buildRmaDailySummaryDataset } from '../../src/utils/exportSummaryXlsx.js';

/**
 * Helper to extract stored ZIP entries from OOXML .xlsx Uint8Array.
 */
function unzipStoredEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = {};
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    entries[name] = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    offset = dataStart + compSize;
  }
  return entries;
}

const CATALOG = [
  { code: 'SKU-001', barcode: '4800010001', name: 'Test Biscuits 100g', price: 100, price_with_vat: 112 }
];

test('Auto-labeled intake scrap stays in Not Returned (J) across Audit Matrix, Overall Matrix, and Daily Summary', () => {
  const autoScrapReport = {
    id: 'r-auto-scrap',
    rma_number: 'RMA-2026-9001',
    rma_type: 'supplier_outbound',
    status: 'under_inspection',
    disposition: 'Scrap / Damaged at Intake',
    supplier_name: 'Mondelez PH',
    code: 'SKU-001',
    barcode: '4800010001',
    name: 'Test Biscuits 100g',
    quantity: 12,
    created_at: '2026-12-10T02:00:00Z',
    ai_document_metadata: {}
  };

  assert.equal(isManuallyScrappedRecord(autoScrapReport), false);
  const outcome = formatFourChoiceOutcome(autoScrapReport);
  assert.notEqual(outcome.choiceKey, 'scrap');

  const audit = buildRmaAuditMatrixDataset({
    reports: [autoScrapReport],
    catalogProducts: CATALOG,
    startDate: '2026-12-01',
    endDate: '2026-12-31'
  });
  assert.equal(audit.rows.length, 1);
  const aRow = audit.rows[0];
  assert.equal(aRow.selfReturnedPcs, 12);
  assert.equal(aRow.selfPickedUpPcs, 0);
  assert.equal(aRow.selfNotReturnedPcs, 12, 'Auto-labeled scrap must count in Not Returned (J)');
  assert.equal(aRow.selfManuallyScrappedPcs, 0, 'Auto-labeled scrap must NOT count in Manually Scrapped (K)');
  assert.equal(aRow.selfRestockedPcs, 0);
  assert.equal(
    aRow.selfReturnedPcs,
    aRow.selfPickedUpPcs + aRow.selfNotReturnedPcs + aRow.selfManuallyScrappedPcs + aRow.selfRestockedPcs
  );

  // Parity: Overall Matrix
  const matrix = buildRmaMatrixDataset({
    reports: [autoScrapReport],
    catalogProducts: CATALOG,
    startDate: '2026-12-01',
    endDate: '2026-12-31'
  });
  assert.equal(matrix.rows[0].notReturnedPcs, 12);
  assert.equal(matrix.rows[0].scrapped, 'No');

  // Parity: Daily Summary
  const summary = buildRmaDailySummaryDataset({
    reports: [autoScrapReport],
    catalogProducts: CATALOG,
    dateYmd: '2026-12-10'
  });
  assert.equal(summary.rows[0].notReturnedPcs, 12);
});

test('Manually assigned scrap (status, workflow_resolution, simple_rtv_disposition) counts in Manually Scrapped (K) and balances H = I + J + K + L', () => {
  const reports = [
    {
      id: 'r-manual-status',
      rma_number: 'RMA-2026-9002',
      rma_type: 'supplier_outbound',
      status: 'scrapped',
      supplier_name: 'Mondelez PH',
      code: 'SKU-001',
      barcode: '4800010001',
      name: 'Test Biscuits 100g',
      quantity: 5,
      created_at: '2026-12-10T03:00:00Z',
      ai_document_metadata: {}
    },
    {
      id: 'r-manual-wf',
      rma_number: 'RMA-2026-9003',
      rma_type: 'supplier_outbound',
      status: 'resolved',
      supplier_name: 'Mondelez PH',
      code: 'SKU-001',
      barcode: '4800010001',
      name: 'Test Biscuits 100g',
      quantity: 4,
      created_at: '2026-12-10T04:00:00Z',
      ai_document_metadata: { workflow_resolution: 'scrapped_no_reorder' }
    },
    {
      id: 'r-manual-simple',
      rma_number: 'RMA-2026-9004',
      rma_type: 'supplier_outbound',
      status: 'under_inspection',
      supplier_name: 'Mondelez PH',
      code: 'SKU-001',
      barcode: '4800010001',
      name: 'Test Biscuits 100g',
      quantity: 3,
      created_at: '2026-12-10T05:00:00Z',
      ai_document_metadata: { simple_rtv_disposition: 'scrap' }
    },
    {
      id: 'r-restocked',
      rma_number: 'RMA-2026-9005',
      rma_type: 'customer_inbound',
      status: 'restocked',
      supplier_name: 'Mondelez PH',
      code: 'SKU-001',
      barcode: '4800010001',
      name: 'Test Biscuits 100g',
      quantity: 6,
      created_at: '2026-12-10T06:00:00Z',
      ai_document_metadata: { workflow_resolution: 'restocked' }
    }
  ];

  assert.equal(isManuallyScrappedRecord(reports[0]), true);
  assert.equal(isManuallyScrappedRecord(reports[1]), true);
  assert.equal(isManuallyScrappedRecord(reports[2]), true);
  assert.equal(isManuallyScrappedRecord(reports[3]), false);

  const audit = buildRmaAuditMatrixDataset({
    reports,
    catalogProducts: CATALOG,
    startDate: '2026-12-01',
    endDate: '2026-12-31'
  });

  assert.equal(audit.selfTotals.returned, 18);
  assert.equal(audit.selfTotals.pickedUp, 0);
  assert.equal(audit.selfTotals.notReturned, 0);
  assert.equal(audit.selfTotals.manuallyScrapped, 12);
  assert.equal(audit.selfTotals.restocked, 6);

  audit.rows.forEach((r) => {
    assert.equal(
      r.selfReturnedPcs,
      r.selfPickedUpPcs + r.selfNotReturnedPcs + r.selfManuallyScrappedPcs + r.selfRestockedPcs,
      `Row ${r.rmaNumber} must satisfy H = I + J + K + L`
    );
  });
});

test('Driver pickup details, consolidated batch inheritance, Row 3 guide, Row 4 headers, Row 5+ live formulas, and zero merged/frozen cells', () => {
  const leadPickedUp = {
    id: 'r-lead',
    rma_number: 'RMA-2026-9100',
    rma_type: 'supplier_outbound',
    status: 'picked_up_by_supplier',
    supplier_name: 'Suy Sing Commercial Corp',
    code: 'SKU-001',
    barcode: '4800010001',
    name: 'Test Biscuits 100g',
    quantity: 10,
    created_at: '2026-12-10T01:00:00Z',
    ai_document_metadata: {
      simple_rtv_disposition: 'supplier_credit',
      supplier_pickup: {
        picked_up_at: '2026-12-11T06:30:00Z', // 14:30 PHT
        driver_name: 'Juan Dela Cruz',
        driver_id_type: 'Driver License',
        driver_license_no: 'N01-23-456789',
        truck_plate: 'ABC-1234',
        claim_number: 'RTV-2026-0042',
        notes: 'Gate 2 handover verified',
        consolidated_rma_numbers: ['RMA-2026-9100', 'RMA-2026-9101']
      }
    }
  };

  const siblingPickedUp = {
    id: 'r-sibling',
    rma_number: 'RMA-2026-9101',
    rma_type: 'supplier_outbound',
    status: 'pending',
    supplier_name: 'Suy Sing Commercial Corp',
    code: 'SKU-001',
    barcode: '4800010001',
    name: 'Test Biscuits 100g',
    quantity: 8,
    created_at: '2026-12-10T02:00:00Z',
    ai_document_metadata: {}
  };

  const testModeLeaker = {
    id: 'r-test',
    rma_number: 'RMA-TEST-9999',
    rma_type: 'supplier_outbound',
    status: 'pending',
    supplier_name: 'Suy Sing Commercial Corp',
    code: 'SKU-001',
    barcode: '4800010001',
    name: 'Test Biscuits 100g',
    quantity: 99,
    created_at: '2026-12-10T03:00:00Z',
    ai_document_metadata: { is_test: true, test_mode: true }
  };

  const { bytes, dataset } = buildRmaAuditMatrixXlsxBytes({
    reports: [leadPickedUp, siblingPickedUp, testModeLeaker],
    catalogProducts: CATALOG,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    isTestMode: false,
    secondPartyCounts: [
      { rmaNumber: 'RMA-2026-9100', returnedPcs: 10, pickedUpPcs: 7, manuallyScrappedPcs: 0, restockedPcs: 0 }
    ]
  });

  // Strict Live vs Test isolation
  assert.equal(dataset.lineCount, 2, 'Test record must be excluded from Live workbook');
  assert.equal(dataset.rows[0].pickedUpByDriver, 'Yes');
  assert.equal(dataset.rows[0].pickupDateTime, '2026-12-11 14:30');
  assert.equal(dataset.rows[0].driverAndPlate, 'Juan Dela Cruz [Driver License: N01-23-456789] (ABC-1234)');
  assert.equal(dataset.rows[0].pickupRefAndNotes, 'RTV-2026-0042 — Gate 2 handover verified');

  // Sibling inherits consolidated pickup metadata
  assert.equal(dataset.rows[1].pickedUpByDriver, 'Yes');
  assert.equal(dataset.rows[1].driverAndPlate, 'Juan Dela Cruz [Driver License: N01-23-456789] (ABC-1234)');
  assert.equal(dataset.rows[1].selfPickedUpPcs, 8);

  // Verify OOXML sheets
  const zip = unzipStoredEntries(bytes);
  const sheet1 = zip['xl/worksheets/sheet1.xml'];
  const sheet2 = zip['xl/worksheets/sheet2.xml'];
  const sheet3 = zip['xl/worksheets/sheet3.xml'];
  assert.ok(sheet1 && sheet2 && sheet3, 'All 3 worksheets must exist');

  for (const [label, xml] of [['Result', sheet1], ['Self', sheet2], ['Second Party', sheet3]]) {
    assert.ok(!xml.includes('<mergeCells'), `${label} must have zero merged cells`);
    assert.ok(!xml.includes('state="frozen"'), `${label} must have zero frozen panes`);
    assert.ok(xml.includes('<row r="3" ht="62"'), `${label} must have Row 3 guide row with ht=62`);
    assert.ok(xml.includes('<row r="4" ht="28"'), `${label} must have Row 4 headers`);
    assert.ok(xml.includes('r="M4"') && xml.includes('Picked Up by Driver?'), `${label} Col M header aligned`);
    assert.ok(xml.includes('r="N4"') && xml.includes('Driver Pickup Date &amp; Time'), `${label} Col N header aligned`);
    assert.ok(xml.includes('r="O4"') && xml.includes('Driver Name, ID &amp; Truck Plate #'), `${label} Col O header aligned`);
    assert.ok(xml.includes('r="P4"') && xml.includes('Pickup Ref / Claim # &amp; Notes'), `${label} Col P header aligned`);
    assert.ok(xml.includes('r="T4"'), `${label} ends cleanly at Col T`);
  }

  // Row 3 guide content on Tab 1 (Result)
  assert.ok(sheet1.includes('FORMULA &amp; SIGN GUIDE'));
  assert.ok(sheet1.includes('H = I + J + K + L'));
  assert.ok(sheet1.includes('(+) Self &gt; 2nd Party | (0) Matched | (-) 2nd Party &gt; Self'));

  // Row 5 & Row 6 live formulas on Tab 1 (Result), and Row 7 TOTAL SUM(H5:H6) .. SUM(T5:T6)
  for (const col of ['H', 'I', 'J', 'K', 'L', 'S', 'T']) {
    assert.ok(
      sheet1.includes(`<c r="${col}5"` ) && sheet1.includes(`<f>Self!${col}5-&apos;Second Party&apos;!${col}5</f>`),
      `Tab 1 ${col}5 must have live subtraction formula`
    );
    assert.ok(
      sheet1.includes(`<c r="${col}7"`) && sheet1.includes(`<f>SUM(${col}5:${col}6)</f>`),
      `Tab 1 ${col}7 footer must SUM(${col}5:${col}6)`
    );
  }
});
