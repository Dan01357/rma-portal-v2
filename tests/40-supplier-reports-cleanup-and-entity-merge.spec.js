import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function createZeroEgressMergeMock(page) {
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

  const state = {
    products: [
      {
        id: 701,
        barcode: '4800111222333',
        code: 'SKU-GAINS-01',
        name: 'Gains Instant Coffee 100g',
        supplier_name: 'Gains Group Inc',
        price: 100,
        price_with_vat: 112,
        unit_name: 'pc',
        is_verified: true
      }
    ],
    reports: [
      // Active Supplier RTV RMA under "Gains Group Inc." (with trailing period)
      {
        id: 1001,
        rma_number: 'RMA-2026-10001-AAAAA',
        rma_type: 'supplier_outbound',
        supplier_name: 'Gains Group Inc.',
        name: 'Gains Instant Coffee 100g',
        code: 'SKU-GAINS-01',
        barcode: '4800111222333',
        quantity: 5,
        unit_name: 'pc',
        price: 100,
        price_with_vat: 112,
        status: 'pending',
        reason: '1- Damaged Box / Damaged Packaging',
        photos: [],
        created_at: '2026-12-20T02:00:00.000Z',
        ai_document_metadata: { follow_up: { supplier_name: 'Gains Group Inc.' } }
      },
      // Live Supplier RTV RMA still under old "Alpha Foods" (for testing Supplier Merge)
      {
        id: 1002,
        rma_number: 'RMA-2026-10002-BBBBB',
        rma_type: 'supplier_outbound',
        supplier_name: 'Alpha Foods',
        name: 'Alpha Crackers 200g',
        code: 'SKU-ALP-01',
        barcode: '4800222333444',
        quantity: 4,
        unit_name: 'pc',
        price: 50,
        price_with_vat: 56,
        status: 'pending',
        reason: '1- Damaged Box / Damaged Packaging',
        photos: [],
        created_at: '2026-12-21T02:00:00.000Z',
        ai_document_metadata: { follow_up: { supplier_name: 'Alpha Foods' } }
      },
      // Live Supplier RTV RMA under "Alpha Foods Inc."
      {
        id: 1003,
        rma_number: 'RMA-2026-10003-CCCCC',
        rma_type: 'supplier_outbound',
        supplier_name: 'Alpha Foods Inc.',
        name: 'Alpha Biscuits 150g',
        code: 'SKU-ALP-02',
        barcode: '4800222333445',
        quantity: 6,
        unit_name: 'pc',
        price: 40,
        price_with_vat: 44.8,
        status: 'pending',
        reason: '1- Damaged Box / Damaged Packaging',
        photos: [],
        created_at: '2026-12-21T03:00:00.000Z',
        ai_document_metadata: { follow_up: { supplier_name: 'Alpha Foods Inc.' } }
      },
      // Test Mode Supplier RTV RMA under "Alpha Foods" (must NOT be touched by Live Merge!)
      {
        id: 2001,
        rma_number: 'RMA-TEST-2026-20001-ZZZZZ',
        rma_type: 'supplier_outbound',
        supplier_name: 'Alpha Foods',
        name: 'Sandbox Alpha Pack',
        code: 'SKU-SBX-ALP',
        barcode: '48999990001',
        quantity: 2,
        unit_name: 'pc',
        price: 50,
        price_with_vat: 56,
        status: 'pending',
        reason: '1- Damaged Box / Damaged Packaging',
        photos: [],
        created_at: '2026-12-21T04:00:00.000Z',
        ai_document_metadata: { is_test: true, test_mode: true }
      },
      // Live Customer Hub RMA under "Savemore Makati" (for testing Customer Merge)
      {
        id: 3001,
        rma_number: 'RMA-2026-30001-DDDDD',
        rma_type: 'customer_inbound',
        store_branch: 'Savemore Makati',
        name: 'Customer Return Juice 1L',
        code: 'SKU-JUICE-01',
        barcode: '4800333444555',
        quantity: 3,
        unit_name: 'pc',
        price: 80,
        price_with_vat: 89.6,
        status: 'pending',
        reason: '1- Damaged Box / Damaged Packaging',
        photos: [],
        created_at: '2026-12-21T05:00:00.000Z',
        ai_document_metadata: {
          customer_pickup: {
            destination_name: 'Savemore Makati',
            destination_address: '123 Ayala Ave, Makati'
          }
        }
      }
    ],
    supplierClaims: [
      {
        id: 501,
        claim_number: 'RTV-2026-0042-ABCD',
        supplier_name: 'Alpha Foods',
        generated_by: 'Admin',
        total_quantity: 4,
        total_claim_amount: 224,
        status: 'generated',
        created_at: '2026-12-21T03:00:00.000Z',
        items: [{ rma_number: 'RMA-2026-10002-BBBBB', quantity: 4, price: 56 }]
      }
    ],
    creditMemos: [
      {
        id: 601,
        credit_memo_number: 'CM-2026-0010-XYZW',
        rma_number: 'RMA-2026-30001-DDDDD',
        supplier_name: 'Savemore Makati',
        quantity: 3,
        unit_price: 89.6,
        amount: 268.8,
        credit_amount: 268.8,
        status: 'generated',
        credit_issued_at: '2026-12-21T06:00:00.000Z',
        notes: ''
      }
    ],
    settings: {
      supplier_directory_store: [
        // Orphaned 0-RMA supplier (must NOT show in Supplier Reports!)
        {
          id: 'sup_gains_old',
          supplier_name: 'Gains Group Inc',
          email_to: 'old@gains.ph',
          email_cc: '',
          email_enabled: true
        },
        // Active supplier (with 1 RMA — MUST show in Supplier Reports)
        {
          id: 'sup_gains_new',
          supplier_name: 'Gains Group Inc.',
          email_to: 'claims@gains.ph',
          email_cc: 'ap@gains.ph',
          email_enabled: true
        },
        {
          id: 'sup_alpha_old',
          supplier_name: 'Alpha Foods',
          email_to: 'old@alphafoods.ph',
          email_cc: 'billing@alphafoods.ph',
          contact_person: 'Liza Reyes',
          contact_phone: '09171234567',
          email_enabled: true
        },
        {
          id: 'sup_alpha_new',
          supplier_name: 'Alpha Foods Inc.',
          email_to: 'rtv@alphafoods.ph',
          email_cc: 'old@alphafoods.ph',
          email_enabled: true
        }
      ],
      test_supplier_directory_store: [
        {
          id: 'sup_sbx_alpha',
          supplier_name: 'Alpha Foods',
          email_to: 'sandbox@pingcon-test.local',
          email_cc: '',
          email_enabled: true
        }
      ],
      customer_directory_store: [
        {
          id: 'cust_sm_old',
          customer_name: 'Savemore Makati',
          pickup_address: '123 Ayala Ave, Makati',
          email_to: 'makati@savemore.ph',
          email_cc: 'acct@savemore.ph',
          contact_person: 'Pedro Cruz',
          contact_phone: '09181234567',
          email_enabled: true
        },
        {
          id: 'cust_sm_new',
          customer_name: 'Savemore Market - Makati',
          pickup_address: '123 Ayala Ave, Dock B, Makati',
          email_to: 'receiving@savemore.ph',
          email_cc: 'makati@savemore.ph',
          email_enabled: true
        }
      ],
      test_customer_directory_store: [],
      supplier_claims_store: [
        {
          claim_number: 'RTV-2026-0042-ABCD',
          supplier_name: 'Alpha Foods',
          generated_by: 'Admin',
          total_quantity: 4,
          total_claim_amount: 224,
          status: 'generated',
          created_at: '2026-12-21T03:00:00.000Z'
        }
      ],
      weekly_supplier_report_config: {
        enabled: true,
        dayOfWeek: 2,
        sendTimePht: '13:00',
        rangeMode: 'rolling_days',
        rollingDays: 7,
        includeAllActivePending: true,
        includeAutoScrappedHeldSection: true,
        supplierOverrides: {
          'alpha foods': {
            includedInWeekly: false,
            rangeMode: 'all_time',
            rollingDays: 7,
            customStartDate: '',
            customEndDate: ''
          }
        }
      }
    },
    apiRequests: []
  };

  const setup = async () => {
    await page.addInitScript(
      ({ authStorageKey: key, session, adminUser, supDir, custDir }) => {
        localStorage.setItem(key, JSON.stringify(session));
        localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...adminUser, loggedInAt: new Date().toISOString() }));
        localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
        localStorage.setItem('rma_portal_test_mode', 'false');
        localStorage.setItem('rma_portal_supplier_directory_store', JSON.stringify(supDir));
        localStorage.setItem('rma_portal_customer_directory_store', JSON.stringify(custDir));
      },
      {
        authStorageKey,
        session: mockSupabaseSession,
        adminUser: mockAdminUser,
        supDir: state.settings.supplier_directory_store,
        custDir: state.settings.customer_directory_store
      }
    );

    await page.route('**/*', async (route) => {
      const req = route.request();
      const urlStr = req.url();
      const method = req.method().toUpperCase();

      if (urlStr.includes('/auth/v1/')) {
        if (urlStr.includes('/user')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession.user) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
      }

      if (urlStr.includes('/rest/v1/')) {
        const u = new URL(urlStr);
        const table = u.pathname.split('/rest/v1/')[1]?.split('/')[0] || '';
        const isSingle = (req.headers()['accept'] || '').includes('vnd.pgrst.object+json');
        state.apiRequests.push({ method, table, search: u.search });

        if (table === 'admin_users') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? mockAdminUser : [mockAdminUser])
          });
        }

        if (table === 'rma_settings') {
          if (method === 'GET') {
            const keyEq = u.searchParams.get('key');
            let rows = Object.entries(state.settings).map(([k, v]) => ({ key: k, value: v }));
            if (keyEq?.startsWith('eq.')) {
              const target = keyEq.slice(3);
              rows = rows.filter((r) => r.key === target);
            } else if (keyEq?.startsWith('in.(')) {
              const targets = keyEq.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
              rows = rows.filter((r) => targets.includes(r.key));
            }
            if (isSingle) {
              return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows[0] || null) });
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
          }
          if (method === 'POST' || method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON() || {}; } catch {}
            const items = Array.isArray(body) ? body : [body];
            for (const item of items) {
              if (item?.key) state.settings[item.key] = item.value;
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(items) });
          }
        }

        if (table === 'rma_reports') {
          if (method === 'GET') {
            let rows = [...state.reports];
            const rmaTypeEq = u.searchParams.get('rma_type');
            if (rmaTypeEq?.startsWith('eq.')) {
              const t = rmaTypeEq.slice(3);
              rows = rows.filter((r) => r.rma_type === t);
            }
            const supIn = u.searchParams.get('supplier_name');
            if (supIn?.startsWith('in.(')) {
              const vals = supIn.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
              rows = rows.filter((r) => vals.includes(r.supplier_name));
            }
            const branchIn = u.searchParams.get('store_branch');
            if (branchIn?.startsWith('in.(')) {
              const vals = branchIn.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
              rows = rows.filter((r) => vals.includes(r.store_branch));
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
          }
          if (method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON() || {}; } catch {}
            const idEq = u.searchParams.get('id');
            const targetId = idEq?.startsWith('eq.') ? Number(idEq.slice(3)) : null;
            const updated = [];
            state.reports = state.reports.map((r) => {
              if (targetId !== null && Number(r.id) === targetId) {
                const next = { ...r, ...body };
                updated.push({ id: next.id });
                return next;
              }
              return r;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated) });
          }
        }

        if (table === 'supplier_claims') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.supplierClaims) });
          }
          if (method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON() || {}; } catch {}
            const cnIn = u.searchParams.get('claim_number');
            const vals = cnIn?.startsWith('in.(') ? cnIn.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, '')) : [];
            const updated = [];
            state.supplierClaims = state.supplierClaims.map((c) => {
              if (vals.includes(c.claim_number)) {
                updated.push({ claim_number: c.claim_number });
                return { ...c, ...body };
              }
              return c;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated) });
          }
        }

        if (table === 'credit_memos') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.creditMemos) });
          }
          if (method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON() || {}; } catch {}
            const cmIn = u.searchParams.get('credit_memo_number');
            const vals = cmIn?.startsWith('in.(') ? cmIn.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, '')) : [];
            const updated = [];
            state.creditMemos = state.creditMemos.map((m) => {
              if (vals.includes(m.credit_memo_number)) {
                updated.push({ credit_memo_number: m.credit_memo_number });
                return { ...m, ...body };
              }
              return m;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated) });
          }
        }

        if (table === 'products') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.products) });
          }
          if (method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON() || {}; } catch {}
            const supIn = u.searchParams.get('supplier_name');
            const vals = supIn?.startsWith('in.(') ? supIn.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, '')) : [];
            const updated = [];
            state.products = state.products.map((p) => {
              if (vals.includes(p.supplier_name)) {
                updated.push({ id: p.id });
                return { ...p, ...body };
              }
              return p;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated) });
          }
        }

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
      }

      if (urlStr.includes('/api/send-email')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, logs: [], statusSummary: null })
        });
      }

      return route.continue();
    });
  };

  return { state, setup };
}

test.describe('Item #93 — Hide Zero-RMA Suppliers in Supplier Reports & Merge Duplicate Suppliers/Customers', () => {
  test('Desktop (1440x900): hides 0-RMA Gains Group Inc in Supplier Reports and merges duplicate Suppliers & Customers cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const mock = createZeroEgressMergeMock(page);
    await mock.setup();

    const dialogs = [];
    page.on('dialog', async (d) => {
      dialogs.push(d.message());
      await d.dismiss();
    });

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });

    // 1. Requirement A: Open Supplier Reports and verify Gains Group Inc (0 RMAs) is HIDDEN while Gains Group Inc. (1 RMA) is VISIBLE
    await page.locator('[data-sidebar-item="supplier_reports"]').click();
    await expect(page.getByTestId('supplier-reports-tab')).toBeVisible();
    await expect(page.getByTestId('supplier-reports-tab')).toContainText('Gains Group Inc.');
    // Verify strictly 3 active rows (Alpha Foods, Alpha Foods Inc., Gains Group Inc.) — 0-RMA "Gains Group Inc" is hidden!
    const reportRows = page.locator('[data-testid="supplier-reports-table-section"] tbody tr');
    await expect(reportRows).toHaveCount(3);
    const reportSupplierCells = await reportRows.locator('td:nth-child(2)').allInnerTexts();
    const firstLines = reportSupplierCells.map((s) => s.split('\n')[0].trim());
    expect(firstLines).toContain('Gains Group Inc.');
    expect(firstLines).not.toContain('Gains Group Inc');

    // 2. Requirement B (Suppliers): Open Supplier Directory, select Alpha Foods + Alpha Foods Inc., merge into Alpha Foods Inc.
    await page.locator('[data-sidebar-item="supplier_directory"]').click();
    await expect(page.getByTestId('supplier-dir-merge-btn')).toBeVisible();
    await page.getByTestId('supplier-dir-select-Alpha Foods').check();
    await page.getByTestId('supplier-dir-select-Alpha Foods Inc.').check();
    await expect(page.getByTestId('supplier-dir-merge-btn')).toContainText('Merge Selected (2)');

    await page.getByTestId('supplier-dir-merge-btn').click();
    await expect(page.getByTestId('entity-merge-modal')).toBeVisible();
    await expect(page.getByTestId('entity-merge-scope-badge')).toContainText('Live Production');
    await page.getByTestId('entity-merge-canonical-radio-alpha foods inc.').check();
    await expect(page.getByTestId('entity-merge-preview')).toContainText('1 to update'); // 1 Live RMA (test RMA excluded!)
    await expect(page.getByTestId('entity-merge-preview')).toContainText('old@alphafoods.ph');
    await expect(page.getByTestId('entity-merge-preview')).toContainText('rtv@alphafoods.ph');
    await expect(page.getByTestId('entity-merge-preview')).toContainText('Saved Aliases (auto-linked): Alpha Foods');

    await page.getByTestId('entity-merge-confirm-btn').click();
    await expect(page.getByTestId('entity-merge-modal')).toBeHidden();

    // Assert backend state: Live RMA 1002 & Debit Claim RTV-2026-0042-ABCD updated; Test Mode RMA 2001 UNTOUCHED!
    const liveAlphaRma = mock.state.reports.find((r) => r.id === 1002);
    const testAlphaRma = mock.state.reports.find((r) => r.id === 2001);
    expect(liveAlphaRma.supplier_name).toBe('Alpha Foods Inc.');
    expect(liveAlphaRma.ai_document_metadata.follow_up.supplier_name).toBe('Alpha Foods Inc.');
    expect(testAlphaRma.supplier_name).toBe('Alpha Foods'); // Strict Live vs Test Mode isolation!
    expect(mock.state.supplierClaims[0].supplier_name).toBe('Alpha Foods Inc.');
    expect(mock.state.settings.weekly_supplier_report_config.supplierOverrides['alpha foods']).toBeUndefined();
    expect(mock.state.settings.weekly_supplier_report_config.supplierOverrides['alpha foods inc.'].includedInWeekly).toBe(false);

    // Consolidated directory entry has merged emails + alias
    const mergedSupDir = mock.state.settings.supplier_directory_store.find((s) => s.supplier_name === 'Alpha Foods Inc.');
    expect(mergedSupDir).toBeTruthy();
    expect(mergedSupDir.email_to).toContain('old@alphafoods.ph');
    expect(mergedSupDir.email_to).toContain('rtv@alphafoods.ph');
    expect(mergedSupDir.aliases).toContain('Alpha Foods');
    expect(mock.state.settings.supplier_directory_store.some((s) => s.supplier_name === 'Alpha Foods')).toBe(false);
    // Test directory untouched
    expect(mock.state.settings.test_supplier_directory_store.some((s) => s.supplier_name === 'Alpha Foods')).toBe(true);

    // 3. Requirement B (Customers): Open Customer Directory, select Savemore Makati + Savemore Market - Makati, merge!
    await page.locator('[data-sidebar-item="customer_directory"]').click();
    await expect(page.getByTestId('customer-dir-merge-btn')).toBeVisible();
    await page.getByTestId('customer-dir-select-Savemore Makati').check();
    await page.getByTestId('customer-dir-select-Savemore Market - Makati').check();
    await page.getByTestId('customer-dir-merge-btn').click();

    await expect(page.getByTestId('entity-merge-modal')).toBeVisible();
    await page.getByTestId('entity-merge-canonical-radio-savemore market - makati').check();
    await expect(page.getByTestId('entity-merge-preview')).toContainText('1 to update'); // Customer RMA + Credit Memo
    await expect(page.getByTestId('entity-merge-preview')).toContainText('makati@savemore.ph');
    await expect(page.getByTestId('entity-merge-preview')).toContainText('receiving@savemore.ph');

    await page.getByTestId('entity-merge-confirm-btn').click();
    await expect(page.getByTestId('entity-merge-modal')).toBeHidden();

    // Assert Customer RMA, Credit Memo, and Customer Directory consolidated
    const custRma = mock.state.reports.find((r) => r.id === 3001);
    expect(custRma.store_branch).toBe('Savemore Market - Makati');
    expect(custRma.ai_document_metadata.customer_pickup.destination_name).toBe('Savemore Market - Makati');
    expect(mock.state.creditMemos[0].supplier_name).toBe('Savemore Market - Makati');
    const mergedCustDir = mock.state.settings.customer_directory_store.find((c) => c.customer_name === 'Savemore Market - Makati');
    expect(mergedCustDir).toBeTruthy();
    expect(mergedCustDir.email_to).toContain('makati@savemore.ph');
    expect(mergedCustDir.email_to).toContain('receiving@savemore.ph');
    expect(mergedCustDir.aliases).toContain('Savemore Makati');

    // Assert zero native browser dialogs
    expect(dialogs).toHaveLength(0);
  });

  test('Mobile (390x844): EntityMergeModal renders cleanly with zero horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const mock = createZeroEgressMergeMock(page);
    await mock.setup();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.locator('[data-sidebar-item="supplier_directory"] >> visible=true').click();
    await page.getByTestId('supplier-dir-merge-btn').click();

    await expect(page.getByTestId('entity-merge-modal')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow).toBe(false);
  });
});
