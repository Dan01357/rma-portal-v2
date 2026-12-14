import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Register lightweight ESM resolver for Vite-style extensionless relative imports
// and stub supabaseClient so we can unit-test the real notificationService.js under Node.
const loaderCode = `
  import fs from 'node:fs';
  import path from 'node:path';
  import { fileURLToPath, pathToFileURL } from 'node:url';

  export async function resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('supabaseClient') || specifier.endsWith('supabaseClient.js')) {
      return {
        url: 'data:text/javascript,' + encodeURIComponent(\`
          export const supabase = {
            from: () => ({
              select: () => ({ in: async () => ({ data: [], error: null }), eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
              upsert: async () => ({ data: null, error: null }),
              update: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) })
            }),
            auth: { getSession: async () => ({ data: { session: null } }) }
          };
        \`),
        shortCircuit: true
      };
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !path.extname(specifier) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidate = path.resolve(parentDir, specifier + '.js');
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  }
`;
register('data:text/javascript,' + encodeURIComponent(loaderCode));

// Minimal browser-like globals for importing frontend services under Node
const storageMap = new Map();
globalThis.localStorage = {
  getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k),
  clear: () => storageMap.clear()
};
globalThis.window = {
  location: { origin: 'https://rma-portal-pingconmarketing.vercel.app' },
  localStorage: globalThis.localStorage,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {}
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};
globalThis.Event = class Event {
  constructor(type) {
    this.type = type;
  }
};

const { notificationService } = await import('../../src/services/notificationService.js');
const { authService } = await import('../../src/services/authService.js');
const { buildRmaAlertXlsxAttachment } = await import('../../src/utils/rmaAlertXlsx.js');

const resetStorage = () => {
  storageMap.clear();
};

test('previewInitialRmaEmailRecipients enforces strict Live vs Test Mode routing and role parity', () => {
  resetStorage();

  localStorage.setItem(
    'rma_portal_email_recipients_by_type',
    JSON.stringify({
      new_rma: {
        toList: ['live-ops@pingconmarketing.com'],
        ccList: ['live-finance@pingconmarketing.com']
      }
    })
  );
  localStorage.setItem(
    'rma_portal_test_email_recipients_by_type',
    JSON.stringify({
      new_rma: {
        toList: ['sandbox-qa@keysysincorporated.com'],
        ccList: []
      }
    })
  );
  localStorage.setItem('rma_portal_test_sandbox_email', 'sandbox-fallback@keysysincorporated.com');

  const origGetCurrentUser = authService.getCurrentUser;
  try {
    // 1. Live RMA + Live Mode -> Live profile + AE CC
    authService.getCurrentUser = () => ({ id: 2, role: 'admin', name: 'Ops Admin' });
    const liveReport = {
      id: 101,
      rma_number: 'RMA-20261214-0001',
      rma_type: 'customer_inbound',
      name: 'Test Live Product',
      barcode: '4800016644801',
      ae_name: 'Maria AE',
      ae_email: 'maria.ae@pingconmarketing.com',
      photos: ['https://example.com/p1.jpg']
    };
    const livePreview = notificationService.previewInitialRmaEmailRecipients(liveReport, false);
    assert.equal(livePreview.testActive, false);
    assert.equal(livePreview.subject, 'RMA-20261214-0001');
    assert.deepEqual(livePreview.toList, ['live-ops@pingconmarketing.com']);
    assert.deepEqual(livePreview.ccList, [
      'live-finance@pingconmarketing.com',
      'maria.ae@pingconmarketing.com'
    ]);
    assert.equal(livePreview.photoCount, 1);

    // 2. Active Test Mode for regular 'admin' role (not only super_admin) -> strictly Test Mode, NO live AE
    const adminTestPreview = notificationService.previewInitialRmaEmailRecipients(liveReport, true);
    assert.equal(adminTestPreview.testActive, true);
    assert.match(adminTestPreview.subject, /^\[TEST\]\s+RMA-20261214-0001/);
    assert.deepEqual(adminTestPreview.toList, ['sandbox-qa@keysysincorporated.com']);
    assert.equal(adminTestPreview.ccList.includes('maria.ae@pingconmarketing.com'), false);
    assert.equal(adminTestPreview.ccList.includes('live-finance@pingconmarketing.com'), false);

    // 3. Test RMA record (RMA-TEST-*) -> ALWAYS Test Mode even if isTestMode=false
    const testReport = {
      ...liveReport,
      rma_number: 'RMA-TEST-20261214-0002',
      ai_document_metadata: { is_test: true }
    };
    const forcedTestPreview = notificationService.previewInitialRmaEmailRecipients(testReport, false);
    assert.equal(forcedTestPreview.testActive, true);
    assert.deepEqual(forcedTestPreview.toList, ['sandbox-qa@keysysincorporated.com']);
    assert.equal(forcedTestPreview.ccList.includes('maria.ae@pingconmarketing.com'), false);
  } finally {
    authService.getCurrentUser = origGetCurrentUser;
  }
});

test('Safe photo extraction and legacy RMA HTML / XLSX generation never crash on missing or malformed fields', () => {
  resetStorage();

  const legacyMalformedReport = {
    id: 55,
    rma_number: 'RMA-20250101-LEGACY',
    rma_type: 'supplier_outbound',
    barcode: '',
    name: '',
    photos: '{invalid-json-string',
    expiry_date: null,
    supplier_name: null,
    reason: null
  };

  const photos = notificationService._extractSafeReportPhotos(legacyMalformedReport);
  assert.deepEqual(photos, []);

  const preview = notificationService.previewInitialRmaEmailRecipients(legacyMalformedReport, false);
  const html = notificationService.generateEmailHtml(legacyMalformedReport, preview.config, false, null);
  assert.equal(typeof html, 'string');
  assert.ok(html.includes('RMA-20250101-LEGACY'));

  const xlsx = buildRmaAlertXlsxAttachment(legacyMalformedReport, {
    subject: preview.subject,
    resolvedRecipients: { toList: preview.toList, ccList: preview.ccList },
    supplierDirectory: []
  });
  assert.ok(xlsx && xlsx.filename.endsWith('.xlsx'));
  assert.ok(xlsx.byteLength > 200);
});

test('sendRMANotification returns enriched metadata on both success and failure responses', async () => {
  resetStorage();
  localStorage.setItem('rma_portal_test_sandbox_email', 'qa-sandbox@keysysincorporated.com');

  const origFetch = globalThis.fetch;
  const origGetCurrentUser = authService.getCurrentUser;
  try {
    authService.getCurrentUser = () => ({ id: 2, role: 'super_admin', name: 'Super Admin' });
    const report = {
      id: 202,
      rma_number: 'RMA-TEST-20261214-0099',
      rma_type: 'customer_inbound',
      name: 'San Marino Corned Tuna 150g',
      barcode: '4800016644801',
      quantity: 3,
      unit_name: 'pc',
      reason: 'Dented Can',
      photos: ['https://example.com/photo1.jpg'],
      ai_document_metadata: { is_test: true }
    };

    // 1. Success path
    let capturedBody = null;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/send-email')) {
        capturedBody = JSON.parse(opts.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            messageId: '<msg-ok-123@pingcon>',
            testMode: true,
            deliveredTo: 'qa-sandbox@keysysincorporated.com',
            deliveredCc: []
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const okRes = await notificationService.sendRMANotification(report, true, {
      isManualResend: true,
      actorName: 'Super Admin'
    });
    assert.equal(okRes.success, true);
    assert.equal(okRes.testMode, true);
    assert.equal(okRes.messageId, '<msg-ok-123@pingcon>');
    assert.equal(okRes.hasXlsxMirror, true);
    assert.equal(okRes.photoCount, 1);
    assert.equal(capturedBody.emailType, 'new_rma');
    assert.equal(capturedBody.isTestMode, true);
    assert.ok(Array.isArray(capturedBody.attachments) && capturedBody.attachments.length === 2);
    assert.ok(capturedBody.attachments[0].filename.endsWith('.xlsx'));

    // 2. Failure path (HTTP 200 with success: false from /api/send-email)
    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/send-email')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: false,
            error: 'Invalid login: 535-5.7.8 Username and Password not accepted'
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const failRes = await notificationService.sendRMANotification(report, true, {
      isManualResend: true,
      actorName: 'Super Admin'
    });
    assert.equal(failRes.success, false);
    assert.match(failRes.error, /535-5\.7\.8/);
    assert.deepEqual(failRes.resolvedToList, ['qa-sandbox@keysysincorporated.com']);
  } finally {
    globalThis.fetch = origFetch;
    authService.getCurrentUser = origGetCurrentUser;
  }
});
