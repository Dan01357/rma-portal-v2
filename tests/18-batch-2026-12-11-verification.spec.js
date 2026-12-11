import { test, expect } from '@playwright/test';
import {
  PNG_BUFFER,
  VERIFIED_BARCODE,
  readSupabasePublicEnv,
  interceptAndCaptureEmails,
  mockPhotoUploadSuccess,
  gotoAdmin,
  navigateAdminSidebar,
  clickRowMenuAction,
  openSettingsSubTab,
  cleanupTestRecords
} from './helpers/testUtils.js';

const PW_CUST_NAME = 'PW Batch11 Store Alpha';
const PW_CUST_EMAIL_TO = 'pw-batch11-to@pingconmarketing.com';
const PW_CUST_EMAIL_CC = 'pw-batch11-cc@pingconmarketing.com';
const PW_SITE_CONTACT_EMAIL = 'site-contact-batch11@pingconmarketing.com';

async function closeTopModal(page) {
  const overlays = page.locator('div.fixed.inset-0');
  const count = await overlays.count();
  if (count > 0) {
    const top = overlays.nth(count - 1);
    const closeBtn = top
      .locator('button[aria-label*="Close" i], button[title*="Close" i], button:has-text("Close"), button:has-text("Cancel")')
      .first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
      await page.waitForTimeout(350);
      return;
    }
    const xBtn = top.locator('button:has(svg.lucide-x)').first();
    if (await xBtn.isVisible().catch(() => false)) {
      await xBtn.click();
      await page.waitForTimeout(350);
      return;
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
}

async function fetchRmasByNumber(page, rmaNumber) {
  const { supaUrl, anonKey } = readSupabasePublicEnv();
  return page.evaluate(async ({ url, key, num }) => {
    const supaKey = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
    const token = supaKey ? JSON.parse(localStorage.getItem(supaKey))?.access_token : null;
    if (!url || !key || !token) return [];
    const res = await fetch(`${url}/rest/v1/rma_reports?rma_number=eq.${encodeURIComponent(num)}&select=*`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` }
    });
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  }, { url: supaUrl, key: anonKey, num: rmaNumber });
}

async function seedCustomerTestRma(page, { storeBranch, quantity = 2, reporterName = 'PW Batch11 Tester' }) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 35_000 });
  await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({ timeout: 20_000 });

  const testModeOffBtn = page.getByRole('button', { name: /Test Mode: OFF/i }).first();
  if (await testModeOffBtn.isVisible().catch(() => false)) {
    await testModeOffBtn.click();
    await page.waitForTimeout(300);
  }
  await page.getByRole('button', { name: /Customer RMA Hub/i }).click();
  await page.locator('input[placeholder*="barcode" i]').first().fill(VERIFIED_BARCODE);
  await expect(page.getByText('Recognized Product')).toBeVisible({ timeout: 45_000 });
  if (quantity > 1) {
    await page.locator('input[type="number"][min="1"]').first().fill(String(quantity));
  }
  const storeInput = page
    .locator('input[placeholder*="Store" i], input[placeholder*="Savemore" i], input[placeholder*="Company" i]')
    .first();
  if (await storeInput.isVisible().catch(() => false)) {
    await storeInput.fill(storeBranch);
  }
  const expiryInput = page.locator('input[type="date"]').first();
  if (await expiryInput.isVisible().catch(() => false)) {
    await expiryInput.fill('2027-03-15');
  }
  await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
    name: 'pw-batch11-seed.png',
    mimeType: 'image/png',
    buffer: PNG_BUFFER
  });
  await expect(page.getByText('1/10 photos')).toBeVisible({ timeout: 10_000 });
  await page.locator('input[placeholder="Your Full Name *"]').fill(reporterName);
  await page.locator('input[placeholder="Phone No. or Email *"]').fill('playwright-batch11@pingcon.local');
  await page.getByRole('button', { name: /Submit Return Report/i }).click();
  await expect(page.getByText('Printable QR Ready')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Confirmed saved to records')).toBeVisible({ timeout: 30_000 });
  const rmaText = await page
    .locator('.font-mono.font-black.text-slate-900, .font-mono.font-black.dark\\:text-white')
    .filter({ hasText: /^RMA-TEST-/ })
    .first()
    .innerText();
  return rmaText.trim();
}

test.describe('2026-12-10/11 Pending Queue Verification (#67–#69, Debit Claims Overhaul, Customer RMA Lifecycle 6 Items)', () => {
  test('1. Items #67–#69: System-Wide Test/Live Isolation, Sandbox 6-Tab Uniform (N) Badges & Daily Excel Date Window/Target Day Controls', async ({ page }) => {
    test.setTimeout(150_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e));

    // --- #67.1: Public Portal Supplier RTV in Test Mode — mode-scoped datalist, zero live defaultSuppliers ---
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?mode=test', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({ timeout: 20_000 });

    const testModeOffBtn = page.getByRole('button', { name: /Test Mode: OFF/i }).first();
    if (await testModeOffBtn.isVisible().catch(() => false)) {
      await testModeOffBtn.click();
      await page.waitForTimeout(300);
    }
    await page.getByRole('button', { name: /Supplier RTV Hub/i }).click();
    await page.waitForTimeout(500);

    const testDatalists = page.locator('datalist[id*="-test-"][id$="-datalist"]');
    const dlCount = await testDatalists.count();
    expect(dlCount).toBeGreaterThan(0);

    const testDatalistOptions = await testDatalists.first().locator('option').evaluateAll((opts) =>
      opts.map((o) => o.getAttribute('value') || o.textContent || '')
    );
    const joinedOpts = testDatalistOptions.join(' | ').toLowerCase();
    expect(joinedOpts).not.toContain('savemore');
    expect(joinedOpts).not.toContain('mondelez');

    // --- #67.2: Customer & RMA Invites Live vs Test Mode Isolation ---
    await gotoAdmin(page);
    await navigateAdminSidebar(page, 'rma_invites');
    const envFilter = page.getByTestId('invites-env-filter');
    await expect(envFilter).toBeVisible({ timeout: 10_000 });
    // In Live Admin, Live button should be active (not Test)
    const liveEnvBtn = envFilter.getByRole('button', { name: /Live/i }).first();
    const testEnvBtn = envFilter.getByRole('button', { name: /Test/i }).first();
    await expect(liveEnvBtn).toBeVisible();
    await expect(testEnvBtn).toBeVisible();
    const liveBtnClass = (await liveEnvBtn.getAttribute('class')) || '';
    expect(liveBtnClass).toMatch(/bg-white|bg-emerald|shadow|font-bold|text-slate-900/);

    // Switch to Test tab inside Invites & verify it toggles cleanly
    await testEnvBtn.click();
    await page.waitForTimeout(400);
    const testBtnClass = (await testEnvBtn.getAttribute('class')) || '';
    expect(testBtnClass).toMatch(/bg-white|bg-amber|shadow|font-bold|text-amber/);

    // --- #67.3: Archive & 30-Day Trash Bin Live vs Test Mode Isolation ---
    await navigateAdminSidebar(page, 'archive_trash');
    await page.waitForTimeout(800);
    const mainArea = page.locator('main');
    await expect(mainArea.getByText(/Archive & 30-Day Trash Bin|Trash Bin/i).first()).toBeVisible({ timeout: 10_000 });
    const liveProdBtn = mainArea.getByRole('button', { name: /Live Production/i }).first();
    const testSandboxBtn = mainArea.getByRole('button', { name: /Test Mode Sandbox/i }).first();
    await expect(liveProdBtn).toBeVisible({ timeout: 10_000 });
    await expect(testSandboxBtn).toBeVisible({ timeout: 10_000 });
    // Live Admin should default to Live Production
    const liveProdClass = (await liveProdBtn.getAttribute('class')) || '';
    expect(liveProdClass).toMatch(/bg-emerald|bg-white|shadow|text-white|text-emerald/);
    // Switch to Test Mode Sandbox and verify Trash/Archive tabs render cleanly
    await testSandboxBtn.click();
    await page.waitForTimeout(500);
    await expect(mainArea.getByRole('button', { name: /Trash Bin.*\(\d+\)/i }).first()).toBeVisible();
    await expect(mainArea.getByRole('button', { name: /Archive Vault \(\d+\)/i }).first()).toBeVisible();

    // --- #68: Uniform Count Badge (N) on all 6 tabs inside Test Mode Sandbox ---
    await navigateAdminSidebar(page, 'sandbox');
    const sandboxNav = page.getByTestId('sandbox-6-tabs-nav');
    await expect(sandboxNav).toBeVisible({ timeout: 15_000 });
    const expectedTabPatterns = [
      /Customer Returns \(\d+\)/i,
      /Customer Credit Memos \(\d+\)/i,
      /Customer Replacements \(\d+\)/i,
      /Supplier RTV \(\d+\)/i,
      /Sandbox Debit Claims \(\d+\)/i,
      /Sandbox Supplier Replacements \(\d+\)/i
    ];
    for (const pat of expectedTabPatterns) {
      await expect(sandboxNav.getByRole('button', { name: pat }).first()).toBeVisible({ timeout: 10_000 });
    }
    // Verify Sandbox Debit Claims (N) matches DebitClaimsTab rendered KPI count
    const debitTabBtn = sandboxNav.getByRole('button', { name: /Sandbox Debit Claims \((\d+)\)/i }).first();
    const debitTabText = await debitTabBtn.innerText();
    const badgeMatch = debitTabText.match(/\((\d+)\)/);
    expect(badgeMatch).not.toBeNull();
    const badgeCount = Number(badgeMatch[1]);
    await debitTabBtn.click();
    await page.waitForTimeout(900);
    await expect(page.getByTestId('debit-claims-ledger-tab')).toBeVisible({ timeout: 10_000 });
    // Check KPI card "Total Debit Claims" matches badgeCount
    const kpiContainer = page.getByTestId('debit-claims-ledger-tab').locator('div', { hasText: /Total Debit Claims/i }).first();
    await expect(kpiContainer).toBeVisible();
    const kpiText = await kpiContainer.innerText();
    expect(kpiText).toContain(String(badgeCount));

    // --- #69: Auto-Send Daily Excel Emails Date Window & Today/Yesterday Controls ---
    await navigateAdminSidebar(page, 'settings');
    await openSettingsSubTab(page, 'Schedules');
    const windowModeGroup = page.getByTestId('matrix-date-window-mode');
    const summaryTargetGroup = page.getByTestId('summary-target-day-selector');
    await expect(windowModeGroup).toBeVisible({ timeout: 15_000 });
    await expect(summaryTargetGroup).toBeVisible({ timeout: 15_000 });

    // Capture original modes so we can restore cleanly after testing persistence
    const allTimeBtn = windowModeGroup.getByRole('button', { name: /All Time/i }).first();
    const rollingBtn = windowModeGroup.getByRole('button', { name: /Rolling Days/i }).first();
    const customRangeBtn = windowModeGroup.getByRole('button', { name: /Custom Date Range/i }).first();
    await expect(allTimeBtn).toBeVisible();
    await expect(rollingBtn).toBeVisible();
    await expect(customRangeBtn).toBeVisible();

    // Switch through Rolling Days -> Custom Date Range -> All Time
    await rollingBtn.click();
    await page.waitForTimeout(250);
    await expect(page.getByRole('button', { name: /^30 Days$/i }).first()).toBeVisible();
    await page.getByRole('button', { name: /^14 Days$/i }).first().click();

    await customRangeBtn.click();
    await page.waitForTimeout(250);
    await expect(page.locator('input[type="date"]').first()).toBeVisible();

    await allTimeBtn.click();
    await page.waitForTimeout(250);

    // Summary Target Day: Yesterday / Today / Custom
    const yesterdayBtn = summaryTargetGroup.getByRole('button', { name: /Yesterday/i }).first();
    const todayBtn = summaryTargetGroup.getByRole('button', { name: /Today/i }).first();
    const customDayBtn = summaryTargetGroup.getByRole('button', { name: /Custom/i }).first();
    await expect(yesterdayBtn).toBeVisible();
    await expect(todayBtn).toBeVisible();
    await expect(customDayBtn).toBeVisible();

    await customDayBtn.click();
    await page.waitForTimeout(250);
    const customDateInput = page.getByTestId('summary-custom-date-input');
    await expect(customDateInput).toBeVisible();
    await customDateInput.fill('2026-12-10');

    await todayBtn.click();
    await page.waitForTimeout(250);

    // Save config to cloud & reload to verify persistence
    const saveMatrixBtn = page.getByRole('button', { name: /Save Matrix Config|Save Schedule|Save Daily/i }).first();
    await expect(saveMatrixBtn).toBeVisible();
    await saveMatrixBtn.click();
    await page.waitForTimeout(1500);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await gotoAdmin(page);
    await navigateAdminSidebar(page, 'settings');
    await openSettingsSubTab(page, 'Schedules');
    await expect(page.getByTestId('summary-target-day-selector')).toBeVisible({ timeout: 15_000 });
    const persistedTodayBtn = page.getByTestId('summary-target-day-selector').getByRole('button', { name: /Today/i }).first();
    const persistedTodayClass = (await persistedTodayBtn.getAttribute('class')) || '';
    expect(persistedTodayClass).toMatch(/bg-emerald|bg-indigo|bg-blue|bg-slate-900|text-white|font-bold/);

    // Intercept /api/send-email when triggering Test Mode manual dispatch to verify dateWindow payload
    const capturedCalls = [];
    await page.route('**/api/send-email**', async (route) => {
      const req = route.request();
      const postData = req.postDataJSON?.() || {};
      capturedCalls.push({ url: req.url(), body: postData });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, mocked: true, message: 'PW intercepted daily report' })
      });
    });

    const sendTestSummaryBtn = page.getByTestId('schedule-auto-summary').getByRole('button', { name: /Send Test/i }).first();
    if (await sendTestSummaryBtn.isVisible().catch(() => false)) {
      await sendTestSummaryBtn.click();
      await page.waitForTimeout(1000);
      expect(capturedCalls.length).toBeGreaterThan(0);
    }

    // Restore Summary Target Day back to default Yesterday & save cleanly
    await page.unroute('**/api/send-email**');
    await page.getByTestId('summary-target-day-selector').getByRole('button', { name: /Yesterday/i }).first().click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: /Save Matrix Config|Save Schedule|Save Daily/i }).first().click();
    await page.waitForTimeout(1000);

    expect(pageErrors).toEqual([]);
  });

  test('2. Batch 2026-12-10: Debit Claims Ledger Overhaul (Sidebar Badge, Bulk Bar, Escape Close, Compact Multi-RMA, PHT Time, Mobile Cards & Unclipped Print Toolbar)', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e));

    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoAdmin(page);

    // 1. Live Sidebar Count Badge on Debit Claims Ledger
    const sidebarDebitBtn = page.locator('aside').getByRole('button', { name: /Debit Claims Ledger/i }).first();
    await expect(sidebarDebitBtn).toBeVisible({ timeout: 10_000 });
    const sidebarText = await sidebarDebitBtn.innerText();
    const sidebarCountMatch = sidebarText.match(/(\d+)\s*$/);
    await sidebarDebitBtn.click();
    await page.waitForTimeout(1000);

    const ledgerTab = page.getByTestId('debit-claims-ledger-tab');
    await expect(ledgerTab).toBeVisible({ timeout: 10_000 });

    // Verify KPI "Total Pieces Claimed" & table headers "SN" and "Total Pieces"
    await expect(ledgerTab.getByText(/Total Pieces Claimed/i).first()).toBeVisible();
    if (sidebarCountMatch) {
      const kpiCard = ledgerTab.locator('div', { hasText: /Total Debit Claims/i }).first();
      await expect(kpiCard).toContainText(sidebarCountMatch[1]);
    }

    // If Live Debit Claims has fewer than 2 rows, also verify multi-select/bulk bar in Test Mode Sandbox Debit Claims
    const liveRowCheckboxes = ledgerTab.locator('tbody input[type="checkbox"]');
    let activeScopeTab = ledgerTab;
    let rowCbCount = await liveRowCheckboxes.count();

    if (rowCbCount === 0) {
      await navigateAdminSidebar(page, 'sandbox');
      const sandboxNav = page.getByTestId('sandbox-6-tabs-nav');
      await sandboxNav.getByRole('button', { name: /Sandbox Debit Claims/i }).first().click();
      await page.waitForTimeout(900);
      activeScopeTab = page.getByTestId('debit-claims-ledger-tab');
      rowCbCount = await activeScopeTab.locator('tbody input[type="checkbox"]').count();
    }

    // Verify Desktop Table headers: SN & Total Pieces + PHT Date & Time
    const desktopTable = activeScopeTab.locator('table').first();
    if (await desktopTable.isVisible().catch(() => false)) {
      await expect(desktopTable.locator('thead')).toContainText(/SN/i);
      await expect(desktopTable.locator('thead')).toContainText(/Total Pieces/i);
    }

    if (rowCbCount > 0) {
      // Check Exact PHT Date & Time format (YYYY-MM-DD + HH:mm PHT)
      await expect(activeScopeTab.locator('tbody').getByText(/\d{4}-\d{2}-\d{2}/).first()).toBeVisible();
      await expect(activeScopeTab.locator('tbody').getByText(/\d{2}:\d{2}\s+PHT/).first()).toBeVisible();
      // Check SN (#1)
      await expect(activeScopeTab.locator('tbody').getByText(/^#1$/).first()).toBeVisible();

      // 2. Multi-Select & Bulk Action Bar
      await activeScopeTab.locator('tbody input[type="checkbox"]').first().check();
      if (rowCbCount >= 2) {
        await activeScopeTab.locator('tbody input[type="checkbox"]').nth(1).check();
      }
      const bulkBar = page.getByTestId('debit-claims-bulk-bar');
      await expect(bulkBar).toBeVisible({ timeout: 5_000 });
      await expect(bulkBar.getByRole('button', { name: /Update Status \(\d+\)/i })).toBeVisible();
      await expect(bulkBar.getByRole('button', { name: /Print Forms \(\d+\)/i })).toBeVisible();
      await expect(bulkBar.getByRole('button', { name: /Export Selected/i })).toBeVisible();
      await expect(bulkBar.getByRole('button', { name: /Delete Selected \(\d+\)/i })).toBeVisible();
      await expect(bulkBar.getByRole('button', { name: /Clear/i })).toBeVisible();

      // 3. Bulk Status Update Modal & Escape Close
      await bulkBar.getByRole('button', { name: /Update Status \(\d+\)/i }).click();
      await page.waitForTimeout(400);
      await expect(page.getByText(/Update.*Status|Bulk Status/i).first()).toBeVisible({ timeout: 5_000 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      await expect(page.getByRole('button', { name: /Save Status/i })).toHaveCount(0);

      // Clear selection
      await bulkBar.getByRole('button', { name: /Clear/i }).click();
      await expect(bulkBar).toHaveCount(0);

      // 4. Compact Expandable Multi-RMA Rows (if any consolidated 3+ RMA row exists)
      const expandBtn = activeScopeTab.locator('[data-testid^="expand-rmas-"]').first();
      if (await expandBtn.isVisible().catch(() => false)) {
        await expandBtn.click();
        await page.waitForTimeout(300);
        await expandBtn.click();
      }

      // 6. Mobile Card View & Unclipped Print Form Toolbar (390×844)
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(600);
      // Desktop table should be hidden on mobile; card view visible with no horizontal overflow
      const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
      expect(hasOverflow).toBe(false);

      // Open Print Form modal on mobile & verify single-region scroll + unclipped "2 Ours + 1 Theirs (3 Papers)"
      const mobilePrintBtn = activeScopeTab.getByRole('button', { name: /Print Form|Print/i }).first();
      if (await mobilePrintBtn.isVisible().catch(() => false)) {
        await mobilePrintBtn.click();
        await page.waitForTimeout(700);
        const presetBtn = page.getByRole('button', { name: /2 Ours \+ 1 Theirs \(3 Papers\)/i }).first();
        await expect(presetBtn).toBeVisible({ timeout: 10_000 });
        await presetBtn.scrollIntoViewIfNeeded();
        const presetBox = await presetBtn.boundingBox();
        expect(presetBox).not.toBeNull();
        expect(presetBox.x + presetBox.width).toBeLessThanOrEqual(395);
        await closeTopModal(page);
      }
    }

    expect(pageErrors).toEqual([]);
  });

  test('3. Batch 2026-12-11 (6 Items): Customer RMA Lifecycle — Phone->Email, EmailChipInput onBlur, Camera Isolation, Simplified Resolution & 3-Col Form, Link to Supplier RTV (Same Ref) & Reset to Pending', async ({ page }) => {
    test.setTimeout(180_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e));
    let seededRma = null;

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockPhotoUploadSuccess(page);
      const capturedEmails = await interceptAndCaptureEmails(page);

      // --- Item 2d: Customer Directory collects Site Contact Email (type="email") instead of Phone ---
      await gotoAdmin(page);
      await navigateAdminSidebar(page, 'customer_directory');
      await page.getByTestId('customer-dir-scope-test').click();
      await page.getByText(/Loading customer directory/i).waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
      await page.getByTestId('customer-dir-add-btn').click();
      const contactEmailInput = page.getByTestId('customer-dir-contact-email-input');
      await expect(contactEmailInput).toBeVisible({ timeout: 5_000 });
      await expect(contactEmailInput).toHaveAttribute('type', 'email');
      await closeTopModal(page);

      // --- Seed a fresh Customer Hub Test RMA ---
      seededRma = await seedCustomerTestRma(page, { storeBranch: PW_CUST_NAME, quantity: 2 });
      expect(seededRma).toMatch(/^RMA-TEST-/);

      // Open Admin → Test Mode Sandbox → Customer Returns
      await gotoAdmin(page);
      await navigateAdminSidebar(page, 'sandbox');
      const sandboxNav = page.getByTestId('sandbox-6-tabs-nav');
      await sandboxNav.getByRole('button', { name: /Customer Returns/i }).first().click();
      await page.waitForTimeout(900);

      const rmaRow = page.locator('tr', { hasText: seededRma }).first();
      await expect(rmaRow).toBeVisible({ timeout: 15_000 });

      // --- Item 2a, 2b, 2d: Dispatch Pickup Team — Site Contact Email + EmailChipInput onBlur auto-commit + Test Mode Live Preview ---
      await rmaRow.getByRole('button', { name: /Dispatch Pickup/i }).first().click();
      await page.waitForTimeout(500);

      const dispatchEmailInput = page.getByTestId('dispatch-destination-email-input');
      await expect(dispatchEmailInput).toBeVisible({ timeout: 10_000 });
      await expect(dispatchEmailInput).toHaveAttribute('type', 'email');
      await dispatchEmailInput.fill(PW_SITE_CONTACT_EMAIL);

      const destAddrInput = page.getByTestId('dispatch-destination-address-input');
      if (await destAddrInput.isVisible().catch(() => false)) {
        await destAddrInput.fill('456 Batch11 Pickup Rd, Makati');
      }
      await page.getByTestId('dispatch-driver-name-input').fill('Driver Batch11');
      await page.getByTestId('dispatch-truck-plate-input').fill('ABC-1122');

      // Type valid emails into EmailChipInput WITHOUT pressing Enter -> verify onBlur commits cleanly on Submit
      const dispatchModal = page.getByTestId('customer-pickup-dispatch-modal');
      await dispatchModal.locator('input[placeholder="store.manager@customer.com"]').fill(PW_CUST_EMAIL_TO);
      await dispatchModal.locator('input[placeholder="accounting@customer.com"]').fill(PW_CUST_EMAIL_CC);
      // Click Submit directly without pressing Enter in the chip input!
      await page.getByTestId('confirm-dispatch-pickup-btn').click();
      await expect(dispatchModal).toBeHidden({ timeout: 20_000 });
      await expect.poll(() => capturedEmails.some((e) => e.emailType === 'customer_pickup_dispatch'), { timeout: 10_000 }).toBe(true);

      // Verify intercepted email captured Customer TO/CC in liveRecipientsPreview
      const dispatchEmail = capturedEmails.find((e) => e.emailType === 'customer_pickup_dispatch');
      expect(dispatchEmail).toBeTruthy();
      const previewTo = JSON.stringify(dispatchEmail.liveRecipientsPreview || dispatchEmail);
      expect(previewTo.toLowerCase()).toContain(PW_CUST_EMAIL_TO.toLowerCase());

      // --- Item 1 & 2c: Confirm Warehouse Arrival — Pre-fill Customer Name & Email + Timestamp Camera Portal Isolation ---
      await page.waitForTimeout(600);
      const dispatchedRow = page.locator('tr', { hasText: seededRma }).first();
      await expect(dispatchedRow).toBeVisible({ timeout: 10_000 });
      await dispatchedRow.getByRole('button', { name: /Confirm Arrival|Warehouse Arrival|Receive/i }).first().click();
      await page.waitForTimeout(500);

      // Assert editable Customer / Store Name & Emails pre-filled from customer_pickup
      const receiptCustName = page.getByTestId('receipt-customer-name-input');
      await expect(receiptCustName).toBeVisible({ timeout: 10_000 });
      await expect(receiptCustName).toHaveValue(PW_CUST_NAME);
      await expect(page.getByText(PW_CUST_EMAIL_TO).first()).toBeVisible();

      // Test Timestamp Camera Portal Isolation inside Confirm Warehouse Arrival
      const receiptCameraBtn = page.getByRole('button', { name: /Timestamp Camera/i }).first();
      await expect(receiptCameraBtn).toBeVisible();
      await receiptCameraBtn.click();
      const cameraModal = page.getByTestId('camera-capture-modal');
      await expect(cameraModal).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('camera-watermark-hud')).toBeVisible();
      // Click inside camera modal (video/header area, since HUD is pointer-events-none) & verify parent Warehouse Arrival modal stays open!
      await cameraModal.locator('video').first().click({ force: true });
      await page.waitForTimeout(300);
      await expect(cameraModal).toBeVisible();
      await expect(receiptCustName).toBeVisible();
      // Close camera modal cleanly
      await cameraModal.locator('button:has(svg.lucide-x), button:has-text("Close"), button:has-text("Cancel")').first().click();
      await page.waitForTimeout(400);
      await expect(receiptCustName).toBeVisible();

      // Mark All Expected & Submit Warehouse Arrival
      const markAllBtn = page.getByTestId('receipt-mark-all-expected-btn');
      if (await markAllBtn.isVisible().catch(() => false)) {
        await markAllBtn.click();
      }
      await page.getByTestId('confirm-warehouse-receipt-btn').click();
      await expect(page.getByTestId('customer-warehouse-receipt-modal')).toBeHidden({ timeout: 20_000 });

      // --- Item 1b: Also verify Timestamp Camera isolation in Reject Claim modal ---
      const receivedRow = page.locator('tr', { hasText: seededRma }).first();
      await expect(receivedRow.getByRole('button', { name: /Process Resolution/i }).first()).toBeVisible({ timeout: 15_000 });
      await clickRowMenuAction(page, receivedRow, /Reject Claim/i);
      await page.waitForTimeout(500);
      const rejectCameraBtn = page.getByRole('button', { name: /Timestamp Camera/i }).first();
      if (await rejectCameraBtn.isVisible().catch(() => false)) {
        await rejectCameraBtn.click();
        await expect(page.getByTestId('camera-capture-modal')).toBeVisible({ timeout: 10_000 });
        await page.getByTestId('camera-capture-modal').locator('video').first().click({ force: true });
        await page.waitForTimeout(250);
        await expect(page.getByText(/Reject.*Claim/i).first()).toBeVisible();
        await page.getByTestId('camera-capture-modal').locator('button:has(svg.lucide-x), button:has-text("Close"), button:has-text("Cancel")').first().click();
        await page.waitForTimeout(300);
      }
      await closeTopModal(page);

      // --- Item 3 & 5: Simplified Customer Credit Memo Modal + Hidden Link Before Resolution + 3-Col Printable Form ---
      await receivedRow.getByRole('button', { name: /Process Resolution/i }).first().click();
      await page.waitForTimeout(600);

      const wizardOverlay = page.locator('div.fixed.inset-0').last();

      // Item 5a: On unresolved Customer RMA, Link / Forward to Supplier RTV must be hidden
      await expect(wizardOverlay.getByTestId('wizard-link-supplier-rtv-btn')).toHaveCount(0);

      // Select Customer Credit Memo / Return Handover inside the wizard modal
      await wizardOverlay.getByRole('button', { name: /Customer Credit Memo|Credit Memo \/ Return Handover/i }).first().click();
      await page.waitForTimeout(400);

      // Item 3a: Assert Step 2 pre-fills Customer Name & hides Driver/Plate/ID & photo upload inputs
      await expect(wizardOverlay.locator('input[placeholder*="Plate" i]')).toHaveCount(0);
      await expect(wizardOverlay.locator('input[placeholder*="Driver" i]')).toHaveCount(0);
      await expect(wizardOverlay.getByText(/Processed By/i).first()).toBeVisible();

      // Ensure Processed By has a value
      const processedByInput = wizardOverlay.locator('input[placeholder*="Staff" i], input[placeholder*="Full Name" i]').first();
      if (await processedByInput.isVisible().catch(() => false)) {
        const val = await processedByInput.inputValue();
        if (!val.trim()) await processedByInput.fill('Warehouse Head Batch11');
      }

      // Step 1 -> Step 2 (Finalize & Print Customer Form) -> verify Step 2 simplified fields -> Submit ("Confirm & Open Credit Memo Form")
      await wizardOverlay.getByRole('button', { name: /Finalize & Print Customer Form|Finalize/i }).first().click();
      await page.waitForTimeout(600);

      // Item 3a: Assert Step 2 pre-fills Customer Emails & Processed By, and hides Driver/Plate/ID & photo upload inputs
      await expect(wizardOverlay.getByText(PW_CUST_EMAIL_TO).first()).toBeVisible({ timeout: 5_000 });
      await expect(wizardOverlay.locator('input[placeholder*="Plate" i]')).toHaveCount(0);
      await expect(wizardOverlay.locator('input[placeholder*="Driver" i]')).toHaveCount(0);
      await expect(wizardOverlay.locator('input[type="file"]')).toHaveCount(0);
      await expect(wizardOverlay.getByText(/Processed By/i).first()).toBeVisible();

      const confirmCmBtn = wizardOverlay.getByRole('button', { name: /Confirm & Open Credit Memo Form|Confirm & Open/i }).first();
      await expect(confirmCmBtn).toBeVisible({ timeout: 5_000 });
      await confirmCmBtn.click();
      await page.waitForTimeout(2500);

      // Item 3b: If printable Letter form auto-opened on top, verify 3-column signature block & omitted Driver/Plate/ID rows, then close it
      const letterForm = page.locator('#letter-supplier-pickup-form');
      if (await letterForm.isVisible({ timeout: 5_000 }).catch(() => false)) {
        const sigBlock = page.getByTestId('customer-form-signatures').first();
        await expect(sigBlock).toBeVisible({ timeout: 10_000 });
        await expect(sigBlock).toContainText(/FINANCE HEAD/i);
        await expect(sigBlock).toContainText(/WAREHOUSE HEAD/i);
        await expect(sigBlock).toContainText(/CUSTOMER \/ STORE REPRESENTATIVE/i);
        await expect(letterForm).not.toContainText(/Vehicle Plate #/i);
        await closeTopModal(page);
      }

      // Item 5b: On step === 'done', assert wizard-done-link-supplier-rtv-btn appears!
      const doneLinkBtn = page.getByTestId('wizard-done-link-supplier-rtv-btn');
      await expect(doneLinkBtn).toBeVisible({ timeout: 15_000 });

      // --- Item 4 & 5c: Link to Supplier RTV from Done screen -> Same RMA Ref + Badge ---
      await doneLinkBtn.click();
      await page.waitForTimeout(2000);
      await expect(page.getByTestId('wizard-done-already-linked-rtv-badge')).toBeVisible({ timeout: 15_000 });
      await closeTopModal(page);

      // Verify DB has BOTH customer_inbound and supplier_outbound rows sharing exact same rma_number!
      const linkedRows = await fetchRmasByNumber(page, seededRma);
      expect(linkedRows.some((r) => r.rma_type === 'customer_inbound')).toBe(true);
      expect(linkedRows.some((r) => r.rma_type === 'supplier_outbound')).toBe(true);

      // Open Test Mode Sandbox → Supplier RTV and verify linked-customer-rma-badge renders
      await sandboxNav.getByRole('button', { name: /Supplier RTV/i }).first().click();
      await page.waitForTimeout(900);
      const rtvRow = page.locator('tr', { hasText: seededRma }).first();
      await expect(rtvRow).toBeVisible({ timeout: 15_000 });
      await expect(rtvRow.getByTestId('linked-customer-rma-badge')).toBeVisible();

      // --- Item 6: Reset to Pending Removes Supplier RTV Link & Restores Pending ---
      await sandboxNav.getByRole('button', { name: /Customer Returns/i }).first().click();
      await page.waitForTimeout(900);
      const linkedCustRow = page.locator('tr', { hasText: seededRma }).first();
      await expect(linkedCustRow).toBeVisible({ timeout: 15_000 });

      page.once('dialog', (d) => d.accept());
      await clickRowMenuAction(page, linkedCustRow, /Reset to Pending/i);
      await page.waitForTimeout(2500);

      // Verify supplier_outbound row was deleted/unlinked and customer_inbound returned to Pending
      const afterResetRows = await fetchRmasByNumber(page, seededRma);
      expect(afterResetRows.some((r) => r.rma_type === 'supplier_outbound')).toBe(false);
      const custAfterReset = afterResetRows.find((r) => r.rma_type === 'customer_inbound');
      expect(custAfterReset).toBeTruthy();
      expect(custAfterReset.ai_document_metadata?.linked_supplier_rtv).toBeFalsy();
      expect(custAfterReset.ai_document_metadata?.customer_pickup).toBeFalsy();

      expect(pageErrors).toEqual([]);
    } finally {
      if (seededRma) {
        await cleanupTestRecords(page, [seededRma]).catch(() => {});
      }
    }
  });
});
