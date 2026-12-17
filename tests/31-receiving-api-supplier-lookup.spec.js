import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function setupReceivingLookupMocks(page) {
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
        { id: 'sup_acme', supplier_name: 'Acme Commercial Corp', email_to: 'acme-rtv@acme.com', email_cc: '', email_enabled: true },
        { id: 'sup_beta', supplier_name: 'Beta Trading Co', email_to: 'beta-claims@betatrading.com', email_cc: 'ap@betatrading.com', email_enabled: true }
      ],
      test_supplier_directory_store: [
        { id: 'sup_test_beta', supplier_name: 'Beta Trading Co', email_to: 'beta-sandbox@testcorp.com', email_cc: '', email_enabled: true }
      ],
      customer_directory_store: []
    },
    reports: [
      {
        id: 2001,
        rma_number: 'RMA-2026-2001-RCV',
        rma_type: 'supplier_outbound',
        barcode: '4800999002001',
        code: 'SKU-MULTI-01',
        name: 'Multi-Supplier Biscuits 250g',
        quantity: 6,
        total_quantity: 6,
        supplier_name: 'Acme Commercial Corp',
        po_number: 'PO-2026-100',
        price: 150,
        price_with_vat: 168,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=photo-2001'],
        ai_document_metadata: {
          receiving_lookup: {
            matched_sku: 'SKU-MULTI-01',
            selection_mode: 'latest_multi',
            selected_supplier_name: 'Acme Commercial Corp',
            delivered_at: '2026-12-10T02:00:00Z',
            po_number: 'PO-2026-100',
            reference_number: 'RCV-2026-100',
            sales_invoice_number: 'SI-100',
            matched_suppliers: [
              {
                supplier_id: 11,
                supplier_name: 'Acme Commercial Corp',
                delivered_at: '2026-12-10T02:00:00Z',
                po_number: 'PO-2026-100',
                reference_number: 'RCV-2026-100',
                sales_invoice_number: 'SI-100',
                delivery_count: 2
              },
              {
                supplier_id: 12,
                supplier_name: 'Beta Trading Co',
                delivered_at: '2026-12-08T04:00:00Z',
                po_number: 'PO-2026-200',
                reference_number: 'RCV-2026-200',
                sales_invoice_number: 'SI-200',
                delivery_count: 1
              }
            ]
          },
          follow_up: {
            enabled: true,
            started_at: nowIso,
            supplier_name: 'Acme Commercial Corp',
            supplier_email_to: 'acme-rtv@acme.com'
          }
        },
        audit_trail: [],
        created_at: nowIso
      },
      {
        id: 2002,
        rma_number: 'RMA-2026-2002-NOSKU',
        rma_type: 'supplier_outbound',
        barcode: '4800999002002',
        code: null,
        name: 'Unmatched No-SKU Item',
        quantity: 2,
        total_quantity: 2,
        supplier_name: 'Pending Assignment',
        po_number: null,
        price: 80,
        price_with_vat: 89.6,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Damaged Packaging',
        photos: [],
        ai_document_metadata: {},
        audit_trail: [],
        created_at: nowIso
      }
    ],
    products: [],
    reportPatches: [],
    settingsUpserts: []
  };

  const install = async () => {
    await page.addInitScript(({ key, session, user }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
        window.localStorage.removeItem('rma_portal_supplier_directory_store');
        window.localStorage.removeItem('rma_portal_test_supplier_directory_store');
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
        if (table === 'products' || table === 'supplier_claims' || table === 'credit_memos' || table === 'rma_invites') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }

      if (url.includes('/api/receiving')) {
        const parsed = new URL(url);
        const sku = String(parsed.searchParams.get('sku') || '').toUpperCase();
        const ref = String(parsed.searchParams.get('reference') || '').trim();
        if (ref) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              configured: true,
              reference: ref,
              data: {
                id: 501,
                reference_number: ref,
                status: 'received',
                received_at: '2026-12-08T04:00:00Z',
                supplier_name: 'Beta Trading Co',
                po_number: 'PO-2026-200',
                sales_invoice_number: 'SI-200',
                items: [
                  {
                    id: 1,
                    sku: 'SKU-MULTI-01',
                    catalog_name: 'Multi-Supplier Biscuits 250g',
                    item_name: 'Multi-Supplier Biscuits 250g',
                    barcode: '4800999002001',
                    quantity: 5,
                    unit: 'case',
                    pieces_per_unit: 12,
                    total_pieces: 60
                  }
                ]
              }
            })
          });
        }
        if (sku === 'SKU-MULTI-01') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              configured: true,
              matched: true,
              sku,
              suppliers: state.reports[0].ai_document_metadata.receiving_lookup.matched_suppliers,
              records: [
                {
                  id: 500,
                  reference_number: 'RCV-2026-100',
                  status: 'received',
                  received_at: '2026-12-10T02:00:00Z',
                  supplier_name: 'Acme Commercial Corp',
                  po_number: 'PO-2026-100',
                  sales_invoice_number: 'SI-100',
                  matched_items: [
                    {
                      id: 1,
                      sku: 'SKU-MULTI-01',
                      item_name: 'Multi-Supplier Biscuits 250g',
                      barcode: '4800999002001',
                      quantity: 10,
                      unit: 'case',
                      pieces_per_unit: 12,
                      total_pieces: 120
                    }
                  ]
                }
              ]
            })
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, configured: true, matched: false, sku, suppliers: [], records: [] })
        });
      }

      if (url.includes('/api/send-email')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
      }

      return route.continue();
    });
  };

  return { state, install };
}

test('Receiving API supplier badges, multi-supplier inline switcher, PO/Delivered Date sync, and Pending Assignment preservation', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const { state, install } = setupReceivingLookupMocks(page);
  await install();

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });

  // Navigate to Supplier Claims (RTV) tab
  const supplierTabBtn = page.getByRole('button', { name: /Supplier Claims \(RTV\)/i }).first();
  await expect(supplierTabBtn).toBeVisible({ timeout: 15000 });
  await supplierTabBtn.click();

  // 1. Verify badges on matched multi-supplier RMA vs unmatched no-SKU RMA
  await expect(page.getByTestId('rma-delivered-date-badge-RMA-2026-2001-RCV')).toContainText('Delivered: 2026-12-10');
  await expect(page.getByTestId('rma-multi-supplier-badge-RMA-2026-2001-RCV')).toContainText('1 of 2 suppliers');
  await expect(page.getByTestId('rma-delivered-date-badge-RMA-2026-2002-NOSKU')).toHaveCount(0);

  // 2. Open QuickRMAActionModal on the multi-supplier RMA
  await page.getByText('RMA-2026-2001-RCV').first().click();
  await expect(page.getByTestId('quick-rma-supplier-display')).toContainText('Acme Commercial Corp');
  await expect(page.getByTestId('quick-rma-delivered-date')).toContainText('Delivered: 2026-12-10');
  await expect(page.getByTestId('quick-rma-multi-supplier-pill')).toContainText('1 of 2 receiving suppliers');

  // 3. Switch to Beta Trading Co via inline matched-supplier dropdown
  const switcher = page.getByTestId('quick-rma-matched-supplier-select');
  await expect(switcher).toBeVisible();
  await switcher.selectOption('Beta Trading Co');

  // Verify live UI immediately updates supplier + delivered date
  await expect(page.getByTestId('quick-rma-supplier-display')).toContainText('Beta Trading Co');
  await expect(page.getByTestId('quick-rma-delivered-date')).toContainText('Delivered: 2026-12-08');

  // Verify minimal PATCH payload updated supplier_name, po_number, delivered_at, and auto-populated Live directory email
  expect(state.reportPatches.length).toBeGreaterThanOrEqual(1);
  const lastPatch = state.reportPatches[state.reportPatches.length - 1];
  expect(lastPatch.id).toBe(2001);
  expect(lastPatch.body.supplier_name).toBe('Beta Trading Co');
  expect(lastPatch.body.po_number).toBe('PO-2026-200');
  expect(lastPatch.body.ai_document_metadata.receiving_lookup.delivered_at).toBe('2026-12-08T04:00:00Z');
  expect(lastPatch.body.ai_document_metadata.receiving_lookup.selection_mode).toBe('manual');
  expect(lastPatch.body.ai_document_metadata.follow_up.supplier_email_to).toBe('beta-claims@betatrading.com');
  expect(lastPatch.body.ai_document_metadata.follow_up.supplier_email_cc).toBe('ap@betatrading.com');

  // 4. Verify In-RMA Warehouse Receiving Details card & on-demand full slip inspection
  await expect(page.getByTestId('quick-rma-receiving-details-card')).toContainText('RCV-2026-200');
  await page.getByTestId('quick-rma-inspect-slip-btn').click();
  await expect(page.getByTestId('warehouse-receiving-inspector-modal')).toBeVisible();
  await expect(page.getByTestId('receiving-inspector-slip-detail')).toContainText('RCV-2026-200');
  await expect(page.getByTestId('receiving-inspector-slip-detail')).toContainText('60');
  await page.getByLabel('Close Warehouse Receiving Inspector').click();

  // Close QuickRMAActionModal and test standalone Inspect Receiving toolbar button
  await page.getByRole('button', { name: /Done \/ Close/i }).click();
  await page.getByTestId('open-receiving-inspector-btn').click();
  await expect(page.getByTestId('warehouse-receiving-inspector-modal')).toBeVisible();
  await page.getByTestId('receiving-inspector-query-input').fill('SKU-MULTI-01');
  await page.getByTestId('receiving-inspector-search-btn').click();
  await expect(page.getByTestId('receiving-inspector-records-list')).toContainText('RCV-2026-100');
  await expect(page.getByTestId('receiving-inspector-records-list')).toContainText('120');

  // Verify Live vs Test directory isolation (zero writes to test_supplier_directory_store)
  expect(state.settingsUpserts.some((u) => u.key === 'test_supplier_directory_store')).toBe(false);
  expect(pageErrors).toEqual([]);
});
