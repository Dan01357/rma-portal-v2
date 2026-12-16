import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function createStatefulMock(page, { role = 'super_admin' } = {}) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const mockAdminUser = {
    id: 2,
    name: role === 'super_admin' ? 'Danilo Alvaro Jr. (Super Admin)' : 'Warehouse Staff',
    email: role === 'super_admin' ? 'finance2@keysysincorporated.com' : 'staff@keysysincorporated.com',
    role,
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
      email: mockAdminUser.email,
      user_metadata: { full_name: mockAdminUser.name, email: mockAdminUser.email }
    }
  };

  const state = {
    products: [
      {
        id: 801,
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        price: 25,
        price_with_vat: 28,
        supplier_name: 'Mondelez',
        brand_name: 'Oishi [Pcs/Cs:24]',
        unit_name: 'pc',
        is_verified: true,
        sku_versions: [
          {
            version_id: 'v_801',
            code: 'OIS-060',
            name: 'Oishi Prawn Crackers 60g',
            price: 25,
            price_with_vat: 28,
            supplier_name: 'Mondelez',
            brand_name: 'Oishi',
            unit_name: 'pc',
            pieces_per_case: 24,
            is_default: true,
            label: 'Initial Version',
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z'
          }
        ],
        default_version_id: 'v_801',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z'
      }
    ],
    reports: [
      {
        id: 901,
        rma_number: 'RMA-2026-901',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 4,
        supplier_name: null,
        store_branch: 'SM Megamall',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Damaged Packaging',
        photos: [],
        created_at: '2026-12-15T01:00:00Z'
      },
      {
        id: 902,
        rma_number: 'RMA-2026-902',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 2,
        supplier_name: null,
        store_branch: 'Robinsons Galleria',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Expired',
        photos: [],
        created_at: '2026-12-15T02:00:00Z'
      },
      // 3 Pending RMAs sharing exact unknown barcode 4800888777666
      {
        id: 903,
        rma_number: 'RMA-2026-903',
        rma_type: 'customer_inbound',
        barcode: '4800888777666',
        code: null,
        name: 'Nissin Cup Noodles Seafood 60g',
        quantity: 3,
        supplier_name: null,
        store_branch: 'SM North EDSA',
        price: 0,
        price_with_vat: 0,
        unit_name: 'pc',
        status: 'pending_admin_details',
        reason: 'Damaged Packaging',
        photos: [],
        created_at: '2026-12-15T03:00:00Z'
      },
      {
        id: 904,
        rma_number: 'RMA-2026-904',
        rma_type: 'supplier_outbound',
        barcode: '4800888777666',
        code: null,
        name: 'Nissin Cup Noodles Seafood 60g',
        quantity: 5,
        supplier_name: 'Pending Assignment',
        store_branch: null,
        price: 0,
        price_with_vat: 0,
        unit_name: 'pc',
        status: 'pending_admin_details',
        reason: 'Expired',
        photos: [],
        created_at: '2026-12-15T04:00:00Z'
      },
      {
        id: 905,
        rma_number: 'RMA-2026-905',
        rma_type: 'customer_inbound',
        barcode: '4800888777666',
        code: null,
        name: 'Nissin Cup Noodles Seafood 60g',
        quantity: 1,
        supplier_name: null,
        store_branch: 'SM Aura',
        price: 0,
        price_with_vat: 0,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Wrong Item',
        photos: [],
        created_at: '2026-12-15T05:00:00Z'
      }
    ],
    nextId: 1000
  };

  async function install({ authenticated = true, testMode = false } = {}) {
    await page.addInitScript(({ user, session, key, isAuth, isTest }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', isTest ? 'true' : 'false');
        window.localStorage.setItem('rma_reporter_name', 'Warehouse Tester');
        window.localStorage.setItem('rma_reporter_contact', 'tester@example.com');
        if (!isAuth) {
          window.localStorage.removeItem('rma_portal_admin_session');
          window.localStorage.removeItem('rma_quick_auth_admin');
        }
      } catch {}
    }, { user: mockAdminUser, session: mockSupabaseSession, key: authStorageKey, isAuth: authenticated, isTest: testMode });

    await page.route('**/api/v1/products/lookup**', async (route) => {
      const url = new URL(route.request().url());
      const barcode = url.searchParams.get('barcode');
      const search = url.searchParams.get('search');

      if (barcode) {
        const clean = barcode.trim();
        const prod = state.products.find((p) => p.barcode === clean);
        if (prod) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, found: true, source: 'database', product: prod })
          });
        }
        const prevReport = state.reports.find((r) => r.barcode === clean && r.name);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            found: false,
            confirmedUnregistered: true,
            product: null,
            previousPendingReport: prevReport ? { name: prevReport.name, unit_name: prevReport.unit_name } : null
          })
        });
      }

      if (search) {
        const q = search.trim().toLowerCase();
        const matches = state.products.filter(
          (p) =>
            String(p.barcode || '').toLowerCase().includes(q) ||
            String(p.code || '').toLowerCase().includes(q) ||
            String(p.name || '').toLowerCase().includes(q)
        );
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, count: matches.length, products: matches })
        });
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, products: [] })
      });
    });

    await page.route('**/api/send-email**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) })
    );

    await page.route('**/*.laravel.cloud/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) })
    );

    await page.route('**/*.supabase.co/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();
      const pathname = url.pathname;
      const acceptHeader = req.headers()['accept'] || '';
      const wantsSingle = acceptHeader.includes('vnd.pgrst.object+json');

      if (pathname.includes('/auth/v1/user')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockSupabaseSession.user)
        });
      }

      if (pathname.includes('/auth/v1/')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockSupabaseSession)
        });
      }

      if (pathname.includes('/rest/v1/admin_users') || pathname.includes('/rest/v1/users')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(wantsSingle ? mockAdminUser : [mockAdminUser])
        });
      }

      if (pathname.includes('/rest/v1/products')) {
        if (method === 'GET') {
          let rows = [...state.products];
          const idParam = url.searchParams.get('id');
          const bcParam = url.searchParams.get('barcode');
          if (idParam?.startsWith('eq.')) {
            const idVal = Number(idParam.slice(3));
            rows = rows.filter((p) => Number(p.id) === idVal);
          } else if (idParam?.startsWith('neq.')) {
            const idVal = Number(idParam.slice(4));
            rows = rows.filter((p) => Number(p.id) !== idVal);
          }
          if (bcParam?.startsWith('eq.')) {
            const bcVal = bcParam.slice(3);
            rows = rows.filter((p) => String(p.barcode) === bcVal);
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? (rows[0] || null) : rows)
          });
        }
        if (method === 'PATCH') {
          const patch = req.postDataJSON() || {};
          const idParam = url.searchParams.get('id');
          const bcParam = url.searchParams.get('barcode');
          const updated = [];
          state.products = state.products.map((p) => {
            const matchId = idParam?.startsWith('eq.') && Number(p.id) === Number(idParam.slice(3));
            const matchBc = bcParam?.startsWith('eq.') && String(p.barcode) === bcParam.slice(3);
            if (matchId || matchBc) {
              const next = { ...p, ...patch };
              updated.push(next);
              return next;
            }
            return p;
          });
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? (updated[0] || null) : updated)
          });
        }
        if (method === 'POST') {
          const raw = req.postDataJSON();
          const list = Array.isArray(raw) ? raw : [raw];
          const inserted = list.map((item) => ({ id: ++state.nextId, ...item }));
          state.products.unshift(...inserted);
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? inserted[0] : inserted)
          });
        }
      }

      if (pathname.includes('/rest/v1/rma_reports')) {
        if (method === 'GET') {
          let rows = [...state.reports];
          const bcParam = url.searchParams.get('barcode');
          const idParam = url.searchParams.get('id');
          if (bcParam?.startsWith('eq.')) {
            const bcVal = bcParam.slice(3);
            rows = rows.filter((r) => String(r.barcode) === bcVal);
          }
          if (idParam?.startsWith('in.(')) {
            const ids = idParam.slice(4, -1).split(',').map((v) => String(v).trim());
            rows = rows.filter((r) => ids.includes(String(r.id)));
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? (rows[0] || null) : rows)
          });
        }
        if (method === 'POST') {
          const raw = req.postDataJSON();
          const list = Array.isArray(raw) ? raw : [raw];
          const inserted = list.map((item) => ({
            id: ++state.nextId,
            created_at: new Date().toISOString(),
            ...item
          }));
          state.reports.unshift(...inserted);
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? inserted[0] : inserted)
          });
        }
        if (method === 'PATCH') {
          const patch = req.postDataJSON() || {};
          const idParam = url.searchParams.get('id');
          const bcParam = url.searchParams.get('barcode');
          const updated = [];
          state.reports = state.reports.map((r) => {
            let match = false;
            if (idParam?.startsWith('eq.')) {
              match = String(r.id) === idParam.slice(3);
            } else if (idParam?.startsWith('in.(')) {
              const ids = idParam.slice(4, -1).split(',').map((v) => String(v).trim());
              match = ids.includes(String(r.id));
            } else if (bcParam?.startsWith('eq.')) {
              match = String(r.barcode) === bcParam.slice(3);
            }
            if (match) {
              const next = { ...r, ...patch };
              updated.push(next);
              return next;
            }
            return r;
          });
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? (updated[0] || null) : updated)
          });
        }
      }

      if (pathname.includes('/rest/v1/rma_settings') || pathname.includes('/rest/v1/credit_memos') || pathname.includes('/rest/v1/supplier_debit_claims')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(wantsSingle ? null : [])
        });
      }

      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });
  }

  return { state, install };
}

test('Feature 4 (Public Portal): Unregistered barcode auto-populates description from prior pending report', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mock = createStatefulMock(page);
  await mock.install({ authenticated: true, testMode: false });

  await page.goto('/?mode=test', { waitUntil: 'domcontentloaded' });

  const barcodeInput = page.getByTestId('intake-barcode-input');
  await expect(barcodeInput).toBeVisible({ timeout: 15000 });
  await barcodeInput.fill('4800888777666');
  await barcodeInput.press('Enter');

  const banner = page.getByTestId('barcode-unregistered-banner');
  await expect(banner).toBeVisible({ timeout: 10000 });
  await expect(banner).toContainText('Previously reported description auto-filled');

  const nameInput = page.getByTestId('intake-item-name-input');
  await expect(nameInput).toHaveValue('Nissin Cup Noodles Seafood 60g');
});

test('Features 1, 2, 3, and 5 (Admin Portal): Supplier clear -> Pending Assignment, Barcode SKU AutoSuggest, Batch Live-to-Test Clone, & Exact-Barcode Batch SKU Assignment', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mock = createStatefulMock(page, { role: 'super_admin' });
  await mock.install({ authenticated: true, testMode: false });

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /Saved Products/i }).first()).toBeVisible({ timeout: 20000 });

  // --- FEATURE 1: Saved Products -> Clear Supplier -> "Pending Assignment" ---
  await page.getByRole('button', { name: /Saved Products/i }).first().click();
  await expect(page.getByText('Oishi Prawn Crackers 60g')).toBeVisible({ timeout: 10000 });

  // Open Edit modal for Oishi Prawn Crackers 60g
  await page.locator('button[title="Edit product"]').first().click();
  await expect(page.getByText('Edit Product Details')).toBeVisible({ timeout: 10000 });

  // Clear Supplier Name input & save
  const supplierInput = page.locator('input[placeholder*="Savemore" i]').first();
  await expect(supplierInput).toHaveValue('Mondelez');
  await supplierInput.fill('');
  await page.getByRole('button', { name: /Save Changes/i }).click();

  // Verify Saved Products immediately displays "Pending Assignment"
  await expect(page.locator('[data-testid="product-suppliers-single"]').first()).toContainText('Pending Assignment', { timeout: 10000 });
  expect(mock.state.products[0].supplier_name).toBe('Pending Assignment');

  // --- FEATURE 2: Admin SKU Matching by Barcode in ProductEditModal ---
  await page.getByRole('button', { name: /Add Product/i }).click();
  const barcodeAutoInput = page.locator('[data-testid="product-edit-barcode-input"]');
  await expect(barcodeAutoInput).toBeVisible({ timeout: 5000 });
  await barcodeAutoInput.fill('48001941');
  const dropdown = page.locator('[data-testid="product-autosuggest-dropdown"]');
  await expect(dropdown).toBeVisible({ timeout: 5000 });
  await dropdown.locator('[data-testid="product-autosuggest-item"]').first().click();
  await expect(barcodeAutoInput).toHaveValue('4800194114516');
  await page.getByRole('button', { name: /Cancel/i }).first().click();

  // --- FEATURE 5: Awaiting SKU Queue -> Batch-Assign SKU by Exact Barcode ---
  await page.getByRole('button', { name: /Awaiting SKU/i }).first().click();
  await expect(page.locator('[data-testid="pending-shared-barcode-badge"]').first()).toContainText('3 RMAs share this barcode', { timeout: 10000 });

  // Open Enter Details on one of the 3 shared-barcode RMAs
  await page.getByRole('button', { name: /Enter Details/i }).first().click();
  await expect(page.locator('[data-testid="pending-batch-sku-banner"]')).toContainText('3 pending RMAs share exact barcode 4800888777666');

  // Fill SKU and trigger confirmation step
  const skuInput = page.locator('input[placeholder*="P124124141" i]').first();
  await skuInput.fill('NIS-CUP-060');
  const submitBtn = page.locator('[data-testid="pending-barcode-submit-btn"]');
  await expect(submitBtn).toContainText('Save & Update 3 RMAs');
  await submitBtn.click();

  // Confirm box appears showing exact count before committing
  await expect(page.locator('[data-testid="pending-batch-confirm-box"]')).toContainText('3 pending RMAs');
  await expect(submitBtn).toContainText('Confirm & Update All 3 RMAs');
  await submitBtn.click();

  await expect(page.getByText(/Updated all 3 pending RMAs/i)).toBeVisible({ timeout: 10000 });
  const updatedBatch = mock.state.reports.filter((r) => r.barcode === '4800888777666');
  expect(updatedBatch.every((r) => r.code === 'NIS-CUP-060')).toBe(true);
  // Customer Hub RMA supplier_name strictly untouched (remains null)
  expect(updatedBatch.find((r) => r.id === 903).supplier_name).toBeNull();

  // --- FEATURE 3: Test Mode Sandbox -> Multi-Select Live-to-Test Batch Cloning ---
  await page.getByRole('button', { name: /Test Mode Sandbox/i }).first().click();
  await page.locator('[data-testid="sandbox-import-from-live-btn"]').click();
  await expect(page.locator('[data-testid="clone-from-live-modal"]')).toBeVisible({ timeout: 10000 });

  await page.locator('[data-testid="clone-live-checkbox-RMA-2026-901"]').check();
  await page.locator('[data-testid="clone-live-checkbox-RMA-2026-902"]').check();

  await expect(page.locator('[data-testid="clone-batch-action-bar"]')).toBeVisible();
  await expect(page.locator('[data-testid="clone-batch-submit-btn"]')).toContainText('Clone Selected (2) to Test Mode');
  await page.locator('[data-testid="clone-batch-submit-btn"]').click();

  await expect(page.locator('[data-testid="clone-batch-result-banner"]')).toContainText('Cloned 2 of 2 Live records to Test Mode', { timeout: 10000 });
  const clonedTestReports = mock.state.reports.filter((r) => String(r.rma_number || '').includes('-TEST-'));
  expect(clonedTestReports.length).toBe(2);
  expect(new Set(clonedTestReports.map((r) => r.rma_number)).size).toBe(2);
});
