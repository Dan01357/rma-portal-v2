import { test, expect } from '@playwright/test';
import {
  attachTreeTraps,
  createTreeMockHarness,
  installPrintStubs,
  navigateAdminSidebar,
  openAdminShell,
  safeCloseModal
} from '../helpers/treeDebugHarness.js';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Branch 4: Catalog & Records (Awaiting SKU, Saved Products, Archive & Trash)', () => {
  test.setTimeout(120_000);

  test('4A. Awaiting SKU Queue: List, Sort, Enter Details & Back', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'pending_barcodes');
    await expect(page.getByText('4809999888877').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 4 > 4A Awaiting SKU > Queue Load');

    const enterBtn = page.getByRole('button', { name: /Enter Details/i }).first();
    if (await enterBtn.isVisible().catch(() => false)) {
      await enterBtn.click();
      await page.waitForTimeout(500);
      await traps.assertLeaf('Branch 4 > 4A Awaiting SKU > Enter Details Form');
      const backBtn = page.getByRole('button', { name: /Back to List|Back \/ Cancel/i }).first();
      if (await backBtn.isVisible().catch(() => false)) {
        await backBtn.click();
        await page.waitForTimeout(300);
      }
      await traps.assertLeaf('Branch 4 > 4A Awaiting SKU > Back to List');
    }
  });

  test('4B. Saved Products: Add/Edit Modal, Version History Modal & Bulk Delete Confirm', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'products');
    await expect(page.getByText('Debug Coffee Mix 3-in-1 20g').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 4 > 4B Saved Products > Table Load');

    // Add Product Modal
    const addBtn = page.getByRole('button', { name: /Add Product/i }).first();
    await expect(addBtn).toBeVisible();
    await addBtn.click();
    await page.waitForTimeout(450);
    await traps.assertLeaf('Branch 4 > 4B Saved Products > ProductEditModal (Add)');
    await safeCloseModal(page);

    // Edit Product Modal
    const editBtn = page.locator('button[title="Edit product"]').first();
    if (await editBtn.isVisible().catch(() => false)) {
      await editBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 4 > 4B Saved Products > ProductEditModal (Edit)');
      await safeCloseModal(page);
    }

    // Version History Modal (if multi-version pill visible)
    const verBtn = page.getByRole('button', { name: /Versions/i }).first();
    if (await verBtn.isVisible().catch(() => false)) {
      await verBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 4 > 4B Saved Products > Product Version History Modal');
      const doneBtn = page.getByRole('button', { name: /^Done$/i }).first();
      if (await doneBtn.isVisible().catch(() => false)) await doneBtn.click();
      else await safeCloseModal(page);
    }

    // Delete single product ConfirmActionModal (Cancel)
    const delBtn = page.locator('button[title="Delete product"]').first();
    if (await delBtn.isVisible().catch(() => false)) {
      await delBtn.click();
      await page.waitForTimeout(350);
      await traps.assertLeaf('Branch 4 > 4B Saved Products > Delete Product Confirm Modal');
      await safeCloseModal(page);
    }
  });

  test('4C. Archive & Trash Bin: Trash Sub-Tab, Empty Trash Modal, Single Delete Forever Modal & Archive Vault', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'archive_trash');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 4 > 4C Archive & Trash > Initial Load');

    // Mode pills: Live / Test / All
    for (const label of [/Live Production/i, /Test Mode Sandbox/i, /^All$/i]) {
      const mBtn = page.getByRole('button', { name: label }).first();
      if (await mBtn.isVisible().catch(() => false)) {
        await mBtn.click();
        await page.waitForTimeout(200);
      }
    }
    await traps.assertLeaf('Branch 4 > 4C Archive & Trash > Mode Filter Pills');

    // Trash Bin -> Empty Trash modal (Cancel)
    const emptyTrashBtn = page.getByTestId('archive-empty-trash-btn');
    if (await emptyTrashBtn.isVisible().catch(() => false)) {
      await emptyTrashBtn.click();
      await expect(page.getByTestId('delete-confirmation-modal')).toBeVisible({ timeout: 5000 });
      await traps.assertLeaf('Branch 4 > 4C Archive & Trash > Empty Trash DeleteConfirmationModal');
      await safeCloseModal(page);
    }

    // Single Delete Forever modal (Cancel)
    const singleDelBtn = page.locator('button[title*="Permanently destroy" i]').first();
    if (await singleDelBtn.isVisible().catch(() => false)) {
      await singleDelBtn.click();
      await expect(page.getByTestId('delete-confirmation-modal')).toBeVisible({ timeout: 5000 });
      await traps.assertLeaf('Branch 4 > 4C Archive & Trash > Single Delete Forever Modal');
      await safeCloseModal(page);
    }

    // Switch to Archive Vault sub-tab
    const archiveTabBtn = page.getByRole('button', { name: /Archive Vault/i }).first();
    if (await archiveTabBtn.isVisible().catch(() => false)) {
      await archiveTabBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 4 > 4C Archive & Trash > Archive Vault Sub-Tab');
    }
  });
});
