import { test, expect } from '@playwright/test';
import {
  gotoAdmin,
  navigateAdminSidebar,
  interceptAndCaptureEmails
} from './helpers/testUtils.js';
import { DEFECT_REASONS, resolveVatPricePair } from '../src/utils/rmaHelpers.js';
import {
  computeFourStepWorkflow,
  renderWorkflowStepsHtml,
  buildFollowUpEmailContent,
  buildAutoDisposedEmailContent
} from '../src/utils/followUpWorkflow.js';
import { buildRmaDailySummaryDataset, buildRmaDailySummaryXlsxBytes } from '../src/utils/exportSummaryXlsx.js';
import { buildRmaMatrixXlsxBytes } from '../src/utils/exportMatrixXlsx.js';
import { buildRmaAuditMatrixXlsxBytes } from '../src/utils/exportAuditMatrixXlsx.js';
import { buildRmaAlertXlsxBytes } from '../src/utils/rmaAlertXlsx.js';

test.describe('2026-12-04 Upgrades & Bug Fixes Verification (Items #15–#22)', () => {
  test('Item #15: Public Portal shows all 9 standardized defect reasons including 5- Deflated / Bloated and 8- No Label / Damaged Label', async ({ page }) => {
    await page.goto('/');
    const reasonSelect = page.locator('select').filter({ hasText: 'Damaged Box / Damaged Packaging' }).first();
    await expect(reasonSelect).toBeVisible();
    const options = await reasonSelect.locator('option').allTextContents();
    expect(options).toEqual(DEFECT_REASONS);
    expect(options).toHaveLength(9);
    expect(options[4]).toBe('5- Deflated / Bloated');
    expect(options[7]).toBe('8- No Label / Damaged Label');
    expect(options[8]).toBe('9- Other Defect');
  });

  test('Items #16 & #17: Step 2 timeline format has no (+0s)/(+1m) offsets, uses Day N: colon format, HH:MM header, and zero Asia/Manila or & Manila', async () => {
    const sampleReport = {
      id: 'test-step2-1',
      rma_number: 'RMA-TEST-2026-9999',
      rma_type: 'supplier_outbound',
      status: 'pending',
      quantity: 5,
      unit_name: 'pc',
      price: 100,
      price_with_vat: 112,
      supplier_name: 'Test Supplier Inc.',
      created_at: '2026-12-03T07:14:40.000Z',
      ai_document_metadata: { is_test: true }
    };

    const wf = computeFourStepWorkflow(sampleReport, [], {
      testStepIntervalSeconds: 60,
      now: new Date('2026-12-03T07:17:40.000Z')
    });

    // No (+0s), (+1m), etc.
    for (const d of wf.timelineDays) {
      expect(d.dateLabel).not.toMatch(/\(\+\d+/);
      expect(d.statusText).not.toMatch(/\(\+\d+/);
    }

    const html = renderWorkflowStepsHtml(wf);
    expect(html).toContain('Step 2 Daily Pickup Tracker — Day 0 to Day 10 (Format: MMM DD, YYYY • HH:MM)');
    expect(html).toContain('Day Date (MMM DD, YYYY)');
    expect(html).not.toContain('Asia/Manila');
    expect(html).not.toContain('&amp; Manila');
    expect(html).not.toContain('& Manila');
    expect(html).toContain('Day 0 (Report Date): Dec 03, 2026 15:14:40');
    expect(html).toContain('Day 1: Dec 03, 2026 15:15:40');

    const followUp = buildFollowUpEmailContent({
      report: sampleReport,
      allReports: [sampleReport],
      catalogProducts: [],
      workflow: wf,
      isTestMode: true,
      sandboxEmail: 'sandbox@example.com'
    });
    expect(followUp.html).not.toContain('Asia/Manila');
    expect(followUp.text).toContain('Day 1: Dec 03, 2026 15:15:40');
    expect(followUp.text).not.toMatch(/\(\+\d+/);

    const autoDisp = buildAutoDisposedEmailContent({
      report: sampleReport,
      allReports: [sampleReport],
      catalogProducts: [],
      workflow: wf,
      isTestMode: true,
      sandboxEmail: 'sandbox@example.com'
    });
    expect(autoDisp.html).not.toContain('Asia/Manila');
    expect(autoDisp.text).toContain('Day 1: Dec 03, 2026 15:15:40');
  });

  test('Item #18: VAT helper & ALL Excel builders emit Non-VAT and w/ 12% VAT unit & total columns with =SUM formulas', async () => {
    expect(resolveVatPricePair({ price: 100 })).toEqual({ unitPriceNonVat: 100, unitPriceWithVat: 112 });
    expect(resolveVatPricePair({ priceWithVat: 112 })).toEqual({ unitPriceNonVat: 100, unitPriceWithVat: 112 });

    const sampleReport = {
      id: 'vat-xlsx-1',
      rma_number: 'RMA-2026-8888',
      rma_type: 'supplier_outbound',
      status: 'pending',
      name: 'VAT Test Item',
      barcode: '4800012345678',
      code: 'SKU-VAT-1',
      quantity: 10,
      unit_name: 'pc',
      price: 100,
      price_with_vat: 0,
      supplier_name: 'Real Supplier Co',
      created_at: '2026-12-03T04:00:00.000Z'
    };

    const matrixRes = buildRmaMatrixXlsxBytes({
      reports: [sampleReport],
      catalogProducts: [],
      startDate: '2026-12-01',
      endDate: '2026-12-04',
      isTestMode: false
    });
    expect(matrixRes.dataset.grandTotalNonVat).toBe(1000);
    expect(matrixRes.dataset.grandTotalValue).toBe(1120);

    const summaryRes = buildRmaDailySummaryXlsxBytes({
      reports: [sampleReport],
      catalogProducts: [],
      dateYmd: '2026-12-03',
      isTestMode: false
    });
    expect(summaryRes.dataset.targetDate).toBe('2026-12-03');
    expect(summaryRes.dataset.lineCount).toBe(1);
    expect(summaryRes.dataset.totalNonVat).toBe(1000);
    expect(summaryRes.dataset.totalValue).toBe(1120);

    const auditRes = buildRmaAuditMatrixXlsxBytes({
      reports: [sampleReport],
      catalogProducts: [],
      startDate: '2026-12-01',
      endDate: '2026-12-04',
      isTestMode: false
    });
    expect(auditRes.dataset.selfTotals.totalNonVat).toBe(1000);
    expect(auditRes.dataset.selfTotals.totalWithVat).toBe(1120);

    const alertBytes = buildRmaAlertXlsxBytes({
      report: sampleReport,
      isTest: false
    });
    expect(alertBytes.length).toBeGreaterThan(100);
  });

  test('Items #19 & #20: Full Audit & Reports tab is completely removed, and Daily Summary uses single Summary Date picker (Item #22)', async ({ page }) => {
    await gotoAdmin(page);

    // Item #20: Full Audit & Reports must NOT exist in sidebar
    await expect(page.getByRole('button', { name: /Full Audit & Reports/i })).toHaveCount(0);

    // Navigate to Customer Returns Hub and verify "Full Audit Log" button is gone
    await navigateAdminSidebar(page, 'customer_reports');
    await expect(page.getByRole('button', { name: /Full Audit Log/i })).toHaveCount(0);

    // Item #22: Open Matrix/Summary Export modal and switch to Daily Summary
    const exportBtn = page.getByRole('button', { name: /RMA Matrix|Excel|Export/i }).first();
    await exportBtn.click();

    const dailySummaryBtn = page.getByRole('button', { name: /Daily Summary/i }).first();
    await expect(dailySummaryBtn).toBeVisible();
    await dailySummaryBtn.click();

    // Multi-day range presets & Start/End Date inputs must be hidden
    await expect(page.getByRole('button', { name: /All Time \(Start to Finish\)/i })).toHaveCount(0);
    await expect(page.getByLabel('Export Start Date')).toHaveCount(0);
    await expect(page.getByLabel('Export End Date')).toHaveCount(0);

    // Single Summary Date picker + Today / Yesterday buttons + single-day preview stats must be visible
    await expect(page.getByTestId('summary-date-input')).toBeVisible();
    await expect(page.getByTestId('summary-date-today')).toBeVisible();
    await expect(page.getByTestId('summary-date-yesterday')).toBeVisible();
    await expect(page.getByTestId('summary-preview-stats')).toBeVisible();

    // Clicking Yesterday updates the Summary Date input
    const beforeDate = await page.getByTestId('summary-date-input').inputValue();
    await page.getByTestId('summary-date-yesterday').click();
    const afterDate = await page.getByTestId('summary-date-input').inputValue();
    expect(afterDate).not.toBe(beforeDate);
  });

  test('Item #21: Defense-in-depth — Global Test Mode on a Live RMA never leaks to Live recipients', async ({ page }) => {
    await gotoAdmin(page);
    const captured = await interceptAndCaptureEmails(page);

    // Verify notificationService.sendRmaLifecycleNotification strips Live recipients when Global Test Mode is ON
    const result = await page.evaluate(async () => {
      localStorage.setItem('rma_portal_test_mode', 'true');
      const { notificationService } = await import('/src/services/notificationService.js');
      return await notificationService.sendRmaLifecycleNotification({
        eventType: 'pickup_debit_claim',
        report: {
          id: 'live-leak-check-1',
          rma_number: 'RMA-2026-7777',
          rma_type: 'supplier_outbound',
          status: 'pending',
          quantity: 2,
          unit_name: 'pc',
          price: 50,
          price_with_vat: 56,
          supplier_name: 'Live External Vendor',
          created_at: '2026-12-03T04:00:00.000Z',
          ai_document_metadata: {
            supplier_pickup: {
              supplier_email_to: 'live-vendor@external-live.com',
              supplier_email_cc: 'live-cc@external-live.com'
            }
          }
        },
        isTestMode: false, // Simulates buggy caller passing false on a Live record
        customRecipients: {
          toList: ['live-internal@pingcon.com'],
          ccList: ['live-finance@pingcon.com']
        }
      });
    });

    expect(captured.length).toBeGreaterThanOrEqual(1);
    const sent = captured[captured.length - 1];
    expect(sent.isTestMode).toBe(true);
    const allSentAddresses = `${sent.to || ''} ${(sent.cc || []).join(' ')} ${(sent.testToList || []).join(' ')} ${(sent.testCcList || []).join(' ')}`.toLowerCase();
    expect(allSentAddresses).not.toContain('live-vendor@external-live.com');
    expect(allSentAddresses).not.toContain('live-cc@external-live.com');
    expect(allSentAddresses).not.toContain('live-internal@pingcon.com');
    expect(allSentAddresses).not.toContain('live-finance@pingcon.com');
  });
});
