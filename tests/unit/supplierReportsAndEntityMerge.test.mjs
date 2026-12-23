import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterActiveSupplierReportRows,
  resolveSupplierNameForReport
} from '../../src/utils/weeklySupplierReport.js';
import {
  getCompactEntityKey,
  consolidateSupplierDirectoryEntries,
  consolidateCustomerDirectoryEntries,
  migrateWeeklySupplierReportOverrides,
  syncCustomerNameAcrossMetadata,
  buildMergeImpactPreview
} from '../../src/utils/entityMergeHelpers.js';

test('Requirement A: filterActiveSupplierReportRows hides 0-RMA orphaned directory entries (e.g. Gains Group Inc)', () => {
  const rows = [
    {
      supplierKey: 'gains group inc.',
      supplierName: 'Gains Group Inc.',
      allTimeRmaCount: 3,
      group: { allItems: [{ rmaNumber: 'RMA-2026-00010-AAAAA' }] }
    },
    {
      supplierKey: 'gains group inc',
      supplierName: 'Gains Group Inc',
      allTimeRmaCount: 0,
      group: null
    },
    {
      supplierKey: 'historical vendor',
      supplierName: 'Historical Vendor',
      allTimeRmaCount: 2, // Has older RMAs outside 7-day rolling window
      group: null
    }
  ];

  const active = filterActiveSupplierReportRows(rows);
  assert.equal(active.length, 2);
  assert.deepEqual(
    active.map((r) => r.supplierName),
    ['Gains Group Inc.', 'Historical Vendor']
  );
  assert.equal(
    active.some((r) => r.supplierName === 'Gains Group Inc'),
    false,
    'Orphaned 0-RMA supplier must not appear in Supplier Reports'
  );
});

test('Requirement A: resolveSupplierNameForReport uses canonical supplier name and catalog fallback', () => {
  const rma = {
    rma_type: 'supplier_outbound',
    supplier_name: 'Gains Group Inc.',
    barcode: '4800012345678'
  };
  assert.equal(resolveSupplierNameForReport(rma, []), 'Gains Group Inc.');

  const unassignedRma = {
    rma_type: 'supplier_outbound',
    supplier_name: 'Pending Assignment',
    barcode: '4800012345678'
  };
  const catalog = [{ barcode: '4800012345678', supplier_name: 'Gains Group Inc.' }];
  assert.equal(resolveSupplierNameForReport(unassignedRma, catalog), 'Gains Group Inc.');
});

test('Requirement B: consolidateSupplierDirectoryEntries unions emails/phone, removes duplicates, and saves aliases', () => {
  const directory = [
    {
      id: 'sup_1',
      supplier_name: 'Gains Group Inc',
      email_to: 'claims@gains.com, rtv@gains.com',
      email_cc: 'billing@gains.com',
      contact_person: 'Maria Santos',
      contact_phone: '09171234567',
      notes: 'Pickup every Tuesday',
      email_enabled: true
    },
    {
      id: 'sup_2',
      supplier_name: 'Gains Group Inc.',
      email_to: 'rtv@gains.com, ops@gains.com',
      email_cc: 'claims@gains.com, finance@gains.com',
      contact_person: '',
      contact_phone: '',
      notes: 'Auto-discovered from Warehouse Receiving System',
      email_enabled: true
    },
    {
      id: 'sup_3',
      supplier_name: 'Unrelated Supplier Corp',
      email_to: 'hello@unrelated.com',
      email_cc: '',
      email_enabled: true
    }
  ];

  const res = consolidateSupplierDirectoryEntries(
    directory,
    'Gains Group Inc.',
    ['Gains Group Inc', 'Gains Group Inc.'],
    { nowIso: '2026-12-23T04:00:00.000Z' }
  );

  assert.equal(res.nextDirectory.length, 2, 'Duplicate directory entry should be consolidated');
  assert.equal(res.consolidatedEntry.supplier_name, 'Gains Group Inc.');
  // TO emails unioned & deduplicated
  assert.deepEqual(
    res.consolidatedEntry.email_to.split(', ').sort(),
    ['claims@gains.com', 'ops@gains.com', 'rtv@gains.com']
  );
  // CC excludes any address already in TO (`claims@gains.com`)
  assert.deepEqual(
    res.consolidatedEntry.email_cc.split(', ').sort(),
    ['billing@gains.com', 'finance@gains.com']
  );
  assert.equal(res.consolidatedEntry.contact_person, 'Maria Santos');
  assert.equal(res.consolidatedEntry.contact_phone, '09171234567');
  assert.equal(res.consolidatedEntry.notes, 'Pickup every Tuesday');
  assert.deepEqual(res.consolidatedEntry.aliases, ['Gains Group Inc']);
  assert.equal(getCompactEntityKey('Gains Group Inc'), getCompactEntityKey('Gains Group Inc.'));
});

test('Requirement B: consolidateCustomerDirectoryEntries consolidates address, emails, phone, and aliases', () => {
  const directory = [
    {
      id: 'cust_1',
      customer_name: 'Savemore Makati',
      pickup_address: '123 Ayala Ave, Makati',
      email_to: 'makati@savemore.com',
      email_cc: 'cc1@savemore.com',
      contact_person: 'Juan Cruz',
      contact_phone: '+639181234567',
      email_enabled: true
    },
    {
      id: 'cust_2',
      customer_name: 'Savemore Market - Makati',
      pickup_address: '123 Ayala Ave, Dock B, Makati',
      email_to: 'receiving@savemore.com',
      email_cc: 'makati@savemore.com',
      contact_person: '',
      contact_phone: '',
      email_enabled: true
    }
  ];

  const res = consolidateCustomerDirectoryEntries(
    directory,
    'Savemore Market - Makati',
    ['Savemore Makati', 'Savemore Market - Makati'],
    { preferredAddress: '123 Ayala Ave, Dock B, Makati' }
  );

  assert.equal(res.nextDirectory.length, 1);
  assert.equal(res.consolidatedEntry.customer_name, 'Savemore Market - Makati');
  assert.equal(res.consolidatedEntry.pickup_address, '123 Ayala Ave, Dock B, Makati');
  assert.deepEqual(
    res.consolidatedEntry.email_to.split(', ').sort(),
    ['makati@savemore.com', 'receiving@savemore.com']
  );
  assert.equal(res.consolidatedEntry.email_cc, 'cc1@savemore.com');
  assert.equal(res.consolidatedEntry.contact_person, 'Juan Cruz');
  assert.equal(res.consolidatedEntry.contact_phone, '09181234567');
  assert.deepEqual(res.consolidatedEntry.aliases, ['Savemore Makati']);
});

test('Requirement B: migrateWeeklySupplierReportOverrides migrates old overrides and cleans stale keys', () => {
  const cfg = {
    enabled: true,
    supplierOverrides: {
      'gains group inc': {
        includedInWeekly: false,
        rangeMode: 'all_time',
        rollingDays: 7,
        customStartDate: '',
        customEndDate: ''
      },
      'other vendor': {
        includedInWeekly: false,
        rangeMode: 'inherit',
        rollingDays: 7,
        customStartDate: '',
        customEndDate: ''
      }
    }
  };

  const res = migrateWeeklySupplierReportOverrides(cfg, ['Gains Group Inc', 'Gains Group Inc.'], 'Gains Group Inc.');
  assert.equal(res.changed, true);
  assert.equal(res.migratedFrom, 'gains group inc');
  assert.equal(res.nextConfig.supplierOverrides['gains group inc'], undefined);
  assert.equal(res.nextConfig.supplierOverrides['gains group inc.'].includedInWeekly, false);
  assert.equal(res.nextConfig.supplierOverrides['gains group inc.'].rangeMode, 'all_time');
  assert.equal(res.nextConfig.supplierOverrides['other vendor'].includedInWeekly, false);
});

test('Requirement B: syncCustomerNameAcrossMetadata updates destination_name and matching stops only', () => {
  const meta = {
    customer_pickup: {
      destination_name: 'Savemore Makati',
      stops: [
        { destination_name: 'Savemore Makati', address: 'Dock A' },
        { destination_name: 'Puregold Cubao', address: 'Dock C' }
      ]
    }
  };
  const next = syncCustomerNameAcrossMetadata(
    meta,
    'Savemore Market - Makati',
    new Set(['savemore makati', 'savemore market - makati'])
  );
  assert.equal(next.customer_pickup.destination_name, 'Savemore Market - Makati');
  assert.equal(next.customer_pickup.stops[0].destination_name, 'Savemore Market - Makati');
  assert.equal(next.customer_pickup.stops[1].destination_name, 'Puregold Cubao');
});

test('Requirement B: buildMergeImpactPreview enforces strict Live vs Test Mode isolation', () => {
  const reports = [
    {
      id: 1,
      rma_number: 'RMA-2026-00010-AAAAA',
      rma_type: 'supplier_outbound',
      supplier_name: 'Gains Group Inc',
      ai_document_metadata: {}
    },
    {
      id: 2,
      rma_number: 'RMA-TEST-2026-00011-BBBBB',
      rma_type: 'supplier_outbound',
      supplier_name: 'Gains Group Inc',
      ai_document_metadata: { is_test: true }
    }
  ];
  const claims = [
    { claim_number: 'RTV-2026-0001-AAAA', supplier_name: 'Gains Group Inc' },
    { claim_number: 'RTV-TEST-2026-0002-BBBB', supplier_name: 'Gains Group Inc', is_test: true }
  ];
  const products = [{ id: 10, supplier_name: 'Gains Group Inc' }];

  const livePreview = buildMergeImpactPreview({
    entityType: 'supplier',
    sourceNames: ['Gains Group Inc', 'Gains Group Inc.'],
    canonicalName: 'Gains Group Inc.',
    reports,
    supplierClaims: claims,
    catalogProducts: products,
    directory: [],
    isTestMode: false
  });

  assert.equal(livePreview.matchedReportsCount, 1);
  assert.deepEqual(livePreview.sampleRmaNumbers, ['RMA-2026-00010-AAAAA']);
  assert.equal(livePreview.matchedClaimsCount, 1);
  assert.equal(livePreview.matchedCatalogProductsCount, 1);

  const testPreview = buildMergeImpactPreview({
    entityType: 'supplier',
    sourceNames: ['Gains Group Inc', 'Gains Group Inc.'],
    canonicalName: 'Gains Group Inc.',
    reports,
    supplierClaims: claims,
    catalogProducts: products,
    directory: [],
    isTestMode: true
  });

  assert.equal(testPreview.matchedReportsCount, 1);
  assert.deepEqual(testPreview.sampleRmaNumbers, ['RMA-TEST-2026-00011-BBBBB']);
  assert.equal(testPreview.matchedClaimsCount, 1);
  assert.equal(testPreview.matchedCatalogProductsCount, 0, 'Test Mode must never touch shared products catalog');
});
