import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv, navigateAdminSidebar } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function setupUiCleanupAndSortMocks(page) {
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
      email: mockAdminUser.email,
      user_metadata: { full_name: mockAdminUser.name, email: mockAdminUser.email }
    }
  };

  const nowIso = new Date().toISOString();

  // Fixtures deliberately give LOWER RMA sequence numbers NEWER created_at and HIGHER id
  // to prove sorting is strictly by numeric RMA sequence (descending), NEVER by date or id.
  const mockReports = [
    {
      id: 9001,
      rma_number: 'RMA-2026-00009-SUPLO',
      rma_type: 'supplier_outbound',
      barcode: '48000090001',
      code: 'SKU-SUP-009',
      name: 'Supplier Item Low Seq Newer Date',
      quantity: 2,
      total_quantity: 2,
      supplier_name: 'Alpha Distributors Inc.',
      price: 100,
      price_with_vat: 112,
      unit_name: 'pc',
      status: 'pending_review',
      disposition: 'Return to supplier for Debit Claim',
      reason: 'Damaged Packaging',
      photos: [],
      ai_document_metadata: {},
      audit_trail: [],
      created_at: '2026-12-18T12:00:00.000Z'
    },
    {
      id: 1001,
      rma_number: 'RMA-2026-00268-SUPHI',
      rma_type: 'supplier_outbound',
      barcode: '48000090002',
      code: 'SKU-SUP-268',
      name: 'Supplier Item High Seq Older Date',
      quantity: 3,
      total_quantity: 3,
      supplier_name: 'Beta Wholesale Corp.',
      price: 150,
      price_with_vat: 168,
      unit_name: 'pc',
      status: 'pending_review',
      disposition: 'Return to supplier for Debit Claim',
      reason: 'Expired / Near Expiry',
      photos: [],
      ai_document_metadata: {},
      audit_trail: [],
      created_at: '2026-12-10T08:00:00.000Z'
    },
    {
      id: 9002,
      rma_number: 'RMA-2026-00009-CUSLO',
      rma_type: 'customer_inbound',
      barcode: '48000090003',
      code: 'SKU-CUS-009',
      name: 'Customer Item Low Seq Newer Date',
      quantity: 1,
      total_quantity: 1,
      store_branch: 'SM Megamall Branch',
      reporter_name: 'Store Staff A',
      price: 80,
      price_with_vat: 89.6,
      unit_name: 'pc',
      status: 'received_at_dock',
      disposition: 'Pending Triage',
      reason: 'Damaged Packaging',
      photos: [],
      ai_document_metadata: {},
      audit_trail: [],
      created_at: '2026-12-18T12:30:00.000Z'
    },
    {
      id: 1002,
      rma_number: 'RMA-2026-00268-CUSHI',
      rma_type: 'customer_inbound',
      barcode: '48000090004',
      code: 'SKU-CUS-268',
      name: 'Customer Item High Seq Older Date',
      quantity: 4,
      total_quantity: 4,
      store_branch: 'Robinsons Galleria',
      reporter_name: 'Store Staff B',
      price: 200,
      price_with_vat: 224,
      unit_name: 'pc',
      status: 'received_at_dock',
      disposition: 'Pending Triage',
      reason: 'Defective / Spoiled',
      photos: [],
      ai_document_metadata: {},
      audit_trail: [],
      created_at: '2026-12-09T07:00:00.000Z'
    }
  ];

  const mockProducts = [
    {
      id: 501,
      barcode: '48000090001',
      code: 'SKU-SUP-009',
      name: 'Catalog Verified Noodles 65g',
      supplier_name: 'Alpha Distributors Inc.',
      price: 100,
      price_with_vat: 112,
      ae_name: 'Juan Dela Cruz',
      created_at: nowIso
    },
    {
      id: 502,
      barcode: '48000090002',
      code: 'SKU-SUP-268',
      name: 'Catalog Verified Biscuits 200g',
      supplier_name: 'Beta Wholesale Corp.',
      price: 150,
      price_with_vat: 168,
      ae_name: 'Maria Santos',
      created_at: nowIso
    }
  ];

  const mockCreditMemos = [
    {
      id: 701,
      credit_memo_number: 'CM-2026-0099',
      rma_number: 'RMA-2026-00009-CUSLO',
      supplier_name: 'SM Megamall Branch',
      product_name: 'Customer Item Low Seq Newer Date',
      barcode: '48000090003',
      quantity: 1,
      credit_amount: 89.6,
      amount: 89.6,
      credit_issued_by: 'Admin',
      credit_issued_at: '2026-12-18T12:45:00.000Z',
      status: 'issued'
    },
    {
      id: 702,
      credit_memo_number: 'CM-2026-0010',
      rma_number: 'RMA-2026-00268-CUSHI',
      supplier_name: 'Robinsons Galleria',
      product_name: 'Customer Item High Seq Older Date',
      barcode: '48000090004',
      quantity: 4,
      credit_amount: 896,
      amount: 896,
      credit_issued_by: 'Admin',
      credit_issued_at: '2026-12-10T09:00:00.000Z',
      status: 'issued'
    }
  ];

  const mockSupplierClaims = [
    {
      id: 801,
      claim_number: 'RTV-2026-0099-LOW1',
      supplier_name: 'Alpha Distributors Inc.',
      status: 'pending_credit',
      total_quantity: 2,
      total_claim_amount: 224,
      items: [{ rma_number: 'RMA-2026-00009-SUPLO', name: 'Supplier Item Low Seq Newer Date', quantity: 2 }],
      created_at: '2026-12-18T12:40:00.000Z'
    },
    {
      id: 802,
      claim_number: 'RTV-2026-0010-HI01',
      supplier_name: 'Beta Wholesale Corp.',
      status: 'pending_credit',
      total_quantity: 3,
      total_claim_amount: 504,
      items: [{ rma_number: 'RMA-2026-00268-SUPHI', name: 'Supplier Item High Seq Older Date', quantity: 3 }],
      created_at: '2026-12-10T09:30:00.000Z'
    }
  ];

  const install = async () => {
    await page.addInitScript(({ key, session, user }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
        // Seed stale legacy 'grid' localStorage keys to prove they are completely ignored
        window.localStorage.setItem('rma_admin_reports_view_mode', 'grid');
        window.localStorage.setItem('rma_saved_products_view_mode', 'grid');
        window.localStorage.setItem('rma_search_view_mode', 'grid');
      } catch {}
    }, { key: authStorageKey, session: mockSupabaseSession, user: mockAdminUser });

    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();

      if (url.includes('supabase.co/auth/v1/')) {
        if (url.includes('/user')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: mockSupabaseSession.user }) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
      }

      if (url.includes('supabase.co/rest/v1/')) {
        const parsed = new URL(url);
        const table = parsed.pathname.split('/rest/v1/')[1]?.split('?')[0] || '';
        const accept = req.headers()['accept'] || '';
        const isSingle = accept.includes('application/vnd.pgrst.object+json');

        if (table === 'admin_users' || table === 'rma_users') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockAdminUser : [mockAdminUser]) });
        }
        if (table === 'rma_reports') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockReports[0] : mockReports) });
        }
        if (table === 'products' || table === 'saved_products') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockProducts[0] : mockProducts) });
        }
        if (table === 'credit_memos') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockCreditMemos[0] : mockCreditMemos) });
        }
        if (table === 'supplier_claims') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockSupplierClaims[0] : mockSupplierClaims) });
        }
        if (table === 'rma_settings') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
      }

      if (url.includes('/api/v1/products/lookup') || url.includes('/api/products')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ products: mockProducts })
        });
      }

      return route.continue();
    });
  };

  return { install };
}

test('Desktop: Zero Cards/Grid Cards toggles + strict RMA # descending sort across all RMA tables', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const { install } = setupUiCleanupAndSortMocks(page);
  await install();

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });

  // 1. Customer Hub: unconditional table, zero Cards/Rows List buttons, strict RMA # desc sort
  await navigateAdminSidebar(page, 'customer_reports');

  await expect(page.locator('table').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^Cards$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Grid Cards/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Rows List/i })).toHaveCount(0);
  await expect(page.locator('th', { hasText: 'RMA # & Date' })).toHaveCount(0);

  const custRows = page.locator('tbody tr');
  await expect(custRows.nth(0)).toContainText('RMA-2026-00268-CUSHI');
  await expect(custRows.nth(1)).toContainText('RMA-2026-00009-CUSLO');

  // Toggle RMA # header to asc and back to desc
  const custRmaHeader = page.locator('th', { hasText: /^RMA #$/ }).first();
  await custRmaHeader.click();
  await expect(custRows.nth(0)).toContainText('RMA-2026-00009-CUSLO');
  await custRmaHeader.click();
  await expect(custRows.nth(0)).toContainText('RMA-2026-00268-CUSHI');

  // 2. Supplier Claims (RTV): strict RMA # desc sort on initial load & reload, header is "RMA #"
  await navigateAdminSidebar(page, 'supplier_claims');
  await expect(page.locator('table').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('th', { hasText: 'RMA # & Date' })).toHaveCount(0);

  const supRows = page.locator('tbody tr');
  await expect(supRows.nth(0)).toContainText('RMA-2026-00268-SUPHI');
  await expect(supRows.nth(1)).toContainText('RMA-2026-00009-SUPLO');

  const supRmaHeader = page.locator('th', { hasText: /^RMA #$/ }).first();
  await supRmaHeader.click();
  await expect(supRows.nth(0)).toContainText('RMA-2026-00009-SUPLO');
  await supRmaHeader.click();
  await expect(supRows.nth(0)).toContainText('RMA-2026-00268-SUPHI');

  // 3. Credit Memos Ledger: strict RMA # desc sort
  await navigateAdminSidebar(page, 'credit_memos');
  await expect(page.locator('table').first()).toBeVisible({ timeout: 15_000 });
  const cmRows = page.locator('tbody tr');
  await expect(cmRows.nth(0)).toContainText('RMA-2026-00268-CUSHI');
  await expect(cmRows.nth(1)).toContainText('RMA-2026-00009-CUSLO');

  // 4. Debit Claims Ledger: strict RMA # desc sort
  await navigateAdminSidebar(page, 'debit_claims');
  await expect(page.locator('table').first()).toBeVisible({ timeout: 15_000 });
  const debitRows = page.locator('tbody tr');
  await expect(debitRows.nth(0)).toContainText('RMA-2026-00268-SUPHI');
  await expect(debitRows.nth(1)).toContainText('RMA-2026-00009-SUPLO');

  // 5. Verified Products Catalog (SavedProductsTab): zero Grid Cards / Rows List toggles, table visible
  await navigateAdminSidebar(page, 'products');
  await expect(page.locator('table').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /Grid Cards/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Rows List/i })).toHaveCount(0);

  // 6. Verify page reload preserves default RMA # descending sort in Supplier Claims (RTV)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await navigateAdminSidebar(page, 'supplier_claims');
  await expect(page.locator('tbody tr').nth(0)).toContainText('RMA-2026-00268-SUPHI');

  expect(pageErrors).toEqual([]);
});

test('Mobile (390x844): Customer Hub & Verified Products render Rows List tables unconditionally inside overflow-x-auto', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const { install } = setupUiCleanupAndSortMocks(page);
  await install();

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });

  // Navigate to Customer Hub on Mobile via drawer
  await navigateAdminSidebar(page, 'customer_reports');

  // Table must render unconditionally on mobile (not hidden behind isDesktopMd!)
  const table = page.locator('table').first();
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^Cards$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Grid Cards/i })).toHaveCount(0);
  await expect(page.locator('tbody tr').nth(0)).toContainText('RMA-2026-00268-CUSHI');

  // Verify table sits inside an overflow-x-auto horizontal scroll container
  const hasOverflowAuto = await table.evaluate((el) => {
    const parent = el.parentElement;
    if (!parent) return false;
    const style = window.getComputedStyle(parent);
    return style.overflowX === 'auto' || style.overflowX === 'scroll';
  });
  expect(hasOverflowAuto).toBe(true);

  // Also verify Saved Products renders table unconditionally on mobile inside overflow-x-auto
  await navigateAdminSidebar(page, 'products');
  const prodTable = page.locator('table').first();
  await expect(prodTable).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /Grid Cards/i })).toHaveCount(0);
  const prodHasOverflowAuto = await prodTable.evaluate((el) => {
    const parent = el.parentElement;
    if (!parent) return false;
    const style = window.getComputedStyle(parent);
    return style.overflowX === 'auto' || style.overflowX === 'scroll';
  });
  expect(prodHasOverflowAuto).toBe(true);

  expect(pageErrors).toEqual([]);
});
