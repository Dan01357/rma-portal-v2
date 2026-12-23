import { expect } from '@playwright/test';
import {
  readSupabasePublicEnv,
  installPrintStubs,
  navigateAdminSidebar,
  openSettingsSubTab,
  PNG_BUFFER
} from './testUtils.js';

export { installPrintStubs, navigateAdminSidebar, openSettingsSubTab, PNG_BUFFER };

/**
 * Attaches strict runtime crash, console error, React warning, ErrorBoundary,
 * and native popup traps for every leaf in the RMA System Tree.
 */
export function attachTreeTraps(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const nativeDialogs = [];
  const visitedLeaves = [];

  page.on('pageerror', (err) => {
    const msg = err?.stack || err?.message || String(err);
    console.error('[TREE PAGEERROR]', msg);
    pageErrors.push(msg);
  });

  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text() || '';
    if (
      /ERR_ABORTED|fonts\.googleapis|favicon\.ico|ResizeObserver loop|Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed|WebSocket connection to 'wss:\/\/[^']*supabase\.co\/realtime/i.test(
        text
      )
    ) {
      return;
    }

    const isReactCrashOrWarn =
      /Minified React error|#310|#185|#300|Rendered more hooks|Rendered fewer hooks|Invalid hook call|Cannot update a component/i.test(
        text
      );
    if (type === 'error' || isReactCrashOrWarn) {
      console.error(`[TREE CONSOLE ${type.toUpperCase()}]`, text);
      consoleErrors.push(text);
    }
  });

  page.on('dialog', async (dialog) => {
    const entry = `${dialog.type()}: ${dialog.message()}`;
    console.error('[TREE NATIVE DIALOG]', entry);
    nativeDialogs.push(entry);
    await dialog.dismiss().catch(() => {});
  });

  return {
    pageErrors,
    consoleErrors,
    nativeDialogs,
    visitedLeaves,
    async assertLeaf(leafPath) {
      const boundary = await page.locator('[data-testid="app-error-boundary"]').count().catch(() => 0);
      expect(boundary, `ErrorBoundary triggered at [${leafPath}]`).toBe(0);
      expect(nativeDialogs, `Native browser dialog triggered at [${leafPath}]`).toEqual([]);
      expect(pageErrors, `Uncaught pageerror at [${leafPath}]`).toEqual([]);
      expect(consoleErrors, `Uncaught console.error / React hook warning at [${leafPath}]`).toEqual([]);
      visitedLeaves.push(leafPath);
      console.log(`  🌳 ${leafPath} — OK`);
    }
  };
}

/**
 * Safely closes the topmost visible fixed modal overlay via its close/cancel button or Escape.
 */
export async function safeCloseModal(page) {
  const overlays = page.locator('.fixed.inset-0');
  const count = await overlays.count().catch(() => 0);
  if (count === 0) return;

  const top = overlays.last();
  if (await top.isVisible().catch(() => false)) {
    const closeBtn = top
      .locator('button[aria-label*="Close" i], button[title*="Close" i]')
      .first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(250);
      return;
    }
    const cancelBtn = top.getByRole('button', { name: /^(Cancel|Close|Done)$/i }).first();
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(250);
      return;
    }
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(250);
}

/**
 * Opens /admin and waits for the desktop or mobile shell to finish hydrating.
 */
export async function openAdminShell(page) {
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await expect(
    page.locator('[data-testid="admin-sidebar-desktop"], button[aria-label="Open navigation menu"]').first()
  ).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(800);
}

/**
 * Creates a 100% Zero-Egress, Zero-Real-Email, Zero-SMS-Credit stateful mock harness
 * seeded with fixtures covering every branch, stage, and edge case in the RMA System Tree.
 */
export function createTreeMockHarness(page, { asAdmin = true, role = 'super_admin' } = {}) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const mockAdminUser = {
    id: 2,
    name:
      role === 'super_admin'
        ? 'Danilo Alvaro Jr. (Super Admin)'
        : role === 'admin'
          ? 'Ops Admin QA'
          : 'Warehouse Viewer QA',
    email:
      role === 'super_admin'
        ? 'finance2@keysysincorporated.com'
        : role === 'admin'
          ? 'ops.admin@pingconmarketing.com'
          : 'viewer@pingconmarketing.com',
    role,
    department: 'Finance Systems / IT',
    is_active: true
  };

  const mockSupabaseSession = {
    access_token: 'mock-access-token-tree-debug',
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
    staff: [
      mockAdminUser,
      {
        id: 3,
        name: 'Maria Santos (Admin)',
        email: 'maria.santos@pingconmarketing.com',
        role: 'admin',
        department: 'Warehouse Ops',
        is_active: true
      },
      {
        id: 4,
        name: 'Juan Dela Cruz (Viewer)',
        email: 'juan.viewer@pingconmarketing.com',
        role: 'viewer',
        department: 'Logistics',
        is_active: true
      }
    ],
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
        is_default: true,
        created_at: nowIso
      },
      {
        id: 102,
        barcode: '4805358373037',
        code: 'SS1319P-V2',
        name: 'Debug Coffee Mix 3-in-1 20g (Promo Pack)',
        supplier_name: 'Alpha Wholesale Vendor',
        price: 95,
        price_with_vat: 106.4,
        unit_name: 'case',
        pieces_per_case: 12,
        version: 2,
        is_active: true,
        is_default: false,
        created_at: pastIso
      },
      {
        id: 103,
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
        is_default: true,
        created_at: nowIso
      }
    ],
    reports: [
      // Customer Hub RMA #1 (Stage A: Pending Dispatch, blank email + PH mobile for SMS fallback)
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
        reason: '2- Crushed / Dented Can',
        explanation: 'Damaged outer cartons found during receiving check.',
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
      // Customer Hub RMA #2 (Stage B: Dispatched / In-Transit, $0 price for Missing Unit Price Guard)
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
        reason: '1- Expired / Near Expiry',
        explanation: 'Approaching shelf life cutoff.',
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
      // Customer Hub RMA #3 (Stage C: Arrived at Warehouse, Linked to Supplier RTV -> triggers ResolutionModeSelectorModal)
      {
        id: 5003,
        rma_number: 'RMA-2026-00503-CUST3',
        rma_type: 'customer_inbound',
        status: 'received',
        disposition: 'Pending Triage',
        store_branch: 'SM Hypermarket - Makati',
        customer_name: 'SM Hypermarket - Makati',
        supplier_name: 'Alpha Wholesale Vendor',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 2,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: '3- Torn / Open Packaging',
        explanation: 'Arrived at main warehouse ready for resolution.',
        warehouse_location: 'Receiving Area',
        photo_urls: ['https://example.com/mock-photo-3.jpg'],
        created_at: nowIso,
        ai_document_metadata: {
          linked_supplier_rma: 'RMA-2026-00601-SUP01',
          customer_pickup: {
            stage: 'arrived',
            customer_name: 'SM Hypermarket - Makati',
            customer_email_to: 'returns@sm-makati.example.com',
            arrived_at: nowIso,
            received_qty: 2
          }
        },
        audit_trail: []
      },
      // Customer Hub Replacement Ledger Record (so ReplacementsLedgerTab Customer has a live row)
      {
        id: 5004,
        rma_number: 'RMA-2026-00504-CREP1',
        rma_type: 'customer_inbound',
        status: 'resolved',
        disposition: 'Customer Replacement',
        store_branch: 'SM Hypermarket - Makati',
        customer_name: 'SM Hypermarket - Makati',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 2,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: '2- Crushed / Dented Can',
        warehouse_location: 'Receiving Area',
        created_at: nowIso,
        ai_document_metadata: {
          replacement_form_number: 'BUF-2026-0001-DBG1',
          customer_resolution: {
            choice: 'replace_stock',
            doc_number: 'BUF-2026-0001-DBG1',
            status: 'pending_delivery',
            resolved_at: nowIso
          }
        },
        audit_trail: []
      },
      // Historical Customer RMA linked to Credit Memo CM-2026-0001-DBG1
      {
        id: 5005,
        rma_number: 'RMA-2026-00401-OLD1',
        rma_type: 'customer_inbound',
        status: 'resolved',
        disposition: 'Credit Memo Issued',
        store_branch: 'Robinsons Supermarket - Ortigas',
        customer_name: 'Robinsons Supermarket - Ortigas',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 3,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: '2- Crushed / Dented Can',
        warehouse_location: 'Receiving Area',
        created_at: nowIso,
        ai_document_metadata: {
          credit_memo_number: 'CM-2026-0001-DBG1'
        },
        audit_trail: []
      },
      // Supplier RTV RMA #1 (Active 10-day SLA, multi-supplier PO-first matched)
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
        reason: '1- Expired / Near Expiry',
        explanation: 'Bloated tin inspected at receiving dock.',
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
            supplier_email_cc: 'billing@alpha-vendor.com'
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
      // Supplier RTV RMA #2 (Same supplier -> Consolidated Multi-RMA Batch test)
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
        reason: '2- Crushed / Dented Can',
        explanation: 'Damaged in warehouse pallet move.',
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
      // Supplier RTV RMA #3 (Processed Debit Claim -> exercises Processed-RMA Supplier Soft-Lock)
      {
        id: 6003,
        rma_number: 'RMA-2026-00603-LOCK1',
        rma_type: 'supplier_outbound',
        status: 'resolved',
        disposition: '3- Return to Vendor (RTV)',
        supplier_name: 'Alpha Wholesale Vendor',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 4,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: '2- Crushed / Dented Can',
        warehouse_location: 'Bin A-1',
        photo_urls: [],
        created_at: nowIso,
        ai_document_metadata: {
          supplier_pickup: {
            choice: 'debit_claim',
            claim_number: 'RTV-2026-0001-DBG1',
            supplier_name: 'Alpha Wholesale Vendor',
            driver_name: 'Driver Rex',
            picked_up_at: nowIso
          }
        },
        audit_trail: []
      },
      // Supplier RTV Replacement Ledger Record
      {
        id: 6004,
        rma_number: 'RMA-2026-00604-SREP1',
        rma_type: 'supplier_outbound',
        status: 'resolved',
        disposition: 'Supplier Replacement',
        supplier_name: 'Beta Distributor Corp',
        barcode: '4800016644801',
        code: 'DBG-SKU-02',
        name: 'Debug Biscuits Pack 250g',
        quantity: 3,
        unit_name: 'box',
        price: 50,
        price_with_vat: 56,
        reason: '4- Leaking / Broken Seal',
        warehouse_location: 'Bin A-2',
        created_at: nowIso,
        ai_document_metadata: {
          supplier_pickup: {
            choice: 'replacement',
            doc_number: 'SREP-2026-0001-DBG1',
            supplier_name: 'Beta Distributor Corp',
            driver_name: 'Driver Noel',
            status: 'pending_replacement',
            picked_up_at: nowIso
          }
        },
        audit_trail: []
      },
      // Pending Barcode / Unassigned SKU RMA
      {
        id: 6005,
        rma_number: 'RMA-2026-00605-NOSKU',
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
        reason: '8- No Label / Unreadable Barcode',
        warehouse_location: 'Receiving Area',
        photo_urls: ['https://example.com/mock-photo-4.jpg'],
        created_at: nowIso,
        ai_document_metadata: {},
        audit_trail: []
      },
      // Trashed RMA for Archive & Trash Bin
      {
        id: 6006,
        rma_number: 'RMA-2026-00606-TRASH',
        rma_type: 'supplier_outbound',
        status: 'pending_review',
        disposition: 'Pending Triage',
        supplier_name: 'Alpha Wholesale Vendor',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Trashed Test Item',
        quantity: 1,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        created_at: nowIso,
        ai_document_metadata: { is_trashed: true, trashed_at: nowIso, deleted_at: nowIso },
        audit_trail: []
      },
      // Archived RMA for Archive Vault
      {
        id: 6007,
        rma_number: 'RMA-2026-00607-ARCH1',
        rma_type: 'supplier_outbound',
        status: 'resolved',
        disposition: '3- Return to Vendor (RTV)',
        supplier_name: 'Beta Distributor Corp',
        barcode: '4800016644801',
        code: 'DBG-SKU-02',
        name: 'Archived Completed Item',
        quantity: 2,
        unit_name: 'box',
        price: 50,
        price_with_vat: 56,
        created_at: nowIso,
        ai_document_metadata: { is_archived: true, archived_at: nowIso },
        audit_trail: []
      },
      // Test Mode Sandbox Customer RMA
      {
        id: 7001,
        rma_number: 'RMA-TEST-2026-00701-TC1',
        rma_type: 'customer_inbound',
        status: 'pending_review',
        disposition: 'Pending Triage',
        store_branch: 'Sandbox Customer Store',
        customer_name: 'Sandbox Customer Store',
        barcode: '4805358373037',
        code: 'SS1319P',
        name: 'Debug Coffee Mix 3-in-1 20g',
        quantity: 1,
        unit_name: 'case',
        price: 100,
        price_with_vat: 112,
        reason: '2- Crushed / Dented Can',
        warehouse_location: 'Receiving Area',
        is_test: true,
        created_at: nowIso,
        ai_document_metadata: { is_test: true },
        audit_trail: []
      },
      // Test Mode Sandbox Supplier RMA
      {
        id: 7002,
        rma_number: 'RMA-TEST-2026-00702-TS1',
        rma_type: 'supplier_outbound',
        status: 'under_inspection',
        disposition: '3- Return to Vendor (RTV)',
        supplier_name: 'Sandbox Test Supplier',
        barcode: '4800016644801',
        code: 'DBG-SKU-02',
        name: 'Debug Biscuits Pack 250g',
        quantity: 2,
        unit_name: 'box',
        price: 50,
        price_with_vat: 56,
        reason: '1- Expired / Near Expiry',
        warehouse_location: 'Bin A-1',
        is_test: true,
        created_at: nowIso,
        ai_document_metadata: {
          is_test: true,
          follow_up: {
            enabled: true,
            started_at: nowIso,
            supplier_name: 'Sandbox Test Supplier',
            supplier_email_to: 'sandbox-supplier@example.com'
          }
        },
        audit_trail: []
      }
    ],
    creditMemos: [
      {
        id: 8001,
        credit_memo_number: 'CM-2026-0001-DBG1',
        cm_number: 'CM-2026-0001-DBG1',
        rma_number: 'RMA-2026-00401-OLD1',
        store_branch: 'Robinsons Supermarket - Ortigas',
        customer_name: 'Robinsons Supermarket - Ortigas',
        product_name: 'Debug Coffee Mix 3-in-1 20g',
        code: 'SS1319P',
        barcode: '4805358373037',
        quantity: 3,
        unit_name: 'case',
        unit_price: 100,
        price: 100,
        price_with_vat: 112,
        credit_amount: 336,
        gross_amount: 336,
        total_amount: 336,
        status: 'generated',
        credit_issued_at: nowIso,
        items: [
          {
            rma_number: 'RMA-2026-00401-OLD1',
            name: 'Debug Coffee Mix 3-in-1 20g',
            product_name: 'Debug Coffee Mix 3-in-1 20g',
            code: 'SS1319P',
            quantity: 3,
            unit_name: 'case',
            unit_price: 100,
            price: 100,
            price_with_vat: 112
          }
        ],
        created_at: nowIso
      }
    ],
    supplierClaims: [
      {
        id: 9001,
        claim_number: 'RTV-2026-0001-DBG1',
        rma_number: 'RMA-2026-00603-LOCK1',
        supplier_name: 'Alpha Wholesale Vendor',
        total_amount: 448,
        status: 'pending_supplier',
        items: [
          {
            rma_number: 'RMA-2026-00603-LOCK1',
            name: 'Debug Coffee Mix 3-in-1 20g',
            code: 'SS1319P',
            quantity: 4,
            price: 100,
            price_with_vat: 112
          }
        ],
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
          email_enabled: true,
          updated_at: nowIso
        },
        {
          id: 'sup-dir-1b',
          supplier_name: 'Alpha Wholesale Vendor.',
          email_to: 'dup@alpha-vendor.com',
          email_cc: '',
          contact_person: 'Alpha Dup',
          contact_phone: '',
          email_enabled: true,
          updated_at: nowIso
        },
        {
          id: 'sup-dir-2',
          supplier_name: 'Beta Distributor Corp',
          email_to: 'rtv@beta-dist.com',
          email_cc: '',
          contact_person: 'Jose Reyes',
          contact_phone: '09181234567',
          email_enabled: true,
          updated_at: nowIso
        },
        {
          id: 'sup-dir-orphan',
          supplier_name: 'Orphan Zero RMA Vendor',
          email_to: 'orphan@zero-rma.com',
          email_cc: '',
          contact_person: 'Nobody',
          contact_phone: '',
          email_enabled: true,
          updated_at: nowIso
        }
      ],
      test_supplier_directory_store: [
        {
          id: 'test-sup-dir-1',
          supplier_name: 'Sandbox Test Supplier',
          email_to: 'sandbox-supplier@example.com',
          email_cc: '',
          contact_person: 'Sandbox Contact',
          contact_phone: '09170000001',
          email_enabled: true,
          updated_at: nowIso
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
          pickup_address: 'EDSA Corner Ortigas Ave, Quezon City',
          email_enabled: true,
          updated_at: nowIso
        },
        {
          id: 'cust-dir-1b',
          customer_name: 'Robinsons Supermarket Ortigas',
          email_to: 'dup@robinsons.example.com',
          email_cc: '',
          contact_person: 'Dup Contact',
          contact_phone: '',
          pickup_address: 'Ortigas Ave, QC',
          email_enabled: true,
          updated_at: nowIso
        },
        {
          id: 'cust-dir-2',
          customer_name: 'SM Hypermarket - Makati',
          email_to: 'returns@sm-makati.example.com',
          email_cc: '',
          contact_person: 'Store Admin',
          contact_phone: '09179876543',
          pickup_address: 'Osmena Hwy, Makati City',
          email_enabled: true,
          updated_at: nowIso
        }
      ],
      test_customer_directory_store: [
        {
          id: 'test-cust-dir-1',
          customer_name: 'Sandbox Customer Store',
          email_to: 'sandbox-customer@example.com',
          email_cc: '',
          contact_person: 'Test Receiver',
          contact_phone: '09170000002',
          pickup_address: 'Sandbox Warehouse Blvd',
          email_enabled: true,
          updated_at: nowIso
        }
      ],
      warehouse_locations_store: ['Receiving Area', 'Bin A-1', 'Bin A-2', 'Quarantine Zone'],
      external_email_delivery_config: {
        supplierExternalEmailsEnabled: true,
        customerExternalEmailsEnabled: true,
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
        testStepIntervalSeconds: 60
      },
      weekly_supplier_report_config: {
        enabled: true,
        dayOfWeekPht: 1,
        timePht: '09:00',
        rangeMode: 'all_time',
        rollingDays: 7,
        overrides: {}
      },
      supplier_claims_store: [],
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
  state.settings.supplier_claims_store = state.supplierClaims;

  const install = async () => {
    await page.addInitScript(
      ({ key, session, user, isAdmin, extCfg }) => {
        try {
          window.localStorage.setItem(key, JSON.stringify(session));
          window.localStorage.setItem('rma_portal_test_mode', 'false');
          window.localStorage.setItem('rma_external_email_delivery_config', JSON.stringify(extCfg));
          if (isAdmin) {
            window.localStorage.setItem(
              'rma_portal_admin_session',
              JSON.stringify({ ...user, loggedInAt: new Date().toISOString() })
            );
            window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(user));
          } else {
            window.localStorage.removeItem('rma_portal_admin_session');
            window.localStorage.removeItem('rma_quick_auth_admin');
          }
        } catch {}
      },
      {
        key: authStorageKey,
        session: mockSupabaseSession,
        user: mockAdminUser,
        isAdmin: asAdmin,
        extCfg: state.settings.external_email_delivery_config
      }
    );

    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();

      // Mock external placeholder images immediately
      if (url.startsWith('https://example.com/') || url.includes('lh3.googleusercontent.com/d/')) {
        return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_BUFFER });
      }

      // Supabase Auth
      if (url.includes('supabase.co/auth/v1/')) {
        if (url.includes('/user')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ user: mockSupabaseSession.user })
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockSupabaseSession)
        });
      }

      // Supabase Realtime fallback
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
          try {
            body = req.postDataJSON();
          } catch {}
          state.dbWrites.push({ method, table, url, body });
        }

        if (table === 'admin_users' || table === 'rma_users' || table === 'employees') {
          if (method === 'GET') {
            const emailParam = parsed.searchParams.get('email');
            let rows = [...state.staff];
            if (emailParam && emailParam.startsWith('eq.')) {
              const targetEmail = emailParam.slice(3).toLowerCase();
              rows = rows.filter((u) => String(u.email || '').toLowerCase() === targetEmail);
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? rows[0] || mockAdminUser : rows)
            });
          }
          if (method === 'POST') {
            let body = {};
            try {
              body = req.postDataJSON();
            } catch {}
            const obj = Array.isArray(body) ? body[0] : body;
            const created = { id: Date.now(), is_active: true, ...obj };
            state.staff.push(created);
            return route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? created : [created])
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? mockAdminUser : state.staff)
          });
        }

        if (table === 'products') {
          if (method === 'GET') {
            let rows = [...state.products];
            const bc = parsed.searchParams.get('barcode');
            if (bc && bc.startsWith('eq.')) {
              const target = bc.slice(3);
              rows = rows.filter((p) => p.barcode === target);
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? rows[0] || null : rows)
            });
          }
          if (method === 'POST') {
            let body = {};
            try {
              body = req.postDataJSON();
            } catch {}
            const obj = Array.isArray(body) ? body[0] : body;
            const created = { id: Date.now(), created_at: nowIso, ...obj };
            state.products.unshift(created);
            return route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? created : [created])
            });
          }
          if (method === 'PATCH') {
            let patch = {};
            try {
              patch = req.postDataJSON();
            } catch {}
            const idFilter = parsed.searchParams.get('id') || '';
            const updated = [];
            state.products = state.products.map((p) => {
              if (!idFilter || idFilter === `eq.${p.id}`) {
                const next = { ...p, ...patch };
                updated.push(next);
                return next;
              }
              return p;
            });
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? updated[0] || patch : updated)
            });
          }
          if (method === 'DELETE') {
            const idFilter = parsed.searchParams.get('id') || '';
            state.products = state.products.filter(
              (p) => !(idFilter === `eq.${p.id}` || (idFilter.startsWith('in.(') && idFilter.includes(String(p.id))))
            );
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
          }
        }

        if (table === 'rma_reports') {
          if (method === 'GET') {
            let rows = [...state.reports];
            const rmaFilter = parsed.searchParams.get('rma_number');
            if (rmaFilter && rmaFilter.startsWith('eq.')) {
              const target = rmaFilter.slice(3);
              rows = rows.filter((r) => r.rma_number === target);
            }
            const statusFilter = parsed.searchParams.get('status');
            if (statusFilter) {
              if (statusFilter.startsWith('eq.')) {
                rows = rows.filter((r) => r.status === statusFilter.slice(3));
              } else if (statusFilter.startsWith('in.(')) {
                const set = statusFilter.slice(4, -1).split(',');
                rows = rows.filter((r) => set.includes(r.status));
              } else if (statusFilter.startsWith('not.in.(')) {
                const set = statusFilter.slice(8, -1).split(',');
                rows = rows.filter((r) => !set.includes(r.status));
              }
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? rows[0] || null : rows)
            });
          }
          if (method === 'POST') {
            let body = {};
            try {
              body = req.postDataJSON();
            } catch {}
            const items = Array.isArray(body) ? body : [body];
            const inserted = items.map((it, idx) => ({
              id: 9500 + state.reports.length + idx,
              rma_number: it.rma_number || `RMA-2026-09${state.reports.length + idx}-TREE`,
              created_at: nowIso,
              ...it
            }));
            state.reports.unshift(...inserted);
            return route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? inserted[0] : inserted)
            });
          }
          if (method === 'PATCH') {
            let patch = {};
            try {
              patch = req.postDataJSON();
            } catch {}
            const idFilter = parsed.searchParams.get('id') || '';
            const rmaFilter = parsed.searchParams.get('rma_number') || '';
            const updated = [];
            state.reports = state.reports.map((r) => {
              const matchesId =
                idFilter &&
                (idFilter === `eq.${r.id}` ||
                  (idFilter.startsWith('in.(') && idFilter.slice(4, -1).split(',').includes(String(r.id))));
              const matchesRma = rmaFilter && rmaFilter === `eq.${r.rma_number}`;
              if ((!idFilter && !rmaFilter) || matchesId || matchesRma) {
                const next = { ...r, ...patch };
                updated.push(next);
                return next;
              }
              return r;
            });
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? updated[0] || patch : updated)
            });
          }
          if (method === 'DELETE') {
            const idFilter = parsed.searchParams.get('id') || '';
            const removed = [];
            state.reports = state.reports.filter((r) => {
              const match =
                idFilter === `eq.${r.id}` ||
                (idFilter.startsWith('in.(') && idFilter.slice(4, -1).split(',').includes(String(r.id)));
              if (match) removed.push({ id: r.id });
              return !match;
            });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(removed) });
          }
        }

        if (table === 'credit_memos') {
          if (method === 'GET') {
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? state.creditMemos[0] || null : state.creditMemos)
            });
          }
          let body = {};
          try {
            body = req.postDataJSON();
          } catch {}
          if (method === 'POST') {
            const obj = Array.isArray(body) ? body[0] : body;
            const created = { id: Date.now(), created_at: nowIso, ...obj };
            state.creditMemos.unshift(created);
            return route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? created : [created])
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? body : [body])
          });
        }

        if (table === 'supplier_claims') {
          if (method === 'GET') {
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? state.supplierClaims[0] || null : state.supplierClaims)
            });
          }
          let body = {};
          try {
            body = req.postDataJSON();
          } catch {}
          if (method === 'POST') {
            const obj = Array.isArray(body) ? body[0] : body;
            const created = { id: Date.now(), created_at: nowIso, ...obj };
            state.supplierClaims.unshift(created);
            return route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? created : [created])
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? body : [body])
          });
        }

        if (table === 'rma_invites') {
          if (method === 'GET') {
            let rows = [...state.invites];
            const tok = parsed.searchParams.get('token');
            if (tok && tok.startsWith('eq.')) {
              const t = tok.slice(3);
              rows = rows.filter((inv) => inv.token === t);
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? rows[0] || null : rows)
            });
          }
          if (method === 'POST') {
            let body = {};
            try {
              body = req.postDataJSON();
            } catch {}
            const obj = Array.isArray(body) ? body[0] : body;
            const created = { id: `inv-${Date.now()}`, created_at: nowIso, ...obj };
            state.invites.unshift(created);
            return route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? created : [created])
            });
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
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
              const keys = keyParam.slice(4, -1).split(',');
              rows = allRows.filter((r) => keys.includes(r.key));
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? rows[0] || null : rows)
            });
          }
          if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
            let body = {};
            try {
              body = req.postDataJSON();
            } catch {}
            const keyParam = parsed.searchParams.get('key') || '';
            if (keyParam.startsWith('eq.') && !Array.isArray(body) && body && 'value' in body) {
              const targetKey = keyParam.slice(3);
              state.settings[targetKey] = body.value;
              return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(isSingle ? { key: targetKey, value: body.value } : [{ key: targetKey, value: body.value }])
              });
            }
            const arr = Array.isArray(body) ? body : [body];
            for (const item of arr) {
              if (item?.key) state.settings[item.key] = item.value;
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(isSingle ? arr[0] : arr)
            });
          }
        }

        if (table === 'api_keys') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? state.apiKeys[0] : state.apiKeys)
          });
        }

        if (table === 'portal_access_keys') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? state.accessKeys[0] : state.accessKeys)
          });
        }

        if (table === 'pin_requests') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(state.pinRequests)
          });
        }

        if (table.startsWith('rpc/')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify('RMA-2026-00999-TREE1')
          });
        }

        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? null : [])
        });
      }

      // Serverless API intercepts
      if (url.includes('/api/send-email')) {
        let payload = {};
        try {
          payload = req.postDataJSON();
        } catch {}
        if (url.includes('action=send-sms') || payload?.action === 'send-sms') {
          state.smsSent.push({ url, payload });
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, dryRun: true, messageId: `mock-sms-${state.smsSent.length}` })
          });
        }
        if (url.includes('action=rma-email-edit') || payload?.action === 'rma-email-edit') {
          const rmaNum = payload?.rmaNumber || payload?.rma_number || 'RMA-2026-00601-SUP01';
          const found = state.reports.find((r) => r.rma_number === rmaNum) || state.reports[4];
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, report: { ...found, ...(payload?.patch || {}) } })
          });
        }
        if (url.includes('action=test-connection') || payload?.action === 'test-connection') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, smtpOk: true, message: 'Mock SMTP connection healthy' })
          });
        }
        if (url.includes('action=sync-email-replies') || payload?.action === 'sync-email-replies') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, synced: 0, logs: [] })
          });
        }
        if (url.includes('action=weekly-supplier-report') || payload?.action === 'weekly-supplier-report') {
          state.emailsSent.push({ url, payload });
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, sentCount: 1, skippedCount: 0, results: [] })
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
          body: JSON.stringify({
            success: true,
            url: 'https://example.com/uploaded-tree-mock.jpg',
            previewUrl: 'https://example.com/uploaded-tree-mock.jpg',
            fileId: 'mock-drive-id-tree',
            rmaFolderId: 'mock-folder-tree'
          })
        });
      }

      if (url.includes('/api/receiving')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            matched: true,
            records: [
              {
                receiving_number: 'RCV-2026-00412',
                po_number: 'PO-2026-881',
                supplier_name: 'Alpha Wholesale Vendor',
                delivered_at: '2026-12-10',
                items: [{ sku: 'SS1319P', name: 'Debug Coffee Mix 3-in-1 20g', quantity: 20, unit: 'case' }]
              }
            ],
            suppliers: [
              { supplier_name: 'Alpha Wholesale Vendor', delivered_at: '2026-12-10', po_number: 'PO-2026-881' }
            ]
          })
        });
      }

      if (url.includes('/api/v1/api-keys')) {
        if (method === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, keys: state.apiKeys, data: state.apiKeys })
          });
        }
        if (method === 'POST') {
          let body = {};
          try {
            body = req.postDataJSON();
          } catch {}
          const created = {
            id: `key-${Date.now()}`,
            name: body?.name || 'Tree Debug API Key',
            key_prefix: 'rma_live_tree',
            scopes: body?.scopes || ['rma:read'],
            is_active: true,
            created_at: nowIso
          };
          state.apiKeys.unshift(created);
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              key: created,
              plainKey: 'rma_live_tree_mock_secret_123456',
              rawKey: 'rma_live_tree_mock_secret_123456'
            })
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, success: true })
        });
      }

      if (url.includes('/api/v1/')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, data: [] })
        });
      }

      if (url.includes('purchase-order-db-production') || url.includes('semaphore.co')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
      }

      return route.continue();
    });
  };

  return { state, install, mockAdminUser };
}
