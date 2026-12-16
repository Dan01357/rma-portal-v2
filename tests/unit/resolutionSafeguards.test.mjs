import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAccountingFormDisposition,
  getEffectiveItemUnitPrice,
  findMissingUnitPriceItems,
  resolveLinkedResolutionPair,
  getResolutionReportKey
} from '../../src/utils/resolutionPriceGuard.js';

test('isAccountingFormDisposition distinguishes accounting forms from Scrap / Restock', () => {
  assert.equal(isAccountingFormDisposition('customer_credit'), true);
  assert.equal(isAccountingFormDisposition('customer_exchange'), true);
  assert.equal(isAccountingFormDisposition('supplier_credit'), true);
  assert.equal(isAccountingFormDisposition('supplier_exchange'), true);
  assert.equal(isAccountingFormDisposition({ needsPickupForm: true, id: 'supplier_credit' }), true);
  assert.equal(isAccountingFormDisposition({ formType: 'debit' }), true);
  assert.equal(isAccountingFormDisposition({ formType: 'replacement' }), true);

  assert.equal(isAccountingFormDisposition('scrap'), false);
  assert.equal(isAccountingFormDisposition('restock_good'), false);
  assert.equal(isAccountingFormDisposition({ needsPickupForm: false, id: 'scrap' }), false);
  assert.equal(isAccountingFormDisposition(''), false);
  assert.equal(isAccountingFormDisposition(null), false);
});

test('findMissingUnitPriceItems detects missing, blank, NaN, negative, and zero prices', () => {
  const catalogProducts = [
    { barcode: '4800001', code: 'SKU-1', name: 'Priced Catalog Item', price: 100, price_with_vat: 112 }
  ];

  const batch = [
    { id: 1, rma_number: 'RMA-2026-0001', barcode: '4800001', name: 'Catalog Fallback Item', quantity: 2, price: 0, price_with_vat: 0 },
    { id: 2, rma_number: 'RMA-2026-0002', barcode: '4800002', name: 'Zero Price Item', quantity: 3, price: 0, price_with_vat: 0 },
    { id: 3, rma_number: 'RMA-2026-0003', barcode: '4800003', name: 'Blank Price Item', quantity: 1, price: '', price_with_vat: null },
    { id: 4, rma_number: 'RMA-2026-0004', barcode: '4800004', name: 'Negative Price Item', quantity: 1, price: -5, price_with_vat: -5.6 },
    { id: 5, rma_number: 'RMA-2026-0005', barcode: '4800005', name: 'Direct Priced Item', quantity: 4, price: 50, price_with_vat: 56 }
  ];

  const missing = findMissingUnitPriceItems(batch, catalogProducts);
  assert.deepEqual(
    missing.map((m) => m.rmaNumber),
    ['RMA-2026-0002', 'RMA-2026-0003', 'RMA-2026-0004']
  );

  // Supplying a valid inline override removes that item from missing list
  const overrideKey = getResolutionReportKey(batch[1]);
  const missingAfterOverride = findMissingUnitPriceItems(batch, catalogProducts, {
    [overrideKey]: { price: '100.00', priceWithVat: '112.00' }
  });
  assert.deepEqual(
    missingAfterOverride.map((m) => m.rmaNumber),
    ['RMA-2026-0003', 'RMA-2026-0004']
  );
});

test('getEffectiveItemUnitPrice derives VAT pair cleanly from Non-VAT or With-VAT overrides', () => {
  const item = { id: 10, rma_number: 'RMA-2026-0010', price: 0, price_with_vat: 0 };
  const fromWithVat = getEffectiveItemUnitPrice(item, [], { price: '', priceWithVat: '224.00' });
  assert.equal(fromWithVat.isValid, true);
  assert.equal(fromWithVat.unitPriceWithVat, 224);
  assert.equal(fromWithVat.unitPriceNonVat, 200);

  const fromZero = getEffectiveItemUnitPrice(item, [], { price: '0', priceWithVat: '0' });
  assert.equal(fromZero.isValid, false);
});

test('resolveLinkedResolutionPair resolves active Customer <-> Supplier pair and enforces Live/Test & non-trashed isolation', () => {
  const customerRow = {
    id: 101,
    rma_number: 'RMA-2026-0042',
    rma_type: 'customer_inbound',
    status: 'under_inspection',
    ai_document_metadata: {
      linked_supplier_rtv: { id: 205, rma_number: 'RMA-2026-0042' }
    }
  };
  const supplierRow = {
    id: 205,
    rma_number: 'RMA-2026-0042',
    rma_type: 'supplier_outbound',
    status: 'pending',
    ai_document_metadata: {
      linked_customer_rma: { id: 101, rma_number: 'RMA-2026-0042' }
    }
  };
  const trashedSupplierRow = {
    ...supplierRow,
    id: 206,
    ai_document_metadata: { ...supplierRow.ai_document_metadata, is_trashed: true }
  };
  const testSupplierRow = {
    ...supplierRow,
    id: 207,
    ai_document_metadata: { ...supplierRow.ai_document_metadata, is_test: true }
  };

  // Live pair resolves cleanly
  const fromCustomer = resolveLinkedResolutionPair(customerRow, [customerRow, supplierRow, trashedSupplierRow, testSupplierRow]);
  assert.equal(fromCustomer.hasLinkedPair, true);
  assert.equal(fromCustomer.sourceStream, 'customer');
  assert.equal(fromCustomer.customerReports[0].id, 101);
  assert.equal(fromCustomer.supplierReports[0].id, 205);

  // Reverse lookup from Supplier RTV resolves Customer Hub row
  const fromSupplier = resolveLinkedResolutionPair(supplierRow, [customerRow, supplierRow]);
  assert.equal(fromSupplier.hasLinkedPair, true);
  assert.equal(fromSupplier.sourceStream, 'supplier');
  assert.equal(fromSupplier.customerReports[0].id, 101);

  // If linked Supplier RTV is trashed or in Test Mode only, hasLinkedPair is false
  const noActiveLink = resolveLinkedResolutionPair(customerRow, [customerRow, trashedSupplierRow, testSupplierRow]);
  assert.equal(noActiveLink.hasLinkedPair, false);
  assert.equal(noActiveLink.supplierReports.length, 0);
});
