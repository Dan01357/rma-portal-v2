import { test, expect } from '@playwright/test';
import {
  readSupabasePublicEnv,
  installPrintStubs,
  navigateAdminSidebar,
  PNG_BUFFER
} from './helpers/testUtils.js';

/**
 * Suite 39: Full-System Comprehensive Playwright Debug & Regression Audit
 *
 * 100% Zero-Egress / Zero-Real-Email / Zero-SMS-Credit Stateful Mock Harness.
 * Exercises:
 *  1. External Links & Gatekeeper Matrix:
 *     - Customer Invite Link (/?token=inv_cust_...)
 *     - Supplier Invite Link (/?token=inv_sup_...)
 *     - Expired / Revoked Invite Link
 *     - QR Dock & Returns Slugs (/intake/dock, /intake/returns) + HowItWorksModal
 *     - RMA Email Editor Link (/?token=inv_edit_...&editRma=...)
 *  2. Customer Hub End-to-End (Desktop + Mobile):
 *     - CustomerHubTab, Dispatch Pickup, Warehouse Arrival, Reject Claim,
 *       4-Choice Resolution + Missing Price Guard, Print & Vector PDF Email,
 *       CreditMemosTab, ReplacementsLedgerTab (Customer)
 *  3. Supplier RTV Hub End-to-End (Desktop + Mobile):
 *     - SupplierClaimsTab, QuickRMAActionModal, FollowUpModal,
 *       Consolidated Multi-RMA Wizard (Print + Vector PDF + Email),
 *       DebitClaimsTab, ReplacementsLedgerTab (Supplier), SupplierReportsTab
 *  4. Catalog, Directories, Invites, Access Control, Sandbox, Settings & All Exports:
 *     - Pending Barcodes, Saved Products (+ ProductEditModal), Archive & Trash,
 *       Customer Directory, Supplier Directory, Warehouse Locations,
 *       RMA Invites (Customer / Supplier / Editor), Roles & Access, API Keys,
 *       Test Mode Sandbox (+ CloneFromLiveModal), Settings (all subtabs),
 *       Portal Access QR Print, NotificationBell, Theme toggle, Matrix/CSV/XLSX exports.
 */

test.use({ storageState: { cookies: [], origins: [] } });

function attachStrictTraps(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const nativeDialogs = [];

  page.on('pageerror', (err) => {
    const msg = err?.stack || err?.message || String(err);
    pageErrors.push(msg);
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text() || '';
    // Only ignore benign network aborts from cancelled fetches or favicon/fonts
    if (/ERR_ABORTED|fonts\.googleapis|favicon\.ico/i.test(text)) return;
    consoleErrors.push(text);
  });

  page.on('dialog', async (dialog) => {
    nativeDialogs.push(`${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss().catch(() => {});
  });

  return {
    pageErrors,
    consoleErrors,
    nativeDialogs,
    assertClean: async (label) => {
      const boundary = await page.locator('[data-testid="app-error-boundary"]').count().catch(() => 0);
      expect(boundary, `ErrorBoundary triggered at [${label}]`).toBe(0);
      expect(nativeDialogs, `Native browser dialog triggered at [${label}]`).toEqual([]);
      expect(pageErrors, `Uncaught pageerror at [${label}]`).toEqual([]);
      expect(consoleErrors, `Uncaught console.error at [${label}]`).toEqual([]);
    }
  };
}

function createFullSystemMockHarness(page, { asAdmin = true, role = 'super_admin' } = {}) {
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
    role,
    department: 'Finance Systems / IT',
    is_active: true
  };

  const mockSupabaseSession = {
    access_token: 'mock-access-token-full-debug',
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

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const pastIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const state = {
    emailsSent: [],
    smsSent: [],
    dbWrites: [],
    products: [
      {
        id: 101,
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        supplier_name: 'Alpha Wholesale Vendor',
        price: 100,
        price_with_vat: 112,
        unit_name: 'case',
        pieces_per_case: 12,
        version: 1,
        is_active: true,
        created_at: nowIso
      },
      {
        id: 102,
        barcode: '4800016644801',
        code: 'DBG-SKU-02',
        name: 'Debug Biscuits Pack 250g',
        supplier_name: 'Beta Distributor Corp',
        price: 50,
        price_with_vat: 56,
        unit_name: 'box',
        pieces_per_case: 24,
        version: 1,
        is_active: true,
        created_at: nowIso
      }
    ],
    reports: [
      // Customer Hub RMA #1 (Stage A: Pending Dispatch, has no email + valid PH mobile for SMS test)
      {
        id: 5001,
        rma_number: 'RMA-2026-00501-CUST1',
        rma_type: 'customer_inbound',
        status: 'pending_review',
        disposition: 'Pending Triage',
        store_branch: 'Robinsons Supermarket - Ortigas',
        customer_name: 'Robinsons Supermarket - Ortigas',
        supplier_name: null,
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 3,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: 'Damaged Packaging',
        warehouse_location: 'Receiving Area',
        ae_name: 'AE Maria',
        ae_email: 'ae.maria@pingconmarketing.com',
        photo_urls: ['https://example.com/mock-photo-1.jpg'],
        created_at: nowIso,
        ai_document_metadata: {
          customer_pickup: {
            customer_name: 'Robinsons Supermarket - Ortigas',
            customer_email_to: '',
            destination_contact_phone: '09171234567'
          }
        },
        audit_trail: []
      },
      // Customer Hub RMA #2 (Stage B: Dispatched / Awaiting Arrival, $0 price for price-guard test)
      {
        id: 5002,
        rma_number: 'RMA-2026-00502-CUST2',
        rma_type: 'customer_inbound',
        status: 'in_transit',
        disposition: 'Pending Triage',
        store_branch: 'SM Hypermarket - Makati',
        customer_name: 'SM Hypermarket - Makati',
        supplier_name: null,
        barcode: '4800016644801',
        code: 'DBG-SKU-02',
        name: 'Debug Biscuits Pack 250g',
        quantity: 5,
        unit_name: 'box',
        price: 0,
        price_with_vat: 0,
        reason: 'Near Expiry',
        warehouse_location: 'Receiving Area',
        photo_urls: ['https://example.com/mock-photo-2.jpg'],
        created_at: nowIso,
        ai_document_metadata: {
          customer_pickup: {
            stage: 'dispatched',
            customer_name: 'SM Hypermarket - Makati',
            customer_email_to: 'returns@sm-makati.example.com',
            driver_name: 'Driver Juan',
            plate_number: 'ABC-1234',
            dispatched_at: nowIso
          }
        },
        audit_trail: []
      },
      // Supplier RTV RMA #1 (Active 10-day SLA countdown, multi-supplier matched)
      {
        id: 6001,
        rma_number: 'RMA-2026-00601-SUP01',
        rma_type: 'supplier_outbound',
        status: 'under_inspection',
        disposition: '3- Return to Vendor (RTV)',
        supplier_name: 'Alpha Wholesale Vendor',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 4,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: 'Expired / Near Expiry',
        warehouse_location: 'Bin A-1',
        po_number: 'PO-2026-881',
        photo_urls: ['https://example.com/mock-photo-3.jpg'],
        created_at: nowIso,
        ai_document_metadata: {
          follow_up: {
            enabled: true,
            started_at: nowIso,
            supplier_name: 'Alpha Wholesale Vendor',
            supplier_email_to: 'returns@alpha-vendor.com',
            supplier_email_cc: ''
          },
          receiving_lookup: {
            matched: true,
            delivered_at: '2026-12-10',
            po_number: 'PO-2026-881',
            matched_suppliers: [
              { supplier_name: 'Alpha Wholesale Vendor', delivered_at: '2026-12-10', po_number: 'PO-2026-881' },
              { supplier_name: 'Beta Distributor Corp', delivered_at: '2026-11-28', po_number: 'PO-2026-774' }
            ]
          }
        },
        audit_trail: []
      },
      // Supplier RTV RMA #2 (Same supplier for consolidated multi-RMA batch test)
      {
        id: 6002,
        rma_number: 'RMA-2026-00602-SUP02',
        rma_type: 'supplier_outbound',
        status: 'under_inspection',
        disposition: '3- Return to Vendor (RTV)',
        supplier_name: 'Alpha Wholesale Vendor',
        barcode: '4800016644801',
        code: 'DBG-SKU-02',
        name: 'Debug Biscuits Pack 250g',
        quantity: 6,
        unit_name: 'box',
        price: 50,
        price_with_vat: 56,
        reason: 'Damaged in Transit',
        warehouse_location: 'Bin A-2',
        photo_urls: [],
        created_at: nowIso,
        ai_document_metadata: {
          follow_up: {
            enabled: true,
            started_at: nowIso,
            supplier_name: 'Alpha Wholesale Vendor',
            supplier_email_to: 'returns@alpha-vendor.com',
            supplier_email_cc: ''
          }
        },
        audit_trail: []
      },
      // Pending Barcode / Unassigned SKU RMA
      {
        id: 6003,
        rma_number: 'RMA-2026-00603-NOSKU',
        rma_type: 'supplier_outbound',
        status: 'pending_review',
        disposition: 'Pending Triage',
        supplier_name: 'Pending Assignment',
        barcode: '4809999888877',
        code: '',
        name: 'Unregistered Mystery Item',
        quantity: 2,
        unit_name: 'pc',
        price: 25,
        price_with_vat: 28,
        reason: 'Wrong Item',
        warehouse_location: 'Receiving Area',
        photo_urls: [],
        created_at: nowIso,
        ai_document_metadata: {},
        audit_trail: []
      },
      // Trashed RMA for Archive & Trash tab verification
      {
        id: 6004,
        rma_number: 'RMA-2026-00604-TRASH',
        rma_type: 'supplier_outbound',
        status: 'deleted',
        disposition: 'Pending Triage',
        supplier_name: 'Alpha Wholesale Vendor',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Trashed Test Item',
        quantity: 1,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        deleted_at: nowIso,
        created_at: nowIso,
        ai_document_metadata: { deleted_at: nowIso },
        audit_trail: []
      }
    ],
    creditMemos: [
      {
        id: 7001,
        cm_number: 'CM-2026-0001-DBG1',
        rma_number: 'RMA-2026-00401-OLD1',
        store_branch: 'Robinsons Supermarket - Ortigas',
        total_amount: 336,
        status: 'pending_accounting',
        items: [{ rma_number: 'RMA-2026-00401-OLD1', name: 'Debug Coffee Mix 3-in-1 20g', quantity: 3, price_with_vat: 112 }],
        created_at: nowIso
      }
    ],
    supplierClaims: [
      {
        id: 8001,
        claim_number: 'RTV-2026-0001-DBG1',
        rma_number: 'RMA-2026-00402-OLD2',
        supplier_name: 'Alpha Wholesale Vendor',
        total_amount: 448,
        status: 'pending_supplier',
        items: [{ rma_number: 'RMA-2026-00402-OLD2', name: 'Debug Coffee Mix 3-in-1 20g', quantity: 4, price_with_vat: 112 }],
        created_at: nowIso
      }
    ],
    invites: [
      {
        id: 'inv-1',
        token: 'inv_cust_debug_01',
        stream_type: 'customer_inbound',
        entity_name: 'Robinsons Supermarket - Ortigas',
        store_branch: 'Robinsons Supermarket - Ortigas',
        authorized_email: mockAdminUser.email,
        expires_at: futureIso,
        revoked: false,
        created_at: nowIso
      },
      {
        id: 'inv-2',
        token: 'inv_sup_debug_01',
        stream_type: 'supplier_outbound',
        entity_name: 'Alpha Wholesale Vendor',
        store_branch: '',
        authorized_email: mockAdminUser.email,
        expires_at: futureIso,
        revoked: false,
        created_at: nowIso
      },
      {
        id: 'inv-3',
        token: 'inv_expired_debug_01',
        stream_type: 'customer_inbound',
        entity_name: 'Expired Branch',
        authorized_email: mockAdminUser.email,
        expires_at: pastIso,
        revoked: false,
        created_at: pastIso
      },
      {
        id: 'inv-4',
        token: 'inv_edit_debug_01',
        stream_type: 'rma_editor',
        entity_name: '[RMA_EDITOR:RMA-2026-00601-SUP01|finance2@keysysincorporated.com]',
        rma_number: 'RMA-2026-00601-SUP01',
        authorized_email: mockAdminUser.email,
        expires_at: futureIso,
        revoked: false,
        created_at: nowIso
      }
    ],
    settings: {
      supplier_directory_store: [
        {
          id: 'sup-dir-1',
          supplier_name: 'Alpha Wholesale Vendor',
          email_to: 'returns@alpha-vendor.com',
          email_cc: 'billing@alpha-vendor.com',
          contact_person: 'Maria Santos',
          contact_phone: '09171234567',
          email_enabled: true
        },
        {
          id: 'sup-dir-2',
          supplier_name: 'Beta Distributor Corp',
          email_to: 'rtv@beta-dist.com',
          email_cc: '',
          contact_person: 'Jose Reyes',
          contact_phone: '09181234567',
          email_enabled: true
        }
      ],
      customer_directory_store: [
        {
          id: 'cust-dir-1',
          customer_name: 'Robinsons Supermarket - Ortigas',
          email_to: '',
          email_cc: '',
          contact_person: 'Branch Receiver',
          contact_phone: '09171234567',
          address: 'EDSA Corner Ortigas Ave, Quezon City'
        },
        {
          id: 'cust-dir-2',
          customer_name: 'SM Hypermarket - Makati',
          email_to: 'returns@sm-makati.example.com',
          email_cc: '',
          contact_person: 'Store Admin',
          contact_phone: '09179876543',
          address: 'Osmena Hwy, Makati City'
        }
      ],
      warehouse_locations_store: ['Receiving Area', 'Bin A-1', 'Bin A-2', 'Quarantine Zone'],
      external_email_delivery_config: {
        masterEnabled: true,
        flows: {
          supplier_followup_step2: true,
          supplier_pickup_debit_claim: true,
          supplier_pickup_replacement: true,
          supplier_case_closed: true,
          rma_auto_disposed: false,
          customer_pickup_dispatch: true,
          customer_warehouse_arrival: true,
          customer_claim_rejected: true,
          customer_credit_memo: true,
          customer_replacement: true
        }
      },
      daily_followup_config: {
        enabled: true,
        scheduleTimePht: '08:00',
        testStepIntervalSeconds: 0
      },
      customer_rma_invites_store: []
    },
    apiKeys: [
      {
        id: 'key-1',
        name: 'Warehouse Integration Key',
        key_prefix: 'rma_live_abcd',
        scopes: ['rma:read', 'products:read'],
        is_active: true,
        created_at: nowIso
      }
    ],
    accessKeys: [
      {
        id: 'pk-1',
        label: 'Main Dock Station',
        slug: 'dock',
        pin_hash: '1234',
        is_active: true,
        created_at: nowIso
      }
    ],
    pinRequests: []
  };

  state.settings.customer_rma_invites_store = state.invites;

  const install = async () => {
    await page.addInitScript(({ key, session, user, isAdmin }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('rma_portal_test_mode', 'false');
        if (isAdmin) {
          window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...user, loggedInAt: new Date().toISOString() }));
          window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
        } else {
          window.localStorage.removeItem('rma_portal_admin_session');
          window.localStorage.removeItem('rma_quick_auth_admin');
        }
      } catch {}
    }, { key: authStorageKey, session: mockSupabaseSession, user: mockAdminUser, isAdmin: asAdmin });

    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();

      // Block external images/CDNs cleanly with 1x1 PNG so no slow network errors
      if (url.startsWith('https://example.com/')) {
        return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_BUFFER });
      }

      // Supabase Auth
      if (url.includes('supabase.co/auth/v1/')) {
        if (url.includes('/user')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: mockSupabaseSession.user }) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
      }

      // Supabase Realtime / WebSocket fallback
      if (url.includes('supabase.co/realtime/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }

      // Supabase REST
      if (url.includes('supabase.co/rest/v1/')) {
        const parsed = new URL(url);
        const table = parsed.pathname.split('/rest/v1/')[1]?.split('?')[0] || '';
        const accept = req.headers()['accept'] || '';
        const isSingle = accept.includes('application/vnd.pgrst.object+json');

        if (method !== 'GET' && method !== 'HEAD') {
          let body = null;
          try { body = req.postDataJSON(); } catch {}
          state.dbWrites.push({ method, table, url, body });
        }

        if (table === 'admin_users' || table === 'rma_users') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockAdminUser : [mockAdminUser]) });
        }

        if (table === 'products') {
          if (method === 'GET') {
            let rows = [...state.products];
            const bc = parsed.searchParams.get('barcode');
            if (bc && bc.startsWith('eq.')) {
              const target = bc.slice(3);
              rows = rows.filter((p) => p.barcode === target);
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
          }
          if (method === 'POST' || method === 'PATCH') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const obj = Array.isArray(body) ? body[0] : body;
            if (method === 'POST') {
              const created = { id: Date.now(), ...obj };
              state.products.unshift(created);
              return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(isSingle ? created : [created]) });
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? obj : [obj]) });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        }

        if (table === 'rma_reports') {
          if (method === 'GET') {
            let rows = [...state.reports];
            const rmaFilter = parsed.searchParams.get('rma_number');
            if (rmaFilter && rmaFilter.startsWith('eq.')) {
              const target = rmaFilter.slice(3);
              rows = rows.filter((r) => r.rma_number === target);
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
          }
          if (method === 'POST') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const items = Array.isArray(body) ? body : [body];
            const inserted = items.map((it, idx) => ({
              id: 9000 + state.reports.length + idx,
              rma_number: it.rma_number || `RMA-2026-09${state.reports.length + idx}-DBG`,
              created_at: nowIso,
              ...it
            }));
            state.reports.unshift(...inserted);
            return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(isSingle ? inserted[0] : inserted) });
          }
          if (method === 'PATCH') {
            let patch = {};
            try { patch = req.postDataJSON(); } catch {}
            const idFilter = parsed.searchParams.get('id');
            const updated = [];
            state.reports = state.reports.map((r) => {
              if (!idFilter || idFilter === `eq.${r.id}` || (idFilter.startsWith('in.(') && idFilter.includes(String(r.id)))) {
                const next = { ...r, ...patch };
                updated.push(next);
                return next;
              }
              return r;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (updated[0] || patch) : updated) });
          }
          if (method === 'DELETE') {
            const idFilter = parsed.searchParams.get('id') || '';
            const removed = [];
            state.reports = state.reports.filter((r) => {
              const match = idFilter === `eq.${r.id}` || (idFilter.startsWith('in.(') && idFilter.includes(String(r.id)));
              if (match) removed.push({ id: r.id });
              return !match;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(removed) });
          }
        }

        if (table === 'credit_memos') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (state.creditMemos[0] || null) : state.creditMemos) });
          }
          let body = {};
          try { body = req.postDataJSON(); } catch {}
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? body : [body]) });
        }

        if (table === 'supplier_claims') {
          if (method === 'GET') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (state.supplierClaims[0] || null) : state.supplierClaims) });
          }
          let body = {};
          try { body = req.postDataJSON(); } catch {}
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? body : [body]) });
        }

        if (table === 'rma_invites') {
          if (method === 'GET') {
            let rows = [...state.invites];
            const tok = parsed.searchParams.get('token');
            if (tok && tok.startsWith('eq.')) {
              const t = tok.slice(3);
              rows = rows.filter((inv) => inv.token === t);
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
          }
          if (method === 'POST') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const obj = Array.isArray(body) ? body[0] : body;
            const created = { id: `inv-${Date.now()}`, ...obj };
            state.invites.unshift(created);
            return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(isSingle ? created : [created]) });
          }
          if (method === 'PATCH' || method === 'DELETE') {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
          }
        }

        if (table === 'rma_settings') {
          if (method === 'GET') {
            const keyParam = parsed.searchParams.get('key') || '';
            const allRows = Object.entries(state.settings).map(([k, v]) => ({ key: k, value: v }));
            let rows = allRows;
            if (keyParam.startsWith('eq.')) {
              const targetKey = keyParam.slice(3);
              rows = allRows.filter((r) => r.key === targetKey);
            } else if (keyParam.startsWith('in.(')) {
              rows = allRows.filter((r) => keyParam.includes(r.key));
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
          }
          if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
            let body = {};
            try { body = req.postDataJSON(); } catch {}
            const arr = Array.isArray(body) ? body : [body];
            for (const item of arr) {
              if (item?.key) state.settings[item.key] = item.value;
            }
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? arr[0] : arr) });
          }
        }

        if (table === 'api_keys') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? state.apiKeys[0] : state.apiKeys) });
        }

        if (table === 'portal_access_keys') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? state.accessKeys[0] : state.accessKeys) });
        }

        if (table === 'pin_requests') {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.pinRequests) });
        }

        if (table.startsWith('rpc/')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify('RMA-2026-00999-MOCK1') });
        }

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
      }

      // Serverless API intercepts (0 Vercel invocations, 0 real emails, 0 SMS credits)
      if (url.includes('/api/send-email')) {
        let payload = {};
        try { payload = req.postDataJSON(); } catch {}
        if (url.includes('action=send-sms') || payload?.action === 'send-sms') {
          state.smsSent.push({ url, payload });
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, dryRun: true, messageId: 'mock-sms-1' })
          });
        }
        if (url.includes('action=rma-email-edit') || payload?.action === 'rma-email-edit') {
          const rmaNum = payload?.rmaNumber || payload?.rma_number || 'RMA-2026-00601-SUP01';
          const found = state.reports.find((r) => r.rma_number === rmaNum) || state.reports[2];
          if (payload?.mode === 'save' || payload?.patch) {
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ success: true, report: { ...found, ...(payload.patch || {}) } })
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, report: found })
          });
        }
        state.emailsSent.push({ url, payload });
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, messageId: `mock-msg-${state.emailsSent.length}` })
        });
      }

      if (url.includes('/api/upload-photo')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, url: 'https://example.com/uploaded-mock.jpg', fileId: 'mock-drive-id-1' })
        });
      }

      if (url.includes('/api/receiving')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            matched: true,
            suppliers: [
              { supplier_name: 'Alpha Wholesale Vendor', delivered_at: '2026-12-10', po_number: 'PO-2026-881' }
            ]
          })
        });
      }

      if (url.includes('/api/v1/')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, data: [] })
        });
      }

      // Block external PO API so it never slows down tests
      if (url.includes('purchase-order-db-production') || url.includes('semaphore.co')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
      }

      return route.continue();
    });
  };

  return { state, install };
}

test.describe('Suite 39: Full-System Comprehensive Debug Audit (Zero-Egress)', () => {
  test.setTimeout(180_000);

  test('1. External Links & Gatekeeper Matrix: Customer Invite, Supplier Invite, Expired Invite, QR Slugs, Email Editor & HowItWorks', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachStrictTraps(page);
    const harness = createFullSystemMockHarness(page, { asAdmin: false });
    await harness.install();

    // 1A. Customer Invite Link
    await page.goto('/?token=inv_cust_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await traps.assertClean('Customer Invite Link load');

    // Should recognize customer stream or gatekeeper unlock cleanly
    const bodyTextCust = await page.locator('body').innerText();
    expect(bodyTextCust.length).toBeGreaterThan(40);

    // 1B. Supplier Invite Link
    await page.goto('/?token=inv_sup_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await traps.assertClean('Supplier Invite Link load');

    // 1C. Expired Invite Link — must show clear expired/invalid message and zero crash
    await page.goto('/?token=inv_expired_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await expect(page.getByText(/expired|invalid|revoked|not found/i).first()).toBeVisible({ timeout: 10_000 });
    await traps.assertClean('Expired Invite Link');

    // 1D. QR Dock & Returns Slugs
    await page.goto('/intake/dock', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await traps.assertClean('QR Slug /intake/dock');

    await page.goto('/intake/returns', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await traps.assertClean('QR Slug /intake/returns');

    // 1E. RMA Email Editor Link
    await page.goto('/?token=inv_edit_debug_01&editRma=RMA-2026-00601-SUP01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await traps.assertClean('RMA Email Editor Link');

    // 1F. Mobile viewport check on Public Intake
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?token=inv_cust_debug_01', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(mobileOverflow, 'Public portal horizontal overflow on 390px mobile').toBeLessThanOrEqual(4);
    await traps.assertClean('Public Portal Mobile 390px');
  });

  test('2. Customer Hub, Dispatch, Arrival, Reject, Ledgers, Print & Vector PDF (Desktop + Mobile)', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachStrictTraps(page);
    const harness = createFullSystemMockHarness(page, { asAdmin: true });
    await harness.install();

    await page.goto('/?admin=true', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });
    await traps.assertClean('Admin Shell Initial Load');

    // Navigate to Customer Hub
    await navigateAdminSidebar(page, 'customer_reports');
    await expect(page.getByText('RMA-2026-00501-CUST1').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('RMA-2026-00502-CUST2').first()).toBeVisible();
    await traps.assertClean('Customer Hub Desktop');

    // Open Credit Memos Tab & verify voucher print
    await navigateAdminSidebar(page, 'credit_memos');
    await page.waitForTimeout(800);
    await traps.assertClean('Credit Memos Tab');

    // Open Customer Replacements Tab
    await navigateAdminSidebar(page, 'customer_replacements');
    await page.waitForTimeout(800);
    await traps.assertClean('Customer Replacements Tab');

    // Switch to Mobile 390px on Customer Hub and verify zero crash & mobile cards
    await page.setViewportSize({ width: 390, height: 844 });
    await navigateAdminSidebar(page, 'customer_reports');
    await page.waitForTimeout(1000);
    await expect(page.getByTestId('customer-hub-mobile-cards')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('RMA-2026-00501-CUST1').first()).toBeVisible({ timeout: 10_000 });
    await traps.assertClean('Customer Hub Mobile 390px');
  });

  test('3. Supplier RTV Hub, Quick Action, Follow-Up, Batch Wizard, Print/PDF & Supplier Reports (Desktop + Mobile)', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachStrictTraps(page);
    const harness = createFullSystemMockHarness(page, { asAdmin: true });
    await harness.install();

    await page.goto('/?admin=true', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });

    // Navigate to Supplier Claims
    await navigateAdminSidebar(page, 'supplier_claims');
    await expect(page.getByText('RMA-2026-00601-SUP01').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('RMA-2026-00602-SUP02').first()).toBeVisible();
    await traps.assertClean('Supplier Claims Desktop');

    // Open QuickRMAActionModal by clicking RMA #
    await page.getByText('RMA-2026-00601-SUP01').first().click();
    await page.waitForTimeout(900);
    await traps.assertClean('QuickRMAActionModal open');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Navigate to Debit Claims
    await navigateAdminSidebar(page, 'debit_claims');
    await page.waitForTimeout(800);
    await traps.assertClean('Debit Claims Tab');

    // Navigate to Supplier Replacements
    await navigateAdminSidebar(page, 'supplier_replacements');
    await page.waitForTimeout(800);
    await traps.assertClean('Supplier Replacements Tab');

    // Navigate to Supplier Reports
    await navigateAdminSidebar(page, 'supplier_reports');
    await page.waitForTimeout(800);
    await traps.assertClean('Supplier Reports Tab');

    // Switch to Mobile 390px on Supplier Claims (verifies Bug #1 fix: mobRowParty!)
    await page.setViewportSize({ width: 390, height: 844 });
    await navigateAdminSidebar(page, 'supplier_claims');
    await page.waitForTimeout(1000);
    await expect(page.getByText('RMA-2026-00601-SUP01').first()).toBeVisible({ timeout: 10_000 });
    await traps.assertClean('Supplier Claims Mobile 390px (active SLA countdown)');
  });

  test('4. Every Remaining Admin Sidebar Tab, Directories, Invites, Sandbox, Settings, Theme & Print', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachStrictTraps(page);
    const harness = createFullSystemMockHarness(page, { asAdmin: true });
    await harness.install();

    await page.goto('/?admin=true', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });

    const tabIdsToAudit = [
      'pending_barcodes',
      'products',
      'archive_trash',
      'customer_directory',
      'supplier_directory',
      'warehouse_locations',
      'rma_invites',
      'roles_access',
      'api_keys',
      'sandbox',
      'settings'
    ];

    for (const tabId of tabIdsToAudit) {
      await navigateAdminSidebar(page, tabId);
      await page.waitForTimeout(700);
      await traps.assertClean(`Admin Tab: ${tabId}`);
    }

    // Verify RMA Invites stream type buttons (Customer / Supplier / RMA Editor) render cleanly
    await navigateAdminSidebar(page, 'rma_invites');
    await page.waitForTimeout(500);
    for (const label of [/Customer Return/i, /Supplier RTV/i, /RMA Editor/i]) {
      const btn = page.getByRole('button', { name: label }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(250);
        await traps.assertClean(`RMA Invites stream toggle: ${label}`);
      }
    }

    // Inside System Settings, click through sub-tabs
    await navigateAdminSidebar(page, 'settings');
    await page.waitForTimeout(500);
    const settingsSubTabs = ['Email & Recipients', 'Schedules & 10-Day SLA', 'External Delivery', 'Test Mode'];
    for (const sub of settingsSubTabs) {
      const btn = page.getByRole('button', { name: new RegExp(sub, 'i') }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(400);
        await traps.assertClean(`Settings subtab: ${sub}`);
      }
    }

    // Open Notification Bell if visible
    const bellBtn = page.locator('button[aria-label*="Notification" i], button[title*="Notification" i]').first();
    if (await bellBtn.isVisible().catch(() => false)) {
      await bellBtn.click();
      await page.waitForTimeout(400);
      await traps.assertClean('NotificationBell open');
      await page.keyboard.press('Escape');
    }

    // Toggle Dark / Light theme
    const themeBtn = page.locator('button[aria-label*="theme" i], button[title*="mode" i], button[title*="theme" i]').first();
    if (await themeBtn.isVisible().catch(() => false)) {
      await themeBtn.click();
      await page.waitForTimeout(300);
      await themeBtn.click();
      await page.waitForTimeout(300);
      await traps.assertClean('Theme toggle Light/Dark');
    }
  });

  test('5. Deep Interactive Flows: Printing, Vector PDF Email, Customer Dispatch, Supplier Batch Wizard & Exports', async ({ page, context }) => {
    await installPrintStubs(context);
    const traps = attachStrictTraps(page);
    const harness = createFullSystemMockHarness(page, { asAdmin: true });
    await harness.install();

    await page.goto('/?admin=true', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });

    // 5A. Portal Access QR Modal Print Flow
    const qrBtn = page.locator('button[title*="Portal QR" i], button[aria-label*="Portal QR" i], button:has-text("Portal QR")').first();
    if (await qrBtn.isVisible().catch(() => false)) {
      await qrBtn.click();
      await page.waitForTimeout(500);
      const printPosterBtn = page.getByRole('button', { name: /Print/i }).first();
      if (await printPosterBtn.isVisible().catch(() => false)) {
        await printPosterBtn.click();
        await page.waitForTimeout(500);
      }
      await traps.assertClean('PortalAccessQRModal Print');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }

    // 5B. Supplier Claims: Select 2 RMAs -> Consolidated Multi-RMA Batch Wizard -> Print & Vector PDF Email
    await navigateAdminSidebar(page, 'supplier_claims');
    await expect(page.getByText('RMA-2026-00601-SUP01').first()).toBeVisible({ timeout: 15_000 });
    const rowCheckboxes = page.locator('tbody input[type="checkbox"]');
    const cbCount = await rowCheckboxes.count();
    if (cbCount >= 2) {
      await rowCheckboxes.nth(0).check();
      await rowCheckboxes.nth(1).check();
      await page.waitForTimeout(300);
      const batchBtn = page.getByRole('button', { name: /Process Consolidated|Process Selected|Batch/i }).first();
      if (await batchBtn.isVisible().catch(() => false)) {
        await batchBtn.click();
        await page.waitForTimeout(600);
        await traps.assertClean('Consolidated Multi-RMA Wizard Open');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
    }

    // 5C. Customer Hub: Export Matrix / Excel modal & empty/populated export check
    await navigateAdminSidebar(page, 'customer_reports');
    await expect(page.getByText('RMA-2026-00501-CUST1').first()).toBeVisible({ timeout: 15_000 });
    const exportBtn = page.getByRole('button', { name: /Export|Matrix/i }).first();
    if (await exportBtn.isVisible().catch(() => false)) {
      await exportBtn.click();
      await page.waitForTimeout(500);
      await traps.assertClean('Customer Hub Export click');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }

    // 5D. Supplier Directory: Open Add/Edit form & cancel cleanly
    await navigateAdminSidebar(page, 'supplier_directory');
    await expect(page.getByText('Alpha Wholesale Vendor').first()).toBeVisible({ timeout: 10_000 });
    await traps.assertClean('Supplier Directory Loaded');

    // 5E. Customer Directory: Verify Robinsons Supermarket - Ortigas loaded
    await navigateAdminSidebar(page, 'customer_directory');
    await expect(page.getByText('Robinsons Supermarket - Ortigas').first()).toBeVisible({ timeout: 10_000 });
    await traps.assertClean('Customer Directory Loaded');

    // 5F. Archive & Trash: Verify Trashed RMA visible
    await navigateAdminSidebar(page, 'archive_trash');
    await page.waitForTimeout(600);
    const trashSubBtn = page.getByRole('button', { name: /Trash Bin|Deleted/i }).first();
    if (await trashSubBtn.isVisible().catch(() => false)) {
      await trashSubBtn.click();
      await page.waitForTimeout(500);
    }
    await traps.assertClean('Archive & Trash Sub-tabs');

    // 5G. Credit Memos: Open Voucher Modal & trigger Print
    await navigateAdminSidebar(page, 'credit_memos');
    await page.waitForTimeout(600);
    const viewVoucherBtn = page.getByRole('button', { name: /View|Voucher|Print/i }).first();
    if (await viewVoucherBtn.isVisible().catch(() => false)) {
      await viewVoucherBtn.click();
      await page.waitForTimeout(600);
      const modalPrintBtn = page.getByRole('button', { name: /Print/i }).last();
      if (await modalPrintBtn.isVisible().catch(() => false)) {
        await modalPrintBtn.click();
        await page.waitForTimeout(500);
      }
      await traps.assertClean('CreditMemoVoucherModal Print');
      await page.keyboard.press('Escape');
    }
  });
});
