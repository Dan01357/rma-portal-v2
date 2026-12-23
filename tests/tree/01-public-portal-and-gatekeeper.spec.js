import { test, expect } from '@playwright/test';
import {
  attachTreeTraps,
  createTreeMockHarness,
  installPrintStubs,
  safeCloseModal,
  PNG_BUFFER
} from '../helpers/treeDebugHarness.js';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Branch 1: Public Portal, External Links & Gatekeeper', () => {
  test.setTimeout(120_000);

  test('1A. External Invite Links (Customer, Supplier, Expired, RMA Email Editor) & Mobile Layout', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: false });
    await harness.install();

    await page.goto('/?token=inv_cust_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await traps.assertLeaf('Branch 1 > 1A External Links > Customer Invite Link');

    await page.goto('/?token=inv_sup_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await traps.assertLeaf('Branch 1 > 1A External Links > Supplier Invite Link');

    await page.goto('/?token=inv_expired_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await expect(page.getByText(/expired|invalid|revoked|not found/i).first()).toBeVisible({ timeout: 10_000 });
    await traps.assertLeaf('Branch 1 > 1A External Links > Expired Invite Rejection');

    await page.goto('/?token=inv_edit_debug_01&editRma=RMA-2026-00601-SUP01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await traps.assertLeaf('Branch 1 > 1A External Links > RMA Email Editor Link');

    // Mobile 390px overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?token=inv_cust_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'Public portal horizontal overflow on mobile 390px').toBeLessThanOrEqual(4);
    await traps.assertLeaf('Branch 1 > 1A External Links > Mobile 390px Layout');
  });

  test('1B. Public Intake Form: Streams, Barcode, Pack Size, Defect Reasons, Photo/Lightbox, Scanner, Submit & ReturnQRModal', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachTreeTraps(page);
    const harness = createTreeMockHarness(page, { asAdmin: true });
    await harness.install();

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await traps.assertLeaf('Branch 1 > 1B Public Intake > Initial Load');

    // Switch Supplier RTV <-> Customer Hub stream buttons
    const supStreamBtn = page.getByRole('button', { name: /Supplier RTV Hub/i }).first();
    if (await supStreamBtn.isVisible().catch(() => false)) {
      await supStreamBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Switch to Supplier RTV Hub');
    }
    const custStreamBtn = page.getByRole('button', { name: /Customer RMA Hub/i }).first();
    if (await custStreamBtn.isVisible().catch(() => false)) {
      await custStreamBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Switch to Customer RMA Hub');
    }

    // Toggle Test Mode ON on public header
    const testBtn = page.locator('button[title="Toggle Test / Sandbox Mode"]').first();
    if (await testBtn.isVisible().catch(() => false)) {
      await testBtn.click();
      await page.waitForTimeout(300);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Test Mode Toggle');
    }

    // Open & Close Scan RMA QR ScannerModal
    const scanQrBtn = page.getByRole('button', { name: /Scan RMA QR/i }).first();
    if (await scanQrBtn.isVisible().catch(() => false)) {
      await scanQrBtn.click();
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > ScannerModal Open');
      await safeCloseModal(page);
    }

    // Barcode lookup + Quantity +/- + Unit pc/case
    const barcodeInput = page.locator('input[placeholder*="barcode" i]').first();
    if (await barcodeInput.isVisible().catch(() => false)) {
      await barcodeInput.fill('4805358373037');
      await page.waitForTimeout(600);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Barcode Recognition');
    }

    const incBtn = page.locator('button[aria-label*="Increase quantity" i], button[title*="Increase quantity" i]').first();
    if (await incBtn.isVisible().catch(() => false)) {
      await incBtn.click();
      await page.waitForTimeout(150);
    }
    const decBtn = page.locator('button[aria-label*="Decrease quantity" i], button[title*="Decrease quantity" i]').first();
    if (await decBtn.isVisible().catch(() => false)) {
      await decBtn.click();
      await page.waitForTimeout(150);
    }

    const unitSelect = page.locator('select').filter({ hasText: /case/i }).first();
    if (await unitSelect.isVisible().catch(() => false)) {
      await unitSelect.selectOption('case').catch(() => {});
      await page.waitForTimeout(200);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Case Pack Section');
    }

    // Missing barcode toggle & cancel, then re-populate barcode for clean submit
    const missingBtn = page.getByRole('button', { name: /Missing Barcode/i }).first();
    if (await missingBtn.isVisible().catch(() => false)) {
      await missingBtn.click();
      await page.waitForTimeout(200);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Unlabeled Item Mode');
      const cancelBtn = page.getByRole('button', { name: /^Cancel$/i }).first();
      if (await cancelBtn.isVisible().catch(() => false)) await cancelBtn.click();
      await page.waitForTimeout(200);
      if (await barcodeInput.isVisible().catch(() => false)) {
        await barcodeInput.fill('4805358373037');
        await page.waitForTimeout(600);
      }
    }

    // Attach photo + fill required fields + submit + ReturnQRModal
    const fileInput = page.locator('input[type="file"][accept*="image"]').first();
    if ((await fileInput.count()) > 0) {
      await fileInput.setInputFiles({ name: 'tree-proof.png', mimeType: 'image/png', buffer: PNG_BUFFER });
      await page.waitForTimeout(400);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Photo Attach');
    }

    const expiryInput = page.locator('input[type="date"]').first();
    if (await expiryInput.isVisible().catch(() => false)) {
      await expiryInput.fill('2027-06-30');
    }
    const nameInput = page.locator('input[placeholder="Your Full Name *"]').first();
    if (await nameInput.isVisible().catch(() => false)) await nameInput.fill('Tree Debug Reporter');
    const contactInput = page.locator('input[placeholder="Email Address *"], input[placeholder="Phone No. or Email *"]').first();
    if (await contactInput.isVisible().catch(() => false)) await contactInput.fill('tree.qa@pingconmarketing.com');
    const storeInput = page.locator('input[placeholder*="Savemore" i], input[placeholder*="Store" i]').first();
    if (await storeInput.isVisible().catch(() => false)) await storeInput.fill('Robinsons Supermarket - Ortigas');

    const submitBtn = page.getByRole('button', { name: /Submit Return Report/i }).first();
    if (await submitBtn.isVisible().catch(() => false)) {
      await submitBtn.click();
      await page.waitForTimeout(1200);
      await traps.assertLeaf('Branch 1 > 1B Public Intake > Submit Return Report');

      // Open Resize / Print QR (ReturnQRModal)
      const qrResizeBtn = page.getByRole('button', { name: /Resize \/ Print QR|Print All QRs/i }).first();
      if (await qrResizeBtn.isVisible().catch(() => false)) {
        await qrResizeBtn.click();
        const qrModal = page.locator('#rma-qr-print-portal .fixed.inset-0').first();
        await expect(qrModal).toBeVisible({ timeout: 10_000 });
        await traps.assertLeaf('Branch 1 > 1B Public Intake > ReturnQRModal Open');

        // Exercise 1 Page / Multiple Pages / Print controls inside ReturnQRModal portal
        const multiBtn = qrModal.getByRole('button', { name: /Multiple Pages/i }).first();
        if (await multiBtn.isVisible().catch(() => false)) await multiBtn.click();
        const onePageBtn = qrModal.getByRole('button', { name: /1 Page \(Consolidated\)/i }).first();
        if (await onePageBtn.isVisible().catch(() => false)) await onePageBtn.click();
        const printQrBtn = qrModal.getByRole('button', { name: /Print .*QR/i }).first();
        if (await printQrBtn.isVisible().catch(() => false)) {
          await printQrBtn.click();
          await page.waitForTimeout(300);
        }
        await traps.assertLeaf('Branch 1 > 1B Public Intake > ReturnQRModal Print & Layout Controls');
        const doneQrBtn = qrModal.getByRole('button', { name: /^Done$/i }).first();
        if (await doneQrBtn.isVisible().catch(() => false)) await doneQrBtn.click();
        else await safeCloseModal(page);
      }

      const reportAnotherBtn = page.getByRole('button', { name: /Report Another/i }).first();
      if (await reportAnotherBtn.isVisible().catch(() => false)) {
        await reportAnotherBtn.click();
        await page.waitForTimeout(300);
        await traps.assertLeaf('Branch 1 > 1B Public Intake > Report Another Reset');
      }
    }
  });
});
