import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createLookupHandler, findPreviousPendingDescription } from '../../api/_lib/lookupHandler.js';
import { hasTrackedMetadataChanged, mergeProductVersionOnSave } from '../../src/utils/productVersioning.js';
import { normalizeCatalogSyncProduct } from '../../src/utils/catalogRmaSync.js';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; }
  };
}

test('Feature 1: Clearing supplier_name to Pending Assignment is detected by versioning and never defaults to Savemore', () => {
  const existingProduct = {
    id: 42,
    barcode: '4800194114516',
    code: 'OIS-060',
    name: 'Oishi Prawn Crackers 60g',
    supplier_name: 'Mondelez',
    price: 25,
    price_with_vat: 28,
    unit_name: 'pc'
  };

  assert.equal(
    hasTrackedMetadataChanged(existingProduct, {
      ...existingProduct,
      supplier_name: 'Pending Assignment'
    }),
    true
  );

  const merged = mergeProductVersionOnSave(
    existingProduct,
    {
      name: existingProduct.name,
      code: existingProduct.code,
      supplier_name: 'Pending Assignment',
      price: 25,
      price_with_vat: 28,
      unit_name: 'pc'
    },
    { mode: 'update_in_place' }
  );

  assert.equal(merged.topLevelDbFields.supplier_name, 'Pending Assignment');

  const synced = normalizeCatalogSyncProduct({
    barcode: '4800194114516',
    name: 'Oishi Prawn Crackers 60g',
    supplier_name: ''
  });
  assert.equal(synced.supplierName, 'Pending Assignment');

  // Verify ProductEditModal and SavedProductsTab no longer fall back to 'Savemore'
  const modalSrc = fs.readFileSync(path.resolve('src/components/ProductEditModal.jsx'), 'utf8');
  assert.ok(!modalSrc.includes("|| 'Savemore'"), 'ProductEditModal must not fall back to Savemore');
  const savedTabSrc = fs.readFileSync(path.resolve('src/components/SavedProductsTab.jsx'), 'utf8');
  assert.ok(!savedTabSrc.includes("|| 'Savemore'"), 'SavedProductsTab must not fall back to Savemore');
  assert.ok(!savedTabSrc.includes("['Savemore']"), 'SupplierDisplayBadgeGroup must default to Pending Assignment');
});

test('Feature 2: ProductAutoSuggest supports barcode mode and QuickRMAActionModal enables barcode matching for admin & inventory_staff', () => {
  const autoSuggestSrc = fs.readFileSync(path.resolve('src/components/ProductAutoSuggest.jsx'), 'utf8');
  assert.ok(autoSuggestSrc.includes("mode === 'barcode'"), 'ProductAutoSuggest must handle mode="barcode"');

  const quickModalSrc = fs.readFileSync(path.resolve('src/components/QuickRMAActionModal.jsx'), 'utf8');
  assert.ok(quickModalSrc.includes('mode="barcode"'), 'QuickRMAActionModal must use ProductAutoSuggest mode="barcode"');
  assert.ok(quickModalSrc.includes("verifiedAdmin?.role === 'inventory_staff' || currentUser?.role === 'inventory_staff'"), 'QuickRMAActionModal must allow inventory_staff & admin to edit/match barcode');

  const productEditSrc = fs.readFileSync(path.resolve('src/components/ProductEditModal.jsx'), 'utf8');
  assert.ok(productEditSrc.includes('mode="barcode"'), 'ProductEditModal must use ProductAutoSuggest mode="barcode"');
});

test('Feature 3: cloneToTestModeService exposes cloneBatchToTestMode and CloneFromLiveModal wires multi-select batch bar', () => {
  const serviceSrc = fs.readFileSync(path.resolve('src/services/cloneToTestModeService.js'), 'utf8');
  assert.ok(serviceSrc.includes('async cloneBatchToTestMode('), 'cloneToTestModeService must export cloneBatchToTestMode');

  const modalSrc = fs.readFileSync(path.resolve('src/components/CloneFromLiveModal.jsx'), 'utf8');
  assert.ok(modalSrc.includes('clone-live-select-all'), 'CloneFromLiveModal must include Select All checkbox');
  assert.ok(modalSrc.includes('clone-batch-action-bar'), 'CloneFromLiveModal must include Batch Action Bar');
  assert.ok(modalSrc.includes('clone-batch-submit-btn'), 'CloneFromLiveModal must include Batch Clone button');
});

test('Feature 4: lookupHandler auto-populates previousPendingReport for confirmed-unregistered barcodes while ignoring test/deleted/placeholder rows', async () => {
  const reportRows = [
    // Should be ignored: Test Mode record
    {
      name: 'Test Garbage Name',
      unit_name: 'pc',
      status: 'pending_admin_details',
      rma_number: 'RMA-TEST-2026-009',
      notes: '[TEST_MODE]',
      ai_document_metadata: { is_test: true },
      created_at: '2026-12-16T03:00:00Z'
    },
    // Should be ignored: Placeholder name
    {
      name: 'Unidentified Item (4800777666555)',
      unit_name: 'pc',
      status: 'pending_admin_details',
      rma_number: 'RMA-2026-801',
      notes: '',
      ai_document_metadata: {},
      created_at: '2026-12-16T02:00:00Z'
    },
    // Should be selected: Most recent real Live description
    {
      name: 'Nissin Cup Noodles Seafood 60g',
      unit_name: 'case',
      status: 'pending_admin_details',
      rma_number: 'RMA-2026-800',
      notes: '',
      ai_document_metadata: {},
      created_at: '2026-12-16T01:00:00Z'
    }
  ];

  let rmaSelectCols = null;
  const mockSupabase = {
    from(table) {
      const chain = {
        select(cols) {
          if (table === 'rma_reports') rmaSelectCols = cols;
          return chain;
        },
        eq() { return chain; },
        ilike() { return chain; },
        not() { return chain; },
        order() { return chain; },
        maybeSingle() { return Promise.resolve({ data: null, error: null }); },
        limit() {
          if (table === 'rma_reports') {
            return Promise.resolve({ data: reportRows, error: null });
          }
          return Promise.resolve({ data: [], error: null });
        }
      };
      return chain;
    }
  };

  const handler = createLookupHandler({
    supabaseClient: mockSupabase,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
    getCatalogApiKey: async () => 'test-key'
  });

  const res = createMockRes();
  await handler({ method: 'GET', query: { barcode: '4800777666555' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.found, false);
  assert.equal(res.body.confirmedUnregistered, true);
  assert.deepEqual(res.body.previousPendingReport, {
    name: 'Nissin Cup Noodles Seafood 60g',
    unit_name: 'case'
  });
  assert.ok(rmaSelectCols && !rmaSelectCols.includes('*'), 'rma_reports lookup must be strictly column-scoped (no SELECT *)');

  // Verify direct helper returns null when only placeholder/test rows exist
  const onlyBad = await findPreviousPendingDescription('4800777666555', {
    supabaseClient: {
      from() {
        const c = {
          select() { return c; },
          eq() { return c; },
          not() { return c; },
          order() { return c; },
          limit() { return Promise.resolve({ data: [reportRows[0], reportRows[1]], error: null }); }
        };
        return c;
      }
    }
  });
  assert.equal(onlyBad, null);
});

test('Feature 5: PendingBarcodesModal & catalogService support exact-barcode batch SKU assignment with count confirmation', () => {
  const modalSrc = fs.readFileSync(path.resolve('src/components/PendingBarcodesModal.jsx'), 'utf8');
  assert.ok(modalSrc.includes('pending-shared-barcode-badge'), 'PendingBarcodesModal must show shared barcode count badge');
  assert.ok(modalSrc.includes('pending-batch-sku-banner'), 'PendingBarcodesModal must show batch SKU assignment summary');
  assert.ok(modalSrc.includes('pending-batch-confirm-box'), 'PendingBarcodesModal must require explicit confirmation showing RMA count');
  assert.ok(modalSrc.includes('applyToAllMatching'), 'PendingBarcodesModal must pass applyToAllMatching to catalogService');

  const catalogSrc = fs.readFileSync(path.resolve('src/services/catalogService.js'), 'utf8');
  assert.ok(catalogSrc.includes('targetReportIds = null'), 'updateBarcodeDetails must accept targetReportIds');
  assert.ok(catalogSrc.includes('applyToAllMatching = true'), 'updateBarcodeDetails must accept applyToAllMatching');
  assert.ok(catalogSrc.includes("return { success: true, updatedCount };"), 'updateBarcodeDetails must return updatedCount');
});
