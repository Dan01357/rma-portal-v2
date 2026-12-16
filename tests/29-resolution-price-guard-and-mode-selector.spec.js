import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function createSafeguardsMock(page) {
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

  const telemetry = {
    reportGetCount: 0,
    patchCalls: [],
    emailCalls: []
  };

  const state = {
    settings: {
      customer_directory_store: [],
      supplier_directory_store: []
    },
    reports: [
      {
        id: 901,
        rma_number: 'RMA-2026-901',
        rma_type: 'customer_inbound',
        barcode: '4800999000901',
        code: 'SKU-901',
        name: 'Zero Price Customer Biscuit 200g',
        quantity: 5,
        total_quantity: 5,
        store_branch: 'Savemore Makati',
        reporter_name: 'Savemore Makati',
        ae_email: 'ae.test@pingconmarketing.com',
        price: 0,
        price_with_vat: 0,
        unit_name: 'pc',
        status: 'under_inspection',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=intake-901'],
        ai_document_metadata: {
          customer_pickup: {
            dispatched_at: '2026-12-16T01:00:00Z',
            warehouse_received_at: '2026-12-16T02:00:00Z',
            received_quantity: 5,
            receipt_status: 'complete',
            destination_name: 'Savemore Makati'
          }
        },
        audit_trail: [],
        created_at: '2026-12-16T01:00:00Z'
      },
      {
        id: 902,
        rma_number: 'RMA-2026-902',
        rma_type: 'supplier_outbound',
        barcode: '4800999000902',
        code: 'SKU-902',
        name: 'Zero Price Supplier Noodles 80g',
        quantity: 10,
        total_quantity: 10,
        supplier_name: 'Liwayway Marketing Corp',
        price: 0,
        price_with_vat: 0,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Expired',
        photos: ['https://drive.google.com/uc?id=intake-902'],
        ai_document_metadata: {},
        audit_trail: [],
        created_at: '2026-12-16T01:10:00Z'
      },
      {
        id: 903,
        rma_number: 'RMA-2026-903',
        rma_type: 'customer_inbound',
        barcode: '4800999000903',
        code: 'SKU-903',
        name: 'Linked Customer Coffee Pack 150g',
        quantity: 4,
        total_quantity: 4,
        store_branch: 'Puregold Cubao',
        reporter_name: 'Puregold Cubao',
        price: 100,
        price_with_vat: 112,
        unit_name: 'pc',
        status: 'under_inspection',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=intake-903'],
        ai_document_metadata: {
          customer_pickup: {
            dispatched_at: '2026-12-16T01:00:00Z',
            warehouse_received_at: '2026-12-16T02:00:00Z',
            received_quantity: 4,
            receipt_status: 'complete',
            destination_name: 'Puregold Cubao'
          },
          linked_supplier_rtv: {
            id: 904,
            rma_number: 'RMA-2026-903',
            forwarded_at: '2026-12-16T02:30:00Z',
            forwarded_by: 'Danilo Alvaro Jr. (Super Admin)'
          }
        },
        audit_trail: [],
        created_at: '2026-12-16T01:20:00Z'
      },
      {
        id: 904,
        rma_number: 'RMA-2026-903',
        rma_type: 'supplier_outbound',
        barcode: '4800999000903',
        code: 'SKU-903',
        name: 'Linked Customer Coffee Pack 150g',
        quantity: 4,
        total_quantity: 4,
        supplier_name: 'Nestle Philippines',
        price: 100,
        price_with_vat: 112,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=intake-903'],
        ai_document_metadata: {
          linked_customer_rma: {
            id: 903,
            rma_number: 'RMA-2026-903',
            store_branch: 'Puregold Cubao',
            forwarded_at: '2026-12-16T02:30:00Z',
            forwarded_by: 'Danilo Alvaro Jr. (Super Admin)'
          }
        },
        audit_trail: [],
        created_at: '2026-12-16T02:30:00Z'
      }
    ]
  };

  async function install() {
    await page.addInitScript(({ user, session, key }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
      } catch {}
    }, { user: mockAdminUser, session: mockSupabaseSession, key: authStorageKey });

    await page.route('**/api/send-email**', async (route) => {
      let body = {};
      try { body = route.request().postDataJSON() || {}; } catch {}
      telemetry.emailCalls.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });

    await page.route('**/auth/v1/**', async (route) => {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: mockSupabaseSession.user }) });
    });

    await page.route('**/rest/v1/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method().toUpperCase();
      const path = url.pathname;
      const accept = req.headers()['accept'] || '';
      const isSingle = accept.includes('application/vnd.pgrst.object+json');

      if (path.includes('/admin_users')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([mockAdminUser]) });
      }
      if (path.includes('/rma_settings')) {
        if (method === 'GET') {
          const rows = Object.entries(state.settings).map(([k, v]) => ({ key: k, value: v }));
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      if (path.includes('/rma_reports')) {
        if (method === 'GET') {
          telemetry.reportGetCount += 1;
          const idParam = url.searchParams.get('id') || '';
          if (idParam.startsWith('eq.')) {
            const matchId = Number(idParam.slice(3));
            const found = state.reports.find((r) => r.id === matchId);
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? (found || null) : (found ? [found] : []))
            });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.reports) });
        }
        if (method === 'PATCH') {
          let payload = {};
          try { payload = req.postDataJSON() || {}; } catch {}
          const idParam = url.searchParams.get('id') || '';
          const matchId = Number(idParam.replace('eq.', ''));
          telemetry.patchCalls.push({ id: matchId, payload });
          const idx = state.reports.findIndex((r) => r.id === matchId);
          if (idx >= 0) {
            state.reports[idx] = { ...state.reports[idx], ...payload };
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? state.reports[idx] : [state.reports[idx]])
            });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });
  }

  return { install, state, telemetry };
}

test.describe('Resolution Price Guard & Linked 4-Choice Mode Selector', () => {
  test('1. Customer Hub blocks Credit Memo release on ₱0.00 item, patches minimal price fields inline, and unlocks form', async ({ page }) => {
    const mock = createSafeguardsMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Customer Returns/i }).first().click();
    await expect(page.getByTestId('missing-price-badge-RMA-2026-901')).toBeVisible({ timeout: 15000 });

    // Open 4-Choice Resolution for RMA-2026-901
    await page.getByRole('button', { name: 'Process Resolution for RMA-2026-901' }).click();

    // Select Customer Credit Memo
    await page.getByRole('button', { name: /Customer Credit Memo \/ Return Handover/i }).click();
    await expect(page.getByTestId('wizard-missing-price-card')).toBeVisible();
    await expect(page.getByTestId('wizard-missing-price-row-RMA-2026-901')).toContainText('Zero Price Customer Biscuit 200g');

    // Advance to Step 2 and verify Confirm & Release button is disabled while price is ₱0.00
    await page.getByRole('button', { name: /Finalize & Print Customer Form/i }).click();
    await expect(page.getByTestId('wizard-step2-missing-price-card')).toBeVisible();
    await expect(page.getByTestId('wizard-confirm-release-form-btn')).toBeDisabled();

    // Record GET count before inline price patch to assert zero full-table reloads
    const getsBeforePatch = mock.telemetry.reportGetCount;

    // Enter ₱112.00 (With 12% VAT) inline and save
    await page.getByTestId('wizard-step2-missing-price-input-RMA-2026-901-input').fill('112');
    await page.getByTestId('wizard-step2-missing-price-save-btn').click();

    // Blocker disappears & confirm button unlocks immediately
    await expect(page.getByTestId('wizard-step2-missing-price-card')).toBeHidden({ timeout: 8000 });
    await expect(page.getByTestId('wizard-confirm-release-form-btn')).toBeEnabled();

    // Verify minimal PATCH payload (only price, price_with_vat, audit_trail) & zero full-table GET reloads
    expect(mock.telemetry.reportGetCount).toBe(getsBeforePatch);
    expect(mock.telemetry.patchCalls.length).toBe(1);
    const patch = mock.telemetry.patchCalls[0];
    expect(patch.id).toBe(901);
    expect(Object.keys(patch.payload).sort()).toEqual(['audit_trail', 'price', 'price_with_vat']);
    expect(patch.payload.price).toBe(100);
    expect(patch.payload.price_with_vat).toBe(112);

    // Finalize & open Customer Credit Memo Form -> verify accurate total (5 x ₱112 = ₱560.00) and Print enabled
    await page.getByTestId('wizard-confirm-release-form-btn').click();
    await expect(page.getByTestId('pickup-form-print-btn')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('pickup-form-print-btn')).toBeEnabled();
    await expect(page.locator('#letter-supplier-pickup-form')).toContainText('₱560.00');
  });

  test('2. Supplier RTV allows Scrap without unit price, blocks Debit Claim until price is entered inline', async ({ page }) => {
    const mock = createSafeguardsMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Supplier Claims \(RTV\)/i }).first().click();

    await expect(page.getByTestId('missing-price-badge-RMA-2026-902')).toBeVisible({ timeout: 15000 });
    const row902 = page.locator('tr', { hasText: 'RMA-2026-902' }).first();
    await row902.getByRole('button', { name: /4-Choice/i }).click();

    // Scrap should NOT trigger the accounting-form missing price blocker
    await page.getByRole('button', { name: /Throw Away \/ Dispose \(Scrap\)/i }).click();
    await expect(page.getByTestId('wizard-missing-price-card')).toHaveCount(0);

    // Selecting Supplier Debit Claim MUST show the missing price blocker
    await page.getByRole('button', { name: /Return to supplier for Debit Claim/i }).click();
    await expect(page.getByTestId('wizard-missing-price-card')).toBeVisible();
    await expect(page.getByTestId('wizard-missing-price-row-RMA-2026-902')).toContainText('Zero Price Supplier Noodles 80g');

    // Enter ₱56.00 (With 12% VAT) inline and save -> unlocks cleanly
    await page.getByTestId('wizard-missing-price-input-RMA-2026-902-input').fill('56');
    await page.getByTestId('wizard-missing-price-save-btn').click();
    await expect(page.getByTestId('wizard-missing-price-card')).toBeHidden({ timeout: 8000 });

    const patch = mock.telemetry.patchCalls.find((c) => c.id === 902);
    expect(patch).toBeTruthy();
    expect(patch.payload.price).toBe(50);
    expect(patch.payload.price_with_vat).toBe(56);
  });

  test('3. Linked Customer RMA opens explicit Customer Hub vs. Supplier RTV mode selector and supports in-wizard stream switching', async ({ page }) => {
    const mock = createSafeguardsMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Customer Returns/i }).first().click();
    const btn903 = page.getByRole('button', { name: 'Process Resolution for RMA-2026-903' });
    await expect(btn903).toBeVisible({ timeout: 15000 });
    await btn903.click();

    // Explicit Mode Selector must appear with both accounting flow cards
    await expect(page.getByTestId('resolution-mode-selector-modal')).toBeVisible();
    await expect(page.getByTestId('mode-selector-customer-card')).toContainText('Customer Accounting Flow');
    await expect(page.getByTestId('mode-selector-customer-card')).toContainText('Puregold Cubao');
    await expect(page.getByTestId('mode-selector-supplier-card')).toContainText('Supplier Accounting Flow');
    await expect(page.getByTestId('mode-selector-supplier-card')).toContainText('Nestle Philippines');

    // Choose Supplier RTV Resolution
    await page.getByTestId('mode-selector-supplier-btn').click();
    await expect(page.getByTestId('resolution-mode-selector-modal')).toBeHidden();
    await expect(page.getByTestId('wizard-linked-stream-banner')).toContainText('Supplier RTV Resolution (Supplier Accounting)');
    await expect(page.getByRole('button', { name: /Return to supplier for Debit Claim/i })).toBeVisible();

    // Switch cleanly to Customer Hub Resolution inside the wizard
    await page.getByTestId('wizard-switch-stream-btn').click();
    await expect(page.getByTestId('wizard-linked-stream-banner')).toContainText('Customer Hub Resolution (Customer Accounting)');
    await expect(page.getByRole('button', { name: /Customer Credit Memo \/ Return Handover/i })).toBeVisible();
  });
});
