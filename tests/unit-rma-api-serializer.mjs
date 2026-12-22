import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeRmaListRows,
  buildFlatRmaItemRecord,
  buildPoItemRecord,
  isTestRecord,
  isTrashedRecord
} from '../api/_lib/rmaApiSerializer.js';

const productByBarcode = new Map([
  ['480001', { barcode: '480001', code: 'SKU-ALPHA', name: 'Alpha Biscuit', supplier_name: 'Mondelez PH', price: 10, price_with_vat: 11.2, pieces_per_case: 12 }],
  ['480002', { barcode: '480002', code: 'SKU-BETA', name: 'Beta Juice', supplier_name: 'Del Monte PH', price: 20, price_with_vat: 22.4, pieces_per_case: 24 }]
]);

test('Single-item RMA serializes 1-to-1 cleanly in flat view with zero batch fields or redundant aliases', () => {
  const rawSingleRow = {
    id: 2550,
    rma_number: 'RMA-TEST-2026-00236-AKSGK',
    rma_type: 'supplier_outbound',
    is_parent: false,
    parent_rma_id: null,
    barcode: '480001',
    code: null,
    name: 'Test Item',
    quantity: 2,
    total_items: 1,
    total_quantity: 2,
    unit_name: 'pc',
    price: 10,
    price_with_vat: 11.2,
    status: 'resolved',
    disposition: '5- Scrap / Dispose',
    store_branch: 'ShouldBeNullForSupplier',
    supplier_name: 'Pending Assignment',
    created_at: '2026-12-01T02:44:00+00:00',
    items: []
  };

  const flatRows = serializeRmaListRows([rawSingleRow], { view: 'flat', productByBarcode });
  assert.equal(flatRows.length, 1);
  const flat = flatRows[0];
  assert.equal(flat.id, 2550);
  assert.equal(flat.rma_number, 'RMA-TEST-2026-00236-AKSGK');
  assert.equal(flat.is_split_child, false);
  assert.equal(flat.sku, 'SKU-ALPHA');
  assert.equal(flat.barcode, '480001');
  assert.equal(flat.quantity, 2);
  assert.equal(flat.price, 10);
  assert.equal(flat.price_with_vat, 11.2);
  // Unassigned supplier_outbound RMAs must stay 'Pending Assignment' (never fall back to catalog supplier_name)
  assert.equal(flat.supplier_name, 'Pending Assignment');
  assert.equal(flat.store_branch, null);
  assert.equal('is_batch' in flat, false);
  assert.equal('is_parent' in flat, false);
  assert.equal('items' in flat, false);
  assert.equal('total_items' in flat, false);
  assert.equal('total_quantity' in flat, false);
  assert.equal('code' in flat, false);
  assert.equal('productName' in flat, false);
});

test('Multiple standalone single-item RMAs (including -B partial qty split) serialize 1-to-1 cleanly without double-counting', () => {
  const parentSplitSource = {
    id: 3001,
    rma_number: 'RMA-2026-00005-ABCDE',
    rma_type: 'customer_inbound',
    parent_rma_id: null,
    barcode: '480001',
    name: 'Alpha Biscuit',
    quantity: 4,
    unit_name: 'pc',
    price: 10,
    price_with_vat: 11.2,
    status: 'resolved',
    disposition: '2- Restock to Inventory',
    store_branch: 'Savemore Taguig',
    created_at: '2026-12-01T05:00:00+00:00'
  };
  const splitChildB = {
    id: 3002,
    rma_number: 'RMA-2026-00005-ABCDE-B',
    rma_type: 'customer_inbound',
    parent_rma_id: 3001,
    barcode: '480001',
    name: 'Alpha Biscuit',
    quantity: 2,
    unit_name: 'pc',
    price: 10,
    price_with_vat: 11.2,
    status: 'pending',
    disposition: 'Pending',
    store_branch: 'Savemore Taguig',
    created_at: '2026-12-01T05:05:00+00:00'
  };
  const separateRma = {
    id: 3003,
    rma_number: 'RMA-2026-0137-UGS9-2',
    rma_type: 'supplier_outbound',
    parent_rma_id: null,
    barcode: '480002',
    name: 'Beta Juice',
    quantity: 6,
    unit_name: 'box',
    price: 20,
    price_with_vat: 22.4,
    status: 'pending',
    disposition: '3- Return to Vendor (RTV)',
    needs_reorder: true,
    created_at: '2026-12-01T05:10:00+00:00'
  };

  const flat = serializeRmaListRows([parentSplitSource, splitChildB, separateRma], {
    view: 'flat',
    productByBarcode,
    queue: 'reorder'
  });

  assert.equal(flat.length, 3);
  assert.deepEqual(flat.map((r) => r.id), [3001, 3002, 3003]);
  assert.deepEqual(flat.map((r) => r.quantity), [4, 2, 6]);
  assert.equal(flat[0].is_split_child, false);
  assert.equal(flat[0].store_branch, 'Savemore Taguig');
  assert.equal(flat[1].is_split_child, true);
  assert.equal(flat[1].parent_rma_id, 3001);
  assert.equal(flat[2].is_split_child, false);
  assert.equal(flat[2].recovery_source, 'vendor_rtv');
  assert.equal(flat[2].needs_reorder, true);
  assert.equal(flat[2].reorder_status, 'pending');
});

test('Direct buildFlatRmaItemRecord preserves distinct price vs price_with_vat', () => {
  const single = {
    id: 5001,
    rma_number: 'RMA-2026-00100-PRICE',
    rma_type: 'customer_inbound',
    barcode: '480001',
    name: 'Alpha Biscuit',
    quantity: 3,
    price: 10,
    price_with_vat: 11.2,
    created_at: '2026-12-01T07:00:00+00:00'
  };
  const flat = buildFlatRmaItemRecord({ childRow: single, productByBarcode });
  assert.equal(flat.price, 10);
  assert.equal(flat.price_with_vat, 11.2);
  assert.equal(flat.is_split_child, false);
  assert.equal('items' in flat, false);
});

test('?view=po_items / ?view=compact emits ultra-lightweight PO-deduction payload for standalone RMAs with zero bloat', () => {
  const liveRow1 = {
    id: 6001,
    rma_number: 'RMA-2026-00601-LIVE',
    rma_type: 'supplier_outbound',
    is_test: false,
    barcode: '480001',
    code: 'SKU-ALPHA-1',
    name: 'Alpha Biscuit',
    quantity: 2,
    unit_name: 'case',
    pieces_per_case: 12,
    price: 120,
    price_with_vat: 134.4,
    supplier_name: 'Alpha Co',
    po_number: 'PO-AAA',
    si_number: 'SI-AAA',
    dr_number: 'DR-AAA',
    batch_lot_number: 'LOT-A1',
    expiry_date: '2027-06-30',
    reason: '1- Damaged Box / Damaged Packaging',
    status: 'picked_up',
    disposition: 'Return to Vendor (RTV)',
    audit_trail: [{ stage: 'CREATED', at: '2026-12-01T00:00:00Z' }],
    ai_document_metadata: {
      supplier_pickup: { picked_up_at: '2026-12-01T09:00:00.000Z' },
      follow_up: { enabled: true, last_sent_day: 2 }
    },
    photos: ['https://example.com/photo1.jpg'],
    notes: 'Internal warehouse note',
    created_at: '2026-12-01T08:00:00.000Z'
  };

  const liveRow2 = {
    id: 6002,
    rma_number: 'RMA-2026-00602-LIVE',
    rma_type: 'supplier_outbound',
    is_test: false,
    barcode: '480002',
    code: 'SKU-BETA-2',
    name: 'Beta Juice',
    quantity: 5,
    unit_name: 'pc',
    price: 25,
    price_with_vat: 28,
    supplier_name: 'Beta Co',
    po_number: 'PO-BBB',
    si_number: 'SI-BBB',
    dr_number: 'DR-BBB',
    expiry_date: '2027-08-15',
    reason: '3- Expired / Near Expiry Date',
    status: 'pending',
    disposition: 'Pending',
    created_at: '2026-12-01T08:15:00.000Z'
  };

  const testRecord = {
    id: 6009,
    rma_number: 'RMA-TEST-2026-00609-SANDBOX',
    rma_type: 'customer_inbound',
    is_test: true,
    barcode: '480001',
    name: 'Test Item',
    quantity: 1,
    created_at: '2026-12-01T08:30:00.000Z'
  };

  const trashedRecord = {
    id: 6010,
    rma_number: 'RMA-2026-00610-TRASH',
    rma_type: 'customer_inbound',
    is_trashed: true,
    barcode: '480002',
    name: 'Trashed Item',
    quantity: 1,
    created_at: '2026-12-01T08:40:00.000Z'
  };

  const flatAll = serializeRmaListRows([liveRow1, liveRow2, testRecord, trashedRecord], { view: 'flat', productByBarcode });
  const liveActive = flatAll.filter((r) => !isTestRecord(r) && !isTrashedRecord(r));
  const poItems = liveActive.map((r) => buildPoItemRecord(r));

  assert.equal(poItems.length, 2);
  assert.equal(poItems[0].rma_number, 'RMA-2026-00601-LIVE');
  assert.equal(poItems[0].hub, 'supplier_outbound');
  assert.equal(poItems[0].po_number, 'PO-AAA');
  assert.equal(poItems[0].si_number, 'SI-AAA');
  assert.equal(poItems[0].dr_number, 'DR-AAA');
  assert.equal(poItems[0].pieces_per_case, 12);
  assert.equal(poItems[0].total_pieces, 24);
  assert.equal(poItems[0].unit_price, 120);
  assert.equal(poItems[0].is_picked_up, true);
  assert.equal(poItems[0].is_restocked, false);
  assert.equal(poItems[0].is_scrapped, false);

  assert.equal(poItems[1].rma_number, 'RMA-2026-00602-LIVE');
  assert.equal(poItems[1].po_number, 'PO-BBB');
  assert.equal(poItems[1].si_number, 'SI-BBB');
  assert.equal(poItems[1].dr_number, 'DR-BBB');
  assert.equal(poItems[1].total_pieces, 5);
  assert.equal(poItems[1].is_picked_up, false);

  // Zero bloat assertions
  assert.equal('audit_trail' in poItems[0], false);
  assert.equal('ai_document_metadata' in poItems[0], false);
  assert.equal('photos' in poItems[0], false);
  assert.equal('follow_up' in poItems[0], false);
  assert.equal('notes' in poItems[0], false);

  // Direct view='compact' alias
  const compactDirect = serializeRmaListRows([liveRow1, liveRow2], { view: 'compact', productByBarcode });
  assert.equal(compactDirect.length, 2);
  assert.equal(compactDirect[0].po_number, 'PO-AAA');
  assert.equal('audit_trail' in compactDirect[0], false);
});
