import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv, navigateAdminSidebar } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function setupZeroEgressMocks(page) {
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

  let supplierDirectory = [
    {
      id: 'sup-live-1',
      supplier_name: 'Alpha Wholesale Vendor',
      email_to: 'returns@alpha-vendor.com',
      email_cc: '',
      contact_person: 'Maria Santos',
      contact_phone: '09171234567',
      email_enabled: true
    }
  ];

  const install = async () => {
    await page.addInitScript(({ key, session, user }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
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

        if (table === 'rma_settings') {
          if (method === 'GET') {
            const keyParam = parsed.searchParams.get('key') || '';
            const wantsSupplierDir = !keyParam || keyParam.includes('supplier_directory_store');
            const rows = wantsSupplierDir
              ? [{ key: 'supplier_directory_store', value: supplierDirectory }]
              : [];
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? (rows[0] || null) : rows)
            });
          }
          if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
            try {
              const payload = req.postDataJSON();
              const arr = Array.isArray(payload) ? payload : [payload];
              for (const item of arr) {
                if (item?.key === 'supplier_directory_store') {
                  const parsedVal = typeof item.value === 'string' ? JSON.parse(item.value) : item.value;
                  if (Array.isArray(parsedVal)) supplierDirectory = parsedVal;
                }
              }
            } catch {}
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
          }
        }

        if (table === 'rma_reports' || table === 'products' || table === 'pending_barcodes' || table === 'credit_memos' || table === 'supplier_claims') {
          return route.fulfill({
            status: 200,
            headers: { 'content-range': '0-0/0' },
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? null : [])
          });
        }

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? {} : []) });
      }

      if (url.includes('/api/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
      }

      return route.continue();
    });
  };

  return { install, getSupplierDirectory: () => supplierDirectory };
}

test.describe('Item #91 — Zero Native Browser Popups (ConfirmActionModal + Global In-App Toast)', () => {
  test('Desktop & Mobile: Empty export shows global toast and Supplier Directory delete uses ConfirmActionModal (0 native dialogs)', async ({ page }) => {
    const nativeDialogs = [];
    page.on('dialog', async (dialog) => {
      nativeDialogs.push(`${dialog.type()}: ${dialog.message()}`);
      await dialog.dismiss();
    });

    const mocks = setupZeroEgressMocks(page);
    await mocks.install();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // 1. Navigate to Supplier Claims & click Export Excel on 0 records -> in-app toast (no window.alert)
    await navigateAdminSidebar(page, 'supplier_claims');
    await page.waitForTimeout(400);

    const exportBtn = page.getByRole('button', { name: /Export.*Excel|Export CSV|Export/i }).first();
    if (await exportBtn.isVisible().catch(() => false)) {
      await exportBtn.click();
      await expect(page.getByTestId('global-app-toast')).toBeVisible({ timeout: 5000 });
      await expect(page.getByTestId('global-app-toast')).toContainText(/No supplier outbound claims available to export/i);
    }

    // 2. Open Supplier Emails Directory -> click Delete -> ConfirmActionModal floats above z-[95] modal
    await navigateAdminSidebar(page, 'supplier_directory');
    await expect(page.getByText('Alpha Wholesale Vendor')).toBeVisible({ timeout: 8000 });

    // Switch to Mobile viewport (390x844) to verify bottom-sheet parity as well
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);

    const deleteBtn = page.locator('button[title*="Delete"], button:has-text("Delete")').first();
    await expect(deleteBtn).toBeVisible({ timeout: 5000 });
    await deleteBtn.click();

    const confirmModal = page.getByTestId('confirm-action-modal');
    await expect(confirmModal).toBeVisible({ timeout: 5000 });
    await expect(confirmModal).toContainText('Delete Supplier Contact?');
    await expect(confirmModal).toContainText('Alpha Wholesale Vendor');
    await expect(page.getByTestId('confirm-action-scope-badge')).toContainText('LIVE DIRECTORY');

    // Cancel keeps the record
    await page.getByTestId('confirm-action-cancel-btn').click();
    await expect(confirmModal).toBeHidden({ timeout: 3000 });
    await expect(page.getByText('Alpha Wholesale Vendor')).toBeVisible();

    // Confirm removes the record
    await deleteBtn.click();
    await expect(confirmModal).toBeVisible({ timeout: 5000 });
    await page.getByTestId('confirm-action-submit-btn').click();
    await expect(confirmModal).toBeHidden({ timeout: 5000 });
    expect(mocks.getSupplierDirectory().length).toBe(0);

    // Strictly 0 native browser dialogs fired during entire flow
    expect(nativeDialogs).toEqual([]);
  });
});
