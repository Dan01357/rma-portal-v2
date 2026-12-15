import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeProductVersions,
  applyDefaultVersionToProduct,
  mergeProductVersionOnSave,
  switchDefaultProductVersion,
  deleteProductVersionFromList,
  buildSkuBarcodeRelationships
} from '../../src/utils/productVersioning.js';

test('Legacy product row without sku_versions synthesizes a default v1 seamlessly', () => {
  const legacyRow = {
    id: 101,
    barcode: '4800016644833',
    code: 'SKU-OLD-1',
    name: 'Oishi Prawn Crackers 50g',
    price: 20,
    price_with_vat: 22.4,
    supplier_name: 'Liwayway Marketing',
    brand_name: 'Oishi [Pcs/Cs:24]',
    unit_name: 'pc'
  };

  const versions = normalizeProductVersions(legacyRow);
  assert.equal(versions.length, 1);
  assert.equal(versions[0].is_default, true);
  assert.equal(versions[0].code, 'SKU-OLD-1');
  assert.equal(versions[0].pieces_per_case, 24);
  assert.equal(versions[0].brand_name, 'Oishi');

  const resolved = applyDefaultVersionToProduct(legacyRow);
  assert.equal(resolved.code, 'SKU-OLD-1');
  assert.equal(resolved.versions_count, 1);
});

test('Case A: Editing same barcode with changed SKU/price/name preserves old version and sets new as Default', () => {
  const existingRow = {
    id: 202,
    barcode: '4800016644999',
    code: 'SKU-V1',
    name: 'Bonita Tissue 200s (Old)',
    price: 50,
    price_with_vat: 56,
    supplier_name: 'Bonita Mills',
    unit_name: 'pc'
  };

  const merged = mergeProductVersionOnSave(
    existingRow,
    {
      code: 'SKU-V2',
      name: 'Bonita Tissue 200s (New 2026)',
      price: 55,
      price_with_vat: 61.6,
      supplier_name: 'Bonita Mills',
      unit_name: 'pc'
    },
    { mode: 'new_version', label: '2026 Price Update', updatedBy: 'Admin QA' }
  );

  assert.equal(merged.addedNewVersion, true);
  assert.equal(merged.sku_versions.length, 2);
  assert.equal(merged.sku_versions[0].code, 'SKU-V1');
  assert.equal(merged.sku_versions[0].is_default, false);
  assert.equal(merged.sku_versions[1].code, 'SKU-V2');
  assert.equal(merged.sku_versions[1].is_default, true);
  assert.equal(merged.sku_versions[1].label, '2026 Price Update');
  assert.equal(merged.topLevelDbFields.code, 'SKU-V2');
  assert.equal(merged.topLevelDbFields.price_with_vat, 61.6);

  // Switch Default back to V1 and verify scanner resolution mirrors V1
  const persistedRow = {
    ...existingRow,
    ...merged.topLevelDbFields,
    sku_versions: merged.sku_versions,
    default_version_id: merged.default_version_id
  };
  const v1Id = merged.sku_versions[0].version_id;
  const switched = switchDefaultProductVersion(persistedRow, v1Id);

  assert.equal(switched.default_version_id, v1Id);
  assert.equal(switched.topLevelDbFields.code, 'SKU-V1');
  assert.equal(switched.topLevelDbFields.name, 'Bonita Tissue 200s (Old)');
  assert.equal(switched.topLevelDbFields.price_with_vat, 56);

  const scannedProduct = applyDefaultVersionToProduct({
    ...persistedRow,
    ...switched.topLevelDbFields,
    sku_versions: switched.sku_versions,
    default_version_id: switched.default_version_id
  });
  assert.equal(scannedProduct.code, 'SKU-V1');
  assert.equal(scannedProduct.price_with_vat, 56);
  assert.equal(scannedProduct.versionsCount, 2);
});

test('Case A: Update-in-place mode modifies active default without adding duplicate history entry', () => {
  const existingRow = {
    id: 203,
    barcode: '4800016645001',
    code: 'SKU-TYPO',
    name: 'Sample Item Typo',
    price: 10,
    price_with_vat: 11.2,
    supplier_name: 'Savemore',
    unit_name: 'pc'
  };

  const merged = mergeProductVersionOnSave(
    existingRow,
    { code: 'SKU-FIXED', name: 'Sample Item Fixed' },
    { mode: 'update_in_place' }
  );

  assert.equal(merged.addedNewVersion, false);
  assert.equal(merged.sku_versions.length, 1);
  assert.equal(merged.sku_versions[0].code, 'SKU-FIXED');
  assert.equal(merged.topLevelDbFields.name, 'Sample Item Fixed');
});

test('Case A: Re-saving an unchanged product never creates duplicate versions even if mode is new_version', () => {
  const existingRow = {
    id: 205,
    barcode: '4800016645099',
    code: '0956P',
    name: "0956P Today's Fruit Cocktail 432g x1",
    price: 45,
    price_with_vat: 50.4,
    supplier_name: 'Pingcon Trading',
    brand_name: "Today's [Pcs/Cs:24]",
    unit_name: 'pc'
  };

  let row = existingRow;
  for (let i = 0; i < 4; i++) {
    const merged = mergeProductVersionOnSave(
      row,
      {
        code: '0956P',
        name: "0956P Today's Fruit Cocktail 432g x1",
        price: 45,
        price_with_vat: 50.4,
        supplier_name: 'Pingcon Trading',
        brand_name: "Today's [Pcs/Cs:24]",
        unit_name: 'pc',
        pieces_per_case: 24
      },
      { mode: 'new_version', updatedBy: 'Admin QA' }
    );

    assert.equal(merged.addedNewVersion, false, `Save #${i + 1} should not append a duplicate version`);
    assert.equal(merged.sku_versions.length, 1, `Save #${i + 1} should keep exactly 1 version`);
    row = {
      ...row,
      ...merged.topLevelDbFields,
      sku_versions: merged.sku_versions,
      default_version_id: merged.default_version_id
    };
  }
});

test('Case A: Deleting active Default version is refused; deleting historical version succeeds', () => {
  const row = {
    id: 204,
    barcode: '4800016645002',
    sku_versions: [
      { version_id: 'v1', code: 'OLD', name: 'Old Name', price: 10, price_with_vat: 11.2, is_default: false },
      { version_id: 'v2', code: 'NEW', name: 'New Name', price: 12, price_with_vat: 13.44, is_default: true }
    ],
    default_version_id: 'v2'
  };

  assert.throws(() => deleteProductVersionFromList(row, 'v2'), /Cannot remove the active Default version/);

  const afterDel = deleteProductVersionFromList(row, 'v1');
  assert.equal(afterDel.sku_versions.length, 1);
  assert.equal(afterDel.sku_versions[0].version_id, 'v2');
  assert.equal(afterDel.default_version_id, 'v2');
});

test('Case B: Cross-barcode SKU linking handles both explicit Old/New links and chronological fallback', () => {
  const products = [
    // Explicit pair
    {
      id: 1,
      barcode: '1111111111',
      code: 'SKU-SHARED-A',
      name: 'Item A',
      barcode_role: 'old',
      replaced_by_barcode: '2222222222',
      created_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 2,
      barcode: '2222222222',
      code: 'SKU-SHARED-A',
      name: 'Item A',
      barcode_role: 'new',
      replaces_barcode: '1111111111',
      created_at: '2026-06-01T00:00:00Z'
    },
    // Legacy pair without explicit barcode_role (chronological fallback)
    {
      id: 3,
      barcode: '3333333333',
      code: 'SKU-SHARED-B',
      name: 'Item B',
      created_at: '2025-05-01T00:00:00Z'
    },
    {
      id: 4,
      barcode: '4444444444',
      code: 'SKU-SHARED-B',
      name: 'Item B',
      created_at: '2026-05-01T00:00:00Z'
    },
    // Standalone unique SKU
    {
      id: 5,
      barcode: '5555555555',
      code: 'SKU-UNIQUE',
      name: 'Item C',
      created_at: '2026-05-01T00:00:00Z'
    }
  ];

  const rels = buildSkuBarcodeRelationships(products);

  const relOldA = rels.byBarcode.get('1111111111');
  const relNewA = rels.byBarcode.get('2222222222');
  assert.equal(relOldA.role, 'old');
  assert.deepEqual(relOldA.replacedByBarcodes, ['2222222222']);
  assert.equal(relNewA.role, 'new');
  assert.deepEqual(relNewA.replacesBarcodes, ['1111111111']);

  const relOldB = rels.byBarcode.get('3333333333');
  const relNewB = rels.byBarcode.get('4444444444');
  assert.equal(relOldB.role, 'old');
  assert.deepEqual(relOldB.replacedByBarcodes, ['4444444444']);
  assert.equal(relNewB.role, 'new');
  assert.deepEqual(relNewB.replacesBarcodes, ['3333333333']);

  const relUnique = rels.byBarcode.get('5555555555');
  assert.equal(relUnique.isSharedSku, false);
  assert.equal(relUnique.role, 'active');
});
