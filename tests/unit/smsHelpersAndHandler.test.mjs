import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SEMAPHORE_STANDARD_ENDPOINT,
  MAX_SINGLE_SMS_CHARS,
  TEST_SANDBOX_PHONE_SETTINGS_KEY,
  normalizePhMobileNumber,
  isValidPhMobileNumber,
  formatPhMobileDisplay,
  sanitizeGsm7SmsText,
  buildRmaSmsTemplate
} from '../../src/utils/smsHelpers.js';
import {
  SUPPLIER_EXTERNAL_EMAIL_TYPES,
  CUSTOMER_EXTERNAL_EMAIL_TYPES,
  EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
  TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
  evaluateExternalSmsFallbackPolicy
} from '../../src/utils/externalEmailPolicy.js';
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY
} from '../../src/utils/supplierDirectoryHelpers.js';
import { sendSemaphoreSmsInternal } from '../../api/_lib/semaphoreSmsHandler.js';

const ROOT = process.cwd();

test('normalizePhMobileNumber accepts 09XX, +639XX, 639XX, 9XX with formatting and rejects invalid inputs', () => {
  assert.equal(normalizePhMobileNumber('09171234567'), '09171234567');
  assert.equal(normalizePhMobileNumber('+63 917-123-4567'), '09171234567');
  assert.equal(normalizePhMobileNumber('639171234567'), '09171234567');
  assert.equal(normalizePhMobileNumber('917 123 4567'), '09171234567');
  assert.equal(isValidPhMobileNumber('+639181234567'), true);

  // Reject emails, landlines, short numbers, non-PH numbers
  assert.equal(normalizePhMobileNumber('maria@customer.com'), '');
  assert.equal(normalizePhMobileNumber('0281234567'), '');
  assert.equal(normalizePhMobileNumber('0917123'), '');
  assert.equal(normalizePhMobileNumber('+14155551234'), '');
  assert.equal(isValidPhMobileNumber(''), false);

  assert.equal(formatPhMobileDisplay('+639171234567'), '0917-123-4567');
});

test('sanitizeGsm7SmsText strips Unicode/emojis and clamps strictly to <= 160 ASCII chars (1 credit)', () => {
  const dirty = 'Pingcon RMA 📦: “RMA-2026-0001” — Ready for pickup • Please bring ID… ' + 'A'.repeat(180);
  const cleaned = sanitizeGsm7SmsText(dirty);
  assert.ok(cleaned.length <= MAX_SINGLE_SMS_CHARS, `Expected <= 160 chars, got ${cleaned.length}`);
  assert.ok(/^[\x20-\x7E]+$/.test(cleaned), 'Expected pure GSM-7 ASCII characters only');
  assert.ok(cleaned.endsWith('...'));
});

test('buildRmaSmsTemplate produces <= 160-char GSM-7 templates for all 13 external events + utilities and prepends [TEST] in Test Mode', () => {
  const events = [
    ...SUPPLIER_EXTERNAL_EMAIL_TYPES.map((t) => t.id),
    ...CUSTOMER_EXTERNAL_EMAIL_TYPES.map((t) => t.id),
    'customer_pickup_dispatched',
    'customer_warehouse_arrived',
    'status_update',
    'test_ping'
  ];
  for (const ev of events) {
    const liveMsg = buildRmaSmsTemplate(
      ev,
      {
        rmaNumber: 'RMA-2026-1234',
        itemCount: 3,
        driverName: 'Juan Dela Cruz',
        truckPlate: 'ABC-1234',
        qtySummary: '12/12 pcs',
        claimNumber: 'RTV-2026-0099',
        partyName: 'Suy Sing Commercial Corporation — Main Branch',
        periodLabel: '2026-12-01 to 2026-12-07',
        totalRmas: 14,
        pendingPickupCount: 5,
        closeReason: 'Picked Up by Supplier Driver',
        rejectionReason: 'Expired beyond allowable return window',
        inviteUrl: 'https://rma.pingcon.ph/intake?token=abc12345',
        statusLabel: 'Credit Memo Issued',
        actionNote: 'Check with Pingcon Finance team.'
      },
      { isTestMode: false }
    );
    assert.ok(liveMsg.length > 10 && liveMsg.length <= 160, `${ev} live length=${liveMsg.length}`);
    assert.ok(/^[\x20-\x7E]+$/.test(liveMsg), `${ev} live must be pure GSM-7 ASCII`);
    assert.ok(!liveMsg.startsWith('[TEST]'), `${ev} live should not have [TEST] prefix`);

    const testMsg = buildRmaSmsTemplate(
      ev,
      {
        rmaNumber: 'RMA-TEST-1234',
        driverName: 'Test Driver',
        truckPlate: 'TST-999',
        qtySummary: '5 pcs',
        claimNumber: 'CM-TEST-001',
        partyName: 'Test Partner',
        periodLabel: 'All Time',
        totalRmas: 4,
        pendingPickupCount: 2,
        rejectionReason: 'Incomplete items'
      },
      { isTestMode: true }
    );
    assert.ok(testMsg.startsWith('[TEST] '), `${ev} test must start with [TEST] `);
    assert.ok(testMsg.length <= 160, `${ev} test length=${testMsg.length}`);
    assert.ok(/^[\x20-\x7E]+$/.test(testMsg), `${ev} test must be pure GSM-7 ASCII`);
  }
});

test('evaluateExternalSmsFallbackPolicy enforces Email-Primary, PH Mobile, and all 3 External Delivery Control layers', () => {
  const allSupplierOn = {
    supplierExternalEmailsEnabled: true,
    customerExternalEmailsEnabled: true,
    supplierEmailTypes: Object.fromEntries(SUPPLIER_EXTERNAL_EMAIL_TYPES.map((t) => [t.id, t.defaultEnabled !== false])),
    customerEmailTypes: Object.fromEntries(CUSTOMER_EXTERNAL_EMAIL_TYPES.map((t) => [t.id, true]))
  };

  // 1. Email present + valid mobile -> EMAIL ONLY (SMS skipped, 0 credits)
  const emailPresent = evaluateExternalSmsFallbackPolicy({
    partyType: 'supplier',
    partyName: 'Acme Corp',
    emailType: 'supplier_followup',
    externalEmails: ['claims@acme.com'],
    phoneNumber: '+639171234567',
    globalConfig: allSupplierOn
  });
  assert.equal(emailPresent.allowed, false);
  assert.equal(emailPresent.reasonCode, 'EMAIL_PRESENT');

  // 2. No email + valid PH mobile + toggles ON -> ALLOWED
  const allowedSup = evaluateExternalSmsFallbackPolicy({
    partyType: 'supplier',
    partyName: 'Acme Corp',
    emailType: 'pickup_debit_claim',
    externalEmails: [],
    phoneNumber: '+63 917-123-4567',
    globalConfig: allSupplierOn
  });
  assert.equal(allowedSup.allowed, true);
  assert.equal(allowedSup.normalizedPhone, '09171234567');

  // 3. Neither email nor valid PH mobile -> NO_VALID_MOBILE
  const noPhone = evaluateExternalSmsFallbackPolicy({
    partyType: 'customer',
    partyName: 'Store A',
    emailType: 'customer_claim_rejected',
    externalEmails: [],
    phoneNumber: '0281234567',
    globalConfig: allSupplierOn
  });
  assert.equal(noPhone.allowed, false);
  assert.equal(noPhone.reasonCode, 'NO_VALID_MOBILE');

  // 4. Global toggle OFF -> GLOBAL_TOGGLE_OFF
  const globalOff = evaluateExternalSmsFallbackPolicy({
    partyType: 'customer',
    partyName: 'Store A',
    emailType: 'customer_credit_memo',
    externalEmails: [],
    phoneNumber: '09181234567',
    globalConfig: { ...allSupplierOn, customerExternalEmailsEnabled: false }
  });
  assert.equal(globalOff.allowed, false);
  assert.equal(globalOff.reasonCode, 'GLOBAL_TOGGLE_OFF');

  // 5. Per-type toggle OFF (rma_auto_disposed defaults to OFF!) -> TYPE_TOGGLE_OFF
  const autoDisposeDefaultOff = evaluateExternalSmsFallbackPolicy({
    partyType: 'supplier',
    partyName: 'Acme Corp',
    emailType: 'rma_auto_disposed',
    externalEmails: [],
    phoneNumber: '09171234567',
    globalConfig: allSupplierOn
  });
  assert.equal(autoDisposeDefaultOff.allowed, false);
  assert.equal(autoDisposeDefaultOff.reasonCode, 'TYPE_TOGGLE_OFF');

  // 6. Per-contact directory toggle OFF -> CONTACT_TOGGLE_OFF (by name OR by phone)
  const contactOff = evaluateExternalSmsFallbackPolicy({
    partyType: 'supplier',
    partyName: 'Muted Supplier',
    emailType: 'weekly_supplier_report',
    externalEmails: [],
    phoneNumber: '09175551111',
    globalConfig: allSupplierOn,
    supplierDirectory: [{ supplier_name: 'Muted Supplier', contact_phone: '09175551111', email_enabled: false }]
  });
  assert.equal(contactOff.allowed, false);
  assert.equal(contactOff.reasonCode, 'CONTACT_TOGGLE_OFF');
});

test('sendSemaphoreSmsInternal enforces server-side policy gate, Test Mode sandbox isolation, and 0-credit dry-run', async () => {
  const fetchCalls = [];
  const mockFetch = async (url, opts) => {
    fetchCalls.push({ url, body: opts?.body });
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify([{ message_id: '98765', status: 'Queued', sender_name: 'Pingcon' }])
    };
  };
  const mockCfg = {
    configured: true,
    apiKey: 'test-key',
    senderName: 'Pingcon',
    endpoint: SEMAPHORE_STANDARD_ENDPOINT,
    tier: 'standard'
  };

  const liveSettings = new Map([
    [EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY, {
      supplierExternalEmailsEnabled: true,
      customerExternalEmailsEnabled: true,
      supplierEmailTypes: { supplier_followup: true, rma_auto_disposed: false },
      customerEmailTypes: { customer_claim_rejected: true }
    }],
    [SUPPLIER_DIRECTORY_SETTINGS_KEY, [{ supplier_name: 'Live Vendor', contact_phone: '09171112222', email_enabled: true }]],
    [CUSTOMER_DIRECTORY_SETTINGS_KEY, []]
  ]);

  // A. Email present -> skipped, Semaphore NOT called
  const resEmail = await sendSemaphoreSmsInternal(
    {
      to: '09171112222',
      message: 'Pingcon RMA update',
      partyType: 'supplier',
      partyName: 'Live Vendor',
      emailType: 'supplier_followup',
      externalEmails: ['vendor@live.com'],
      isTestMode: false
    },
    { preloadedSettings: liveSettings, fetchFn: mockFetch, semaphoreConfig: mockCfg }
  );
  assert.equal(resEmail.skipped, true);
  assert.equal(resEmail.reasonCode, 'EMAIL_PRESENT');
  assert.equal(resEmail.creditsUsed, 0);
  assert.equal(fetchCalls.length, 0);

  // B. rma_auto_disposed toggle OFF -> blockedByPolicy, Semaphore NOT called
  const resBlocked = await sendSemaphoreSmsInternal(
    {
      to: '09171112222',
      message: 'Pingcon RMA auto-disposed',
      partyType: 'supplier',
      partyName: 'Live Vendor',
      emailType: 'rma_auto_disposed',
      externalEmails: [],
      isTestMode: false
    },
    { preloadedSettings: liveSettings, fetchFn: mockFetch, semaphoreConfig: mockCfg }
  );
  assert.equal(resBlocked.skipped, true);
  assert.equal(resBlocked.blockedByPolicy, true);
  assert.equal(resBlocked.reasonCode, 'TYPE_TOGGLE_OFF');
  assert.equal(fetchCalls.length, 0);

  // C. Live no-email + valid PH mobile + toggles ON -> sends 1 credit SMS
  const resLiveSent = await sendSemaphoreSmsInternal(
    {
      to: '+63 917-111-2222',
      message: 'Pingcon RMA: RMA-2026-0001 ready for pickup.',
      partyType: 'supplier',
      partyName: 'Live Vendor',
      emailType: 'supplier_followup',
      externalEmails: [],
      isTestMode: false
    },
    { preloadedSettings: liveSettings, fetchFn: mockFetch, semaphoreConfig: mockCfg }
  );
  assert.equal(resLiveSent.success, true);
  assert.equal(resLiveSent.creditsUsed, 1);
  assert.equal(resLiveSent.sentTo, '09171112222');
  assert.equal(fetchCalls.length, 1);

  // D. Test Mode with blank sandbox phone -> 0-credit dry-run (never calls Semaphore!)
  const testSettingsBlank = new Map([
    [TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY, {
      supplierExternalEmailsEnabled: true,
      customerExternalEmailsEnabled: true,
      supplierEmailTypes: { supplier_followup: true },
      customerEmailTypes: { customer_claim_rejected: true }
    }],
    [TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY, []],
    [TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY, []],
    [SUPPLIER_DIRECTORY_SETTINGS_KEY, [{ supplier_name: 'Live Vendor', contact_phone: '09171112222' }]],
    [CUSTOMER_DIRECTORY_SETTINGS_KEY, []],
    [TEST_SANDBOX_PHONE_SETTINGS_KEY, '']
  ]);
  const resDryRun = await sendSemaphoreSmsInternal(
    {
      to: '09171112222',
      message: 'Pingcon RMA: Test update',
      rmaNumber: 'RMA-TEST-999',
      partyType: 'customer',
      partyName: 'Test Store',
      emailType: 'customer_claim_rejected',
      externalEmails: [],
      isTestMode: true
    },
    { preloadedSettings: testSettingsBlank, fetchFn: mockFetch, semaphoreConfig: mockCfg }
  );
  assert.equal(resDryRun.dryRun, true);
  assert.equal(resDryRun.creditsUsed, 0);
  assert.equal(resDryRun.sentTo, '');
  assert.equal(fetchCalls.length, 1);

  // E. Test Mode with sandbox phone -> routes strictly to sandbox phone (NEVER live number) with [TEST] prefix
  testSettingsBlank.set(TEST_SANDBOX_PHONE_SETTINGS_KEY, '09179998888');
  const resSandbox = await sendSemaphoreSmsInternal(
    {
      to: '09171112222',
      message: 'Pingcon RMA: Test update',
      rmaNumber: 'RMA-TEST-999',
      partyType: 'customer',
      partyName: 'Test Store',
      emailType: 'customer_claim_rejected',
      externalEmails: [],
      isTestMode: true
    },
    { preloadedSettings: testSettingsBlank, fetchFn: mockFetch, semaphoreConfig: mockCfg }
  );
  assert.equal(resSandbox.success, true);
  assert.equal(resSandbox.dryRun, false);
  assert.equal(resSandbox.sentTo, '09179998888');
  assert.ok(resSandbox.message.startsWith('[TEST] '));
  assert.equal(fetchCalls.length, 2);
  assert.ok(fetchCalls[1].body.includes('number=09179998888'), 'Must send ONLY to sandbox phone');
  assert.ok(!fetchCalls[1].body.includes('09171112222'), 'Must NEVER send to live directory phone');
});

test('Semaphore backend handler strictly uses Standard 1-credit endpoint and enforces Test Mode isolation', () => {
  assert.equal(SEMAPHORE_STANDARD_ENDPOINT, 'https://api.semaphore.co/api/v4/messages');
  const handlerSrc = fs.readFileSync(path.join(ROOT, 'api/_lib/semaphoreSmsHandler.js'), 'utf8');
  assert.ok(
    !handlerSrc.includes('/api/v4/priority') && !handlerSrc.includes('/api/v4/otp'),
    'Must NEVER call Semaphore priority or OTP 2-credit endpoints'
  );
  assert.ok(
    handlerSrc.includes('SEMAPHORE_STANDARD_ENDPOINT'),
    'Must call SEMAPHORE_STANDARD_ENDPOINT'
  );
  assert.ok(
    handlerSrc.includes('dryRun: true') && handlerSrc.includes('TEST_SANDBOX_PHONE_SETTINGS_KEY'),
    'Must dry-run in Test Mode when sandbox phone is blank and enforce test_sandbox_phone isolation'
  );
  assert.ok(
    !handlerSrc.includes('VITE_SEMAPHORE'),
    'Must NEVER read SEMAPHORE_API_KEY from frontend VITE_ env vars'
  );
});

test('Vercel serverless function count stays within 12-function cap and Site Contact Email UI is removed', () => {
  const apiDir = path.join(ROOT, 'api');
  const routedFunctions = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === '_lib') continue;
        walk(full);
      } else if (ent.name.endsWith('.js')) {
        routedFunctions.push(path.relative(ROOT, full));
      }
    }
  };
  walk(apiDir);
  assert.ok(routedFunctions.length <= 12, `Expected <= 12 Vercel functions, found ${routedFunctions.length}: ${routedFunctions.join(', ')}`);

  const custDirSrc = fs.readFileSync(path.join(ROOT, 'src/components/CustomerDirectoryModal.jsx'), 'utf8');
  const dispatchSrc = fs.readFileSync(path.join(ROOT, 'src/components/CustomerPickupDispatchModal.jsx'), 'utf8');
  assert.ok(!custDirSrc.includes('Site Contact Email'), 'CustomerDirectoryModal must not render Site Contact Email');
  assert.ok(!dispatchSrc.includes('Site Contact Email'), 'CustomerPickupDispatchModal must not render Site Contact Email');
  assert.ok(custDirSrc.includes('customer-dir-contact-phone-input'), 'CustomerDirectoryModal must include Mobile # for SMS input');
  assert.ok(dispatchSrc.includes('dispatch-destination-phone-input'), 'CustomerPickupDispatchModal must include Mobile # for SMS input');
});
