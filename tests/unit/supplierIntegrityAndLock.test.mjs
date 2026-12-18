import assert from 'node:assert/strict';
import {
  getProcessedSupplierDocuments,
  resolveCanonicalSupplierName,
  syncSupplierNameAcrossMetadata
} from '../../src/utils/supplierIntegrity.js';
import { buildRmaCatalogPatch } from '../../src/utils/catalogRmaSync.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Running Supplier Integrity, Split-Brain & Processed-RMA Lock Unit Tests...');

test('resolveCanonicalSupplierName resolves split-brain processed RMA (RMA-2026-00165-B87VL fixture) consistently', () => {
  const splitBrainReport = {
    id: 2637,
    rma_number: 'RMA-2026-00165-B87VL',
    rma_type: 'supplier_outbound',
    status: 'picked_up',
    supplier_name: 'Suy Sing Commercial Corp',
    ai_document_metadata: {
      supplier_pickup: {
        claim_number: 'RTV-2026-0044-UXCR',
        disposition: 'supplier_credit',
        picked_up_at: '2026-12-07T06:05:49.117Z',
        supplier_name: 'Strong Brands Distributor, Inc.'
      },
      follow_up: {
        supplier_name: 'Strong Brands Distributor, Inc.'
      }
    }
  };

  const guard = getProcessedSupplierDocuments(splitBrainReport);
  assert.equal(guard.isProtected, true);
  assert.equal(guard.documents[0].type, 'debit_claim');
  assert.equal(guard.documents[0].refNumber, 'RTV-2026-0044-UXCR');
  assert.match(guard.summaryLabel, /Debit Claim RTV-2026-0044-UXCR/);

  assert.equal(
    resolveCanonicalSupplierName(splitBrainReport),
    'Strong Brands Distributor, Inc.',
    'Processed RMA must resolve to authoritative supplier_pickup supplier_name'
  );
});

test('resolveCanonicalSupplierName preserves unprocessed supplier_name and returns null for customer_inbound', () => {
  const unprocessed = {
    id: 100,
    rma_number: 'RMA-2026-0100-OPEN',
    rma_type: 'supplier_outbound',
    status: 'pending',
    supplier_name: 'Acme Distribution Corp',
    ai_document_metadata: {}
  };
  assert.equal(getProcessedSupplierDocuments(unprocessed).isProtected, false);
  assert.equal(resolveCanonicalSupplierName(unprocessed), 'Acme Distribution Corp');

  const customerRma = {
    id: 101,
    rma_number: 'RMA-2026-0101-CUST',
    rma_type: 'customer_inbound',
    status: 'pending',
    supplier_name: 'Should Not Leak',
    ai_document_metadata: {}
  };
  assert.equal(resolveCanonicalSupplierName(customerRma), null);
});

test('getProcessedSupplierDocuments detects Debit Claim, Supplier Replacement, and Credit Memo', () => {
  const repReplacement = {
    rma_type: 'supplier_outbound',
    status: 'picked_up',
    ai_document_metadata: {
      supplier_pickup: {
        disposition: 'supplier_exchange',
        claim_number: 'RTV-2026-0050-REPL',
        picked_up_at: '2026-12-10T01:00:00Z'
      }
    }
  };
  const gRepl = getProcessedSupplierDocuments(repReplacement);
  assert.equal(gRepl.isProtected, true);
  assert.equal(gRepl.documents[0].type, 'supplier_replacement');

  const repCm = {
    rma_type: 'supplier_outbound',
    status: 'credit_memo_issued',
    ai_document_metadata: {
      credit_memo: { cm_number: 'CM-2026-0010' }
    }
  };
  const gCm = getProcessedSupplierDocuments(repCm);
  assert.equal(gCm.isProtected, true);
  assert.equal(gCm.documents[0].type, 'credit_memo');
  assert.equal(gCm.documents[0].refNumber, 'CM-2026-0010');
});

test('buildRmaCatalogPatch never overwrites supplier_name on already-processed RMAs', () => {
  const processedRma = {
    id: 2637,
    rma_type: 'supplier_outbound',
    status: 'picked_up',
    supplier_name: 'Strong Brands Distributor, Inc.',
    ai_document_metadata: {
      supplier_pickup: {
        claim_number: 'RTV-2026-0044-UXCR',
        disposition: 'supplier_credit',
        picked_up_at: '2026-12-07T06:05:49.117Z',
        supplier_name: 'Strong Brands Distributor, Inc.'
      }
    }
  };
  const savedProd = {
    barcode: '4800001',
    name: 'Purefoods Star Corned Beef 150g',
    code: 'P0829P',
    supplier_name: 'Suy Sing Commercial Corp',
    price: 50,
    price_with_vat: 56
  };
  const patchProtected = buildRmaCatalogPatch(processedRma, savedProd);
  assert.equal('supplier_name' in patchProtected, false, 'Must NOT overwrite supplier_name on processed RMA');

  const openRma = {
    id: 9999,
    rma_type: 'supplier_outbound',
    status: 'pending',
    supplier_name: 'Pending Assignment',
    ai_document_metadata: {}
  };
  const patchOpen = buildRmaCatalogPatch(openRma, savedProd);
  assert.equal(patchOpen.supplier_name, 'Suy Sing Commercial Corp', 'Unprocessed RMA may receive catalog supplier');
});

test('syncSupplierNameAcrossMetadata keeps follow_up and supplier_pickup synchronized', () => {
  const meta = {
    supplier_pickup: {
      claim_number: 'RTV-2026-0044-UXCR',
      supplier_name: 'Old Supplier'
    },
    follow_up: {
      enabled: false,
      supplier_name: 'Stale Supplier'
    }
  };
  const synced = syncSupplierNameAcrossMetadata(meta, 'Strong Brands Distributor, Inc.');
  assert.equal(synced.supplier_pickup.supplier_name, 'Strong Brands Distributor, Inc.');
  assert.equal(synced.follow_up.supplier_name, 'Strong Brands Distributor, Inc.');
  assert.equal(synced.supplier_pickup.claim_number, 'RTV-2026-0044-UXCR');
});

console.log(`\nAll ${passed} Supplier Integrity & Processed-RMA Lock unit tests passed!`);
