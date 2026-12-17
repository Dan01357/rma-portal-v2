import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function createDispatchDirectoryMock(page) {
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
    patchCalls: [],
    emailCalls: [],
    smsCalls: [],
    settingsUpserts: []
  };

  const state = {
    settings: {
      customer_directory_store: [
        {
          id: 'cust_savemore_makati',
          customer_name: 'Savemore Makati',
          pickup_address: '123 Ayala Ave., Makati City (Dock B)',
          contact_person: 'Maria Santos',
          contact_phone: '09171112222',
          email_to: 'store.makati@savemore.ph',
          email_cc: 'ap@savemore.ph',
          email_enabled: true,
          updated_at: '2026-12-16T01:00:00Z'
        },
        {
          id: 'cust_puregold_cubao',
          customer_name: 'Puregold Cubao',
          pickup_address: '88 Aurora Blvd., Cubao, Quezon City',
          contact_person: 'Jose Reyes',
          contact_phone: '09183334444',
          email_to: '',
          email_cc: '',
          email_enabled: true,
          updated_at: '2026-12-16T01:00:00Z'
        }
      ],
      test_customer_directory_store: [],
      external_email_delivery_config: {
        supplierExternalEmailsEnabled: true,
        customerExternalEmailsEnabled: true,
        supplierEmailTypes: {
          weekly_supplier_report: true,
          supplier_followup: true,
          pickup_debit_claim: true,
          pickup_replacement: true,
          followup_closed: true,
          rma_auto_disposed: false,
          supplier_invite: true
        },
        customerEmailTypes: {
          customer_pickup_dispatch: true,
          customer_warehouse_arrival: true,
          customer_credit_memo: true,
          customer_replacement: true,
          customer_claim_rejected: true,
          customer_invite: true
        }
      }
    },
    reports: [
      {
        id: 801,
        rma_number: 'RMA-2026-801',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 6,
        total_quantity: 6,
        store_branch: 'Savemore Makati',
        reporter_name: 'Savemore Makati',
        ae_email: 'ae.a@pingconmarketing.com',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=intake-801'],
        ai_document_metadata: {},
        audit_trail: [],
        created_at: '2026-12-16T01:00:00Z'
      },
      {
        id: 802,
        rma_number: 'RMA-2026-802',
        rma_type: 'customer_inbound',
        barcode: '4800194114517',
        code: 'OIS-061',
        name: 'Oishi Crispy Patata 90g',
        quantity: 4,
        total_quantity: 4,
        store_branch: 'Savemore Makati',
        reporter_name: 'Savemore Makati',
        ae_email: 'ae.a@pingconmarketing.com',
        price: 30,
        price_with_vat: 33.6,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Expired',
        photos: ['https://drive.google.com/uc?id=intake-802'],
        ai_document_metadata: {},
        audit_trail: [],
        created_at: '2026-12-16T01:10:00Z'
      },
      {
        id: 803,
        rma_number: 'RMA-2026-803',
        rma_type: 'customer_inbound',
        barcode: '4800194114518',
        code: 'OIS-062',
        name: 'Oishi Marty Cracklin 90g',
        quantity: 8,
        total_quantity: 8,
        store_branch: 'Puregold Cubao',
        reporter_name: 'Puregold Cubao',
        ae_email: '',
        price: 20,
        price_with_vat: 22.4,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Leaking',
        photos: ['https://drive.google.com/uc?id=intake-803'],
        ai_document_metadata: {},
        audit_trail: [],
        created_at: '2026-12-16T01:20:00Z'
      }
    ]
  };

  async function install() {
    await page.addInitScript(({ user, session, key, dirList }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
        window.localStorage.setItem('rma_customer_directory_cache_v1', JSON.stringify(dirList));
      } catch {}
    }, {
      user: mockAdminUser,
      session: mockSupabaseSession,
      key: authStorageKey,
      dirList: state.settings.customer_directory_store
    });

    await page.route('**/api/send-email**', async (route) => {
      const url = new URL(route.request().url());
      const action = url.searchParams.get('action') || '';
      let body = {};
      try { body = route.request().postDataJSON() || {}; } catch {}
      const effectiveAction = action || body.action || '';
      if (effectiveAction === 'sms-status') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            configured: true,
            senderName: 'Pingcon',
            endpoint: 'https://api.semaphore.co/api/v4/messages',
            tier: 'standard'
          })
        });
      }
      if (effectiveAction === 'send-sms') {
        telemetry.smsCalls.push(body);
        const isDry = Boolean(body.isTestMode && !body.sandboxPhone);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            dryRun: isDry,
            isTestMode: Boolean(body.isTestMode),
            sentTo: isDry ? '' : (body.isTestMode ? body.sandboxPhone : body.to),
            intendedNumber: body.to,
            message: body.message,
            creditsUsed: isDry ? 0 : 1,
            senderName: 'Pingcon',
            reason: isDry ? 'Test Mode Sandbox Phone is blank — 0-credit dry-run.' : undefined
          })
        });
      }
      telemetry.emailCalls.push(body);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, deliveredTo: body.to || '' })
      });
    });

    await page.route('**/auth/v1/**', async (route) => {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: mockSupabaseSession.user }) });
    });

    await page.route('**/rest/v1/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method().toUpperCase();
      const path = url.pathname;

      if (path.includes('/admin_users')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([mockAdminUser]) });
      }
      if (path.includes('/rma_settings')) {
        if (method === 'GET') {
          const keyParam = url.searchParams.get('key') || '';
          const eqKey = keyParam.startsWith('eq.') ? keyParam.slice(3) : '';
          if (eqKey) {
            const val = state.settings[eqKey];
            const accept = req.headers()['accept'] || '';
            const isSingle = accept.includes('application/vnd.pgrst.object+json');
            if (val !== undefined) {
              const row = { key: eqKey, value: val };
              return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(isSingle ? row : [row])
              });
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
          }
          const rows = Object.entries(state.settings).map(([k, v]) => ({ key: k, value: v }));
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        if (method === 'POST' || method === 'PATCH') {
          let payload = {};
          try { payload = req.postDataJSON() || {}; } catch {}
          const arr = Array.isArray(payload) ? payload : [payload];
          for (const item of arr) {
            if (item?.key) {
              state.settings[item.key] = item.value;
              telemetry.settingsUpserts.push(item);
            }
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(arr) });
        }
      }
      if (path.includes('/rma_reports')) {
        if (method === 'GET') {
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
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([state.reports[idx]]) });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });
  }

  return { install, state, telemetry };
}

test.describe('Multi-RMA / Multi-Customer Dispatch & Customer Directory Upgrades', () => {
  test('1. Customer Directory removes Site Contact Email, validates PH Mobile # for SMS, and saves cleanly', async ({ page }) => {
    const mock = createDispatchDirectoryMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    const custDirNav = page.getByRole('button', { name: /Customer Directory/i }).first();
    await expect(custDirNav).toBeVisible({ timeout: 15000 });
    await custDirNav.click();

    await expect(page.getByTestId('customer-directory-page')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('customer-dir-add-btn').click();
    await expect(page.getByTestId('customer-dir-form')).toBeVisible();

    // Site Contact Email input must no longer exist
    await expect(page.getByTestId('customer-dir-contact-email-input')).toHaveCount(0);

    await page.getByTestId('customer-dir-name-input').fill('Robinsons Ortigas');
    await page.getByTestId('customer-dir-address-input').fill('EDSA cor. Ortigas Ave., Quezon City');
    await page.getByTestId('customer-dir-contact-person-input').fill('Ana Cruz');
    await page.getByTestId('customer-dir-contact-phone-input').fill('+63 917-123-4567');

    const toInput = page.getByTestId('customer-dir-email-to').locator('input').first();
    await toInput.fill('receiving@robinsons.ph');
    await toInput.press('Enter');

    await page.getByTestId('customer-dir-save-btn').click();
    await expect(page.getByText('Robinsons Ortigas', { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('SMS: 0917-123-4567')).toBeVisible();
  });

  test('2. Multi-RMA dispatch removes Site Contact Email, auto-fills Mobile #, and fires SMS fallback for no-email stop', async ({ page }) => {
    const mock = createDispatchDirectoryMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    const customerHubTab = page.getByRole('button', { name: /Customer Returns/i }).first();
    await expect(customerHubTab).toBeVisible({ timeout: 15000 });
    await customerHubTab.click();

    // Open Dispatch Pickup modal on RMA-2026-801 (Savemore Makati)
    const row801 = page.locator('tr', { hasText: 'RMA-2026-801' }).first();
    await expect(row801).toBeVisible({ timeout: 10000 });
    await row801.getByRole('button', { name: /Dispatch Pickup/i }).first().click();

    const modal = page.getByTestId('customer-pickup-dispatch-modal');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Site Contact Email input must no longer exist
    await expect(page.getByTestId('dispatch-destination-email-input')).toHaveCount(0);

    // Verify auto-populated from Customer Directory on open
    await expect(page.getByTestId('dispatch-destination-name-input')).toHaveValue('Savemore Makati');
    await expect(page.getByTestId('dispatch-destination-address-input')).toHaveValue('123 Ayala Ave., Makati City (Dock B)');
    await expect(page.getByTestId('dispatch-destination-contact-input')).toHaveValue('Maria Santos');
    await expect(page.getByTestId('dispatch-destination-phone-input')).toHaveValue('09171112222');

    // Add RMA-2026-802 (same customer: Savemore Makati -> merges into Stop 1)
    // and RMA-2026-803 (different customer: Puregold Cubao, NO email + mobile # -> Stop 2)
    await page.getByTestId('dispatch-add-rma-btn').click();
    await expect(page.getByTestId('dispatch-add-rma-picker')).toBeVisible();

    await page.getByTestId('dispatch-add-rma-item-802').click();
    await expect(page.getByTestId('dispatch-multi-stop-badge')).toBeHidden();
    await expect(modal).toContainText('Dispatch Pickup Team (2 RMAs)');

    await page.getByTestId('dispatch-add-rma-item-803').click();
    await expect(page.getByTestId('dispatch-multi-stop-badge')).toBeVisible();
    await expect(page.getByTestId('dispatch-multi-stop-badge')).toContainText('2 Customer Stops');
    await expect(page.getByTestId('dispatch-stop-card-1')).toBeVisible();

    // Verify Stop 2 auto-populated Mobile # and shows SMS Fallback Notice (since Puregold Cubao has no email)
    await expect(page.getByTestId('dispatch-destination-name-input-1')).toHaveValue('Puregold Cubao');
    await expect(page.getByTestId('dispatch-destination-address-input-1')).toHaveValue('88 Aurora Blvd., Cubao, Quezon City');
    await expect(page.getByTestId('dispatch-destination-contact-input-1')).toHaveValue('Jose Reyes');
    await expect(page.getByTestId('dispatch-destination-phone-input-1')).toHaveValue('09183334444');
    await expect(page.getByTestId('dispatch-sms-fallback-notice-1')).toBeVisible();
    await expect(page.getByTestId('dispatch-sms-fallback-notice-1')).toContainText('0918-333-4444');

    // Fill shared Driver & Vehicle info
    await page.getByTestId('dispatch-driver-name-input').fill('Juan Dela Cruz');
    await page.getByTestId('dispatch-truck-plate-input').fill('NBC-1234');

    // Submit dispatch
    const submitBtn = page.getByTestId('confirm-dispatch-pickup-btn');
    await expect(submitBtn).toContainText('Send 2 Customer Emails');
    await submitBtn.click();

    await expect(modal).toBeHidden({ timeout: 10000 });

    // Assert all 3 RMAs were PATCHed with per-stop metadata & destination_contact_phone
    expect(mock.telemetry.patchCalls.length).toBe(3);
    const patch801 = mock.telemetry.patchCalls.find((c) => c.id === 801)?.payload?.ai_document_metadata?.customer_pickup;
    const patch802 = mock.telemetry.patchCalls.find((c) => c.id === 802)?.payload?.ai_document_metadata?.customer_pickup;
    const patch803 = mock.telemetry.patchCalls.find((c) => c.id === 803)?.payload?.ai_document_metadata?.customer_pickup;

    expect(patch801?.destination_name).toBe('Savemore Makati');
    expect(patch801?.destination_contact_phone).toBe('09171112222');
    expect(patch802?.pickup_stop_id).toBe(patch801?.pickup_stop_id);
    expect(patch803?.destination_name).toBe('Puregold Cubao');
    expect(patch803?.destination_contact_phone).toBe('09183334444');
    expect(patch803?.pickup_batch_id).toBe(patch801?.pickup_batch_id);
    expect(patch803?.pickup_stop_id).not.toBe(patch801?.pickup_stop_id);

    // Assert strictly 2 scoped emails AND exactly 1 SMS fallback (for Puregold Cubao only — Savemore has email)
    await expect.poll(() => mock.telemetry.emailCalls.length, { timeout: 5000 }).toBe(2);
    await expect.poll(() => mock.telemetry.smsCalls.length, { timeout: 5000 }).toBe(1);

    const email1 = mock.telemetry.emailCalls[0];
    const email2 = mock.telemetry.emailCalls[1];
    expect(email1.subject).toContain('Savemore Makati');
    expect(email1.html).toContain('RMA-2026-801');
    expect(email1.html).toContain('RMA-2026-802');
    expect(email1.html).not.toContain('RMA-2026-803');
    expect(email2.subject).toContain('Puregold Cubao');
    expect(email2.html).toContain('RMA-2026-803');
    expect(email2.html).not.toContain('Savemore Makati');

    const sms1 = mock.telemetry.smsCalls[0];
    expect(sms1.to).toBe('09183334444');
    expect(sms1.message.length).toBeLessThanOrEqual(160);
    expect(sms1.message).toContain('RMA-2026-803');
  });

  test('3. Settings Test Mode Sandbox Phone supports 0-credit Dry-Run and saves normalized PH mobile', async ({ page }) => {
    const mock = createDispatchDirectoryMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    const settingsBtn = page.getByRole('button', { name: /Settings/i }).first();
    await expect(settingsBtn).toBeVisible({ timeout: 15000 });
    await settingsBtn.click();

    // Open Test Mode, Diagnostics & Portal sub-tab
    const diagTab = page.getByRole('tab', { name: /Test Mode, Diagnostics/i }).first();
    await expect(diagTab).toBeVisible({ timeout: 10000 });
    await diagTab.click();

    const phoneInput = page.getByTestId('settings-test-sandbox-phone-input');
    await expect(phoneInput).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('settings-sms-status-badge')).toContainText('Pingcon');

    // Blank sandbox phone -> Test Dry-Run (0 credits)
    await page.getByTestId('settings-send-test-sms-btn').click();
    await expect(page.getByTestId('settings-sandbox-phone-feedback')).toContainText('Dry-Run OK');

    // Save +639179998888 -> normalized to 09179998888
    await phoneInput.fill('+639179998888');
    await page.getByTestId('settings-save-sandbox-phone-btn').click();
    await expect(page.getByTestId('settings-sandbox-phone-feedback')).toContainText('0917-999-8888');
    await expect(phoneInput).toHaveValue('09179998888');
  });
});
