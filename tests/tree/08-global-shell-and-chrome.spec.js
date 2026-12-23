import { test, expect } from '@playwright/test';
import {
  attachTreeTraps,
  createTreeMockHarness,
  installPrintStubs,
  openAdminShell,
  safeCloseModal
} from '../helpers/treeDebugHarness.js';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Branch 8: Global Shell, Sidebar Rail, Mobile Drawer, KPI Cards & Chrome', () => {
  test.setTimeout(120_000);

  test('8A & 8B. Desktop Sidebar Collapse/Expand, 5 KPI Cards, NotificationBell, Theme Toggle & Mobile Slide-Out Drawer', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await traps.assertLeaf('Branch 8 > 8A Shell > Desktop Admin Loaded');

    // Collapse & Expand Desktop Sidebar
    const collapseBtn = page.getByRole('button', { name: 'Collapse sidebar' });
    await expect(collapseBtn).toBeVisible();
    await collapseBtn.click();
    await page.waitForTimeout(250);
    await traps.assertLeaf('Branch 8 > 8A Shell > Sidebar Collapsed to Icon Rail');

    const expandBtn = page.getByRole('button', { name: 'Expand sidebar' });
    await expect(expandBtn).toBeVisible();
    await expandBtn.click();
    await page.waitForTimeout(250);
    await traps.assertLeaf('Branch 8 > 8A Shell > Sidebar Expanded');

    // Click through top KPI summary cards
    for (const kpiText of [/SAVED PRODUCTS/i, /CUSTOMER INBOUND/i, /SUPPLIER RTVS/i, /AWAITING SKU/i, /STAFF DIRECTORY/i]) {
      const card = page.getByRole('button', { name: kpiText }).first();
      if (await card.isVisible().catch(() => false)) {
        await card.click();
        await page.waitForTimeout(350);
        await traps.assertLeaf(`Branch 8 > 8B Top Bar > KPI Card ${kpiText}`);
      }
    }

    // NotificationBell open -> Unread / All -> close
    const bellBtn = page.locator('button[aria-label*="Notification" i], button[title*="Notification" i]').first();
    if (await bellBtn.isVisible().catch(() => false)) {
      await bellBtn.click();
      await page.waitForTimeout(350);
      await traps.assertLeaf('Branch 8 > 8B Top Bar > NotificationBell Open');
      const unreadBtn = page.getByRole('button', { name: /Unread/i }).first();
      if (await unreadBtn.isVisible().catch(() => false)) await unreadBtn.click();
      const allBtn = page.getByRole('button', { name: /^All/i }).first();
      if (await allBtn.isVisible().catch(() => false)) await allBtn.click();
      await safeCloseModal(page);
      await page.keyboard.press('Escape');
      await traps.assertLeaf('Branch 8 > 8B Top Bar > NotificationBell Controls');
    }

    // Dark / Light theme toggle
    const themeBtn = page.locator('button[aria-label*="theme" i], button[title*="mode" i], button[title*="theme" i]').first();
    if (await themeBtn.isVisible().catch(() => false)) {
      await themeBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 8 > 8B Top Bar > Dark Mode');
      await themeBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 8 > 8B Top Bar > Light Mode');
    }

    // Switch to Mobile 390x844 -> open slide-out drawer -> click Public Portal jump button
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const openMenuBtn = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(openMenuBtn).toBeVisible({ timeout: 10_000 });
    await openMenuBtn.click();
    await expect(page.getByTestId('admin-sidebar-mobile-drawer')).toBeVisible({ timeout: 5000 });
    await traps.assertLeaf('Branch 8 > 8A Shell > Mobile 390px Drawer Open');

    const pubJumpBtn = page.getByTestId('mobile-drawer-public-portal-btn');
    await expect(pubJumpBtn).toBeVisible();
    await pubJumpBtn.click();
    await page.waitForTimeout(600);
    await traps.assertLeaf('Branch 8 > 8A Shell > Mobile Drawer -> Public Portal Jump');
  });
});
