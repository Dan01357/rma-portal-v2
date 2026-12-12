import assert from 'node:assert/strict';
import {
  resolvePickupFormDescriptor,
  buildPickupFormSignatureBoxes
} from '../src/utils/pickupFormDescriptors.js';
import {
  LEDGER_STATUS_OPTIONS,
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../src/utils/ledgerHelpers.js';
import {
  buildSupplierDebitClaimsXlsxBytes,
  buildSupplierReplacementsXlsxBytes,
  buildCustomerCreditMemosXlsxBytes,
  buildCustomerReplacementsXlsxBytes
} from '../src/utils/exportLedgerXlsx.js';
import { DEFAULT_LEDGER_REPORT_SCHEDULES } from '../api/_lib/ledgerReportEmailHandler.js';
import { isTestRecord } from '../src/utils/rmaHelpers.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running unit-ledger-upgrades.mjs...');

// 1. Supplier Debit Claim Template Guard + Exact Reference Label Only
test('forceStream="supplier" prevents Customer Credit Memo fallback when rma_type is missing', () => {
  const fallbackItem = {
    rma_number: 'RMA-2026-0099-ABCD',
    name: 'Oishi Prawn Crackers 50g'
    // rma_type intentionally missing (mimics claim.items fallback)
  };
  const desc = resolvePickupFormDescriptor({
    primaryReport: fallbackItem,
    forceStream: 'supplier',
    claimNumberOverride: 'RTV-2026-0010-L7P5'
  });
  assert.equal(desc.isCustomerStream, false);
  assert.equal(desc.isReplacementForm, false);
  assert.equal(desc.refLineLabel, 'Credit Memo #: RTV-2026-0010-L7P5');
  assert.equal(desc.formHeaderTitle, 'SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM');
  assert.equal(desc.claimPurposeLabel, 'Return to Supplier for Debit Claim / AP Deduction');
});

test('Supplier Replacement form still renders Replacement Ref # and Replacement title', () => {
  const desc = resolvePickupFormDescriptor({
    primaryReport: {
      rma_number: 'RMA-2026-0100-WXYZ',
      rma_type: 'supplier_outbound',
      ai_document_metadata: {
        supplier_pickup: { disposition: 'supplier_exchange', claim_number: 'RTV-2026-0022-EXCH' }
      }
    },
    forceStream: 'supplier'
  });
  assert.equal(desc.isCustomerStream, false);
  assert.equal(desc.isReplacementForm, true);
  assert.equal(desc.refLineLabel, 'Replacement Ref #: RTV-2026-0022-EXCH');
  assert.equal(desc.formHeaderTitle, 'SUPPLIER REPLACEMENT / EXCHANGE & PICKUP FORM');
});

// 2. Customer Credit Memo & Replacement Signature Blanks Fix
test('Customer signatures separate Finance Head, Warehouse Head, and Customer Rep with zero placeholders', () => {
  const boxes = buildPickupFormSignatureBoxes({
    isCustomerStream: true,
    preparedBy: 'Staff Member',
    preparedDateTime: '2026-12-10 13:30',
    customerSigners: {
      financeHead: 'Analiza B. Benoza',
      warehouseHead: ''
    }
  });
  assert.equal(boxes.length, 3);
  const [fin, wh, recv] = boxes;
  assert.equal(fin.title, 'FINANCE HEAD');
  assert.equal(fin.name, 'Analiza B. Benoza');
  assert.equal(fin.preparedDateTime, '2026-12-10 13:30');

  assert.equal(wh.title, 'WAREHOUSE HEAD');
  assert.equal(wh.name, '');
  assert.equal(wh.footer, 'Warehouse Head Approval');

  assert.equal(recv.title, 'CUSTOMER / STORE REPRESENTATIVE');
  assert.equal(recv.name, '');
  assert.ok(!recv.name.includes('(Customer Signature)'));
  assert.equal(recv.footer, 'Received & Acknowledged');
  assert.equal(recv.subFooter, 'Signature Over Printed Name & Date');
});

// 3. Simplified 3-Status Lifecycle + Optional 0 / 1 / Multiple Deduction SI #(s)
test('3-status lifecycle removes Acknowledged and normalizes legacy values', () => {
  const values = LEDGER_STATUS_OPTIONS.map((o) => o.value);
  assert.deepEqual(values, ['generated', 'settled', 'cancelled']);
  assert.ok(!values.includes('acknowledged'));
  assert.equal(normalizeLedgerStatus('acknowledged'), 'generated');
  assert.equal(normalizeLedgerStatus('issued'), 'generated');
  assert.equal(normalizeLedgerStatus('settled'), 'settled');
  assert.equal(normalizeLedgerStatus('cancelled'), 'cancelled');
});

test('normalizeDeductionSiNumbers supports 0, 1, and multiple comma-separated SI numbers', () => {
  assert.deepEqual(normalizeDeductionSiNumbers([]), []);
  assert.deepEqual(normalizeDeductionSiNumbers(''), []);
  assert.deepEqual(normalizeDeductionSiNumbers('SI-2026-0412'), ['SI-2026-0412']);
  assert.deepEqual(
    normalizeDeductionSiNumbers('SI-2026-0412, SI-2026-0415; si-2026-0412'),
    ['SI-2026-0412', 'SI-2026-0415']
  );
  assert.deepEqual(
    normalizeDeductionSiNumbers(['SI-1001', 'SI-1002, SI-1003']),
    ['SI-1001', 'SI-1002', 'SI-1003']
  );
});

// 4. Strict Live vs. Test Mode Isolation
test('isTestRecord strictly isolates Live vs Test records across prefixes and flags', () => {
  assert.equal(isTestRecord({ claim_number: 'RTV-2026-0001-ABCD', notes: '' }), false);
  assert.equal(isTestRecord({ claim_number: 'RTV-TEST-2026-0001-ABCD', notes: '' }), true);
  assert.equal(isTestRecord({ credit_memo_number: 'CM-TEST-2026-0001-ABCD' }), true);
  assert.equal(isTestRecord({ rma_number: 'RMA-2026-0001-ABCD', notes: '[TEST_MODE] sandbox' }), true);
  assert.equal(isTestRecord({ rma_number: 'RMA-2026-0001-ABCD', is_test: true }), true);
  assert.equal(isTestRecord({ rma_number: 'RMA-2026-0001-ABCD', is_test: false }), false);
});

// 5. All 4 Dedicated .xlsx Ledger Reports & Default-Disabled Auto-Email Schedule Config
function decodeZipUtf8(u8) {
  return new TextDecoder('utf-8', { fatal: false }).decode(u8);
}

test('All 4 .xlsx ledger report builders produce valid OOXML ZIPs with expected columns & SI badges', () => {
  const supDebit = buildSupplierDebitClaimsXlsxBytes([
    {
      claim_number: 'RTV-2026-0011-ABCD',
      created_at: '2026-12-10T05:00:00Z',
      supplier_name: 'Liwayway Marketing',
      items: [{ rma_number: 'RMA-2026-0050-AAAA' }],
      total_quantity: 24,
      total_claim_amount: 1250.5,
      status: 'settled',
      deduction_si_numbers: ['SI-2026-0412', 'SI-2026-0415'],
      generated_by: 'Warehouse Staff'
    }
  ]);
  assert.equal(supDebit.bytes[0], 0x50); // 'P'
  assert.equal(supDebit.bytes[1], 0x4b); // 'K'
  const debitXml = decodeZipUtf8(supDebit.bytes);
  assert.ok(debitXml.includes('Deduction SI #(s)'));
  assert.ok(debitXml.includes('SI-2026-0412, SI-2026-0415'));
  assert.ok(debitXml.includes('Settled'));

  const supRepl = buildSupplierReplacementsXlsxBytes([
    {
      ref_number: 'RTV-2026-0022-REPL',
      created_at: '2026-12-10T05:00:00Z',
      supplier_name: 'Bonita Mills',
      linked_rmas: ['RMA-2026-0051-BBBB'],
      total_quantity: 12,
      total_value: 600,
      status: 'generated',
      deduction_si_numbers: ['DR-2026-0881'],
      prepared_by: 'Logistics'
    }
  ]);
  assert.ok(decodeZipUtf8(supRepl.bytes).includes('Replacement DR/SI #(s)'));
  assert.ok(decodeZipUtf8(supRepl.bytes).includes('DR-2026-0881'));

  const custCm = buildCustomerCreditMemosXlsxBytes([
    {
      credit_memo_number: 'CM-2026-0005-CCCC',
      credit_issued_at: '2026-12-10T05:00:00Z',
      customer_branch: 'Savemore Taguig',
      rma_number: 'RMA-2026-0052-CCCC',
      quantity: 5,
      credit_amount: 450,
      status: 'settled',
      deduction_si_numbers: ['SI-2026-9901'],
      credit_issued_by: 'Analiza B. Benoza'
    }
  ]);
  assert.ok(decodeZipUtf8(custCm.bytes).includes('Customer/Branch'));
  assert.ok(decodeZipUtf8(custCm.bytes).includes('SI-2026-9901'));

  const custRepl = buildCustomerReplacementsXlsxBytes([
    {
      ref_number: 'BUF-2026-0003-DDDD',
      created_at: '2026-12-10T05:00:00Z',
      customer_branch: 'SM Hypermarket',
      linked_rmas: ['RMA-2026-0053-DDDD'],
      total_quantity: 10,
      total_value: 900,
      status: 'generated',
      deduction_si_numbers: ['DR-CUST-101'],
      processed_by: 'Warehouse'
    }
  ]);
  assert.ok(decodeZipUtf8(custRepl.bytes).includes('Handover Ref'));
  assert.ok(decodeZipUtf8(custRepl.bytes).includes('DR-CUST-101'));
});

test('Auto-send ledger email schedules default strictly to enabled: false for all 4 ledgers', () => {
  const keys = Object.keys(DEFAULT_LEDGER_REPORT_SCHEDULES);
  assert.deepEqual(keys.sort(), [
    'customer_credit_memos',
    'customer_replacements',
    'supplier_debit_claims',
    'supplier_replacements'
  ]);
  for (const key of keys) {
    assert.equal(DEFAULT_LEDGER_REPORT_SCHEDULES[key].enabled, false);
  }
});

console.log(`\nAll ${passed} unit-ledger-upgrades assertions passed!`);
