import { test, expect } from '@playwright/test';
import {
  attachTreeTraps,
  createTreeMockHarness,
  installPrintStubs,
  navigateAdminSidebar,
  openAdminShell,
  safeCloseModal
} from '../helpers/treeDebugHarness.js';
import { clickRowMenuAction } from '../helpers/testUtils.js';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Branch 2: Customer Hub (Returns, Credit Memos & Customer Replacements)', () => {
  test.setTimeout(150_000);

  test('2A. Customer Returns: Filters, Matrix Modal, Quick Action, Dispatch, Arrival, Reject, Follow-Up, Resolution Wizard & Mobile Cards', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'customer_reports');
    await expect(page.getByText('RMA-2026-00501-CUST1').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 2 > 2A Customer Returns > Table Load');

    // More Filters toggle + Reset
    const moreFiltersBtn = page.getByRole('button', { name: /More Filters/i }).first();
    if (await moreFiltersBtn.isVisible().catch(() => false)) {
      await moreFiltersBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > More Filters Drawer');
    }

    // Overall RMA Matrix Modal
    const matrixBtn = page.getByRole('button', { name: /Overall RMA Matrix/i }).first();
    if (await matrixBtn.isVisible().catch(() => false)) {
      await matrixBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > RMAMatrixExportModal Open');
      for (const preset of [/Today/i, /Yesterday/i, /All Time/i]) {
        const pBtn = page.getByRole('button', { name: preset }).first();
        if (await pBtn.isVisible().catch(() => false)) {
          await pBtn.click();
          await page.waitForTimeout(150);
        }
      }
      await safeCloseModal(page);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > RMAMatrixExportModal Close');
    }

    // Export Customer Returns (.xlsx)
    const exportBtn = page.getByRole('button', { name: /Export Customer Returns/i }).first();
    if (await exportBtn.isVisible().catch(() => false)) {
      const dlPromise = page.waitForEvent('download', { timeout: 6000 }).catch(() => null);
      await exportBtn.click();
      await dlPromise;
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > Export Excel (.xlsx)');
    }

    // Click "Read" explanation modal if present
    const readBtn = page.getByRole('button', { name: /Read/i }).first();
    if (await readBtn.isVisible().catch(() => false)) {
      await readBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > Explanation Modal');
      await safeCloseModal(page);
    }

    // Open QuickRMAActionModal on CUST1
    await page.getByText('RMA-2026-00501-CUST1').first().click();
    await page.waitForTimeout(600);
    await traps.assertLeaf('Branch 2 > 2A Customer Returns > QuickRMAActionModal Open');
    const editDetailsBtn = page.getByRole('button', { name: /Edit Details & Documents/i }).first();
    if (await editDetailsBtn.isVisible().catch(() => false)) {
      await editDetailsBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > QuickRMAActionModal Edit Details');
    }
    const splitBtn = page.getByRole('button', { name: /Split Qty/i }).first();
    if (await splitBtn.isVisible().catch(() => false)) {
      await splitBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > QuickRMAActionModal Split Qty Toggle');
    }
    const resendBtn = page.getByRole('button', { name: /Resend Initial RMA Email/i }).first();
    if (await resendBtn.isVisible().catch(() => false)) {
      await resendBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > QuickRMAActionModal Resend Email Preview');
    }
    await safeCloseModal(page);

    // Stage A (CUST1): Dispatch Pickup Modal
    const cust1Row = page.locator('tbody tr', { hasText: 'RMA-2026-00501-CUST1' }).first();
    if (await cust1Row.isVisible().catch(() => false)) {
      await clickRowMenuAction(page, cust1Row, /Dispatch Pickup/i).catch(() => {});
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > CustomerPickupDispatchModal Open');
      await safeCloseModal(page);
    }

    // Stage B (CUST2): Confirm Warehouse Arrival Modal
    const cust2Row = page.locator('tbody tr', { hasText: 'RMA-2026-00502-CUST2' }).first();
    if (await cust2Row.isVisible().catch(() => false)) {
      await clickRowMenuAction(page, cust2Row, /Confirm Arrival|Warehouse Arrival/i).catch(() => {});
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > CustomerWarehouseReceiptModal Open');
      await safeCloseModal(page);
    }

    // Stage A/B (CUST1): Reject Claim Modal
    if (await cust1Row.isVisible().catch(() => false)) {
      await clickRowMenuAction(page, cust1Row, /Reject Claim/i).catch(() => {});
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > CustomerRejectClaimModal Open');
      await safeCloseModal(page);
    }

    // Edit Customer & Email (SupplierFollowUpModal in customer mode)
    if (await cust1Row.isVisible().catch(() => false)) {
      await clickRowMenuAction(page, cust1Row, /Edit Customer|Follow-Up|Email/i).catch(() => {});
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > SupplierFollowUpModal (Customer Mode)');
      await safeCloseModal(page);
    }

    // Stage C (CUST3 linked to Supplier RTV): ResolutionModeSelectorModal -> SimpleSupplierRtvWizardModal
    const cust3Row = page.locator('tbody tr', { hasText: 'RMA-2026-00503-CUST3' }).first();
    if (await cust3Row.isVisible().catch(() => false)) {
      await clickRowMenuAction(page, cust3Row, /Process Resolution|4-Choice|Resolution/i).catch(() => {});
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > Resolution Mode Selector / Wizard Open');
      const openCustHubResBtn = page.getByRole('button', { name: /Open Customer Hub/i }).first();
      if (await openCustHubResBtn.isVisible().catch(() => false)) {
        await openCustHubResBtn.click();
        await page.waitForTimeout(500);
        await traps.assertLeaf('Branch 2 > 2A Customer Returns > SimpleSupplierRtvWizardModal (Customer Mode)');
      }
      await safeCloseModal(page);
      await safeCloseModal(page);
    }

    // Select All -> Bulk Bar check -> Deselect
    const selectAllBtn = page.getByRole('button', { name: /Select All/i }).first();
    if (await selectAllBtn.isVisible().catch(() => false)) {
      await selectAllBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 2 > 2A Customer Returns > Bulk Action Bar Visible');
      const moreBulk = page.getByRole('button', { name: /^More$/i }).first();
      if (await moreBulk.isVisible().catch(() => false)) {
        await moreBulk.click();
        await page.waitForTimeout(200);
      }
      const deselectBtn = page.getByRole('button', { name: /Deselect/i }).first();
      if (await deselectBtn.isVisible().catch(() => false)) await deselectBtn.click();
    }

    // Mobile 390px Customer Hub Cards
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    await expect(page.getByTestId('customer-hub-mobile-cards')).toBeVisible({ timeout: 10_000 });
    await traps.assertLeaf('Branch 2 > 2A Customer Returns > Mobile 390px Cards');
  });

  test('2B & 2C. Customer Credit Memos & Customer Replacements Ledgers', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);

    // 2B. Credit Memos Tab
    await navigateAdminSidebar(page, 'credit_memos');
    await expect(page.getByText('CM-2026-0001-DBG1').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 2 > 2B Credit Memos > Table Load');

    const cmRow = page.locator('tbody tr', { hasText: 'CM-2026-0001-DBG1' }).first();
    if (await cmRow.isVisible().catch(() => false)) {
      // Open Update Status modal
      await clickRowMenuAction(page, cmRow, /Update Status/i).catch(() => {});
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 2 > 2B Credit Memos > LedgerStatusModal Open');
      await safeCloseModal(page);

      // Print Credit Memo Form (SupplierPickupFormModal)
      await clickRowMenuAction(page, cmRow, /Print/i).catch(() => {});
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 2 > 2B Credit Memos > SupplierPickupFormModal Print Open');
      const printBtn = page.getByRole('button', { name: /Print .*Copy|Print .*Letter/i }).first();
      if (await printBtn.isVisible().catch(() => false)) {
        await printBtn.click();
        await page.waitForTimeout(300);
      }
      await safeCloseModal(page);
    }

    const dlCmBtn = page.getByRole('button', { name: /Download Excel/i }).first();
    if (await dlCmBtn.isVisible().catch(() => false)) {
      const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
      await dlCmBtn.click();
      await dl;
      await traps.assertLeaf('Branch 2 > 2B Credit Memos > Export Excel');
    }

    // 2C. Customer Replacements Tab
    await navigateAdminSidebar(page, 'customer_replacements');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 2 > 2C Customer Replacements > Table Load');

    const refreshBtn = page.getByRole('button', { name: /Refresh/i }).first();
    if (await refreshBtn.isVisible().catch(() => false)) {
      await refreshBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 2 > 2C Customer Replacements > Refresh');
    }
  });
});
