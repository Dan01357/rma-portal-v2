import { test, expect } from '@playwright/test';
import {
  attachStrictGuards,
  readSupabasePublicEnv
} from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

const SAVED_BARCODE = '4800194114516';
const LIVE_API_BARCODE = '4806502720015';
const TRANSIENT_BARCODE = '4800016644801';
const UNREGISTERED_BARCODE = '9990001112223';

async function setupIntakeMocks(page, lookupHandler) {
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

  await page.addInitScript(({ authKey, supaSession, adminUser }) => {
    window.localStorage.setItem(authKey, JSON.stringify(supaSession));
    window.localStorage.setItem(
      'rma_portal_admin_session',
      JSON.stringify({ ...adminUser, loggedInAt: new Date().toISOString() })
    );
    window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
    window.localStorage.setItem('rma_portal_test_mode', 'true');
    window.localStorage.setItem('rma_reporter_name', 'Warehouse Tester');
    window.localStorage.setItem('rma_reporter_contact', 'tester@example.com');
  }, { authKey: authStorageKey, supaSession: mockSupabaseSession, adminUser: mockAdminUser });

  // Block all live Supabase requests so 0 MB egress is used; simulate Supabase outage on products fallback
  await page.route('**/*.supabase.co/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/auth/v1/user')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSupabaseSession.user)
      });
    }
    if (url.includes('/auth/v1/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSupabaseSession)
      });
    }
    if (url.includes('/rest/v1/admin_users')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([mockAdminUser])
      });
    }
    if (url.includes('/rest/v1/products')) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Mocked Supabase fallback unavailable' })
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([])
    });
  });

  // Mock Coworker Live Catalog client fallback to unavailable so proxy behavior is deterministically tested
  await page.route('**/*.laravel.cloud/**', async (route) => {
    return route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Mocked ERPLY direct fallback unavailable' })
    });
  });

  // Mock /api/v1/products/lookup
  await page.route('**/api/v1/products/lookup**', async (route) => {
    const url = new URL(route.request().url());
    const barcode = (url.searchParams.get('barcode') || '').trim();
    const reply = lookupHandler(barcode, route.request());
    return route.fulfill({
      status: reply.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(reply.body)
    });
  });
}

test('RMA Intake Barcode Lookup: Saved Products, Live Catalog API, Transient 503 -> Retry Lookup, and Confirmed Unregistered', async ({ page }) => {
  const unexpectedErrors = [];
  page.on('pageerror', (err) => unexpectedErrors.push(`[PAGEERROR] ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Ignore browser-emitted resource error lines from our intentional 503 outage simulation
    if (/Failed to load resource: the server responded with a status of 503/i.test(text)) return;
    unexpectedErrors.push(`[CONSOLE ERROR] ${text}`);
  });

  let transientAttempts = 0;

  await setupIntakeMocks(page, (barcode) => {
    if (barcode === SAVED_BARCODE) {
      return {
        status: 200,
        body: {
          success: true,
          found: true,
          source: 'database',
          product: {
            id: 501,
            barcode: SAVED_BARCODE,
            code: 'OIS-060',
            name: 'Oishi Prawn Crackers Spicy 60g',
            price: 15,
            price_with_vat: 16.8,
            priceWithVat: 16.8,
            unit_name: 'case',
            unitName: 'case',
            pieces_per_case: 24,
            piecesPerCase: 24,
            is_verified: true
          }
        }
      };
    }

    if (barcode === LIVE_API_BARCODE) {
      return {
        status: 200,
        body: {
          success: true,
          found: true,
          source: 'erply_api',
          product: {
            id: 778,
            barcode: LIVE_API_BARCODE,
            code: 'ERP-9910',
            name: 'Bonita Banana Chips 100g',
            price: 42,
            price_with_vat: 47.04,
            priceWithVat: 47.04,
            unit_name: 'pc',
            unitName: 'pc',
            pieces_per_case: null,
            piecesPerCase: null,
            is_verified: true
          }
        }
      };
    }

    if (barcode === TRANSIENT_BARCODE) {
      transientAttempts += 1;
      // First 2 attempts fail (initial + 1 automatic client retry) so the honest error banner renders
      if (transientAttempts <= 2) {
        return {
          status: 503,
          body: {
            success: false,
            found: false,
            error: 'LOOKUP_UNAVAILABLE',
            retryable: true,
            degradedSources: ['database'],
            message: 'Product catalog lookup is temporarily unavailable. Please retry lookup.'
          }
        };
      }
      // Manual Retry Lookup succeeds immediately
      return {
        status: 200,
        body: {
          success: true,
          found: true,
          source: 'database',
          product: {
            id: 809,
            barcode: TRANSIENT_BARCODE,
            code: 'MAG-160',
            name: 'Magnolia Daily Quezo 160g',
            price: 50,
            price_with_vat: 56,
            priceWithVat: 56,
            unit_name: 'pc',
            unitName: 'pc',
            is_verified: true
          }
        }
      };
    }

    if (barcode === UNREGISTERED_BARCODE) {
      return {
        status: 200,
        body: {
          success: true,
          found: false,
          confirmedUnregistered: true,
          product: null,
          message: `Barcode "${UNREGISTERED_BARCODE}" is not registered in the catalog.`
        }
      };
    }

    return { status: 200, body: { success: true, found: false, confirmedUnregistered: true, product: null } };
  });

  await page.goto('/?mode=test', { waitUntil: 'domcontentloaded' });

  const barcodeInput = page.getByTestId('intake-barcode-input');
  await expect(barcodeInput).toBeVisible({ timeout: 15000 });
  const itemNameInput = page.getByTestId('intake-item-name-input');

  // 1. Saved Products (database) match
  await barcodeInput.fill(SAVED_BARCODE);
  await barcodeInput.press('Enter');

  const recognizedBanner = page.getByTestId('barcode-recognized-banner');
  await expect(recognizedBanner).toBeVisible({ timeout: 10000 });
  await expect(recognizedBanner).toContainText('Oishi Prawn Crackers Spicy 60g');
  await expect(recognizedBanner).toContainText('SKU: OIS-060');
  await expect(recognizedBanner).toContainText('24 pcs/case');
  await expect(page.getByTestId('barcode-recognized-source')).toHaveText('Saved Products');
  await expect(itemNameInput).toHaveValue('Oishi Prawn Crackers Spicy 60g');

  // 2. Coworker Live Catalog API (erply_api) match
  await barcodeInput.fill(LIVE_API_BARCODE);
  await barcodeInput.press('Enter');

  await expect(recognizedBanner).toContainText('Bonita Banana Chips 100g', { timeout: 10000 });
  await expect(recognizedBanner).toContainText('SKU: ERP-9910');
  await expect(page.getByTestId('barcode-recognized-source')).toHaveText('Live Catalog');
  await expect(itemNameInput).toHaveValue('Bonita Banana Chips 100g');

  // 3. Transient failure (503) -> honest error banner + Retry Lookup button (NO false "not yet registered")
  await barcodeInput.fill(TRANSIENT_BARCODE);
  await barcodeInput.press('Enter');

  const errorBanner = page.getByTestId('barcode-lookup-error-banner');
  await expect(errorBanner).toBeVisible({ timeout: 10000 });
  await expect(errorBanner).toContainText('Could not check the product catalog right now.');
  await expect(page.getByTestId('barcode-unregistered-banner')).toHaveCount(0);

  // Click Retry Lookup without modifying the barcode input
  await page.getByTestId('barcode-lookup-retry-btn').click();
  await expect(recognizedBanner).toBeVisible({ timeout: 10000 });
  await expect(recognizedBanner).toContainText('Magnolia Daily Quezo 160g');
  await expect(recognizedBanner).toContainText('SKU: MAG-160');
  await expect(itemNameInput).toHaveValue('Magnolia Daily Quezo 160g');
  await expect(barcodeInput).toHaveValue(TRANSIENT_BARCODE);

  // 4. Confirmed unregistered barcode -> amber unregistered banner
  await barcodeInput.fill(UNREGISTERED_BARCODE);
  await barcodeInput.press('Enter');

  const unregisteredBanner = page.getByTestId('barcode-unregistered-banner');
  await expect(unregisteredBanner).toBeVisible({ timeout: 10000 });
  await expect(unregisteredBanner).toContainText('Barcode not yet registered.');
  await expect(page.getByTestId('barcode-lookup-error-banner')).toHaveCount(0);

  expect(unexpectedErrors, `Unexpected runtime/console errors:\n${unexpectedErrors.join('\n')}`).toEqual([]);
});
