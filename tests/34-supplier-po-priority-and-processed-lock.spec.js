import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function setupSupplierIntegrityMocks(page) {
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

  const state = {
    settings: {
      supplier_directory_store: [
        { id: 'sup_strong', supplier_name: 'Strong Brands Distributor, Inc.', email_to: 'claims@strongbrands.com', email_cc: '', email_enabled: true },
        { id: 'sup_suy', supplier_name: 'Suy Sing Commercial Corp', email_to: 'ap@suysing.com', email_cc: '', email_enabled: true },
        { id: 'sup_override', supplier_name: 'Verified Override Corp', email_to: 'override@verified.com', email_cc: '', email_enabled: true }
      ],
      customer_directory_store: []
    },
    claims: [
      {
        id: 173,
        claim_number: 'RTV-2026-0044-UXCR',
        supplier_name: 'Strong Brands Distributor, Inc.',
        status: 'settled',
        total_quantity: 1,
        total_claim_amount: 120,
        items: [],
        created_at: nowIso
      }
    ],
    reports: [
      {
        id: 2637,
        rma_number: 'RMA-2026-00165-B87VL',
        rma_type: 'supplier_outbound',
        barcode: '48000012637',
        code: 'P0829P',
        name: 'P0829P Purefoods Star Corned Beef 150g x1',
        quantity: 1,
        total_quantity: 1,
        // Intentional split-brain fixture to verify single canonical source of truth in UI:
        supplier_name: 'Suy Sing Commercial Corp',
        po_number: 'PO-30790',
        price: 107.14,
        price_with_vat: 120,
        unit_name: 'pc',
        status: 'picked_up',
        disposition: 'Return to supplier for Debit Claim',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=photo-2637'],
        ai_document_metadata: {
          supplier_pickup: {
            claim_number: 'RTV-2026-0044-UXCR',
            disposition: 'supplier_credit',
            picked_up_at: '2026-12-07T06:05:49.117Z',
            supplier_name: 'Strong Brands Distributor, Inc.'
          },
          follow_up: {
            enabled: false,
            supplier_name: 'Strong Brands Distributor, Inc.'
          },
          receiving_lookup: {
            matched_sku: 'P0829P',
            selection_mode: 'latest_po_multi',
            selected_supplier_name: 'Strong Brands Distributor, Inc.',
            delivered_at: '2026-12-01T08:00:00Z',
            po_number: 'PO-30790',
            matched_suppliers: [
              { supplier_id: 1, supplier_name: 'Strong Brands Distributor, Inc.', delivered_at: '2026-12-01T08:00:00Z', po_number: 'PO-30790', delivery_count: 1 },
              { supplier_id: 2, supplier_name: 'Suy Sing Commercial Corp', delivered_at: '2026-12-02T08:00:00Z', po_number: null, delivery_count: 1 }
            ]
          }
        },
        audit_trail: [],
        created_at: nowIso
      }
    ],
    reportPatches: []
  };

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
            const eqMatch = keyParam.match(/^eq\.(.+)$/);
            if (eqMatch) {
              const val = state.settings[eqMatch[1]];
              const row = val !== undefined ? { key: eqMatch[1], value: val, updated_at: nowIso } : null;
              return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? row : (row ? [row] : [])) });
            }
            const rows = Object.entries(state.settings).map(([k, v]) => ({ key: k, value: v, updated_at: nowIso }));
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        }
        if (table === 'supplier_claims') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? state.claims[0] : state.claims) });
        }
        if (table === 'rma_reports') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (state.reports[0] || null) : state.reports) });
          }
          if (method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const idParam = parsed.searchParams.get('id') || '';
            const idMatch = idParam.match(/eq\.(\d+)/);
            const targetId = idMatch ? Number(idMatch[1]) : null;
            const idx = state.reports.findIndex((r) => r.id === targetId);
            if (idx >= 0) {
              state.reports[idx] = { ...state.reports[idx], ...body };
              state.reportPatches.push({ id: targetId, body });
            }
            const updated = idx >= 0 ? state.reports[idx] : body;
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? updated : [updated]) });
          }
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
      }

      return route.continue();
    });
  };

  return { state, install };
}

test('Split-brain canonical display + processed-RMA supplier soft-lock and warning override syncs all metadata', async ({ page }) => {
  const { state, install } = setupSupplierIntegrityMocks(page);
  await install();

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  const supplierTabBtn = page.getByRole('button', { name: /Supplier Claims \(RTV\)/i }).first();
  await expect(supplierTabBtn).toBeVisible({ timeout: 20000 });
  await supplierTabBtn.click();

  // 1. Verify SupplierClaimsTab displays canonical supplier ("Strong Brands Distributor, Inc."), NOT stale "Suy Sing Commercial Corp"
  const row = page.locator('tr', { hasText: 'RMA-2026-00165-B87VL' }).first();
  await expect(row).toBeVisible({ timeout: 15000 });
  await expect(row).toContainText('Strong Brands Distributor, Inc.');
  await expect(row).not.toContainText('Suy Sing Commercial Corp');

  // 2. Open QuickRMAActionModal and verify identical canonical display + Latest PO Delivery pill + header lock pill + hidden inline switcher
  await row.getByText('RMA-2026-00165-B87VL').first().click();
  await expect(page.getByTestId('quick-rma-supplier-display')).toContainText('Strong Brands Distributor, Inc.');
  await expect(page.getByTestId('quick-rma-multi-supplier-pill')).toContainText('Latest PO Delivery');
  await expect(page.getByTestId('quick-rma-header-supplier-lock-pill')).toContainText('Debit Claim RTV-2026-0044-UXCR');
  await expect(page.getByTestId('quick-rma-matched-supplier-select')).toHaveCount(0);

  // 3. Open Edit Details & Documents -> verify Supplier Name & matched dropdown are locked by default
  await page.getByRole('button', { name: /Edit Details & Documents/i }).click();
  await expect(page.getByTestId('quick-rma-supplier-lock-badge')).toContainText('Locked — Debit Claim RTV-2026-0044-UXCR');
  const supplierInput = page.getByTestId('edit-rma-supplier-name-input');
  await expect(supplierInput).toBeDisabled();
  await expect(page.getByTestId('edit-rma-matched-supplier-select')).toBeDisabled();

  // 4. Click "Unlock to Edit Supplier" -> verify warning confirmation -> confirm unlock
  await page.getByTestId('quick-rma-unlock-supplier-btn').click();
  await expect(page.getByTestId('quick-rma-unlock-supplier-warning')).toBeVisible();
  await expect(page.getByTestId('quick-rma-unlock-supplier-warning')).toContainText('RTV-2026-0044-UXCR');
  await page.getByTestId('quick-rma-confirm-unlock-supplier-btn').click();

  await expect(supplierInput).toBeEnabled();
  await supplierInput.fill('Verified Override Corp');
  await page.getByRole('button', { name: /Save Changes/i }).click();

  // 5. Assert single synchronized PATCH updates rma_reports.supplier_name, supplier_pickup.supplier_name, follow_up.supplier_name, and audit_trail
  await expect.poll(() => state.reportPatches.length, { timeout: 10000 }).toBeGreaterThan(0);
  const patch = state.reportPatches[state.reportPatches.length - 1].body;
  expect(patch.supplier_name).toBe('Verified Override Corp');
  expect(patch.ai_document_metadata?.supplier_pickup?.supplier_name).toBe('Verified Override Corp');
  expect(patch.ai_document_metadata?.follow_up?.supplier_name).toBe('Verified Override Corp');
  expect(
    (patch.audit_trail || []).some((e) => e?.action === 'SUPPLIER_OVERRIDE_ON_PROCESSED_RMA')
  ).toBe(true);
});
