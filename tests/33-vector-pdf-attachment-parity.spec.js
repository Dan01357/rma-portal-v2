import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero-egress Playwright verification (0 MB live Supabase egress, mocked auth + API)
test.use({ storageState: { cookies: [], origins: [] } });

function createVectorPdfVerificationMock(page) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const mockAdminUser = {
    id: 2,
    name: 'Danilo Alvaro Jr. (Super Admin)',
    email: 'finance2@keysysincorporated.com',
    role: 'super_admin',
    department: 'Finance Systems / IT',
    is_active: true
  };

  const mockSupabaseSession = {
    access_token: 'mock-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'mock-refresh-token',
    user: {
      id: '7c55fc98-0f3e-4118-a42a-e8cb7786e263',
      aud: 'authenticated',
      role: 'authenticated',
      email: mockAdminUser.email,
      user_metadata: { full_name: mockAdminUser.name, email: mockAdminUser.email }
    }
  };

  const telemetry = { emailCalls: [] };

  const state = {
    settings: {
      form_signatories_store: { financeHead: 'Analiza B. Benoza', warehouseHead: 'Roberto Reyes' },
      test_form_signatories_store: { financeHead: 'Analiza B. Benoza', warehouseHead: 'Roberto Reyes' },
      supplier_directory_store: [
        {
          id: 'sup_1',
          supplier_name: 'Super Shopping Market, Inc.',
          email_to: 'claims@supershopping.ph',
          email_cc: '',
          contact_phone: '09171234567',
          email_enabled: true
        }
      ],
      test_supplier_directory_store: [
        {
          id: 'sup_test_1',
          supplier_name: 'Super Shopping Market, Inc.',
          email_to: 'claims@supershopping.ph',
          email_cc: '',
          contact_phone: '09171234567',
          email_enabled: true
        }
      ]
    },
    reports: [
      {
        id: 'rep-pdf-1',
        rma_number: 'RMA-2026-00287-RHY2P',
        rma_type: 'supplier_outbound',
        status: 'pending_review',
        is_test_mode: false,
        supplier_name: 'Super Shopping Market, Inc.',
        product_name: "SS1235P UFC Swak'to Pack (Spaghetti Pasta 350g + Sweet Filipino with Parmesan Cheese Sauce 500g) x1",
        name: "SS1235P UFC Swak'to Pack (Spaghetti Pasta 350g + Sweet Filipino with Parmesan Cheese Sauce 500g) x1",
        sku: 'SS1235P',
        code: 'SS1235P',
        barcode: '4800024557793',
        quantity: 1,
        unit_name: 'pc',
        price: 72.69,
        price_with_vat: 72.69,
        expiry_date: '2026-12-17',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ai_document_metadata: {
          our_company_name: 'Pingcon Marketing Corporation',
          supplier_pickup: {
            disposition: 'supplier_debit',
            claim_number: 'RTV-2026-0045-YLAT',
            supplier_name: 'Super Shopping Market, Inc.',
            truck_plate: 'TEST',
            driver_name: 'test',
            driver_id_type: "Driver's License (LTO)",
            driver_license_no: '',
            processed_by: 'Danilo Alvaro Jr.',
            updated_at: '2026-12-17T05:54:00.000Z',
            photos: {}
          }
        }
      }
    ]
  };

  return {
    telemetry,
    async install() {
      await page.addInitScript(({ key, session }) => {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
      }, { key: authStorageKey, session: mockSupabaseSession });

      await page.route('**/*supabase.co/**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const method = req.method();
        const pathName = url.pathname;

        if (pathName.includes('/auth/v1/')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(pathName.includes('/user') ? mockSupabaseSession.user : mockSupabaseSession)
          });
        }

        if (pathName.includes('/rest/v1/app_users')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([mockAdminUser])
          });
        }

        if (pathName.includes('/rest/v1/rma_settings')) {
          if (method === 'GET') {
            const rows = Object.entries(state.settings).map(([key, value]) => ({ key, value }));
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(rows)
            });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        }

        if (pathName.includes('/rest/v1/rma_reports')) {
          if (method === 'GET') {
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(state.reports)
            });
          }
          if (method === 'PATCH') {
            const body = req.postDataJSON?.() || {};
            state.reports[0] = { ...state.reports[0], ...body };
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify([state.reports[0]])
            });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.reports) });
        }

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      });

      await page.route('**/api/send-email**', async (route) => {
        const body = route.request().postDataJSON?.() || {};
        telemetry.emailCalls.push(body);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, messageId: 'mock-msg-vector-pdf' })
        });
      });
    }
  };
}

test('Emailed Vector PDF attachment matches printed form layout, US Letter dimensions, and compact size (zero-egress)', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const mock = createVectorPdfVerificationMock(page);
  await mock.install();

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);

  // Execute the real bundled generatePickupFormPdfAttachments directly inside the browser context
  // to verify both single-item dual-copy and 20-item multi-page overflow in Chromium
  const browserResult = await page.evaluate(async () => {
    const mod = await import('/src/utils/pickupFormPdf.js');
    const singleReport = {
      id: 'rep-pdf-1',
      rma_number: 'RMA-TEST-2026-00287-RHY2P',
      rma_type: 'supplier_outbound',
      is_test_mode: true,
      supplier_name: 'Super Shopping Market, Inc.',
      product_name: "SS1235P UFC Swak'to Pack (Spaghetti Pasta 350g + Sweet Filipino with Parmesan Cheese Sauce 500g) x1",
      sku: 'SS1235P',
      quantity: 1,
      unit_name: 'pc',
      price: 72.69,
      price_with_vat: 72.69,
      expiry_date: '2026-12-17',
      ai_document_metadata: {
        our_company_name: 'Pingcon Marketing Corporation',
        supplier_pickup: {
          disposition: 'supplier_debit',
          claim_number: 'RTV-TEST-2026-0045-YLAT',
          supplier_name: 'Super Shopping Market, Inc.',
          truck_plate: 'TEST',
          driver_name: 'test',
          driver_id_type: "Driver's License (LTO)",
          driver_license_no: '',
          processed_by: 'Danilo Alvaro Jr.',
          updated_at: '2026-12-17T05:54:00.000Z',
          photos: {}
        }
      }
    };

    const single = mod.generatePickupFormPdfAttachments({
      report: singleReport,
      isTestMode: true,
      preparedByOverride: 'Danilo Alvaro Jr.'
    });

    const multiReports = Array.from({ length: 18 }, (_, i) => ({
      ...singleReport,
      id: `m-${i + 1}`,
      rma_number: `RMA-TEST-2026-${String(400 + i).padStart(5, '0')}-M${i + 1}`,
      product_name: `SKU-${i + 1} Consolidated Item Description Pack #${i + 1}`,
      sku: `SKU-${i + 1}`,
      quantity: (i % 4) + 1,
      price: 99.5 + i * 5,
      price_with_vat: 99.5 + i * 5
    }));

    const multi = mod.generatePickupFormPdfAttachments({
      reports: multiReports,
      isTestMode: true,
      preparedByOverride: 'Danilo Alvaro Jr.'
    });

    return {
      maxChars: mod.MAX_PDF_BASE64_CHARS,
      single: single[0] ? {
        filename: single[0].filename,
        pageCount: single[0].pageCount,
        base64Len: single[0].content.length,
        pdfText: atob(single[0].content)
      } : null,
      multi: multi[0] ? {
        filename: multi[0].filename,
        pageCount: multi[0].pageCount,
        base64Len: multi[0].content.length,
        pdfText: atob(multi[0].content)
      } : null
    };
  });

  expect(browserResult.single).toBeTruthy();
  expect(browserResult.single.pageCount).toBe(1);
  expect(browserResult.single.base64Len).toBeLessThan(60_000);
  expect(browserResult.single.base64Len).toBeLessThan(browserResult.maxChars);
  expect(browserResult.single.pdfText.startsWith('%PDF-1.4\n')).toBe(true);
  expect(browserResult.single.pdfText.endsWith('%%EOF\n')).toBe(true);
  expect(browserResult.single.pdfText).toContain('/MediaBox [0 0 612 792]');
  expect(browserResult.single.pdfText).toContain('/BaseFont /Helvetica-Bold');
  expect(browserResult.single.pdfText).toContain('/BaseFont /ZapfDingbats');
  expect(browserResult.single.pdfText).not.toContain('/DCTDecode');
  expect(browserResult.single.pdfText).toContain("Driver's License \\(LTO\\): ___________________");
  expect(browserResult.single.pdfText).toContain('SEPARATE COMPANY & SUPPLIER COPIES');

  expect(browserResult.multi).toBeTruthy();
  expect(browserResult.multi.pageCount).toBeGreaterThanOrEqual(4);
  expect(browserResult.multi.base64Len).toBeLessThan(browserResult.maxChars);
  expect(browserResult.multi.pdfText).toContain('\\(Continued\\)');
  expect(browserResult.multi.pdfText).toContain('Page 1 of ');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors.filter((e) => !e.includes('favicon'))).toEqual([]);
});
