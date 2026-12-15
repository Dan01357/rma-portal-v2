import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

test.use({ storageState: { cookies: [], origins: [] } });

function createZeroEgressCloneMock(page, { userRole = 'super_admin' } = {}) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const mockUser = {
    id: userRole === 'super_admin' ? 2 : 9,
    name: userRole === 'super_admin' ? 'Danilo Alvaro Jr. (Super Admin)' : 'Warehouse Staff',
    email: userRole === 'super_admin' ? 'finance2@keysysincorporated.com' : 'staff@pingconmarketing.com',
    role: userRole,
    department: 'Finance Systems / IT',
    is_active: true
  };

  const mockSession = {
    access_token: 'mock-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'mock-refresh-token',
    user: {
      id: '7c55fc98-0f3e-4118-a42a-e8cb7786e263',
      aud: 'authenticated',
      role: 'authenticated',
      email: mockUser.email,
      user_metadata: { full_name: mockUser.name, email: mockUser.email }
    }
  };

  const nowIso = new Date().toISOString();
  const state = {
    nextId: 5000,
    emailPayloads: [],
    reports: [
      {
        id: 101,
        rma_number: 'RMA-2026-0101-LIVE',
        rma_type: 'customer_inbound',
        barcode: '4800016644833',
        code: 'SKU-101',
        name: 'Oishi Prawn Crackers 50g',
        quantity: 10,
        supplier_name: 'Oishi Foods Corp',
        store_branch: 'Savemore Market Makati',
        price: 40,
        price_with_vat: 44.8,
        unit_name: 'pc',
        status: 'received_at_dock',
        reason: '1- Damaged Box / Damaged Packaging',
        ae_name: 'Jane Doe',
        ae_email: 'ae.live@pingconmarketing.com',
        reporter_contact: 'store.live@savemore.com',
        notes: 'Live customer return',
        ai_document_metadata: {
          customer_email_to: 'store.live@savemore.com',
          supplier_email_to: 'claims@oishi-live.ph'
        },
        created_at: nowIso
      },
      {
        id: 202,
        rma_number: 'RMA-2026-0202-SUP1',
        rma_type: 'supplier_outbound',
        barcode: '4800016644899',
        code: 'SKU-202',
        name: 'Bonita Facial Tissue 200s',
        quantity: 6,
        supplier_name: 'Bonita Paper Corp',
        price: 60,
        price_with_vat: 67.2,
        unit_name: 'box',
        status: 'pending',
        reason: '2- Crushed / Dented Can',
        notes: 'Live supplier RTV',
        ai_document_metadata: {
          supplier_email_to: 'rtv@bonita-live.ph',
          supplier_pickup: {
            claim_number: 'RTV-2026-0009-LIVE',
            supplier_name: 'Bonita Paper Corp',
            disposition: 'supplier_credit',
            supplier_email_to: 'rtv@bonita-live.ph'
          }
        },
        created_at: nowIso
      },
      {
        id: 303,
        rma_number: 'RMA-2026-0303-BUF1',
        rma_type: 'customer_inbound',
        barcode: '4800016644833',
        code: 'SKU-101',
        name: 'Oishi Prawn Crackers 50g',
        quantity: 4,
        supplier_name: 'Oishi Foods Corp',
        store_branch: 'Robinsons Supermarket Ortigas',
        price: 40,
        price_with_vat: 44.8,
        unit_name: 'pc',
        status: 'resolved',
        disposition: 'replacement',
        notes: 'Live customer buffer replacement',
        ai_document_metadata: {
          supplier_pickup: {
            claim_number: 'BUF-2026-0004-LIVE',
            disposition: 'customer_exchange',
            customer_name: 'Robinsons Supermarket Ortigas',
            customer_email_to: 'ortigas@robinsons-live.ph'
          }
        },
        created_at: nowIso
      }
    ],
    creditMemos: [
      {
        id: 50,
        credit_memo_number: 'CM-2026-0050-LIVE',
        rma_number: 'RMA-2026-0101-LIVE',
        report_id: 101,
        barcode: '4800016644833',
        product_name: 'Oishi Prawn Crackers 50g',
        sku: 'SKU-101',
        supplier_name: 'Savemore Market Makati',
        company: 'Wholesale Distribution',
        customer_ae_name: 'Jane Doe',
        customer_ae_email: 'ae.live@pingconmarketing.com',
        quantity: 10,
        unit_name: 'pc',
        unit_price: 44.8,
        amount: 448,
        credit_amount: 448,
        pull_out_ref: 'POR-2026-0050-ABCD',
        pull_out_date: nowIso.slice(0, 10),
        credit_issued_by: 'Analiza B. Benoza',
        credit_issued_by_email: 'analiza@savemore.com',
        credit_issued_at: nowIso,
        notes: 'Live credit memo',
        status: 'generated'
      }
    ],
    supplierClaims: [
      {
        claim_number: 'RTV-2026-0009-LIVE',
        claimNumber: 'RTV-2026-0009-LIVE',
        supplier_name: 'Bonita Paper Corp',
        supplierName: 'Bonita Paper Corp',
        generated_by: 'Staff',
        total_quantity: 6,
        total_claim_amount: 403.2,
        status: 'generated',
        created_at: nowIso,
        notes: 'Live supplier debit claim',
        items: [{ id: 202, rma_number: 'RMA-2026-0202-SUP1', name: 'Bonita Facial Tissue 200s', quantity: 6, price: 67.2 }]
      }
    ],
    settings: {
      test_sandbox_email: 'sandbox.qa@pingconmarketing.com',
      supplier_claims_store: [
        {
          claim_number: 'RTV-2026-0009-LIVE',
          claimNumber: 'RTV-2026-0009-LIVE',
          supplier_name: 'Bonita Paper Corp',
          supplierName: 'Bonita Paper Corp',
          generated_by: 'Staff',
          total_quantity: 6,
          total_claim_amount: 403.2,
          status: 'generated',
          created_at: nowIso,
          notes: 'Live supplier debit claim',
          items: [{ id: 202, rma_number: 'RMA-2026-0202-SUP1', name: 'Bonita Facial Tissue 200s', quantity: 6, price: 67.2 }]
        }
      ],
      consolidated_cm_items_store: {},
      replacement_ledger_meta_store: {}
    }
  };

  async function install() {
    await page.addInitScript(
      ({ authKey, sessionObj, userObj }) => {
        localStorage.setItem(authKey, JSON.stringify(sessionObj));
        localStorage.setItem('rma_portal_admin_session', JSON.stringify(userObj));
        localStorage.setItem('rma_portal_test_sandbox_email', 'sandbox.qa@pingconmarketing.com');
      },
      { authKey: authStorageKey, sessionObj: mockSession, userObj: mockUser }
    );

    await page.route('**/api/send-email**', async (route) => {
      const body = route.request().postDataJSON?.() || {};
      state.emailPayloads.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, message: 'Mocked zero-egress email' })
      });
    });

    await page.route('**/auth/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: mockSession.user, session: mockSession })
      });
    });

    await page.route('**/rest/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method().toUpperCase();
      const table = url.pathname.split('/rest/v1/')[1]?.split('?')[0] || '';
      const accept = route.request().headers()['accept'] || '';
      const isSingle = accept.includes('application/vnd.pgrst.object+json');

      const fulfillJson = async (data, status = 200) => {
        await route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(data)
        });
      };

      if (table === 'rma_reports') {
        if (method === 'GET') return fulfillJson(state.reports);
        if (method === 'POST') {
          const raw = route.request().postDataJSON?.();
          const rows = Array.isArray(raw) ? raw : [raw];
          const inserted = rows.map((r) => ({
            ...r,
            id: state.nextId++,
            created_at: r.created_at || new Date().toISOString()
          }));
          state.reports = [...inserted, ...state.reports];
          return fulfillJson(inserted, 201);
        }
        if (method === 'PATCH') {
          const patch = route.request().postDataJSON?.() || {};
          return fulfillJson([patch]);
        }
      }

      if (table === 'credit_memos') {
        if (method === 'GET') return fulfillJson(state.creditMemos);
        if (method === 'POST') {
          const raw = route.request().postDataJSON?.();
          const rows = Array.isArray(raw) ? raw : [raw];
          const inserted = rows.map((m) => ({ ...m, id: state.nextId++ }));
          state.creditMemos = [...inserted, ...state.creditMemos];
          return fulfillJson(inserted, 201);
        }
      }

      if (table === 'supplier_claims') {
        if (method === 'GET') return fulfillJson(state.supplierClaims);
        if (method === 'POST') {
          const raw = route.request().postDataJSON?.();
          const rows = Array.isArray(raw) ? raw : [raw];
          state.supplierClaims = [...rows, ...state.supplierClaims];
          return fulfillJson(rows, 201);
        }
      }

      if (table === 'rma_settings') {
        if (method === 'GET') {
          const keyParam = url.searchParams.get('key') || '';
          const rows = Object.entries(state.settings).map(([key, value]) => ({ key, value }));
          if (keyParam.startsWith('eq.')) {
            const k = keyParam.slice(3);
            const hit = rows.find((r) => r.key === k) || null;
            return fulfillJson(isSingle ? hit : (hit ? [hit] : []));
          }
          return fulfillJson(rows);
        }
        if (method === 'POST' || method === 'PATCH') {
          const raw = route.request().postDataJSON?.();
          const rows = Array.isArray(raw) ? raw : [raw];
          rows.forEach((row) => {
            if (row?.key) state.settings[row.key] = row.value;
          });
          return fulfillJson(rows, 201);
        }
      }

      if (table === 'employees' || table === 'admin_users') {
        return fulfillJson(isSingle ? mockUser : [mockUser]);
      }

      return fulfillJson(isSingle ? null : []);
    });
  }

  return { install, state };
}

test('Desktop (1440x900): Clone Live Customer RMA via row More menu -> Toast -> Open in Test Mode -> Duplicate Guard -> Import from Live Modal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mock = createZeroEgressCloneMock(page, { userRole: 'super_admin' });
  await mock.install();

  await page.goto('/admin');
  await page.getByRole('button', { name: /Customer Returns/i }).first().click();
  await expect(page.getByText('RMA-2026-0101-LIVE')).toBeVisible({ timeout: 15000 });

  // 1. Open row "⋯ More" menu on Live Customer RMA and click "Clone to Test Mode"
  const liveRow = page.locator('tr', { hasText: 'RMA-2026-0101-LIVE' }).first();
  await liveRow.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Clone to Test Mode' }).click();

  // 2. Verify confirmation toast & 1-click "Open in Test Mode"
  const toast = page.getByTestId('clone-to-test-toast');
  await expect(toast).toBeVisible({ timeout: 10000 });
  await expect(toast).toContainText('RMA-TEST-');

  // Verify Live row was NEVER mutated and cloned row has zero live emails
  const liveRowInState = mock.state.reports.find((r) => r.rma_number === 'RMA-2026-0101-LIVE');
  const clonedRowInState = mock.state.reports.find((r) => /^RMA-TEST-/i.test(r.rma_number));
  expect(liveRowInState.is_test).toBeFalsy();
  expect(clonedRowInState).toBeTruthy();
  expect(clonedRowInState.ae_email).toBe('');
  expect(JSON.stringify(clonedRowInState)).not.toContain('store.live@savemore.com');
  expect(JSON.stringify(clonedRowInState)).not.toContain('claims@oishi-live.ph');

  // 3. Duplicate-clone confirmation check: click "Clone to Test Mode" on same Live row again
  await liveRow.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Clone to Test Mode' }).click();
  const dupModal = page.getByTestId('clone-duplicate-confirm-modal');
  await expect(dupModal).toBeVisible({ timeout: 5000 });
  await expect(dupModal).toContainText('Test Mode only');
  await expect(dupModal.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await dupModal.getByRole('button', { name: 'Open Existing Test Copy' }).click();
  await expect(page.getByTestId('linked-from-live-badge').first()).toBeVisible({ timeout: 10000 });

  // 4. Open "Import from Live" picker inside Test Mode Sandbox and verify category tabs & already-cloned badge
  await page.getByTestId('sandbox-import-from-live-btn').click();
  const modal = page.getByTestId('clone-from-live-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('In Sandbox:');

  // Switch to Credit Memos and clone CM-2026-0050-LIVE
  await modal.locator('[data-clone-category="credit_memo"]').click();
  await expect(modal).toContainText('CM-2026-0050-LIVE');
  await modal.getByRole('button', { name: 'Clone to Test Mode' }).first().click();
  await expect(modal).toContainText('CM-TEST-');

  // Verify zero live emails leaked in cloned Credit Memo
  const clonedCm = mock.state.creditMemos.find((m) => /^CM-TEST-/i.test(m.credit_memo_number));
  expect(clonedCm).toBeTruthy();
  expect(clonedCm.customer_ae_email).toBe('');
  expect(clonedCm.credit_issued_by_email).toBe('');
});

test('Mobile (390x844): Import from Live modal renders cleanly without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mock = createZeroEgressCloneMock(page, { userRole: 'super_admin' });
  await mock.install();

  await page.goto('/admin');
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 15000 });

  // Navigate to Test Mode Sandbox via sidebar/mobile menu
  const openMenuBtn = page.getByRole('button', { name: /open navigation|menu/i }).first();
  if (await openMenuBtn.isVisible().catch(() => false)) {
    await openMenuBtn.click();
  }
  await page.getByRole('button', { name: /Test Mode Sandbox|Sandbox/i }).first().click();

  const importBtn = page.getByTestId('sandbox-import-from-live-btn');
  await expect(importBtn).toBeVisible({ timeout: 10000 });
  await importBtn.click();

  const modal = page.getByTestId('clone-from-live-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Test Mode only');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(4);

  // Clone from inside modal on Mobile, verify Done is clickable (not blocked by toast) & Linked from Live badge renders on Mobile card
  await modal.getByRole('button', { name: 'Clone to Test Mode' }).first().click();
  await expect(modal).toContainText('RMA-TEST-');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('linked-from-live-badge').first()).toBeVisible({ timeout: 10000 });
});

test('Non-authorized role (inventory_staff) does NOT see Clone to Test Mode in Live row menus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mock = createZeroEgressCloneMock(page, { userRole: 'inventory_staff' });
  await mock.install();

  await page.goto('/admin');
  await page.getByRole('button', { name: /Customer Returns/i }).first().click();
  await expect(page.getByText('RMA-2026-0101-LIVE')).toBeVisible({ timeout: 15000 });

  const liveRow = page.locator('tr', { hasText: 'RMA-2026-0101-LIVE' }).first();
  await liveRow.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Clone to Test Mode' })).toHaveCount(0);
});
