import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeRmaListRows,
  buildFlatRmaItemRecord,
  buildGroupedRmaTicketRecord
} from '../api/_lib/rmaApiSerializer.js';

const productByBarcode = new Map([
  ['480001', { barcode: '480001', code: 'SKU-ALPHA', name: 'Alpha Biscuit', supplier_name: 'Mondelez PH', price: 10, price_with_vat: 11.2 }],
  ['480002', { barcode: '480002', code: 'SKU-BETA', name: 'Beta Juice', supplier_name: 'Del Monte PH', price: 20, price_with_vat: 22.4 }]
]);

test('Single-item RMA serializes without redundant items[] wrapper in flat view and without duplicate top-level item fields in grouped view', () => {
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
    items: [
      {
        barcode: '480001',
        name: 'Test Item',
        productName: 'Test Item',
        quantity: 2,
        unit: 'pc',
        unit_name: 'pc',
        price: 10,
        price_with_vat: 11.2,
        expiry_date: '2026-12-01'
      }
    ]
  };

  // Flat view (default): single non-redundant object with NO items[], NO total_items/total_quantity, NO productName/unit/code aliases
  const flatRows = serializeRmaListRows([rawSingleRow], { view: 'flat', productByBarcode });
  assert.equal(flatRows.length, 1);
  const flat = flatRows[0];
  assert.equal(flat.id, 2550);
  assert.equal(flat.is_batch, false);
  assert.equal(flat.sku, 'SKU-ALPHA');
  assert.equal(flat.barcode, '480001');
  assert.equal(flat.quantity, 2);
  assert.equal(flat.price, 10);
  assert.equal(flat.price_with_vat, 11.2);
  assert.equal(flat.store_branch, null);
  assert.equal('items' in flat, false);
  assert.equal('total_items' in flat, false);
  assert.equal('total_quantity' in flat, false);
  assert.equal('code' in flat, false);
  assert.equal('productName' in flat, false);

  // Grouped view: clean ticket header + items[0], NO single-item barcode/sku/quantity at top level
  const groupedRows = serializeRmaListRows([rawSingleRow], { view: 'grouped', productByBarcode });
  assert.equal(groupedRows.length, 1);
  const grouped = groupedRows[0];
  assert.equal(grouped.total_items, 1);
  assert.equal(grouped.total_quantity, 2);
  assert.equal(grouped.total_price, 20);
  assert.equal(grouped.total_price_with_vat, 22.4);
  assert.equal('barcode' in grouped, false);
  assert.equal('sku' in grouped, false);
  assert.equal('quantity' in grouped, false);
  assert.equal(grouped.items.length, 1);
  assert.equal(grouped.items[0].line_number, 1);
  assert.equal(grouped.items[0].sku, 'SKU-ALPHA');
  assert.equal('productName' in grouped.items[0], false);
  assert.equal('unit' in grouped.items[0], false);
});

test('Multi-item Batch RMA unpacks cleanly without parent barcode/total_* leakage and disambiguates duplicate barcodes by child row', () => {
  const parentRow = {
    id: 3000,
    rma_number: 'RMA-2026-00005-BATCH',
    rma_type: 'customer_inbound',
    is_parent: true,
    parent_rma_id: null,
    barcode: 'RMA-2026-00005-BATCH',
    code: null,
    name: 'Batch Return Manifest (3 items)',
    quantity: 12,
    total_items: 3,
    total_quantity: 12,
    price: 180,
    price_with_vat: 201.6,
    unit_name: 'mixed',
    supplier_name: 'Mixed Suppliers',
    store_branch: 'Savemore Taguig',
    created_at: '2026-12-01T05:00:00+00:00',
    items: [
      { barcode: '480001', name: 'Alpha Biscuit', quantity: 2, unit_name: 'pc', price: 10, price_with_vat: 11.2, expiry_date: '2026-11-01' },
      { barcode: '480001', name: 'Alpha Biscuit', quantity: 4, unit_name: 'pc', price: 10, price_with_vat: 11.2, expiry_date: '2027-01-01' },
      { barcode: '480002', name: 'Beta Juice', quantity: 6, unit_name: 'box', price: 20, price_with_vat: 22.4, expiry_date: '2027-03-01' }
    ]
  };
  const child1 = { id: 3001, parent_rma_id: 3000, is_parent: false, rma_number: 'RMA-2026-00005-BATCH', barcode: '480001', name: 'Alpha Biscuit', quantity: 2, status: 'resolved', warehouse_location: 'Good Stock Area', created_at: '2026-12-01T05:00:00+00:00' };
  const child2 = { id: 3002, parent_rma_id: 3000, is_parent: false, rma_number: 'RMA-2026-00005-BATCH', barcode: '480001', name: 'Alpha Biscuit', quantity: 4, status: 'pending', warehouse_location: 'Receiving Area', created_at: '2026-12-01T05:00:00+00:00' };
  const child3 = { id: 3003, parent_rma_id: 3000, is_parent: false, rma_number: 'RMA-2026-00005-BATCH', barcode: '480002', name: 'Beta Juice', quantity: 6, status: 'pending', warehouse_location: 'Receiving Area', created_at: '2026-12-01T05:00:00+00:00' };

  const allRows = [parentRow, child1, child2, child3];

  // Flat view unpacks strictly 3 distinct child rows (no parent row, no duplicates, distinct IDs 3001, 3002, 3003!)
  const flat = serializeRmaListRows(allRows, { view: 'flat', productByBarcode });
  assert.equal(flat.length, 3);
  assert.deepEqual(flat.map((r) => r.id), [3001, 3002, 3003]);
  assert.deepEqual(flat.map((r) => r.quantity), [2, 4, 6]);
  assert.equal(flat[0].status, 'resolved');
  assert.equal(flat[1].status, 'pending');
  assert.equal(flat[0].is_batch, true);
  assert.equal(flat[0].store_branch, 'Savemore Taguig');
  assert.equal('total_items' in flat[0], false);
  assert.equal('total_quantity' in flat[0], false);
  assert.equal('items' in flat[0], false);

  // Grouped view produces 1 ticket with accurate sums and 3 normalized items inside items[]
  const grouped = buildGroupedRmaTicketRecord({ parentRow, allRows, productByBarcode });
  assert.equal(grouped.id, 3000);
  assert.equal(grouped.is_batch, true);
  assert.equal(grouped.is_parent, true);
  assert.equal(grouped.total_items, 3);
  assert.equal(grouped.total_quantity, 12);
  assert.equal(grouped.total_price, 180);
  assert.equal(grouped.total_price_with_vat, 201.6);
  assert.equal('barcode' in grouped, false);
  assert.equal(grouped.items.length, 3);
  assert.deepEqual(grouped.items.map((i) => i.id), [3001, 3002, 3003]);
  assert.equal(grouped.items[0].status, 'resolved');
  assert.equal(grouped.items[1].status, 'pending');
});

test('Legacy parent-only batch manifest unpacks without child rows, omits parent barcode leakage, and respects queue filters', () => {
  const legacyParentOnly = {
    id: 4000,
    rma_number: 'RMA-2026-00099-LEGCY',
    rma_type: 'supplier_outbound',
    is_parent: true,
    parent_rma_id: null,
    barcode: 'RMA-2026-00099-LEGCY',
    name: 'Batch Manifest (2 items)',
    quantity: 5,
    total_items: 2,
    total_quantity: 5,
    status: 'resolved',
    disposition: '5- Scrap / Dispose',
    warehouse_location: 'Disposal / Scrap Area',
    created_at: '2026-12-01T06:00:00+00:00',
    items: [
      { barcode: '480001', name: 'Alpha Biscuit', quantity: 2, price: 10, price_with_vat: 11.2, needs_reorder: true },
      { barcode: '480002', name: 'Beta Juice', quantity: 3, price: 20, price_with_vat: 22.4, needs_reorder: false }
    ]
  };

  const unpacked = serializeRmaListRows([legacyParentOnly], { view: 'flat', productByBarcode });
  assert.equal(unpacked.length, 2);
  assert.equal(unpacked[0].line_number, 1);
  assert.equal(unpacked[1].line_number, 2);
  assert.equal(unpacked[0].barcode, '480001');
  assert.equal(unpacked[1].barcode, '480002');
  assert.equal(unpacked[0].is_batch, true);
  assert.equal(unpacked[0].needs_reorder, true);
  assert.equal(unpacked[1].needs_reorder, false);
  assert.equal('total_items' in unpacked[0], false);
  assert.equal('items' in unpacked[0], false);

  const reorderIncluded = serializeRmaListRows([legacyParentOnly], {
    view: 'flat',
    productByBarcode,
    queue: 'reorder'
  });
  assert.equal(reorderIncluded.length, 2);
  assert.equal(reorderIncluded[0].recovery_source, 'vendor_rtv');
  assert.equal(reorderIncluded[0].needs_reorder, true);
  assert.equal(reorderIncluded[0].reorder_status, 'pending');
  assert.equal(reorderIncluded[1].needs_reorder, false);

  const grouped = buildGroupedRmaTicketRecord({
    parentRow: legacyParentOnly,
    allRows: [legacyParentOnly],
    productByBarcode
  });
  assert.equal(grouped.total_items, 2);
  assert.equal(grouped.total_quantity, 5);
  assert.equal(grouped.total_price, 80);
  assert.equal(grouped.total_price_with_vat, 89.6);
  assert.equal('barcode' in grouped, false);
  assert.equal('sku' in grouped, false);
});

test('Direct buildFlatRmaItemRecord and buildGroupedRmaTicketRecord preserve distinct price vs price_with_vat', () => {
  const single = {
    id: 5001,
    rma_number: 'RMA-2026-00100-PRICE',
    rma_type: 'customer_inbound',
    is_parent: false,
    barcode: '480001',
    name: 'Alpha Biscuit',
    quantity: 3,
    price: 10,
    price_with_vat: 11.2,
    created_at: '2026-12-01T07:00:00+00:00'
  };
  const flat = buildFlatRmaItemRecord({ parent: single, productByBarcode });
  assert.equal(flat.price, 10);
  assert.equal(flat.price_with_vat, 11.2);
  assert.equal(flat.is_batch, false);
  assert.equal('items' in flat, false);
});

test('?view=po_items / ?view=compact emits ultra-lightweight PO-deduction payload with per-item SI/DR/PO and zero bloat', async () => {
  const { buildPoItemRecord, isTestRecord, isTrashedRecord } = await import('../api/_lib/rmaApiSerializer.js');

  const liveBatch = {
    id: 6000,
    rma_number: 'RMA-2026-00600-LIVE',
    rma_type: 'supplier_outbound',
    is_parent: true,
    is_test: false,
    supplier_name: 'Multiple Suppliers (Alpha Co, Beta Co)',
    po_number: 'PO-AAA, PO-BBB',
    si_number: 'SI-AAA, SI-BBB',
    dr_number: 'DR-AAA, DR-BBB',
    status: 'picked_up',
    disposition: 'Return to Vendor (RTV)',
    audit_trail: [{ stage: 'CREATED', at: '2026-12-01T00:00:00Z' }],
    ai_document_metadata: {
      supplier_pickup: { picked_up_at: '2026-12-01T09:00:00.000Z' },
      follow_up: { enabled: true, last_sent_day: 2 }
    },
    photos: ['https://example.com/photo1.jpg'],
    notes: 'Internal warehouse note',
    created_at: '2026-12-01T08:00:00.000Z',
    items: [
      {
        barcode: '480001',
        sku: 'SKU-ALPHA-1',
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
        reason: '1- Damaged Box / Crushed Packaging'
      },
      {
        barcode: '480002',
        sku: 'SKU-BETA-2',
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
        reason: '2- Expired / Near Expiry'
      }
    ]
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

  // Simulate GET /api/v1/rma?view=po_items default live/active filtering
  const flatAll = serializeRmaListRows([liveBatch, testRecord, trashedRecord], { view: 'flat', productByBarcode });
  const liveActive = flatAll.filter((r) => !isTestRecord(r) && !isTrashedRecord(r));
  const poItems = liveActive.map((r) => buildPoItemRecord(r));

  assert.equal(poItems.length, 2);
  assert.equal(poItems[0].rma_number, 'RMA-2026-00600-LIVE');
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

  assert.equal(poItems[1].po_number, 'PO-BBB');
  assert.equal(poItems[1].si_number, 'SI-BBB');
  assert.equal(poItems[1].dr_number, 'DR-BBB');
  assert.equal(poItems[1].total_pieces, 5);

  // Zero bloat assertions
  assert.equal('audit_trail' in poItems[0], false);
  assert.equal('ai_document_metadata' in poItems[0], false);
  assert.equal('photos' in poItems[0], false);
  assert.equal('follow_up' in poItems[0], false);
  assert.equal('notes' in poItems[0], false);

  // Also verify serializeRmaListRows direct view='compact' alias
  const compactDirect = serializeRmaListRows([liveBatch], { view: 'compact', productByBarcode });
  assert.equal(compactDirect.length, 2);
  assert.equal(compactDirect[0].po_number, 'PO-AAA');
  assert.equal('audit_trail' in compactDirect[0], false);
});
