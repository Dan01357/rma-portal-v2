import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv, navigateAdminSidebar } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function createTrashedFixtures(count = 32, { isTest = false, startId = 5000 } = {}) {
  const nowIso = new Date().toISOString();
  const purgeIso = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000).toISOString();
  const rows = [];
  for (let i = 1; i <= count; i++) {
    const seq = String(i).padStart(5, '0');
    rows.push({
      id: startId + i,
      rma_number: isTest ? `RMA-TEST-2026-${seq}-TRSH` : `RMA-2026-${seq}-TRSH`,
      rma_type: 'supplier_outbound',
      barcode: `48099900${String(i).padStart(4, '0')}`,
      code: `SKU-TRSH-${seq}`,
      name: `${isTest ? 'Sandbox' : 'Live'} Trashed Product #${i}`,
      quantity: 1,
      total_quantity: 1,
      supplier_name: isTest ? 'Sandbox Supplier' : 'Live Supplier Corp.',
      price: 100,
      price_with_vat: 112,
      unit_name: 'pc',
      status: 'pending_review',
      disposition: 'Pending Triage',
      reason: 'Damaged Packaging',
      photos: [`https://drive.google.com/file/d/mockPhoto${startId + i}/view`],
      ai_document_metadata: {
        is_trashed: true,
        trashed_at: nowIso,
        trashed_by: 'Super Admin',
        purge_after: purgeIso,
        ...(isTest ? { is_test_record: true } : {})
      },
      audit_trail: [],
      created_at: nowIso
    });
  }
  return rows;
}

function setupEmptyTrashMocks(page, initialReports, { deleteDelayMs = 350 } = {}) {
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

  let reportsStore = initialReports.map((r) => ({ ...r }));
  const telemetry = {
    deleteRequests: [],
    driveDeleteBatches: [],
    selectStarDeletes: 0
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

        if (table === 'rma_reports') {
          if (method === 'GET' || method === 'HEAD') {
            const isCountOnly = req.headers()['prefer']?.includes('count=exact') && method === 'HEAD';
            if (isCountOnly) {
              return route.fulfill({
                status: 200,
                headers: { 'content-range': `0-0/${reportsStore.length}` },
                body: ''
              });
            }
            const idFilter = parsed.searchParams.get('id') || '';
            let filtered = reportsStore;
            const inMatch = idFilter.match(/^in\.\((.+)\)$/);
            const eqMatch = idFilter.match(/^eq\.(\d+)$/);
            if (inMatch) {
              const idSet = new Set(inMatch[1].split(',').map((s) => Number(s.trim())));
              filtered = reportsStore.filter((r) => idSet.has(Number(r.id)));
            } else if (eqMatch) {
              const targetId = Number(eqMatch[1]);
              filtered = reportsStore.filter((r) => Number(r.id) === targetId);
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              headers: { 'content-range': `0-${Math.max(0, filtered.length - 1)}/${filtered.length}` },
              body: JSON.stringify(isSingle ? (filtered[0] || null) : filtered)
            });
          }

          if (method === 'PATCH') {
            // Split-child unlink or update
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
          }

          if (method === 'DELETE') {
            const idParam = parsed.searchParams.get('id') || '';
            const selectParam = parsed.searchParams.get('select') || '';
            if (!selectParam || selectParam === '*') {
              telemetry.selectStarDeletes += 1;
            }
            telemetry.deleteRequests.push({ idParam, selectParam, url });

            if (deleteDelayMs > 0) {
              await new Promise((r) => setTimeout(r, deleteDelayMs));
            }

            let deleted = [];
            const inMatch = idParam.match(/^in\.\((.+)\)$/);
            const eqMatch = idParam.match(/^eq\.(\d+)$/);
            if (inMatch) {
              const idSet = new Set(inMatch[1].split(',').map((s) => Number(s.trim())));
              deleted = reportsStore.filter((r) => idSet.has(Number(r.id)));
              reportsStore = reportsStore.filter((r) => !idSet.has(Number(r.id)));
            } else if (eqMatch) {
              const targetId = Number(eqMatch[1]);
              deleted = reportsStore.filter((r) => Number(r.id) === targetId);
              reportsStore = reportsStore.filter((r) => Number(r.id) !== targetId);
            }

            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(deleted.map((r) => ({ id: r.id })))
            });
          }
        }

        if (table === 'products' || table === 'credit_memos' || table === 'supplier_claims' || table === 'rma_settings' || table === 'rma_notifications') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
        }

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
      }

      if (url.includes('/api/upload-photo')) {
        const body = req.postDataJSON?.() || {};
        telemetry.driveDeleteBatches.push(body);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, count: (body.rmaNumbers || []).length }) });
      }

      if (url.includes('/api/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, skipped: true }) });
      }

      return route.continue();
    });
  };

  return { install, telemetry, getRemainingCount: () => reportsStore.length };
}

test('Empty Trash (32 items) uses DeleteConfirmationModal with spinner, batched bulk DELETE, and persists on reload; single Delete Forever uses modal too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const liveTrashed = createTrashedFixtures(32, { isTest: false, startId: 5000 });
  const testTrashed = createTrashedFixtures(1, { isTest: true, startId: 8000 });
  const mocks = setupEmptyTrashMocks(page, [...liveTrashed, ...testTrashed], { deleteDelayMs: 350 });
  await mocks.install();

  const nativeDialogs = [];
  page.on('dialog', async (dialog) => {
    nativeDialogs.push(dialog.message());
    await dialog.dismiss();
  });

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await navigateAdminSidebar(page, 'archive_trash');

  // 1. Live Production scope shows 32 trashed items
  const emptyTrashBtn = page.getByTestId('archive-empty-trash-btn');
  await expect(emptyTrashBtn).toBeVisible({ timeout: 15000 });
  await expect(emptyTrashBtn).toContainText('Empty Live Trash (32)');

  // 2. Click Empty Trash -> opens DeleteConfirmationModal (zero window.confirm)
  await emptyTrashBtn.click();
  expect(nativeDialogs.length).toBe(0);

  const modal = page.getByTestId('delete-confirmation-modal');
  await expect(modal).toBeVisible();
  await expect(page.getByTestId('delete-confirmation-scope-badge')).toContainText('Live Production');
  await expect(modal).toContainText('32 Trashed RMA Report(s)');

  // 3. Confirm -> modal stays open with spinner while delayed batched DELETE runs
  const confirmBtn = page.getByTestId('delete-confirmation-confirm-btn');
  await confirmBtn.click();
  await expect(confirmBtn).toBeDisabled();
  await expect(confirmBtn).toContainText('Purging 32 Record(s)...');
  await expect(modal).toBeVisible();

  // 4. Wait for completion -> modal closes, Trash Bin is Clean, and only 1 batched DELETE was sent (NOT 32!)
  await expect(modal).toBeHidden({ timeout: 10000 });
  await expect(page.getByText('Trash Bin is Clean')).toBeVisible();
  expect(mocks.telemetry.deleteRequests.length).toBe(1);
  expect(mocks.telemetry.deleteRequests[0].idParam).toMatch(/^in\.\(/);
  expect(mocks.telemetry.deleteRequests[0].selectParam).toBe('id');
  expect(mocks.telemetry.selectStarDeletes).toBe(0);
  // 32 RMAs chunked into batches of 15 -> 3 Drive delete calls (15 + 15 + 2)
  expect(mocks.telemetry.driveDeleteBatches.length).toBe(3);
  // Only the 1 Test Mode item remains in the mock DB
  expect(mocks.getRemainingCount()).toBe(1);

  // 5. Reload page -> Live Trash stays empty (proving DB purge completed before UI finished)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await navigateAdminSidebar(page, 'archive_trash');
  await expect(page.getByText('Trash Bin is Clean')).toBeVisible({ timeout: 15000 });

  // 6. Switch to Test Mode Sandbox scope -> 1 item present; test single-item Delete Forever modal
  await page.getByRole('button', { name: '🧪 Test Mode Sandbox' }).click();
  const singleDeleteBtn = page.getByTestId('trash-delete-forever-btn-RMA-TEST-2026-00001-TRSH');
  await expect(singleDeleteBtn).toBeVisible();
  await singleDeleteBtn.click();
  expect(nativeDialogs.length).toBe(0);

  await expect(modal).toBeVisible();
  await expect(page.getByTestId('delete-confirmation-scope-badge')).toContainText('Test Mode Sandbox');
  await expect(modal).toContainText('RMA-TEST-2026-00001-TRSH');

  await confirmBtn.click();
  await expect(confirmBtn).toContainText('Deleting Forever...');
  await expect(modal).toBeHidden({ timeout: 10000 });
  await expect(page.getByText('Trash Bin is Clean')).toBeVisible();
  expect(mocks.getRemainingCount()).toBe(0);
  expect(nativeDialogs.length).toBe(0);
});
