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

test.describe('Branch 3: Supplier RTV (Supplier Claims, Debit Claims, Replacements & Supplier Reports)', () => {
  test.setTimeout(150_000);

  test('3A. Supplier Claims (RTV): Supplier Emails Directory Modal (#310 Regression!), Receiving Inspector, 4-Choice Single & Batch, Follow-Up, Quick Action Soft-Lock & Mobile', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'supplier_claims');
    await expect(page.getByText('RMA-2026-00601-SUP01').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Table Load');

    // CRITICAL REGRESSION: Click "Supplier Emails Directory" modal button (isOpen: false -> true)
    const dirBtn = page.getByRole('button', { name: /Supplier Emails Directory/i }).first();
    await expect(dirBtn).toBeVisible({ timeout: 10_000 });
    await dirBtn.click();
    const dirHeading = page.getByRole('heading', { name: 'Supplier Emails Directory' });
    await expect(dirHeading).toBeVisible({ timeout: 10_000 });
    const dirModal = page.locator('.fixed.inset-0').last();
    await expect(dirModal.getByText('Alpha Wholesale Vendor', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Supplier Emails Directory Modal Open (React #310 Fix)');

    // Inside Supplier Directory Modal: Add Form toggle, Search, Merge Duplicates modal, Delete Confirm modal
    const addContactBtn = dirModal.getByRole('button', { name: /Add Supplier Contact/i }).first();
    if (await addContactBtn.isVisible().catch(() => false)) {
      await addContactBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Directory Modal Add Form');
      const cancelFormBtn = dirModal.getByRole('button', { name: /^Cancel$/i }).first();
      if (await cancelFormBtn.isVisible().catch(() => false)) await cancelFormBtn.click();
    }

    const mergeBtn = dirModal.getByTestId('supplier-dir-merge-btn');
    if (await mergeBtn.isVisible().catch(() => false)) {
      await mergeBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Directory Modal -> EntityMergeModal');
      await safeCloseModal(page);
    }

    // Trigger Delete ConfirmActionModal and Cancel (0 native window.confirm!)
    const deleteDirBtn = dirModal.locator('button[title^="Delete "]').first();
    if (await deleteDirBtn.isVisible().catch(() => false)) {
      await deleteDirBtn.click();
      await expect(page.getByTestId('confirm-action-modal')).toBeVisible({ timeout: 5000 });
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Directory Modal -> ConfirmActionModal');
      await page.getByTestId('confirm-action-modal').getByRole('button', { name: /Cancel/i }).click();
      await page.waitForTimeout(250);
    }

    // Close Supplier Emails Directory Modal & re-open once more to verify repeated false->true->false->true lifecycle
    await dirModal.getByRole('button', { name: /Close Supplier Emails Directory/i }).first().click();
    await expect(dirHeading).toBeHidden({ timeout: 5000 });
    await dirBtn.click();
    await expect(dirHeading).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Close Supplier Emails Directory/i }).first().click();
    await expect(dirHeading).toBeHidden({ timeout: 5000 });
    await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Supplier Emails Directory Repeated Re-Open');

    // Click "Inspect Receiving" (WarehouseReceivingInspectorModal)
    const inspectBtn = page.getByRole('button', { name: /Inspect Receiving/i }).first();
    if (await inspectBtn.isVisible().catch(() => false)) {
      await inspectBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > WarehouseReceivingInspectorModal Open');
      const skuInput = page.locator('input[placeholder*="SKU" i], input[placeholder*="SS" i]').first();
      if (await skuInput.isVisible().catch(() => false)) {
        await skuInput.fill('SS1319P');
        const goBtn = page.getByRole('button', { name: /^Inspect Receiving$/i }).last();
        if (await goBtn.isVisible().catch(() => false)) {
          await goBtn.click();
          await page.waitForTimeout(500);
        }
      }
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > WarehouseReceivingInspectorModal Search');
      await safeCloseModal(page);
    }

    // Overall RMA Matrix Modal
    const matrixBtn = page.getByRole('button', { name: /Overall RMA Matrix/i }).first();
    if (await matrixBtn.isVisible().catch(() => false)) {
      await matrixBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > RMAMatrixExportModal');
      await safeCloseModal(page);
    }

    // Open QuickRMAActionModal on Processed/Soft-Locked RMA (LOCK1)
    const lockRma = page.getByText('RMA-2026-00603-LOCK1').first();
    if (await lockRma.isVisible().catch(() => false)) {
      await lockRma.click();
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 3 > 3A Supplier Claims > QuickRMAActionModal (Processed Soft-Lock)');
      const editBtn = page.getByRole('button', { name: /Edit Details & Documents/i }).first();
      if (await editBtn.isVisible().catch(() => false)) {
        await editBtn.click();
        await page.waitForTimeout(250);
      }
      const unlockBtn = page.getByTestId('quick-rma-unlock-supplier-btn');
      if (await unlockBtn.isVisible().catch(() => false)) {
        await unlockBtn.click();
        await page.waitForTimeout(250);
        await traps.assertLeaf('Branch 3 > 3A Supplier Claims > QuickRMAActionModal Unlock Supplier Warning');
      }
      await safeCloseModal(page);
    }

    // Open SupplierFollowUpModal on SUP01 + toggle Advanced / Manual Case Close
    const sup1Row = page.locator('tbody tr', { hasText: 'RMA-2026-00601-SUP01' }).first();
    if (await sup1Row.isVisible().catch(() => false)) {
      const emailTrigger = sup1Row.locator('button[title*="Edit Supplier Email" i], button:has-text("returns@alpha-vendor.com")').first();
      if (await emailTrigger.isVisible().catch(() => false)) {
        await emailTrigger.click();
        await page.waitForTimeout(500);
        await traps.assertLeaf('Branch 3 > 3A Supplier Claims > SupplierFollowUpModal Open');
        const advBtn = page.getByRole('button', { name: /Advanced \/ Manual Case Close/i }).first();
        if (await advBtn.isVisible().catch(() => false)) {
          await advBtn.click();
          await page.waitForTimeout(250);
          await traps.assertLeaf('Branch 3 > 3A Supplier Claims > SupplierFollowUpModal Advanced Disclosure');
        }
        await safeCloseModal(page);
      }

      // Single-RMA 4-Choice Wizard
      const choiceBtn = sup1Row.getByRole('button', { name: /4-Choice|Edit Claim/i }).first();
      if (await choiceBtn.isVisible().catch(() => false)) {
        await choiceBtn.click();
        await page.waitForTimeout(500);
        await traps.assertLeaf('Branch 3 > 3A Supplier Claims > SimpleSupplierRtvWizardModal (Single)');
        await safeCloseModal(page);
      }
    }

    // Multi-RMA Consolidated Batch Wizard (select SUP01 + SUP02)
    const cb1 = page.locator('tbody tr', { hasText: 'RMA-2026-00601-SUP01' }).locator('input[type="checkbox"]').first();
    const cb2 = page.locator('tbody tr', { hasText: 'RMA-2026-00602-SUP02' }).locator('input[type="checkbox"]').first();
    if ((await cb1.isVisible().catch(() => false)) && (await cb2.isVisible().catch(() => false))) {
      await cb1.check();
      await cb2.check();
      await page.waitForTimeout(300);
      const batchBtn = page.getByRole('button', { name: /Process Consolidated Batch/i }).first();
      if (await batchBtn.isVisible().catch(() => false)) {
        await batchBtn.click();
        await page.waitForTimeout(600);
        await traps.assertLeaf('Branch 3 > 3A Supplier Claims > SimpleSupplierRtvWizardModal (Consolidated Batch)');
        await safeCloseModal(page);
      }
    }

    // Mobile 390px check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600);
    await expect(page.getByText('RMA-2026-00601-SUP01').first()).toBeVisible({ timeout: 10_000 });
    await traps.assertLeaf('Branch 3 > 3A Supplier Claims > Mobile 390px View');
  });

  test('3B, 3C & 3D. Debit Claims Ledger, Supplier Replacements & Supplier Reports', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);

    // 3B. Debit Claims Ledger
    await navigateAdminSidebar(page, 'debit_claims');
    await expect(page.getByText('RTV-2026-0001-DBG1').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 3 > 3B Debit Claims > Table Load');

    const dcRow = page.locator('tbody tr', { hasText: 'RTV-2026-0001-DBG1' }).first();
    if (await dcRow.isVisible().catch(() => false)) {
      await clickRowMenuAction(page, dcRow, /Update Status/i).catch(() => {});
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 3 > 3B Debit Claims > LedgerStatusModal Open');
      await safeCloseModal(page);

      await clickRowMenuAction(page, dcRow, /Print Form/i).catch(() => {});
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 3 > 3B Debit Claims > SupplierPickupFormModal Print');
      await safeCloseModal(page);
    }

    // 3C. Supplier Replacements
    await navigateAdminSidebar(page, 'supplier_replacements');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 3 > 3C Supplier Replacements > Table Load');

    // 3D. Supplier Reports
    await navigateAdminSidebar(page, 'supplier_reports');
    await expect(page.getByText('Alpha Wholesale Vendor').first()).toBeVisible({ timeout: 15_000 });
    // Verify Orphan Zero RMA Vendor is hidden
    await expect(page.getByText('Orphan Zero RMA Vendor')).toHaveCount(0);
    await traps.assertLeaf('Branch 3 > 3D Supplier Reports > Table Load & Zero-RMA Orphan Hidden');

    // Open Merge Duplicates from Supplier Reports
    const mergeRepBtn = page.getByRole('button', { name: /Merge Duplicates/i }).first();
    if (await mergeRepBtn.isVisible().catch(() => false)) {
      await mergeRepBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 3 > 3D Supplier Reports > EntityMergeModal');
      await safeCloseModal(page);
    }

    // Preview modal on Alpha Wholesale Vendor
    const previewBtn = page.getByRole('button', { name: /^Preview$/i }).first();
    if (await previewBtn.isVisible().catch(() => false)) {
      await previewBtn.click();
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 3 > 3D Supplier Reports > Supplier Preview Modal');
      await safeCloseModal(page);
    }

    // Per-supplier settings modal
    const supSettingsBtn = page.locator('button[title^="Settings for " i]').first();
    if (await supSettingsBtn.isVisible().catch(() => false)) {
      await supSettingsBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 3 > 3D Supplier Reports > Per-Supplier Settings Modal');
      await safeCloseModal(page);
    }
  });
});
