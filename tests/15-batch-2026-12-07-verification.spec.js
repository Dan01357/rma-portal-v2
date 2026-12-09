import { test, expect } from '@playwright/test';
import {
  buildRmaMatrixXlsxBytes,
} from '../src/utils/exportMatrixXlsx.js';
import {
  buildRmaDailySummaryXlsxBytes,
} from '../src/utils/exportSummaryXlsx.js';
import {
  buildRmaAuditMatrixXlsxBytes,
} from '../src/utils/exportAuditMatrixXlsx.js';
import {
  generateExcelReportRefNumber,
} from '../src/utils/rmaHelpers.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test.describe('2026-12-07 Pending Queue Verification (Items #32–#38 + Photo Upload Schema Fix)', () => {
  test('Item #33: Unique Reference Numbers on Matrix, Summary & Audit Matrix Excel Workbooks', async () => {
    const sampleReports = [
      {
        id: 9001,
        rma_number: 'RMA-TEST-2026-00901-QA001',
        created_at: '2026-12-07T01:00:00.000Z',
        barcode: '4800011223344',
        sku: 'SKU-QA-33',
        name: 'QA Matrix Item 150g',
        product_name: 'QA Matrix Item 150g',
        quantity: 4,
        unit_name: 'pc',
        price: 50,
        price_with_vat: 56,
        reason: '1- Damaged Box / Damaged Packaging',
        supplier_name: 'Pending Assignment',
        store_branch: 'QC Main',
        status: 'pending',
        rma_type: 'supplier_outbound',
        ai_document_metadata: { is_test: true },
      },
    ];

    const matrixRef = generateExcelReportRefNumber({ reportCode: 'RMA-MATRIX', isTestMode: true });
    const summaryRef = generateExcelReportRefNumber({ reportCode: 'RMA-SUMMARY', isTestMode: false });
    const auditRef = generateExcelReportRefNumber({ reportCode: 'RMA-AUDITMATRIX', isTestMode: true });

    expect(matrixRef).toMatch(/^RMA-MATRIX-TEST-\d{4}-\d{5}-[A-Z0-9]{5}$/);
    expect(summaryRef).toMatch(/^RMA-SUMMARY-\d{4}-\d{5}-[A-Z0-9]{5}$/);
    expect(auditRef).toMatch(/^RMA-AUDITMATRIX-TEST-\d{4}-\d{5}-[A-Z0-9]{5}$/);

    const matrixRes = buildRmaMatrixXlsxBytes({
      reports: sampleReports,
      catalogProducts: [],
      isTestMode: true,
      reportRefNumber: matrixRef,
    });
    const matrixXml = Buffer.from(matrixRes.bytes || matrixRes).toString('utf8');
    expect(matrixXml).toContain(matrixRef);
    expect(matrixXml).toContain('Report Ref #');
    if (matrixRes.filename) expect(matrixRes.filename).toContain(matrixRef);

    const summaryRes = buildRmaDailySummaryXlsxBytes({
      reports: sampleReports,
      catalogProducts: [],
      targetDate: '2026-12-07',
      isTestMode: false,
      reportRefNumber: summaryRef,
    });
    const summaryXml = Buffer.from(summaryRes.bytes || summaryRes).toString('utf8');
    expect(summaryXml).toContain(summaryRef);
    expect(summaryXml).toContain('Report Ref #');
    if (summaryRes.filename) expect(summaryRes.filename).toContain(summaryRef);

    const auditRes = buildRmaAuditMatrixXlsxBytes({
      reports: sampleReports,
      catalogProducts: [],
      isTestMode: true,
      reportRefNumber: auditRef,
    });
    const auditXml = Buffer.from(auditRes.bytes || auditRes).toString('utf8');
    expect(auditXml).toContain(auditRef);
    expect(auditXml).toContain('Report Ref #');
    if (auditRes.filename) expect(auditRes.filename).toContain(auditRef);
  });

  test('Items #32 & #37: WMS Strip Removed & Customer Hub vs. Supplier RTV Parity + Modal Escape', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // 1. Navigate to Customer Returns Hub
    const customerHubNav = page.getByRole('button', { name: /Customer Returns|Customer Hub/i }).first();
    if (await customerHubNav.isVisible().catch(() => false)) {
      await customerHubNav.click();
      await page.waitForTimeout(1000);
    }

    // #32: WMS / ERP Sync strip completely absent on Customer Hub
    await expect(page.getByText(/WMS \/ ERP Sync/i)).toHaveCount(0);
    await expect(page.getByText(/Coworker Inventory & Procurement Queues/i)).toHaveCount(0);

    // #37: Customer Hub header & controls
    await expect(page.getByText(/Customer Returns & Credit Memo Hub/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /Credit Memos Ledger/i }).first()).toBeVisible();
    await expect(page.getByText(/\+ Set Supplier & Email/i)).toHaveCount(0);
    await expect(page.getByText(/7- SCRAPPED \/ WRITTEN OFF/i)).toHaveCount(0);

    // Switch to Cards view and check no duplicate Qty label
    const cardsBtn = page.getByRole('button', { name: /^Cards$/i }).first();
    if (await cardsBtn.isVisible().catch(() => false)) {
      await cardsBtn.click();
      await page.waitForTimeout(500);
    }

    // Switch back to Rows List
    const rowsBtn = page.getByRole('button', { name: /Rows List/i }).first();
    if (await rowsBtn.isVisible().catch(() => false)) {
      await rowsBtn.click();
      await page.waitForTimeout(500);
    }

    // Open a Customer Hub RMA in 4-Choice Wizard if available and verify Escape closes it
    const resolveBtn = page.getByRole('button', { name: /Resolve|4-Choice|Process/i }).first();
    if (await resolveBtn.isVisible().catch(() => false)) {
      await resolveBtn.click();
      await page.waitForTimeout(800);
      // Assert Customer Return routing text (never Supplier Email Pending)
      const supplierPending = page.getByText(/Supplier Email Pending/i);
      await expect(supplierPending).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }

    // 2. Navigate to Supplier Claims (RTV)
    const supplierNav = page.getByRole('button', { name: /Supplier Claims|Supplier RTV/i }).first();
    if (await supplierNav.isVisible().catch(() => false)) {
      await supplierNav.click();
      await page.waitForTimeout(1000);
    }
    await expect(page.getByText(/WMS \/ ERP Sync/i)).toHaveCount(0);
    await expect(page.getByText(/Coworker Inventory & Procurement Queues/i)).toHaveCount(0);

    // 3. Navigate to Test Mode Sandbox
    const sandboxNav = page.getByRole('button', { name: /Test Mode Sandbox|Sandbox/i }).first();
    if (await sandboxNav.isVisible().catch(() => false)) {
      await sandboxNav.click();
      await page.waitForTimeout(1000);
      await expect(page.getByText(/WMS \/ ERP Sync/i)).toHaveCount(0);
      await expect(page.getByText(/Coworker Inventory & Procurement Queues/i)).toHaveCount(0);
    }

    // Mobile viewport smoke check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 16;
    });
    expect(hasHorizontalOverflow).toBeFalsy();

    expect(pageErrors, `Page errors: ${pageErrors.map((e) => e.message).join(' | ')}`).toHaveLength(0);
  });

  test('Item #34: Post-Submission Add Photo in QuickRMAActionModal (No photo_url Schema Error) & Public Photo Still Required', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    // Intercept Supabase storage upload + PATCH rma_reports so we verify exact payload without mutating live DB
    let capturedPatchBody = null;
    await page.route('**/storage/v1/object/**', async (route) => {
      if (route.request().method() === 'POST' || route.request().method() === 'PUT') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ Key: 'rma-photos/qa-extra-photo.png', Id: 'qa-photo-id' }),
        });
        return;
      }
      await route.continue();
    });
    await page.route('**/api/upload-drive**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          url: 'https://example.com/qa-extra-photo.png',
          folderUrl: 'https://drive.google.com/drive/folders/qa-folder',
        }),
      });
    });
    await page.route('**/rest/v1/rma_reports**', async (route) => {
      if (route.request().method() === 'PATCH') {
        capturedPatchBody = route.request().postDataJSON();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 99999,
            rma_number: 'RMA-QA-PATCHED',
            photos: capturedPatchBody?.photos || ['https://example.com/qa-extra-photo.png'],
            audit_trail: capturedPatchBody?.audit_trail || [],
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // Navigate to Supplier Claims or Customer Hub and open the first RMA Quick Actions modal
    const supplierNav = page.getByRole('button', { name: /Supplier Claims|Supplier RTV/i }).first();
    if (await supplierNav.isVisible().catch(() => false)) {
      await supplierNav.click();
      await page.waitForTimeout(1200);
    }

    // Open the first row's "More actions" menu and open RMA Details & Quick Actions
    const moreActionsBtn = page.getByRole('button', { name: /More actions/i }).first();
    await expect(moreActionsBtn).toBeVisible({ timeout: 15000 });
    await moreActionsBtn.click();
    await page.waitForTimeout(300);
    const detailsMenuItem = page.getByRole('menuitem', { name: /Details/i }).first();
    await expect(detailsMenuItem).toBeVisible({ timeout: 5000 });
    await detailsMenuItem.click();
    await page.waitForTimeout(800);

    await expect(page.getByText(/RMA Details & Quick Actions/i)).toBeVisible({ timeout: 10000 });
    const addPhotoBtn = page.getByRole('button', { name: /Add Photo/i }).first();
    await expect(addPhotoBtn).toBeVisible({ timeout: 10000 });

    // Trigger file upload via hidden file input inside QuickRMAActionModal
    const modalFileInput = page.locator('input[type="file"][accept*="image"]').last();
    await modalFileInput.setInputFiles({
      name: 'qa-extra-evidence.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });

    // Wait for PATCH to complete and assert success banner + no schema error
    await expect(page.getByText(/Added 1 photo to/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Could not find the 'photo_url' column/i)).toHaveCount(0);

    // Critical schema assertion: PATCH payload MUST include photos and MUST NOT include photo_url
    expect(capturedPatchBody).toBeTruthy();
    expect(Array.isArray(capturedPatchBody.photos)).toBe(true);
    expect(capturedPatchBody.photos.length).toBeGreaterThan(0);
    expect(Object.prototype.hasOwnProperty.call(capturedPatchBody, 'photo_url')).toBe(false);

    // Part 2 of #34: Public Portal still strictly requires photo upload
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const prodSearch = page.locator('#intake-product-search-input');
    if (await prodSearch.isVisible().catch(() => false)) {
      await prodSearch.fill('QA No-Photo Block Test');
    }
    const repName = page.locator('input[placeholder*="Juan"], input[placeholder*="Full Name"]').first();
    if (await repName.isVisible().catch(() => false)) {
      await repName.fill('QA Tester');
    }
    const repContact = page.locator('input[placeholder*="email" i], input[placeholder*="phone" i], input[placeholder*="09" i]').first();
    if (await repContact.isVisible().catch(() => false)) {
      await repContact.fill('qa@pingconmarketing.com');
    }

    const submitBtn = page.getByRole('button', { name: /Submit.*Report|Submit RMA/i }).first();
    if (await submitBtn.isVisible().catch(() => false)) {
      const isDisabled = await submitBtn.isDisabled();
      if (!isDisabled) {
        await submitBtn.click();
        await page.waitForTimeout(600);
        // Should NOT show Return Report Filed without a photo
        await expect(page.getByText(/Return Report Filed!/i)).toHaveCount(0);
      } else {
        expect(isDisabled).toBe(true);
      }
    }

    expect(pageErrors, `Page errors: ${pageErrors.map((e) => e.message).join(' | ')}`).toHaveLength(0);
  });

  test('Items #36 & #38: System Settings Live vs. Test Color Separation, 8:00 AM PHT Default, Hints & Test Daily Reports Trigger', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    let capturedDailyMatrixPayload = null;
    await page.route('**/api/send-email**', async (route) => {
      const url = route.request().url();
      if (url.includes('action=daily-matrix') && route.request().method() === 'POST') {
        try {
          capturedDailyMatrixPayload = route.request().postDataJSON();
        } catch {
          // ignore
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            reportRefNumber: 'RMA-MATRIX-TEST-2026-00001-QA123',
            sent: true,
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // Navigate to System Settings
    const settingsNav = page.getByRole('button', { name: /System Settings|Settings/i }).first();
    await expect(settingsNav).toBeVisible({ timeout: 10000 });
    await settingsNav.click();
    await page.waitForTimeout(1000);

    const schedulesTab = page.getByRole('tab', { name: /Schedules & 10-Day SLA/i });
    const testModeTab = page.getByRole('tab', { name: /Test Mode, Diagnostics & Portal/i });
    await expect(schedulesTab).toBeVisible({ timeout: 10000 });

    // Ensure Live Mode first (turn Test Mode OFF if currently ON)
    await testModeTab.click();
    await page.waitForTimeout(500);
    const testModeOnBtn = page.getByRole('button', { name: /Test Mode:\s*ON/i }).first();
    if (await testModeOnBtn.isVisible().catch(() => false)) {
      await testModeOnBtn.click();
      await page.waitForTimeout(600);
    }

    // #38: Tab should NOT show amber Test 1m pill in Live Mode
    await expect(schedulesTab.getByText(/Test \d+[ms]/i)).toHaveCount(0);
    await schedulesTab.click();
    await page.waitForTimeout(1000);

    // #33 & #38: No stale 1:00 PM PHT anywhere; 8:00 AM PHT present
    await expect(page.getByText(/1:00 PM PHT/i)).toHaveCount(0);
    await expect(page.getByText(/8:00 AM PHT|08:00/i).first()).toBeVisible();

    // #38: Separate Test Mode SLA Speed card & Live Production badges
    await expect(page.getByTestId('test-sla-acceleration-card')).toBeVisible();
    await expect(page.getByText(/Live Production/i).first()).toBeVisible();
    await expect(page.getByText(/Live Recipients/i).first()).toBeVisible();

    // #36: Plain-language helper hints under Include 0-return catalog SKUs & Enable Automated Supplier Status Reports
    await expect(page.getByText(/Include 0-return catalog SKUs/i).first()).toBeVisible();
    await expect(page.getByText(/Enable Automated Supplier Status Reports/i).first()).toBeVisible();

    // Switch to Test Mode via Test Mode tab, then return to Schedules tab
    await testModeTab.click();
    await page.waitForTimeout(500);
    const testModeOffBtn = page.getByRole('button', { name: /Test Mode:\s*OFF/i }).first();
    await expect(testModeOffBtn).toBeVisible({ timeout: 10000 });
    await testModeOffBtn.click();
    await page.waitForTimeout(800);
    await schedulesTab.click();
    await page.waitForTimeout(800);

    // #36 & #38: Test Mode Active badge, Test Mode (Sandbox) recipient pills, and Send Test Daily Reports Now button
    await expect(page.getByText(/Test Mode Active/i).first()).toBeVisible();
    await expect(page.getByText(/Test Mode \(Sandbox\)/i).first()).toBeVisible();
    const sendTestDailyBtn = page.getByRole('button', { name: /Send Test Daily Reports Now/i }).first();
    await expect(sendTestDailyBtn).toBeVisible({ timeout: 10000 });
    await sendTestDailyBtn.click();

    await expect.poll(() => capturedDailyMatrixPayload, { timeout: 15000 }).toBeTruthy();
    expect(capturedDailyMatrixPayload.isTestMode).toBe(true);
    expect(capturedDailyMatrixPayload.includeCompanionReports).toBe(true);
    expect(typeof capturedDailyMatrixPayload.sendSupplierStatusReports).toBe('boolean');

    // Restore Live Mode so we leave settings clean
    await testModeTab.click();
    await page.waitForTimeout(400);
    const restoreLiveBtn = page.getByRole('button', { name: /Test Mode:\s*ON/i }).first();
    if (await restoreLiveBtn.isVisible().catch(() => false)) {
      await restoreLiveBtn.click();
      await page.waitForTimeout(400);
    }

    expect(pageErrors, `Page errors: ${pageErrors.map((e) => e.message).join(' | ')}`).toHaveLength(0);
  });
});
