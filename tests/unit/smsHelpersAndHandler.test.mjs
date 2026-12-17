import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SEMAPHORE_STANDARD_ENDPOINT,
  MAX_SINGLE_SMS_CHARS,
  normalizePhMobileNumber,
  isValidPhMobileNumber,
  formatPhMobileDisplay,
  sanitizeGsm7SmsText,
  buildRmaSmsTemplate
} from '../../src/utils/smsHelpers.js';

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

test('buildRmaSmsTemplate produces <= 160-char GSM-7 templates for all events and prepends [TEST] in Test Mode', () => {
  const events = ['customer_pickup_dispatched', 'customer_warehouse_arrived', 'supplier_followup', 'status_update', 'test_ping'];
  for (const ev of events) {
    const liveMsg = buildRmaSmsTemplate(
      ev,
      {
        rmaNumber: 'RMA-2026-1234',
        itemCount: 3,
        driverName: 'Juan Dela Cruz',
        truckPlate: 'ABC-1234',
        qtySummary: '12/12 pcs',
        statusLabel: 'Credit Memo Issued',
        actionNote: 'Check with Pingcon Finance team.'
      },
      { isTestMode: false }
    );
    assert.ok(liveMsg.length > 10 && liveMsg.length <= 160, `${ev} live length=${liveMsg.length}`);
    assert.ok(!liveMsg.startsWith('[TEST]'), `${ev} live should not have [TEST] prefix`);

    const testMsg = buildRmaSmsTemplate(
      ev,
      { rmaNumber: 'RMA-TEST-1234', driverName: 'Test Driver', truckPlate: 'TST-999', qtySummary: '5 pcs' },
      { isTestMode: true }
    );
    assert.ok(testMsg.startsWith('[TEST] '), `${ev} test must start with [TEST] `);
    assert.ok(testMsg.length <= 160, `${ev} test length=${testMsg.length}`);
  }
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
