import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  scrubLiveEmailsDeep,
  buildClonedTestRmaPayload,
  buildClonedTestCreditMemoPayload,
  buildClonedTestDebitClaimPayload,
  buildClonedTestReplacementMeta,
  findExistingTestClone,
  resolveLinkedLiveReportsForCreditMemo,
  resolveLinkedLiveReportsForDebitClaim
} from '../../src/utils/cloneToTestMode.js';
import { isTestRecord } from '../../src/utils/rmaHelpers.js';
import { isTestRecord as apiIsTestRecord } from '../../api/_lib/rmaApiSerializer.js';
import { handleDailyFollowUp } from '../../api/_lib/dailyFollowUpHandler.js';

const LIVE_SUPPLIER_EMAIL = 'vendor.claims@realsupplier.com';
const LIVE_SUPPLIER_CC = 'ap.manager@realsupplier.com';
const LIVE_CUSTOMER_EMAIL = 'branch.mgr@realstore.com';
const LIVE_AE_EMAIL = 'ae.sales@pingconmarketing.com';
const SANDBOX_EMAIL = 'sandbox.qa@pingconmarketing.com';

function buildSampleLiveCustomerRma(overrides = {}) {
  return {
    id: 101,
    rma_number: 'RMA-2026-0101-AB12',
    rma_type: 'customer_inbound',
    barcode: '4800016644833',
    code: 'SKU-101',
    name: 'Oishi Prawn Crackers 50g',
    quantity: 12,
    supplier_name: 'Oishi Foods Corp',
    store_branch: 'Savemore Market Makati',
    price: 45,
    price_with_vat: 50.4,
    unit_name: 'pc',
    status: 'received_at_dock',
    reason: '1- Damaged Box / Damaged Packaging',
    ae_name: 'Jane Doe',
    ae_email: LIVE_AE_EMAIL,
    reporter_contact: LIVE_CUSTOMER_EMAIL,
    google_drive_folder_id: 'live-drive-folder-999',
    google_drive_folder_url: 'https://drive.google.com/drive/folders/live-drive-folder-999',
    notes: 'Original live warehouse note',
    ai_document_metadata: {
      customer_email_to: LIVE_CUSTOMER_EMAIL,
      customer_email_cc: LIVE_AE_EMAIL,
      supplier_email_to: LIVE_SUPPLIER_EMAIL,
      supplier_email_cc: LIVE_SUPPLIER_CC,
      initial_email_sent_at: '2026-12-01T08:00:00Z',
      initial_email_audit: {
        to: [LIVE_CUSTOMER_EMAIL],
        cc: [LIVE_AE_EMAIL]
      },
      follow_up: {
        supplier_email_to: LIVE_SUPPLIER_EMAIL,
        supplier_email_cc: LIVE_SUPPLIER_CC,
        customer_email_to: LIVE_CUSTOMER_EMAIL,
        customer_email_cc: LIVE_AE_EMAIL,
        sent_days: [1, 2, 3],
        last_sent_at: '2026-12-05T05:00:00Z',
        last_sent_day: 3,
        history: [{ day: 1, to: [LIVE_CUSTOMER_EMAIL] }]
      },
      customer_pickup: {
        destination_name: 'Savemore Market Makati',
        customer_email_to: LIVE_CUSTOMER_EMAIL,
        customer_email_cc: LIVE_AE_EMAIL
      },
      supplier_pickup: {
        supplier_name: 'Oishi Foods Corp',
        supplier_email_to: LIVE_SUPPLIER_EMAIL,
        supplier_email_cc: LIVE_SUPPLIER_CC
      }
    },
    ...overrides
  };
}

function assertZeroLiveEmails(obj, label) {
  const serialized = JSON.stringify(obj).toLowerCase();
  for (const liveEmail of [LIVE_SUPPLIER_EMAIL, LIVE_SUPPLIER_CC, LIVE_CUSTOMER_EMAIL, LIVE_AE_EMAIL]) {
    assert.equal(
      serialized.includes(liveEmail),
      false,
      `${label} must NOT contain live email ${liveEmail}`
    );
  }
}

test('1. scrubLiveEmailsDeep strips every live email across nested metadata while preserving allowedSandboxEmail', () => {
  const dirty = {
    ae_email: LIVE_AE_EMAIL,
    supplier_email_to: LIVE_SUPPLIER_EMAIL,
    cc: [LIVE_SUPPLIER_CC, LIVE_CUSTOMER_EMAIL],
    nested: {
      follow_up: {
        recipients: [LIVE_CUSTOMER_EMAIL],
        note: `Contact ${LIVE_SUPPLIER_EMAIL} or ${SANDBOX_EMAIL}`
      }
    }
  };
  const cleaned = scrubLiveEmailsDeep(dirty, {
    replacementEmail: '',
    allowedSandboxEmail: SANDBOX_EMAIL
  });

  assertZeroLiveEmails(cleaned, 'scrubLiveEmailsDeep output');
  assert.equal(cleaned.ae_email, '');
  assert.deepEqual(cleaned.cc, []);
  assert.ok(cleaned.nested.follow_up.note.includes(SANDBOX_EMAIL));
  // Original untouched
  assert.equal(dirty.ae_email, LIVE_AE_EMAIL);
});

test('2. Customer Hub & Supplier RTV RMA cloning creates isolated RMA-TEST- payloads, scrubs emails, strips Drive links, and never mutates Live source', () => {
  const liveCust = buildSampleLiveCustomerRma();
  const liveCustSnapshot = JSON.stringify(liveCust);

  const clonedCust = buildClonedTestRmaPayload(liveCust, {
    newRmaNumber: 'RMA-TEST-2026-0001-QA11',
    sandboxEmail: SANDBOX_EMAIL,
    clonedBy: 'Danilo Alvaro Jr.'
  });

  // Live source strictly immutable
  assert.equal(JSON.stringify(liveCust), liveCustSnapshot);
  assert.equal(isTestRecord(liveCust), false);
  assert.equal(apiIsTestRecord(liveCust), false);

  // Cloned record strictly Test Mode
  assert.equal(clonedCust.id, undefined);
  assert.equal(clonedCust.rma_number, 'RMA-TEST-2026-0001-QA11');
  assert.equal(clonedCust.is_test, true);
  assert.equal(clonedCust.test_mode, true);
  assert.equal(clonedCust.ai_document_metadata.is_test, true);
  assert.equal(clonedCust.ai_document_metadata.test_mode, true);
  assert.ok(clonedCust.notes.includes('[TEST_MODE]'));
  assert.equal(clonedCust.google_drive_folder_id, null);
  assert.equal(clonedCust.google_drive_folder_url, null);
  assert.equal(clonedCust.ai_document_metadata.cloned_from_live.refNumber, 'RMA-2026-0101-AB12');
  assert.equal(clonedCust.ai_document_metadata.cloned_from_live.id, 101);
  assert.deepEqual(clonedCust.ai_document_metadata.follow_up.sent_days, []);
  assert.equal(clonedCust.ai_document_metadata.initial_email_sent_at, undefined);
  assert.equal(isTestRecord(clonedCust), true);
  assert.equal(apiIsTestRecord(clonedCust), true);
  assertZeroLiveEmails(clonedCust, 'Cloned Customer RMA');

  // Supplier RTV RMA
  const liveSup = buildSampleLiveCustomerRma({
    id: 202,
    rma_number: 'RMA-2026-0202-SUP1',
    rma_type: 'supplier_outbound',
    notes: '[RTV: RTV-2026-0005-LIVE] Supplier return'
  });
  const clonedSup = buildClonedTestRmaPayload(liveSup, {
    newRmaNumber: 'RMA-TEST-2026-0002-QA22',
    sandboxEmail: SANDBOX_EMAIL,
    clonedBy: 'Danilo Alvaro Jr.'
  });
  assert.equal(clonedSup.rma_type, 'supplier_outbound');
  assert.equal(clonedSup.notes.includes('RTV-2026-0005-LIVE'), false);
  assert.equal(isTestRecord(clonedSup), true);
  assertZeroLiveEmails(clonedSup, 'Cloned Supplier RTV RMA');
});

test('3. Consolidated Credit Memo (CM-) cloning remaps child RMAs strictly to RMA-TEST- and scrubs finance/AE emails', () => {
  const child1 = buildSampleLiveCustomerRma({ id: 301, rma_number: 'RMA-2026-0301-CM01' });
  const child2 = buildSampleLiveCustomerRma({ id: 302, rma_number: 'RMA-2026-0302-CM02' });
  const liveMemo = {
    id: 50,
    credit_memo_number: 'CM-2026-0050-LIVE',
    rma_number: 'RMA-2026-0301-CM01, RMA-2026-0302-CM02',
    report_id: 301,
    supplier_name: 'Savemore Market Makati',
    customer_ae_name: 'Jane Doe',
    customer_ae_email: LIVE_AE_EMAIL,
    credit_issued_by: 'Analiza B. Benoza',
    credit_issued_by_email: 'analiza@savemore.com',
    quantity: 24,
    amount: 1209.6,
    credit_amount: 1209.6,
    consolidated_rma_numbers: ['RMA-2026-0301-CM01', 'RMA-2026-0302-CM02'],
    consolidated_report_ids: [301, 302],
    consolidated_items: [
      { rma_number: 'RMA-2026-0301-CM01', report_id: 301, customer_email: LIVE_CUSTOMER_EMAIL, quantity: 12 },
      { rma_number: 'RMA-2026-0302-CM02', report_id: 302, customer_email: LIVE_CUSTOMER_EMAIL, quantity: 12 }
    ]
  };

  const linked = resolveLinkedLiveReportsForCreditMemo(liveMemo, [child1, child2]);
  assert.equal(linked.length, 2);

  const clonedChildren = linked.map((r, idx) => ({
    ...buildClonedTestRmaPayload(r, { newRmaNumber: `RMA-TEST-2026-030${idx + 1}-XX0${idx + 1}` }),
    id: 9001 + idx
  }));

  const clonedCm = buildClonedTestCreditMemoPayload(liveMemo, {
    newCmNumber: 'CM-TEST-2026-0001-QA99',
    clonedChildReports: clonedChildren,
    sandboxEmail: SANDBOX_EMAIL
  });

  assert.equal(isTestRecord(liveMemo), false);
  assert.equal(isTestRecord(clonedCm), true);
  assert.equal(apiIsTestRecord(clonedCm), true);
  assert.equal(clonedCm.credit_memo_number, 'CM-TEST-2026-0001-QA99');
  assert.deepEqual(clonedCm.consolidated_report_ids, [9001, 9002]);
  assert.equal(clonedCm.consolidated_report_ids.includes(301), false);
  assert.equal(clonedCm.consolidated_rma_numbers.every((n) => /^RMA-TEST-/i.test(n)), true);
  assert.equal(clonedCm.customer_ae_email, '');
  assert.equal(clonedCm.credit_issued_by_email, '');
  assert.equal(clonedCm.cloned_from_live.refNumber, 'CM-2026-0050-LIVE');
  assertZeroLiveEmails(clonedCm, 'Cloned Credit Memo');
});

test('4. Consolidated Supplier Debit Claim (RTV-) & Buffer Replacement (BUF-) cloning preserve isolation and isTestRecord() === true', () => {
  const supChild = buildSampleLiveCustomerRma({
    id: 401,
    rma_number: 'RMA-2026-0401-RTV1',
    rma_type: 'supplier_outbound',
    ai_document_metadata: {
      supplier_pickup: {
        claim_number: 'RTV-2026-0010-LIVE',
        supplier_email_to: LIVE_SUPPLIER_EMAIL
      }
    }
  });
  const liveClaim = {
    claim_number: 'RTV-2026-0010-LIVE',
    supplier_name: 'Oishi Foods Corp',
    total_quantity: 12,
    total_claim_amount: 604.8,
    items: [{ id: 401, rma_number: 'RMA-2026-0401-RTV1', quantity: 12 }]
  };

  const linkedSup = resolveLinkedLiveReportsForDebitClaim(liveClaim, [supChild]);
  assert.equal(linkedSup.length, 1);

  const clonedSupChild = {
    ...buildClonedTestRmaPayload(supChild, {
      newRmaNumber: 'RMA-TEST-2026-0401-RT01',
      linkedClaimNumberOverride: 'RTV-TEST-2026-0001-QA10'
    }),
    id: 9401
  };
  const clonedClaim = buildClonedTestDebitClaimPayload(liveClaim, {
    newRtvNumber: 'RTV-TEST-2026-0001-QA10',
    clonedChildReports: [clonedSupChild]
  });

  assert.equal(isTestRecord(liveClaim), false);
  assert.equal(isTestRecord({ claim_number: clonedClaim.claimNumber, is_test: clonedClaim.isTest, items: clonedClaim.items }), true);
  assert.equal(clonedClaim.items[0].id, 9401);
  assert.equal(clonedClaim.items[0].rma_number, 'RMA-TEST-2026-0401-RT01');
  assert.equal(clonedClaim.clonedFromLive.refNumber, 'RTV-2026-0010-LIVE');
  assertZeroLiveEmails(clonedClaim, 'Cloned Supplier Debit Claim');

  // Buffer Replacement (BUF-TEST-)
  const liveBufBatch = {
    id: 'BUF-2026-0008-LIVE',
    ref_number: 'BUF-2026-0008-LIVE',
    status: 'generated',
    deduction_si_numbers: ['DR-9001'],
    settlement_notes: 'Handed over to driver'
  };
  const clonedBufMeta = buildClonedTestReplacementMeta(liveBufBatch, {
    newRefNumber: 'BUF-TEST-2026-0001-BF01',
    stream: 'customer'
  });
  assert.equal(isTestRecord({ ref_number: clonedBufMeta.refNumber }), true);
  assert.equal(apiIsTestRecord({ ref_number: clonedBufMeta.refNumber }), true);
  assert.equal(isTestRecord(liveBufBatch), false);

  // Duplicate clone detection
  const existing = findExistingTestClone(supChild, {
    recordType: 'supplier_rtv',
    testReportsList: [clonedSupChild]
  });
  assert.equal(existing?.refNumber, 'RMA-TEST-2026-0401-RT01');
});

test('5. Live report/cron filters strictly exclude all cloned Test records', () => {
  const liveRma = buildSampleLiveCustomerRma();
  const clonedRma = buildClonedTestRmaPayload(liveRma, { newRmaNumber: 'RMA-TEST-2026-0999-ZZ99' });
  const mixed = [liveRma, clonedRma];

  const liveOnly = mixed.filter((r) => isTestRecord(r) === false);
  const testOnly = mixed.filter((r) => isTestRecord(r) === true);

  assert.equal(liveOnly.length, 1);
  assert.equal(liveOnly[0].rma_number, 'RMA-2026-0101-AB12');
  assert.equal(testOnly.length, 1);
  assert.equal(testOnly[0].rma_number, 'RMA-TEST-2026-0999-ZZ99');
});

test('6. api/send-email.js enforces server-side -TEST- auto-escalation guard against accidental Live sends', () => {
  const src = fs.readFileSync(path.resolve('api/send-email.js'), 'utf8');
  assert.match(src, /hasTestRefInPayload/);
  assert.match(src, /RMA\|CM\|RTV\|BUF\)-TEST-/);
  assert.match(src, /const effectiveIsTestMode = Boolean\(isTestMode \|\| hasTestRefInPayload\)/);
  assert.match(src, /if \(effectiveIsTestMode\)/);
});

test('7. dailyFollowUpHandler in Test Mode NEVER delivers to Live Supplier or Live Customer Directory emails even when supplier/customer name matches', async () => {
  const clonedTestReport = {
    ...buildClonedTestRmaPayload(buildSampleLiveCustomerRma(), {
      newRmaNumber: 'RMA-TEST-2026-0777-FU01',
      sandboxEmail: SANDBOX_EMAIL
    }),
    id: 9777,
    created_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
  };

  const sentMails = [];
  const fakeSettings = [
    { key: 'test_sandbox_email', value: SANDBOX_EMAIL },
    {
      key: 'supplier_directory_store',
      value: [{ supplier_name: 'Oishi Foods Corp', email_to: LIVE_SUPPLIER_EMAIL, email_cc: LIVE_SUPPLIER_CC, email_enabled: true }]
    },
    {
      key: 'customer_directory_store',
      value: [{ supplier_name: 'Savemore Market Makati', email_to: LIVE_CUSTOMER_EMAIL, email_cc: LIVE_AE_EMAIL, email_enabled: true }]
    },
    { key: 'test_supplier_directory_store', value: [] },
    { key: 'test_customer_directory_store', value: [] }
  ];

  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      in: () => chain,
      eq: () => chain,
      ilike: () => chain,
      maybeSingle: () => chain,
      not: () => chain,
      or: () => chain,
      order: () => chain,
      limit: () => chain,
      update: () => chain,
      upsert: async () => ({ data: [], error: null }),
      then: (resolve) => {
        if (table === 'rma_settings') return resolve({ data: fakeSettings, error: null });
        if (table === 'rma_reports') return resolve({ data: [clonedTestReport], error: null });
        if (table === 'products') return resolve({ data: [], error: null });
        return resolve({ data: [], error: null });
      }
    };
    return chain;
  };

  const fakeRes = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };

  await handleDailyFollowUp(
    { method: 'POST', query: {}, headers: {} },
    fakeRes,
    { isTestMode: true, force: true, respectSchedule: false, operation: 'run_all', rmaNumber: clonedTestReport.rma_number },
    {
      supabaseClient: { from: makeQuery },
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'QA' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'finance@pingconmarketing.com',
        transporter: {
          sendMail: async (mail) => {
            sentMails.push(mail);
            return { messageId: 'mock-id' };
          }
        }
      })
    }
  );

  for (const mail of sentMails) {
    const allRecipients = `${mail.to || ''} ${mail.cc || ''}`.toLowerCase();
    assert.equal(allRecipients.includes(LIVE_SUPPLIER_EMAIL), false, 'Must NEVER email Live supplier');
    assert.equal(allRecipients.includes(LIVE_CUSTOMER_EMAIL), false, 'Must NEVER email Live customer');
    assert.equal(allRecipients.includes(LIVE_AE_EMAIL), false, 'Must NEVER email Live AE');
    assert.ok(allRecipients.includes(SANDBOX_EMAIL), 'Test Mode follow-up must route to Sandbox email');
  }
});
