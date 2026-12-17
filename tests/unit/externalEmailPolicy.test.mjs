import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXTERNAL_EMAIL_CONFIG,
  SUPPLIER_EXTERNAL_EMAIL_TYPES,
  CUSTOMER_EXTERNAL_EMAIL_TYPES,
  parseExternalEmailConfig,
  normalizeExternalEmailTypeKey,
  isExternalEmailTypeEnabled,
  classifyAndFilterExternalRecipients,
  buildSuppressedExternalRecipientsBannerHtml,
  buildSuppressedExternalRecipientsBannerText,
  injectSuppressedExternalBanner
} from '../../src/utils/externalEmailPolicy.js';

test('defaults both global external email toggles to OFF (false)', () => {
  assert.equal(DEFAULT_EXTERNAL_EMAIL_CONFIG.supplierExternalEmailsEnabled, false);
  assert.equal(DEFAULT_EXTERNAL_EMAIL_CONFIG.customerExternalEmailsEnabled, false);
  const parsed = parseExternalEmailConfig(null);
  assert.equal(parsed.supplierExternalEmailsEnabled, false);
  assert.equal(parsed.customerExternalEmailsEnabled, false);
});

test('suppresses external supplier emails when global supplier toggle is OFF while preserving internal recipients', () => {
  const res = classifyAndFilterExternalRecipients({
    toList: ['claims@mondelez-vendor.com'],
    ccList: ['billing@mondelez-vendor.com', 'mgan@pingconmarketing.com', 'azgodev@gmail.com'],
    emailType: 'pickup_debit_claim',
    partyType: 'supplier',
    partyName: 'Mondelez',
    explicitExternalTo: ['claims@mondelez-vendor.com'],
    explicitExternalCc: ['billing@mondelez-vendor.com'],
    globalConfig: { supplierExternalEmailsEnabled: false, customerExternalEmailsEnabled: false },
    internalFallbackTo: ['azgodev@gmail.com'],
    internalFallbackCc: ['mgan@pingconmarketing.com']
  });

  assert.equal(res.hasSuppressedExternal, true);
  assert.deepEqual(res.suppressedSupplierTo, ['claims@mondelez-vendor.com']);
  assert.deepEqual(res.suppressedSupplierCc, ['billing@mondelez-vendor.com']);
  assert.equal(res.finalTo.includes('claims@mondelez-vendor.com'), false);
  assert.equal(res.finalCc.includes('billing@mondelez-vendor.com'), false);
  assert.equal(res.finalTo.includes('azgodev@gmail.com'), true);
  assert.equal(res.finalCc.includes('mgan@pingconmarketing.com'), true);
});

test('suppresses a single supplier when global toggle is ON but per-supplier email_enabled is false', () => {
  const supplierDirectory = [
    { supplier_name: 'Mondelez', email_to: 'claims@mondelez-vendor.com', email_cc: '', email_enabled: false },
    { supplier_name: 'Century Pacific', email_to: 'rtv@centurypacific.com', email_cc: '', email_enabled: true }
  ];

  const suppressed = classifyAndFilterExternalRecipients({
    toList: ['claims@mondelez-vendor.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'weekly_supplier_report',
    partyType: 'supplier',
    partyName: 'Mondelez',
    globalConfig: { supplierExternalEmailsEnabled: true, customerExternalEmailsEnabled: false },
    supplierDirectory,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(suppressed.hasSuppressedExternal, true);
  assert.deepEqual(suppressed.suppressedSupplierTo, ['claims@mondelez-vendor.com']);
  assert.ok(suppressed.suppressionReasons.some((r) => r.includes('Mondelez')));
  assert.deepEqual(suppressed.finalTo, ['azgodev@gmail.com']);

  const allowed = classifyAndFilterExternalRecipients({
    toList: ['rtv@centurypacific.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'weekly_supplier_report',
    partyType: 'supplier',
    partyName: 'Century Pacific',
    globalConfig: { supplierExternalEmailsEnabled: true, customerExternalEmailsEnabled: false },
    supplierDirectory,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(allowed.hasSuppressedExternal, false);
  assert.deepEqual(allowed.finalTo, ['rtv@centurypacific.com']);
});

test('suppresses external customer emails when global customer toggle is OFF or per-customer toggle is OFF', () => {
  const customerDirectory = [
    { customer_name: 'Savemore Makati', email_to: 'manager@savemore.com', email_cc: 'ap@savemore.com', email_enabled: false }
  ];

  const res = classifyAndFilterExternalRecipients({
    toList: ['azgodev@gmail.com', 'manager@savemore.com'],
    ccList: ['ap@savemore.com', 'mgan@pingconmarketing.com'],
    emailType: 'customer_pickup_dispatch',
    partyType: 'customer',
    partyName: 'Savemore Makati',
    explicitExternalTo: ['manager@savemore.com'],
    explicitExternalCc: ['ap@savemore.com'],
    globalConfig: { supplierExternalEmailsEnabled: true, customerExternalEmailsEnabled: true },
    customerDirectory
  });

  assert.equal(res.hasSuppressedExternal, true);
  assert.deepEqual(res.suppressedCustomerTo, ['manager@savemore.com']);
  assert.deepEqual(res.suppressedCustomerCc, ['ap@savemore.com']);
  assert.deepEqual(res.finalTo, ['azgodev@gmail.com']);
  assert.deepEqual(res.finalCc, ['mgan@pingconmarketing.com']);
});

test('renders idempotent Intended External Recipients banner in HTML and plain text', () => {
  const policy = {
    hasSuppressedExternal: true,
    suppressedSupplierTo: ['claims@mondelez-vendor.com'],
    suppressedSupplierCc: ['ap@mondelez-vendor.com'],
    suppressedCustomerTo: [],
    suppressedCustomerCc: [],
    suppressionReasons: ['Global External Supplier Emails is disabled in Settings']
  };

  const bannerHtml = buildSuppressedExternalRecipientsBannerHtml(policy);
  assert.ok(bannerHtml.includes('Intended External Recipients (Not Sent'));
  assert.ok(bannerHtml.includes('claims@mondelez-vendor.com'));
  assert.ok(bannerHtml.includes('ap@mondelez-vendor.com'));

  const bannerText = buildSuppressedExternalRecipientsBannerText(policy);
  assert.ok(bannerText.includes('Intended External Recipients (Not Sent'));
  assert.ok(bannerText.includes('claims@mondelez-vendor.com'));

  const first = injectSuppressedExternalBanner('<div>Body</div>', 'Body', policy);
  const second = injectSuppressedExternalBanner(first.html, first.text, policy);
  assert.equal(first.html, second.html);
  assert.equal(first.text, second.text);
});

test('per-type supplier toggles allow enabling ONLY Weekly Consolidated Supplier Report while suppressing follow-ups & pickups', () => {
  const cfg = parseExternalEmailConfig({
    supplierExternalEmailsEnabled: true,
    customerExternalEmailsEnabled: false,
    supplierEmailTypes: {
      weekly_supplier_report: true,
      supplier_followup: false,
      pickup_debit_claim: false,
      pickup_replacement: false,
      followup_closed: false,
      supplier_invite: false
    }
  });

  assert.equal(isExternalEmailTypeEnabled(cfg, 'supplier', 'weekly_supplier_report'), true);
  assert.equal(isExternalEmailTypeEnabled(cfg, 'supplier', 'supplier_followup'), false);
  assert.equal(isExternalEmailTypeEnabled(cfg, 'supplier', 'pickup_debit_claim'), false);

  const weekly = classifyAndFilterExternalRecipients({
    toList: ['rtv@vendor.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'weekly_supplier_report',
    partyType: 'supplier',
    partyName: 'Vendor Corp',
    explicitExternalTo: ['rtv@vendor.com'],
    globalConfig: cfg,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(weekly.hasSuppressedExternal, false);
  assert.deepEqual(weekly.finalTo, ['rtv@vendor.com']);

  const followUp = classifyAndFilterExternalRecipients({
    toList: ['rtv@vendor.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'supplier_followup',
    partyType: 'supplier',
    partyName: 'Vendor Corp',
    explicitExternalTo: ['rtv@vendor.com'],
    globalConfig: cfg,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(followUp.hasSuppressedExternal, true);
  assert.deepEqual(followUp.suppressedSupplierTo, ['rtv@vendor.com']);
  assert.deepEqual(followUp.finalTo, ['azgodev@gmail.com']);
  assert.ok(followUp.suppressionReasons.some((r) => r.includes('Step 2 — 10-Day Pickup Window Notice')));
});

test('master toggle OFF overrides individual per-type toggles for both suppliers and customers', () => {
  const cfg = parseExternalEmailConfig({
    supplierExternalEmailsEnabled: false,
    customerExternalEmailsEnabled: false,
    supplierEmailTypes: { weekly_supplier_report: true },
    customerEmailTypes: { customer_credit_memo: true }
  });
  assert.equal(isExternalEmailTypeEnabled(cfg, 'supplier', 'weekly_supplier_report'), false);
  assert.equal(isExternalEmailTypeEnabled(cfg, 'customer', 'customer_credit_memo'), false);
});

test('normalizes customer resolution aliases (pickup_debit_claim -> customer_credit_memo, pickup_replacement -> customer_replacement) and invite_email by party', () => {
  assert.equal(normalizeExternalEmailTypeKey('pickup_debit_claim', 'customer'), 'customer_credit_memo');
  assert.equal(normalizeExternalEmailTypeKey('pickup_replacement', 'customer'), 'customer_replacement');
  assert.equal(normalizeExternalEmailTypeKey('invite_email', 'supplier'), 'supplier_invite');
  assert.equal(normalizeExternalEmailTypeKey('invite_email', 'customer'), 'customer_invite');
  assert.equal(SUPPLIER_EXTERNAL_EMAIL_TYPES.length, 7);
  assert.equal(CUSTOMER_EXTERNAL_EMAIL_TYPES.length, 6);

  const cfg = parseExternalEmailConfig({
    supplierExternalEmailsEnabled: true,
    customerExternalEmailsEnabled: true,
    supplierEmailTypes: { supplier_invite: false },
    customerEmailTypes: { customer_credit_memo: false, customer_invite: true }
  });

  const custCm = classifyAndFilterExternalRecipients({
    toList: ['buyer@store.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'pickup_debit_claim',
    partyType: 'customer',
    partyName: 'Store Branch',
    explicitExternalTo: ['buyer@store.com'],
    globalConfig: cfg,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(custCm.hasSuppressedExternal, true);
  assert.deepEqual(custCm.suppressedCustomerTo, ['buyer@store.com']);
  assert.ok(custCm.suppressionReasons.some((r) => r.includes('Credit Memo Resolution')));

  const supInvite = classifyAndFilterExternalRecipients({
    toList: ['vendor-user@supplier.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'invite_email',
    partyType: 'supplier',
    partyName: 'Supplier Inc',
    explicitExternalTo: ['vendor-user@supplier.com'],
    globalConfig: cfg,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(supInvite.hasSuppressedExternal, true);
  assert.ok(supInvite.suppressionReasons.some((r) => r.includes('Supplier Portal Invites')));

  const custInvite = classifyAndFilterExternalRecipients({
    toList: ['buyer@store.com'],
    ccList: ['mgan@pingconmarketing.com'],
    emailType: 'invite_email',
    partyType: 'customer',
    partyName: 'Store Branch',
    explicitExternalTo: ['buyer@store.com'],
    globalConfig: cfg,
    internalFallbackTo: ['azgodev@gmail.com']
  });
  assert.equal(custInvite.hasSuppressedExternal, false);
  assert.deepEqual(custInvite.finalTo, ['buyer@store.com']);
});
