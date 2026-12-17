import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero-egress Playwright verification (0 MB live Supabase egress, mocked auth + API)
test.use({ storageState: { cookies: [], origins: [] } });

function createSmsAllFlowsMock(page, {
  externalConfig = {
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
  },
  sandboxPhone = ''
} = {}) {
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

  const telemetry = { emailCalls: [], smsCalls: [] };

  const state = {
    settings: {
      external_email_delivery_config: externalConfig,
      test_external_email_delivery_config: externalConfig,
      test_sandbox_phone: sandboxPhone,
      supplier_directory_store: [
        {
          id: 'sup_email_and_phone',
          supplier_name: 'Alpha Email Vendor',
          email_to: 'claims@alpha-vendor.ph',
          email_cc: '',
          contact_phone: '09171001001',
          email_enabled: true
        },
        {
          id: 'sup_sms_only',
          supplier_name: 'Beta SMS-Only Vendor',
          email_to: '',
          email_cc: '',
          contact_phone: '09172002002',
          email_enabled: true
        }
      ],
      test_supplier_directory_store: [
        {
          id: 'sup_test_sms_only',
          supplier_name: 'Beta SMS-Only Vendor',
          email_to: '',
          email_cc: '',
          contact_phone: '09172002002',
          email_enabled: true
        }
      ],
      customer_directory_store: [
        {
          id: 'cust_email_and_phone',
          customer_name: 'Email Store Makati',
          pickup_address: '100 Ayala Ave, Makati',
          contact_phone: '09181111111',
          email_to: 'ops@emailstore.ph',
          email_cc: '',
          email_enabled: true
        },
        {
          id: 'cust_sms_only',
          customer_name: 'SMS-Only Store Cubao',
          pickup_address: '200 Aurora Blvd, QC',
          contact_phone: '09182222222',
          email_to: '',
          email_cc: '',
          email_enabled: true
        }
      ],
      test_customer_directory_store: [
        {
          id: 'cust_test_sms_only',
          customer_name: 'SMS-Only Store Cubao',
          pickup_address: '200 Aurora Blvd, QC',
          contact_phone: '09182222222',
          email_to: '',
          email_cc: '',
          email_enabled: true
        },
        {
          id: 'cust_test_email_and_phone',
          customer_name: 'Email Store Makati',
          pickup_address: '100 Ayala Ave, Makati',
          contact_phone: '09181111111',
          email_to: 'ops@emailstore.ph',
          email_cc: '',
          email_enabled: true
        }
      ]
    },
    reports: [
      {
        id: 951,
        rma_number: 'RMA-2026-951',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 4,
        total_quantity: 4,
        store_branch: 'Email Store Makati',
        reporter_name: 'Email Store Makati',
        ae_email: '',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'received_at_warehouse',
        reason: 'Damaged Packaging',
        photos: [],
        notes: '',
        ai_document_metadata: {
          customer_pickup: {
            stage: 'complete_received',
            receipt_status: 'complete',
            received_qty: 4,
            expected_qty: 4,
            destination_name: 'Email Store Makati',
            destination_contact_phone: '09181111111',
            customer_email_to: 'ops@emailstore.ph',
            customer_email_cc: ''
          }
        },
        audit_trail: [],
        created_at: '2026-12-17T01:00:00Z'
      },
      {
        id: 952,
        rma_number: 'RMA-2026-952',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 5,
        total_quantity: 5,
        store_branch: 'SMS-Only Store Cubao',
        reporter_name: 'SMS-Only Store Cubao',
        ae_email: '',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'received_at_warehouse',
        reason: 'Damaged Packaging',
        photos: [],
        notes: '',
        ai_document_metadata: {
          customer_pickup: {
            stage: 'complete_received',
            receipt_status: 'complete',
            received_qty: 5,
            expected_qty: 5,
            destination_name: 'SMS-Only Store Cubao',
            destination_contact_phone: '09182222222',
            customer_email_to: '',
            customer_email_cc: ''
          }
        },
        audit_trail: [],
        created_at: '2026-12-17T01:05:00Z'
      }
    ]
  };

  const install = async () => {
    await page.addInitScript(
      ({ authStorageKey: k, session, adminUser, extCfg, sPhone, testCustDir, testSupDir }) => {
        localStorage.setItem(k, JSON.stringify(session));
        localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...adminUser, loggedInAt: new Date().toISOString() }));
        localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
        localStorage.setItem('rma_portal_user', JSON.stringify(adminUser));
        localStorage.setItem('rma_portal_test_mode', 'false');
        localStorage.setItem('rma_portal_external_email_delivery_config', JSON.stringify(extCfg));
        localStorage.setItem('rma_portal_test_external_email_delivery_config', JSON.stringify(extCfg));
        localStorage.setItem('rma_portal_customer_directory_store', JSON.stringify(testCustDir));
        localStorage.setItem('rma_portal_test_customer_directory_store', JSON.stringify(testCustDir));
        localStorage.setItem('rma_portal_supplier_directory_store', JSON.stringify(testSupDir));
        localStorage.setItem('rma_portal_test_supplier_directory_store', JSON.stringify(testSupDir));
        if (sPhone) {
          localStorage.setItem('rma_portal_test_sandbox_phone', sPhone);
        } else {
          localStorage.removeItem('rma_portal_test_sandbox_phone');
        }
      },
      {
        authStorageKey,
        session: mockSupabaseSession,
        adminUser: mockAdminUser,
        extCfg: state.settings.test_external_email_delivery_config,
        sPhone: sandboxPhone,
        testCustDir: state.settings.test_customer_directory_store,
        testSupDir: state.settings.test_supplier_directory_store
      }
    );

    await page.route('**/auth/v1/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/user')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession.user) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
    });

    await page.route('**/rest/v1/**', async (route) => {
      const req = route.request();
      const method = req.method();
      const url = new URL(req.url());
      const pathname = url.pathname;

      if (pathname.endsWith('/users') || pathname.includes('/admin_users')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([mockAdminUser]) });
      }
      if (pathname.endsWith('/rma_settings')) {
        if (method === 'GET') {
          const rows = Object.entries(state.settings).map(([key, value]) => ({
            key,
            value,
            updated_at: '2026-12-17T01:00:00Z'
          }));
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        const body = req.postDataJSON?.() || {};
        const items = Array.isArray(body) ? body : [body];
        items.forEach((it) => { if (it?.key) state.settings[it.key] = it.value; });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(items) });
      }
      if (pathname.endsWith('/rma_reports')) {
        if (method === 'GET') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.reports) });
        }
        if (method === 'PATCH') {
          const patch = req.postDataJSON?.() || {};
          const idParam = url.searchParams.get('id') || '';
          const idMatch = idParam.match(/eq\.(\d+)/);
          const targetId = idMatch ? Number(idMatch[1]) : null;
          let updated = null;
          state.reports = state.reports.map((r) => {
            if (targetId && Number(r.id) === targetId) {
              updated = { ...r, ...patch };
              return updated;
            }
            return r;
          });
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated ? [updated] : []) });
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.route('**/api/send-email**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const action = url.searchParams.get('action') || '';
      if (action === 'sms-status') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, configured: true, senderName: 'Pingcon', tier: 'standard', maxCharsPerCredit: 160 })
        });
      }
      if (action === 'send-sms') {
        const body = req.postDataJSON?.() || {};
        telemetry.smsCalls.push(body);
        const isDry = Boolean(body.isTestMode && !body.sandboxPhone);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            dryRun: isDry,
            isTestMode: Boolean(body.isTestMode),
            sentTo: isDry ? '' : (body.sandboxPhone || body.to),
            intendedNumber: body.to,
            message: body.message,
            charCount: String(body.message || '').length,
            creditsUsed: isDry ? 0 : 1,
            senderName: 'Pingcon',
            ...(isDry ? { reason: 'Test Mode Sandbox Phone Number is blank — 0-credit dry-run.' } : {})
          })
        });
      }
      const body = req.postDataJSON?.() || {};
      telemetry.emailCalls.push(body);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, messageId: 'mock-msg-id' })
      });
    });
  };

  return { install, telemetry, state };
}

test.describe('Item #83: System-Wide Semaphore SMS Fallback (Email-Primary, Policy Gate & Test Isolation)', () => {
  test('1. Email-present = NO SMS; No-email + valid PH mobile + toggles ON = SMS sent (<= 160 chars)', async ({ page }) => {
    const mock = createSmsAllFlowsMock(page, { sandboxPhone: '' });
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    const customerHubTab = page.getByRole('button', { name: /Customer Returns/i }).first();
    await expect(customerHubTab).toBeVisible({ timeout: 20000 });
    await customerHubTab.click();

    // Case A: Reject RMA-2026-951 (has BOTH email ops@emailstore.ph AND phone 09181111111) -> EMAIL ONLY, ZERO SMS
    const row951 = page.locator('tr', { hasText: 'RMA-2026-951' }).first();
    await expect(row951).toBeVisible({ timeout: 15000 });
    await row951.locator('input[type="checkbox"]').check();
    await page.getByTestId('bulk-reject-claim-btn').click();
    await expect(page.getByTestId('customer-reject-claim-modal')).toBeVisible();
    // SMS fallback banner must NOT appear when email is present
    await expect(page.getByTestId('reject-sms-fallback-notice')).toHaveCount(0);
    await page.getByTestId('confirm-reject-claim-btn').click();
    await expect(page.getByTestId('customer-reject-claim-modal')).toBeHidden({ timeout: 10000 });

    expect(mock.telemetry.emailCalls.length).toBe(1);
    expect(mock.telemetry.emailCalls[0].emailType).toBe('customer_claim_rejected');
    expect(mock.telemetry.smsCalls.length).toBe(0);

    // Case B: Reject RMA-2026-952 (NO email, valid PH mobile 09182222222, toggles ON) -> SMS fallback fires!
    const row952 = page.locator('tr', { hasText: 'RMA-2026-952' }).first();
    await expect(row952).toBeVisible({ timeout: 15000 });
    await row952.locator('input[type="checkbox"]').check();
    await page.getByTestId('bulk-reject-claim-btn').click();
    await expect(page.getByTestId('customer-reject-claim-modal')).toBeVisible();
    await expect(page.getByTestId('reject-sms-fallback-notice')).toContainText('1-Credit SMS Fallback Ready');
    await page.getByTestId('confirm-reject-claim-btn').click();
    await expect(page.getByTestId('customer-reject-claim-modal')).toBeHidden({ timeout: 10000 });

    expect(mock.telemetry.emailCalls.length).toBe(2);
    expect(mock.telemetry.smsCalls.length).toBe(1);
    expect(mock.telemetry.smsCalls[0].emailType).toBe('customer_claim_rejected');
    expect(mock.telemetry.smsCalls[0].partyType).toBe('customer');
    expect(mock.telemetry.smsCalls[0].to).toBe('09182222222');
    expect(mock.telemetry.smsCalls[0].message.length).toBeLessThanOrEqual(160);
  });

  test('2. External Delivery Control toggle OFF strictly blocks SMS fallback (0 calls, 0 credits) & Settings reflects unified SMS governance', async ({ page }) => {
    const mock = createSmsAllFlowsMock(page, {
      externalConfig: {
        supplierExternalEmailsEnabled: false,
        customerExternalEmailsEnabled: true,
        supplierEmailTypes: { supplier_followup: true, rma_auto_disposed: false },
        customerEmailTypes: {
          customer_pickup_dispatch: true,
          customer_warehouse_arrival: true,
          customer_credit_memo: true,
          customer_replacement: true,
          customer_claim_rejected: false, // Explicitly OFF!
          customer_invite: true
        }
      },
      sandboxPhone: '09179998888'
    });
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    const customerHubTab = page.getByRole('button', { name: /Customer Returns/i }).first();
    await expect(customerHubTab).toBeVisible({ timeout: 20000 });
    await customerHubTab.click();

    const row952 = page.locator('tr', { hasText: 'RMA-2026-952' }).first();
    await expect(row952).toBeVisible({ timeout: 15000 });
    await row952.locator('input[type="checkbox"]').check();
    await page.getByTestId('bulk-reject-claim-btn').click();
    await expect(page.getByTestId('customer-reject-claim-modal')).toBeVisible();
    await expect(page.getByTestId('reject-sms-fallback-notice')).toContainText('SMS Fallback Blocked');
    await page.getByTestId('confirm-reject-claim-btn').click();
    await expect(page.getByTestId('customer-reject-claim-modal')).toBeHidden({ timeout: 10000 });

    // Email still sent internally, but SMS is STRICTLY BLOCKED (0 calls, 0 credits)
    expect(mock.telemetry.emailCalls.length).toBe(1);
    expect(mock.telemetry.smsCalls.length).toBe(0);

    // Also verify ExternalEmailDeliveryCard clearly states SMS fallback governance
    await page.getByRole('button', { name: /System Settings/i }).first().click();
    await expect(page.getByTestId('external-email-controls-card')).toContainText('Semaphore SMS fallbacks');
  });
});
