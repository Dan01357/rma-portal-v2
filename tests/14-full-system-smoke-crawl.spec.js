import { test, expect } from '@playwright/test';
import { installPrintStubs, PNG_BUFFER, VERIFIED_BARCODE } from './helpers/testUtils.js';

/**
 * Suite 14: Full-System Automated QA & White-Screen Regression Crawl
 *
 * Reusable single-command automated QA covering:
 * - Public Intake Portal (Desktop & Mobile, Customer Return & Supplier RTV, Photo + .xlsx Email Verification)
 * - Every Admin Sidebar Tab & Header Management Modal
 * - Customer Hub & Supplier Claims Hub Toolbars, Row Menus, QuickRMAActionModal, RMAMatrixExportModal
 * - Multi-RMA Selection → ⚡ Process Consolidated Batch (SimpleSupplierRtvWizardModal)
 * - Credit Memos, Catalog ProductEditModal, Settings (Email Profiles, Schedules, Logs, API Keys)
 *
 * Fails immediately on ANY uncaught `pageerror`, React runtime `console.error`, or ErrorBoundary trigger.
 * All outbound emails & DB test writes are safely intercepted so zero real emails or DB pollution occur.
 */

function attachCrashTraps(page) {
  const pageErrors = [];
  const consoleErrors = [];

  page.on('pageerror', (err) => {
    const msg = err?.stack || err?.message || String(err);
    console.error('[PW PAGEERROR]', msg);
    pageErrors.push(msg);
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text() || '';
    // Ignore benign external/network/401 noise when offline or hitting external PO API
    if (
      /Failed to load resource|ERR_CONNECTION|ERR_ABORTED|net::ERR_|401 \(Unauthorized\)|404 \(Not Found\)|purchase-order-db-production|fonts\.googleapis|favicon/i.test(text)
    ) {
      return;
    }
    console.error('[PW CONSOLE.ERROR]', text);
    consoleErrors.push(text);
  });

  return {
    assertClean: async (label = '') => {
      const boundaryCount = await page.locator('[data-testid="app-error-boundary"]').count().catch(() => 0);
      expect(boundaryCount, `ErrorBoundary triggered at "${label}"`).toBe(0);
      expect(pageErrors, `Uncaught pageerror(s) at "${label}"`).toEqual([]);
      expect(consoleErrors, `Uncaught console.error(s) at "${label}"`).toEqual([]);
    },
    pageErrors,
    consoleErrors
  };
}

async function safeCloseTopModal(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(250);
  const overlay = page.locator('.fixed.inset-0').last();
  if (await overlay.isVisible().catch(() => false)) {
    const closeBtn = overlay.locator('button[aria-label*="Close" i], button[title*="Close" i]').first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(250);
      return;
    }
    const cancelBtn = overlay.getByRole('button', { name: /^Cancel$|^Close$|^Done$/i }).first();
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(250);
      return;
    }
    // Fallback: click top-right X icon button inside the modal header
    const headerBtn = overlay.locator('button').first();
    if (await headerBtn.isVisible().catch(() => false)) {
      await headerBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(250);
    }
  }
}

async function openAdminWorkspace(page) {
  await page.goto('/?view=admin', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);

  // If still on public view, click Admin Portal switch button
  const adminSwitchBtn = page.getByRole('button', { name: /Admin Portal|Admin Dashboard|Admin View/i }).first();
  if (await adminSwitchBtn.isVisible().catch(() => false)) {
    await adminSwitchBtn.click();
    await page.waitForTimeout(1500);
  }

  // Wait for sidebar or main admin heading
  await expect(page.locator('aside, nav, [data-testid="admin-sidebar"]').first()).toBeVisible({ timeout: 20_000 });
}

test.describe('Suite 14: Full-System Automated QA Crawl (Public + Admin + All Modals)', () => {
  test.setTimeout(180_000);

  test('1. Public Portal (Desktop + Mobile): controls, photo+xlsx email verification, QR modal, wizard & zero white screen', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachCrashTraps(page);

    // Intercept Supabase POST/PATCH so no test pollution hits DB
    await page.route('**/rest/v1/rma_reports**', async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        let payload = {};
        try {
          const raw = route.request().postDataJSON();
          payload = Array.isArray(raw) ? raw[0] : raw;
        } catch {}
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'pw-crawl-rma-001', ...payload })
        });
        return;
      }
      if (method === 'PATCH') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ id: 'pw-crawl-rma-001' }])
        });
        return;
      }
      await route.continue();
    });

    // Intercept Google Drive upload so photo upload returns a clean deterministic URL fast
    await page.route('**/api/upload-photo**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          url: 'https://drive.google.com/uc?export=view&id=pw-crawl-photo-1',
          rmaFolderId: 'pw-folder-1',
          rmaFolderUrl: 'https://drive.google.com/drive/folders/pw-folder-1'
        })
      });
    });

    // Intercept outbound emails and record every payload
    const interceptedEmails = [];
    await page.route('**/api/send-email**', async (route) => {
      try {
        interceptedEmails.push(route.request().postDataJSON());
      } catch {}
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, messageId: 'pw-crawl-msg-1' })
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    await traps.assertClean('Public Portal initial load');

    // Toggle Dark / Light theme & back
    const themeBtn = page.locator('button[title*="theme" i], button[aria-label*="theme" i], button[title*="Dark" i], button[title*="Light" i]').first();
    if (await themeBtn.isVisible().catch(() => false)) {
      await themeBtn.click();
      await page.waitForTimeout(200);
      await themeBtn.click();
      await page.waitForTimeout(200);
    }

    // Open & close HowItWorksModal if trigger exists
    const howBtn = page.getByRole('button', { name: /How It Works|Guide|Manual/i }).first();
    if (await howBtn.isVisible().catch(() => false)) {
      await howBtn.click();
      await page.waitForTimeout(400);
      await traps.assertClean('HowItWorksModal open');
      await safeCloseTopModal(page);
    }

    // Toggle Customer Return vs Supplier RTV stream if visible
    const supplierStreamBtn = page.getByRole('button', { name: /Supplier RTV|Return to Vendor/i }).first();
    if (await supplierStreamBtn.isVisible().catch(() => false)) {
      await supplierStreamBtn.click();
      await page.waitForTimeout(300);
      await traps.assertClean('Public Portal Supplier RTV mode');
    }
    const customerStreamBtn = page.getByRole('button', { name: /Customer RMA Hub|Customer Return/i }).first();
    if (await customerStreamBtn.isVisible().catch(() => false)) {
      await customerStreamBtn.click();
      await page.waitForTimeout(300);
    }

    // Ensure Test Mode ON if toggle is visible (Super Admin)
    const testOffBtn = page.getByRole('button', { name: /Test Mode:\s*OFF/i }).first();
    if (await testOffBtn.isVisible().catch(() => false)) {
      await testOffBtn.click();
      await page.waitForTimeout(400);
    }

    // Verify Unit = case shows Pieces per Case reminder, then switch back to pc
    const unitSelect = page.locator('select').filter({ hasText: /pc|case/i }).first();
    if (await unitSelect.isVisible().catch(() => false)) {
      await unitSelect.selectOption('case').catch(() => {});
      await page.waitForTimeout(250);
      await expect(page.locator('[data-testid="public-case-pack-section"]')).toBeVisible();
      await traps.assertClean('Public Portal case pack section');
      await unitSelect.selectOption('pc').catch(() => {});
      await page.waitForTimeout(200);
    }

    // Verify all 9 defect reasons exist (including 5- Deflated / Bloated)
    const reasonSelect = page.locator('select').filter({ hasText: /Damaged Box/i }).first();
    if (await reasonSelect.isVisible().catch(() => false)) {
      const opts = await reasonSelect.locator('option').allTextContents();
      expect(opts.length).toBeGreaterThanOrEqual(9);
      expect(opts.some((t) => /5-\s*Deflated/i.test(t))).toBe(true);
      expect(opts.some((t) => /8-\s*No Label/i.test(t))).toBe(true);
      expect(opts.some((t) => /9-\s*Other Defect/i.test(t))).toBe(true);
    }

    // Fill out and submit a new RMA with 1 damaged item photo
    const barcodeInput = page.locator('input[placeholder*="barcode" i], input[placeholder*="480" i], input[placeholder*="Scan" i]').first();
    if (await barcodeInput.isVisible().catch(() => false)) {
      await barcodeInput.fill(VERIFIED_BARCODE);
      await page.waitForTimeout(500);
    }
    const prodSearch = page.locator('#intake-product-search-input');
    if (await prodSearch.isVisible().catch(() => false)) {
      await prodSearch.fill('PW Crawl Test Product 500g');
    }
    const expiryInput = page.locator('input[type="date"]').first();
    if (await expiryInput.isVisible().catch(() => false)) {
      await expiryInput.fill('2027-08-15');
    }
    const repName = page.locator('input[placeholder*="Juan"], input[placeholder*="Full Name"]').first();
    if (await repName.isVisible().catch(() => false)) {
      await repName.fill('PW Full Crawl QA');
    }
    const repContact = page.locator('input[placeholder*="0917"], input[placeholder*="Contact"], input[placeholder*="Phone"]').first();
    if (await repContact.isVisible().catch(() => false)) {
      await repContact.fill('09171234567');
    }
    const storeInput = page.locator('input[placeholder*="SM"], input[placeholder*="Store"], input[placeholder*="Branch"]').first();
    if (await storeInput.isVisible().catch(() => false)) {
      await storeInput.fill('PW Crawl Branch');
    }
    const explanation = page.locator('textarea').first();
    if (await explanation.isVisible().catch(() => false)) {
      await explanation.fill('Automated full-system QA crawl verification');
    }

    const fileInput = page.locator('input[type="file"][accept*="image"]').first();
    if ((await fileInput.count()) > 0) {
      await fileInput.setInputFiles({
        name: 'damaged-proof.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.waitForTimeout(400);
    }

    const submitBtn = page.getByRole('button', { name: /Submit Return Report|Submit RMA/i }).first();
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();

    // Assert zero white screen & instant QR card renders
    await expect(page.getByText(/Return Report Filed!/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Confirmed saved to records/i)).toBeVisible({ timeout: 25_000 });
    await traps.assertClean('Public Portal post-submit QR card');

    // Wait briefly for Step B photo upload + Step C email dispatch
    await expect.poll(() => interceptedEmails.length, { timeout: 15_000 }).toBeGreaterThan(0);
    const sentEmail = interceptedEmails[0];
    expect(sentEmail.html || '', 'New RMA email must include PROOF PHOTOS section').toMatch(/Proof Photos/i);
    const atts = Array.isArray(sentEmail.attachments) ? sentEmail.attachments : [];
    const xlsxAtt = atts.find((a) => /\.xlsx$/i.test(a.filename || ''));
    const photoAtt = atts.find((a) => /proof_photo_/i.test(a.filename || ''));
    expect(xlsxAtt, 'New RMA email must include .xlsx mirror attachment').toBeTruthy();
    expect(photoAtt, 'New RMA email must include damaged item photo attachment').toBeTruthy();
    // Filename must match exact subject (no date/time suffix)
    const expectedFilename = `${String(sentEmail.subject || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.xlsx`;
    expect(xlsxAtt.filename).toBe(expectedFilename);

    // Open Resize / Print QR (ReturnQRModal) & close
    const qrStudioBtn = page.getByRole('button', { name: /Resize \/ Print QR/i }).first();
    if (await qrStudioBtn.isVisible().catch(() => false)) {
      await qrStudioBtn.click();
      await page.waitForTimeout(500);
      await traps.assertClean('ReturnQRModal open');
      await safeCloseTopModal(page);
    }

    // Open Choose Disposition / Log Driver Pickup (SimpleSupplierRtvWizardModal) & close
    const wizardBtn = page.getByRole('button', { name: /Choose Disposition \/ Log Driver Pickup/i }).first();
    if (await wizardBtn.isVisible().catch(() => false)) {
      await wizardBtn.click();
      await page.waitForTimeout(600);
      await traps.assertClean('SimpleSupplierRtvWizardModal from public success card');
      await safeCloseTopModal(page);
    }

    // Mobile viewport check (390x844) — zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowPx, 'Public portal mobile horizontal overflow').toBeLessThanOrEqual(4);
    await traps.assertClean('Public Portal mobile viewport');
  });

  test('2. Admin Portal: crawl every sidebar tab, header modal & Settings sub-tab', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachCrashTraps(page);

    await page.route('**/api/send-email**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, logs: [] })
      });
    });

    await openAdminWorkspace(page);
    await traps.assertClean('Admin Workspace initial load');

    // NotificationBell popover
    const bellBtn = page.locator('button[title*="Notification" i], button[aria-label*="Notification" i]').first();
    if (await bellBtn.isVisible().catch(() => false)) {
      await bellBtn.click();
      await page.waitForTimeout(350);
      await traps.assertClean('NotificationBell popover');
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(200);
    }

    // Click through every sidebar navigation button cleanly
    const sidebarButtons = page.locator('aside button');
    const sidebarCount = await sidebarButtons.count();
    expect(sidebarCount, 'AdminSidebar should have navigation items').toBeGreaterThan(3);

    for (let i = 0; i < sidebarCount; i++) {
      const btn = sidebarButtons.nth(i);
      if (!(await btn.isVisible().catch(() => false))) continue;
      const label = (await btn.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      if (!label || /Logout|Sign Out|Public Portal|Collapse|Expand|Test Mode/i.test(label)) continue;

      await btn.click();
      await page.waitForTimeout(600);
      await traps.assertClean(`Admin Sidebar tab/button: "${label}"`);

      // If this button opened a modal dialog, close it cleanly before continuing
      const dialogOpen = await page.locator('[role="dialog"], .fixed.inset-0').first().isVisible().catch(() => false);
      if (dialogOpen) {
        await safeCloseTopModal(page);
      }
    }

    // Specifically inspect System Settings sub-tabs inside <main> (Email Notifications, Schedules, Security/Data)
    const settingsBtn = page.locator('aside button').filter({ hasText: /System Settings|Settings/i }).first();
    if (await settingsBtn.isVisible().catch(() => false)) {
      await safeCloseTopModal(page);
      await settingsBtn.click();
      await page.waitForTimeout(600);
      const mainArea = page.locator('main');
      for (const subTabName of [/Email Notifications/i, /Schedules/i]) {
        const subBtn = mainArea.getByRole('button', { name: subTabName }).first();
        if (await subBtn.isVisible().catch(() => false)) {
          await subBtn.click();
          await page.waitForTimeout(500);
          await traps.assertClean(`Settings sub-tab: ${subTabName}`);
        }
      }
      // Also visit API Keys & Webhooks sidebar tab
      const apiKeysBtn = page.locator('aside button[data-sidebar-item="api_keys"]').first();
      if (await apiKeysBtn.isVisible().catch(() => false)) {
        await apiKeysBtn.click();
        await page.waitForTimeout(500);
        await traps.assertClean('Sidebar tab: API Keys & Webhooks');
      }
    }
  });

  test('3. Supplier Claims Hub & Customer Hub: multi-select Process Consolidated Batch, Quick Actions & Matrix Export', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachCrashTraps(page);

    await page.route('**/api/send-email**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true })
      });
    });

    await openAdminWorkspace(page);

    // --- PART A: Supplier Claims Hub → Multi-select → ⚡ Process Consolidated Batch ---
    const supplierTabBtn = page.locator('aside button').filter({ hasText: /Supplier Claims|Supplier Hub|Supplier RTV/i }).first();
    await expect(supplierTabBtn).toBeVisible();
    await supplierTabBtn.click();
    await page.waitForTimeout(1000);
    await traps.assertClean('Supplier Claims Hub load');

    // Select first 2 RMA row checkboxes
    const supplierRowCheckboxes = page.locator('table tbody input[type="checkbox"]');
    const supplierCbCount = await supplierRowCheckboxes.count();
    if (supplierCbCount >= 2) {
      await supplierRowCheckboxes.nth(0).check({ force: true });
      await supplierRowCheckboxes.nth(1).check({ force: true });
      await page.waitForTimeout(400);

      const consolidatedBatchBtn = page.getByRole('button', { name: /Process Consolidated Batch/i }).first();
      await expect(consolidatedBatchBtn).toBeVisible({ timeout: 10_000 });
      await consolidatedBatchBtn.click();
      await page.waitForTimeout(800);

      // Assert modal opened with zero white screen & displays bundled RMAs
      await expect(page.getByText(/Add \/ Bundle Another RMA to This Pickup|Consolidated Batch/i).first()).toBeVisible({ timeout: 10_000 });
      await traps.assertClean('Supplier Claims → Process Consolidated Batch modal open');

      // Exercise the 4-choice option cards (non-destructive click check)
      const debitCard = page.getByRole('button', { name: /Return to supplier for Debit Claim/i }).first();
      if (await debitCard.isVisible().catch(() => false)) {
        await debitCard.click();
        await page.waitForTimeout(300);
        await traps.assertClean('Consolidated Batch modal → Debit Claim card click');
      }

      await safeCloseTopModal(page);
    }

    // --- PART B: Customer Hub → Matrix Export, Quick Actions & Consolidated 4-Choice ---
    const customerTabBtn = page.locator('aside button').filter({ hasText: /Customer Hub|Customer Returns/i }).first();
    await expect(customerTabBtn).toBeVisible();
    await customerTabBtn.click();
    await page.waitForTimeout(1000);
    await traps.assertClean('Customer Hub load');

    // Open Matrix Export Modal (Overall, Daily Summary, 3-Tab Audit Matrix)
    const matrixBtn = page.getByRole('button', { name: /Matrix|Export Excel|Reports/i }).first();
    if (await matrixBtn.isVisible().catch(() => false)) {
      await matrixBtn.click();
      await page.waitForTimeout(500);
      await traps.assertClean('RMAMatrixExportModal open');
      const dailySummaryOpt = page.getByRole('button', { name: /Daily Summary/i }).first();
      if (await dailySummaryOpt.isVisible().catch(() => false)) {
        await dailySummaryOpt.click();
        await page.waitForTimeout(300);
        await traps.assertClean('RMAMatrixExportModal → Daily Summary');
      }
      await safeCloseTopModal(page);
    }

    // Select 2+ rows in Customer Hub & test ⚡ Process Consolidated 4-Choice
    const custRowCheckboxes = page.locator('table tbody input[type="checkbox"]');
    const custCbCount = await custRowCheckboxes.count();
    if (custCbCount >= 2) {
      await custRowCheckboxes.nth(0).check({ force: true });
      await custRowCheckboxes.nth(1).check({ force: true });
      await page.waitForTimeout(400);

      const custConsolidatedBtn = page.getByRole('button', { name: /Process Consolidated 4-Choice/i }).first();
      if (await custConsolidatedBtn.isVisible().catch(() => false)) {
        await custConsolidatedBtn.click();
        await page.waitForTimeout(700);
        await traps.assertClean('Customer Hub → Process Consolidated 4-Choice modal');
        await safeCloseTopModal(page);
      }

      // Uncheck rows
      await custRowCheckboxes.nth(0).uncheck({ force: true }).catch(() => {});
      await custRowCheckboxes.nth(1).uncheck({ force: true }).catch(() => {});
    }

    // Open QuickRMAActionModal on first row if an action button is visible
    const firstQuickBtn = page.locator('table tbody tr').first().getByRole('button', { name: /Process|Quick|Details|Actions|Edit/i }).first();
    if (await firstQuickBtn.isVisible().catch(() => false)) {
      await firstQuickBtn.click();
      await page.waitForTimeout(600);
      await traps.assertClean('Customer Hub → Row action / QuickRMAActionModal');
      await safeCloseTopModal(page);
    }
  });

  test('4. Catalog ProductEditModal & Credit Memos Tab: interactive modal checks', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachCrashTraps(page);

    await openAdminWorkspace(page);

    // Saved Products → Edit first product
    const catalogBtn = page.locator('aside button').filter({ hasText: /Saved Products|Product Catalog|Catalog/i }).first();
    if (await catalogBtn.isVisible().catch(() => false)) {
      await catalogBtn.click();
      await page.waitForTimeout(800);
      await traps.assertClean('SavedProductsTab load');

      const editProdBtn = page.locator('table tbody tr').first().getByRole('button', { name: /Edit/i }).first();
      if (await editProdBtn.isVisible().catch(() => false)) {
        await editProdBtn.click();
        await page.waitForTimeout(500);
        await traps.assertClean('ProductEditModal open');
        await safeCloseTopModal(page);
      }
    }

    // Credit Memos Tab → Live/Test toggle
    const cmBtn = page.locator('aside button').filter({ hasText: /Credit Memos/i }).first();
    if (await cmBtn.isVisible().catch(() => false)) {
      await cmBtn.click();
      await page.waitForTimeout(800);
      await traps.assertClean('CreditMemosTab load');

      const testScopeBtn = page.getByRole('button', { name: /Test Sandbox|Test Mode/i }).first();
      if (await testScopeBtn.isVisible().catch(() => false)) {
        await testScopeBtn.click();
        await page.waitForTimeout(400);
        await traps.assertClean('CreditMemosTab Test scope toggle');
      }
    }
  });
});
