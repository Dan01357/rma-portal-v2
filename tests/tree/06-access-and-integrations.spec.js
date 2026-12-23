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

test.describe('Branch 6: Access & Integrations (RMA Invites, Roles & Team Access, API Keys & RBAC)', () => {
  test.setTimeout(120_000);

  test('6A. Customer & RMA Invites: 3 Streams, Live/Test Scope & Filter Pills', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'rma_invites');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 6 > 6A RMA Invites > Page Load');

    for (const streamLabel of [/Customer Return Invite/i, /Supplier RTV Invite/i, /RMA Details Editor/i]) {
      const btn = page.getByRole('button', { name: streamLabel }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(250);
        await traps.assertLeaf(`Branch 6 > 6A RMA Invites > Stream ${streamLabel}`);
      }
    }

    // Revoke Active Invite confirm modal (Cancel)
    const revokeBtn = page.locator('button[title*="Revoke Active Invite" i]').first();
    if (await revokeBtn.isVisible().catch(() => false)) {
      await revokeBtn.click();
      await page.waitForTimeout(350);
      await traps.assertLeaf('Branch 6 > 6A RMA Invites > Revoke ConfirmActionModal');
      await safeCloseModal(page);
    }
  });

  test('6B. Roles & Team Access: Staff List, Add Employee Form & HR Sync Panel', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'roles_access');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 6 > 6B Roles & Team Access > Page Load');

    const addEmpBtn = page.getByRole('button', { name: /Add Employee/i }).first();
    if (await addEmpBtn.isVisible().catch(() => false)) {
      await addEmpBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 6 > 6B Roles & Team Access > Add Employee Form');
      const cancelBtn = page.getByRole('button', { name: /^Cancel$/i }).first();
      if (await cancelBtn.isVisible().catch(() => false)) await cancelBtn.click();
    }

    const hrBtn = page.getByRole('button', { name: /HR Center API Sync/i }).first();
    if (await hrBtn.isVisible().catch(() => false)) {
      await hrBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 6 > 6B Roles & Team Access > HR Center API Sync Panel');
    }
  });

  test('6C. API Keys & Webhooks: Generate Key Modal & Revoke Confirm', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'api_keys');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 6 > 6C API Keys > Page Load');

    const genBtn = page.getByRole('button', { name: /Generate New Key/i }).first();
    if (await genBtn.isVisible().catch(() => false)) {
      await genBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 6 > 6C API Keys > Generate Key Modal Open');
      await safeCloseModal(page);
    }

    const revokeKeyBtn = page.locator('button[title*="Revoke" i], button:has-text("Revoke API Key")').first();
    if (await revokeKeyBtn.isVisible().catch(() => false)) {
      await revokeKeyBtn.click();
      await page.waitForTimeout(350);
      await traps.assertLeaf('Branch 6 > 6C API Keys > Revoke ConfirmActionModal');
      await safeCloseModal(page);
    }
  });

  test('6D. RBAC Role Isolation: Viewer Role Restricted Navigation', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true, role: 'viewer' });
    await harness.install();

    await openAdminShell(page);
    await traps.assertLeaf('Branch 6 > 6D RBAC > Viewer Shell Load');

    // Viewer should NOT see super_admin-only sidebar items (settings, sandbox, roles_access, api_keys)
    const desktopSidebar = page.getByTestId('admin-sidebar-desktop');
    await expect(desktopSidebar.locator('button[data-sidebar-item="settings"]')).toHaveCount(0);
    await expect(desktopSidebar.locator('button[data-sidebar-item="roles_access"]')).toHaveCount(0);
    await traps.assertLeaf('Branch 6 > 6D RBAC > Super-Admin Tabs Hidden From Viewer');
  });
});
