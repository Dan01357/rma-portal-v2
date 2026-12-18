import assert from 'node:assert/strict';
import {
  extractMatchedSuppliersFromReceivingPayload,
  extractMatchedReceivingRecordsFromPayload,
  selectInitialReceivingSupplier,
  getReceivingDeliveredAt,
  getReceivingMatchedSuppliers,
  findMatchedReceivingSupplier,
  formatReceivingDeliveredDateYmd
} from '../../src/utils/receivingLookupHelpers.js';
import {
  lookupReceivingBySku,
  _resetReceivingLookupCacheForTests
} from '../../api/_lib/receivingLookupHandler.js';
import { buildFollowUpEmailContent } from '../../src/utils/followUpWorkflow.js';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Running Receiving API Lookup & Email Template Unit Tests...');

await test('extractMatchedSuppliersFromReceivingPayload enforces exact items[].sku match and ignores partial/voided/freebies', () => {
  const payload = {
    data: [
      {
        id: 1,
        reference_number: 'RCV-001',
        status: 'received',
        received_at: '2026-12-01T08:00:00Z',
        supplier_id: 10,
        supplier_name: 'Acme Distribution Corp',
        sales_invoice_number: 'SI-100',
        po_number: 'PO-100',
        items: [{ id: 11, sku: 'SKU-100', item_name: 'Exact Match' }]
      },
      {
        id: 2,
        reference_number: 'RCV-002',
        status: 'received',
        received_at: '2026-12-05T08:00:00Z',
        supplier_id: 10,
        supplier_name: 'ACME DISTRIBUTION CORP', // Same supplier, newer delivery
        sales_invoice_number: 'SI-105',
        po_number: 'PO-105',
        items: [{ id: 12, sku: ' sku-100 ', item_name: 'Case/whitespace Exact Match' }]
      },
      {
        id: 3,
        reference_number: 'RCV-003',
        status: 'received',
        received_at: '2026-12-06T08:00:00Z',
        supplier_id: 20,
        supplier_name: 'Partial Match Should Be Excluded Inc',
        sales_invoice_number: 'SI-200',
        po_number: 'PO-200',
        items: [{ id: 13, sku: 'SKU-1001', item_name: 'Partial prefix mismatch' }]
      },
      {
        id: 4,
        reference_number: 'RCV-004',
        status: 'voided',
        received_at: '2026-12-07T08:00:00Z',
        supplier_id: 30,
        supplier_name: 'Voided Supplier Corp',
        po_number: 'PO-300',
        items: [{ id: 14, sku: 'SKU-100', item_name: 'Voided record' }]
      },
      {
        id: 5,
        reference_number: 'RCV-005',
        status: 'received',
        received_at: '2026-12-04T08:00:00Z',
        supplier_id: 40,
        supplier_name: 'Beta Trading Co',
        sales_invoice_number: null,
        po_number: null,
        items: [{ id: 15, sku: 'SKU-100', item_name: 'Second unique supplier' }]
      }
    ]
  };

  const suppliers = extractMatchedSuppliersFromReceivingPayload(payload, 'SKU-100');
  assert.equal(suppliers.length, 2, 'Should deduplicate Acme and exclude partial/voided');
  assert.equal(suppliers[0].supplier_name, 'ACME DISTRIBUTION CORP');
  assert.equal(suppliers[0].delivered_at, '2026-12-05T08:00:00Z');
  assert.equal(suppliers[0].po_number, 'PO-105');
  assert.equal(suppliers[0].delivery_count, 2);
  assert.equal(suppliers[1].supplier_name, 'Beta Trading Co');
  assert.equal(suppliers[1].po_number, null);

  const records = extractMatchedReceivingRecordsFromPayload(payload, 'SKU-100');
  assert.equal(records.length, 3, 'Should return all 3 non-voided exact-SKU receiving slips sorted newest first');
  assert.equal(records[0].reference_number, 'RCV-002');
  assert.equal(records[0].matched_items[0].sku, 'sku-100');
  assert.equal(records[1].reference_number, 'RCV-005');
  assert.equal(records[2].reference_number, 'RCV-001');
});

await test('selectInitialReceivingSupplier handles 0, 1, and N unique suppliers cleanly', () => {
  const zero = selectInitialReceivingSupplier([], 'SKU-NONE');
  assert.equal(zero.matched, false);
  assert.equal(zero.supplier_name, 'Pending Assignment');
  assert.equal(zero.receiving_lookup, null);

  const singleList = [
    { supplier_id: 10, supplier_name: 'Solo Vendor Inc', delivered_at: '2026-12-10T02:00:00Z', po_number: 'PO-900', reference_number: 'RCV-900', sales_invoice_number: 'SI-900', delivery_count: 1 }
  ];
  const single = selectInitialReceivingSupplier(singleList, 'SKU-SOLO');
  assert.equal(single.matched, true);
  assert.equal(single.supplier_name, 'Solo Vendor Inc');
  assert.equal(single.selection_mode, 'single');
  assert.equal(single.po_number, 'PO-900');
  assert.equal(single.receiving_lookup.matched_suppliers.length, 1);

  // Unsorted multi-supplier list: older delivery first, newest delivery second
  const multiList = [
    { supplier_id: 2, supplier_name: 'Supplier Older', delivered_at: '2026-12-11T02:00:00Z', po_number: 'PO-OLD', reference_number: 'RCV-OLD', sales_invoice_number: null, delivery_count: 1 },
    { supplier_id: 1, supplier_name: 'Supplier Newest', delivered_at: '2026-12-14T09:30:00Z', po_number: 'PO-NEW', reference_number: 'RCV-NEW', sales_invoice_number: null, delivery_count: 2 },
    { supplier_id: 3, supplier_name: 'Supplier Middle', delivered_at: '2026-12-12T05:00:00Z', po_number: 'PO-MID', reference_number: 'RCV-MID', sales_invoice_number: null, delivery_count: 1 }
  ];
  const multiPick = selectInitialReceivingSupplier(multiList, 'SKU-MULTI');
  assert.equal(multiPick.matched, true);
  assert.equal(multiPick.supplier_name, 'Supplier Newest', 'Must deterministically pick supplier with most recent delivered_at');
  assert.equal(multiPick.po_number, 'PO-NEW');
  assert.equal(multiPick.delivered_at, '2026-12-14T09:30:00Z');
  assert.equal(multiPick.selection_mode, 'latest_po_multi');
  assert.equal(multiPick.receiving_lookup.matched_suppliers.length, 3);
  assert.equal(multiPick.receiving_lookup.matched_suppliers[0].supplier_name, 'Supplier Newest');
  assert.equal(multiPick.receiving_lookup.matched_suppliers[2].supplier_name, 'Supplier Older');

  // Tie-break on identical delivered_at should be deterministic alphabetical by supplier_name
  const tieList = [
    { supplier_id: 20, supplier_name: 'Zeta Corp', delivered_at: '2026-12-15T00:00:00Z', po_number: 'PO-Z', reference_number: 'RCV-Z', sales_invoice_number: null, delivery_count: 1 },
    { supplier_id: 10, supplier_name: 'Alpha Corp', delivered_at: '2026-12-15T00:00:00Z', po_number: 'PO-A', reference_number: 'RCV-A', sales_invoice_number: null, delivery_count: 1 }
  ];
  const tiePick = selectInitialReceivingSupplier(tieList, 'SKU-TIE');
  assert.equal(tiePick.supplier_name, 'Alpha Corp');
  assert.equal(tiePick.selection_mode, 'latest_po_multi');

  // Verify helper readers & switching lookup
  const fakeReport = {
    supplier_name: multiPick.supplier_name,
    ai_document_metadata: { receiving_lookup: multiPick.receiving_lookup }
  };
  assert.equal(getReceivingDeliveredAt(fakeReport), '2026-12-14T09:30:00Z');
  assert.equal(formatReceivingDeliveredDateYmd(getReceivingDeliveredAt(fakeReport)), '2026-12-14');
  assert.equal(getReceivingMatchedSuppliers(fakeReport).length, 3);
  const switched = findMatchedReceivingSupplier(fakeReport, 'supplier older');
  assert.equal(switched?.po_number, 'PO-OLD');
});

await test('PO-first priority: per-supplier deduplication preserves latest PO transaction even when newer non-PO exists, and selects PO-bearing supplier over newer non-PO supplier', () => {
  const payload = {
    data: [
      {
        id: 101,
        reference_number: 'RCV-NOPO-NEW',
        status: 'received',
        received_at: '2026-12-16T09:00:00Z',
        supplier_id: 1,
        supplier_name: 'No-PO Newer Supplier Corp',
        po_number: null,
        sales_invoice_number: 'SI-NOPO',
        items: [{ id: 1, sku: 'SKU-PO-PRIO' }]
      },
      {
        id: 102,
        reference_number: 'RCV-PO-OLDER',
        status: 'received',
        received_at: '2026-12-10T08:00:00Z',
        supplier_id: 2,
        supplier_name: 'PO Bearing Supplier Inc',
        po_number: 'PO-555',
        sales_invoice_number: 'SI-PO-555',
        items: [{ id: 2, sku: 'SKU-PO-PRIO' }]
      },
      {
        id: 103,
        reference_number: 'RCV-SAME-SUP-NEWER-NOPO',
        status: 'received',
        received_at: '2026-12-17T10:00:00Z',
        supplier_id: 2,
        supplier_name: 'PO Bearing Supplier Inc',
        po_number: '',
        sales_invoice_number: 'SI-LATER-NOPO',
        items: [{ id: 3, sku: 'SKU-PO-PRIO' }]
      }
    ]
  };

  const suppliers = extractMatchedSuppliersFromReceivingPayload(payload, 'SKU-PO-PRIO');
  assert.equal(suppliers.length, 2);
  // Per-supplier dedup MUST preserve the PO-bearing transaction's exact delivered_at & po_number (not mix 2026-12-17 with PO-555)
  assert.equal(suppliers[0].supplier_name, 'PO Bearing Supplier Inc');
  assert.equal(suppliers[0].po_number, 'PO-555');
  assert.equal(suppliers[0].delivered_at, '2026-12-10T08:00:00Z');
  assert.equal(suppliers[0].reference_number, 'RCV-PO-OLDER');
  assert.equal(suppliers[0].delivery_count, 2);

  const sel = selectInitialReceivingSupplier(suppliers, 'SKU-PO-PRIO');
  assert.equal(sel.matched, true);
  assert.equal(sel.supplier_name, 'PO Bearing Supplier Inc');
  assert.equal(sel.po_number, 'PO-555');
  assert.equal(sel.delivered_at, '2026-12-10T08:00:00Z');
  assert.equal(sel.selection_mode, 'latest_po_multi');

  // Fallback Priority 2: when NO supplier has a PO number, fall back to most recent delivery
  const noPoOnly = [
    { supplier_id: 1, supplier_name: 'Older No-PO', delivered_at: '2026-12-01T00:00:00Z', po_number: null, delivery_count: 1 },
    { supplier_id: 2, supplier_name: 'Newer No-PO', delivered_at: '2026-12-15T00:00:00Z', po_number: '', delivery_count: 1 }
  ];
  const fallbackSel = selectInitialReceivingSupplier(noPoOnly, 'SKU-FALLBACK');
  assert.equal(fallbackSel.matched, true);
  assert.equal(fallbackSel.supplier_name, 'Newer No-PO');
  assert.equal(fallbackSel.po_number, null);
  assert.equal(fallbackSel.selection_mode, 'latest_multi');
});

await test('lookupReceivingBySku caches results, deduplicates concurrent calls, and fails open without key or on upstream error', async () => {
  _resetReceivingLookupCacheForTests();
  const prevKey = process.env.RECEIVING_API_KEY;
  try {
    delete process.env.RECEIVING_API_KEY;
    const unconf = await lookupReceivingBySku('SKU-TEST');
    assert.equal(unconf.configured, false);
    assert.equal(unconf.matched, false);

    process.env.RECEIVING_API_KEY = 'test-secret-token';
    let fetchCount = 0;
    const mockFetch = async () => {
      fetchCount += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: 1,
              reference_number: 'RCV-55',
              status: 'received',
              received_at: '2026-12-14T04:00:00Z',
              supplier_id: 5,
              supplier_name: 'Cached Supplier Inc',
              po_number: 'PO-555',
              items: [{ id: 9, sku: 'SKU-CACHE' }]
            }
          ],
          meta: { total: 1 }
        })
      };
    };

    const [r1, r2] = await Promise.all([
      lookupReceivingBySku('SKU-CACHE', { fetchImpl: mockFetch }),
      lookupReceivingBySku('sku-cache', { fetchImpl: mockFetch })
    ]);
    assert.equal(fetchCount, 1, 'Concurrent calls for same SKU must deduplicate to 1 upstream fetch');
    assert.equal(r1.matched, true);
    assert.equal(r2.suppliers[0].supplier_name, 'Cached Supplier Inc');

    const r3 = await lookupReceivingBySku('SKU-CACHE', { fetchImpl: mockFetch });
    assert.equal(r3.cached, true);
    assert.equal(fetchCount, 1, 'Warm TTL cache hit must not trigger upstream fetch');

    // Upstream 500 fail-open
    const errRes = await lookupReceivingBySku('SKU-ERR', {
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) })
    });
    assert.equal(errRes.fallback, true);
    assert.equal(errRes.matched, false);
    assert.deepEqual(errRes.suppliers, []);
  } finally {
    if (prevKey === undefined) delete process.env.RECEIVING_API_KEY;
    else process.env.RECEIVING_API_KEY = prevKey;
    _resetReceivingLookupCacheForTests();
  }
});

await test('Step 2 follow-up email includes Delivered Date and PO Number for SKU-matched RMAs and omits Delivered Date for Pending Assignment', () => {
  const matchedReport = {
    rma_number: 'RMA-2026-8801',
    rma_type: 'supplier_outbound',
    barcode: '4800011223344',
    code: 'SKU-8801',
    name: 'Matched Widget',
    quantity: 2,
    unit_name: 'pc',
    supplier_name: 'Suy Sing Commercial Corp',
    po_number: 'PO-2026-771',
    created_at: '2026-12-15T01:00:00Z',
    ai_document_metadata: {
      receiving_lookup: {
        matched_sku: 'SKU-8801',
        delivered_at: '2026-12-10T03:00:00Z',
        po_number: 'PO-2026-771',
        matched_suppliers: [{ supplier_name: 'Suy Sing Commercial Corp', delivered_at: '2026-12-10T03:00:00Z', po_number: 'PO-2026-771' }]
      }
    }
  };
  const matchedEmail = buildFollowUpEmailContent({
    report: matchedReport,
    allReports: [matchedReport],
    catalogProducts: [],
    isTestMode: false
  });
  assert.ok(matchedEmail.html.includes('Suy Sing Commercial Corp'), 'HTML should include matched supplier name');
  assert.ok(matchedEmail.html.includes('2026-12-10'), 'HTML should include Delivered Date');
  assert.ok(matchedEmail.html.includes('PO-2026-771'), 'HTML should include PO Number');
  assert.ok(matchedEmail.text.includes('Delivered Date (YYYY-MM-DD): 2026-12-10'), 'Plain text should include Delivered Date');
  assert.ok(matchedEmail.text.includes('PO Number: PO-2026-771'), 'Plain text should include PO Number');

  const unmatchedReport = {
    rma_number: 'RMA-2026-8802',
    rma_type: 'supplier_outbound',
    barcode: '4800099887766',
    code: null,
    name: 'No SKU Item',
    quantity: 1,
    unit_name: 'pc',
    supplier_name: 'Pending Assignment',
    po_number: null,
    created_at: '2026-12-15T01:00:00Z',
    ai_document_metadata: {}
  };
  const unmatchedEmail = buildFollowUpEmailContent({
    report: unmatchedReport,
    allReports: [unmatchedReport],
    catalogProducts: [],
    isTestMode: false
  });
  assert.ok(unmatchedEmail.html.includes('Pending Assignment'), 'Unmatched HTML should retain Pending Assignment');
  assert.ok(!unmatchedEmail.html.includes('Delivered Date'), 'Unmatched HTML must NOT include Delivered Date');
  assert.ok(!unmatchedEmail.text.includes('Delivered Date'), 'Unmatched plain text must NOT include Delivered Date');
});

console.log(`All ${passed} Receiving API unit tests passed!`);
