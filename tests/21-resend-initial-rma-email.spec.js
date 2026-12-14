import { test, expect } from '@playwright/test';
import {
  attachStrictGuards,
  gotoAdmin,
  navigateAdminSidebar,
  readSupabasePublicEnv,
  VERIFIED_BARCODE,
  VERIFIED_SKU
} from './helpers/testUtils.js';

// Zero dependency on tests/.auth/admin.json or any live Supabase Auth session
test.use({ storageState: { cookies: [], origins: [] } });

const MOCK_AUTH_USER = {
  id: '7c55fc98-0f3e-4118-a42a-e8cb7786e263',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'finance2@keysysincorporated.com',
  email_confirmed_at: '2026-10-21T03:42:01.683904Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {
    full_name: 'Danilo Alvaro Jr. (Super Admin)',
    name: 'Danilo Alvaro Jr. (Super Admin)',
    email: 'finance2@keysysincorporated.com'
  }
};

const MOCK_ADMIN_SESSION_USER = {
  id: 2,
  name: 'Danilo Alvaro Jr. (Super Admin)',
  email: 'finance2@keysysincorporated.com',
  role: 'super_admin',
  department: 'Finance Systems / IT'
};

function matchesCondition(row, col, cond) {
  const val = row?.[col];
  if (cond.startsWith('eq.')) return String(val ?? '') === cond.slice(3);
  if (cond.startsWith('neq.')) return String(val ?? '') !== cond.slice(4);
  if (cond.startsWith('not.eq.')) return String(val ?? '') !== cond.slice(7);
  if (cond.startsWith('in.(') && cond.endsWith(')')) {
    const items = cond.slice(4, -1).split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    return items.includes(String(val ?? ''));
  }
  return true;
}

async function installMocks(page, { rma_reports = [], rma_settings = [], nextEmailResponse = null } = {}) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const state = {
    tables: {
      products: [
        {
          id: 9000,
          barcode: VERIFIED_BARCODE,
          code: VERIFIED_SKU,
          name: 'Magnolia Daily Quezo 160g',
          price: 50,
          price_with_vat: 56,
          supplier_name: 'San Miguel Foods',
          unit_name: 'pc',
          is_verified: true,
          ae_name: 'Maria Santos',
          ae_email: 'maria.ae@pingconmarketing.com',
          created_at: '2026-11-01T00:00:00.000Z'
        }
      ],
      rma_reports: rma_reports.map((r) => ({ ...r })),
      rma_settings: rma_settings.map((s) => ({ ...s })),
      admin_users: [
        {
          id: 1,
          name: 'Danilo Alvaro Jr. (Super Admin)',
          email: 'finance2@keysysincorporated.com',
          role: 'super_admin',
          is_active: true,
          department: 'Finance Systems / IT'
        }
      ],
      credit_memos: [],
      supplier_claims: [],
      replacement_ledger: [],
      rma_invites: [],
      rma_items: [],
      portal_access_keys: [],
      device_intake_sessions: [],
      pin_requests: [],
      api_keys: [],
      otp_tokens: [],
      rma_tickets: []
    },
    capturedEmails: [],
    nextEmailResponse
  };

  await page.addInitScript(
    ({ authStorageKey: key, authUser, adminUser }) => {
      const nowSec = Math.floor(Date.now() / 1000);
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: 'mock-access-token',
          token_type: 'bearer',
          expires_in: 86400,
          expires_at: nowSec + 86400,
          refresh_token: 'mock-refresh-token',
          user: authUser
        })
      );
      localStorage.setItem(
        'rma_portal_admin_session',
        JSON.stringify({
          ...adminUser,
          loggedInAt: new Date().toISOString()
        })
      );
      localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
    },
    { authStorageKey, authUser: MOCK_AUTH_USER, adminUser: MOCK_ADMIN_SESSION_USER }
  );

  // Mock Supabase Auth & REST API
  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method().toUpperCase();

    if (url.pathname.includes('/auth/v1/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: MOCK_AUTH_USER, session: { access_token: 'mock-access-token', user: MOCK_AUTH_USER } })
      });
    }

    const restMatch = url.pathname.match(/\/rest\/v1\/([a-zA-Z0-9_]+)/);
    if (!restMatch) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }

    const tableName = restMatch[1];
    const rows = state.tables[tableName] || [];
    const accept = req.headers()['accept'] || '';
    const wantsObject = accept.includes('application/vnd.pgrst.object+json');

    const applyFilters = (list) => {
      let out = [...list];
      for (const [k, v] of url.searchParams.entries()) {
        if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
        out = out.filter((r) => matchesCondition(r, k, v));
      }
      return out;
    };

    if (method === 'GET' || method === 'HEAD') {
      const filtered = applyFilters(rows);
      if (wantsObject) {
        return route.fulfill({
          status: filtered.length > 0 ? 200 : 406,
          contentType: 'application/json',
          body: JSON.stringify(filtered[0] || { message: 'Row not found' })
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(filtered)
      });
    }

    if (method === 'POST') {
      let body = null;
      try { body = req.postDataJSON(); } catch {}
      const incoming = Array.isArray(body) ? body : [body];
      const inserted = incoming.map((item, idx) => ({
        id: item?.id || Date.now() + idx,
        ...item
      }));
      if (!state.tables[tableName]) state.tables[tableName] = [];
      state.tables[tableName].push(...inserted);
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(wantsObject ? inserted[0] : inserted)
      });
    }

    if (method === 'PATCH') {
      let patchBody = {};
      try { patchBody = req.postDataJSON() || {}; } catch {}
      const matched = applyFilters(rows);
      matched.forEach((row) => Object.assign(row, patchBody));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(wantsObject ? (matched[0] || null) : matched)
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  // Mock /api/send-email
  await page.route('**/api/send-email**', async (route) => {
    let payload = {};
    try { payload = route.request().postDataJSON() || {}; } catch {}
    state.capturedEmails.push(payload);

    if (typeof state.nextEmailResponse === 'function') {
      const custom = state.nextEmailResponse(payload);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(custom)
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        messageId: `<pw-msg-${state.capturedEmails.length}@pingcon>`,
        testMode: Boolean(payload.isTestMode),
        deliveredTo: payload.to,
        deliveredCc: Array.isArray(payload.cc) ? payload.cc : []
      })
    });
  });

  return state;
}

test('Manual Resend Initial RMA Email: Test Mode (Success + Failure) & Live Mode Routing + Audit Trail', async ({ page }) => {
  const guards = attachStrictGuards(page);

  const testCustomerRma = {
    id: 5001,
    rma_number: 'RMA-TEST-20261214-C01',
    rma_type: 'customer_inbound',
    barcode: VERIFIED_BARCODE,
    code: VERIFIED_SKU,
    name: 'Magnolia Daily Quezo 160g',
    quantity: 2,
    unit_name: 'pc',
    price: 50,
    price_with_vat: 56,
    status: 'pending',
    reason: 'Damaged Packaging',
    explanation: 'Box crushed during transit',
    store_branch: 'Test Branch QC',
    ae_name: 'Maria Santos',
    ae_email: 'maria.ae@pingconmarketing.com',
    reporter_name: 'Warehouse Clerk',
    reporter_contact: '09171234567',
    photos: ['https://example.com/test-proof-1.jpg'],
    ai_document_metadata: { is_test: true, test_mode: true },
    audit_trail: [],
    created_at: '2026-12-14T02:00:00.000Z'
  };

  const testSupplierRma = {
    id: 5002,
    rma_number: 'RMA-TEST-20261214-S01',
    rma_type: 'supplier_outbound',
    barcode: VERIFIED_BARCODE,
    code: VERIFIED_SKU,
    name: 'Magnolia Daily Quezo 160g',
    quantity: 4,
    unit_name: 'pc',
    price: 50,
    price_with_vat: 56,
    supplier_name: 'Test Supplier Corp',
    status: 'pending',
    reason: 'Expired Stock',
    reporter_name: 'Warehouse Clerk',
    reporter_contact: '09171234567',
    photos: [],
    ai_document_metadata: { is_test: true, test_mode: true },
    audit_trail: [],
    created_at: '2026-12-14T02:05:00.000Z'
  };

  const liveCustomerRma = {
    id: 5003,
    rma_number: 'RMA-20261214-L01',
    rma_type: 'customer_inbound',
    barcode: VERIFIED_BARCODE,
    code: VERIFIED_SKU,
    name: 'Magnolia Daily Quezo 160g',
    quantity: 1,
    unit_name: 'pc',
    price: 50,
    price_with_vat: 56,
    status: 'pending',
    reason: 'Defective Seal',
    store_branch: 'SM North EDSA',
    ae_name: 'Maria Santos',
    ae_email: 'maria.ae@pingconmarketing.com',
    reporter_name: 'Live Clerk',
    reporter_contact: '09179998888',
    photos: ['https://example.com/live-proof-1.jpg'],
    ai_document_metadata: {},
    audit_trail: [],
    created_at: '2026-12-14T02:10:00.000Z'
  };

  const state = await installMocks(page, {
    rma_reports: [testCustomerRma, testSupplierRma, liveCustomerRma],
    rma_settings: [
      {
        key: 'test_sandbox_email',
        value: 'sandbox-qa@keysysincorporated.com'
      },
      {
        key: 'test_email_recipients_by_type',
        value: {
          new_rma: {
            toList: ['sandbox-qa@keysysincorporated.com'],
            ccList: []
          }
        }
      },
      {
        key: 'email_recipients_by_type',
        value: {
          new_rma: {
            toList: ['live-ops@pingconmarketing.com'],
            ccList: ['live-finance@pingconmarketing.com']
          }
        }
      }
    ]
  });

  await gotoAdmin(page);

  // --- PART 1: TEST MODE CUSTOMER HUB RESEND (SUCCESS PATH) ---
  await navigateAdminSidebar(page, 'sandbox');
  await expect(page.getByText('RMA-TEST-20261214-C01')).toBeVisible({ timeout: 10000 });

  // Open row "⋯ More" menu -> click "Resend Initial RMA Email"
  const custRow = page.locator('tr', { hasText: 'RMA-TEST-20261214-C01' }).first();
  await custRow.locator('button[aria-label="More actions"]').click();
  await page.getByRole('menuitem', { name: /Resend Initial RMA Email/i }).click();

  // Assert QuickRMAActionModal opened directly to the inline confirmation panel
  await expect(page.getByTestId('initial-rma-email-card')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('initial-rma-email-status-pill')).toContainText('Not Recorded');
  await expect(page.getByTestId('resend-initial-rma-confirm-panel')).toBeVisible();
  await expect(page.getByTestId('resend-initial-rma-mode-badge')).toContainText(/Test Mode Sandbox/i);
  await expect(page.getByTestId('resend-preview-to')).toContainText('sandbox-qa@keysysincorporated.com');
  await expect(page.getByTestId('resend-initial-rma-confirm-panel')).not.toContainText('maria.ae@pingconmarketing.com');

  // Click Confirm & Send Email
  await page.getByTestId('confirm-resend-initial-rma-email-btn').click();
  await expect(page.getByTestId('resend-initial-rma-feedback')).toContainText(/Initial RMA alert email resent \(Test Mode Sandbox\)/i);
  await expect(page.getByTestId('initial-rma-email-status-pill')).toContainText(/Resent/i);

  // Verify intercepted /api/send-email payload
  expect(state.capturedEmails.length).toBe(1);
  expect(state.capturedEmails[0].emailType).toBe('new_rma');
  expect(state.capturedEmails[0].isTestMode).toBe(true);
  expect(state.capturedEmails[0].to).toContain('sandbox-qa@keysysincorporated.com');
  expect(state.capturedEmails[0].cc).not.toContain('maria.ae@pingconmarketing.com');
  expect(state.capturedEmails[0].attachments.some((a) => a.filename.endsWith('.xlsx'))).toBe(true);
  expect(state.capturedEmails[0].attachments.some((a) => a.filename === 'proof_photo_1.jpg')).toBe(true);

  // Verify audit trail milestone rendered in modal & persisted in state
  await expect(page.getByText('Initial RMA Alert Email Manually Resent')).toBeVisible();
  const updatedCust = state.tables.rma_reports.find((r) => r.rma_number === 'RMA-TEST-20261214-C01');
  expect(updatedCust.ai_document_metadata.initial_rma_email.status).toBe('resent');
  expect(updatedCust.audit_trail.some((e) => e.action === 'INITIAL_RMA_EMAIL_RESENT')).toBe(true);

  // Close modal
  await page.getByRole('button', { name: /Done \/ Close/i }).click();

  // --- PART 2: TEST MODE SUPPLIER RTV RESEND (FAILURE PATH) ---
  await page.getByRole('button', { name: /Supplier RTV/i }).first().click();
  await expect(page.getByText('RMA-TEST-20261214-S01')).toBeVisible({ timeout: 10000 });

  state.nextEmailResponse = () => ({
    success: false,
    error: 'SMTP 535 Authentication Failed'
  });

  const supRow = page.locator('tr', { hasText: 'RMA-TEST-20261214-S01' }).first();
  await supRow.locator('button[aria-label="More actions"]').click();
  await page.getByRole('menuitem', { name: /Resend Initial RMA Email/i }).click();

  await expect(page.getByTestId('resend-initial-rma-confirm-panel')).toBeVisible({ timeout: 10000 });
  await page.getByTestId('confirm-resend-initial-rma-email-btn').click();

  await expect(page.getByTestId('resend-initial-rma-feedback')).toContainText('SMTP 535 Authentication Failed');
  await expect(page.getByTestId('initial-rma-email-status-pill')).toContainText(/Last Send Failed/i);
  await expect(page.getByText('Manual Initial RMA Email Resend Failed')).toBeVisible();

  const updatedSup = state.tables.rma_reports.find((r) => r.rma_number === 'RMA-TEST-20261214-S01');
  expect(updatedSup.ai_document_metadata.initial_rma_email.status).toBe('failed');
  expect(updatedSup.audit_trail.some((e) => e.action === 'INITIAL_RMA_EMAIL_RESEND_FAILED')).toBe(true);

  await page.getByRole('button', { name: /Done \/ Close/i }).click();

  // --- PART 3: LIVE MODE CUSTOMER HUB RESEND (LIVE ROUTING + AE CC) ---
  state.nextEmailResponse = null;
  await navigateAdminSidebar(page, 'customer_reports');
  await expect(page.getByText('RMA-20261214-L01')).toBeVisible({ timeout: 10000 });

  const liveRow = page.locator('tr', { hasText: 'RMA-20261214-L01' }).first();
  await liveRow.locator('button[aria-label="More actions"]').click();
  await page.getByRole('menuitem', { name: /Resend Initial RMA Email/i }).click();

  await expect(page.getByTestId('resend-initial-rma-confirm-panel')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('resend-initial-rma-mode-badge')).toContainText(/Live Production/i);
  await expect(page.getByTestId('resend-preview-to')).toContainText('live-ops@pingconmarketing.com');
  await expect(page.getByTestId('resend-preview-cc')).toContainText('maria.ae@pingconmarketing.com');

  await page.getByTestId('confirm-resend-initial-rma-email-btn').click();
  await expect(page.getByTestId('resend-initial-rma-feedback')).toContainText(/Initial RMA alert email resent \(Live Production\)/i);

  const liveEmail = state.capturedEmails[state.capturedEmails.length - 1];
  expect(liveEmail.isTestMode).toBe(false);
  expect(liveEmail.emailType).toBe('new_rma');
  expect(liveEmail.to).toContain('live-ops@pingconmarketing.com');
  expect(liveEmail.cc).toContain('maria.ae@pingconmarketing.com');
  expect(liveEmail.cc).toContain('live-finance@pingconmarketing.com');

  guards.assertClean('Manual Resend Initial RMA Email');
});
