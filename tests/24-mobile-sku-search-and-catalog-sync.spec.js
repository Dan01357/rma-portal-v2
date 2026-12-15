import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function createStatefulCatalogMock(page) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const mockAdminUser = {
    id: 2,
    name: 'Danilo Alvaro Jr. (Super Admin)',
    email: 'finance2@keysysincorporated.com',
    role: 'super_admin',
    department: 'Finance Systems / IT',
    is_active: true
  };

  const mockSupabaseSession = {
    access_token: 'mock-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'mock-refresh-token',
    user: {
      id: '7c55fc98-0f3e-4118-a42a-e8cb7786e263',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'finance2@keysysincorporated.com',
      user_metadata: { full_name: mockAdminUser.name, email: mockAdminUser.email }
    }
  };

  const state = {
    products: [
      {
        id: 701,
        barcode: '4800016644999',
        code: '0956P',
        name: "Today's Mixed Fruits 432g",
        price: 45,
        price_with_vat: 50.4,
        supplier_name: 'Pingcon Trading',
        brand_name: "Today's [Pcs/Cs:24]",
        unit_name: 'pc',
        is_verified: true,
        sku_versions: [
          {
            version_id: 'v_initial_701',
            code: '0956P',
            name: "Today's Mixed Fruits 432g",
            price: 45,
            price_with_vat: 50.4,
            supplier_name: 'Pingcon Trading',
            brand_name: "Today's",
            unit_name: 'pc',
            pieces_per_case: 24,
            is_default: true,
            label: 'Initial Version',
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z'
          }
        ],
        default_version_id: 'v_initial_701',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z'
      }
    ],
    reports: [
      {
        id: 501,
        rma_number: 'RMA-2026-501',
        rma_type: 'customer_inbound',
        barcode: '4800016644999',
        code: '0956P',
        name: "Today's Mixed Fruits 432g",
        quantity: 6,
        supplier_name: null,
        store_branch: 'SM Megamall',
        price: 45,
        price_with_vat: 50.4,
        unit_name: 'pc',
        status: 'approved',
        reason: 'Damaged Packaging',
        photos: [],
        created_at: '2026-12-10T01:00:00Z'
      },
      {
        id: 502,
        rma_number: 'RMA-2026-502',
        rma_type: 'supplier_outbound',
        barcode: '4800016644999',
        code: '',
        name: "Today's Mixed Fruits 432g",
        quantity: 12,
        supplier_name: 'Pingcon Trading',
        price: 45,
        price_with_vat: 50.4,
        unit_name: 'pc',
        status: 'under_inspection',
        reason: 'Expired',
        photos: [],
        created_at: '2026-12-11T01:00:00Z'
      },
      {
        id: 503,
        rma_number: 'RMA-2026-503',
        rma_type: 'customer_inbound',
        barcode: '4800016644999',
        code: 'LEGACY-SKU-1',
        name: 'Legacy Variant Must Not Change',
        quantity: 2,
        supplier_name: null,
        store_branch: 'Robinsons Galleria',
        price: 30,
        price_with_vat: 33.6,
        unit_name: 'pc',
        status: 'completed',
        reason: 'Damaged Packaging',
        photos: [],
        created_at: '2026-12-05T01:00:00Z'
      }
    ],
    productPatches: [],
    rmaPatches: [],
    emailsSent: [],
    lookupSearchQueries: []
  };

  const setup = async () => {
    await page.addInitScript(({ authKey, supaSession, adminUser }) => {
      window.localStorage.setItem(authKey, JSON.stringify(supaSession));
      window.localStorage.setItem(
        'rma_portal_admin_session',
        JSON.stringify({ ...adminUser, loggedInAt: new Date().toISOString() })
      );
      window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
      window.localStorage.setItem('rma_portal_test_mode', 'false');
    }, { authKey: authStorageKey, supaSession: mockSupabaseSession, adminUser: mockAdminUser });

    await page.route('**/*.supabase.co/**', async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();

      if (url.includes('/auth/v1/user')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession.user) });
      }
      if (url.includes('/auth/v1/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
      }
      if (url.includes('/rest/v1/admin_users')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([mockAdminUser]) });
      }

      if (url.includes('/rest/v1/products')) {
        const parsed = new URL(url);
        const idEq = parsed.searchParams.get('id');
        const idNeq = parsed.searchParams.get('id')?.startsWith('neq.') ? parsed.searchParams.get('id') : null;
        const bcEq = parsed.searchParams.get('barcode');

        if (method === 'GET') {
          let rows = [...state.products];
          if (idEq?.startsWith('eq.')) {
            const targetId = Number(idEq.slice(3));
            rows = rows.filter((p) => Number(p.id) === targetId);
          }
          if (idNeq?.startsWith('neq.')) {
            const excludeId = Number(idNeq.slice(4));
            rows = rows.filter((p) => Number(p.id) !== excludeId);
          }
          if (bcEq?.startsWith('eq.')) {
            const targetBc = bcEq.slice(3);
            rows = rows.filter((p) => String(p.barcode) === targetBc);
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` },
            body: JSON.stringify(rows)
          });
        }

        if (method === 'PATCH') {
          const patch = req.postDataJSON();
          state.productPatches.push(patch);
          const targetId = idEq?.startsWith('eq.') ? Number(idEq.slice(3)) : null;
          state.products = state.products.map((p) =>
            (targetId === null || Number(p.id) === targetId) ? { ...p, ...patch } : p
          );
          const updated = state.products.filter((p) => targetId === null || Number(p.id) === targetId);
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated) });
        }
      }

      if (url.includes('/rest/v1/rma_reports')) {
        const parsed = new URL(url);
        const bcEq = parsed.searchParams.get('barcode');
        const idIn = parsed.searchParams.get('id');

        if (method === 'GET') {
          let rows = [...state.reports];
          if (bcEq?.startsWith('eq.')) {
            const targetBc = bcEq.slice(3);
            rows = rows.filter((r) => String(r.barcode) === targetBc);
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` },
            body: JSON.stringify(rows)
          });
        }

        if (method === 'PATCH') {
          const patch = req.postDataJSON();
          let targetIds = [];
          if (idIn?.startsWith('in.(') && idIn.endsWith(')')) {
            targetIds = idIn.slice(4, -1).split(',').map((s) => Number(s.trim()));
          }
          state.rmaPatches.push({ targetIds, patch });
          state.reports = state.reports.map((r) =>
            targetIds.includes(Number(r.id)) ? { ...r, ...patch } : r
          );
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        }
      }

      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.route('**/api/v1/products/lookup**', async (route) => {
      const parsed = new URL(route.request().url());
      const search = (parsed.searchParams.get('search') || '').trim();
      state.lookupSearchQueries.push(search);

      if (search.includes('4800194114516')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            count: 3,
            products: [
              {
                id: 'db-1',
                barcode: '4800194114516',
                code: 'OIS-060',
                name: 'Oishi Prawn Crackers 60g (Saved)',
                price: 18,
                priceWithVat: 20.16,
                supplierName: 'Liwayway Marketing',
                unitName: 'pc',
                source: 'database'
              },
              {
                id: 'erp-1',
                barcode: '4800194114516',
                code: '0956P',
                name: "0956P Today's Fruit Cocktail 432g x1",
                price: 45,
                priceWithVat: 50.4,
                supplierName: 'Pingcon Trading',
                unitName: 'pc',
                source: 'erply_api'
              },
              {
                id: 'erp-2',
                barcode: '4800194114516',
                code: '0957P',
                name: "0957P Today's Mixed Fruits 836g x1",
                price: 85,
                priceWithVat: 95.2,
                supplierName: 'Pingcon Trading',
                unitName: 'pc',
                source: 'erply_api'
              }
            ]
          })
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, count: 0, products: [] }) });
    });

    await page.route('**/api/send-email**', async (route) => {
      state.emailsSent.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });

    await page.route('**/*.laravel.cloud/**', async (route) => {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    });
  };

  return { state, setup };
}

test('Mobile ProductAutoSuggest: barcode search returns Saved + Coworker API matches; touch-scroll never selects; stationary tap selects', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  const unexpectedErrors = [];
  page.on('pageerror', (err) => unexpectedErrors.push(err.message));

  const { state, setup } = createStatefulCatalogMock(page);
  await setup();

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Admin Portal/i }).click();

  // On mobile, Admin defaults to Saved Products; click Add Product directly
  await page.getByRole('button', { name: /Add Product/i }).first().click();

  // Type a barcode into Product Name ProductAutoSuggest input
  const nameInput = page.locator('input[placeholder*="Oishi Popcorn"]');
  await expect(nameInput).toBeVisible();
  await nameInput.fill('4800194114516');

  const dropdown = page.getByTestId('product-autosuggest-dropdown');
  await expect(dropdown).toBeVisible({ timeout: 5000 });
  const items = dropdown.getByTestId('product-autosuggest-item');
  await expect(items).toHaveCount(3);
  await expect(dropdown).toContainText('Master Catalog');
  await expect(dropdown).toContainText('Erply Catalog');
  await expect(dropdown).toContainText("0956P Today's Fruit Cocktail 432g x1");
  expect(state.lookupSearchQueries.some((q) => q === '4800194114516')).toBeTruthy();

  // Simulate a touch-scroll gesture (vertical drag > 8px) on item #2 -> MUST NOT select or close dropdown
  const secondItem = items.nth(1);
  await secondItem.evaluate((el) => {
    const makeTouch = (y) => new Touch({ identifier: 1, target: el, clientX: 150, clientY: y, pageX: 150, pageY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [makeTouch(320)], changedTouches: [makeTouch(320)] }));
    el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [makeTouch(250)], changedTouches: [makeTouch(250)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [makeTouch(250)] }));
  });

  // Dropdown must remain open and input value must still be the typed barcode (not selected!)
  await expect(dropdown).toBeVisible();
  await expect(nameInput).toHaveValue('4800194114516');

  // Now simulate an intentional stationary tap (0px movement) on item #2 -> MUST select & populate
  await secondItem.evaluate((el) => {
    const makeTouch = (y) => new Touch({ identifier: 2, target: el, clientX: 150, clientY: y, pageX: 150, pageY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [makeTouch(320)], changedTouches: [makeTouch(320)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [makeTouch(320)] }));
  });

  await expect(dropdown).toBeHidden();
  await expect(nameInput).toHaveValue("0956P Today's Fruit Cocktail 432g x1");
  expect(unexpectedErrors).toEqual([]);

  await context.close();
});

test('Admin Catalog Edit: unchanged re-save creates zero duplicate versions; edited description propagates to linked RMAs without email spam or cross-SKU corruption', async ({ page }) => {
  const unexpectedErrors = [];
  page.on('pageerror', (err) => unexpectedErrors.push(err.message));

  const { state, setup } = createStatefulCatalogMock(page);
  await setup();

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Admin Portal/i }).click();
  await page.locator('[data-sidebar-item="products"], button:has-text("Saved Products")').first().click();

  // 1. Open Edit Product modal for Today's Mixed Fruits 432g and save UNCHANGED twice
  for (let i = 0; i < 2; i++) {
    await page.locator('button[title="Edit product"], button[title="Edit product details & photo"]').first().click();
    await expect(page.getByTestId('product-versioning-section')).toBeVisible();
    await page.getByRole('button', { name: /Save Changes/i }).click();
    await expect(page.getByTestId('product-versioning-section')).toBeHidden({ timeout: 5000 });
  }

  // Assert no duplicate versions were created (strictly 1 version, brand preserved)
  expect(state.products[0].sku_versions).toHaveLength(1);
  expect(state.products[0].brand_name).toContain("Today's");
  expect(state.emailsSent).toHaveLength(0);

  // 2. Edit Product Name -> Save Changes and verify linked RMA propagation
  await page.locator('button[title="Edit product"], button[title="Edit product details & photo"]').first().click();
  const nameInput = page.locator('input[placeholder*="Oishi Popcorn"]');
  await nameInput.fill("0956P Today's Fruit Cocktail 432g x1");
  await page.getByRole('button', { name: /Save Changes/i }).click();
  await expect(page.getByTestId('product-versioning-section')).toBeHidden({ timeout: 5000 });

  // Wait for async rma_reports sync PATCHes to complete
  await expect.poll(() => state.reports.find((r) => r.id === 501)?.name).toBe("0956P Today's Fruit Cocktail 432g x1");
  await expect.poll(() => state.reports.find((r) => r.id === 502)?.name).toBe("0956P Today's Fruit Cocktail 432g x1");

  // Verify Customer Hub RMA #501 preserved status & never got supplier_name backfilled
  const rma501 = state.reports.find((r) => r.id === 501);
  expect(rma501.status).toBe('approved');
  expect(rma501.supplier_name).toBeNull();

  // Verify Supplier RTV RMA #502 got canonical name + SKU and preserved status
  const rma502 = state.reports.find((r) => r.id === 502);
  expect(rma502.code).toBe('0956P');
  expect(rma502.status).toBe('under_inspection');
  expect(rma502.supplier_name).toBe('Pingcon Trading');

  // Verify Different-SKU historical RMA #503 on the same barcode was NOT touched
  const rma503 = state.reports.find((r) => r.id === 503);
  expect(rma503.name).toBe('Legacy Variant Must Not Change');
  expect(rma503.code).toBe('LEGACY-SKU-1');
  expect(rma503.status).toBe('completed');

  // Verify zero duplicate RMA alert emails were dispatched for already-inspected RMAs
  expect(state.emailsSent).toHaveLength(0);
  expect(unexpectedErrors).toEqual([]);
});
