import { test, expect } from '@playwright/test';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero-egress Playwright verification: 100% mocked Supabase & /api/send-email (0 live DB egress)
test.use({ storageState: { cookies: [], origins: [] } });

function setupEmailAuditMocks(page, { failSendEmail = false } = {}) {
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

  const nowIso = new Date().toISOString();
  const capturedEmails = [];

  const state = {
    settings: {
      email_recipients: {
        toEmail: 'azgodev@gmail.com',
        toList: ['azgodev@gmail.com'],
        baseCcList: ['mgan@pingconmarketing.com', 'marketing@pingconmarketing.com']
      },
      email_recipients_by_type: {
        new_rma: {
          toList: ['ops-lead@pingconmarketing.com'],
          ccList: ['audit-cc@pingconmarketing.com']
        },
        supplier_followup: {
          toList: [],
          ccList: ['followup-extra@pingconmarketing.com']
        },
        pickup_debit_claim: {
          toList: ['pickup-desk@pingconmarketing.com'],
          ccList: []
        }
      },
      external_email_delivery_config: {
        supplierExternalEmailsEnabled: true,
        customerExternalEmailsEnabled: true,
        supplierEmailTypes: {
          weekly_supplier_report: true,
          supplier_followup: true,
          pickup_debit_claim: true,
          pickup_replacement: true,
          followup_closed: true,
          rma_auto_disposed: false,
          supplier_invite: true
        },
        customerEmailTypes: {
          customer_pickup_dispatch: true,
          customer_warehouse_arrival: true,
          customer_credit_memo: true,
          customer_replacement: true,
          customer_claim_rejected: true,
          customer_invite: true
        }
      },
      supplier_directory_store: [
        { supplier_name: 'Audit Vendor Corp', email_to: 'rtv@auditvendor.ph', email_enabled: true }
      ],
      customer_directory_store: [
        { customer_name: 'Audit Store Branch', email_to: 'buyer@auditstore.ph', email_enabled: true }
      ]
    },
    reports: [
      {
        id: 8701,
        rma_number: 'RMA-2026-08701-SUP',
        rma_type: 'supplier_outbound',
        status: 'pending',
        disposition: 'Pending',
        supplier_name: 'Audit Vendor Corp',
        barcode: '4808701000001',
        code: 'AV-8701',
        name: 'Audit Sample Crackers 200g',
        quantity: 5,
        total_quantity: 5,
        unit_name: 'pc',
        price: 100,
        price_with_vat: 112,
        reason: 'Damaged Packaging',
        explanation: 'Crushed carton on arrival',
        photos: ['https://example.com/audit-sup-photo.jpg'],
        ae_email: 'ae.sup@pingconmarketing.com',
        created_at: nowIso,
        audit_trail: [],
        ai_document_metadata: {
          follow_up: { enabled: true, started_at: nowIso, supplier_email_to: 'rtv@auditvendor.ph' }
        }
      },
      {
        id: 8702,
        rma_number: 'RMA-2026-08702-CUST',
        rma_type: 'customer_inbound',
        status: 'pending',
        disposition: 'Pending',
        store_branch: 'Audit Store Branch',
        reporter_name: 'Store Manager',
        barcode: '4808702000002',
        code: 'AC-8702',
        name: 'Audit Sample Juice 1L',
        quantity: 4,
        total_quantity: 4,
        unit_name: 'pc',
        price: 80,
        price_with_vat: 89.6,
        reason: 'Leaking Seal',
        explanation: 'Cap seal broken',
        photos: ['https://example.com/audit-cust-photo.jpg'],
        ae_email: 'ae.cust@pingconmarketing.com',
        created_at: nowIso,
        audit_trail: [],
        ai_document_metadata: {}
      }
    ]
  };

  page.addInitScript(({ authKey, sessionObj, adminObj, settings }) => {
    window.localStorage.setItem(authKey, JSON.stringify(sessionObj));
    window.localStorage.setItem('rma_portal_admin_session', JSON.stringify({ ...adminObj, loggedInAt: new Date().toISOString() }));
    window.localStorage.setItem('rma_quick_auth_admin', JSON.stringify(adminObj));
    window.localStorage.setItem('rma_portal_test_mode', 'false');
    window.localStorage.setItem('rma_portal_email_recipients', JSON.stringify(settings.email_recipients));
    window.localStorage.setItem('rma_portal_email_recipients_by_type', JSON.stringify(settings.email_recipients_by_type));
    window.localStorage.setItem('rma_portal_external_email_delivery_config', JSON.stringify(settings.external_email_delivery_config));
    window.localStorage.setItem('rma_portal_supplier_directory_v1', JSON.stringify(settings.supplier_directory_store));
    window.localStorage.setItem('rma_portal_customer_directory_v1', JSON.stringify(settings.customer_directory_store));
  }, { authKey: authStorageKey, sessionObj: mockSupabaseSession, adminObj: mockAdminUser, settings: state.settings });

  page.route('**/auth/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/user')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: mockSupabaseSession.user }) });
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockSupabaseSession) });
  });

  page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    const isSingle = String(req.headers()['accept'] || '').includes('vnd.pgrst.object+json');

    if (url.includes('/rest/v1/admin_users')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? mockAdminUser : [mockAdminUser]) });
    }
    if (url.includes('/rest/v1/rma_settings')) {
      if (method === 'GET') {
        const rows = Object.entries(state.settings).map(([key, value]) => ({ key, value, updated_at: nowIso }));
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (rows[0] || null) : rows) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    }
    if (url.includes('/rest/v1/rma_reports')) {
      if (method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? (state.reports[0] || null) : state.reports) });
      }
      const patch = req.postDataJSON() || {};
      const idMatch = url.match(/id=eq\.(\d+)/);
      const targetId = idMatch ? Number(idMatch[1]) : null;
      const updated = state.reports.map((r) => (targetId === null || r.id === targetId ? { ...r, ...patch } : r));
      state.reports = updated;
      const hit = targetId ? updated.find((r) => r.id === targetId) : updated[0];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? hit : (hit ? [hit] : [])) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
  });

  page.route('**/api/send-email**', async (route) => {
    const url = route.request().url();
    if (url.includes('action=sms-status')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, configured: true }) });
    }
    if (url.includes('action=followup-logs') || url.includes('action=reply-sync-logs') || url.includes('action=weekly-supplier-report-logs')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, statusSummary: null, logs: [] }) });
    }
    const body = route.request().postDataJSON() || {};
    capturedEmails.push(body);
    if (failSendEmail) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: 'Simulated SMTP Auth Failure' })
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, messageId: `mock-msg-${capturedEmails.length}` })
    });
  });

  return { capturedEmails, state };
}

test('Supplier RTV Driver Pickup sends pickup_debit_claim + followup_closed with merged internal recipients & PDF, and surfaces warning on SMTP failure', async ({ page }) => {
  const { capturedEmails } = setupEmailAuditMocks(page, { failSendEmail: true });

  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Supplier Claims \(RTV\)/i }).first().click({ timeout: 15000 });

  const rmaRow = page.locator('tr', { hasText: 'RMA-2026-08701-SUP' }).first();
  await expect(rmaRow).toBeVisible({ timeout: 15000 });
  await rmaRow.getByRole('button', { name: /4-Choice|Process|Action/i }).first().click();

  await expect(page.getByText(/Return to supplier for Debit Claim/i).first()).toBeVisible({ timeout: 10000 });
  await page.getByText(/Return to supplier for Debit Claim/i).first().click();

  // Fill staff name & advance to Step 2 (Driver Pickup)
  const staffInput = page.getByPlaceholder(/Type staff full name/i).first();
  if (await staffInput.isVisible().catch(() => false)) {
    await staffInput.fill('Warehouse Admin QA');
  }
  await page.getByRole('button', { name: /Driver Is Here/i }).first().click();

  // Fill required driver & truck plate details
  await page.getByPlaceholder(/Auto-filled or type name/i).first().fill('Driver Pedro');
  await page.getByPlaceholder(/e\.g\. NAA 1234/i).first().fill('XYZ 9876');

  const submitBtn = page.getByRole('button', { name: /Mark PICKED UP & Print Letter Form/i }).first();
  await submitBtn.click();

  // Assert BOTH pickup_debit_claim (with PDF) AND followup_closed fired with merged internal recipients
  await expect.poll(() => capturedEmails.length, { timeout: 15000 }).toBeGreaterThanOrEqual(2);
  const pickupMail = capturedEmails.find((e) => e.emailType === 'pickup_debit_claim');
  const closedMail = capturedEmails.find((e) => e.emailType === 'followup_closed');

  expect(pickupMail).toBeTruthy();
  expect(pickupMail.to).toContain('rtv@auditvendor.ph');
  expect(pickupMail.cc).toContain('ops-lead@pingconmarketing.com');
  expect(pickupMail.cc).toContain('followup-extra@pingconmarketing.com');
  expect(pickupMail.cc).toContain('pickup-desk@pingconmarketing.com');
  expect(Array.isArray(pickupMail.attachments) && pickupMail.attachments.some((a) => /\.pdf$/i.test(a.filename || ''))).toBe(true);

  expect(closedMail).toBeTruthy();
  expect(closedMail.to).toContain('rtv@auditvendor.ph');
  expect(closedMail.cc).toContain('ops-lead@pingconmarketing.com');
  expect(closedMail.cc).toContain('followup-extra@pingconmarketing.com');

  // Assert non-silent failure warning is rendered in the wizard Done state
  const formModalClose = page.getByRole('button', { name: /Close/i }).last();
  if (await formModalClose.isVisible().catch(() => false)) {
    await formModalClose.click().catch(() => {});
  }
  await expect(page.getByTestId('wizard-email-warning')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('wizard-email-warning')).toContainText(/Simulated SMTP Auth Failure/i);
});

test('Customer Hub Dispatch, Warehouse Arrival, Claim Rejected & Portal Invites send accurately, prevent Live-to-Test leaks, and reject HTTP 200 { success: false }', async ({ page }) => {
  const { capturedEmails } = setupEmailAuditMocks(page, { failSendEmail: false });
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });

  const diagResult = await page.evaluate(async () => {
    const { notificationService } = await import('/src/services/notificationService.js');
    const { inviteService } = await import('/src/services/inviteService.js');

    const liveCustomerReport = {
      id: 8702,
      rma_number: 'RMA-2026-08702-CUST',
      rma_type: 'customer_inbound',
      store_branch: 'Audit Store Branch',
      name: 'Audit Sample Juice 1L',
      quantity: 4,
      unit_name: 'pc',
      ae_email: 'ae.cust@pingconmarketing.com',
      ai_document_metadata: {}
    };

    const dispRes = await notificationService.sendCustomerPickupDispatchEmailsByStop({
      reports: [liveCustomerReport],
      stops: [{
        reportIds: [8702],
        destination_name: 'Audit Store Branch',
        customer_email_to: 'buyer@auditstore.ph',
        customer_email_cc: 'mgr@auditstore.ph'
      }],
      dispatchInfo: { pickup_batch_id: 'PU-2026-8702', driver_name: 'Driver Ben', truck_plate: 'ABC 1234' },
      isTestMode: false
    });

    // Test Mode on a LIVE record must NOT leak live customer email into externalTo or TO
    const arrivalTestRes = await notificationService.sendCustomerWarehouseArrivalEmailsByStop({
      reports: [liveCustomerReport],
      receiptSummary: [{ id: 8702, rma_number: 'RMA-2026-08702-CUST', name: 'Audit Sample Juice 1L', expectedQty: 4, receivedQty: 4, isComplete: true, shortageQty: 0 }],
      dispatchInfo: { pickup_batch_id: 'PU-2026-8702', received_by: 'QA Staff' },
      warehousePhotos: [],
      isTestMode: true,
      customerEmailTo: 'real-live-buyer@auditstore.ph'
    });

    const rejectRes = await notificationService.sendCustomerClaimRejectedEmail({
      reports: [liveCustomerReport],
      rejectionReason: 'Outside return window',
      notes: 'Expired',
      isTestMode: false,
      customerEmailTo: 'buyer@auditstore.ph'
    });

    // Invite email must throw if /api/send-email returns HTTP 200 { success: false }
    const origFetch = window.fetch;
    let inviteThrewOnHttp200Failure = false;
    window.fetch = async (url, opts) => {
      if (String(url).includes('/api/send-email')) {
        return new Response(JSON.stringify({ success: false, error: 'SMTP_APP_PASSWORD_INVALID' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(url, opts);
    };
    try {
      await inviteService.sendInviteEmail({
        token: 'inv_live_8702',
        stream_type: 'customer_inbound',
        authorized_email: 'buyer@auditstore.ph',
        entity_name: 'Audit Store Branch'
      });
    } catch (err) {
      inviteThrewOnHttp200Failure = /SMTP_APP_PASSWORD_INVALID/.test(String(err?.message || ''));
    } finally {
      window.fetch = origFetch;
    }

    return {
      dispOk: dispRes.success,
      arrivalTestOk: arrivalTestRes.success,
      rejectOk: rejectRes.success,
      inviteThrewOnHttp200Failure
    };
  });

  expect(diagResult.dispOk).toBe(true);
  expect(diagResult.arrivalTestOk).toBe(true);
  expect(diagResult.rejectOk).toBe(true);
  expect(diagResult.inviteThrewOnHttp200Failure).toBe(true);

  const dispMail = capturedEmails.find((e) => e.emailType === 'customer_pickup_dispatch');
  const arrivalMail = capturedEmails.find((e) => e.emailType === 'customer_warehouse_arrival');
  const rejectMail = capturedEmails.find((e) => e.emailType === 'customer_claim_rejected');

  expect(dispMail.from).toBe('finance2@keysysincorporated.com');
  expect(dispMail.cc).toContain('ae.cust@pingconmarketing.com');
  expect(dispMail.externalRecipientContext.externalTo).toContain('buyer@auditstore.ph');

  expect(arrivalMail.to).not.toContain('real-live-buyer@auditstore.ph');
  expect(arrivalMail.externalRecipientContext.externalTo).toEqual([]);
  expect(arrivalMail.text).toContain('RMA-2026-08702-CUST');

  expect(rejectMail.from).toBe('finance2@keysysincorporated.com');
  expect(rejectMail.cc).toContain('ae.cust@pingconmarketing.com');
  expect(rejectMail.text).toContain('Outside return window');
});
