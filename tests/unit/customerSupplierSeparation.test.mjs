import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  resolveReportPartyAndEmails,
  computeFourStepWorkflow
} from '../../src/utils/followUpWorkflow.js';
import {
  isSyntheticUnroutableEmail,
  isPlaceholderOrTestEmail,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY
} from '../../src/utils/supplierDirectoryHelpers.js';

const ROOT = process.cwd();

test('Issue 1 & 2: resolveReportPartyAndEmails NEVER pulls Supplier Directory emails for customer_inbound RMAs', () => {
  const dir = [
    {
      supplier_name: 'Suy Sing Commercial Corp',
      email_to: 's9_sales@suysing.com',
      email_cc: 'pw-customer-cc@pingcon-test.local'
    }
  ];
  const customerReport = {
    rma_number: 'RMA-TEST-2026-00266-KC5LC',
    rma_type: 'customer_inbound',
    store_branch: 'sari sari store',
    supplier_name: 'Suy Sing Commercial Corp',
    ai_document_metadata: {
      follow_up: {
        supplier_email_to: 's9_sales@suysing.com',
        supplier_email_cc: 'pw-customer-cc@pingcon-test.local'
      },
      customer_pickup: {
        customer_email_to: 'store@customer.ph',
        customer_email_cc: 'acct@customer.ph'
      }
    }
  };

  const party = resolveReportPartyAndEmails(customerReport, [], { directory: dir });
  assert.equal(party.hasValidSupplier, false);
  assert.equal(party.supplierName, '');
  assert.equal(party.supplierEmailTo, '');
  assert.equal(party.supplierEmailCc, '');
  assert.deepEqual(party.toEmails, ['store@customer.ph']);
  assert.deepEqual(party.ccEmails, ['acct@customer.ph']);
  assert.equal(party.customerBranch, 'sari sari store');
});

test('Issue 2: computeFourStepWorkflow disables 10-day countdown for customer_inbound RMAs', () => {
  const customerReport = {
    rma_number: 'RMA-2026-00999-ABC12',
    rma_type: 'customer_inbound',
    store_branch: 'Savemore Cubao',
    created_at: new Date(Date.now() - 5 * 86400000).toISOString(),
    status: 'pending'
  };
  const wf = computeFourStepWorkflow(customerReport, [], { customerFollowUpDefaultEnabled: true });
  assert.equal(wf.followUpEnabled, false);
});

test('Issue 2: resolveReportPartyAndEmails still resolves Supplier Directory for supplier_outbound RMAs', () => {
  const dir = [
    {
      supplier_name: 'Suy Sing Commercial Corp',
      email_to: 's9_sales@suysing.com',
      email_cc: 'cc@suysing.com'
    }
  ];
  const supplierReport = {
    rma_number: 'RMA-2026-00555-SUP11',
    rma_type: 'supplier_outbound',
    supplier_name: 'Suy Sing Commercial Corp'
  };
  const party = resolveReportPartyAndEmails(supplierReport, [], { directory: dir });
  assert.equal(party.hasValidSupplier, true);
  assert.equal(party.supplierName, 'Suy Sing Commercial Corp');
  assert.deepEqual(party.toEmails, ['s9_sales@suysing.com']);
  assert.deepEqual(party.ccEmails, ['cc@suysing.com']);
});

test('Issue 4: isSyntheticUnroutableEmail blocks .local, .test, .invalid, .example, @pingcon-test.local', () => {
  assert.equal(isSyntheticUnroutableEmail('pw-customer-cc@pingcon-test.local'), true);
  assert.equal(isSyntheticUnroutableEmail('foo@bar.local'), true);
  assert.equal(isSyntheticUnroutableEmail('foo@bar.test'), true);
  assert.equal(isSyntheticUnroutableEmail('foo@bar.invalid'), true);
  assert.equal(isSyntheticUnroutableEmail('foo@bar.example'), true);
  assert.equal(isSyntheticUnroutableEmail('foo@example.com'), true);
  assert.equal(isSyntheticUnroutableEmail('mgan@pingconmarketing.com'), false);
  assert.equal(isSyntheticUnroutableEmail('s9_sales@suysing.com'), false);
  assert.equal(isPlaceholderOrTestEmail('pw-customer-cc@pingcon-test.local'), true);
  assert.equal(CUSTOMER_DIRECTORY_SETTINGS_KEY, 'customer_directory_store');
  assert.equal(TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY, 'test_customer_directory_store');
});

test('Issue 2, 3, 4 static contract checks: api/send-email.js & notificationService.js guards present', () => {
  const sendEmailSrc = fs.readFileSync(path.join(ROOT, 'api/send-email.js'), 'utf8');
  assert.match(sendEmailSrc, /SUPPLIER_DIRECTORY_SETTINGS_KEY/);
  assert.match(sendEmailSrc, /CUSTOMER_DIRECTORY_SETTINGS_KEY/);
  assert.match(sendEmailSrc, /isSyntheticUnroutableEmail/);
  assert.match(sendEmailSrc, /Blocked Live Directory Email\(s\)/);
  assert.match(sendEmailSrc, /Simulated \/ Unroutable Test Email\(s\)/);
  assert.match(sendEmailSrc, /Would Send to Customer \/ Store \(LIVE\)/);

  const notifSrc = fs.readFileSync(path.join(ROOT, 'src/services/notificationService.js'), 'utf8');
  assert.match(notifSrc, /\[Customer Return - Credit Memo \/ Handover\]/);
  assert.match(notifSrc, /\[Customer Return - Replacement\]/);
  assert.match(notifSrc, /emailType:\s*'customer_pickup_dispatch'/);
  assert.match(notifSrc, /emailType:\s*'customer_warehouse_arrival'/);
  assert.match(notifSrc, /emailType:\s*'customer_claim_rejected'/);
  assert.match(notifSrc, /customerToList:\s*extraTo/);
});
