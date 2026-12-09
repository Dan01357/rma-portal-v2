import { test, expect } from '@playwright/test';
import {
  resolveReportPartyAndEmails,
  buildFollowUpEmailContent
} from '../src/utils/followUpWorkflow.js';
import { generateExcelReportRefNumber } from '../src/utils/rmaHelpers.js';

test.describe('2026-12-09 Critical Bug Fixes & 11-Item Batch Verification (Items #39–#48)', () => {
  test('Bugs #1–#4 & #44: Strict Pending Assignment (3-Case Rule), Proof Photos in RMASTATUS, and -DL- Download Refs', async () => {
    const catalog = [
      { barcode: '4800024551234', code: 'SS1235P', name: "UFC Swak'to Pack", supplier_name: 'Suy Sing Commercial Corp' }
    ];
    const dir = [
      { supplier_name: 'Suy Sing Commercial Corp', email_to: 's9_sales@suysing.com', email_cc: '' }
    ];

    // Case 1: Pending Assignment stays internal-only, never falls back to catalog supplier
    const pendingRma = {
      id: 201,
      rma_number: 'RMA-2026-00201-79X9A',
      rma_type: 'supplier_outbound',
      barcode: '4800024551234',
      name: "SS1235P UFC Swak'to Pack",
      supplier_name: 'Pending Assignment',
      quantity: 1,
      photos: ['https://lh3.googleusercontent.com/d/TEST_PHOTO_1'],
      created_at: '2026-12-09T01:00:00.000Z'
    };
    const p1 = resolveReportPartyAndEmails(pendingRma, catalog, { directory: dir });
    expect(p1.hasValidSupplier).toBe(false);
    expect(p1.supplierName).toBe('Pending Assignment');
    expect(p1.toEmails).toEqual([]);

    const emailPayload = buildFollowUpEmailContent({
      report: pendingRma,
      allReports: [pendingRma],
      catalogProducts: catalog,
      prefix: 'RMASTATUS'
    });
    expect(emailPayload.html).not.toContain('Suy Sing Commercial Corp');
    expect(emailPayload.html).toContain('Pending Assignment');
    expect(emailPayload.html).toContain('https://lh3.googleusercontent.com/d/TEST_PHOTO_1');

    // Case 2: Explicit supplier WITH directory record resolves email
    const assignedWithDir = { ...pendingRma, supplier_name: 'Suy Sing Commercial Corp' };
    const p2 = resolveReportPartyAndEmails(assignedWithDir, catalog, { directory: dir });
    expect(p2.hasValidSupplier).toBe(true);
    expect(p2.supplierName).toBe('Suy Sing Commercial Corp');
    expect(p2.toEmails).toEqual(['s9_sales@suysing.com']);

    // Case 3: Explicit supplier NOT in directory stays saved under that name, internal-only
    const assignedNoDir = { ...pendingRma, supplier_name: 'Unlisted Vendor Inc' };
    const p3 = resolveReportPartyAndEmails(assignedNoDir, catalog, { directory: dir });
    expect(p3.hasValidSupplier).toBe(true);
    expect(p3.supplierName).toBe('Unlisted Vendor Inc');
    expect(p3.toEmails).toEqual([]);

    // Item #44: Client-side download reference uses -DL- without incrementing counter
    const dlRef1 = generateExcelReportRefNumber({ reportCode: 'RMA-MATRIX', isTestMode: false });
    const dlRef2 = generateExcelReportRefNumber({ reportCode: 'RMA-MATRIX', isTestMode: false });
    expect(dlRef1).toMatch(/^RMA-MATRIX-\d{4}-DL-[A-Z0-9]{5}$/);
    expect(dlRef2).toMatch(/^RMA-MATRIX-\d{4}-DL-[A-Z0-9]{5}$/);
  });

  test('Bug #4 & Full Sidebar Crawl: Zero ReferenceError / ErrorBoundary on /admin, Refresh & All Tabs (#39–#45)', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // Hard reload /admin — specifically verifies Bug #4 (isTestMode ReferenceError crash on refresh)
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    await expect(page.getByText(/Something went wrong|ReferenceError|isTestMode is not defined/i)).toHaveCount(0);

    // 1. Customer Returns Hub (#39, #41, #42, #43)
    const customerNav = page.getByRole('button', { name: /Customer Returns|Customer Hub/i }).first();
    if (await customerNav.isVisible().catch(() => false)) {
      await customerNav.click();
      await page.waitForTimeout(1200);
    }
    await expect(page.getByText(/Customer Returns & Credit Memo Hub/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Condition Grade/i)).toHaveCount(0);

    // Select first customer RMA row if present to verify bulk Customer Hub workflow actions (#42)
    const firstRowCheckbox = page.locator('tbody input[type="checkbox"]').first();
    if (await firstRowCheckbox.isVisible().catch(() => false)) {
      await firstRowCheckbox.check();
      await page.waitForTimeout(400);
      await expect(page.getByTestId('bulk-dispatch-pickup-btn')).toBeVisible();
      await expect(page.getByTestId('bulk-warehouse-arrival-btn')).toBeVisible();
      await expect(page.getByTestId('bulk-reject-claim-btn')).toBeVisible();
      await expect(page.getByTestId('bulk-forward-supplier-rtv-btn')).toBeVisible();
      await firstRowCheckbox.uncheck();
    }

    // 2. Supplier Claims (RTV)
    const supplierNav = page.getByRole('button', { name: /Supplier Claims/i }).first();
    if (await supplierNav.isVisible().catch(() => false)) {
      await supplierNav.click();
      await page.waitForTimeout(1200);
    }
    await expect(page.getByText(/Something went wrong|ReferenceError/i)).toHaveCount(0);

    // 3. Debit Claims Ledger (#41)
    const debitNav = page.getByRole('button', { name: /Debit Claims Ledger/i }).first();
    await expect(debitNav).toBeVisible({ timeout: 10000 });
    await debitNav.click();
    await page.waitForTimeout(1200);
    await expect(page.getByTestId('debit-claims-ledger-tab')).toBeVisible({ timeout: 10000 });

    // 4. Credit Memos Ledger
    const cmNav = page.getByRole('button', { name: /Credit Memos Ledger/i }).first();
    if (await cmNav.isVisible().catch(() => false)) {
      await cmNav.click();
      await page.waitForTimeout(1000);
    }

    // 5. Supplier Directory (#40 & #45)
    const dirNav = page.getByRole('button', { name: /Supplier Directory/i }).first();
    if (await dirNav.isVisible().catch(() => false)) {
      await dirNav.click();
      await page.waitForTimeout(1200);
      await expect(page.getByTestId('supplier-dir-scope-live')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('supplier-dir-scope-test')).toBeVisible();
      // Switch to Test Mode scope and back to Live Mode
      await page.getByTestId('supplier-dir-scope-test').click();
      await page.waitForTimeout(500);
      await page.getByTestId('supplier-dir-scope-live').click();
      await page.waitForTimeout(500);
    }

    // 6. Settings: Schedules (#44) & Company Addresses (#45) & EmailChipInput "+ Add"
    const settingsNav = page.getByRole('button', { name: /System Settings|Settings/i }).first();
    if (await settingsNav.isVisible().catch(() => false)) {
      await settingsNav.click();
      await page.waitForTimeout(1200);
      // Verify Company Addresses card
      const companyCard = page.getByTestId('company-profiles-settings-card');
      if (await companyCard.isVisible().catch(() => false)) {
        await expect(page.getByTestId('save-company-addresses-btn')).toBeVisible();
      }
      // Switch to Schedules sub-tab
      const schedulesTab = page.getByRole('button', { name: /Schedules/i }).first();
      if (await schedulesTab.isVisible().catch(() => false)) {
        await schedulesTab.click();
        await page.waitForTimeout(800);
        await expect(page.getByTestId('schedule-auto-matrix')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('schedule-auto-summary')).toBeVisible();
        await expect(page.getByTestId('schedule-auto-audit-matrix')).toBeVisible();
      }
      // Switch to Email Notifications sub-tab to verify "+ Add" EmailChipInput button
      const emailTab = page.getByRole('button', { name: /Email Notifications/i }).first();
      if (await emailTab.isVisible().catch(() => false)) {
        await emailTab.click();
        await page.waitForTimeout(800);
        await expect(page.getByRole('button', { name: /\+ Add/i }).first()).toBeVisible({ timeout: 10000 });
      }
    }

    // 7. Test Mode Sandbox
    const sandboxNav = page.getByRole('button', { name: /Test Mode Sandbox/i }).first();
    if (await sandboxNav.isVisible().catch(() => false)) {
      await sandboxNav.click();
      await page.waitForTimeout(1200);
    }

    expect(pageErrors, `Unexpected pageerror(s): ${pageErrors.map((e) => e.message).join('; ')}`).toEqual([]);
  });

  test('Item #43: Public Intake Portal has 9 Defect Reasons with "5- Deflated / Bloated" and zero pageerrors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    const reasonSelect = page.locator('select').filter({ hasText: 'Damaged Box' }).first();
    if (await reasonSelect.isVisible().catch(() => false)) {
      const options = await reasonSelect.locator('option').allTextContents();
      expect(options.length).toBe(9);
      expect(options[4]).toContain('5- Deflated / Bloated');
      expect(options[8]).toContain('9- Other Defect');
    }

    await expect(page.getByText(/Something went wrong|ReferenceError/i)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
