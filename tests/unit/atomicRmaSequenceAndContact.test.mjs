import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';

// Register lightweight ESM resolver for Vite-style extensionless relative imports
// and a controllable supabaseClient stub so we can unit-test catalogService & notificationService under Node.
const loaderCode = `
  import fs from 'node:fs';
  import path from 'node:path';
  import { fileURLToPath, pathToFileURL } from 'node:url';

  export async function resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('purchaseOrdersApi') || specifier.endsWith('purchaseOrdersApi.js')) {
      return {
        url: 'data:text/javascript,' + encodeURIComponent('export const purchaseOrdersApi = {};'),
        shortCircuit: true
      };
    }
    if (specifier.endsWith('supabaseClient') || specifier.endsWith('supabaseClient.js')) {
      return {
        url: 'data:text/javascript,' + encodeURIComponent(\`
          export const supabase = {
            rpc: async (fnName, params) => {
              if (typeof globalThis.__mockSupabaseRpc === 'function') {
                return globalThis.__mockSupabaseRpc(fnName, params);
              }
              return { data: null, error: new Error('RPC not mocked') };
            },
            from: () => ({
              select: () => ({
                in: async () => ({ data: [], error: null }),
                eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) })
              }),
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
  location: { origin: 'https://rma.pingconmarketing.com' },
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

const { formatRmaNumberFromSeq, parsePositiveSequence } = await import('../../src/utils/rmaSequenceHelpers.js');
const { catalogService } = await import('../../src/services/catalogService.js');
const { notificationService } = await import('../../src/services/notificationService.js');

test('formatRmaNumberFromSeq isolates Live vs Test formats with 5-digit zero padding', () => {
  assert.equal(
    formatRmaNumberFromSeq(269, { year: 2026, isTestMode: false, randomSuffix: 'AB23C' }),
    'RMA-2026-00269-AB23C'
  );
  assert.equal(
    formatRmaNumberFromSeq(1, { year: 2026, isTestMode: true, randomSuffix: 'XY89Z' }),
    'RMA-TEST-2026-00001-XY89Z'
  );
  const autoFormatted = formatRmaNumberFromSeq(270, { year: 2026, isTestMode: false });
  assert.match(autoFormatted, /^RMA-2026-00270-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/);
});

test('parsePositiveSequence handles scalar integers, numeric strings, arrays, and rejects invalid inputs', () => {
  assert.equal(parsePositiveSequence(269), 269);
  assert.equal(parsePositiveSequence('270'), 270);
  assert.equal(parsePositiveSequence([271]), 271);
  assert.equal(parsePositiveSequence({ get_next_rma_sequence: 272 }), 272);
  assert.equal(parsePositiveSequence(0), null);
  assert.equal(parsePositiveSequence(-5), null);
  assert.equal(parsePositiveSequence(null), null);
  assert.equal(parsePositiveSequence('invalid'), null);
});

test('catalogService.generateAtomicRMANumber calls scalar RPC with isolated Live/Test flags and syncs localStorage', async () => {
  localStorage.clear();
  const calls = [];
  let liveCounter = 268;
  let testCounter = 12;
  globalThis.__mockSupabaseRpc = async (fnName, params) => {
    calls.push({ fnName, params });
    if (fnName === 'get_next_rma_sequence') {
      if (params.p_is_test) {
        testCounter += 1;
        return { data: testCounter, error: null };
      }
      liveCounter += 1;
      return { data: liveCounter, error: null };
    }
    return { data: null, error: new Error('unexpected rpc') };
  };

  const year = new Date().getFullYear();
  const live1 = await catalogService.generateAtomicRMANumber([], false);
  const live2 = await catalogService.generateAtomicRMANumber([], false);
  const test1 = await catalogService.generateAtomicRMANumber([], true);

  assert.match(live1, new RegExp(`^RMA-${year}-00269-[A-Z0-9]{5}$`));
  assert.match(live2, new RegExp(`^RMA-${year}-00270-[A-Z0-9]{5}$`));
  assert.match(test1, new RegExp(`^RMA-TEST-${year}-00013-[A-Z0-9]{5}$`));

  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], { fnName: 'get_next_rma_sequence', params: { p_year: year, p_is_test: false } });
  assert.deepEqual(calls[2], { fnName: 'get_next_rma_sequence', params: { p_year: year, p_is_test: true } });

  assert.equal(localStorage.getItem(`rma_last_live_seq_${year}`), '270');
  assert.equal(localStorage.getItem(`rma_last_test_seq_${year}`), '13');
});

test('catalogService.generateAtomicRMANumber falls back cleanly to local counter when RPC fails/offline', async () => {
  localStorage.clear();
  const year = new Date().getFullYear();
  localStorage.setItem(`rma_last_live_seq_${year}`, '268');

  globalThis.__mockSupabaseRpc = async () => ({ data: null, error: new Error('network offline') });
  const fallbackLive = await catalogService.generateAtomicRMANumber([], false);
  assert.match(fallbackLive, new RegExp(`^RMA-${year}-00269-[A-Z0-9]{5}$`));

  // Also test thrown rejection
  globalThis.__mockSupabaseRpc = async () => { throw new Error('timeout'); };
  const fallbackLive2 = await catalogService.generateAtomicRMANumber([], false);
  assert.match(fallbackLive2, new RegExp(`^RMA-${year}-00270-[A-Z0-9]{5}$`));
});

test('downstream email preview & HTML generation safely handle phone numbers and free text in reporter_contact', () => {
  const cases = [
    { label: 'PH mobile number', contact: '09171234567' },
    { label: 'international phone', contact: '+63 917 123 4567' },
    { label: 'free text', contact: 'Warehouse Guard Desk Ext 102' }
  ];

  for (const { label, contact } of cases) {
    const report = {
      rma_number: 'RMA-2026-00269-AB23C',
      rma_type: 'customer_inbound',
      barcode: '4800016644833',
      name: 'Sample Test Product',
      quantity: 2,
      reporter_name: 'Juan Dela Cruz',
      reporter_contact: contact,
      reason: '1- Damaged Box / Damaged Packaging',
      created_at: new Date().toISOString()
    };

    const preview = notificationService.previewInitialRmaEmailRecipients(report, false);
    assert.ok(Array.isArray(preview.toList) && preview.toList.length > 0, `${label}: toList remains valid`);
    assert.equal(preview.toList.includes(contact), false, `${label}: non-email contact never leaks into toList`);
    assert.equal(preview.ccList.includes(contact), false, `${label}: non-email contact never leaks into ccList`);

    const html = notificationService.generateEmailHtml(report, preview.config, false);
    assert.ok(typeof html === 'string' && html.includes('RMA-2026-00269-AB23C'), `${label}: email HTML renders safely`);
  }
});

test('zero hardcoded vercel.app fallback URLs remain in src/ and api/', () => {
  const rootDir = path.resolve(process.cwd());
  const scanDirs = [path.join(rootDir, 'src'), path.join(rootDir, 'api')];
  const matches = [];

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(js|jsx|ts|tsx|mjs)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (/rma-portal-(?:pingconmarketing|v2)\.vercel\.app/i.test(content)) {
          matches.push(path.relative(rootDir, fullPath));
        }
      }
    }
  };

  scanDirs.forEach(walk);
  assert.deepEqual(matches, [], `Unexpected vercel.app URLs found in: ${matches.join(', ')}`);
});
