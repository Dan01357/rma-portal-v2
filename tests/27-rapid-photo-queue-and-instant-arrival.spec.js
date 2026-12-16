import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function createPhotoWorkflowMock(page) {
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
    uploadCalls: 0,
    patchCalls: [],
    reportListGetCalls: 0,
    emailCalls: [],
    uploadDelayMs: 1800,
    failUploads: false
  };

  const state = {
    reports: [
      {
        id: 990,
        rma_number: 'RMA-2026-990',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 10,
        total_quantity: 10,
        store_branch: 'Savemore Makati',
        reporter_name: 'Savemore Makati',
        ae_email: 'store.makati@savemore.ph',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'pickup_dispatched',
        reason: 'Damaged Packaging',
        photos: ['https://drive.google.com/uc?id=intake-1'],
        ai_document_metadata: {
          customer_pickup: {
            stage: 'pickup_dispatched',
            pickup_batch_id: 'PKB-2026-990',
            destination_name: 'Savemore Makati',
            customer_email_to: 'store.makati@savemore.ph',
            driver_name: 'Juan Driver',
            truck_plate: 'ABC-1234',
            warehouse_received_photos: []
          }
        },
        audit_trail: [],
        created_at: '2026-12-16T01:00:00Z'
      },
      {
        id: 991,
        rma_number: 'RMA-2026-991',
        rma_type: 'customer_inbound',
        barcode: '4800194114516',
        code: 'OIS-060',
        name: 'Oishi Prawn Crackers 60g',
        quantity: 4,
        total_quantity: 4,
        store_branch: 'Puregold Pasig',
        reporter_name: 'Puregold Pasig',
        ae_email: 'pasig@puregold.ph',
        price: 25,
        price_with_vat: 28,
        unit_name: 'pc',
        status: 'pending',
        reason: 'Expired',
        photos: ['https://drive.google.com/uc?id=intake-2'],
        ai_document_metadata: {},
        audit_trail: [],
        created_at: '2026-12-16T02:00:00Z'
      }
    ]
  };

  async function install() {
    await page.addInitScript(({ user, session, key }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
      } catch {}
    }, { user: mockAdminUser, session: mockSupabaseSession, key: authStorageKey });

    // Mock Google Drive photo upload endpoint (/api/upload-photo)
    await page.route('**/api/upload-photo**', async (route) => {
      telemetry.uploadCalls += 1;
      const callNum = telemetry.uploadCalls;
      if (telemetry.uploadDelayMs > 0) {
        await new Promise((r) => setTimeout(r, telemetry.uploadDelayMs));
      }
      if (telemetry.failUploads) {
        // Use HTTP 400 (non-transient) in failure tests so retry UI surfaces immediately without waiting 3x backoff
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, error: 'Simulated upload failure' })
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          url: `https://drive.google.com/uc?export=view&id=mock-drive-photo-${callNum}`,
          rmaFolderId: 'mock-folder-id',
          rmaFolderUrl: 'https://drive.google.com/drive/folders/mock-folder-id'
        })
      });
    });

    // Mock email dispatch endpoint (/api/send-email)
    await page.route('**/api/send-email**', async (route) => {
      let body = {};
      try { body = route.request().postDataJSON() || {}; } catch {}
      telemetry.emailCalls.push(body);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, deliveredTo: 'store.makati@savemore.ph' })
      });
    });

    await page.route('**/api/v1/products/lookup**', async (route) => {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ found: false, results: [] }) });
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
      if (path.includes('/rma_reports')) {
        if (method === 'GET') {
          // Track only full-list GETs (no id=eq. filter)
          if (!url.searchParams.get('id')) {
            telemetry.reportListGetCalls += 1;
          }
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

test.describe('Rapid-Fire Photo Queue & Instant Confirm Warehouse Arrival', () => {
  test('1. Instant Confirm Warehouse Arrival closes immediately while photos upload in background, patches single record, and sends complete email', async ({ page }) => {
    const mock = createPhotoWorkflowMock(page);
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    // Navigate to Customer Returns tab (under Customer Hub)
    const customerHubTab = page.getByRole('button', { name: /Customer Returns/i }).first();
    await expect(customerHubTab).toBeVisible({ timeout: 15000 });
    await customerHubTab.click();

    // Open Confirm Warehouse Arrival modal for RMA-2026-990
    const row = page.locator('tr', { hasText: 'RMA-2026-990' }).first();
    await expect(row).toBeVisible({ timeout: 10000 });
    const confirmArrivalBtn = row.getByRole('button', { name: /Confirm Arrival|Warehouse Arrival|Receive/i }).first();
    await confirmArrivalBtn.click();

    const modal = page.getByTestId('customer-warehouse-receipt-modal');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Fill receiving notes to verify modal details are preserved in deferred email
    await modal.locator('textarea').fill('Boxes arrived intact, minor corner dents');

    // Attach 2 photos while /api/upload-photo has a 1800ms delay
    const fileInput = modal.getByTestId('warehouse-photo-upload-input');
    await fileInput.setInputFiles([
      { name: 'arrival-1.png', mimeType: 'image/png', buffer: TINY_PNG_BUFFER },
      { name: 'arrival-2.png', mimeType: 'image/png', buffer: TINY_PNG_BUFFER }
    ]);

    // Instant local preview thumbnails appear immediately
    await expect(modal.getByTestId('warehouse-photo-item-0')).toBeVisible({ timeout: 2000 });
    await expect(modal.getByTestId('warehouse-photo-item-1')).toBeVisible({ timeout: 2000 });
    await expect(modal.getByTestId('warehouse-nonblocking-upload-hint')).toBeVisible();

    // Confirm button MUST NOT be disabled while photos are uploading
    const confirmBtn = modal.getByTestId('confirm-warehouse-receipt-btn');
    await expect(confirmBtn).toBeEnabled();

    const clickTime = Date.now();
    await confirmBtn.click();

    // Modal must auto-close immediately (well before the 1800ms upload completes)
    await expect(modal).toBeHidden({ timeout: 1200 });
    expect(Date.now() - clickTime).toBeLessThan(1300);

    // Floating background toast appears and transitions to completed
    await expect(page.getByTestId('background-upload-toast-container')).toBeVisible({ timeout: 3000 });
    await expect(page.getByTestId('background-upload-toast-completed')).toBeVisible({ timeout: 8000 });

    // Verify single-record patch attached BOTH Drive URLs to record 990
    const finalReport = mock.state.reports.find((r) => r.id === 990);
    const savedPhotos = finalReport?.ai_document_metadata?.customer_pickup?.warehouse_received_photos || [];
    expect(savedPhotos.length).toBe(2);
    expect(savedPhotos[0]).toContain('https://drive.google.com/uc?export=view&id=mock-drive-photo-');
    expect(savedPhotos[1]).toContain('https://drive.google.com/uc?export=view&id=mock-drive-photo-');

    // Verify the background photo patch touched ONLY record 990 and ONLY ai_document_metadata
    const lastPatch = mock.telemetry.patchCalls[mock.telemetry.patchCalls.length - 1];
    expect(lastPatch?.id).toBe(990);
    expect(Object.keys(lastPatch?.payload || {})).toEqual(['ai_document_metadata']);

    // Verify egress safety: after background patch completes, no debounced full-list GET refetch fires
    const getsAfterPatch = mock.telemetry.reportListGetCalls;
    await page.waitForTimeout(1500);
    expect(mock.telemetry.reportListGetCalls).toBe(getsAfterPatch);

    // Verify arrival email was dispatched with BOTH photos and receiving notes
    expect(mock.telemetry.emailCalls.length).toBe(1);
    const emailHtml = JSON.stringify(mock.telemetry.emailCalls[0]);
    expect(emailHtml).toContain('mock-drive-photo-1');
    expect(emailHtml).toContain('mock-drive-photo-2');
    expect(emailHtml).toContain('Boxes arrived intact, minor corner dents');
  });

  test('2. Background arrival upload failure shows Retry toast and recovers cleanly on Retry click', async ({ page }) => {
    const mock = createPhotoWorkflowMock(page);
    mock.telemetry.uploadDelayMs = 400;
    mock.telemetry.failUploads = true;
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Customer Returns/i }).first().click();

    const row = page.locator('tr', { hasText: 'RMA-2026-990' }).first();
    await expect(row).toBeVisible({ timeout: 10000 });
    await row.getByRole('button', { name: /Confirm Arrival|Warehouse Arrival|Receive/i }).first().click();

    const modal = page.getByTestId('customer-warehouse-receipt-modal');
    await expect(modal).toBeVisible();

    await modal.getByTestId('warehouse-photo-upload-input').setInputFiles([
      { name: 'flaky-arrival.png', mimeType: 'image/png', buffer: TINY_PNG_BUFFER }
    ]);
    await expect(modal.getByTestId('warehouse-photo-item-0')).toBeVisible();

    // Confirm immediately while upload is failing/in-flight
    await modal.getByTestId('confirm-warehouse-receipt-btn').click();
    await expect(modal).toBeHidden({ timeout: 1200 });

    // Background toast should surface Retry button and hold the email until recovered
    const retryBtn = page.getByTestId('background-upload-retry-btn');
    await expect(retryBtn).toBeVisible({ timeout: 6000 });
    expect(mock.telemetry.emailCalls.length).toBe(0);

    // Network recovers -> click Retry
    mock.telemetry.failUploads = false;
    await retryBtn.click();

    await expect(page.getByTestId('background-upload-toast-completed')).toBeVisible({ timeout: 6000 });
    const finalReport = mock.state.reports.find((r) => r.id === 990);
    expect(finalReport?.ai_document_metadata?.customer_pickup?.warehouse_received_photos?.length).toBe(1);
    expect(mock.telemetry.emailCalls.length).toBe(1);
  });

  test('3. Dispatch Pickup Modal never locks out slots during slow upload and supports per-photo Retry', async ({ page }) => {
    const mock = createPhotoWorkflowMock(page);
    mock.telemetry.uploadDelayMs = 800;
    mock.telemetry.failUploads = true;
    await mock.install();

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Customer Returns/i }).first().click();

    const row = page.locator('tr', { hasText: 'RMA-2026-991' }).first();
    await expect(row).toBeVisible({ timeout: 10000 });
    await row.getByRole('button', { name: /Dispatch Pickup/i }).first().click();

    const modal = page.getByTestId('customer-pickup-dispatch-modal');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Upload to slot 1 while network is slow/failing
    await modal.getByTestId('dispatch-upload-input-driver_license_front').setInputFiles([
      { name: 'id-front.png', mimeType: 'image/png', buffer: TINY_PNG_BUFFER }
    ]);

    // Slot 1 & Slot 2 camera buttons remain enabled immediately (zero lockout!)
    await expect(modal.getByTestId('dispatch-camera-btn-driver_license_front')).toBeEnabled();
    await expect(modal.getByTestId('dispatch-camera-btn-truck_plate')).toBeEnabled();

    // Wait for simulated failure -> per-photo Retry button appears
    const retryThumbBtn = modal.getByTestId('dispatch-driver_license_front-retry-0');
    await expect(retryThumbBtn).toBeVisible({ timeout: 5000 });

    // Recover network -> click per-photo Retry -> transitions to uploaded
    mock.telemetry.failUploads = false;
    await retryThumbBtn.click();
    await expect(modal.getByTestId('dispatch-driver_license_front-item-0')).toHaveAttribute('data-photo-status', 'uploaded', { timeout: 5000 });
  });
});
