import { test, expect } from '@playwright/test';
import {
  VERIFIED_BARCODE,
  attachStrictGuards,
  installPrintStubs,
  gotoAdmin,
  navigateAdminSidebar,
  assertNoHorizontalOverflow,
  cleanupTestRecords
} from './helpers/testUtils.js';

test.describe('Suite 08: REST API Endpoints, /docs & /api/context, Date Format Audit & Responsive Viewport Overflow', () => {
  test('verifies /docs, /api/openapi.json, /api/context, /PROJECT_CONTEXT.txt, /api/v1/* auth + CRUD & cleans up temporary key/RMA', async ({
    page,
    request
  }) => {
    const guard = attachStrictGuards(page, {
      allowHttp: [(res) => res.status() === 401 && res.url().includes('/api/v1/rma')]
    });

    let tempKeyId = null;
    let tempApiKeySecret = null;
    let createdApiRma = null;

    try {
      // 1. Documentation & Context endpoints
      const docsRes = await request.get('/docs');
      expect(docsRes.status()).toBe(200);
      const docsHtml = await docsRes.text();
      expect(docsHtml).toContain('/api/openapi.json');
      expect(docsHtml).toContain('@scalar/api-reference');

      const openapiRes = await request.get('/api/openapi.json');
      expect(openapiRes.status()).toBe(200);
      const openapiJson = await openapiRes.json();
      expect(openapiJson.openapi).toMatch(/^3\./);
      expect(openapiJson.paths).toHaveProperty('/api/v1/rma');
      expect(openapiJson.paths).toHaveProperty('/api/v1/rma-email-edit');
      expect(openapiJson.paths).toHaveProperty('/api/upload-photo');
      expect(openapiJson.paths).toHaveProperty('/api/send-email');
      expect(openapiJson.paths).toHaveProperty('/api/v1/products');
      expect(openapiJson.paths).toHaveProperty('/api/v1/credit-memos');
      expect(openapiJson.paths).toHaveProperty('/api/v1/health');
      expect(openapiJson.components?.schemas).toHaveProperty('SupplierPickupMetadata');
      expect(openapiJson.components?.schemas).toHaveProperty('FollowUpMetadata');
      expect(openapiJson.components?.schemas).toHaveProperty('PoItemRecord');
      const openapiRawStr = JSON.stringify(openapiJson);
      expect(openapiRawStr).toContain('view=po_items');
      expect(openapiRawStr).toContain('customer_credit');
      expect(openapiRawStr).toContain('daily-followup');
      expect(openapiRawStr).toContain('inspect-plate');
      expect(openapiRawStr).toContain('ourCopyCount');
      expect(openapiRawStr).toContain('Credit Memos Ledger');
      expect(openapiRawStr).toContain('mgan@pingconmarketing.com');
      expect(openapiRawStr).toContain('sync-email-replies');
      expect(openapiRawStr).toContain('ingest-xlsx-reply');
      expect(openapiRawStr).toContain('reverse-geocode');
      expect(openapiRawStr).toContain('gps_address');
      expect(openapiRawStr).toContain('prepared_at');
      expect(openapiRawStr).toContain('rma-qr-batch-sheet-root');
      expect(openapiRawStr).toContain('Per-Item QRs');
      expect(openapiRawStr).toContain('13:00');
      expect(openapiRawStr).toContain('Supplier Name');

      // Reverse-Geocode Proxy validation (400 invalid coords + 200 structured street/city response)
      const badGeoRes = await request.get('/api/v1/products/lookup?action=reverse-geocode&lat=999&lon=999');
      expect(badGeoRes.status()).toBe(400);
      const okGeoRes = await request.get('/api/v1/products/lookup?action=reverse-geocode&lat=14.5764&lon=121.0851', { timeout: 25_000 });
      expect(okGeoRes.status()).toBe(200);
      const okGeoJson = await okGeoRes.json();
      expect(typeof okGeoJson.formatted).toBe('string');
      expect(okGeoJson.formatted.length).toBeGreaterThan(3);

      const ctxApiRes = await request.get('/api/context');
      expect(ctxApiRes.status()).toBe(200);
      expect(await ctxApiRes.text()).toContain('Pingcon');

      const ctxStaticRes = await request.get('/PROJECT_CONTEXT.txt');
      expect(ctxStaticRes.status()).toBe(200);
      expect(await ctxStaticRes.text()).toContain('wholesale-rma-portal');

      // 2. /api/v1/health & /api/v1/products/lookup (case-insensitive SKU + barcode)
      const healthRes = await request.get('/api/v1/health', { timeout: 45_000 });
      expect(healthRes.status()).toBe(200);
      const healthJson = await healthRes.json();
      expect(healthJson).toHaveProperty('status');

      const lookupSkuRes = await request.get('/api/v1/products/lookup?search=ss1319p', { timeout: 30_000 });
      expect(lookupSkuRes.status()).toBe(200);
      const lookupSkuJson = await lookupSkuRes.json();
      expect(lookupSkuJson.success).toBe(true);
      expect(Array.isArray(lookupSkuJson.data || lookupSkuJson.products || [])).toBe(true);

      const lookupBcRes = await request.get(`/api/v1/products/lookup?barcode=${VERIFIED_BARCODE}`, { timeout: 30_000 });
      expect(lookupBcRes.status()).toBe(200);
      const lookupBcJson = await lookupBcRes.json();
      expect(lookupBcJson.success).toBe(true);

      // 3. Unauthenticated GET /api/v1/rma MUST fail with HTTP 401
      const unauthRmaRes = await request.get('/api/v1/rma');
      expect(unauthRmaRes.status()).toBe(401);

      // 4. API Keys list + temporary test key creation -> authenticated CRUD across /api/v1/rma & /api/v1/credit-memos
      const keysListRes = await request.get('/api/v1/api-keys');
      expect(keysListRes.status()).toBe(200);
      const keysJson = await keysListRes.json();
      expect(keysJson.success).toBe(true);
      expect(Array.isArray(keysJson.keys)).toBe(true);

      const createKeyRes = await request.post('/api/v1/api-keys', {
        data: { name: 'Primary System', rate_limit: 60 }
      });
      expect(createKeyRes.status()).toBe(201);
      const createKeyJson = await createKeyRes.json();
      tempKeyId = createKeyJson.keyRecord?.id || createKeyJson.data?.id || createKeyJson.id;
      tempApiKeySecret = createKeyJson.apiKey || createKeyJson.secret_key || createKeyJson.rawKey;
      expect(tempKeyId).toBeTruthy();
      expect(tempApiKeySecret).toBeTruthy();

      const authHeaders = { 'x-api-key': tempApiKeySecret };

      // GET /api/v1/rma?test_mode=true
      const listRmaRes = await request.get('/api/v1/rma?test_mode=true&limit=5', { headers: authHeaders });
      expect(listRmaRes.status()).toBe(200);
      expect((await listRmaRes.json()).success).toBe(true);

      // POST /api/v1/rma?test_mode=true -> creates RMA-TEST-...
      const postRmaRes = await request.post('/api/v1/rma?test_mode=true', {
        headers: authHeaders,
        data: {
          barcode: VERIFIED_BARCODE,
          name: 'Playwright API RMA Test',
          quantity: 2,
          expiry_date: '2027-12-31',
          is_test: true,
          reason: '1- Damaged Box / Crushed Packaging'
        }
      });
      expect(postRmaRes.status()).toBe(201);
      const postRmaJson = await postRmaRes.json();
      createdApiRma = postRmaJson.data?.rma_number;
      expect(createdApiRma).toMatch(/^RMA-TEST-/);

      // Reorder Status separation: backward-compatible status: "reordered" must NOT mark Scrapped or stop 10-Day SLA
      const reorderPatchRes = await request.patch(`/api/v1/rma/${encodeURIComponent(createdApiRma)}?test_mode=true`, {
        headers: authHeaders,
        data: { status: 'reordered', po_number: 'PO-TEST-881', reorder_notes: 'Playwright independent reorder check' }
      });
      expect(reorderPatchRes.status()).toBe(200);
      const reorderPatchJson = await reorderPatchRes.json();
      expect(reorderPatchJson.data?.reorder_status).toBe('reordered');
      expect(reorderPatchJson.data?.reorder_po_number).toBe('PO-TEST-881');
      expect(reorderPatchJson.data?.status).not.toBe('scrapped');
      expect(reorderPatchJson.data?.status).not.toBe('resolved');
      expect(reorderPatchJson.data?.ai_document_metadata?.follow_up?.case_closed_at || null).toBeNull();

      // GET /api/v1/rma?reorder_status=reordered includes it
      const filterReorderRes = await request.get(`/api/v1/rma?test_mode=true&reorder_status=reordered&search=${encodeURIComponent(createdApiRma)}`, {
        headers: authHeaders
      });
      expect(filterReorderRes.status()).toBe(200);
      const filterReorderJson = await filterReorderRes.json();
      expect((filterReorderJson.data || []).some((row) => row.rma_number === createdApiRma)).toBe(true);

      // GET /api/v1/rma?view=po_items&test_mode=true returns lightweight minimal payload with zero bloat
      const poItemsTestRes = await request.get(`/api/v1/rma?view=po_items&test_mode=true&search=${encodeURIComponent(createdApiRma)}`, {
        headers: authHeaders
      });
      expect(poItemsTestRes.status()).toBe(200);
      const poItemsTestJson = await poItemsTestRes.json();
      expect(poItemsTestJson.success).toBe(true);
      expect(poItemsTestJson.view).toBe('po_items');
      const poMatch = (poItemsTestJson.data || []).find((row) => row.rma_number === createdApiRma);
      expect(poMatch).toBeTruthy();
      expect(poMatch.reorder_status).toBe('reordered');
      expect(poMatch.reorder_po_number).toBe('PO-TEST-881');
      expect('audit_trail' in poMatch).toBe(false);
      expect('ai_document_metadata' in poMatch).toBe(false);
      expect('photos' in poMatch).toBe(false);

      // Default GET /api/v1/rma?view=po_items (live mode) MUST exclude RMA-TEST-... records
      const poItemsLiveRes = await request.get(`/api/v1/rma?view=po_items&search=${encodeURIComponent(createdApiRma)}`, {
        headers: authHeaders
      });
      expect(poItemsLiveRes.status()).toBe(200);
      const poItemsLiveJson = await poItemsLiveRes.json();
      expect((poItemsLiveJson.data || []).some((row) => row.rma_number === createdApiRma)).toBe(false);

      // Reset reorder_status back to pending via explicit reorder_status field
      const resetReorderRes = await request.patch(`/api/v1/rma/${encodeURIComponent(createdApiRma)}?test_mode=true`, {
        headers: authHeaders,
        data: { reorder_status: 'pending' }
      });
      expect(resetReorderRes.status()).toBe(200);
      const resetReorderJson = await resetReorderRes.json();
      expect(resetReorderJson.data?.reorder_status).toBe('pending');

      // PATCH /api/v1/rma/:id
      const patchRmaRes = await request.patch(`/api/v1/rma/${encodeURIComponent(createdApiRma)}?test_mode=true`, {
        headers: authHeaders,
        data: { status: 'restocked', warehouse_location: 'Good Stock Area', notes: '[TEST_MODE] Playwright API PATCH' }
      });
      expect(patchRmaRes.status()).toBe(200);

      // DELETE /api/v1/rma/:id
      const delRmaRes = await request.delete(`/api/v1/rma/${encodeURIComponent(createdApiRma)}?test_mode=true`, {
        headers: authHeaders
      });
      expect(delRmaRes.status()).toBe(200);
      createdApiRma = null;

      // GET /api/v1/credit-memos
      const cmListRes = await request.get('/api/v1/credit-memos?test_mode=true&limit=5', { headers: authHeaders });
      expect(cmListRes.status()).toBe(200);
      expect((await cmListRes.json()).success).toBe(true);

      // POST /api/upload-photo?action=inspect-plate -> verifies truck plate OCR route contract under 12-function cap
      const plateOcrRes = await request.post('/api/upload-photo?action=inspect-plate', {
        data: {
          fileData: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          mimeType: 'image/png'
        }
      });
      expect(plateOcrRes.status()).toBe(200);
      const plateOcrJson = await plateOcrRes.json();
      expect(typeof plateOcrJson).toBe('object');
      expect('is_valid_plate' in plateOcrJson).toBe(true);
      expect('plate_number' in plateOcrJson).toBe(true);

      // Navigate once so strict guards observe page cleanly too
      await page.goto('/docs', { waitUntil: 'domcontentloaded', timeout: 45_000 });
      guard.assertClean('suite 08 REST API & /docs');
    } finally {
      if (tempKeyId) {
        await request.delete(`/api/v1/api-keys/${encodeURIComponent(tempKeyId)}`).catch(() => {});
      }
      if (createdApiRma) {
        await cleanupTestRecords(page, { rmaNumbers: [createdApiRma] });
      }
      guard.detach();
    }
  });

  test('verifies zero horizontal overflow across Desktop (1280x800), Mobile Portrait (390x844), & Mobile Landscape (840x390) + global date formatting audit', async ({
    page,
    context
  }) => {
    test.setTimeout(240_000);
    await installPrintStubs(context);
    const guard = attachStrictGuards(page);

    const viewports = [
      { name: 'Desktop 1280x800', width: 1280, height: 800 },
      { name: 'Mobile Portrait 390x844', width: 390, height: 844 },
      { name: 'Mobile Landscape 840x390', width: 840, height: 390 }
    ];

    try {
      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        // 1. Public Intake responsive layout
        await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({
          timeout: 40_000
        });
        await assertNoHorizontalOverflow(page, `${vp.name} Public Intake`);

        // 2. Admin Dashboard all 5 Sidebar Groups (14 routes) on Desktop (1440x900) & Mobile Slide-Out Drawer (390x844)
        await gotoAdmin(page);
        for (const tabId of [
          'products',
          'customer_reports',
          'supplier_claims',
          'credit_memos',
          'pending_barcodes',
          'rma_reports',
          'archive_trash',
          'supplier_directory',
          'warehouse_locations',
          'rma_invites',
          'roles_access',
          'api_keys',
          'sandbox',
          'settings'
        ]) {
          await navigateAdminSidebar(page, tabId);
          await page.waitForTimeout(250);
          await assertNoHorizontalOverflow(page, `${vp.name} Admin Route: ${tabId}`);
        }
      }

      // Global Date Format Audit on Admin Tables: ensure zero locale-ambiguous MM/DD/YYYY in rendered table headers/badges
      await page.setViewportSize({ width: 1440, height: 900 });
      await navigateAdminSidebar(page, 'customer_reports');
      const custText = await page.locator('table').first().innerText().catch(() => '');
      if (custText) {
        expect(custText).not.toMatch(/\b(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])\/\d{4}\b/);
      }

      await navigateAdminSidebar(page, 'credit_memos');
      await expect(page.getByText(/^From Date$/i).first()).toBeVisible();
      await expect(page.getByText(/^To Date$/i).first()).toBeVisible();

      // Verify pinned Admin Sidebar + Top Bar while scrolling tall Admin pages (1280x720) & portal More menu
      await page.setViewportSize({ width: 1280, height: 720 });
      await gotoAdmin(page);
      for (const scrollTab of ['settings', 'supplier_claims']) {
        await navigateAdminSidebar(page, scrollTab);
        if (scrollTab === 'supplier_claims') {
          await page.locator('tbody tr').first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
        }
        await page.waitForTimeout(300);
        const scrollState = await page.evaluate(() => {
          const mainEl = document.querySelector('[data-testid="admin-main-scroll"]');
          if (mainEl) mainEl.scrollTop = 1000;
          const sidebarEl = document.querySelector('[data-testid="admin-sidebar-desktop"]');
          const headerEl = document.querySelector('header');
          return {
            mainScrollTop: mainEl?.scrollTop ?? 0,
            canScroll: (mainEl?.scrollHeight ?? 0) > (mainEl?.clientHeight ?? 0) + 200,
            sidebarTop: sidebarEl?.getBoundingClientRect().top ?? -999,
            headerTop: headerEl?.getBoundingClientRect().top ?? -999
          };
        });
        if (scrollTab === 'settings' || scrollState.canScroll) {
          expect(scrollState.mainScrollTop).toBeGreaterThan(200);
        }
        expect(Math.abs(scrollState.sidebarTop)).toBeLessThanOrEqual(1);
        expect(Math.abs(scrollState.headerTop)).toBeLessThanOrEqual(1);
      }

      // Verify desktop Supplier Claims row uses Primary + "⋯ More" portal menu without viewport clipping
      const firstMoreBtn = page.locator('tbody tr button[aria-label="More actions"]').first();
      if (await firstMoreBtn.isVisible().catch(() => false)) {
        await firstMoreBtn.click();
        const portalMenu = page.locator('[role="menu"]').last();
        await expect(portalMenu).toBeVisible();
        const box = await portalMenu.boundingBox();
        expect(Boolean(box && box.y + box.height <= 720 && box.x + box.width <= 1280)).toBe(true);
        await page.keyboard.press('Escape');
      }

      // Verify Mobile (390x844) Public Portal navigation in BOTH slim top bar & pinned drawer footer
      await page.setViewportSize({ width: 390, height: 844 });
      await assertNoHorizontalOverflow(page, 'Mobile 390x844 Admin Header');
      const mobileTopPortalBtn = page.getByRole('button', { name: 'Go to Public Portal' });
      await expect(mobileTopPortalBtn).toBeVisible();

      await page.getByRole('button', { name: 'Open navigation menu' }).click();
      const drawerPortalBtn = page.getByTestId('admin-sidebar-mobile-drawer').getByTestId('mobile-drawer-public-portal-btn');
      await expect(drawerPortalBtn).toBeVisible();
      const drawerBtnBox = await drawerPortalBtn.boundingBox();
      expect(Boolean(drawerBtnBox && drawerBtnBox.y + drawerBtnBox.height <= 844)).toBe(true);
      await drawerPortalBtn.click();
      await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({ timeout: 20_000 });

      guard.assertClean('suite 08 responsive viewports & global date format audit');
    } finally {
      guard.detach();
    }
  });
});
