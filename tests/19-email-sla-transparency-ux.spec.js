import { test, expect } from '@playwright/test';

const MOCK_CUSTOMER_ROWS = [
  {
    id: 999901,
    rma_number: 'RMA-2026-09001-CUST1',
    rma_type: 'customer',
    status: 'Pending',
    disposition_status: 'Pending',
    customer_name: 'Puregold Price Club - North EDSA Branch',
    customer_branch: 'North EDSA Main Warehouse',
    customer_email: 'claims.northedsa@puregold.com.ph',
    customer_cc_emails: [],
    store_name: 'Puregold Price Club - North EDSA Branch',
    product_name: "0956P Today's Fruit Cocktail 432g x1",
    sku: '0956P',
    barcode: '4800024558503',
    quantity: 12,
    unit_price: 61.87,
    total_claim_amount: 742.44,
    defect_reason: '2- Crushed / Dented Can',
    reported_by_name: 'Maria Santos',
    reported_by_email: 'maria.santos@pingcon.com.ph',
    gps_address: 'EDSA cor. North Ave, Quezon City, Metro Manila',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_test: false,
    is_archived: false,
    ai_document_metadata: {}
  }
];

async function attachReadOnlyGuards(page, { injectCustomerMock = false } = {}) {
  await page.route('**/*', async (route) => {
    const method = route.request().method();
    const url = route.request().url();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && (url.includes('supabase.co') || url.includes('/functions/v1/'))) {
      if (!url.includes('/auth/v1/')) return route.abort();
    }
    if (injectCustomerMock && method === 'GET' && url.includes('/rest/v1/rma_reports')) {
      const response = await route.fetch();
      const ct = response.headers()['content-type'] || '';
      if (ct.includes('application/json')) {
        try {
          const json = await response.json();
          if (Array.isArray(json)) {
            return route.fulfill({ response, body: JSON.stringify([...MOCK_CUSTOMER_ROWS, ...json]) });
          }
        } catch {
          // ignore
        }
      }
      return route.fulfill({ response });
    }
    return route.continue();
  });
}

test.describe('Email & SLA Transparency UX Verification (Zero-Egress)', () => {
  test('Desktop: Supplier Claims, Timeline, Follow-Up Modal, 4-Choice Consolidated, Customer Hub, and Settings SLA', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await attachReadOnlyGuards(page, { injectCustomerMock: true });
    await page.goto('/admin', { waitUntil: 'networkidle' });

    // 1. Supplier Claims (RTV)
    await page.locator('button:has-text("Supplier Claims (RTV)")').first().click();
    await expect(page.getByTestId('supplier-external-delivery-strip')).toBeVisible({ timeout: 15_000 });

    // Open Row #2 detail modal -> verify FollowUpTimelineCard milestones & honest Step 3 label
    const row2 = page.locator('table tbody tr').nth(1);
    await expect(row2).toBeVisible({ timeout: 15_000 });
    await row2.locator('td').nth(5).click();

    const detailModal = page.locator('div.fixed', { hasText: 'RMA Details & Quick Actions' }).first();
    await expect(detailModal).toBeVisible({ timeout: 10_000 });
    await expect(detailModal.getByTestId('followup-timeline-routing-banner')).toBeVisible();
    await expect(detailModal.getByTestId('followup-email-milestones-strip')).toBeVisible();
    await expect(detailModal.getByText(/Step 3 – Pickup \/ Disposal/i)).toBeVisible();
    await expect(detailModal.getByText(/Health Hazard/i)).toHaveCount(0);

    // Open SupplierFollowUpModal from detail modal -> verify collapsed Case Close & no double checkmark
    await detailModal.getByRole('button', { name: /Edit Supplier & Email|\+ Set Supplier & Email/i }).first().click();
    const followModal = page.locator('div.fixed', { hasText: /Set Supplier & Email Details/i }).last();
    await expect(followModal).toBeVisible({ timeout: 10_000 });
    await expect(followModal.getByRole('button', { name: /✓ Case Close/i })).toHaveCount(0);
    await followModal.getByRole('button', { name: /Advanced \/ Manual Case Close/i }).click();
    await expect(followModal.getByRole('button', { name: /^Case Close$/i })).toBeVisible();
    await followModal.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(followModal).toBeHidden();
    await detailModal.getByRole('button', { name: /Done \/ Close/i }).click();
    await expect(detailModal).toBeHidden();

    // Select 2 rows -> Consolidated 4-Choice Wizard -> verify delivery strip & plural copy
    await page.locator('table tbody tr').nth(1).locator('input[type="checkbox"]').first().click();
    await page.locator('table tbody tr').nth(2).locator('input[type="checkbox"]').first().click();
    await page.locator('button:has-text("Process Consolidated Batch")').first().click();
    const wizardModal = page.locator('div.fixed', { hasText: /Consolidated Batch/i }).last();
    await expect(wizardModal).toBeVisible({ timeout: 10_000 });
    await expect(wizardModal.getByTestId('wizard-external-delivery-strip')).toBeVisible();
    await expect(wizardModal.getByText(/What do you want to do with these 2 items\?/i)).toBeVisible();
    await expect(wizardModal.getByText(/Expiry Date:/i)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(wizardModal).toBeHidden();

    // 2. Customer Hub & Dispatch Pickup Modal
    await page.locator('button[data-sidebar-item="customer_reports"]').first().click();
    await expect(page.getByTestId('customer-external-delivery-strip')).toBeVisible({ timeout: 15_000 });
    await page.locator('table tbody tr button:has-text("Dispatch Pickup")').first().click();
    const dispatchModal = page.locator('div.fixed', { hasText: /Dispatch Pickup Team/i }).last();
    await expect(dispatchModal).toBeVisible({ timeout: 10_000 });
    await expect(dispatchModal.getByTestId('confirm-dispatch-pickup-btn')).toBeVisible();
    await dispatchModal.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(dispatchModal).toBeHidden();

    // 3. System Settings -> Schedules & 10-Day SLA
    await page.locator('button:has-text("System Settings")').first().click();
    await page.locator('button:has-text("Schedules & 10-Day SLA")').first().click();
    await expect(page.locator('input[aria-label="Customer Hub Default Follow-Up Enabled"]')).toHaveCount(0);
    await expect(page.getByTestId('sla-external-delivery-crosslink')).toBeVisible();
    await page.getByTestId('sla-external-delivery-crosslink').getByRole('button', { name: /Manage in Email & Recipients/i }).click();
    await expect(page.getByText(/External Email Delivery Controls/i).first()).toBeVisible();

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(pageErrors).toEqual([]);
  });

  test('Mobile (390x844): Customer Hub switches to mobile cards without horizontal clipping', async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: 'https://localhost:5173',
      ignoreHTTPSErrors: true,
      storageState: 'tests/.auth/admin.json',
      viewport: { width: 390, height: 844 }
    });
    const page = await ctx.newPage();
    await attachReadOnlyGuards(page, { injectCustomerMock: true });
    await page.goto('/admin', { waitUntil: 'networkidle' });

    await page.locator('button[aria-label="Open navigation menu"]').first().click();
    await page.locator('[data-testid="admin-sidebar-mobile-drawer"] button[data-sidebar-item="customer_reports"]').first().click();

    await expect(page.getByTestId('customer-external-delivery-strip')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('customer-hub-mobile-cards')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('table')).toHaveCount(0);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  });
});
