import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { readSupabasePublicEnv } from './helpers/testUtils.js';
import { handleWeeklySupplierReport, handleGetWeeklySupplierReportLogs } from '../api/_lib/weeklySupplierReportHandler.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

async function parseXlsxWithExcelJs(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  expect(wb.worksheets.length).toBeGreaterThanOrEqual(1);
  const ws = wb.worksheets[0];

  let headerRowIdx = -1;
  let headers = [];
  for (let r = 1; r <= Math.min(12, ws.rowCount); r++) {
    const vals = ws.getRow(r).values.slice(1).map((v) => String(v ?? '').trim());
    if (vals.includes('RMA #') && vals.includes('Unit Price (Non-VAT, PHP)')) {
      headerRowIdx = r;
      headers = vals;
      break;
    }
  }
  expect(headerRowIdx).toBeGreaterThanOrEqual(1);

  const colIdx = (name) => headers.indexOf(name) + 1;
  const rowsByRma = new Map();
  let totalRow = null;

  for (let r = headerRowIdx + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rmaVal = String(row.getCell(colIdx('RMA #')).value ?? '').trim();
    const sectionVal = String(row.getCell(colIdx('Section')).value ?? '').trim();
    if (rmaVal.startsWith('RMA-')) {
      rowsByRma.set(rmaVal, {
        section: sectionVal,
        productName: String(row.getCell(colIdx('Product Name')).value ?? '').trim(),
        unitNonVat: Number(row.getCell(colIdx('Unit Price (Non-VAT, PHP)')).value),
        unitVat: Number(row.getCell(colIdx('Unit Price (w/ 12% VAT, PHP)')).value),
        totalNonVat: Number(row.getCell(colIdx('Total Price (Non-VAT, PHP)')).value),
        totalVat: Number(row.getCell(colIdx('Total Price (w/ 12% VAT, PHP)')).value),
        claimStatus: String(row.getCell(colIdx('Claim / Ledger Status')).value ?? '').trim(),
        refs: String(row.getCell(colIdx('Reference #(s)')).value ?? '').trim(),
        siDr: String(row.getCell(colIdx('SI / DR #(s)')).value ?? '').trim()
      });
    } else if (sectionVal === 'TOTAL' || rmaVal === 'TOTAL') {
      totalRow = {
        totalNonVat: Number(row.getCell(colIdx('Total Price (Non-VAT, PHP)')).value),
        totalVat: Number(row.getCell(colIdx('Total Price (w/ 12% VAT, PHP)')).value)
      };
    }
  }

  return { headers, rowsByRma, totalRow, rowCount: ws.rowCount };
}

function createZeroEgressWeeklyMock(page, { bulkSupplierCount = 0 } = {}) {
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
      email: 'finance2@keysysincorporated.com',
      user_metadata: { full_name: mockAdminUser.name, email: mockAdminUser.email }
    }
  };

  const liveDirectory = [
    {
      supplier_name: 'Mondelez Philippines',
      email_to: 'claims@mondelez-live.ph',
      email_cc: 'ap@mondelez-live.ph',
      email_enabled: true
    },
    {
      supplier_name: 'Unilever Foods PH',
      email_to: 'rtv@unilever-live.ph',
      email_cc: '',
      email_enabled: true
    }
  ];

  const liveReports = [
    // 1. Open pending RMA (direct price & price_with_vat)
    {
      id: 1001,
      rma_number: 'RMA-2026-10001',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez Philippines',
      name: 'Oreo Vanilla 137g',
      code: 'SKU-OREO',
      barcode: '48000010001',
      quantity: 10,
      unit_name: 'pc',
      price: 50,
      price_with_vat: 56,
      status: 'pending',
      reason: '1- Damaged Box / Damaged Packaging',
      warehouse_location: 'RTV Rack A',
      photos: [],
      created_at: '2026-12-13T02:00:00.000Z'
    },
    // 2. Resolved Debit Claim RMA (catalog fallback price + linked RTV-2026-0042-ABCD)
    {
      id: 1002,
      rma_number: 'RMA-2026-10002',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez Philippines',
      name: 'Catalog Fallback Biscuit 100g x12',
      code: 'SKU-CAT-01',
      barcode: '4800111222333',
      quantity: 2,
      unit_name: 'case',
      price: 0,
      price_with_vat: 0,
      status: 'resolved',
      disposition: 'Supplier Debit Claim',
      reason: '2- Crushed / Dented Can',
      photos: [],
      created_at: '2026-12-12T02:00:00.000Z',
      ai_document_metadata: {
        supplier_pickup: {
          disposition: 'supplier_credit',
          claim_number: 'RTV-2026-0042-ABCD',
          picked_up_at: '2026-12-14T03:00:00.000Z'
        }
      }
    },
    // 3. Resolved Supplier Replacement RMA (linked RTV-2026-0099-REPL + DR-5510)
    {
      id: 1003,
      rma_number: 'RMA-2026-10003',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez Philippines',
      name: 'Tang Orange 25g',
      code: 'SKU-TANG',
      barcode: '480077777',
      quantity: 5,
      unit_name: 'pc',
      price: 20,
      price_with_vat: 22.4,
      status: 'resolved',
      disposition: 'Supplier Replacement',
      reason: '3- Expired / Near Expiry Date',
      photos: [],
      created_at: '2026-12-11T04:00:00.000Z',
      ai_document_metadata: {
        supplier_pickup: {
          disposition: 'supplier_exchange',
          claim_number: 'RTV-2026-0099-REPL',
          picked_up_at: '2026-12-13T06:00:00.000Z'
        }
      }
    },
    // 4. Auto-Scrapped >10-day RMA (Section C — Still Held at Warehouse)
    {
      id: 1004,
      rma_number: 'RMA-2026-10004',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez Philippines',
      name: 'Toblerone 100g',
      code: 'SKU-TOB',
      barcode: '4800004',
      quantity: 4,
      unit_name: 'pc',
      price: 100,
      price_with_vat: 112,
      status: 'resolved',
      disposition: '5- Scrap / Dispose',
      warehouse_location: 'Disposal / Scrap Area',
      photos: [],
      created_at: '2026-12-01T02:00:00.000Z',
      ai_document_metadata: {
        workflow_resolution: 'scrapped_no_reorder',
        follow_up: {
          auto_disposed_at: '2026-12-12T05:00:00.000Z',
          case_status: 'auto_disposed_after_10_days'
        }
      },
      audit_trail: [{ action: 'AUTO_DISPOSED_AFTER_10_DAYS' }]
    },
    // 5. Historical 2025 Resolved RMA (only visible in All Time mode)
    {
      id: 1005,
      rma_number: 'RMA-2025-00555',
      rma_type: 'supplier_outbound',
      supplier_name: 'Mondelez Philippines',
      name: 'Legacy Historical Cracker 200g',
      code: 'SKU-HIST',
      barcode: '4800005',
      quantity: 3,
      unit_name: 'pc',
      price: 40,
      price_with_vat: 44.8,
      status: 'resolved',
      disposition: '5- Scrap / Dispose',
      photos: [],
      created_at: '2025-05-10T02:00:00.000Z',
      ai_document_metadata: {
        workflow_resolution: 'scrapped_no_reorder',
        resolved_at: '2025-05-12T02:00:00.000Z'
      }
    }
  ];

  const testReports = [
    {
      id: 2001,
      rma_number: 'RMA-TEST-2026-99001',
      rma_type: 'supplier_outbound',
      supplier_name: 'Sandbox Test Vendor Co',
      name: 'Sandbox Biscuit Pack 100g',
      code: 'SKU-SBX-01',
      barcode: '48999990001',
      quantity: 8,
      unit_name: 'pc',
      price: 50,
      price_with_vat: 56,
      status: 'pending',
      reason: '1- Damaged Box / Damaged Packaging',
      photos: [],
      created_at: '2026-12-13T02:00:00.000Z',
      ai_document_metadata: { is_test: true, test_mode: true }
    }
  ];

  // Seed 100+ suppliers when testing scalability
  const initialOverrides = {};
  if (bulkSupplierCount > 0) {
    for (let i = 1; i <= bulkSupplierCount; i++) {
      const padded = String(i).padStart(3, '0');
      const name = `Bulk Vendor ${padded} Corp`;
      const hasEmail = i % 10 !== 0;
      const emailEnabled = i % 7 !== 0;
      liveDirectory.push({
        supplier_name: name,
        email_to: hasEmail ? `claims-${padded}@vendor${padded}.ph` : '',
        email_cc: '',
        email_enabled: emailEnabled
      });
      if (i % 8 === 0) {
        initialOverrides[name.toLowerCase()] = { includedInWeekly: false, rangeMode: 'inherit' };
      }
      if (i <= bulkSupplierCount) {
        liveReports.push({
          id: 3000 + i,
          rma_number: `RMA-2026-3${padded}`,
          rma_type: 'supplier_outbound',
          supplier_name: name,
          name: `Bulk Item ${padded}`,
          code: `BLK-${padded}`,
          barcode: `4803000${padded}`,
          quantity: 2,
          unit_name: 'pc',
          price: 100,
          price_with_vat: 112,
          status: i % 2 === 0 ? 'pending' : 'resolved',
          reason: '1- Damaged Box / Damaged Packaging',
          photos: [],
          created_at: '2026-12-13T02:00:00.000Z'
        });
      }
    }
  }

  const state = {
    products: [
      {
        id: 701,
        barcode: '4800111222333',
        code: 'SKU-CAT-01',
        name: 'Catalog Fallback Biscuit 100g x12',
        supplier_name: 'Mondelez Philippines',
        price: 100,
        price_with_vat: 112,
        unit_name: 'case',
        brand_name: 'Mondelez [Pcs/Cs:12]',
        is_verified: true
      }
    ],
    reports: [...liveReports, ...testReports],
    supplierClaims: [
      {
        id: 501,
        claim_number: 'RTV-2026-0042-ABCD',
        supplier_name: 'Mondelez Philippines',
        generated_by: 'Admin',
        total_quantity: 24,
        total_claim_amount: 224,
        status: 'settled',
        deduction_si_numbers: ['SI-8801'],
        items: [{ rma_number: 'RMA-2026-10002', price: 100, price_with_vat: 112 }],
        created_at: '2026-12-14T03:00:00.000Z'
      }
    ],
    settings: {
      weekly_supplier_report_config: {
        enabled: true,
        dayOfWeek: 2,
        sendTimePht: '13:00',
        rangeMode: 'rolling_days',
        rollingDays: 7,
        includeAllActivePending: true,
        includeAutoScrappedHeldSection: true,
        supplierOverrides: initialOverrides
      },
      test_weekly_supplier_report_config: {
        enabled: true,
        dayOfWeek: 2,
        sendTimePht: '13:00',
        rangeMode: 'rolling_days',
        rollingDays: 7,
        includeAllActivePending: true,
        includeAutoScrappedHeldSection: true,
        supplierOverrides: {}
      },
      external_email_delivery_config: {
        supplierExternalEmailsEnabled: false,
        customerExternalEmailsEnabled: false
      },
      test_external_email_delivery_config: {
        supplierExternalEmailsEnabled: false,
        customerExternalEmailsEnabled: false
      },
      supplier_directory_store: liveDirectory,
      test_supplier_directory_store: [
        {
          supplier_name: 'Sandbox Test Vendor Co',
          email_to: 'vendor-sandbox@example.test',
          email_cc: '',
          email_enabled: true
        }
      ],
      customer_directory_store: [],
      test_customer_directory_store: [],
      email_recipients: { toList: ['ops@pingconmarketing.com'], baseCcList: [] },
      test_email_recipients: { toList: ['sandbox@pingconmarketing.com'], baseCcList: [] },
      test_sandbox_email: 'sandbox@pingconmarketing.com',
      replacement_ledger_meta_store: {
        'RTV-2026-0099-REPL': {
          status: 'settled',
          deduction_si_numbers: ['DR-5510'],
          updated_at: '2026-12-14T05:00:00.000Z'
        }
      },
      supplier_claims_store: [],
      voided_supplier_claims_store: []
    },
    sentMails: [],
    logsRequests: []
  };

  // In-memory Supabase adapter for real serverless handler execution
  const fakeHandlerDb = {
    from(table) {
      if (table === 'rma_settings') {
        return {
          select() {
            return {
              in(_col, keys) {
                const rows = keys
                  .filter((k) => Object.prototype.hasOwnProperty.call(state.settings, k))
                  .map((k) => ({ key: k, value: state.settings[k] }));
                return Promise.resolve({ data: rows, error: null });
              }
            };
          },
          upsert(row) {
            const list = Array.isArray(row) ? row : [row];
            for (const r of list) {
              if (r?.key) state.settings[r.key] = r.value;
            }
            return Promise.resolve({ error: null });
          }
        };
      }
      if (table === 'rma_reports') {
        const builder = {
          _filters: [],
          select() { return builder; },
          eq(col, val) { builder._filters.push((r) => r[col] === val); return builder; },
          not(col, op, val) {
            if (op === 'eq') builder._filters.push((r) => r[col] !== val);
            return builder;
          },
          or() { return builder; },
          order() { return builder; },
          limit() {
            const data = state.reports.filter((r) => builder._filters.every((fn) => fn(r)));
            return Promise.resolve({ data, error: null });
          }
        };
        return builder;
      }
      if (table === 'products') {
        return {
          select() {
            return { limit() { return Promise.resolve({ data: state.products, error: null }); } };
          }
        };
      }
      if (table === 'supplier_claims') {
        return {
          select() {
            return { limit() { return Promise.resolve({ data: state.supplierClaims, error: null }); } };
          }
        };
      }
      return {
        select() {
          return { limit() { return Promise.resolve({ data: [], error: null }); } };
        }
      };
    }
  };

  async function install() {
    await page.addInitScript(({ key, session, adminUser }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem(
          'rma_portal_admin_session',
          JSON.stringify({ ...adminUser, loggedInAt: new Date().toISOString() })
        );
        window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminUser));
      } catch {}
    }, { key: authStorageKey, session: mockSupabaseSession, adminUser: mockAdminUser });

    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();

      // Never allow live Supabase requests
      if (url.includes('.supabase.co/')) {
        if (url.includes('/auth/v1/user')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession.user) });
        }
        if (url.includes('/auth/v1/token')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
        }
        if (url.includes('/rest/v1/admin_users') || url.includes('/rest/v1/app_users')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([mockAdminUser]) });
        }
        if (url.includes('/rest/v1/rma_settings')) {
          if (method === 'GET') {
            const u = new URL(url);
            const keyParam = u.searchParams.get('key') || '';
            const allRows = Object.entries(state.settings).map(([key, value]) => ({ key, value }));
            if (keyParam.startsWith('eq.')) {
              const k = keyParam.slice(3);
              const filtered = allRows.filter((r) => r.key === k);
              return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(filtered) });
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(allRows) });
          }
          if (method === 'POST' || method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const rows = Array.isArray(body) ? body : [body];
            for (const r of rows) {
              if (r?.key) state.settings[r.key] = r.value;
            }
            return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(rows) });
          }
        }
        if (url.includes('/rest/v1/rma_reports')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.reports) });
        }
        if (url.includes('/rest/v1/products')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.products) });
        }
        if (url.includes('/rest/v1/supplier_claims')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.supplierClaims) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }

      // Mock /api/send-email* using REAL weeklySupplierReportHandler
      if (url.includes('/api/send-email')) {
        const u = new URL(url);
        const action = u.searchParams.get('action') || '';
        const queryObj = Object.fromEntries(u.searchParams.entries());

        if (action === 'weekly-supplier-report-logs') {
          state.logsRequests.push({ url, isTestMode: queryObj.isTestMode });
          let status = 200;
          let payload = {};
          await handleGetWeeklySupplierReportLogs(
            { query: queryObj, headers: {} },
            { status(s) { status = s; return this; }, json(b) { payload = b; return this; } },
            {
              supabaseClient: fakeHandlerDb,
              authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: mockAdminUser.email })
            }
          );
          return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
        }

        if (action === 'weekly-supplier-report') {
          let body = {};
          try { body = req.postDataJSON() || {}; } catch {}
          let status = 200;
          let payload = {};
          await handleWeeklySupplierReport(
            { query: queryObj, headers: {} },
            { status(s) { status = s; return this; }, json(b) { payload = b; return this; } },
            body,
            {
              supabaseClient: fakeHandlerDb,
              authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: mockAdminUser.email }),
              nowDate: new Date('2026-12-15T05:00:00.000Z'),
              smtpTransport: {
                configured: true,
                smtpUser: 'finance2@keysysincorporated.com',
                transporter: {
                  async sendMail(opts) {
                    state.sentMails.push(opts);
                    return { messageId: `mock-${state.sentMails.length}` };
                  }
                }
              }
            }
          );
          return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
        }

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, logs: [] }) });
      }

      // Mock other ancillary /api/* endpoints (IMAP sync, cron health, API keys, etc.) for zero-egress isolation
      if (url.includes('/api/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: [], logs: [] }) });
      }

      return route.continue();
    });
  }

  return { state, install };
}

test.describe('Item #75 — Weekly Consolidated Supplier Reports (Zero-Egress Deep Verification)', () => {
  test('1. Desktop Live Mode: Settings Card -> Supplier Reports, Date Range Persistence, Real ExcelJS .xlsx Parsing & Live Confirmation', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    const mock = createZeroEgressWeeklyMock(page);
    await mock.install();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });

    // 1. Navigate to Settings -> Schedules and verify compact Weekly Supplier Report summary card
    await page.locator('[data-sidebar-item="settings"]').click();
    await page.getByRole('tab', { name: /Schedules/i }).first().click();

    const summaryCard = page.getByTestId('weekly-supplier-report-card');
    await expect(summaryCard).toBeVisible();
    const openBtn = page.getByTestId('open-supplier-reports-btn');
    await expect(openBtn).toBeVisible();
    await openBtn.click();

    // 2. Verify Supplier Reports Workspace & External Paused Banner
    const workspace = page.getByTestId('supplier-reports-tab');
    await expect(workspace).toBeVisible();
    await expect(page.getByTestId('supplier-reports-external-paused-banner')).toBeVisible();

    // 3. Date Range Modes: All Time -> Persist Across Reload -> Custom Validation -> Rolling Days
    const rangeSelect = page.getByTestId('weekly-supplier-report-range-mode');
    await rangeSelect.selectOption('all_time');
    await expect(page.getByTestId('all-time-range-hint')).toBeVisible();
    await expect(page.getByTestId('weekly-supplier-report-include-open')).toBeDisabled();

    await page.getByTestId('save-schedule-defaults-btn').click();
    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Saved/i);

    // Reload and verify All Time persisted
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-sidebar-item="supplier_reports"]').click();
    await expect(page.getByTestId('supplier-reports-tab')).toBeVisible();
    await expect(page.getByTestId('weekly-supplier-report-range-mode')).toHaveValue('all_time');

    // Invalid Custom Date Range (startDate > endDate) disables Save button & shows honest inline error
    await page.getByTestId('weekly-supplier-report-range-mode').selectOption('custom');
    await page.getByTestId('weekly-supplier-report-start-date').fill('2026-12-20');
    await page.getByTestId('weekly-supplier-report-end-date').fill('2026-12-01');
    await expect(page.getByTestId('save-schedule-defaults-btn')).toBeDisabled();
    await expect(page.getByTestId('supplier-reports-schedule-panel')).toContainText(/Start Date must be on or before End Date/i);

    // Valid Custom Date Range persists across reload
    await page.getByTestId('weekly-supplier-report-start-date').fill('2026-12-10');
    await page.getByTestId('weekly-supplier-report-end-date').fill('2026-12-15');
    await page.getByTestId('save-schedule-defaults-btn').click();
    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Saved/i);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-sidebar-item="supplier_reports"]').click();
    await expect(page.getByTestId('weekly-supplier-report-range-mode')).toHaveValue('custom');
    await expect(page.getByTestId('weekly-supplier-report-start-date')).toHaveValue('2026-12-10');
    await expect(page.getByTestId('weekly-supplier-report-end-date')).toHaveValue('2026-12-15');

    // Switch back to Rolling 7 days for pricing/claims preview & .xlsx check
    await page.getByTestId('weekly-supplier-report-range-mode').selectOption('rolling_days');
    await page.getByTestId('weekly-supplier-report-rolling-days').fill('7');
    await page.getByTestId('save-schedule-defaults-btn').click();
    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Saved/i);

    // 4. Open Preview Modal for Mondelez Philippines — verify pricing, RTV- refs, Section A/B/C & single scroll
    const mondelezRow = page.locator('tbody tr', { hasText: 'Mondelez Philippines' }).first();
    await expect(mondelezRow).toBeVisible();
    await mondelezRow.getByRole('button', { name: /Preview/i }).click();

    const previewModal = page.getByTestId('supplier-report-preview-modal');
    await expect(previewModal).toBeVisible();
    await expect(previewModal).toContainText('Report Preview — Mondelez Philippines');
    await expect(previewModal).toContainText('Waiting Pickup: 1');
    await expect(previewModal).toContainText('Resolved: 2');
    await expect(previewModal).toContainText('Past-10-Day Held: 1');

    // Inspect iframe HTML for non-zero peso totals & RTV- refs (never ₱0.00 for priced items)
    const previewHtml = await previewModal.locator('iframe').getAttribute('srcdoc');
    expect(previewHtml).toContain('RTV-2026-0042-ABCD');
    expect(previewHtml).toContain('RTV-2026-0099-REPL');
    expect(previewHtml).toContain('SI-8801');
    expect(previewHtml).toContain('DR-5510');
    expect(previewHtml).toContain('Section A: Action Required');
    expect(previewHtml).toContain('Section B: Completed / Resolved RMAs');
    expect(previewHtml).toContain('Section C: Items Past the 10-Day Pickup Window');
    expect(previewHtml).not.toContain('₱0.00');

    // Download actual .xlsx from Preview Modal and parse with ExcelJS!
    const downloadPromise = page.waitForEvent('download');
    await previewModal.getByRole('button', { name: /Download \.xlsx/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/Mondelez.*\.xlsx$/i);
    const dlPath = await download.path();
    const dlBytes = await fs.readFile(dlPath);
    const parsedDownload = await parseXlsxWithExcelJs(dlBytes);

    expect(parsedDownload.rowsByRma.size).toBe(4);
    expect(parsedDownload.rowsByRma.get('RMA-2026-10001').totalVat).toBe(560);
    expect(parsedDownload.rowsByRma.get('RMA-2026-10002').totalVat).toBe(224);
    expect(parsedDownload.rowsByRma.get('RMA-2026-10002').refs).toContain('RTV-2026-0042-ABCD');
    expect(parsedDownload.rowsByRma.get('RMA-2026-10002').siDr).toContain('SI-8801');
    expect(parsedDownload.rowsByRma.get('RMA-2026-10003').totalVat).toBe(112);
    expect(parsedDownload.rowsByRma.get('RMA-2026-10003').refs).toContain('RTV-2026-0099-REPL');
    expect(parsedDownload.rowsByRma.get('RMA-2026-10004').totalVat).toBe(448);
    expect(parsedDownload.totalRow.totalVat).toBe(1344); // 560 + 224 + 112 + 448

    // 5. Click Send Report Now in Live Mode -> verify Confirmation Modal -> dispatch -> parse SMTP attachment with ExcelJS!
    await previewModal.getByRole('button', { name: /Send Report Now/i }).click();
    const confirmDialog = page.getByRole('dialog').filter({ hasText: 'Send Report to Mondelez Philippines?' });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: /Send Report Now/i }).click();

    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Sent 1 consolidated report email/i);
    expect(mock.state.sentMails.length).toBe(1);
    const liveMail = mock.state.sentMails[0];
    // External supplier emails are paused globally -> must route internally only
    expect(String(liveMail.to)).not.toContain('claims@mondelez-live.ph');
    expect(String(liveMail.html)).toContain('Intended External Recipients (Not Sent');
    expect(liveMail.attachments.length).toBe(1);

    const smtpXlsxBuf = Buffer.from(liveMail.attachments[0].content, 'base64');
    const parsedSmtp = await parseXlsxWithExcelJs(smtpXlsxBuf);
    expect(parsedSmtp.rowsByRma.size).toBe(4);
    expect(parsedSmtp.totalRow.totalVat).toBe(1344);

    // Zero horizontal overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('2. Desktop 120-Supplier Scalability: Search, Filter Pills, Pagination, Bulk Opt-In/Out & Per-Supplier Override Modal', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    const mock = createZeroEgressWeeklyMock(page, { bulkSupplierCount: 120 });
    await mock.install();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-sidebar-item="supplier_reports"]').click();
    await expect(page.getByTestId('supplier-reports-tab')).toBeVisible();

    // Verify 25 rows rendered on page 1 by default & pagination works
    const rows = page.locator('[data-testid="supplier-reports-table-section"] tbody tr');
    await expect(rows).toHaveCount(25);
    await page.getByLabel('Rows per page').selectOption('50');
    await expect(rows).toHaveCount(50);
    await page.getByLabel('Rows per page').selectOption('100');
    await expect(rows).toHaveCount(100);
    await page.getByLabel('Rows per page').selectOption('25');

    // Filter pills
    await page.getByTestId('supplier-filter-excluded').click();
    const excludedCount = await rows.count();
    expect(excludedCount).toBeGreaterThan(0);

    await page.getByTestId('supplier-filter-missing_email').click();
    expect(await rows.count()).toBeGreaterThan(0);

    await page.getByTestId('supplier-filter-has_open').click();
    expect(await rows.count()).toBeGreaterThan(0);

    await page.getByTestId('supplier-filter-all').click();

    // Search by supplier name
    const searchInput = page.getByTestId('supplier-reports-search');
    await searchInput.fill('Bulk Vendor 042');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Bulk Vendor 042 Corp');

    // Per-supplier Settings Modal -> set All Time override + Save -> verify persists after reload
    await page.getByRole('button', { name: 'Settings for Bulk Vendor 042 Corp' }).click();
    const overrideModal = page.getByTestId('supplier-override-modal');
    await expect(overrideModal).toBeVisible();
    await overrideModal.locator('select').selectOption('all_time');
    await overrideModal.getByRole('button', { name: /Save Supplier Settings/i }).click();
    await expect(overrideModal).toBeHidden();
    await expect(rows.first()).toContainText('All Time');

    // Bulk select & bulk Exclude / Include
    await searchInput.fill('Bulk Vendor 00');
    await page.getByRole('button', { name: 'Select all visible suppliers' }).click();
    const bulkBar = page.getByTestId('supplier-reports-bulk-bar');
    await expect(bulkBar).toBeVisible();
    await bulkBar.getByRole('button', { name: /Exclude from Weekly/i }).click();
    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Excluded/i);

    await page.getByRole('button', { name: 'Select all visible suppliers' }).click();
    await bulkBar.getByRole('button', { name: /Include in Weekly/i }).click();
    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Included/i);

    // Reload and verify Bulk Vendor 042 All Time override persisted
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-sidebar-item="supplier_reports"]').click();
    await page.getByTestId('supplier-reports-search').fill('Bulk Vendor 042');
    await expect(page.locator('[data-testid="supplier-reports-table-section"] tbody tr').first()).toContainText('All Time');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('3. Mobile 390x844 — Test Mode Isolation, Zero Live Email Leaks, Sandbox Dispatch & Responsive Layout', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    const mock = createZeroEgressWeeklyMock(page);
    await mock.install();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });

    // Open mobile sidebar drawer -> Settings -> Test Mode -> toggle ON -> Supplier Reports
    const menuBtn = page.getByRole('button', { name: 'Open navigation menu' });
    await menuBtn.click();
    await page.locator('[data-sidebar-item="settings"] >> visible=true').click();
    await page.getByRole('tab', { name: /Test Mode/i }).first().click();

    const testModeToggle = page.getByRole('button', { name: /Test Mode:\s*(ON|OFF)/i }).first();
    await expect(testModeToggle).toBeVisible();
    const toggleText = await testModeToggle.innerText();
    if (!/Test Mode:\s*ON/i.test(toggleText)) {
      await testModeToggle.click();
      await expect(testModeToggle).toContainText(/Test Mode:\s*ON/i);
    }

    // Navigate to Supplier Reports via mobile drawer
    await menuBtn.click();
    await page.locator('[data-sidebar-item="supplier_reports"] >> visible=true').click();

    const workspace = page.getByTestId('supplier-reports-tab');
    await expect(workspace).toBeVisible();
    await expect(page.getByTestId('supplier-reports-sandbox-banner')).toBeVisible();

    // Verify run history queried with ?isTestMode=true
    expect(mock.state.logsRequests.some((r) => r.isTestMode === 'true')).toBe(true);

    // Verify Test Mode strictly shows Sandbox Test Vendor Co and NOT Live Mondelez Philippines
    await expect(workspace).toContainText('Sandbox Test Vendor Co');
    await expect(workspace).not.toContainText('Mondelez Philippines');

    // Trigger single-supplier Send in Test Mode (no Live confirmation modal friction)
    const sendBtn = workspace.getByRole('button', { name: /^Send$/i }).first();
    await sendBtn.click();
    await expect(page.getByTestId('supplier-reports-feedback')).toContainText(/Sent 1 consolidated report email/i);

    // Strictly verify ZERO live emails leaked in Test Mode & .xlsx parses cleanly with ExcelJS
    expect(mock.state.sentMails.length).toBe(1);
    const testMail = mock.state.sentMails[0];
    expect(testMail.to).toBe('sandbox@pingconmarketing.com');
    expect(String(testMail.to)).not.toContain('mondelez');
    expect(String(testMail.cc || '')).not.toContain('mondelez');
    expect(testMail.subject).toMatch(/^\[TEST\]/);

    const testXlsxBuf = Buffer.from(testMail.attachments[0].content, 'base64');
    const parsedTestXlsx = await parseXlsxWithExcelJs(testXlsxBuf);
    expect(parsedTestXlsx.rowsByRma.size).toBe(1);
    expect(parsedTestXlsx.rowsByRma.get('RMA-TEST-2026-99001').totalVat).toBe(448); // 8 * 56

    // Check zero horizontal overflow on Mobile 390x844
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(mobileOverflow).toBeLessThanOrEqual(2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
