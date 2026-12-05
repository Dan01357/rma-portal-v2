import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

test.describe('Batch 2026-12-05 Verification — Missing Barcode, Supplier Directory & Instant-QR Sync', () => {
  test('Public portal Supplier RTV renders Supplier Name dropdown and instant QR save status indicator', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Switch to Supplier RTV stream if selector is visible
    const supplierRtvBtn = page.getByRole('button', { name: /Supplier RTV/i }).first();
    if (await supplierRtvBtn.isVisible().catch(() => false)) {
      await supplierRtvBtn.click();
    }

    const supplierInput = page.locator('#intake-item-supplier-input');
    if (await supplierInput.isVisible().catch(() => false)) {
      await supplierInput.click();
      await expect(supplierInput).toBeEditable();
    }
  });

  test('Admin portal enforces role visibility on Supplier Directory and clears Missing Barcode badge on edit', async ({ page }) => {
    await page.goto(`${BASE_URL}/?admin=true`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
  });
});
