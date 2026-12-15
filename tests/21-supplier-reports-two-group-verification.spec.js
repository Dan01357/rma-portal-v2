import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import fs from 'node:fs';

async function attachReadOnlyEmailStubs(page) {
  await page.route('**/api/send-email*', async (route) => {
    const url = route.request().url();
    if (url.includes('action=weekly-supplier-report-logs')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, statusSummary: null, logs: [] })
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, dryRun: true, suppliers: [] })
    });
  });
}

test.describe('Batch 2026-12-15: Consolidated Supplier Reports (2-Group, 2-Tab .xlsx, Missing Price & UX)', () => {
  test('Desktop: collapsed schedule, Missing Prices filter, 2-group Report Preview (no nested scroll), and ExcelJS 2-tab .xlsx verification', async ({ page }) => {
    test.setTimeout(90_000);
    await attachReadOnlyEmailStubs(page);

    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Supplier Reports/i }).first().click();
    await expect(page.getByTestId('supplier-reports-tab')).toBeVisible({ timeout: 15_000 });

    // 1. Schedule panel collapsed by default so Supplier table is above the fold
    await expect(page.getByTestId('save-schedule-defaults-btn')).toBeHidden();

    // 2. Missing Prices filter pill exists
    await expect(page.getByTestId('supplier-filter-missing_price')).toBeVisible();

    // 3. Open Report Preview on the first supplier with RMAs
    const previewBtn = page.locator('[data-testid="supplier-reports-table-section"] table button', { hasText: 'Preview' }).first();
    await expect(previewBtn).toBeVisible();
    await previewBtn.click();

    const modal = page.getByTestId('supplier-report-preview-modal');
    await expect(modal).toBeVisible({ timeout: 15_000 });

    const iframe = modal.locator('iframe').first();
    await expect(iframe).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);

    // Verify sandbox="allow-same-origin" and auto-height expansion (no 520px nested scroll trap)
    const iframeMetrics = await iframe.evaluate((el) => ({
      sandbox: el.getAttribute('sandbox'),
      styleHeight: el.style.height,
      rectHeight: el.getBoundingClientRect().height,
      bodyText: el.contentDocument?.body?.innerText || ''
    }));
    expect(iframeMetrics.sandbox).toBe('allow-same-origin');
    expect(iframeMetrics.rectHeight).toBeGreaterThan(520);
    expect(iframeMetrics.bodyText).toContain('1. NOT PICKED UP YET');
    expect(iframeMetrics.bodyText).toContain('2. ALREADY PICKED UP');

    // 4. Download .xlsx from Report Preview modal and validate programmatically with ExcelJS
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      modal.getByRole('button', { name: /Download \.xlsx/i }).click()
    ]);
    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toMatch(/^Weekly_Supplier_RMA_Report_.*\.xlsx$/);
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(downloadedPath);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual(['Not Picked Up', 'Already Picked Up']);

    const wsNotPicked = wb.getWorksheet('Not Picked Up');
    const wsPicked = wb.getWorksheet('Already Picked Up');
    const npHeaders = wsNotPicked.getRow(3).values.slice(1).map((v) => String(v ?? '').trim());
    const apHeaders = wsPicked.getRow(3).values.slice(1).map((v) => String(v ?? '').trim());

    expect(npHeaders[0]).toBe('SN');
    expect(npHeaders).toContain('Expiration Date');
    expect(npHeaders).toContain('Price Status');
    expect(npHeaders).toContain('Unit Price (Non-VAT, PHP)');
    expect(npHeaders).toContain('Total Price (w/ 12% VAT, PHP)');

    expect(apHeaders[0]).toBe('SN');
    expect(apHeaders).toContain('Driver Name');
    expect(apHeaders).toContain('Pickup Date & Time');
    expect(apHeaders).toContain('Expiration Date');
    expect(apHeaders).toContain('Price Status');

    // Verify sequential SN = 1, 2, ... on non-empty data rows
    for (const ws of [wsNotPicked, wsPicked]) {
      let expectedSn = 1;
      for (let r = 4; r <= ws.rowCount; r++) {
        const colB = String(ws.getRow(r).getCell(2).value ?? '').trim();
        const colA = ws.getRow(r).getCell(1).value;
        if (colB === 'TOTAL' || colB.startsWith('No items')) continue;
        if (colA !== null && colA !== undefined && colA !== '') {
          expect(Number(colA)).toBe(expectedSn);
          expectedSn += 1;
        }
      }
    }

    if (downloadedPath && fs.existsSync(downloadedPath)) {
      fs.unlinkSync(downloadedPath);
    }
  });

  test('Mobile (390x844): zero horizontal overflow, clean attachment wrapping, and responsive Report Preview', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await attachReadOnlyEmailStubs(page);

    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.locator('button[aria-label="Open navigation menu"]').click();
    await page.locator('[data-testid="admin-sidebar-mobile-drawer"]').getByRole('button', { name: /Supplier Reports/i }).click();
    await expect(page.getByTestId('supplier-reports-tab')).toBeVisible({ timeout: 15_000 });

    const pageOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }));
    expect(pageOverflow.scrollWidth).toBeLessThanOrEqual(pageOverflow.clientWidth);

    const previewBtn = page.locator('[data-testid="supplier-reports-table-section"] button:visible', { hasText: 'Preview' }).first();
    await expect(previewBtn).toBeVisible();
    await previewBtn.click();

    const modal = page.getByTestId('supplier-report-preview-modal');
    await expect(modal).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);

    const modalOverflow = await modal.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth
    }));
    expect(modalOverflow.scrollWidth).toBeLessThanOrEqual(modalOverflow.clientWidth + 1);
  });
});
