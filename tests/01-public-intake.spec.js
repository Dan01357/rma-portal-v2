import { test, expect } from '@playwright/test';
import {
  PNG_BUFFER,
  VERIFIED_BARCODE,
  attachStrictGuards,
  installPrintStubs,
  interceptAndCaptureEmails,
  mockPhotoUploadSuccess,
  isoDateDaysOffset,
  setPublicPortalTestMode,
  gotoAdmin,
  navigateAdminSidebar,
  clickRowMenuAction,
  cleanupTestRecords
} from './helpers/testUtils.js';

test.describe('Suite 01: Public Intake, Gatekeeper Lock, Identity Verification, Paperwork AI & Sticker Studio', () => {
  test('Gatekeeper lock states (missing/invalid/expired/revoked), Google identity mismatch, valid token unlock + live countdown + realtime revoke & /admin OTP flow', async ({
    browser
  }) => {
    test.setTimeout(120_000);
    const cleanContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      storageState: { cookies: [], origins: [] }
    });
    await installPrintStubs(cleanContext);
    const page = await cleanContext.newPage();
    const guard = attachStrictGuards(page);

    try {
      // 1. Public root & /intake without invite token show Protected Portal Gatekeeper lock and zero admin controls
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Protected Portal')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Authorization Required')).toBeVisible();
      await expect(page.getByRole('button', { name: /Admin Portal/i })).toBeHidden();

      await page.goto('/intake', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Authorization Required')).toBeVisible({ timeout: 15_000 });

      // 2. Invalid invite token -> "Authorization Unavailable"
      await page.goto('/intake?token=PW-INVALID-TOKEN-000', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Authorization Unavailable')).toBeVisible({ timeout: 25_000 });

      // 3. Revoked invite token -> "403 Forbidden — Authorization Revoked"
      let inviteState = 'revoked';
      const activeExpiry = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      await page.route('**/rest/v1/rma_invites**', async (route) => {
        const req = route.request();
        if (req.method() === 'GET') {
          const url = req.url();
          if (url.includes('PW-TEST-TOKEN')) {
            const row = {
              id: '00000000-0000-4000-8000-000000009001',
              token: 'PW-TEST-TOKEN',
              authorized_email: 'pw-authorized@pingcon.local',
              entity_name: 'Playwright Partner Store',
              store_branch: 'Playwright Partner Store',
              stream_type: 'customer_inbound',
              is_test: true,
              status: inviteState === 'revoked' ? 'revoked' : 'active',
              expires_at:
                inviteState === 'expired'
                  ? new Date(Date.now() - 60 * 1000).toISOString()
                  : activeExpiry
            };
            const acceptHdr = String(req.headers()['accept'] || '');
            const isObj = acceptHdr.includes('application/vnd.pgrst.object+json');
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isObj ? row : [row])
            });
          }
        }
        return route.continue();
      });

      await page.goto('/intake?token=PW-TEST-TOKEN', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('403 Forbidden — Authorization Revoked')).toBeVisible({
        timeout: 15_000
      });
      await expect(page.getByText('Authorization Revoked', { exact: true })).toBeVisible();

      // 4. Expired invite token -> "Authorization Expired"
      inviteState = 'expired';
      await page.goto('/intake?token=PW-TEST-TOKEN', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Authorization Expired')).toBeVisible({ timeout: 15_000 });

      // 5. Cross-account Google Identity Mismatch -> "403 Forbidden — Identity Mismatch" + "Switch Google Account"
      const buildMockJwt = (emailAddr) => {
        const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
        const pay = Buffer.from(
          JSON.stringify({
            sub: '00000000-0000-4000-8000-000000000001',
            email: emailAddr,
            exp: Math.floor(Date.now() / 1000) + 3600,
            user_metadata: { full_name: 'PW Tester' }
          })
        ).toString('base64url');
        return `${hdr}.${pay}.pwsig`;
      };

      inviteState = 'active';
      let mockGoogleUserEmail = 'wrong-account@gmail.com';
      await page.route('**/auth/v1/user**', async (route) => {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '00000000-0000-4000-8000-000000000001',
            email: mockGoogleUserEmail,
            user_metadata: { full_name: 'PW Tester' }
          })
        });
      });
      await page.route('**/auth/v1/token**', async (route) => {
        const jwt = buildMockJwt(mockGoogleUserEmail);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            access_token: jwt,
            token_type: 'bearer',
            expires_in: 3600,
            refresh_token: 'pw_ref',
            user: { id: '00000000-0000-4000-8000-000000000001', email: mockGoogleUserEmail }
          })
        });
      });
      await page.route('**/auth/v1/logout**', async (route) => {
        return route.fulfill({ status: 204, body: '' });
      });

      await page.goto('about:blank');
      await page.goto(
        `/intake?token=PW-TEST-TOKEN#access_token=${buildMockJwt('wrong-account@gmail.com')}&refresh_token=pw_ref&expires_in=3600`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(page.getByText('403 Forbidden — Identity Mismatch')).toBeVisible({
        timeout: 15_000
      });
      await expect(page.getByRole('button', { name: /Switch Google Account/i })).toBeVisible();

      // 6. Matching verified Google identity unlocks portal with readOnly Reporter Contact + live countdown + realtime revoke
      mockGoogleUserEmail = 'pw-authorized@pingcon.local';
      await page.goto('about:blank');
      await page.goto(
        `/intake?token=PW-TEST-TOKEN#access_token=${buildMockJwt('pw-authorized@pingcon.local')}&refresh_token=pw_ref&expires_in=3600`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({
        timeout: 15_000
      });
      await expect(page.getByText(/Link expires in:/i).first()).toBeVisible({ timeout: 10_000 });

      const contactInput = page.locator('input[placeholder="Phone No. or Email *"]');
      await expect(contactInput).toHaveValue('pw-authorized@pingcon.local');
      await expect(contactInput).toHaveAttribute('readonly', '');
      // Strictly hidden for external invited customers for security
      await expect(page.locator('[data-email-recipients-editor="new_rma"]')).toHaveCount(0);

      // Simulate realtime admin revocation while external session is active
      inviteState = 'revoked';
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.getByText('403 Forbidden — Authorization Revoked')).toBeVisible({
        timeout: 15_000
      });

      // 7. Visiting /admin without session opens AdminLoginModal OTP form: rejects personal email & handles company OTP
      await page.unroute('**/rest/v1/rma_invites**');
      await page.unroute('**/auth/v1/user**');
      await page.route('**/auth/v1/otp**', async (route) => {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({})
        });
      });

      await page.goto('/admin', { waitUntil: 'domcontentloaded' });
      const sendOtpBtn = page.getByRole('button', { name: /Send OTP Verification Code/i });
      await expect(sendOtpBtn).toBeVisible({ timeout: 15_000 });
      const emailField = page.locator('input[type="email"]').first();
      await emailField.fill('unauthorized@gmail.com');
      await sendOtpBtn.click();
      await expect(
        page.getByText(/company email|restricted|keysys|pingcon|a2z2go/i).first()
      ).toBeVisible({ timeout: 8_000 });

      // Valid company email dispatches mocked OTP cleanly & shows Change Email + Resend Code controls
      await emailField.fill('finance2@keysysincorporated.com');
      await sendOtpBtn.click();
      await expect(page.getByRole('button', { name: /Change Email/i })).toBeVisible({
        timeout: 10_000
      });
      await expect(page.getByText(/Resend Code/i)).toBeVisible();
      await page.getByRole('button', { name: /Change Email/i }).click();
      await expect(sendOtpBtn).toBeVisible();

      guard.assertClean('unauthenticated gatekeeper, identity lock & admin OTP check');
    } finally {
      guard.detach();
      await cleanContext.close();
    }
  });

  test('authenticated Super Admin public intake: themes, Section 1-4 validation, AI paperwork rejection/auto-fill/cancel, unknown QR, catalog supplier preservation & QR studio resize/print', async ({
    page,
    context
  }) => {
    test.setTimeout(150_000);
    await installPrintStubs(context);
    const guard = attachStrictGuards(page);
    await interceptAndCaptureEmails(page);
    await mockPhotoUploadSuccess(page);
    let createdRmaNumber = null;

    // Mock Gemini Paperwork AI inspection deterministically for both Invalid Rejection & Valid Auto-Fill
    let mockPaperworkMode = 'invalid';
    await page.route('**/api/**/*inspect-paperwork**', async (route) => {
      if (mockPaperworkMode === 'slow_valid') {
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (mockPaperworkMode === 'invalid') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            is_valid_document: false,
            rejection_reason: 'Image appears to be blank/non-commercial paperwork.'
          })
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          is_valid_document: true,
          document_type: 'Sales Invoice / Delivery Receipt',
          confidence: 0.97,
          si_number: 'SI-2026-8841',
          dr_number: 'DR-2026-4410',
          po_number: 'PO-2026-7721',
          invoice_dr_number: 'DR-2026-4410',
          store_branch: 'Robinsons Easymart Branch 12'
        })
      });
    });

    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({
        timeout: 20_000
      });

      // 1. Light/Dark Theme toggle
      const themeToggleBtn = page.locator('button[aria-label="Toggle Theme"]').first();
      await expect(themeToggleBtn).toBeVisible();
      await themeToggleBtn.click();
      await themeToggleBtn.click();

      // 2. Test Mode Switch on Super Admin panel (Live vs Test)
      await setPublicPortalTestMode(page, false);

      // Customer Inbound vs Supplier RTV expiration & Section 3 labels in LIVE Mode
      await page.getByRole('button', { name: /Customer RMA Hub/i }).click();
      await expect(page.getByText('3. Company / Store Name (Optional)')).toBeVisible();
      await expect(page.locator('#intake-item-supplier-input')).toHaveCount(0);
      await expect(page.locator('#intake-supplier-input')).toHaveCount(0);
      const expiryInput = page.locator('input[type="date"]').first();
      await expect(expiryInput).not.toHaveAttribute('required', /.*/);
      await expect(page.getByText('Optional', { exact: true }).first()).toBeVisible();

      await page.getByRole('button', { name: /Supplier RTV Hub/i }).click();
      await expect(page.locator('#intake-supplier-input')).toHaveCount(0);
      await expect(page.locator('#intake-company-input')).toHaveCount(0);
      await expect(page.locator('#intake-item-supplier-input')).toBeVisible();
      await expect(page.getByText(/Supplier Name \(Optional\)/i).first()).toBeVisible();
      await expect(page.getByText(/3\. Reporter Information/i)).toBeVisible();
      await expect(expiryInput).toHaveAttribute('required', '');
      await expect(page.getByText('Required *', { exact: true }).first()).toBeVisible();

      // Switch to Test Mode & verify mgan@pingconmarketing.com + strict Required * expiration
      await setPublicPortalTestMode(page, true);
      await expect(page.getByText(/mgan@pingconmarketing\.com/).first()).toBeVisible();
      await expect(page.locator('#intake-item-supplier-input')).toBeVisible();
      await expect(expiryInput).toHaveAttribute('required', '');

      // 3. ScannerModal: Camera fallback, Unknown RMA QR warning banner, & Close
      await page.getByRole('button', { name: /Scan Product Barcode or RMA Sticker QR/i }).click();
      await expect(page.getByText('Product & RMA QR Scanner')).toBeVisible();
      await page.waitForTimeout(300);
      await page.locator('input[aria-label="Manual QR or barcode input"]').fill('PINGCON-RMA:TEST:RMA-TEST-0000-NONE');
      await page.getByRole('button', { name: /^Process$/i }).click();
      await expect(page.getByText('Product & RMA QR Scanner')).toBeHidden({ timeout: 10_000 });
      await expect(page.getByText('RMA Record Not Found')).toBeVisible({ timeout: 45_000 });

      // 4. Test "Missing Barcode / Unlabeled Item" button + Cancel + Re-enable + Defect Reasons + Explanation 250-char counter
      const missingBtn = page.getByRole('button', {
        name: /Missing Barcode \/ Unlabeled Item\? Click here to report/i
      });
      await missingBtn.click();
      await expect(page.getByText('Missing Barcode Tracking Tag Assigned')).toBeVisible();
      const barcodeField = page
        .locator('input[placeholder*="Barcode" i], input[placeholder*="barcode" i]')
        .first();
      await expect(barcodeField).toHaveValue(/^NO-LABEL-/);

      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByText('Missing Barcode Tracking Tag Assigned')).toBeHidden();
      await expect(expiryInput).toHaveAttribute('required', '');
      await missingBtn.click();
      await expect(barcodeField).toHaveValue(/^NO-LABEL-/);
      // In No Barcode (NO-LABEL) mode, Expiry Date becomes Optional even in Supplier RTV Test Mode
      await expect(expiryInput).not.toHaveAttribute('required', /.*/);
      await expect(page.getByText('Optional', { exact: true }).first()).toBeVisible();

      const descField = page.locator('input[placeholder*="Oishi"], input[placeholder*="identif"]').first();
      await descField.fill('Playwright Unlabeled Item (Test)');

      const reasonSelect = page.locator('select').first();
      if (await reasonSelect.isVisible().catch(() => false)) {
        const optCount = await reasonSelect.locator('option').count();
        if (optCount > 1) {
          await reasonSelect.selectOption({ index: 1 });
          await reasonSelect.selectOption({ index: 0 });
        }
      }

      const expInput = page.locator('input[placeholder*="defect notes" i], input[placeholder*="explanation" i]').first();
      await expInput.fill('Crushed carton');
      await expect(page.getByText('14/250 chars')).toBeVisible();

      // Mandatory photo check: clicking "Add Another Item to Return" with 0 photos must NOT queue
      await page.getByRole('button', { name: /Add Another Item to Return/i }).click();
      await expect(page.getByText(/Queued Return Manifest/i)).toBeHidden();

      // Strictly two camera/gallery buttons (no Capture Mode toggle bar & no normal capture="environment" fallback)
      await expect(page.getByText('Capture Mode:')).toHaveCount(0);
      await expect(page.locator('input[capture]')).toHaveCount(0);
      await expect(page.getByText(/Supplier \/ Vendor Name \(Optional\)/i)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Take Photo/i })).toHaveCount(2);
      await expect(page.getByText(/Upload from Gallery/i)).toHaveCount(2);
      await expect(page.locator('#intake-supplier-input')).toHaveCount(0);
      await expect(page.locator('#intake-item-supplier-input')).toBeVisible();

      const itemPhotoInput = page.locator('input[type="file"][accept="image/*"]').first();
      await itemPhotoInput.setInputFiles({
        name: 'pw-unlabeled-1.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await expect(page.getByText('1/10 photos')).toBeVisible();

      // Click thumbnail to zoom into Lightbox then close, then remove photo & re-attach
      const thumbImg = page.locator('img[alt*="Proof" i], img[alt*="Damaged" i]').first();
      if (await thumbImg.isVisible().catch(() => false)) {
        await thumbImg.click();
        const closeLb = page.locator('button[title="Close (Esc)"]');
        if (await closeLb.isVisible({ timeout: 3000 }).catch(() => false)) {
          await closeLb.click();
        }
      }
      const removePhotoBtn = page.locator('button[title*="Remove photo" i]').first();
      if (await removePhotoBtn.isVisible().catch(() => false)) {
        await removePhotoBtn.click();
        await expect(page.getByText('0/10 photos')).toBeVisible();
        await itemPhotoInput.setInputFiles({
          name: 'pw-unlabeled-reattach.png',
          mimeType: 'image/png',
          buffer: PNG_BUFFER
        });
        await expect(page.getByText('1/10 photos')).toBeVisible();
      }

      // No Barcode item in Supplier RTV Test Mode MUST queue cleanly even with blank Expiry Date
      await page.getByRole('button', { name: /Add Another Item to Return/i }).click();
      await expect(page.getByText(/Queued Return Manifest \(1 Item\)/i)).toBeVisible();

      // Now verify regular barcode in Supplier RTV Test Mode STILL requires Expiry Date (mixed manifest check)
      // AND never auto-fills Supplier Name from catalog lookup (defaults to Pending Assignment)
      const regularBarcodeField = page.locator('input[placeholder*="barcode" i]').first();
      await regularBarcodeField.fill(VERIFIED_BARCODE);
      await expect(page.getByText('Recognized Product')).toBeVisible({ timeout: 45_000 });
      await expect(page.locator('#intake-item-supplier-input')).toHaveValue('');
      await expect(expiryInput).toHaveAttribute('required', '');
      await expect(page.getByText('Required *', { exact: true }).first()).toBeVisible();
      await itemPhotoInput.setInputFiles({
        name: 'pw-regular-rtv.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.getByRole('button', { name: /Add Another Item to Return/i }).click();
      await expect(
        page.getByText(/Product expiration date is required for Supplier RTV items/i)
      ).toBeVisible();

      // Fill mandatory expiration date (no redundant ISO YYYY-MM-DD pill) and add regular item to manifest
      const futureExp = isoDateDaysOffset(45);
      await expiryInput.fill(futureExp);
      await expect(expiryInput).toHaveValue(futureExp);
      await expect(page.getByText(/✓ Verified/i).first()).toBeVisible();
      await expect(page.getByText(/ISO \(YYYY-MM-DD\)/i)).toHaveCount(0);
      await page.getByRole('button', { name: /Add Another Item to Return/i }).click();
      await expect(page.getByText(/Queued Return Manifest \(2 Items\)/i)).toBeVisible();

      // 5. Customer Hub verified catalog barcode lookup -> real supplier_name (never 'Pending Assignment'), qty stepper, Section 3 Clear (X)
      await page.getByRole('button', { name: /Customer RMA Hub/i }).click();
      const nextBarcodeField = page.locator('input[placeholder*="barcode" i]').first();
      await nextBarcodeField.fill(VERIFIED_BARCODE);
      await expect(page.getByText('Recognized Product')).toBeVisible({ timeout: 45_000 });
      await expect(page.getByText(/SS1319P/).first()).toBeVisible();

      await page.locator('button[title="Increase quantity (+1)"]').click();
      await page.locator('button[title="Decrease quantity (-1)"]').click();
      await itemPhotoInput.setInputFiles({
        name: 'pw-catalog.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.getByRole('button', { name: /Add Another Item to Return/i }).click();
      await expect(page.getByText(/Queued Return Manifest \(3 Items\)/i)).toBeVisible();

      // Remove earlier items so manifest keeps the verified catalog item cleanly
      await page.locator('button[title="Remove this item from return manifest"]').first().click();
      await expect(page.getByText(/Queued Return Manifest \(2 Items\)/i)).toBeVisible();
      await page.locator('button[title="Remove this item from return manifest"]').first().click();
      await expect(page.getByText(/Queued Return Manifest \(1 Item\)/i)).toBeVisible();

      // 6. Section 2 Paperwork AI: Invalid rejection (.animate-shake) -> Slow inspection Cancel -> Valid auto-fill SI/DR/PO -> remove & leave blank
      const paperworkInput = page.locator('input[type="file"][accept="image/*"]').last();

      mockPaperworkMode = 'invalid';
      await paperworkInput.setInputFiles({
        name: 'pw-invalid-doc.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await expect(page.getByText(/Paperwork rejected:/i)).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('.animate-shake').first()).toBeVisible();

      mockPaperworkMode = 'slow_valid';
      await paperworkInput.setInputFiles({
        name: 'pw-slow-doc.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      const cancelInspBtn = page.getByRole('button', { name: /Cancel Inspection/i });
      if (await cancelInspBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cancelInspBtn.click();
      }

      mockPaperworkMode = 'valid';
      await paperworkInput.setInputFiles({
        name: 'pw-valid-doc.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await expect(page.getByText(/Verified Sales Invoice/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('input[value="SI-2026-8841"], input[placeholder*="SI-" i]').first()).toHaveValue('SI-2026-8841');

      // Open Live Watermarked Camera Modal via "Take Photo" & verify HUD timestamp, full-bleed object-cover video & Front/Back switch
      const takePhotoBtn = page.getByRole('button', { name: /Take Photo/i }).first();
      await expect(takePhotoBtn).toBeVisible();
      await takePhotoBtn.click();
      const camHud = page.getByTestId('camera-watermark-hud');
      await expect(camHud).toBeVisible({ timeout: 5_000 });
      await expect(camHud).toContainText(/PHT/);
      await expect(page.locator('video.object-cover')).toBeAttached();
      await page.locator('button[title="Switch Front / Back Camera"]').click();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(camHud).toBeHidden();

      // Remove paperwork photo and clear SI/DR/PO to prove blank docs submit cleanly
      const removePaperBtn = page.locator('button[title="Remove paperwork photo"]').first();
      if (await removePaperBtn.isVisible().catch(() => false)) {
        await removePaperBtn.click();
      }
      for (const ph of ['SI-', 'DR-', 'PO-']) {
        const inp = page.locator(`input[placeholder*="${ph}" i]`).first();
        if (await inp.isVisible().catch(() => false)) {
          await inp.fill('');
        }
      }

      // 7. Section 3 Clear (X) & blank leaving catalog supplier intact + Section 4 localStorage check
      const companyField = page.locator('input[placeholder*="company" i], input[placeholder*="Savemore" i], input[placeholder*="store" i], input[placeholder*="Supplier" i]').last();
      if (await companyField.isVisible().catch(() => false)) {
        await companyField.fill('Temporary Store Test');
        const clearSec3 = page.locator('button[title*="Clear company"], button[title*="Clear supplier"]').first();
        if (await clearSec3.isVisible().catch(() => false)) {
          await clearSec3.click();
          await expect(companyField).toHaveValue('');
        } else {
          await companyField.fill('');
        }
      }

      await page.locator('input[placeholder="Your Full Name *"]').fill('Playwright Public Tester');
      await page.locator('input[placeholder="Phone No. or Email *"]').fill('playwright-test@pingcon.local');

      // Check Reporter persistence saved in localStorage
      const savedReporter = await page.evaluate(() => ({
        name: localStorage.getItem('rma_reporter_name'),
        contact: localStorage.getItem('rma_reporter_contact')
      }));
      expect(savedReporter.name).toBe('Playwright Public Tester');
      expect(savedReporter.contact).toBe('playwright-test@pingcon.local');

      // Email Alert Recipients MUST NEVER render on the Public Intake Form (even for logged-in Super Admin in Live or Test Mode)
      await expect(page.locator('[data-email-recipients-editor="new_rma"]')).toHaveCount(0);

      await page.getByRole('button', { name: /Submit Return Manifest/i }).click();

      // 8. Success Screen & ReturnQRModal (Presets, W/H mm edit, Reset, Zero A4, Pure B&W Print)
      await expect(page.getByText('Printable QR Ready')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/Qty:/i).first()).toBeVisible();
      const rmaText = await page
        .locator('.font-mono.font-black.text-slate-900, .font-mono.font-black.dark\\:text-white')
        .filter({ hasText: /^RMA-TEST-/ })
        .first()
        .innerText();
      createdRmaNumber = rmaText.trim();
      expect(createdRmaNumber).toMatch(/^RMA-TEST-/);

      const [directPngDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /Save QR \(PNG\)/i }).click()
      ]);
      expect(directPngDownload.suggestedFilename()).toMatch(new RegExp(`^${createdRmaNumber}-QR .*\\.png$`));

      await page.getByRole('button', { name: /Resize \/ Print QR/i }).click();
      const qrModal = page.locator('div.fixed', { hasText: 'Print RMA QR Code' });
      await expect(qrModal).toBeVisible();

      // Verify unified centered QR card shows Qty & Unit, US Letter default paper, and omits Supplier label
      await expect(qrModal.getByText(/Qty:/i).first()).toBeVisible();
      expect(await qrModal.innerText()).not.toMatch(/\bSupplier:/i);
      const paperSelect = qrModal.locator('select[aria-label="Paper Size"]');
      await expect(paperSelect).toHaveValue('letter');

      // Test dynamic paper presets (Thermal 4x6 + Custom + Portrait/Landscape), then reset to US Letter Portrait
      await paperSelect.selectOption('thermal_4x6');
      await expect(qrModal.getByText(/Thermal 4" × 6"/).first()).toBeVisible();
      await paperSelect.selectOption('custom');
      await qrModal.locator('input[aria-label="Custom Paper Width mm"]').fill('180');
      await qrModal.locator('input[aria-label="Custom Paper Height mm"]').fill('240');
      await paperSelect.selectOption('letter');

      await qrModal.getByRole('button', { name: /Mini/i }).click();
      await qrModal.getByRole('button', { name: /Small/i }).click();
      await qrModal.getByRole('button', { name: /Large/i }).click();

      // Test manual W/H numeric inputs + Reset back to default
      const wInput = qrModal.locator('input[aria-label="QR Card Width mm"]');
      const hInput = qrModal.locator('input[aria-label="QR Card Height mm"]');
      await wInput.fill('110');
      await hInput.fill('145');
      await expect(wInput).toHaveValue('110');
      await qrModal.locator('button[title="Reset sizes to default"]').click();
      await expect(wInput).not.toHaveValue('110');

      const [qrPngDownload] = await Promise.all([
        page.waitForEvent('download'),
        qrModal.getByRole('button', { name: /Save QR \(PNG\)/i }).click()
      ]);
      expect(qrPngDownload.suggestedFilename()).toMatch(new RegExp(`^${createdRmaNumber}-QR .*\\.png$`));

      const printsBefore = await page.evaluate(() => window.__pwPrintCount || 0);
      await qrModal.getByRole('button', { name: /Print QR \(/i }).click();
      await page.waitForTimeout(350);
      expect(await page.evaluate(() => window.__pwPrintCount || 0)).toBeGreaterThan(printsBefore);
      const printedHtmls = await page.evaluate(() => window.__pwPrintHtmls || []);
      const lastPrint = printedHtmls[printedHtmls.length - 1] || '';
      expect(lastPrint.toLowerCase()).toContain('215.9mm 279.4mm');
      expect(lastPrint.toLowerCase()).not.toContain('size: a4');

      await qrModal.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(qrModal).toBeHidden();

      await page.getByRole('button', { name: /Report Another/i }).click();
      await expect(page.getByRole('button', { name: /Submit Return Report/i })).toBeVisible();
      await page.waitForLoadState('networkidle').catch(() => {});

      // Clean up synthetic submission via Sandbox Trash -> Permanent Delete
      if (createdRmaNumber) {
        await gotoAdmin(page);
        await navigateAdminSidebar(page, 'sandbox');
        await page.locator('input[placeholder*="Search" i]').first().fill(createdRmaNumber);
        const row = page.locator('tr', { hasText: createdRmaNumber }).first();
        if (await row.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true).catch(() => false)) {
          await clickRowMenuAction(page, row, /Move to Trash|Delete/i);
          await page.getByRole('button', { name: /Move to Trash/i }).click();
          await expect(page.getByText(/Move to Trash \(30-Day Recovery\)\?/i)).toBeHidden({
            timeout: 25_000
          });
          await navigateAdminSidebar(page, 'archive_trash');
          page.once('dialog', async (d) => await d.accept());
          await page.getByRole('button', { name: /Trash Bin — 30-Day/i }).click();
          const trashedRow = page.locator('tr', { hasText: createdRmaNumber }).first();
          await expect(trashedRow).toBeVisible({ timeout: 10_000 });
          await trashedRow.locator('button[title="Permanently destroy this record forever"]').click();
          await expect(trashedRow).toBeHidden({ timeout: 15_000 });
          await page.waitForLoadState('networkidle').catch(() => {});
        }
        createdRmaNumber = null;
      }

      guard.assertClean('suite 01 public intake & gatekeeper');
    } finally {
      if (createdRmaNumber) {
        await cleanupTestRecords(page, { rmaNumbers: [createdRmaNumber] });
      }
      guard.detach();
    }
  });

  test('/intake?token=... unlocked invite link QR Print Studio isolates @media print strictly to QR sheets (hides whole page)', async ({
    browser
  }) => {
    test.setTimeout(120_000);
    const inviteContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      storageState: { cookies: [], origins: [] },
      permissions: ['camera']
    });
    await installPrintStubs(inviteContext);
    const page = await inviteContext.newPage();
    const guard = attachStrictGuards(page);
    await interceptAndCaptureEmails(page);
    await mockPhotoUploadSuccess(page);

    const buildMockJwt = (emailAddr) => {
      const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const pay = Buffer.from(
        JSON.stringify({
          sub: '00000000-0000-4000-8000-000000000001',
          email: emailAddr,
          exp: Math.floor(Date.now() / 1000) + 3600,
          user_metadata: { full_name: 'PW Invite Partner' }
        })
      ).toString('base64url');
      return `${hdr}.${pay}.pwprintsig`;
    };

    try {
      const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      await page.route('**/rest/v1/rma_invites**', async (route) => {
        const req = route.request();
        if (req.method() === 'GET' && req.url().includes('PW-PRINT-TOKEN')) {
          const row = {
            id: '00000000-0000-4000-8000-000000009091',
            token: 'PW-PRINT-TOKEN',
            authorized_email: 'pw-invite-print@pingcon.local',
            entity_name: 'Playwright Invite Print Branch',
            store_branch: 'Playwright Invite Print Branch',
            stream_type: 'customer_inbound',
            is_test: true,
            status: 'active',
            expires_at: futureIso
          };
          const acceptHdr = String(req.headers()['accept'] || '');
          const isObj = acceptHdr.includes('application/vnd.pgrst.object+json');
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isObj ? row : [row])
          });
        }
        return route.continue();
      });

      await page.route('**/auth/v1/user**', async (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '00000000-0000-4000-8000-000000000001',
            email: 'pw-invite-print@pingcon.local',
            user_metadata: { full_name: 'PW Invite Partner' }
          })
        })
      );

      await page.route('**/rest/v1/rma_items**', async (route) => {
        const req = route.request();
        if (req.method() === 'POST') {
          let rows = [];
          try {
            const raw = req.postDataJSON();
            rows = Array.isArray(raw) ? raw : [raw];
          } catch { }
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(rows)
          });
        }
        return route.continue();
      });

      await page.route('**/rest/v1/rma_reports**', async (route) => {
        const req = route.request();
        if (req.method() === 'POST') {
          let payload = {};
          try {
            const raw = req.postDataJSON();
            payload = Array.isArray(raw) ? raw[0] : raw || {};
          } catch { }
          const created = {
            id: '00000000-0000-4000-8000-000000009099',
            created_at: new Date().toISOString(),
            ...payload
          };
          const acceptHdr = String(req.headers()['accept'] || '');
          const isObj = acceptHdr.includes('application/vnd.pgrst.object+json');
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(isObj ? created : [created])
          });
        }
        if (req.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([])
          });
        }
        return route.continue();
      });

      await page.goto(
        `/intake?token=PW-PRINT-TOKEN#access_token=${buildMockJwt('pw-invite-print@pingcon.local')}&expires_in=3600&token_type=bearer`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(page.getByText('Playwright Invite Print Branch').first()).toBeVisible({ timeout: 25_000 });
      await expect(page.getByText(/Authorized Return Intake Active/i)).toBeVisible();
      await expect(page.getByRole('button', { name: /Admin Portal/i })).toHaveCount(0);

      // Submit a Customer return under the external invite token
      await page.locator('input[placeholder*="barcode" i]').first().fill(VERIFIED_BARCODE);
      await expect(page.getByText('Recognized Product')).toBeVisible({ timeout: 45_000 });
      await page.locator('input[placeholder*="defect notes" i]').first().fill('Playwright external invite QR print isolation check');
      await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
        name: 'pw-invite-proof.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await expect(page.getByText('1/10 photos')).toBeVisible();
      await page.locator('input[placeholder="Your Full Name *"]').fill('PW Invite Staff');
      const contactField = page.locator('input[placeholder="Phone No. or Email *"]');
      if ((await contactField.inputValue()).trim() === '') {
        await contactField.fill('pw-invite-print@pingcon.local');
      }
      await page.getByRole('button', { name: /Submit Return Report/i }).click();

      await expect(page.getByText('Return Report Filed!')).toBeVisible({ timeout: 25_000 });

      // A. Even raw Chrome Ctrl+P on the Filed confirmation screen must hide nav/summary/buttons and keep #public-success-qr-card
      await page.emulateMedia({ media: 'print' });
      const successPrintCheck = await page.evaluate(() => {
        const heading = Array.from(document.querySelectorAll('h2')).find((el) =>
          el.textContent?.includes('Return Report Filed!')
        );
        const qrCard = document.getElementById('public-success-qr-card');
        const formEl = document.querySelector('form');
        return {
          headingHidden: heading ? getComputedStyle(heading.parentElement).display === 'none' : false,
          qrCardVisible: qrCard ? getComputedStyle(qrCard).display !== 'none' : false,
          formAbsentOrHidden: !formEl || getComputedStyle(formEl).display === 'none'
        };
      });
      expect(successPrintCheck.headingHidden).toBe(true);
      expect(successPrintCheck.qrCardVisible).toBe(true);
      await page.emulateMedia({ media: 'screen' });

      // B. Open ReturnQRModal -> verify portal + body.is-printing-qr-modal + @media print hides entire page & shows ONLY QR sheet
      await page.getByRole('button', { name: /Resize \/ Print QR/i }).click();
      const qrModal = page.locator('#rma-qr-print-portal .rma-qr-modal-backdrop');
      await expect(qrModal).toBeVisible({ timeout: 10_000 });

      await page.emulateMedia({ media: 'print' });
      const printIsolation = await page.evaluate(() => {
        const rootEl = document.getElementById('root');
        const portalEl = document.getElementById('rma-qr-print-portal');
        const sheetRoot = document.getElementById('rma-qr-batch-sheet-root');
        const printPage = document.querySelector('#rma-qr-batch-sheet-root .rma-print-page');
        const hiddenHeader = document.querySelector('#rma-qr-print-portal .no-print-qr');
        const dynStyle = document.getElementById('rma-qr-dynamic-page-style');
        return {
          hasBodyClass: document.body.classList.contains('is-printing-qr-modal'),
          rootHidden: rootEl ? getComputedStyle(rootEl).display === 'none' : false,
          portalVisible: portalEl ? getComputedStyle(portalEl).display !== 'none' : false,
          sheetVisible: sheetRoot ? getComputedStyle(sheetRoot).display !== 'none' : false,
          pageVisible: printPage ? getComputedStyle(printPage).display !== 'none' : false,
          uUnit: sheetRoot ? getComputedStyle(sheetRoot).getPropertyValue('--u').trim() : '',
          chromeHidden: hiddenHeader ? getComputedStyle(hiddenHeader).display === 'none' : false,
          dynPageCss: dynStyle?.textContent || ''
        };
      });
      expect(printIsolation.hasBodyClass).toBe(true);
      expect(printIsolation.rootHidden).toBe(true);
      expect(printIsolation.portalVisible).toBe(true);
      expect(printIsolation.sheetVisible).toBe(true);
      expect(printIsolation.pageVisible).toBe(true);
      expect(printIsolation.uUnit).toBe('1mm');
      expect(printIsolation.chromeHidden).toBe(true);
      expect(printIsolation.dynPageCss).toContain('215.9mm 279.4mm');
      await page.emulateMedia({ media: 'screen' });

      // C. Clicking "Print QR (" inside invited modal triggers isolated iframe print without printing #app-main-view-container
      const printsBefore = await page.evaluate(() => window.__pwPrintCount || 0);
      const topPrintsBefore = await page.evaluate(() => window.__pwTopWindowPrintCount || 0);
      await qrModal.getByRole('button', { name: /Print QR \(/i }).click();
      await page.waitForTimeout(350);
      expect(await page.evaluate(() => window.__pwPrintCount || 0)).toBeGreaterThan(printsBefore);
      expect(await page.evaluate(() => window.__pwTopWindowPrintCount || 0)).toBe(topPrintsBefore);
      const htmls = await page.evaluate(() => window.__pwPrintHtmls || []);
      const lastHtml = htmls[htmls.length - 1] || '';
      expect(lastHtml).toContain('rma-qr-batch-sheet-root');
      expect(lastHtml).not.toContain('id="app-main-view-container"');

      await qrModal.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(qrModal).toBeHidden();
      expect(await page.evaluate(() => document.body.classList.contains('is-printing-qr-modal'))).toBe(false);

      guard.assertClean('suite 01 /intake?token= QR print isolation');
    } finally {
      guard.detach();
      await inviteContext.close();
    }
  });

  test('/intake?token=... Supplier RTV external invite: No Barcode direct Submit with blank expiry + mixed regular/No-Barcode manifest', async ({
    browser
  }) => {
    test.setTimeout(120_000);
    const inviteContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      storageState: { cookies: [], origins: [] },
      permissions: ['camera']
    });
    await installPrintStubs(inviteContext);
    const page = await inviteContext.newPage();
    const guard = attachStrictGuards(page);
    await interceptAndCaptureEmails(page);
    await mockPhotoUploadSuccess(page);

    const buildMockJwt = (emailAddr) => {
      const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const pay = Buffer.from(
        JSON.stringify({
          sub: '00000000-0000-4000-8000-000000000002',
          email: emailAddr,
          exp: Math.floor(Date.now() / 1000) + 3600,
          user_metadata: { full_name: 'PW Supplier RTV Invite' }
        })
      ).toString('base64url');
      return `${hdr}.${pay}.pwrtvsig`;
    };

    const capturedPostPayloads = [];

    try {
      const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      await page.route('**/rest/v1/rma_invites**', async (route) => {
        const req = route.request();
        if (req.method() === 'GET' && req.url().includes('PW-RTV-NOLABEL-TOKEN')) {
          const row = {
            id: '00000000-0000-4000-8000-000000009092',
            token: 'PW-RTV-NOLABEL-TOKEN',
            authorized_email: 'pw-rtv-invite@pingcon.local',
            entity_name: 'Playwright Supplier Corp',
            store_branch: 'Playwright Supplier Corp',
            stream_type: 'supplier_outbound',
            is_test: true,
            status: 'active',
            expires_at: futureIso
          };
          const acceptHdr = String(req.headers()['accept'] || '');
          const isObj = acceptHdr.includes('application/vnd.pgrst.object+json');
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isObj ? row : [row])
          });
        }
        return route.continue();
      });

      await page.route('**/auth/v1/user**', async (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '00000000-0000-4000-8000-000000000002',
            email: 'pw-rtv-invite@pingcon.local',
            user_metadata: { full_name: 'PW Supplier RTV Invite' }
          })
        })
      );

      await page.route('**/rest/v1/rma_items**', async (route) => {
        const req = route.request();
        if (req.method() === 'POST') {
          let rows = [];
          try {
            const raw = req.postDataJSON();
            rows = Array.isArray(raw) ? raw : [raw];
          } catch { }
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(rows)
          });
        }
        return route.continue();
      });

      await page.route('**/rest/v1/rma_reports**', async (route) => {
        const req = route.request();
        if (req.method() === 'POST') {
          let payload = {};
          try {
            const raw = req.postDataJSON();
            payload = Array.isArray(raw) ? raw[0] : raw || {};
          } catch { }
          capturedPostPayloads.push(payload);
          const created = {
            id: `00000000-0000-4000-8000-00000000910${capturedPostPayloads.length}`,
            created_at: new Date().toISOString(),
            ...payload
          };
          const acceptHdr = String(req.headers()['accept'] || '');
          const isObj = acceptHdr.includes('application/vnd.pgrst.object+json');
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(isObj ? created : [created])
          });
        }
        if (req.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([])
          });
        }
        return route.continue();
      });

      await page.goto(
        `/intake?token=PW-RTV-NOLABEL-TOKEN#access_token=${buildMockJwt('pw-rtv-invite@pingcon.local')}&expires_in=3600&token_type=bearer`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(page.getByText('Playwright Supplier Corp').first()).toBeVisible({ timeout: 25_000 });
      await expect(page.getByText(/Authorized Supplier Return to Vendor \(RTV\)/i)).toBeVisible();

      const expiryInput = page.locator('input[type="date"]').first();
      // Default Supplier RTV requires Expiry Date
      await expect(expiryInput).toHaveAttribute('required', '');
      await expect(page.getByText('Required *', { exact: true }).first()).toBeVisible();

      // 1. Direct Submit with "No Barcode" (NO-LABEL) and blank Expiry Date
      const missingBtn = page.getByRole('button', {
        name: /Missing Barcode \/ Unlabeled Item\? Click here to report/i
      });
      await missingBtn.click();
      await expect(expiryInput).not.toHaveAttribute('required', /.*/);
      await expect(page.getByText('Optional', { exact: true }).first()).toBeVisible();
      await page.locator('input[placeholder*="Oishi"], input[placeholder*="identif"]').first().fill('Unlabeled RTV Direct Submit');
      await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
        name: 'pw-rtv-nolabel-direct.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.locator('input[placeholder="Your Full Name *"]').fill('PW RTV Staff');
      await page.getByRole('button', { name: /Submit Return Report/i }).click();
      await expect(page.getByText('Return Report Filed!')).toBeVisible({ timeout: 25_000 });
      await expect.poll(() => capturedPostPayloads.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
      expect(capturedPostPayloads[0].barcode).toMatch(/^NO-LABEL-/);
      expect(capturedPostPayloads[0].expiry_date).toBeNull();

      // 2. Mixed manifest: Queue No Barcode (blank expiry) + regular barcode (requires expiry)
      await page.getByRole('button', { name: /Report Another/i }).click();
      await expect(page.getByRole('button', { name: /Submit Return Report/i })).toBeVisible();

      await missingBtn.click();
      await expect(expiryInput).not.toHaveAttribute('required', /.*/);
      await page.locator('input[placeholder*="Oishi"], input[placeholder*="identif"]').first().fill('Mixed Batch Unlabeled Item');
      await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
        name: 'pw-rtv-mixed-1.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.getByRole('button', { name: /Add Another Item to Return/i }).click();
      await expect(page.getByText(/Queued Return Manifest \(1 Item\)/i)).toBeVisible();

      // Regular barcode item still requires Expiry Date
      await page.locator('input[placeholder*="barcode" i]').first().fill(VERIFIED_BARCODE);
      await expect(page.getByText('Recognized Product')).toBeVisible({ timeout: 45_000 });
      await expect(expiryInput).toHaveAttribute('required', '');
      await expect(page.getByText('Required *', { exact: true }).first()).toBeVisible();
      await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
        name: 'pw-rtv-mixed-2.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await page.getByRole('button', { name: /Submit Return Manifest/i }).click();
      // Native HTML5 required validation blocks Submit on regular barcode when Expiry Date is blank
      expect(await expiryInput.evaluate((el) => el.validity.valueMissing)).toBe(true);
      expect(capturedPostPayloads).toHaveLength(1);

      const futureExp = isoDateDaysOffset(60);
      await expiryInput.fill(futureExp);
      await page.getByRole('button', { name: /Submit Return Manifest/i }).click();
      await expect(page.getByText('Return Report Filed!')).toBeVisible({ timeout: 25_000 });
      await expect.poll(() => capturedPostPayloads.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
      const mixedParent = capturedPostPayloads.find((p) => p.is_parent === true && Array.isArray(p.items) && p.items.length === 2);
      expect(mixedParent).toBeTruthy();
      expect(mixedParent.items[0].barcode).toMatch(/^NO-LABEL-/);
      expect(mixedParent.items[0].expiry_date).toBeNull();
      expect(mixedParent.items[1].barcode).toBe(VERIFIED_BARCODE);
      expect(mixedParent.items[1].expiry_date).toBe(futureExp);

      guard.assertClean('suite 01 Supplier RTV No Barcode & mixed manifest');
    } finally {
      guard.detach();
      await inviteContext.close();
    }
  });
});
