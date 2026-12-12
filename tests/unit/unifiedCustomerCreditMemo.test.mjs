import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractBuildPickupFormCopiesList() {
  const src = readSrc('src/utils/pickupFormPdf.js');
  const match = src.match(/export function buildPickupFormCopiesList\([\s\S]*?return copies;\r?\n\}/);
  assert.ok(match, 'buildPickupFormCopiesList function should exist in pickupFormPdf.js');
  const fnSource = match[0].replace(/^export\s+/, '');
  return new Function(`${fnSource}\nreturn buildPickupFormCopiesList;`)();
}

test('buildPickupFormCopiesList emits exact Customer Hub copy badges', () => {
  const buildPickupFormCopiesList = extractBuildPickupFormCopiesList();
  const copies = buildPickupFormCopiesList({
    ourCopyCount: 1,
    otherCopyCount: 1,
    isCustomerStream: true,
    companyShortLabel: 'PINGCON'
  });
  assert.equal(copies.length, 2);
  assert.equal(copies[0].title, 'COPY 1 OF 2 — OUR COMPANY COPY (PINGCON RETAIN)');
  assert.equal(copies[1].title, 'COPY 2 OF 2 — CUSTOMER COPY');

  const multi = buildPickupFormCopiesList({
    ourCopyCount: 2,
    otherCopyCount: 1,
    isCustomerStream: true,
    companyShortLabel: 'PINGCON'
  });
  assert.equal(multi.length, 3);
  assert.equal(multi[2].title, 'COPY 3 OF 3 — CUSTOMER COPY');
});

test('App.jsx and CustomerHubTab.jsx remove duplicate CreditMemoModal / CreditMemoVoucherModal flows', () => {
  const appSrc = readSrc('src/App.jsx');
  assert.doesNotMatch(appSrc, /import\s+CreditMemoModal\s+from/);
  assert.doesNotMatch(appSrc, /import\s+CreditMemoVoucherModal\s+from/);
  assert.doesNotMatch(appSrc, /<CreditMemoModal\b/);
  assert.doesNotMatch(appSrc, /<CreditMemoVoucherModal\b/);

  const hubSrc = readSrc('src/components/CustomerHubTab.jsx');
  assert.doesNotMatch(hubSrc, /bulk-credit-memo-btn/);
  assert.doesNotMatch(hubSrc, /Issue Finance Credit Memo/);
  assert.doesNotMatch(hubSrc, /Consolidated CM \(/);
});

test('SupplierPickupFormModal.jsx renders exact Customer Hub Letter titles, Non-VAT breakdown, and read-only 3-column signatures', () => {
  const modalSrc = readSrc('src/components/SupplierPickupFormModal.jsx');
  assert.match(modalSrc, /CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM/);
  assert.match(modalSrc, /CUSTOMER REPLACEMENT & HANDOVER VALIDATION FORM/);
  assert.match(modalSrc, /Customer \/ Store \/ Organization Name/);
  assert.match(modalSrc, /Customer Address \/ Branch/);
  assert.match(modalSrc, /Processed By/);
  assert.match(modalSrc, /Non-VAT Base:/);
  assert.match(modalSrc, /FINANCE HEAD/);
  assert.match(modalSrc, /WAREHOUSE HEAD/);
  assert.match(modalSrc, /Warehouse Head Approval/);
  assert.doesNotMatch(modalSrc, /Head of Warehouse \/ Processed By/);
  assert.match(modalSrc, /CUSTOMER \/ STORE REPRESENTATIVE/);
  assert.match(modalSrc, /form-finance-head-readonly/);
  assert.match(modalSrc, /form-warehouse-head-readonly/);
  assert.match(modalSrc, /normalizeCreditMemosToReports/);
});

test('QuickRMAActionModal.jsx & SupplierFollowUpModal.jsx remove Supplier RTV wording and 10-day timeline in Customer Hub', () => {
  const quickSrc = readSrc('src/components/QuickRMAActionModal.jsx');
  assert.match(quickSrc, /customer-hub-lifecycle-strip/);
  assert.match(quickSrc, /Edit Customer & Email/);
  assert.match(quickSrc, /Credit Memo Form/);
  assert.match(quickSrc, /Reset Customer Return Workflow to Pending/);
  // Ensure FollowUpTimelineCard is only rendered when isSupplierStream
  const timelineMatches = quickSrc.match(/<FollowUpTimelineCard/g) || [];
  assert.equal(timelineMatches.length, 2);
  assert.match(quickSrc, /\{isSupplierStream \? \(\s*<FollowUpTimelineCard/s);

  const followSrc = readSrc('src/components/SupplierFollowUpModal.jsx');
  assert.match(followSrc, /customerDirectoryService/);
  assert.match(followSrc, /Edit Customer & Email Details/);
  assert.match(followSrc, /Save Customer & Email/);
  assert.match(followSrc, /\{isSupplierStream && \(\s*<>/s);
});
