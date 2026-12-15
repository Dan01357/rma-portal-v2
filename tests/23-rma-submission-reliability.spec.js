import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

// Tiny valid 1x1 PNG buffer for photo upload inputs
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function setupStatefulIntakeMocks(page, state) {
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

  await page.addInitScript(({ authKey, supaSession, adminUser }) => {
    window.localStorage.setItem(authKey, JSON.stringify(supaSession));
    window.localStorage.setItem(
      'rma_portal_admin_session',
      JSON.stringify({ ...adminUser, loggedInAt: new Date().toISOString() })
    );
    window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
    window.localStorage.setItem('rma_portal_test_mode', 'true');
    window.localStorage.setItem('rma_reporter_name', 'Warehouse Staff');
    window.localStorage.setItem('rma_reporter_contact', 'warehouse@pingcon.test');
  }, { authKey: authStorageKey, supaSession: mockSupabaseSession, adminUser: mockAdminUser });

  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('/auth/v1/user')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession.user) });
    }
    if (url.includes('/auth/v1/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
    }
    if (url.includes('/rest/v1/admin_users')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([mockAdminUser]) });
    }

    // Supabase Storage fallback ('rma-photos')
    if (url.includes('/storage/v1/object/rma-photos/')) {
      state.storageUploadCalls += 1;
      if (state.failStorageUpload) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Storage temporarily unavailable' })
        });
      }
      const key = url.split('/storage/v1/object/rma-photos/')[1] || 'reports/fallback.webp';
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ Key: `rma-photos/${key}` })
      });
    }

    // Stateful rma_reports table
    if (url.includes('/rest/v1/rma_reports')) {
      if (method === 'POST') {
        const body = req.postDataJSON();
        const incoming = Array.isArray(body) ? body[0] : body;
        state.dbInsertCalls += 1;
        state.dbInsertTimestamps.push({ rmaNumber: incoming.rma_number, at: Date.now() });

        const existing = state.reports.find((r) => r.rma_number === incoming.rma_number);
        const row = existing || {
          id: ++state.nextId,
          created_at: new Date().toISOString(),
          ...incoming
        };
        if (!existing) {
          state.reports.push(row);
        }

        // Simulate "inserted on Postgres, then HTTP response dropped" once when enabled
        if (state.dropFirstInsertResponse && state.dbInsertCalls === 1) {
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Service Unavailable after commit' })
          });
        }

        const wantsSingle = String(req.headers()['accept'] || '').includes('vnd.pgrst.object+json');
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(wantsSingle ? row : [row])
        });
      }

      if (method === 'PATCH') {
        const patch = req.postDataJSON();
        const u = new URL(url);
        const idEq = u.searchParams.get('id');
        const rmaEq = u.searchParams.get('rma_number');
        let target = null;
        if (idEq && idEq.startsWith('eq.')) {
          const numId = Number(idEq.slice(3));
          target = state.reports.find((r) => r.id === numId);
        } else if (rmaEq && rmaEq.startsWith('eq.')) {
          const rmaVal = rmaEq.slice(3);
          target = state.reports.find((r) => r.rma_number === rmaVal);
        }
        if (target) {
          Object.assign(target, patch);
        }
        const wantsSingle = String(req.headers()['accept'] || '').includes('vnd.pgrst.object+json');
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(wantsSingle ? (target || null) : (target ? [target] : []))
        });
      }

      if (method === 'GET') {
        const u = new URL(url);
        const rmaEq = u.searchParams.get('rma_number');
        let list = [...state.reports];
        if (rmaEq && rmaEq.startsWith('eq.')) {
          const rmaVal = rmaEq.slice(3);
          list = list.filter((r) => r.rma_number === rmaVal);
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(list)
        });
      }
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });

  await page.route('**/api/v1/products/lookup**', async (route) => {
    const url = new URL(route.request().url());
    const barcode = (url.searchParams.get('barcode') || '').trim();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        found: true,
        source: 'database',
        product: {
          id: 501,
          barcode,
          code: 'OIS-060',
          name: 'Oishi Prawn Crackers Spicy 60g',
          price: 15,
          price_with_vat: 16.8,
          priceWithVat: 16.8,
          unit_name: 'pc',
          unitName: 'pc',
          is_verified: true
        }
      })
    });
  });

  await page.route('**/api/upload-photo**', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'sync_report_photos') {
      const target = state.reports.find(
        (r) => (body.reportId && r.id === body.reportId) || (body.rmaNumber && r.rma_number === body.rmaNumber)
      );
      if (target) {
        if (Array.isArray(body.photos)) target.photos = body.photos;
        if (Array.isArray(body.paperwork_photos)) target.paperwork_photos = body.paperwork_photos;
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, report: target || null })
      });
    }

    state.driveUploadCalls += 1;
    const callIdx = state.driveUploadCalls;
    if (state.delayFirstDriveMs > 0 && callIdx === 1) {
      await new Promise((r) => setTimeout(r, state.delayFirstDriveMs));
      state.firstDriveFinishedAt = Date.now();
    }
    if (state.failDriveUpload) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: 'Google Drive 503 unavailable' })
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        url: `https://drive.google.com/uc?export=view&id=mock_file_${callIdx}`,
        previewUrl: `https://drive.google.com/uc?export=view&id=mock_file_${callIdx}`,
        rmaFolderUrl: 'https://drive.google.com/drive/folders/mock_folder_1',
        rmaFolderId: 'mock_folder_1',
        fileId: `mock_file_${callIdx}`
      })
    });
  });

  await page.route('**/api/send-email**', async (route) => {
    const body = route.request().postDataJSON();
    state.emailPayloads.push(body);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, messageId: `mock-email-${state.emailPayloads.length}` })
    });
  });
}

async function submitSingleIntakeRma(page, barcode = '4800194114516') {
  const barcodeInput = page.getByTestId('intake-barcode-input');
  await expect(barcodeInput).toBeVisible({ timeout: 15000 });
  await barcodeInput.fill(barcode);
  await barcodeInput.press('Enter');
  await expect(page.getByTestId('barcode-recognized-banner')).toBeVisible({ timeout: 10000 });

  // Attach damaged item photo
  const fileInput = page.locator('input[type="file"][accept*="image"]').first();
  await fileInput.setInputFiles({
    name: `damaged_${Date.now()}.png`,
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER
  });

  // Submit form
  const submitBtn = page.locator('form button[type="submit"]').first();
  await submitBtn.click();

  // Wait for instant QR success screen
  await expect(page.getByRole('button', { name: /Report Another/i }).first()).toBeVisible({ timeout: 10000 });
}

test('RMA Submission Reliability: Fast-lane DB save, idempotent zero-duplicate retry, Drive->Storage fallback, Retry All & online auto-resume', async ({ page }) => {
  test.setTimeout(90000);
  const state = {
    nextId: 100,
    reports: [],
    dbInsertCalls: 0,
    dbInsertTimestamps: [],
    driveUploadCalls: 0,
    storageUploadCalls: 0,
    emailPayloads: [],
    delayFirstDriveMs: 3000,
    firstDriveFinishedAt: 0,
    dropFirstInsertResponse: true,
    failDriveUpload: false,
    failStorageUpload: false
  };

  await setupStatefulIntakeMocks(page, state);
  await page.goto('/?mode=test', { waitUntil: 'domcontentloaded' });

  // 1) Submit RMA #1: attempt 1 commits to DB then drops HTTP 503 (tests idempotency) + Drive upload delayed 3s
  await submitSingleIntakeRma(page, '4800194114516');

  // Immediately click "Report Another" and submit RMA #2 while RMA #1's Drive photo upload is still in flight
  await page.getByRole('button', { name: /Report Another/i }).first().click();
  await submitSingleIntakeRma(page, '4800194114516');

  // Assert RMA #2's Fast-Lane DB save completed BEFORE RMA #1's delayed Drive upload finished!
  await expect.poll(() => state.reports.length, { timeout: 8000 }).toBe(2);
  const secondInsertAt = state.dbInsertTimestamps[state.dbInsertTimestamps.length - 1].at;
  expect(
    state.firstDriveFinishedAt === 0 || secondInsertAt <= state.firstDriveFinishedAt,
    'RMA #2 DB save must not be blocked behind RMA #1 slow photo upload'
  ).toBeTruthy();

  // Wait for both RMAs to finish uploading & emailing
  await expect.poll(() => state.emailPayloads.length, { timeout: 15000 }).toBe(2);

  // Assert ZERO duplicate rows for RMA #1 despite the dropped 503 on attempt 1
  const rmaNumbers = state.reports.map((r) => r.rma_number);
  expect(new Set(rmaNumbers).size).toBe(2);
  expect(state.reports.length).toBe(2);

  // 2) Drive fails (503) -> Supabase Storage fallback succeeds -> DB stores remote URL & email has zero base64
  state.delayFirstDriveMs = 0;
  state.dropFirstInsertResponse = false;
  state.failDriveUpload = true;
  state.failStorageUpload = false;

  await page.getByRole('button', { name: /Report Another/i }).first().click();
  await submitSingleIntakeRma(page, '4800194114516');

  await expect.poll(() => state.emailPayloads.length, { timeout: 20000 }).toBe(3);
  const thirdReport = state.reports[2];
  expect(Array.isArray(thirdReport.photos) && thirdReport.photos.length > 0).toBeTruthy();
  expect(thirdReport.photos[0]).toContain('/rma-photos/');
  const thirdEmail = state.emailPayloads[2];
  expect(JSON.stringify(thirdEmail)).not.toContain('data:image/');

  // 3) Both Drive & Storage fail on 2 RMAs -> honest failed state (no fake green check, no base64) -> Retry All succeeds
  state.failDriveUpload = true;
  state.failStorageUpload = true;

  await page.getByRole('button', { name: /Report Another/i }).first().click();
  await submitSingleIntakeRma(page, '4800194114516');
  await page.getByRole('button', { name: /Report Another/i }).first().click();
  await submitSingleIntakeRma(page, '4800194114516');

  // Both DB rows must be saved immediately even though photos are failing
  await expect.poll(() => state.reports.length, { timeout: 8000 }).toBe(5);

  // Open sync pill and wait for both jobs to land in honest failed state
  const pillToggle = page.getByTestId('bg-sync-pill-toggle');
  await expect(pillToggle).toBeVisible();
  await pillToggle.click();

  const retryAllBtn = page.getByTestId('bg-sync-retry-all-btn');
  await expect(retryAllBtn).toContainText('Retry All (2)', { timeout: 25000 });
  // Neither failed job should have sent an email without persisted DB photos
  expect(state.emailPayloads.length).toBe(3);

  // Restore Drive upload and click Retry All (2)
  state.failDriveUpload = false;
  state.failStorageUpload = false;
  await retryAllBtn.click();

  await expect.poll(() => state.emailPayloads.length, { timeout: 20000 }).toBe(5);
  expect(state.reports[3].photos.length).toBeGreaterThan(0);
  expect(state.reports[4].photos.length).toBeGreaterThan(0);

  // 4) Online auto-resume: fail upload -> restore -> fire window 'online' -> completes automatically without clicking Retry
  state.failDriveUpload = true;
  state.failStorageUpload = true;
  await page.getByRole('button', { name: /Report Another/i }).first().click();
  await submitSingleIntakeRma(page, '4800194114516');

  await expect(page.getByTestId('bg-sync-retry-all-btn')).toContainText('Retry All (1)', { timeout: 20000 });

  state.failDriveUpload = false;
  state.failStorageUpload = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect.poll(() => state.emailPayloads.length, { timeout: 20000 }).toBe(6);
  expect(state.reports[5].photos.length).toBeGreaterThan(0);
});
