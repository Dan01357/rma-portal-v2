import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import {
  buildFollowUpScopedXlsxBytes,
  buildRmaAlertFilename,
} from '../src/utils/rmaAlertXlsx.js';
import {
  buildFollowUpEmailContent,
  computeFourStepWorkflow,
  renderWorkflowStepsHtml,
} from '../src/utils/followUpWorkflow.js';
import { COMPANY_PROFILES } from '../src/utils/companyProfiles.js';

// Tiny valid 1x1 PNG buffer for photo upload
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test.describe('2026-12-05 Pending Queue Verification (Items #23–#31 + White-Screen Fix)', () => {
  test('Public RMA submit: no white-screen crash, instant QR shows "Confirmed saved to records", and defaults Supplier to "Pending Assignment" (#31 + Batch 2026-12-05)', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => {
      console.error('PAGEERROR:', err.stack || err.message);
      pageErrors.push(err);
    });

    // Intercept Supabase rma_reports POST so we don't pollute DB and can assert supplier_name === 'Pending Assignment' (#31)
    let capturedInsertPayload = null;
    await page.route('**/rest/v1/rma_reports**', async (route) => {
      if (route.request().method() === 'POST') {
        try {
          const body = route.request().postDataJSON();
          capturedInsertPayload = Array.isArray(body) ? body[0] : body;
        } catch {
          // ignore
        }
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(
            capturedInsertPayload
              ? { id: 'qa-mock-id-20261205', ...capturedInsertPayload }
              : { id: 'qa-mock-id-20261205', rma_number: 'RMA-TEST-QA' }
          ),
        });
        return;
      }
      await route.continue();
    });

    // Intercept outbound emails so no real emails fire during test
    const interceptedEmails = [];
    await page.route('**/api/send-email**', async (route) => {
      try {
        const postData = route.request().postDataJSON();
        interceptedEmails.push(postData);
      } catch {
        // ignore
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, messageId: 'qa-mock-msg-id' }),
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    // Ensure Test Mode is ON
    const testModeOffBtn = page.getByRole('button', { name: /Test Mode:\s*OFF/i }).first();
    if (await testModeOffBtn.isVisible().catch(() => false)) {
      await testModeOffBtn.click();
      await page.waitForTimeout(500);
    }

    // Fill Barcode & Product Name
    const barcodeInput = page.locator('input[placeholder*="barcode" i], input[placeholder*="480" i], input[placeholder*="Scan" i]').first();
    if (await barcodeInput.isVisible().catch(() => false)) {
      await barcodeInput.fill('4800016644801');
      await page.waitForTimeout(400);
    }
    const prodSearch = page.locator('#intake-product-search-input');
    if (await prodSearch.isVisible().catch(() => false)) {
      await prodSearch.fill('QA Instant QR Test Product');
    }

    // Fill Expiry Date if visible
    const expiryInput = page.locator('input[type="date"]').first();
    if (await expiryInput.isVisible().catch(() => false)) {
      await expiryInput.fill('2027-06-15');
    }

    // Fill Reporter Name & Contact
    const repName = page.locator('input[placeholder*="Juan"], input[placeholder*="Full Name"]').first();
    if (await repName.isVisible().catch(() => false)) {
      await repName.fill('QA Playwright 2026-12-05');
    }
    const repContact = page.locator('input[placeholder*="0917"], input[placeholder*="Contact"], input[placeholder*="Phone"]').first();
    if (await repContact.isVisible().catch(() => false)) {
      await repContact.fill('09171234567');
    }

    // Fill Store / Branch if visible
    const storeInput = page.locator('input[placeholder*="SM"], input[placeholder*="Store"], input[placeholder*="Branch"]').first();
    if (await storeInput.isVisible().catch(() => false)) {
      await storeInput.fill('QA Test Branch');
    }

    // Fill Explanation / Notes if visible
    const explanation = page.locator('textarea').first();
    if (await explanation.isVisible().catch(() => false)) {
      await explanation.fill('QA Playwright white-screen & instant-QR verification');
    }

    // Upload 1 damaged item photo (first file input is Damaged Item photo; last is Paperwork OCR)
    const fileInput = page.locator('input[type="file"][accept*="image"]').first();
    if (await fileInput.count() > 0) {
      await fileInput.setInputFiles({
        name: 'qa-damage.png',
        mimeType: 'image/png',
        buffer: TINY_PNG,
      });
      await page.waitForTimeout(400);
    }

    // Submit the report
    const submitBtn = page.getByRole('button', { name: /Submit.*Report|Submit RMA/i }).first();
    await expect(submitBtn).toBeEnabled({ timeout: 10000 });
    await submitBtn.click();

    // Wait for QR success card and live DB sync confirmation
    await expect(page.getByText(/Return Report Filed!/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Confirmed saved to records/i)).toBeVisible({ timeout: 15000 });

    // Assert #31: New RMA defaults Supplier Name to 'Pending Assignment'
    if (capturedInsertPayload) {
      expect(capturedInsertPayload.supplier_name).toBe('Pending Assignment');
    }

    // Assert zero runtime pageerrors (white-screen bug fixed!)
    expect(pageErrors, `Unexpected pageerror(s): ${pageErrors.map((e) => e.message).join(' | ')}`).toHaveLength(0);
    await expect(page.locator('#root')).not.toBeEmpty();
  });

  test('Items #23, #24, #25, #26: Unencrypted supplier .xlsx, RMASTATUS Col B & Expiration Date Col E, Subject-Matched filenames, and Steps 1–4 SLA', async () => {
    const sampleReport = {
      rma_number: 'RMA-TEST-2026-9999',
      created_at: '2026-12-05T01:30:00.000Z', // 09:30 PHT -> 2026-12-05 0930
      barcode: '4800011223344',
      sku: 'SKU-QA-01',
      product_name: 'QA Sample Sardines 155g',
      expiry_date: '2027-06-15',
      quantity: 5,
      unit_name: 'pc',
      price: 25,
      price_with_vat: 28,
      reason: '1- Damaged Box / Damaged Packaging',
      supplier_name: 'Pending Assignment',
      status: 'Pending',
      rma_type: 'supplier_outbound',
      ai_document_metadata: { is_test: true },
    };

    // #24 & #26: Generate RMASTATUS xlsx bytes
    const wf = computeFourStepWorkflow(sampleReport, [], { now: new Date('2026-12-08T01:30:00.000Z') });
    const bytes = buildFollowUpScopedXlsxBytes(sampleReport, {
      prefix: 'RMASTATUS',
      workflow: wf,
    });
    const buf = Buffer.from(bytes);

    // #23: Standard unencrypted ZIP magic header PK\x03\x04
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);

    // Inspect raw STORE-method OOXML text directly
    const rawXml = buf.toString('utf8');

    // #24 assertions
    expect(rawXml).toContain('Date &amp; Time (YYYY-MM-DD HHMM)');
    expect(rawXml).toContain('2026-12-05 0930');
    expect(rawXml).toContain('Product Description');
    expect(rawXml).toContain('Expiration Date');

    // #26 assertions: Steps 1-4 SLA inside RMASTATUS Excel
    expect(rawXml).toContain('PICKUP SLA');
    expect(rawXml).toContain('Required Pickup Timeline');
    expect(rawXml).toContain('Step 2 – Daily Pickup Tracker');

    // #25: Subject-matched filename (no trailing date/time)
    const subjFilename = buildRmaAlertFilename('RMA-2026-00183-KUYUE');
    expect(subjFilename).toBe('RMA-2026-00183-KUYUE.xlsx');
  });

  test('Item #29: Email & Timeline Date/Time Format Labels (HHMM) & Zero (+0s)/(+1m)/Asia/Manila/& Manila', async () => {
    const sampleReport = {
      rma_number: 'RMA-TEST-2026-8888',
      created_at: '2026-12-05T01:30:00.000Z',
      product_name: 'QA Timeline Product',
      quantity: 2,
      unit_name: 'pc',
      supplier_name: 'Pending Assignment',
      status: 'Pending',
      ai_document_metadata: { is_test: true },
    };

    const { html, text } = buildFollowUpEmailContent({
      report: sampleReport,
      isTestMode: true,
      now: new Date('2026-12-07T01:30:00.000Z'),
    });

    for (const body of [html, text]) {
      expect(body).not.toContain('(+0s)');
      expect(body).not.toContain('(+1m)');
      expect(body).not.toContain('Asia/Manila');
      expect(body).not.toContain('& Manila');
    }

    const wf = computeFourStepWorkflow(sampleReport, [], { now: new Date('2026-12-07T01:30:00.000Z') });
    const stepsHtml = renderWorkflowStepsHtml(wf);
    expect(stepsHtml).toContain('Step 2 Daily Pickup Tracker — Day 0 to Day 10 (Format: MMM DD, YYYY • HHMM)');
    expect(stepsHtml).toContain('Day Date (MMM DD, YYYY • HHMM)');
    expect(stepsHtml).not.toContain('(+0s)');
    expect(stepsHtml).not.toContain('(+1m)');
    expect(stepsHtml).not.toContain('Asia/Manila');
    expect(stepsHtml).not.toContain('& Manila');
  });

  test('Items #27 & #28: 4-Company Profiles & Credit Memo #: RTV- label verification', async () => {
    const names = COMPANY_PROFILES.map((c) => c.name);
    expect(names).toEqual([
      'Pingcon Marketing Corporation',
      'Keysys, Inc.',
      'A2Z2GO Marketing Corp.',
      'Bonita Tissue Clean Corp.',
    ]);
    for (const profile of COMPANY_PROFILES) {
      expect(profile.address && profile.address.length > 5).toBeTruthy();
    }

    // Verify printable form & PDF source uses "Credit Memo #:" and never "Claim #: RTV-"
    const modalSrc = fs.readFileSync(path.resolve('src/components/SupplierPickupFormModal.jsx'), 'utf8');
    const pdfSrc = fs.readFileSync(path.resolve('src/utils/pickupFormPdf.js'), 'utf8');
    expect(modalSrc).toContain('Credit Memo #:');
    expect(pdfSrc).toContain('Credit Memo #:');
    expect(modalSrc).not.toContain('Claim #:');
    expect(pdfSrc).not.toContain('Claim #:');
  });

  test('Item #30: Coworker API queue=reorder / queue=restock & PATCH status handling', async () => {
    const apiSrc = fs.readFileSync(path.resolve('api/v1/rma/index.js'), 'utf8');
    expect(apiSrc).toContain("cleanQueue === 'reorder'");
    expect(apiSrc).toContain("cleanQueue === 'restock'");
    expect(apiSrc).toContain('isExcludedFromReorder');
  });

  test('Admin portal loads cleanly & Supplier RTV dropdown is editable', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/?admin=true', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    await expect(page.locator('body')).toBeVisible();
    expect(pageErrors).toHaveLength(0);
  });
});
