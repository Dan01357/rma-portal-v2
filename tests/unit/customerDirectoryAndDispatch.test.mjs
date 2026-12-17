import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY,
  getCustomerDirectorySettingsKey,
  getCustomerDirectoryStorageKey,
  normalizeCustomerDirectoryKey,
  isPlaceholderCustomerName,
  parseCustomerDirectoryValue,
  isBlockedLiveCustomerName,
  isBlockedLiveCustomerContact,
  deduplicateEmailList,
  findDuplicateContactEmails,
  mergeAndDeduplicateRecipients
} from '../../src/utils/customerDirectoryHelpers.js';
import { buildRmaMatrixDataset } from '../../src/utils/exportMatrixXlsx.js';
import { buildRmaAuditMatrixDataset } from '../../src/utils/exportAuditMatrixXlsx.js';
import { buildRmaAlertXlsxBytes } from '../../src/utils/rmaAlertXlsx.js';
import { buildCustomerCreditMemosXlsxBytes } from '../../src/utils/exportLedgerXlsx.js';

test('Customer Directory isolates Live and Test Mode settings & localStorage keys', () => {
  assert.equal(getCustomerDirectorySettingsKey(false), CUSTOMER_DIRECTORY_SETTINGS_KEY);
  assert.equal(getCustomerDirectorySettingsKey(true), TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY);
  assert.notEqual(CUSTOMER_DIRECTORY_SETTINGS_KEY, TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY);

  assert.equal(getCustomerDirectoryStorageKey(false), CUSTOMER_DIRECTORY_STORAGE_KEY);
  assert.equal(getCustomerDirectoryStorageKey(true), TEST_CUSTOMER_DIRECTORY_STORAGE_KEY);
  assert.notEqual(CUSTOMER_DIRECTORY_STORAGE_KEY, TEST_CUSTOMER_DIRECTORY_STORAGE_KEY);
});

test('Customer Directory parses JSONB arrays and JSON strings safely and normalizes keys', () => {
  const sample = [
    {
      customer_name: 'Savemore Market — Makati',
      pickup_address: '123 Ayala Ave., Makati City',
      email_to: 'receiving@savemore.com'
    }
  ];
  assert.deepEqual(parseCustomerDirectoryValue(sample), sample);
  assert.deepEqual(parseCustomerDirectoryValue(JSON.stringify(sample)), sample);
  assert.deepEqual(parseCustomerDirectoryValue('bad-json'), []);
  assert.equal(normalizeCustomerDirectoryKey('  Savemore   Makati  '), 'savemore makati');
  assert.equal(isPlaceholderCustomerName('Pending'), true);
  assert.equal(isPlaceholderCustomerName('Savemore Makati'), false);
});

test('Customer Directory blocks placeholder/test customer names and test emails in Live Mode', () => {
  assert.equal(isBlockedLiveCustomerName('PW Test Store'), true);
  assert.equal(isBlockedLiveCustomerName('Playwright Mart'), true);
  assert.equal(isBlockedLiveCustomerName('Test Customer Alpha'), true);
  assert.equal(isBlockedLiveCustomerName('Puregold Cubao'), false);

  assert.equal(
    isBlockedLiveCustomerContact('Puregold Cubao', 'store@example.com', ''),
    true
  );
  assert.equal(
    isBlockedLiveCustomerContact('Puregold Cubao', 'store@pingcon-test.local', ''),
    true
  );
  assert.equal(
    isBlockedLiveCustomerContact('Puregold Cubao', 'receiving@puregold.com.ph', 'ap@puregold.com.ph'),
    false
  );
});

test('Customer Hub modals use catalogService.uploadPhoto (no legacy FormData to /api/upload-photo)', () => {
  const modalFiles = [
    'src/components/CustomerPickupDispatchModal.jsx',
    'src/components/CustomerWarehouseReceiptModal.jsx',
    'src/components/CustomerRejectClaimModal.jsx'
  ];

  for (const relPath of modalFiles) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(
      src.includes('new FormData()'),
      false,
      `${relPath} must not send FormData to /api/upload-photo`
    );
    assert.equal(
      src.includes('catalogService.uploadPhoto('),
      true,
      `${relPath} must upload photos via catalogService.uploadPhoto(...)`
    );
  }
});

test('CustomerPickupDispatchModal integrates Customer Directory, Timestamp Camera, and structured items table', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/CustomerPickupDispatchModal.jsx'),
    'utf8'
  );
  assert.ok(src.includes('CameraCaptureModal'), 'Must render CameraCaptureModal');
  assert.ok(src.includes('ImageLightboxModal'), 'Must render ImageLightboxModal for thumbnails');
  assert.ok(src.includes('customerDirectoryService'), 'Must integrate customerDirectoryService');
  assert.ok(src.includes('dispatch-items-table'), 'Must render structured desktop items table');
  assert.ok(src.includes('dispatch-destination-name-input'), 'Must include destination company/store input');
  assert.ok(src.includes('dispatch-destination-address-input'), 'Must include exact pickup address input');
});

test('Upgraded [Pickup Team Dispatched] email template includes enterprise sections and omits RTV/countdown/PDF', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/notificationService.js'),
    'utf8'
  );
  const startIdx = src.indexOf('generateCustomerPickupDispatchEmailHtml(');
  const endIdx = src.indexOf('async sendCustomerWarehouseArrivalEmail(');
  assert.ok(startIdx > 0 && endIdx > startIdx, 'Must define generateCustomerPickupDispatchEmailHtml');

  const section = src.slice(startIdx, endIdx);
  assert.ok(section.includes('Pickup Destination (Company / Store):'), 'Must include destination company/store');
  assert.ok(section.includes('Pickup Address / Location:'), 'Must include destination pickup address');
  assert.ok(section.includes('Dispatched Driver &amp; Vehicle Details'), 'Must include driver & vehicle card');
  assert.ok(section.includes('Itemized Return Breakdown'), 'Must include itemized return table');
  assert.ok(section.includes('Timestamped Dispatch Verification Photos'), 'Must include dispatch verification photos');
  assert.ok(section.includes('Initial Reported Customer Damage Photos'), 'Must include customer damage photos');

  // Explicitly omitted features for Customer Hub Dispatch Pickup
  assert.equal(section.includes('10-Calendar-Day'), false, 'Must NOT include 10-day countdown');
  assert.equal(section.includes('renderWorkflowStepsHtml'), false, 'Must NOT include daily pickup tracker');
  assert.equal(section.includes('Debit Claim'), false, 'Must NOT include Supplier RTV / AP Debit Claim wording');
  assert.equal(section.includes('generatePickupFormPdfAttachment'), false, 'Must NOT attach a PDF');
  assert.equal(section.includes('application/pdf'), false, 'Must NOT attach a PDF');
});

test('Duplicate Email Notice & recipient deduplication handle case-insensitive and trimmed matches', () => {
  const dupTo = findDuplicateContactEmails(
    '  Maria.Santos@Customer.COM ',
    'store@customer.com, maria.santos@customer.com',
    'ap@customer.com'
  );
  assert.equal(dupTo.isDuplicate, true);
  assert.deepEqual(dupTo.matchedEmails, ['maria.santos@customer.com']);
  assert.deepEqual(dupTo.matchedIn, ['to']);

  const dupCc = findDuplicateContactEmails(
    'AP@Customer.com',
    'store@customer.com',
    'ap@customer.com'
  );
  assert.equal(dupCc.isDuplicate, true);
  assert.deepEqual(dupCc.matchedIn, ['cc']);

  const distinct = findDuplicateContactEmails(
    'site@customer.com',
    'store@customer.com',
    'ap@customer.com'
  );
  assert.equal(distinct.isDuplicate, false);

  const merged = mergeAndDeduplicateRecipients({
    to: 'Store@Customer.com, ops@customer.com',
    extraTo: '  store@customer.com  ',
    cc: 'OPS@customer.com, accounting@customer.com'
  });
  assert.deepEqual(merged.toList, ['store@customer.com', 'ops@customer.com']);
  assert.deepEqual(merged.ccList, ['accounting@customer.com']);

  const mergedDistinctSite = mergeAndDeduplicateRecipients({
    to: 'store@customer.com',
    extraTo: 'site@customer.com',
    cc: 'site@customer.com, accounting@customer.com'
  });
  assert.deepEqual(mergedDistinctSite.toList, ['store@customer.com', 'site@customer.com']);
  assert.deepEqual(mergedDistinctSite.ccList, ['accounting@customer.com']);

  assert.deepEqual(deduplicateEmailList('A@b.com; a@b.com, c@d.com'), ['a@b.com', 'c@d.com']);
});

test('Live Mode blocks test/placeholder Site Contact Email in Customer Directory and api/send-email.js', () => {
  assert.equal(
    isBlockedLiveCustomerContact('Puregold Cubao', 'receiving@puregold.com.ph', '', 'site@example.com'),
    true
  );
  assert.equal(
    isBlockedLiveCustomerContact('Puregold Cubao', 'receiving@puregold.com.ph', '', 'site@pingcon-test.local'),
    true
  );
  assert.equal(
    isBlockedLiveCustomerContact('Puregold Cubao', 'receiving@puregold.com.ph', '', 'site@puregold.com.ph'),
    false
  );

  const sendEmailSrc = fs.readFileSync(path.resolve(process.cwd(), 'api/send-email.js'), 'utf8');
  assert.ok(
    sendEmailSrc.includes('entry?.contact_email ?? entry?.contactEmail'),
    'api/send-email.js must include Live Customer Directory contact_email in Test Mode isolation set'
  );
});

test('Multi-stop Customer Pickup Dispatch & Stage C arrival preserve per-stop scoping and persist destination_contact_email', () => {
  const modalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CustomerPickupDispatchModal.jsx'), 'utf8');
  assert.ok(modalSrc.includes('dispatch-add-rma-btn'), 'Must render Add RMA Customer Report button');
  assert.ok(modalSrc.includes('dispatch-destination-phone-input'), 'Must render Mobile # for SMS input');
  assert.ok(modalSrc.includes('dispatch-sms-fallback-notice'), 'Must render SMS Fallback Notice when no email is set');
  assert.ok(modalSrc.includes('upsertContactsBatch'), 'Must batch-save Customer Directory updates');
  assert.ok(modalSrc.includes('sendCustomerPickupDispatchEmailsByStop'), 'Must send separate per-stop dispatch emails');

  const catalogSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/catalogService.js'), 'utf8');
  assert.ok(catalogSrc.includes('destination_contact_email: destContactEmail'), 'Must persist destination_contact_email');
  assert.ok(catalogSrc.includes('pickup_stop_id: pickupStopId'), 'Must persist per-stop pickup_stop_id');

  const receiptSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CustomerWarehouseReceiptModal.jsx'), 'utf8');
  assert.ok(
    receiptSrc.includes('sendCustomerWarehouseArrivalEmailsByStop'),
    'Stage C Warehouse Arrival must send per-stop arrival emails when batch spans multiple customers'
  );
});

test('Excel exports accurately represent multi-stop Customer Pickup Dispatch metadata', () => {
  const reportA = {
    id: 901,
    rma_number: 'RMA-2026-0901',
    rma_type: 'customer_inbound',
    status: 'pickup_dispatched',
    name: 'Test Sardines 155g',
    code: 'SKU-901',
    barcode: '4800000000901',
    quantity: 10,
    unit_name: 'pc',
    price: 25,
    store_branch: 'Savemore Makati',
    created_at: '2026-12-16T02:00:00.000Z',
    ai_document_metadata: {
      customer_pickup: {
        pickup_batch_id: 'PICKUP-2026-MULTI',
        pickup_stop_id: 'PICKUP-2026-MULTI-S1',
        destination_name: 'Savemore Market — Makati',
        destination_address: '123 Ayala Ave., Makati City',
        destination_contact_person: 'Maria Santos',
        destination_contact_email: 'maria@savemore.ph',
        customer_email_to: 'receiving@savemore.ph',
        driver_name: 'Juan Dela Cruz',
        truck_plate: 'NBC-1234',
        dispatched_at: '2026-12-16T03:00:00.000Z'
      }
    }
  };
  const reportB = {
    id: 902,
    rma_number: 'RMA-2026-0902',
    rma_type: 'customer_inbound',
    status: 'pickup_dispatched',
    name: 'Test Corned Beef 175g',
    code: 'SKU-902',
    barcode: '4800000000902',
    quantity: 5,
    unit_name: 'pc',
    price: 40,
    store_branch: 'Puregold Cubao',
    created_at: '2026-12-16T02:10:00.000Z',
    ai_document_metadata: {
      customer_pickup: {
        pickup_batch_id: 'PICKUP-2026-MULTI',
        pickup_stop_id: 'PICKUP-2026-MULTI-S2',
        destination_name: 'Puregold Cubao',
        destination_address: '88 Aurora Blvd., QC',
        destination_contact_person: 'Jose Rizal',
        destination_contact_email: 'jose@puregold.ph',
        customer_email_to: 'ap@puregold.ph',
        driver_name: 'Juan Dela Cruz',
        truck_plate: 'NBC-1234',
        dispatched_at: '2026-12-16T03:00:00.000Z'
      }
    }
  };

  const matrix = buildRmaMatrixDataset({
    reports: [reportA, reportB],
    stream: 'customer_inbound',
    isTestMode: false,
    startDate: '2026-12-16',
    endDate: '2026-12-16'
  });
  assert.equal(matrix.rows.length, 2);
  assert.equal(matrix.rows[0].storeBranch, 'Savemore Market — Makati');
  assert.equal(matrix.rows[1].storeBranch, 'Puregold Cubao');
  assert.ok(matrix.rows[0].driverAndPlate.includes('Juan Dela Cruz'));
  assert.ok(matrix.rows[0].driverAndPlate.includes('NBC-1234'));
  assert.equal(matrix.rows[0].claimOrMemoNo, 'PICKUP-2026-MULTI');

  const audit = buildRmaAuditMatrixDataset({
    reports: [reportA, reportB],
    stream: 'customer_inbound',
    isTestMode: false,
    startDate: '2026-12-16',
    endDate: '2026-12-16'
  });
  assert.equal(audit.rows.length, 2);
  assert.ok(audit.rows[0].pickupRefAndNotes.includes('PICKUP-2026-MULTI'));
  assert.ok(audit.rows[0].pickupRefAndNotes.includes('Savemore Market — Makati'));
  assert.ok(audit.rows[1].pickupRefAndNotes.includes('Puregold Cubao'));

  const alertBytes = buildRmaAlertXlsxBytes(reportA);
  assert.ok(alertBytes instanceof Uint8Array && alertBytes.length > 200);

  const cmExport = buildCustomerCreditMemosXlsxBytes([
    {
      credit_memo_number: 'CM-2026-001',
      created_at: '2026-12-16T04:00:00.000Z',
      rma_number: 'RMA-2026-0901',
      quantity: 10,
      credit_amount: 250,
      status: 'issued',
      ai_document_metadata: reportA.ai_document_metadata
    }
  ]);
  assert.equal(cmExport.rows[0][2], 'Savemore Market — Makati');
});
