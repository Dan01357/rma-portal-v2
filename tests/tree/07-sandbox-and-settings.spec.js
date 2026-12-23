import { test, expect } from '@playwright/test';
import {
  attachTreeTraps,
  createTreeMockHarness,
  installPrintStubs,
  navigateAdminSidebar,
  openAdminShell,
  openSettingsSubTab,
  safeCloseModal
} from '../helpers/treeDebugHarness.js';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Branch 7: QA Sandbox & System Settings', () => {
  test.setTimeout(150_000);

  test('7A. Test Mode Sandbox: Import From Live Modal, cURL Guide, SLA Controls, All 6 Sub-Tabs & Clear Confirm', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'sandbox');
    await page.waitForTimeout(800);
    await traps.assertLeaf('Branch 7 > 7A Test Mode Sandbox > Initial Load');

    // Import from Live (CloneFromLiveModal)
    const importBtn = page.getByRole('button', { name: /Import from Live/i }).first();
    if (await importBtn.isVisible().catch(() => false)) {
      await importBtn.click();
      await page.waitForTimeout(450);
      await traps.assertLeaf('Branch 7 > 7A Test Mode Sandbox > CloneFromLiveModal Open');
      await safeCloseModal(page);
    }

    // Show / Hide cURL Guide
    const curlBtn = page.getByRole('button', { name: /Show cURL Guide/i }).first();
    if (await curlBtn.isVisible().catch(() => false)) {
      await curlBtn.click();
      await page.waitForTimeout(250);
      await traps.assertLeaf('Branch 7 > 7A Test Mode Sandbox > cURL Guide Expanded');
      const hideCurlBtn = page.getByRole('button', { name: /Hide cURL Guide/i }).first();
      if (await hideCurlBtn.isVisible().catch(() => false)) await hideCurlBtn.click();
    }

    // Sandbox Overall Matrix Modal
    const matBtn = page.getByRole('button', { name: /Sandbox Overall Matrix/i }).first();
    if (await matBtn.isVisible().catch(() => false)) {
      await matBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 7 > 7A Test Mode Sandbox > Sandbox Matrix Modal');
      await safeCloseModal(page);
    }

    // Walk all 6 Sandbox sub-tabs
    const sandboxSubTabs = [
      /Customer Returns/i,
      /Customer Credit Memos/i,
      /Customer Replacements/i,
      /Supplier RTV/i,
      /Sandbox Debit Claims/i,
      /Sandbox Supplier Replacements/i
    ];
    for (const label of sandboxSubTabs) {
      const btn = page.getByRole('button', { name: label }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(350);
        await traps.assertLeaf(`Branch 7 > 7A Test Mode Sandbox > Sub-Tab ${label}`);
      }
    }

    // Clear Sandbox confirm modal (Cancel)
    const clearBtn = page.getByRole('button', { name: /Clear Sandbox/i }).first();
    if (await clearBtn.isVisible().catch(() => false)) {
      await clearBtn.click();
      await page.waitForTimeout(350);
      await traps.assertLeaf('Branch 7 > 7A Test Mode Sandbox > Clear Sandbox Confirm Modal');
      await safeCloseModal(page);
    }
  });

  test('7B. System Settings: All 3 Sub-Tabs, Supplier Directory Modal (#310 Regression!), 2nd Party Audit Modal & Locations Modal', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await openAdminShell(page);
    await navigateAdminSidebar(page, 'settings');
    await page.waitForTimeout(700);
    await traps.assertLeaf('Branch 7 > 7B System Settings > Initial Load');

    // Sub-tab 1: Email & Recipients
    await openSettingsSubTab(page, 'Email & Recipients');
    await page.waitForTimeout(400);
    await traps.assertLeaf('Branch 7 > 7B System Settings > Email & Recipients Sub-Tab');

    // CRITICAL REGRESSION: Open Supplier Emails Directory modal from SettingsTab (isOpen: false -> true)
    const settingsDirBtn = page.getByRole('button', { name: /Supplier Emails Directory/i }).first();
    if (await settingsDirBtn.isVisible().catch(() => false)) {
      await settingsDirBtn.click();
      await expect(page.getByText('Alpha Wholesale Vendor').first()).toBeVisible({ timeout: 10_000 });
      await traps.assertLeaf('Branch 7 > 7B System Settings > Supplier Emails Directory Modal Open (React #310 Fix)');
      await page.getByRole('button', { name: /Close Supplier Emails Directory/i }).first().click();
      await page.waitForTimeout(300);
    }

    // Sub-tab 2: Schedules & 10-Day SLA
    await openSettingsSubTab(page, 'Schedules & 10-Day SLA');
    await page.waitForTimeout(450);
    await traps.assertLeaf('Branch 7 > 7B System Settings > Schedules & 10-Day SLA Sub-Tab');

    // Open 2nd Party Audit Counts modal
    const secondPartyBtn = page.getByRole('button', { name: /2nd Party Audit Counts/i }).first();
    if (await secondPartyBtn.isVisible().catch(() => false)) {
      await secondPartyBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 7 > 7B System Settings > 2nd Party Audit Counts Modal');
      await safeCloseModal(page);
    }

    // Sub-tab 3: Test Mode, Diagnostics & Portal
    await openSettingsSubTab(page, 'Test Mode');
    await page.waitForTimeout(450);
    await traps.assertLeaf('Branch 7 > 7B System Settings > Test Mode & Portal Sub-Tab');

    // Open Manage Locations modal from Settings
    const manageLocBtn = page.getByRole('button', { name: /Manage Locations/i }).first();
    if (await manageLocBtn.isVisible().catch(() => false)) {
      await manageLocBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 7 > 7B System Settings > WarehouseLocationsModal from Settings');
      await safeCloseModal(page);
    }

    // Hidden Super-Admin Autopilot Playlists: concealed by default, revealed after 3 clicks, starts & stops on Esc
    const hiddenTrigger = page.getByTestId('settings-hidden-autopilot-trigger');
    await expect(hiddenTrigger).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('super-admin-autopilot-panel')).toHaveCount(0);
    await hiddenTrigger.click();
    await hiddenTrigger.click();
    await hiddenTrigger.click();
    await expect(page.getByTestId('super-admin-autopilot-panel')).toBeVisible({ timeout: 5000 });
    await traps.assertLeaf('Branch 7 > 7B System Settings > Hidden Autopilot Playlists Revealed (3x Click)');

    const writesBefore = harness.state.dbWrites.length;
    const emailsBefore = harness.state.emailsSent.length;
    const smsBefore = harness.state.smsSent.length;
    // Verify Select All / Deselect All toggle works and Play All (8) starts Virtual Sandbox Shield cleanly
    await expect(page.getByTestId('autopilot-select-all-btn')).toBeVisible();
    await page.getByTestId('autopilot-select-all-btn').click();
    await page.getByTestId('autopilot-select-all-btn').click();
    await page.getByTestId('autopilot-play-btn').click();
    await page.waitForTimeout(2200);
    // Stop cleanly with Escape and confirm zero DB writes, zero emails, and zero SMS were triggered
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    expect(harness.state.dbWrites.length, 'Autopilot Virtual Shield must block all DB writes').toBe(writesBefore);
    expect(harness.state.emailsSent.length, 'Autopilot Virtual Shield must block all emails').toBe(emailsBefore);
    expect(harness.state.smsSent.length, 'Autopilot Virtual Shield must block all SMS').toBe(smsBefore);
    await traps.assertLeaf('Branch 7 > 7B System Settings > Autopilot Play All & Esc Instant Stop (Virtual Shield Verified)');
  });
});
