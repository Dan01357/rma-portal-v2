import test from 'node:test';
import assert from 'node:assert/strict';
import { createLookupHandler } from '../../api/_lib/lookupHandler.js';
import {
  classifyRmasForCatalogSync,
  buildRmaCatalogPatch
} from '../../src/utils/catalogRmaSync.js';

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    setHeader(k, v) { headers[k] = v; },
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
    end() { return this; },
    getStatus: () => statusCode,
    getBody: () => body
  };
}

function createMockSupabaseForSearch(rows = []) {
  return {
    from() {
      return {
        select() { return this; },
        or() { return this; },
        order() { return this; },
        limit() { return Promise.resolve({ data: rows, error: null }); }
      };
    }
  };
}

test('Lookup Mode 2 (?search=<barcode>) queries ERPLY by ean_code & code2 with deduplicated numeric probes and merges Saved Products + Coworker API', async () => {
  const fetchedUrls = [];
  const savedRows = [
    {
      id: 11,
      barcode: '4800194114516',
      code: 'OIS-060',
      name: 'Oishi Prawn Crackers 60g (Saved)',
      price: 18,
      price_with_vat: 20.16,
      supplier_name: 'Liwayway Marketing',
      unit_name: 'pc',
      is_verified: true
    }
  ];

  const handler = createLookupHandler({
    supabaseClient: createMockSupabaseForSearch(savedRows),
    getCatalogApiKey: async () => 'test-key-123',
    fetchImpl: async (url) => {
      fetchedUrls.push(url);
      if (url.includes('ean_code=4800194114516')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                id: 901,
                code: '0956P',
                ean_code: '4800194114516',
                name: "0956P Today's Fruit Cocktail 432g x1",
                price: 45,
                priceWithVat: 50.4,
                supplierName: 'Pingcon Trading',
                unitName: 'pc'
              }
            ]
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    }
  });

  const res = createMockRes();
  await handler({ method: 'GET', query: { search: '4800194114516', limit: '30' } }, res);

  assert.equal(res.getStatus(), 200);
  const payload = res.getBody();
  assert.equal(payload.success, true);
  assert.equal(payload.products.length, 2);
  assert.equal(payload.products[0].source, 'database');
  assert.equal(payload.products[1].source, 'erply_api');
  assert.equal(payload.products[1].code, '0956P');
  assert.equal(payload.products[1].barcode, '4800194114516');

  // Verify numeric barcode uses exactly 4 targeted probes (ean_code, code2, code, search) with zero redundant case variants
  assert.equal(fetchedUrls.length, 4);
  assert.ok(fetchedUrls.some((u) => u.includes('?ean_code=4800194114516')));
  assert.ok(fetchedUrls.some((u) => u.includes('?code2=4800194114516')));
  assert.ok(fetchedUrls.some((u) => u.includes('?code=4800194114516')));
  assert.ok(fetchedUrls.some((u) => u.includes('?search=4800194114516')));
});

test('classifyRmasForCatalogSync & buildRmaCatalogPatch update linked matching-SKU RMAs without resetting status, spamming emails, leaking supplier to Customer Hub, or touching different-SKU RMAs', () => {
  const savedProduct = {
    barcode: '4800016644999',
    code: '0956P',
    name: "0956P Today's Fruit Cocktail 432g x1",
    supplier_name: 'Del Monte Supplier Corp',
    price: 45,
    price_with_vat: 50.4,
    unit_name: 'pc',
    ae_name: 'Jane AE',
    ae_email: 'jane@pingcon.com'
  };

  const reports = [
    // 1. Newly resolved pending_admin_details (Supplier RTV) -> Bucket A
    {
      id: 'r1',
      barcode: '4800016644999',
      code: null,
      name: 'Unidentified Scanned Item',
      status: 'pending_admin_details',
      rma_type: 'supplier_outbound'
    },
    // 2. Already inspected matching SKU (Customer Hub) -> Bucket B (preserve status, NO supplier_name backfill)
    {
      id: 'r2',
      barcode: '4800016644999',
      code: '0956P',
      name: "Today's Mixed Fruits 432g",
      status: 'approved',
      rma_type: 'customer_inbound',
      supplier_name: null
    },
    // 3. Already inspected blank SKU (Supplier RTV) -> Bucket B (preserve status, sync supplier_name)
    {
      id: 'r3',
      barcode: '4800016644999',
      code: '',
      name: "Today's Mixed Fruits 432g",
      status: 'under_inspection',
      rma_type: 'supplier_outbound'
    },
    // 4. Historical RMA on same barcode with DIFFERENT SKU -> strictly skipped!
    {
      id: 'r4',
      barcode: '4800016644999',
      code: 'OLD-SKU-888',
      name: 'Legacy Historical Variant',
      status: 'completed',
      rma_type: 'customer_inbound'
    },
    // 5. Unrelated barcode -> ignored
    {
      id: 'r5',
      barcode: '9999999999999',
      code: '0956P',
      name: 'Other Product',
      status: 'under_inspection',
      rma_type: 'supplier_outbound'
    }
  ];

  const { pendingToResolve, linkedToUpdate, skippedDifferentSku } = classifyRmasForCatalogSync(reports, savedProduct);

  assert.deepEqual(pendingToResolve.map((r) => r.id), ['r1']);
  assert.deepEqual(linkedToUpdate.map((r) => r.id), ['r2', 'r3']);
  assert.deepEqual(skippedDifferentSku.map((r) => r.id), ['r4']);

  // Verify patch for Bucket A (pending Supplier RTV)
  const patchR1 = buildRmaCatalogPatch(reports[0], savedProduct, { resolvePending: true });
  assert.equal(patchR1.name, "0956P Today's Fruit Cocktail 432g x1");
  assert.equal(patchR1.code, '0956P');
  assert.equal(patchR1.status, 'under_inspection');
  assert.equal(patchR1.supplier_name, 'Del Monte Supplier Corp');

  // Verify patch for Bucket B (Customer Hub): preserves status (omitted) and does NOT include supplier_name
  const patchR2 = buildRmaCatalogPatch(reports[1], savedProduct, { resolvePending: false });
  assert.equal(patchR2.name, "0956P Today's Fruit Cocktail 432g x1");
  assert.equal('status' in patchR2, false);
  assert.equal('supplier_name' in patchR2, false);

  // Verify patch for Bucket B (Supplier RTV): preserves status (omitted) and includes supplier_name
  const patchR3 = buildRmaCatalogPatch(reports[2], savedProduct, { resolvePending: false });
  assert.equal(patchR3.name, "0956P Today's Fruit Cocktail 432g x1");
  assert.equal(patchR3.code, '0956P');
  assert.equal('status' in patchR3, false);
  assert.equal(patchR3.supplier_name, 'Del Monte Supplier Corp');
});
