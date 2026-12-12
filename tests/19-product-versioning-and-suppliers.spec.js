import { test, expect } from '@playwright/test';
import { gotoAdmin, navigateAdminSidebar } from './helpers/testUtils.js';
import {
  applyDefaultVersionToProduct,
  mergeProductVersionOnSave,
  switchDefaultProductVersion
} from '../src/utils/productVersioning.js';

function createInitialMockCatalog() {
  return [
    {
      id: 9001,
      barcode: '4800999000111',
      code: 'SKU-SINGLE-SUP',
      name: 'Single Supplier Crackers 50g',
      price: 20,
      price_with_vat: 22.4,
      supplier_name: 'Liwayway Marketing',
      unit_name: 'pc',
      is_verified: true,
      sku_versions: [],
      default_version_id: null,
      barcode_role: 'active',
      replaces_barcode: null,
      replaced_by_barcode: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 9002,
      barcode: '4800999000222',
      code: 'SKU-MULTI-SUP',
      name: 'Multi Supplier Tissue Pack',
      price: 45,
      price_with_vat: 50.4,
      supplier_name: 'Bonita Mills',
      unit_name: 'pc',
      is_verified: true,
      sku_versions: [],
      default_version_id: null,
      barcode_role: 'active',
      replaces_barcode: null,
      replaced_by_barcode: null,
      created_at: '2026-02-01T00:00:00.000Z',
      updated_at: '2026-02-01T00:00:00.000Z'
    },
    {
      id: 9003,
      barcode: '4800999000333',
      code: 'SKU-CASEA-V1',
      name: 'Case A Original Noodle Cup',
      price: 30,
      price_with_vat: 33.6,
      supplier_name: 'Monde Nissin',
      unit_name: 'pc',
      is_verified: true,
      sku_versions: [],
      default_version_id: null,
      barcode_role: 'active',
      replaces_barcode: null,
      replaced_by_barcode: null,
      created_at: '2026-03-01T00:00:00.000Z',
      updated_at: '2026-03-01T00:00:00.000Z'
    },
    {
      id: 9004,
      barcode: '4800999000444',
      code: 'SKU-CASEB-TRANS',
      name: 'Case B Transition Drink 500ml',
      price: 25,
      price_with_vat: 28,
      supplier_name: 'Universal Robina',
      unit_name: 'pc',
      is_verified: true,
      sku_versions: [],
      default_version_id: null,
      barcode_role: 'active',
      replaces_barcode: null,
      replaced_by_barcode: null,
      created_at: '2026-04-01T00:00:00.000Z',
      updated_at: '2026-04-01T00:00:00.000Z'
    }
  ];
}

async function installStatefulCatalogMocks(page, state) {
  let nextId = 9100;

  // Mock Supabase products REST API with stateful in-memory store
  await page.route('**/rest/v1/products**', async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const url = new URL(req.url());

    if (method === 'GET') {
      const idFilter = url.searchParams.get('id');
      const bcFilter = url.searchParams.get('barcode');
      let rows = [...state.products];

      if (idFilter?.startsWith('eq.')) {
        const targetId = Number(idFilter.slice(3));
        rows = rows.filter((p) => Number(p.id) === targetId);
      } else if (idFilter?.startsWith('neq.')) {
        const excludedId = Number(idFilter.slice(4));
        rows = rows.filter((p) => Number(p.id) !== excludedId);
      }

      if (bcFilter?.startsWith('eq.')) {
        const targetBc = bcFilter.slice(3);
        rows = rows.filter((p) => String(p.barcode) === targetBc);
      }

      const accept = req.headers()['accept'] || '';
      if (accept.includes('application/vnd.pgrst.object+json')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rows[0] || null)
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows)
      });
    }

    if (method === 'POST') {
      const rawBody = req.postDataJSON();
      const incoming = Array.isArray(rawBody) ? rawBody[0] : rawBody;
      const created = {
        id: nextId++,
        created_at: new Date().toISOString(),
        ...incoming
      };
      state.products.unshift(created);
      const accept = req.headers()['accept'] || '';
      const payload = accept.includes('application/vnd.pgrst.object+json') ? created : [created];
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(payload)
      });
    }

    if (method === 'PATCH') {
      const patchBody = req.postDataJSON() || {};
      const idFilter = url.searchParams.get('id');
      const bcFilter = url.searchParams.get('barcode');
      const updatedRows = [];
      state.products = state.products.map((p) => {
        const matchId = idFilter?.startsWith('eq.') && Number(p.id) === Number(idFilter.slice(3));
        const matchBc = bcFilter?.startsWith('eq.') && String(p.barcode) === bcFilter.slice(3);
        if (matchId || matchBc) {
          const next = { ...p, ...patchBody };
          updatedRows.push(next);
          return next;
        }
        return p;
      });
      const accept = req.headers()['accept'] || '';
      const payload = accept.includes('application/vnd.pgrst.object+json') ? (updatedRows[0] || null) : updatedRows;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(payload)
      });
    }

    return route.continue();
  });

  // Mock rma_reports so SKU-MULTI-SUP has 3 distinct known suppliers (Bonita Mills + Pingcon Paper + Keysys Supply)
  await page.route('**/rest/v1/rma_reports**', async (route) => {
    const req = route.request();
    if (req.method().toUpperCase() === 'GET') {
      const mockReports = [
        {
          id: 8801,
          rma_number: 'RMA-2026-8801',
          barcode: '4800999000222',
          code: 'SKU-MULTI-SUP',
          name: 'Multi Supplier Tissue Pack',
          supplier_name: 'Pingcon Paper',
          rma_type: 'supplier_outbound',
          status: 'pending',
          created_at: '2026-10-01T00:00:00.000Z'
        },
        {
          id: 8802,
          rma_number: 'RMA-2026-8802',
          barcode: '4800999000222',
          code: 'SKU-MULTI-SUP',
          name: 'Multi Supplier Tissue Pack',
          supplier_name: 'Keysys Supply',
          rma_type: 'supplier_outbound',
          status: 'pending',
          created_at: '2026-10-02T00:00:00.000Z'
        }
      ];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockReports)
      });
    }
    return route.continue();
  });

  // Mock /api/v1/products/lookup to serve the active Default version from our stateful catalog
  await page.route('**/api/v1/products/lookup**', async (route) => {
    const url = new URL(route.request().url());
    const bc = String(url.searchParams.get('barcode') || '').trim();
    const found = state.products.find((p) => String(p.barcode) === bc);
    if (!found) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, found: false, product: null })
      });
    }
    const resolved = applyDefaultVersionToProduct(found);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        found: true,
        source: 'database',
        matchedBy: 'barcode',
        product: {
          ...resolved,
          priceWithVat: resolved.price_with_vat,
          supplierName: resolved.supplier_name,
          unitName: resolved.unit_name
        }
      })
    });
  });
}

test.describe('Batch 2026-12-12C: Multi-Supplier Display & Barcode/SKU Versioning', () => {
  test('1. Multi-supplier display-only polish renders single vs. multi-supplier clearly in Table and Grid views', async ({ page }) => {
    const state = { products: createInitialMockCatalog() };
    await installStatefulCatalogMocks(page, state);

    await gotoAdmin(page);
    await navigateAdminSidebar(page, 'products');
    await expect(page.getByText('Verified Products Catalog')).toBeVisible({ timeout: 20_000 });

    // Single-supplier row
    const singleRow = page.locator('tr', { hasText: '4800999000111' }).first();
    await expect(singleRow.getByTestId('product-suppliers-single')).toBeVisible();
    await expect(singleRow.getByTestId('product-suppliers-single')).toContainText('Liwayway Marketing');

    // Multi-supplier row (3 suppliers: Primary + 1 inline additional + "+1 more" toggle)
    const multiRow = page.locator('tr', { hasText: '4800999000222' }).first();
    await expect(multiRow.getByTestId('product-suppliers-multi')).toBeVisible();
    await expect(multiRow.getByTestId('product-suppliers-multi')).toContainText('3 Suppliers');
    await expect(multiRow.getByTestId('product-supplier-primary')).toContainText('Bonita Mills');
    await expect(multiRow.getByRole('button', { name: /\+1 more/i })).toBeVisible();

    // Expand "+1 more" and confirm third supplier appears
    await multiRow.getByRole('button', { name: /\+1 more/i }).click();
    await expect(multiRow.getByTestId('product-suppliers-multi')).toContainText('Keysys Supply');

    // Switch to Grid Cards view and assert badges render cleanly there too
    await page.getByRole('button', { name: /Grid Cards/i }).click();
    await expect(page.getByTestId('product-suppliers-single').first()).toBeVisible();
    await expect(page.getByTestId('product-suppliers-multi').first()).toBeVisible();
  });

  test('2. Case A: Same-row SKU/price/name versioning + Default switching reflects in barcode scanner auto-fill', async ({ page }) => {
    const state = { products: createInitialMockCatalog() };
    await installStatefulCatalogMocks(page, state);

    await gotoAdmin(page);
    await navigateAdminSidebar(page, 'products');
    await expect(page.getByText('Verified Products Catalog')).toBeVisible({ timeout: 20_000 });

    // Ensure Table view
    const rowsListBtn = page.getByRole('button', { name: /Rows List/i });
    if (await rowsListBtn.isVisible().catch(() => false)) {
      await rowsListBtn.click();
    }

    // Open Edit modal for 4800999000333
    const row = page.locator('tr', { hasText: '4800999000333' }).first();
    await row.locator('button[title="Edit product"]').click();
    await expect(page.getByText('Edit Product Details')).toBeVisible({ timeout: 10_000 });

    // Change Product Name & SKU -> versioning save-mode selector appears
    const nameInput = page.locator('input[placeholder*="Oishi Popcorn"]').first();
    await nameInput.fill('Case A Updated Noodle Cup 2026');
    const skuInput = page.locator('input[placeholder*="SS1742P"]').first();
    await skuInput.fill('SKU-CASEA-V2');

    await expect(page.getByTestId('product-versioning-section')).toBeVisible();
    await page.getByTestId('product-version-label-input').fill('2026 SKU Refresh');
    await page.getByRole('button', { name: /Save Changes/i }).click();

    // Assert SAME barcode stays on 1 row and displays "Default • 2 Versions"
    const updatedRows = page.locator('tr', { hasText: '4800999000333' });
    await expect(updatedRows).toHaveCount(1);
    await expect(updatedRows.first()).toContainText('SKU-CASEA-V2');
    await expect(updatedRows.first().getByTestId('product-versions-badge')).toContainText('Default • 2 Versions');

    // Open Versions Quick Switcher Modal & switch Default back to V1
    await updatedRows.first().getByTestId('product-versions-badge').click();
    const versionsModal = page.getByTestId('barcode-versions-modal');
    await expect(versionsModal).toBeVisible();
    await expect(versionsModal).toContainText('SKU-CASEA-V1');
    await expect(versionsModal).toContainText('SKU-CASEA-V2');

    await versionsModal.getByTestId('version-set-default-btn').first().click();
    await expect(updatedRows.first()).toContainText('SKU-CASEA-V1', { timeout: 10_000 });
    await versionsModal.getByRole('button', { name: 'Done' }).click();

    // Verify scanner intake on "/" automatically prefills using the newly selected Default (SKU-CASEA-V1)
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('input[placeholder*="barcode" i]').first().fill('4800999000333');
    await expect(page.getByText('Case A Original Noodle Cup')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/SKU: SKU-CASEA-V1/)).toBeVisible();
    await expect(page.getByTestId('scanner-default-version-badge')).toContainText('Default Version (2 saved)');
  });

  test('3. Case B: Adding a new barcode with an existing SKU creates a separate row with Old/New Barcode linking', async ({ page }) => {
    const state = { products: createInitialMockCatalog() };
    await installStatefulCatalogMocks(page, state);

    await gotoAdmin(page);
    await navigateAdminSidebar(page, 'products');
    await expect(page.getByText('Verified Products Catalog')).toBeVisible({ timeout: 20_000 });

    const rowsListBtn = page.getByRole('button', { name: /Rows List/i });
    if (await rowsListBtn.isVisible().catch(() => false)) {
      await rowsListBtn.click();
    }

    // Click Add Product and enter a NEW barcode with the SAME SKU as 4800999000444
    await page.getByRole('button', { name: /Add Product/i }).click();
    await expect(page.getByText('Add New Product to Catalog')).toBeVisible();

    await page.locator('input[placeholder*="Oishi Popcorn"]').first().fill('Case B Transition Drink 500ml');
    await page.locator('input[placeholder*="4800016551857"]').first().fill('4800999000555');
    await page.locator('input[placeholder*="SS1742P"]').first().fill('SKU-CASEB-TRANS');

    // Assert Barcode Transition controls appear and pre-select New Barcode replacing 4800999000444
    await expect(page.getByTestId('product-barcode-role-select')).toHaveValue('new');
    await expect(page.getByTestId('product-replaces-barcode-select')).toHaveValue('4800999000444');

    await page.getByRole('button', { name: /Save Product/i }).click();

    // Assert both rows exist with Old Barcode / New Barcode badges
    const newRow = page.locator('tr').filter({ has: page.getByTestId('barcode-role-new') }).first();
    const oldRow = page.locator('tr').filter({ has: page.getByTestId('barcode-role-old') }).first();
    await expect(newRow).toContainText('4800999000555');
    await expect(newRow.getByTestId('barcode-role-new')).toContainText('New Barcode');
    await expect(newRow).toContainText('Old: 4800999000444');
    await expect(oldRow).toContainText('4800999000444');
    await expect(oldRow.getByTestId('barcode-role-old')).toContainText('Old Barcode');
    await expect(oldRow).toContainText('New: 4800999000555');

    // Scan the Old Barcode on "/" and verify non-blocking Old Barcode notice renders while auto-filling cleanly
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('input[placeholder*="barcode" i]').first().fill('4800999000444');
    await expect(page.getByText('Case B Transition Drink 500ml')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('scanner-old-barcode-notice')).toContainText('Old Barcode → New: 4800999000555');
  });
});
