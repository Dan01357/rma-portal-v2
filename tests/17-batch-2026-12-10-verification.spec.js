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
  seedTestModeRma,
  cleanupTestRecords
} from './helpers/testUtils.js';

const PW_CUSTOMER_A = 'PW Test Store Alpha';
const PW_CUSTOMER_B = 'PW Test Store Beta';
const PW_CUSTOMER_EMAIL = 'pw-cust-alpha@pingconmarketing.com';
const PW_CUSTOMER_CC = 'pw-cust-cc@pingconmarketing.com';

async function fetchRmaByNumber(page, rmaNumber) {
  const { supaUrl, anonKey } = readSupabasePublicEnv();
  return page.evaluate(async ({ url, key, num }) => {
    const supaKey = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
    const token = supaKey ? JSON.parse(localStorage.getItem(supaKey))?.access_token : null;
    if (!url || !key || !token) return null;
    const res = await fetch(`${url}/rest/v1/rma_reports?rma_number=eq.${encodeURIComponent(num)}&select=*`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` }
    });
    const rows = await res.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  }, { url: supaUrl, key: anonKey, num: rmaNumber });
}

async function cleanupTestCustomerDirectory(page, names = []) {
  const { supaUrl, anonKey } = readSupabasePublicEnv();
  await page.evaluate(async ({ url, key, targetNames }) => {
    try {
      const supaKey = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
      const token = supaKey ? JSON.parse(localStorage.getItem(supaKey))?.access_token : null;
      if (!url || !key || !token) return;
      const headers = { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      const lowerSet = new Set(targetNames.map((n) => String(n).toLowerCase()));
      const res = await fetch(`${url}/rest/v1/rma_settings?key=eq.test_customer_directory_store&select=value`, { headers });
      const rows = await res.json();
      const raw = rows?.[0]?.value;
      const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? JSON.parse(raw) : []);
      if (Array.isArray(list)) {
        const filtered = list.filter((c) => !lowerSet.has(String(c?.customer_name || c?.name || '').toLowerCase()));
        await fetch(`${url}/rest/v1/rma_settings?key=eq.test_customer_directory_store`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ value: filtered })
        });
      }
      // Also verify zero @pingcon-test.local in rma_settings
    } catch {}
  }, { url: supaUrl, key: anonKey, targetNames: names }).catch(() => {});
}

async function closeTopModal(page) {
  const overlays = page.locator('div.fixed.inset-0');
  const count = await overlays.count();
  if (count > 0) {
    const top = overlays.nth(count - 1);
    const closeBtn = top.locator('button[aria-label*="Close" i], button[title*="Close" i], button:has-text("Close"), button:has-text("Cancel")').first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
      await page.waitForTimeout(350);
      return;
    }
    // Fallback: click the top-right X icon button in the modal header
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

async function openTestSandboxSubTab(page, labelRegex) {
  const btn = page.locator('main').getByRole('button', { name: labelRegex }).first();
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await btn.click();
  await page.waitForTimeout(800);
}

async function seedCustomerTestRma(page, { storeBranch, quantity = 1, reporterName = 'PW Customer Tester' }) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 35_000 });
  await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({ timeout: 20_000 });

  // Turn Test Mode ON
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
  const storeInput = page.locator('input[placeholder*="Store" i], input[placeholder*="Savemore" i], input[placeholder*="Company" i]').first();
  if (await storeInput.isVisible().catch(() => false)) {
    await storeInput.fill(storeBranch);
  }
  const expiryInput = page.locator('input[type="date"]').first();
  if (await expiryInput.isVisible().catch(() => false)) {
    await expiryInput.fill('2027-02-15');
  }
  await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
    name: 'pw-seed-customer.png',
    mimeType: 'image/png',
    buffer: PNG_BUFFER
  });
  await expect(page.getByText('1/10 photos')).toBeVisible({ timeout: 10_000 });
  await page.locator('input[placeholder="Your Full Name *"]').fill(reporterName);
  await page.locator('input[placeholder="Phone No. or Email *"]').fill('playwright-hub@pingcon.local');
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

test.describe('2026-12-09/10 Pending Queue Verification (#49–#66, UX #56–#60, Ledger #1–#5)', () => {
  test('1. Public Auth Gate, Stream Banner, Mobile Header, Sidebar 6+6 Logs, Customer Directory Isolation, Invites & Settings (#52, UX #58, #60, Ledger #4 & #5)', async ({ browser, page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e));
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log(`[PW CONSOLE ERR]: ${msg.text()}`);
    });
    page.on('response', async (res) => {
      if (res.url().includes('/rest/v1/rma_reports') && res.status() >= 400) {
        const body = await res.text().catch(() => '');
        console.log(`[PW DEBUG] rma_reports ${res.request().method()} ${res.status()}: ${body}`);
      }
    });

    // --- UX #58 Part 1: Unauthenticated `/` hides intake form below GatekeeperPinModal ---
    const anonCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 900 }
    });
    const anonPage = await anonCtx.newPage();
    await anonPage.goto('/', { waitUntil: 'domcontentloaded' });
    await anonPage.waitForTimeout(1500);
    await expect(anonPage.getByRole('button', { name: /Submit Return Report/i })).toHaveCount(0);
    await anonPage.setViewportSize({ width: 390, height: 844 });
    await anonPage.waitForTimeout(500);
    await expect(anonPage.getByRole('button', { name: /Submit Return Report/i })).toHaveCount(0);
    await anonCtx.close();

    // --- UX #58 Part 2: Authenticated `/` Stream-Aware Banner, Missing Barcode single icon, Mobile header ---
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: /Customer RMA Hub/i }).click();
    await page.waitForTimeout(300);
    await expect(page.getByText(/Customer Returns Hub/i).first()).toBeVisible();

    await page.getByRole('button', { name: /Supplier RTV Hub/i }).click();
    await page.waitForTimeout(300);
    await expect(page.getByText(/Supplier Claims \(RTV\)/i).first()).toBeVisible();

    const missingBarcodeBtn = page.getByRole('button', { name: /Missing Barcode/i }).first();
    if (await missingBarcodeBtn.isVisible().catch(() => false)) {
      const btnText = await missingBarcodeBtn.innerText();
      expect(btnText).not.toContain('🏷️');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const qrBtnBox = await page.getByRole('button', { name: /Scan product barcode or printed RMA sticker QR|Scan RMA QR/i }).first().boundingBox();
    expect(qrBtnBox).not.toBeNull();
    expect(qrBtnBox.x + qrBtnBox.width).toBeLessThanOrEqual(395);
    expect(qrBtnBox.y).toBeLessThan(120);

    // --- Admin Sidebar 6 Live + 6 Sandbox Logs & Customer Directory (#60, Ledger #4) ---
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoAdmin(page);

    // Verify Sidebar groups: Customer Hub (3) & Supplier RTV (3) + Customer Directory
    await expect(page.locator('[data-sidebar-item="customer_directory"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /Customer Returns/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Customer Credit Memos/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Customer Replacements/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Supplier Claims \(RTV\)/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Debit Claims Ledger/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Supplier Replacements/i }).first()).toBeVisible();

    // Verify Live Ledgers: No inline Live/Sandbox toggle, Download Excel + Email Report Now present, Zero "Acknowledged"
    for (const navName of [/Customer Credit Memos/i, /Customer Replacements/i, /Debit Claims Ledger/i, /Supplier Replacements/i]) {
      await page.getByRole('button', { name: navName }).first().click();
      await page.waitForTimeout(700);
      await expect(page.getByRole('button', { name: /Download Excel/i }).first()).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole('button', { name: /Email Report Now/i }).first()).toBeVisible({ timeout: 10_000 });
      // No "Acknowledged" option in any status select
      const ackCount = await page.locator('select option', { hasText: /Acknowledged/i }).count();
      expect(ackCount).toBe(0);
    }

    // --- Ledger #1: Supplier Debit Claim Template Guard (`forceStream`) & Exact Reference Label ---
    await page.getByRole('button', { name: /Debit Claims Ledger/i }).first().click();
    await page.waitForTimeout(800);
    const debitPrintBtn = page.getByRole('button', { name: /Print Form|Print/i }).first();
    if (await debitPrintBtn.isVisible().catch(() => false)) {
      await debitPrintBtn.click();
      await page.waitForTimeout(800);
      await expect(page.getByText(/SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/Credit Memo #:/i).first()).toBeVisible();
      await expect(page.getByText(/CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM/i)).toHaveCount(0);
      await closeTopModal(page);
    }

    // --- #60: Customer Directory Live vs. Test Mode Isolation ---
    await navigateAdminSidebar(page, 'customer_directory');
    await expect(page.getByTestId('customer-dir-scope-live')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('customer-dir-scope-test')).toBeVisible();

    // Switch to Test Mode & save PW_CUSTOMER_A
    await page.getByTestId('customer-dir-scope-test').click();
    await page.getByText(/Loading customer directory/i).waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => {});
    await page.getByTestId('customer-dir-add-btn').click();
    await page.waitForTimeout(300);
    const dirForm = page.getByTestId('customer-dir-form');
    await expect(dirForm).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('customer-dir-name-input').fill(PW_CUSTOMER_A);
    await page.getByTestId('customer-dir-address-input').fill('123 PW Alpha Ave, Quezon City');
    await page.getByTestId('customer-dir-contact-person-input').fill('Juan Dela Cruz');
    await page.getByTestId('customer-dir-contact-phone-input').fill('09171234567');
    // Add To & CC email via EmailChipInput inside dirForm
    const emailInputs = dirForm.locator('input[type="email"], input[placeholder*="email" i]');
    const emailCount = await emailInputs.count();
    if (emailCount >= 1) {
      await emailInputs.nth(0).fill(PW_CUSTOMER_EMAIL);
      await emailInputs.nth(0).press('Enter');
    }
    if (emailCount >= 2) {
      await emailInputs.nth(1).fill(PW_CUSTOMER_CC);
      await emailInputs.nth(1).press('Enter');
    }
    await page.getByTestId('customer-dir-save-btn').click();
    await expect(dirForm).toBeHidden({ timeout: 25_000 });
    await expect(page.getByText(PW_CUSTOMER_A).first()).toBeVisible({ timeout: 10_000 });

    // Switch back to Live Mode -> assert test customer NOT visible & test entry blocked
    await page.getByTestId('customer-dir-scope-live').click();
    await page.waitForTimeout(600);
    await expect(page.getByText(PW_CUSTOMER_A)).toHaveCount(0);

    await page.getByTestId('customer-dir-add-btn').click();
    await page.waitForTimeout(300);
    await page.getByTestId('customer-dir-name-input').fill('PW Test Blocked Live');
    await page.getByTestId('customer-dir-save-btn').click();
    await page.waitForTimeout(500);
    // Should be blocked (toast or inline error, and NOT added to Live list)
    await expect(page.getByText(/test|blocked|placeholder|Sandbox/i).first()).toBeVisible({ timeout: 5_000 });
    const cancelBtn = dirForm.getByRole('button', { name: /Cancel/i }).first();
    if (await cancelBtn.isVisible().catch(() => false)) await cancelBtn.click();

    // --- #52 & #55: Customer & RMA Invites EmailChipInput across 3 tabs + Mobile stacking ---
    await navigateAdminSidebar(page, 'rma_invites');
    await page.waitForTimeout(700);
    await expect(page.getByTestId('invite-customer-emails')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Supplier RTV Invite/i }).first().click();
    await page.waitForTimeout(300);
    await expect(page.getByTestId('invite-supplier-emails')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /RMA Details Editor/i }).first().click();
    await page.waitForTimeout(300);
    await expect(page.getByTestId('invite-rma-editor-emails')).toBeVisible({ timeout: 10_000 });

    // Mobile stacking check for Invites
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const invScrollW = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(invScrollW).toBeLessThanOrEqual(410);
    await page.setViewportSize({ width: 1440, height: 900 });

    // --- Ledger #5: Settings -> Email Recipients & Schedules (4 Ledger Profiles, Default-Disabled) ---
    await navigateAdminSidebar(page, 'settings');
    await openSettingsSubTab(page, 'Email');
    await page.waitForTimeout(600);
    const bodyTextEmail = await page.locator('body').innerText();
    expect(bodyTextEmail).toMatch(/Credit Memo/i);
    expect(bodyTextEmail).toMatch(/Debit Claim/i);

    await openSettingsSubTab(page, 'Schedules');
    await page.waitForTimeout(700);
    const ledgerCard = page.getByTestId('ledger-reports-schedule-card');
    await expect(ledgerCard).toBeVisible({ timeout: 10_000 });
    const ledgerCheckboxes = ledgerCard.locator('input[type="checkbox"]');
    const cbCount = await ledgerCheckboxes.count();
    expect(cbCount).toBeGreaterThanOrEqual(4);
    // Verify Send Now / Send Test buttons exist in ledger schedule card
    await expect(ledgerCard.getByRole('button', { name: /Send/i }).first()).toBeVisible();

    // --- Ledger #4: Test Mode Sandbox 6 Separated Views ---
    await navigateAdminSidebar(page, 'sandbox');
    await page.waitForTimeout(900);
    for (const subTab of [
      /Customer Returns/i,
      /Customer Credit Memos/i,
      /Customer Replacements/i,
      /Supplier RTV/i,
      /Sandbox Debit Claims|Debit Claims/i,
      /Sandbox Supplier Replacements|Supplier Replacements/i
    ]) {
      await expect(page.locator('main').getByRole('button', { name: subTab }).first()).toBeVisible({ timeout: 10_000 });
    }

    expect(pageErrors, `Unexpected pageerrors: ${pageErrors.map((e) => e.message).join('; ')}`).toHaveLength(0);
  });

  test('2. Full Customer Hub End-to-End Lifecycle in Test Mode Sandbox (#49–#59, #61–#66, UX #56–#60, Ledger #2 & #3)', async ({ page }) => {
    test.setTimeout(180_000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e));
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log(`[PW CONSOLE ERR]: ${msg.text()}`);
    });
    page.on('response', async (res) => {
      if (res.url().includes('/rest/v1/rma_reports') && res.status() >= 400) {
        const body = await res.text().catch(() => '');
        console.log(`[PW DEBUG] rma_reports ${res.request().method()} ${res.status()}: ${body}`);
      }
    });

    const capturedEmails = await interceptAndCaptureEmails(page);
    const capturedUploads = [];
    await page.route('**/pw-mock-photo-*.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_BUFFER }));
    await page.route('**/api/upload-photo**', async (route) => {
      const req = route.request();
      if (req.method() === 'POST' && !req.url().includes('inspect-paperwork')) {
        let jsonBody = null;
        try { jsonBody = req.postDataJSON(); } catch {}
        capturedUploads.push({ url: req.url(), body: jsonBody });
        const idx = capturedUploads.length;
        const localUrl = `https://localhost:5173/pw-mock-photo-${idx}.png`;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            url: localUrl,
            previewUrl: localUrl,
            rmaFolderId: 'pw_mock_folder_id',
            fileId: `pw_mock_photo_${idx}`
          })
        });
      }
      return route.continue();
    });

    const createdRmas = [];
    const createdCms = [];

    try {
      // Seed 2 Customer Hub Test RMAs (RMA 1 & RMA 2)
      const rma1 = await seedCustomerTestRma(page, {
        storeBranch: PW_CUSTOMER_A,
        quantity: 2,
        reporterName: 'PW Customer Tester 1'
      });
      createdRmas.push(rma1);

      const rma2 = await seedCustomerTestRma(page, {
        storeBranch: PW_CUSTOMER_B,
        quantity: 1,
        reporterName: 'PW Customer Tester 2'
      });
      createdRmas.push(rma2);

      // --- #56: Assert Customer Hub intake saved supplier_name: null ---
      const rma1RowDb = await fetchRmaByNumber(page, rma1);
      expect(rma1RowDb).not.toBeNull();
      expect(rma1RowDb.rma_type).toBe('customer_inbound');
      expect(rma1RowDb.supplier_name).toBeNull();

      // Open Admin -> Test Mode Sandbox -> Customer Returns
      await gotoAdmin(page);
      await navigateAdminSidebar(page, 'sandbox');
      await page.waitForTimeout(1000);
      await openTestSandboxSubTab(page, /Customer Returns/i);

      // --- #49, #54, #65, UX #60: Stage-driven table, single badge, zero 10-day countdown, zero duplicate CM buttons ---
      await expect(page.getByText(/10-Day SLA/i)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Consolidated CM|\+ Credit Memo|Issue Credit Memo/i })).toHaveCount(0);
      const filterDropdownText = await page.locator('select').filter({ hasText: /All Stages/i }).first().innerText().catch(() => '');
      expect(filterDropdownText).toMatch(/All Stages/i);

      const row1 = page.locator('tr', { hasText: rma1 }).first();
      const row2 = page.locator('tr', { hasText: rma2 }).first();
      await expect(row1).toBeVisible({ timeout: 15_000 });
      await expect(row2).toBeVisible({ timeout: 15_000 });

      // Stage 1: Pending Pickup -> primary action is Dispatch Pickup
      await expect(row1.getByText(/Pending Pickup/i).first()).toBeVisible();
      await expect(row1.getByRole('button', { name: /Dispatch Pickup/i })).toBeVisible();
      await expect(row1.getByRole('button', { name: /Process Resolution/i })).toHaveCount(0);

      // --- #66 & UX #59: QuickRMAActionModal on Pending Pickup Customer Hub RMA ---
      await clickRowMenuAction(page, row1, /Details|Quick Action|Edit Details/i);
      await page.waitForTimeout(700);
      // Zero 10-day timeline, has customer-hub-lifecycle-strip
      await expect(page.getByTestId('customer-hub-lifecycle-strip')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/4-Step & 10-Day Pickup Timeline/i)).toHaveCount(0);
      // No "Debit Claim Form" or "Open 4-Choice"
      await expect(page.getByRole('button', { name: /Debit Claim Form|Open 4-Choice/i })).toHaveCount(0);
      // Stream Switcher tucked behind collapsed Advanced / Danger Zone
      await expect(page.getByText(/Advanced \/ Danger Zone/i).first()).toBeVisible();
      await page.getByText(/Advanced \/ Danger Zone/i).first().click();
      await page.waitForTimeout(300);
      await expect(page.getByText(/Reset Customer Return Workflow to Pending/i).first()).toBeVisible();
      // Edit Customer & Email opens Customer Directory-backed modal (zero Supplier Directory / 10-day SLA)
      const editCustBtn = page.getByRole('button', { name: /Edit Customer & Email|\+ Set Customer & Email/i }).first();
      if (await editCustBtn.isVisible().catch(() => false)) {
        await editCustBtn.click();
        await page.waitForTimeout(500);
        await expect(page.getByTestId('followup-customer-name-input')).toBeVisible({ timeout: 10_000 });
        await expect(page.getByText(/10-Calendar-Day/i)).toHaveCount(0);
        await closeTopModal(page);
      }
      await closeTopModal(page);

      // --- #59, #61, #62, #63, UX #60: Dispatch Pickup Team Modal ---
      await row1.getByRole('button', { name: /Dispatch Pickup/i }).click();
      await page.waitForTimeout(700);
      await expect(page.getByTestId('dispatch-items-table')).toBeVisible({ timeout: 10_000 });

      // Valid ID Type is native <select> & Vehicle Plate placeholder is lowercase e.g. NBC-1234
      const plateInput = page.locator('input[placeholder*="e.g. NBC-1234"]').first();
      await expect(plateInput).toBeVisible();
      await plateInput.fill('NBC-1234');

      // Destination selector auto-fill from Customer Directory (PW_CUSTOMER_A)
      const destInput = page.getByTestId('dispatch-destination-name-input');
      await destInput.click();
      await destInput.fill('PW Test Store');
      await page.waitForTimeout(400);
      const destDropdown = page.getByTestId('dispatch-destination-dropdown');
      if (await destDropdown.isVisible().catch(() => false)) {
        await destDropdown.getByText(PW_CUSTOMER_A).first().click();
        await page.waitForTimeout(400);
        await expect(page.getByTestId('dispatch-destination-address-input')).toHaveValue(/123 PW Alpha/i);
      } else {
        await destInput.fill(PW_CUSTOMER_A);
        await page.getByTestId('dispatch-destination-address-input').fill('123 PW Alpha Ave, Quezon City');
      }

      // Fill driver name
      const driverInput = page.locator('input[placeholder*="Driver" i], input[placeholder*="Juan" i]').first();
      if (await driverInput.isVisible().catch(() => false)) {
        await driverInput.fill('Driver Pedro');
      }

      // #62: Upload photo -> assert base64 fileData JSON body & thumbnail renders + Timestamp Camera modal opens
      const uploadCountBefore = capturedUploads.length;
      await page.getByTestId('dispatch-upload-input-driver_license_front').setInputFiles({
        name: 'driver-id.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.waitForTimeout(900);
      expect(capturedUploads.length).toBeGreaterThan(uploadCountBefore);
      const lastUpload = capturedUploads[capturedUploads.length - 1];
      expect(lastUpload.body?.fileData).toMatch(/^data:image\//);
      await expect(page.getByText(/Base64 fileData is required/i)).toHaveCount(0);

      // Timestamp Camera opens cleanly
      const camBtn = page.getByTestId('dispatch-camera-btn-driver_handover');
      await expect(camBtn).toBeVisible();
      await camBtn.click();
      await page.waitForTimeout(500);
      await expect(page.getByTestId('camera-capture-modal')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('camera-watermark-hud')).toBeVisible();
      await page.getByTestId('camera-capture-modal').getByRole('button', { name: /Close|Cancel/i }).first().click().catch(async () => {
        await page.keyboard.press('Escape');
      });
      await page.waitForTimeout(400);

      // Submit Dispatch Pickup Team & verify #59 + #63 email payload
      const emailCountBeforeDispatch = capturedEmails.length;
      await page.getByRole('button', { name: /Dispatch Pickup Team & Send Email/i }).click();
      await expect
        .poll(
          () => capturedEmails.slice(emailCountBeforeDispatch).find((e) => e?.emailType === 'customer_pickup_dispatch'),
          { timeout: 25_000 }
        )
        .toBeTruthy();

      const dispatchEmail = capturedEmails.slice(emailCountBeforeDispatch).find((e) => e?.emailType === 'customer_pickup_dispatch');
      expect(dispatchEmail).toBeTruthy();
      expect(dispatchEmail.isTestModeExplicitRecipients).toBe(true);
      expect(dispatchEmail.html).toContain('#1e3a8a');
      expect(dispatchEmail.html).toContain('Being Picked Up');
      expect(dispatchEmail.html).toContain('Pickup Destination (Company / Store):');
      expect(dispatchEmail.html).toMatch(/Dispatched Driver (&|&amp;) Vehicle Details/);
      expect(dispatchEmail.html).toContain('Itemized Return Breakdown');
      expect(dispatchEmail.html).not.toContain('10-Calendar-Day');
      expect(dispatchEmail.html).not.toContain('Debit Claim');
      expect(Array.isArray(dispatchEmail.attachments) ? dispatchEmail.attachments.some((a) => String(a?.filename || '').endsWith('.pdf')) : false).toBe(false);

      // --- Stage 2: Being Picked Up -> Confirm Arrival (Incomplete Gate + Mark All Expected) (#49, #55, UX #60) ---
      await expect(row1.getByText(/Being Picked Up/i).first()).toBeVisible({ timeout: 25_000 });
      await row1.getByRole('button', { name: /Confirm (Warehouse )?Arrival/i }).click();
      await page.waitForTimeout(700);

      // Enter short received qty (1 of 2) -> button turns amber "Save Incomplete Arrival & Send Email"
      // and Advanced / Admin Override disclosure renders collapsed by default
      const qtyInput = page.locator('input[type="number"]').first();
      await qtyInput.fill('1');
      await page.waitForTimeout(300);
      await expect(page.getByTestId('receipt-admin-override-toggle')).toBeVisible();
      await expect(page.getByTestId('receipt-admin-override-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('button', { name: /Save Incomplete Arrival/i })).toBeVisible();

      // Click Mark All Expected -> fills expected qty (2)
      await page.getByTestId('receipt-mark-all-expected-btn').click();
      await page.waitForTimeout(300);
      await expect(qtyInput).toHaveValue('2');

      // Submit Complete Arrival (inside the Warehouse Receipt modal)
      await page.getByTestId('confirm-warehouse-receipt-btn').click();
      await page.waitForTimeout(1500);

      // --- Stage 3: Complete Received -> Process Resolution (#57, #64, #65, UX #56, #57, Ledger #2) ---
      await expect(row1.getByText(/Complete Received/i).first()).toBeVisible({ timeout: 25_000 });
      await row1.getByRole('button', { name: /Process Resolution/i }).click();
      await page.waitForTimeout(800);

      const wizardModal = page.locator('div.fixed.inset-0').last();
      // #57: Zero 10-Day Countdown inside SimpleSupplierRtvWizardModal
      await expect(wizardModal.getByText(/10-Calendar-Day Pickup Timeline/i)).toHaveCount(0);
      // UX #56: Bundling card says "to This Resolution", not "to This Pickup"
      await expect(wizardModal.getByText(/Add \/ Bundle Another RMA to This Pickup/i)).toHaveCount(0);

      // Select Customer Credit Memo / Return Handover
      await wizardModal.getByRole('button', { name: /Customer Credit Memo/i }).first().click();
      await page.waitForTimeout(400);
      // UX #56: Zero "Waiting for Driver" or "Driver Is Here"
      await expect(wizardModal.getByText(/Waiting for Driver|Driver Is Here/i)).toHaveCount(0);
      await expect(wizardModal.getByRole('button', { name: /Finalize & Print Customer Form/i })).toBeVisible();

      // Enter Unit Price so Non-VAT / 12% VAT breakdown is non-zero
      const unitPriceInput = wizardModal.locator('input[placeholder*="0.00"], input[type="number"]').last();
      if (await unitPriceInput.isVisible().catch(() => false)) {
        const curVal = await unitPriceInput.inputValue();
        if (!curVal || Number(curVal) === 0) {
          await unitPriceInput.fill('112');
        }
      }

      const emailCountBeforeRes = capturedEmails.length;
      await wizardModal.getByRole('button', { name: /Finalize & Print Customer Form/i }).click();
      await page.waitForTimeout(500);
      // Step 2 of 2: Click final confirm button WITHOUT filling Driver Name or Truck Plate (#65)
      const step2ConfirmBtn = wizardModal.getByRole('button', {
        name: /Mark PICKED UP & Print Letter Form|Save Updates & Open Letter Form|Complete Resolution/i
      }).first();
      await expect(step2ConfirmBtn).toBeVisible({ timeout: 10_000 });
      await step2ConfirmBtn.click();
      await page.waitForTimeout(2500);

      // #57: Verify Customer Resolution Email payload
      const resEmail = capturedEmails.slice(emailCountBeforeRes).find((e) =>
        String(e?.subject || '').includes('Customer Return - Credit Memo')
      );
      if (resEmail) {
        expect(resEmail.subject).toMatch(/^\[TEST\] \[Customer Return - Credit Memo/i);
        expect(resEmail.html).not.toContain('10-Calendar-Day Pickup Timeline');
        expect(resEmail.html).not.toContain('Driver Picked Up - Debit Claim');
      }

      // --- #64, UX #57, Ledger #2: Unified Dual-Copy Letter Credit Memo Form ---
      await expect(page.getByText(/CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM/i).first()).toBeVisible({ timeout: 12_000 });
      await expect(page.getByText(/COPY 1 OF 2 — OUR COMPANY COPY/i).first()).toBeVisible();
      await expect(page.getByText(/COPY 2 OF 2 — CUSTOMER COPY/i).first()).toBeVisible();
      await expect(page.getByText(/Non-VAT Base/i).first()).toBeVisible();
      await expect(page.getByText(/12% VAT/i).first()).toBeVisible();
      await expect(page.getByText(/SUPPLIER DEBIT CLAIM/i)).toHaveCount(0);

      // 3-column signature block: Finance Head = Analiza B. Benoza, zero "N/A", zero "(Customer Signature)"
      const sigBlock = page.getByTestId('customer-form-signatures').first();
      await expect(sigBlock).toBeVisible();
      const sigText = await sigBlock.innerText();
      expect(sigText).toContain('FINANCE HEAD');
      expect(sigText).toContain('ACCOUNT EXECUTIVE');
      expect(sigText).toContain('RECEIVED & ACKNOWLEDGED');
      expect(sigText).not.toContain('N/A');
      expect(sigText).not.toContain('(Customer Signature)');

      // Toggle Combined 1-Page (Cut at 50%) vs Separated Full Pages
      const combinedBtn = page.getByRole('button', { name: /Combined 1-Page/i }).first();
      if (await combinedBtn.isVisible().catch(() => false)) {
        await combinedBtn.click();
        await page.waitForTimeout(300);
        await expect(page.getByText(/1 Sheet|Cut 50%/i).first()).toBeVisible();
      }

      // Grab CM-TEST-... ref number if rendered for cleanup
      const formText = await page.locator('body').innerText();
      const cmMatch = formText.match(/CM-TEST-[A-Z0-9-]+/);
      if (cmMatch) createdCms.push(cmMatch[0]);

      // Close both the Letter Form modal and the underlying Wizard Done modal
      for (let i = 0; i < 3; i += 1) {
        if ((await page.locator('div.fixed.inset-0').count()) === 0) break;
        await closeTopModal(page);
      }

      // --- Ledger #3: Sandbox Customer Credit Memos -> 3-Status Lifecycle + Multi-Chip Deduction SI #(s) ---
      await openTestSandboxSubTab(page, /Customer Credit Memos/i);
      await page.waitForTimeout(900);
      const cmRow = page.locator('tr', { hasText: rma1 }).first();
      await expect(cmRow).toBeVisible({ timeout: 12_000 });
      // Click status pill or Update Status
      const statusBtn = cmRow.getByRole('button', { name: /Generated|Settled|Cancelled|Update Status/i }).first();
      await statusBtn.click();
      await page.waitForTimeout(500);
      const statusModal = page.locator('div.fixed.inset-0').last();
      // Zero "Acknowledged" in modal
      await expect(statusModal.getByText(/Acknowledged/i)).toHaveCount(0);
      await statusModal.getByRole('button', { name: /Settled/i }).first().click();
      await page.waitForTimeout(200);
      const siInput = statusModal.locator('input[placeholder*="SI-" i], input[placeholder*="Deduction" i], input[type="text"]').first();
      if (await siInput.isVisible().catch(() => false)) {
        await siInput.fill('SI-2026-0412, SI-2026-0415');
        await siInput.press('Enter');
        await page.waitForTimeout(200);
      }
      await statusModal.getByRole('button', { name: /Save Status|Save Changes|Update/i }).first().click();
      await page.waitForTimeout(1000);
      await expect(cmRow.getByText(/Settled/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(cmRow.getByText(/SI-2026-0412/i).first()).toBeVisible();

      // --- #53: Reset to Pending Full Metadata Cleanup ---
      await openTestSandboxSubTab(page, /Customer Returns/i);
      await page.waitForTimeout(800);
      const row1Again = page.locator('tr', { hasText: rma1 }).first();
      await clickRowMenuAction(page, row1Again, /Reset to Pending/i);
      await page.waitForTimeout(500);
      const confirmResetBtn = page.getByRole('button', { name: /Confirm|Reset/i }).last();
      if (await confirmResetBtn.isVisible().catch(() => false)) {
        await confirmResetBtn.click();
      }
      await page.waitForTimeout(1200);
      await expect(row1Again.getByText(/Pending Pickup/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(row1Again.getByRole('button', { name: /Dispatch Pickup/i })).toBeVisible();

      // --- #59: Verify zero @pingcon-test.local leaks in rma_settings ---
      const { supaUrl, anonKey } = readSupabasePublicEnv();
      const leakCount = await page.evaluate(async ({ url, key }) => {
        const supaKey = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
        const token = supaKey ? JSON.parse(localStorage.getItem(supaKey))?.access_token : null;
        if (!url || !key || !token) return -1;
        const res = await fetch(`${url}/rest/v1/rma_settings?select=key,value`, {
          headers: { apikey: key, Authorization: `Bearer ${token}` }
        });
        const rows = await res.json();
        return Array.isArray(rows)
          ? rows.filter((r) => JSON.stringify(r?.value || '').includes('@pingcon-test.local')).length
          : -1;
      }, { url: supaUrl, key: anonKey });
      expect(leakCount).toBe(0);

      expect(pageErrors, `Unexpected pageerrors: ${pageErrors.map((e) => e.message).join('; ')}`).toHaveLength(0);
    } finally {
      await cleanupTestRecords(page, {
        rmaNumbers: [
          ...createdRmas,
          'RMA-TEST-2026-00001-DVWSF',
          'RMA-TEST-2026-00001-TPCH6',
          'RMA-TEST-2026-00001-FZDG9'
        ],
        creditMemoNumbers: createdCms
      });
      await cleanupTestCustomerDirectory(page, [PW_CUSTOMER_A, PW_CUSTOMER_B]);
    }
  });
});
