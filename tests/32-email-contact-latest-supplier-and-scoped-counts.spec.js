import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

function buildSeededReports() {
  const reports = [];
  const baseMs = Date.parse('2026-12-17T06:00:00Z');
  let idCounter = 1;

  // 167 Live Active Supplier RTVs (oldest created_at — previously evicted past row #200!)
  for (let i = 0; i < 167; i++) {
    const isMulti = i === 0;
    reports.push({
      id: idCounter++,
      rma_number: `RMA-2026-${String(1000 + i).padStart(4, '0')}`,
      rma_type: 'supplier_outbound',
      barcode: `480010000${String(i).padStart(4, '0')}`,
      code: isMulti ? 'SKU-LATEST-01' : `SKU-RTV-${i}`,
      name: isMulti ? 'Latest Delivery Test Item 500g' : `Supplier RTV Item #${i + 1}`,
      quantity: 2,
      total_quantity: 2,
      supplier_name: isMulti ? 'Newest Delivery Corp' : 'Acme Distribution Corp',
      po_number: isMulti ? 'PO-NEWEST-99' : `PO-2026-${i}`,
      price: 100,
      price_with_vat: 112,
      unit_name: 'pc',
      status: 'pending',
      reason: '1- Damaged Box / Damaged Packaging',
      photos: ['https://drive.google.com/uc?id=photo-rtv'],
      ai_document_metadata: isMulti
        ? {
            receiving_lookup: {
              matched_sku: 'SKU-LATEST-01',
              selection_mode: 'latest_multi',
              selected_supplier_name: 'Newest Delivery Corp',
              delivered_at: '2026-12-15T04:00:00Z',
              po_number: 'PO-NEWEST-99',
              matched_suppliers: [
                {
                  supplier_id: 1,
                  supplier_name: 'Newest Delivery Corp',
                  delivered_at: '2026-12-15T04:00:00Z',
                  po_number: 'PO-NEWEST-99',
                  delivery_count: 2
                },
                {
                  supplier_id: 2,
                  supplier_name: 'Older Delivery Co',
                  delivered_at: '2026-12-01T04:00:00Z',
                  po_number: 'PO-OLD-11',
                  delivery_count: 1
                }
              ]
            }
          }
        : {},
      created_at: new Date(baseMs - (200 + i) * 60_000).toISOString()
    });
  }

  // 20 Live Active Customer Inbound RMAs
  for (let i = 0; i < 20; i++) {
    reports.push({
      id: idCounter++,
      rma_number: `RMA-2026-${String(2000 + i).padStart(4, '0')}`,
      rma_type: 'customer_inbound',
      barcode: `480020000${String(i).padStart(4, '0')}`,
      code: `SKU-CUST-${i}`,
      name: `Customer Return Item #${i + 1}`,
      quantity: 1,
      total_quantity: 1,
      supplier_name: null,
      store_branch: 'SM Hypermarket North',
      price: 80,
      price_with_vat: 89.6,
      unit_name: 'pc',
      status: 'pending',
      reason: '1- Damaged Box / Damaged Packaging',
      photos: ['https://drive.google.com/uc?id=photo-cust'],
      ai_document_metadata: {},
      created_at: new Date(baseMs - (120 + i) * 60_000).toISOString()
    });
  }

  // 40 Archived / Trashed RMAs (newer timestamps than Supplier RTVs!)
  for (let i = 0; i < 40; i++) {
    const isTrashed = i % 2 === 0;
    reports.push({
      id: idCounter++,
      rma_number: `RMA-2026-${String(3000 + i).padStart(4, '0')}`,
      rma_type: 'supplier_outbound',
      barcode: `480030000${String(i).padStart(4, '0')}`,
      name: isTrashed ? `Trashed Item #${i + 1}` : `Archived Item #${i + 1}`,
      quantity: 1,
      supplier_name: 'Archived Vendor Inc',
      status: 'pending',
      ai_document_metadata: isTrashed
        ? { is_trashed: true, trashed_at: new Date(baseMs - 3600_000).toISOString() }
        : { is_archived: true, archived_at: new Date(baseMs - 3600_000).toISOString() },
      created_at: new Date(baseMs - (60 + i) * 60_000).toISOString()
    });
  }

  // 60 Test Mode Sandbox RMAs (newest timestamps — would previously evict 60 Live Supplier RTVs!)
  for (let i = 0; i < 60; i++) {
    reports.push({
      id: idCounter++,
      rma_number: `RMA-TEST-${String(4000 + i).padStart(4, '0')}`,
      rma_type: 'supplier_outbound',
      barcode: `480040000${String(i).padStart(4, '0')}`,
      name: `Sandbox Test Item #${i + 1}`,
      quantity: 1,
      supplier_name: 'Sandbox Vendor Corp',
      status: 'pending',
      notes: '[TEST_MODE] Sandbox Return',
      ai_document_metadata: { is_test: true, test_mode: true },
      created_at: new Date(baseMs - i * 60_000).toISOString()
    });
  }

  return reports;
}

function filterReportsByPostgrestUrl(allReports, parsedUrl) {
  const qs = decodeURIComponent(parsedUrl.search || '');
  const isArchiveTrashQuery =
    qs.includes('ai_document_metadata->>is_trashed.eq.true') &&
    qs.includes('ai_document_metadata->>is_archived.eq.true');
  const isTestActiveQuery =
    !isArchiveTrashQuery &&
    qs.includes('rma_number.ilike.RMA-TEST-%') &&
    qs.includes('ai_document_metadata->>is_trashed=isdistinct.true');
  const isLiveActiveQuery =
    !isArchiveTrashQuery &&
    !isTestActiveQuery &&
    qs.includes('ai_document_metadata->>is_test=isdistinct.true') &&
    qs.includes('ai_document_metadata->>is_trashed=isdistinct.true');

  const isTrashed = (r) => Boolean(r?.ai_document_metadata?.is_trashed);
  const isArchived = (r) => Boolean(r?.ai_document_metadata?.is_archived) && !isTrashed(r);
  const isTest = (r) =>
    Boolean(r?.ai_document_metadata?.is_test || r?.ai_document_metadata?.test_mode) ||
    /^RMA-TEST-/i.test(String(r?.rma_number || '')) ||
    String(r?.notes || '').includes('[TEST_MODE]');

  let rows = allReports.filter((r) => r.status !== 'deleted');
  if (isArchiveTrashQuery) {
    rows = rows.filter((r) => isTrashed(r) || isArchived(r));
  } else if (isTestActiveQuery) {
    rows = rows.filter((r) => !isTrashed(r) && !isArchived(r) && isTest(r));
  } else if (isLiveActiveQuery) {
    rows = rows.filter((r) => !isTrashed(r) && !isArchived(r) && !isTest(r));
  }

  const rmaTypeParam = parsedUrl.searchParams.get('rma_type') || '';
  if (rmaTypeParam === 'eq.supplier_outbound') {
    rows = rows.filter((r) => r.rma_type === 'supplier_outbound');
  } else if (qs.includes('rma_type.eq.customer_inbound')) {
    rows = rows.filter((r) => !r.rma_type || r.rma_type === 'customer_inbound');
  }

  const limitParam = Number(parsedUrl.searchParams.get('limit') || 0);
  const totalCount = rows.length;
  const sliced = limitParam > 0 ? rows.slice(0, limitParam) : rows;
  const scopeLabel = isArchiveTrashQuery
    ? 'archive_trash'
    : isTestActiveQuery
      ? 'test_active'
      : isLiveActiveQuery
        ? 'live_active'
        : 'all';

  return { rows: sliced, totalCount, scopeLabel };
}

function setupZeroEgressMocks(page, state) {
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

  const routeReady = page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('supabase.co/auth/v1/')) {
      if (url.includes('/user')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession.user) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
    }

    if (url.includes('supabase.co/rest/v1/')) {
      const parsed = new URL(url);
      const table = parsed.pathname.split('/rest/v1/')[1]?.split('?')[0] || '';
      const accept = req.headers()['accept'] || '';
      const isSingle = accept.includes('application/vnd.pgrst.object+json');

      if (table === 'admin_users' || table === 'rma_users') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockAdminUser : [mockAdminUser]) });
      }
      if (table === 'rma_reports') {
        const { rows, totalCount, scopeLabel } = filterReportsByPostgrestUrl(state.reports, parsed);
        state.reportRequests.push({ method, scope: scopeLabel, count: totalCount, returned: method === 'HEAD' ? 0 : rows.length });
        const contentRange = totalCount > 0 ? `0-${Math.max(rows.length - 1, 0)}/${totalCount}` : '*/0';
        if (method === 'HEAD') {
          return route.fulfill({
            status: 200,
            headers: { 'content-range': contentRange, 'access-control-expose-headers': 'content-range' },
            body: ''
          });
        }
        if (method === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'content-range': contentRange, 'access-control-expose-headers': 'content-range' },
            body: JSON.stringify(isSingle ? (rows[0] || null) : rows)
          });
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
    }

    if (url.includes('/api/send-email')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    }

    return route.continue();
  });

  return { authStorageKey, mockAdminUser, mockSupabaseSession, routeReady };
}

test.describe('Batch Verification: Email-Only Contact, Latest Delivery Supplier & Scoped Report Counts', () => {
  test('1. Public Portal enforces email-only contact with Mail icon and rejects phone numbers', async ({ page }) => {
    const state = { reports: [], reportRequests: [] };
    const { authStorageKey, mockAdminUser, mockSupabaseSession, routeReady } = setupZeroEgressMocks(page, state);
    await routeReady;

    // Seed an unlocked portal session + a legacy phone number in localStorage to verify sanitization on load
    await page.addInitScript(({ key, session, admin }) => {
      window.localStorage.setItem(key, JSON.stringify(session));
      window.localStorage.setItem('rma_portal_admin_session', JSON.stringify(admin));
      window.localStorage.setItem('rma_reporter_contact', '09171234567');
      window.localStorage.setItem('rma_reporter_name', 'Juan Dela Cruz');
    }, { key: authStorageKey, session: mockSupabaseSession, admin: mockAdminUser });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const emailInput = page.getByTestId('public-reporter-email-input');
    await expect(emailInput).toBeVisible({ timeout: 20_000 });
    await expect(emailInput).toHaveAttribute('type', 'email');
    await expect(emailInput).toHaveAttribute('placeholder', 'Email Address *');
    // Stale phone number from localStorage must be cleared (not pre-filled)
    await expect(emailInput).toHaveValue('');

    // Verify Mail icon is rendered (and NO Phone icon) inside the reporter email wrapper
    const inputWrapper = emailInput.locator('..');
    await expect(inputWrapper.locator('svg.lucide-mail')).toBeVisible();
    await expect(inputWrapper.locator('svg.lucide-phone')).toHaveCount(0);

    // Entering a phone number shows inline email validation error and does NOT persist to localStorage
    await emailInput.fill('09171234567');
    await expect(page.getByTestId('public-reporter-email-error')).toContainText(/valid email address/i);
    const savedWhileInvalid = await page.evaluate(() => window.localStorage.getItem('rma_reporter_contact'));
    expect(savedWhileInvalid).toBeNull();

    // Entering a valid email clears the error and persists to localStorage
    await emailInput.fill('juan.delacruz@pingconmarketing.com');
    await expect(page.getByTestId('public-reporter-email-error')).toHaveCount(0);
    const savedValid = await page.evaluate(() => window.localStorage.getItem('rma_reporter_contact'));
    expect(savedValid).toBe('juan.delacruz@pingconmarketing.com');
  });

  test('2 & 3. Scoped report queries keep Supplier RTVs at exact 167, lazy-load Archive/Trash & Sandbox, and show Latest Delivery supplier badge', async ({ page }) => {
    const state = {
      reports: buildSeededReports(),
      reportRequests: []
    };
    const { authStorageKey, mockAdminUser, mockSupabaseSession, routeReady } = setupZeroEgressMocks(page, state);
    await routeReady;

    await page.addInitScript(({ key, session, admin }) => {
      window.localStorage.setItem(key, JSON.stringify(session));
      window.localStorage.setItem('rma_portal_admin_session', JSON.stringify(admin));
      window.localStorage.setItem('rma_portal_active_tab', 'supplier_claims');
    }, { key: authStorageKey, session: mockSupabaseSession, admin: mockAdminUser });

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });

    // KPI 3: Supplier RTVs must show exact 167 (NOT evicted by 60 Test Mode + 40 Archive/Trash rows!)
    await expect(page.getByTestId('kpi-supplier-rtvs-count')).toHaveText('167', { timeout: 20_000 });
    await expect(page.getByTestId('kpi-customer-inbound-count')).toHaveText('20');

    // Routine Live load must have ZERO GET requests for test_active or archive_trash
    const getTestBefore = state.reportRequests.filter((r) => r.method === 'GET' && r.scope === 'test_active');
    const getArchiveBefore = state.reportRequests.filter((r) => r.method === 'GET' && r.scope === 'archive_trash');
    expect(getTestBefore.length).toBe(0);
    expect(getArchiveBefore.length).toBe(0);

    // HEAD count queries populated Archive & Trash (40) and Test Mode Sandbox (60) badges with 0 row payloads
    const headArchive = state.reportRequests.filter((r) => r.method === 'HEAD' && r.scope === 'archive_trash');
    const headTest = state.reportRequests.filter((r) => r.method === 'HEAD' && r.scope === 'test_active');
    expect(headArchive.length).toBeGreaterThanOrEqual(1);
    expect(headTest.length).toBeGreaterThanOrEqual(1);

    // Navigate to Supplier Claims (RTV) tab and verify Latest Delivery badge & multi-supplier switcher
    await page.getByRole('button', { name: /Supplier Claims \(RTV\)/i }).first().click();
    const firstRow = page.locator('text=RMA-2026-1000').first();
    await expect(firstRow).toBeVisible({ timeout: 15_000 });
    await firstRow.click();

    await expect(page.getByTestId('quick-rma-multi-supplier-pill')).toContainText('Latest Delivery (1 of 2 receiving suppliers)', { timeout: 15_000 });
    await expect(page.getByTestId('quick-rma-matched-supplier-select')).toHaveValue('Newest Delivery Corp');
    // Close QuickRMAActionModal cleanly
    const closeBtn = page.locator('div.fixed.inset-0.z-50 button').filter({ has: page.locator('svg.lucide-x') }).first();
    await closeBtn.click();
    await expect(page.getByTestId('quick-rma-multi-supplier-pill')).toHaveCount(0);

    // Verify sidebar badges from HEAD counts BEFORE lazy-loading
    const archiveBtn = page.locator('button[data-sidebar-item="archive_trash"]');
    const sandboxBtn = page.locator('button[data-sidebar-item="sandbox"]');
    await expect(archiveBtn).toContainText('40');
    await expect(sandboxBtn).toContainText('60');

    // Click Archive & 30-Day Trash Bin in sidebar -> lazy-loads archive_trash scope on demand
    await archiveBtn.click();
    await expect.poll(() => state.reportRequests.filter((r) => r.method === 'GET' && r.scope === 'archive_trash').length, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);

    // Click Test Mode Sandbox in sidebar -> lazy-loads test_active scope on demand
    await sandboxBtn.click();
    await expect.poll(() => state.reportRequests.filter((r) => r.method === 'GET' && r.scope === 'test_active').length, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);

    // Return to Supplier RTVs -> KPI count is STILL exact 167!
    await page.locator('button[data-sidebar-item="supplier_claims"]').click();
    await expect(page.getByTestId('kpi-supplier-rtvs-count')).toHaveText('167');
  });
});
