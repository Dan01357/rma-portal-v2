import test from 'node:test';
import assert from 'node:assert/strict';
import { createLookupHandler, queryErplyCatalogParallel } from '../../api/_lib/lookupHandler.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

function createMockSupabase({ barcodeHandler, codeHandler, siblings = [] }) {
  return {
    from(table) {
      const state = { table, filterType: null, filterCol: null, filterVal: null };
      const chain = {
        select() { return chain; },
        eq(col, val) {
          state.filterType = 'eq';
          state.filterCol = col;
          state.filterVal = val;
          return chain;
        },
        ilike(col, val) {
          state.filterType = 'ilike';
          state.filterCol = col;
          state.filterVal = val;
          return chain;
        },
        maybeSingle() {
          return Promise.resolve({ data: null, error: null });
        },
        limit() {
          if (state.table === 'products' && state.filterCol === 'barcode') {
            return Promise.resolve(barcodeHandler ? barcodeHandler(state.filterVal) : { data: [], error: null });
          }
          if (state.table === 'products' && state.filterCol === 'code') {
            if (siblings.length > 0 && state.filterVal === 'SKU-SIB') {
              return Promise.resolve({ data: siblings, error: null });
            }
            return Promise.resolve(codeHandler ? codeHandler(state.filterVal) : { data: [], error: null });
          }
          return Promise.resolve({ data: [], error: null });
        },
        update() { return { eq: () => Promise.resolve({ data: null, error: null }) }; },
        insert() { return Promise.resolve({ data: null, error: null }); }
      };
      return chain;
    }
  };
}

test('lookupHandler: retries transient Supabase DB error once and returns 200 database match', async () => {
  let attempts = 0;
  const mockSupabase = createMockSupabase({
    barcodeHandler: (val) => {
      attempts += 1;
      if (attempts === 1) {
        return { data: null, error: { message: 'connection reset by peer' } };
      }
      return {
        data: [
          {
            id: 101,
            barcode: val,
            code: 'OIS-060',
            name: 'Oishi Prawn Crackers 60g',
            price: 12.5,
            price_with_vat: 14.0,
            supplier_name: 'Liwayway Marketing',
            brand_name: 'Oishi [Pcs/Cs:24]',
            unit_name: 'case',
            is_verified: true
          }
        ],
        error: null
      };
    },
    codeHandler: () => ({ data: [], error: null })
  });

  const handler = createLookupHandler({
    supabaseClient: mockSupabase,
    supabaseRetryDelayMs: 5,
    getCatalogApiKey: async () => 'test-key'
  });

  const res = createMockRes();
  await handler({ method: 'GET', query: { barcode: '  4800194114516  ' } }, res);

  assert.equal(attempts, 2, 'Should retry Supabase once on transient DB error');
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.found, true);
  assert.equal(res.body.source, 'database');
  assert.equal(res.body.product.name, 'Oishi Prawn Crackers 60g');
  assert.equal(res.body.product.code, 'OIS-060');
  assert.equal(res.body.product.pieces_per_case, 24);
});

test('lookupHandler: persistent Supabase error + empty ERPLY returns 503 LOOKUP_UNAVAILABLE (never 200 found:false)', async () => {
  const mockSupabase = createMockSupabase({
    barcodeHandler: () => ({ data: null, error: { message: 'Supabase unavailable' } }),
    codeHandler: () => ({ data: null, error: { message: 'Supabase unavailable' } })
  });

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ data: [] })
  });

  const handler = createLookupHandler({
    supabaseClient: mockSupabase,
    fetchImpl: mockFetch,
    supabaseRetryDelayMs: 5,
    getCatalogApiKey: async () => 'test-key'
  });

  const res = createMockRes();
  await handler({ method: 'GET', query: { barcode: '4809999999991' } }, res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error, 'LOOKUP_UNAVAILABLE');
  assert.equal(res.body.retryable, true);
  assert.deepEqual(res.body.degradedSources, ['database']);
});

test('lookupHandler: empty Supabase + failing ERPLY returns 503 LOOKUP_UNAVAILABLE (never 200 found:false)', async () => {
  const mockSupabase = createMockSupabase({
    barcodeHandler: () => ({ data: [], error: null }),
    codeHandler: () => ({ data: [], error: null })
  });

  const mockFetch = async () => {
    throw new Error('ECONNREFUSED');
  };

  const handler = createLookupHandler({
    supabaseClient: mockSupabase,
    fetchImpl: mockFetch,
    supabaseRetryDelayMs: 5,
    erplyTotalTimeoutMs: 500,
    getCatalogApiKey: async () => 'test-key'
  });

  const res = createMockRes();
  await handler({ method: 'GET', query: { barcode: '4808888888882' } }, res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error, 'LOOKUP_UNAVAILABLE');
  assert.deepEqual(res.body.degradedSources, ['erply_api']);
});

test('lookupHandler: parallel ERPLY lookup prioritizes ean_code > code2 > code and finishes fast', async () => {
  const startedAt = Date.now();
  const mockFetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.searchParams.has('code2')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ id: 2, code: 'SKU-CODE2', code2: '4801112223334', name: 'Secondary Barcode Match', priceWithVat: 45 }]
        })
      };
    }
    if (parsed.searchParams.has('ean_code')) {
      await new Promise((r) => setTimeout(r, 20));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ id: 1, code: 'SKU-EAN', ean_code: '4801112223334', name: 'Primary EAN Match', priceWithVat: 55 }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ data: [] }) };
  };

  const result = await queryErplyCatalogParallel('4801112223334', {
    apiKey: 'test-key',
    baseUrl: 'https://example.invalid/api/v1',
    fetchImpl: mockFetch,
    totalTimeoutMs: 2000
  });

  assert.equal(result.erplyHealthy, true);
  assert.equal(result.matchedItem?.code, 'SKU-EAN', 'ean_code match should outrank code2 match');
  assert.ok(Date.now() - startedAt < 1000, 'Parallel lookup should complete quickly');
});

test('lookupHandler: returns 200 confirmedUnregistered only when BOTH DB and ERPLY are healthy with 0 rows', async () => {
  const mockSupabase = createMockSupabase({
    barcodeHandler: () => ({ data: [], error: null }),
    codeHandler: () => ({ data: [], error: null })
  });

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ data: [] })
  });

  const handler = createLookupHandler({
    supabaseClient: mockSupabase,
    fetchImpl: mockFetch,
    supabaseRetryDelayMs: 5,
    getCatalogApiKey: async () => 'test-key'
  });

  const res = createMockRes();
  await handler({ method: 'GET', query: { barcode: '4807777777773' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.found, false);
  assert.equal(res.body.confirmedUnregistered, true);
});

test('submitReport canonical product name rule: auto-resolved catalog product overrides manual fallback unless explicitly overridden', () => {
  // Mirrors the exact effectiveName logic in catalogService.submitReport
  const resolveEffectiveName = ({
    wasKnownOnEntry,
    autoResolvedFromCatalog,
    isKnown,
    resolvedProduct,
    userProvidedName,
    userOverrodeProductName,
    cleanBarcode
  }) => {
    const trimmed = (userProvidedName || '').trim();
    const isPlaceholderUserName = !trimmed || /^Unidentified Item\b/i.test(trimmed);
    return (!wasKnownOnEntry && autoResolvedFromCatalog && isKnown && resolvedProduct?.name && !userOverrodeProductName)
      ? resolvedProduct.name
      : ((!isPlaceholderUserName ? trimmed : '') || (isKnown ? resolvedProduct.name : (resolvedProduct?.name && !resolvedProduct.name.startsWith('Unidentified Item') ? resolvedProduct.name : `Unidentified Item (${cleanBarcode})`)));
  };

  // Case 1: Intake lookup failed transiently; user typed fallback "damaged biscuit"; submitReport auto-resolved canonical product
  const autoResolvedName = resolveEffectiveName({
    wasKnownOnEntry: false,
    autoResolvedFromCatalog: true,
    isKnown: true,
    resolvedProduct: { name: 'Oishi Prawn Crackers 60g', code: 'OIS-060' },
    userProvidedName: 'damaged biscuit',
    userOverrodeProductName: false,
    cleanBarcode: '4800194114516'
  });
  assert.equal(autoResolvedName, 'Oishi Prawn Crackers 60g');

  // Case 2: Intake already recognized the product and user explicitly overrode the description
  const explicitOverrideName = resolveEffectiveName({
    wasKnownOnEntry: true,
    autoResolvedFromCatalog: false,
    isKnown: true,
    resolvedProduct: { name: 'Oishi Prawn Crackers 60g', code: 'OIS-060' },
    userProvidedName: 'Oishi Prawn Crackers 60g (Promo Pack)',
    userOverrodeProductName: true,
    cleanBarcode: '4800194114516'
  });
  assert.equal(explicitOverrideName, 'Oishi Prawn Crackers 60g (Promo Pack)');
});
