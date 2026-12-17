import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function setupMilestoneMocks(page) {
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
  const twoDaysAgoIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const oneDayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const state = {
    settings: {
      // Legacy saved config intentionally omits rma_auto_disposed to prove it defaults to OFF
      external_email_delivery_config: {
        supplierExternalEmailsEnabled: true,
        customerExternalEmailsEnabled: false,
        supplierEmailTypes: {
          weekly_supplier_report: true,
          supplier_followup: true,
          pickup_debit_claim: true,
          pickup_replacement: true,
          followup_closed: true,
          supplier_invite: true
        }
      },
      test_external_email_delivery_config: {
        supplierExternalEmailsEnabled: true,
        customerExternalEmailsEnabled: false,
        supplierEmailTypes: {
          weekly_supplier_report: true,
          supplier_followup: true,
          pickup_debit_claim: true,
          pickup_replacement: true,
          followup_closed: true,
          supplier_invite: true
        }
      },
      daily_followup_config: {
        autoEnabled: true,
        autoSendTimePht: '13:00',
        customerFollowUpDefaultEnabled: false,
        testStepIntervalSeconds: 30,
        testAutoCronEnabled: false
      },
      supplier_directory_store: [
        { supplier_name: 'Milestone Vendor Corp', email_to: 'rtv@milestonevendor.com', email_enabled: true }
      ],
      test_supplier_directory_store: [
        { supplier_name: 'Milestone Vendor Corp', email_to: 'vendor-sandbox@testcorp.com', email_enabled: true }
      ],
      customer_directory_store: []
    },
    reports: [
      {
        id: 1001,
        rma_number: 'RMA-2026-1001-MILE',
        rma_type: 'supplier_outbound',
        barcode: '4800999001001',
        code: 'SKU-1001',
        name: 'Milestone Test Crackers 100g',
        quantity: 4,
        total_quantity: 4,
        supplier_name: 'Milestone Vendor Corp',
        price: 100,
        price_with_vat: 112,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=photo-1001'],
        ai_document_metadata: {
          follow_up: {
            enabled: true,
            started_at: twoDaysAgoIso,
            step2_email_sent_at: oneDayAgoIso,
            step2_email_sent_day: 1,
            last_sent_at: oneDayAgoIso,
            last_sent_day: 1,
            sent_count: 1
          }
        },
        audit_trail: [],
        created_at: twoDaysAgoIso
      }
    ],
    products: [],
    settingsUpserts: []
  };

  const install = async () => {
    await page.addInitScript(({ key, session, user }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
        window.localStorage.removeItem('rma_portal_external_email_delivery_config');
        window.localStorage.removeItem('rma_portal_test_external_email_delivery_config');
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
            const rows = Object.entries(state.settings).map(([k, v]) => ({ key: k, value: v, updated_at: nowIso }));
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
          }
          if (method === 'POST' || method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const items = Array.isArray(body) ? body : [body];
            for (const item of items) {
              if (item?.key) {
                state.settings[item.key] = item.value;
                state.settingsUpserts.push(item);
              }
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(items) });
          }
        }
        if (table === 'rma_reports') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.reports) });
        }
        if (table === 'products') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.products) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }

      if (url.includes('/api/send-email')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, statusSummary: null, logs: [] }) });
      }

      return route.continue();
    });
  };

  return { state, install };
}

test('Item #80: Auto-Dispose supplier toggle defaults to OFF in Live & Test scopes, persists cleanly, and Settings displays milestone cadence', async ({ page }) => {
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  const mock = setupMilestoneMocks(page);
  await mock.install();

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });

  // Navigate to Settings -> Email & Recipients
  await page.getByRole('button', { name: /Settings/i }).first().click({ timeout: 15000 });
  await expect(page.getByTestId('external-email-controls-card')).toBeVisible({ timeout: 15000 });

  // 1. Live Scope: rma_auto_disposed MUST default to OFF (Internal Only) even though saved config omitted the key
  const liveAutoDisposeToggle = page.getByTestId('toggle-supplier-email-type-rma_auto_disposed');
  const liveAutoDisposeStatus = page.getByTestId('status-supplier-email-type-rma_auto_disposed');
  await expect(liveAutoDisposeToggle).toBeVisible();
  await expect(liveAutoDisposeToggle).toHaveAttribute('aria-checked', 'false');
  await expect(liveAutoDisposeStatus).toHaveText(/Internal Only/i);

  // Confirm supplier_followup reflects milestone wording ("Step 2 — 10-Day Pickup Window Notice")
  await expect(page.getByTestId('external-email-controls-card')).toContainText('Step 2 — 10-Day Pickup Window Notice');
  await expect(page.getByTestId('external-email-controls-card')).not.toContainText('Daily 10-Day Pickup Follow-Ups');

  // 2. Switch to Test Mode Scope inside External Email Delivery Controls and toggle Auto-Dispose ON
  await page.getByTestId('ext-email-scope-test').click();
  await expect(liveAutoDisposeToggle).toHaveAttribute('aria-checked', 'false');
  await liveAutoDisposeToggle.click();
  await expect(liveAutoDisposeToggle).toHaveAttribute('aria-checked', 'true');
  await expect(liveAutoDisposeStatus).toHaveText(/Enabled/i);

  // Switch back to Live Scope -> must STILL be OFF (strict Live vs. Test isolation!)
  await page.getByTestId('ext-email-scope-live').click();
  await expect(liveAutoDisposeToggle).toHaveAttribute('aria-checked', 'false');
  await expect(liveAutoDisposeStatus).toHaveText(/Internal Only/i);

  // 3. Check Settings -> Schedules & 10-Day SLA tab for milestone wording (no "Auto-Send Daily Follow-Ups")
  await page.getByRole('tab', { name: /Schedules & 10-Day SLA/i }).click();
  await expect(page.getByText(/Auto-Send Step 2 Window Notice/i).first()).toBeVisible({ timeout: 8000 });
  await expect(page.getByText(/Outbound 10-Day Milestone SLA/i).first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
