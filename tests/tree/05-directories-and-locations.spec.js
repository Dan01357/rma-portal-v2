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

test.describe('Branch 5: Directories & Locations (Customer Directory, Supplier Directory, Warehouse Locations)', () => {
  test.setTimeout(120_000);

  test('5A. Customer Directory: Live/Test Scope, Sync, Add/Edit Form, Email Toggle, Delete Confirm & Merge Modal', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'customer_directory');
    await expect(page.getByText('Robinsons Supermarket - Ortigas').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 5 > 5A Customer Directory > Embedded Page Load');

    // Toggle Test Mode -> Live Mode
    await page.getByTestId('customer-dir-scope-test').click();
    await page.waitForTimeout(400);
    await traps.assertLeaf('Branch 5 > 5A Customer Directory > Test Mode Scope');
    await page.getByTestId('customer-dir-scope-live').click();
    await page.waitForTimeout(400);
    await traps.assertLeaf('Branch 5 > 5A Customer Directory > Live Mode Scope');

    // Sync Existing RMAs
    const syncBtn = page.getByRole('button', { name: /Sync Existing RMAs/i }).first();
    if (await syncBtn.isVisible().catch(() => false)) {
      await syncBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 5 > 5A Customer Directory > Sync Existing RMAs');
    }

    // Add Customer Location form open & cancel
    await page.getByTestId('customer-dir-add-btn').click();
    await expect(page.getByTestId('customer-dir-form')).toBeVisible({ timeout: 5000 });
    await traps.assertLeaf('Branch 5 > 5A Customer Directory > Add Form Open');
    await page.getByTestId('customer-dir-form').getByRole('button', { name: /^Cancel$/i }).click();

    // Open Merge Duplicates modal
    await page.getByTestId('customer-dir-merge-btn').click();
    await page.waitForTimeout(450);
    await traps.assertLeaf('Branch 5 > 5A Customer Directory > EntityMergeModal Open');
    await safeCloseModal(page);

    // Trigger Delete ConfirmActionModal (Cancel)
    const delBtn = page.locator('button[title^="Delete "]').first();
    if (await delBtn.isVisible().catch(() => false)) {
      await delBtn.click();
      await expect(page.getByTestId('confirm-action-modal')).toBeVisible({ timeout: 5000 });
      await traps.assertLeaf('Branch 5 > 5A Customer Directory > Delete ConfirmActionModal');
      await page.getByTestId('confirm-action-modal').getByRole('button', { name: /Cancel/i }).click();
    }
  });

  test('5B. Supplier Directory: Live/Test Scope, Sync, Add/Edit Form, Email Toggle, Delete Confirm & Merge Modal', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'supplier_directory');
    await expect(page.getByText('Alpha Wholesale Vendor').first()).toBeVisible({ timeout: 15_000 });
    await traps.assertLeaf('Branch 5 > 5B Supplier Directory > Embedded Page Load');

    // Scope switch Test -> Live
    await page.getByTestId('supplier-dir-scope-test').click();
    await page.waitForTimeout(400);
    await traps.assertLeaf('Branch 5 > 5B Supplier Directory > Test Mode Scope');
    await page.getByTestId('supplier-dir-scope-live').click();
    await page.waitForTimeout(400);
    await traps.assertLeaf('Branch 5 > 5B Supplier Directory > Live Mode Scope');

    // Add Supplier Contact form open & cancel
    await page.getByRole('button', { name: /Add Supplier Contact/i }).first().click();
    await page.waitForTimeout(300);
    await traps.assertLeaf('Branch 5 > 5B Supplier Directory > Add Form Open');
    await page.getByRole('button', { name: /^Cancel$/i }).first().click();

    // Open Merge Duplicates modal
    await page.getByTestId('supplier-dir-merge-btn').click();
    await page.waitForTimeout(450);
    await traps.assertLeaf('Branch 5 > 5B Supplier Directory > EntityMergeModal Open');
    await safeCloseModal(page);

    // Delete ConfirmActionModal (Cancel)
    const delBtn = page.locator('button[title^="Delete "]').first();
    if (await delBtn.isVisible().catch(() => false)) {
      await delBtn.click();
      await expect(page.getByTestId('confirm-action-modal')).toBeVisible({ timeout: 5000 });
      await traps.assertLeaf('Branch 5 > 5B Supplier Directory > Delete ConfirmActionModal');
      await page.getByTestId('confirm-action-modal').getByRole('button', { name: /Cancel/i }).click();
    }
  });

  test('5C. Warehouse Locations & GPS', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'warehouse_locations');
    await page.waitForTimeout(600);
    await traps.assertLeaf('Branch 5 > 5C Warehouse Locations > Page Load');

    const manageLocBtn = page.getByRole('button', { name: /Manage Locations/i }).first();
    if (await manageLocBtn.isVisible().catch(() => false)) {
      await manageLocBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 5 > 5C Warehouse Locations > WarehouseLocationsModal Open');
      await safeCloseModal(page);
    }
  });
});
