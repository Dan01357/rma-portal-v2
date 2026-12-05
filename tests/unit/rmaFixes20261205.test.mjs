import test from 'node:test';
import assert from 'node:assert/strict';
import { isMissingBarcodeReport, isUnlabeledBarcode } from '../../src/utils/rmaHelpers.js';
import { buildRmaAlertXlsxBytes } from '../../src/utils/rmaAlertXlsx.js';

test('isMissingBarcodeReport clears Missing Barcode once a real barcode is saved even if legacy is_unlabeled is true', () => {
  assert.equal(isUnlabeledBarcode('NO-LABEL-2026-ABCD'), true);
  assert.equal(
    isMissingBarcodeReport({ barcode: 'NO-LABEL-2026-ABCD', ai_document_metadata: { is_unlabeled: true } }),
    true
  );
  assert.equal(
    isMissingBarcodeReport({ barcode: '', ai_document_metadata: { is_unlabeled: true } }),
    true
  );
  assert.equal(
    isMissingBarcodeReport({ barcode: '4800016644801', ai_document_metadata: { is_unlabeled: true } }),
    false
  );
  assert.equal(
    isMissingBarcodeReport({ barcode: '4800016644801', ai_document_metadata: { is_unlabeled: false } }),
    false
  );
});

test('buildRmaAlertXlsxBytes embeds hidden SupplierDirectory sheet, non-blocking dropdown, and VLOOKUP formulas', () => {
  const bytes = buildRmaAlertXlsxBytes(
    {
      rma_number: 'RMA-TEST-2026-00101-ABCDE',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez',
      barcode: '4800016644801',
      name: 'Oreo Cookies',
      quantity: 5,
      price: 100,
      is_test: true
    },
    {
      subject: '[TEST] [RMA Alert] RMA-TEST-2026-00101-ABCDE',
      supplierDirectory: [
        {
          supplier_name: 'Mondelez',
          email_to: 'claims@mondelez.ph, returns@mondelez.ph',
          email_cc: 'cc1@mondelez.ph, cc2@mondelez.ph'
        },
        {
          supplier_name: 'Universal Robina Corporation (URC)',
          email_to: 'rtv@urc.com.ph',
          email_cc: 'finance@urc.com.ph'
        }
      ]
    }
  );

  const rawText = Buffer.from(bytes).toString('utf8');
  assert.ok(rawText.includes('name="SupplierDirectory"'), 'Workbook should include SupplierDirectory sheet');
  assert.ok(rawText.includes('state="hidden"'), 'SupplierDirectory sheet should be hidden');
  assert.ok(rawText.includes('<dataValidations count="1">'), 'Main sheet should include Data Validation dropdown');
  assert.ok(rawText.includes('SupplierDirectory!$A$2:$A$3'), 'Dropdown should reference SupplierDirectory names');
  assert.ok(rawText.includes('showErrorMessage="0"'), 'Dropdown should allow manual typing without blocking');
  assert.ok(rawText.includes('VLOOKUP('), 'Supplier Email To/CC cells should include VLOOKUP formula');
  assert.ok(rawText.includes('claims@mondelez.ph, returns@mondelez.ph'), 'Hidden directory sheet should store multiple To recipients');
  assert.ok(rawText.includes('cc1@mondelez.ph, cc2@mondelez.ph'), 'Hidden directory sheet should store multiple CC recipients');
});
