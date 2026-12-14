import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  attachStrictGuards,
  gotoAdmin,
  navigateAdminSidebar,
  openSettingsSubTab,
  assertValidXlsxFile,
  mockPhotoUploadSuccess,
  PNG_BUFFER,
  VERIFIED_BARCODE,
  VERIFIED_SKU,
  readSupabasePublicEnv,
  cleanupTestRecords
} from './helpers/testUtils.js';
import { applyDefaultVersionToProduct } from '../src/utils/productVersioning.js';
import {
  resolveWeeklyReportDateWindow,
  groupSupplierRmasForWeeklyReport,
  buildWeeklySupplierReportEmailContent,
  buildWeeklySupplierReportXlsxAttachment,
  parseWeeklySupplierReportConfig,
  getWeeklySupplierReportConfigSettingsKey
} from '../src/utils/weeklySupplierReport.js';
import {
  getExternalEmailConfigSettingsKey,
  parseExternalEmailConfig,
  classifyAndFilterExternalRecipients,
  injectSuppressedExternalBanner
} from '../src/utils/externalEmailPolicy.js';
import {
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  parseSupplierDirectoryValue,
  normalizeSupplierDirectoryKey
} from '../src/utils/supplierDirectoryHelpers.js';
import { splitEmailStringOrList } from '../src/utils/followUpWorkflow.js';

// Zero dependency on tests/.auth/admin.json or any live Supabase Auth session
test.use({ storageState: { cookies: [], origins: [] } });

const MOCK_AUTH_USER = {
  id: '7c55fc98-0f3e-4118-a42a-e8cb7786e263',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'finance2@keysysincorporated.com',
  email_confirmed_at: '2026-10-21T03:42:01.683904Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {
    full_name: 'Danilo Alvaro Jr. (Super Admin)',
    name: 'Danilo Alvaro Jr. (Super Admin)',
    email: 'finance2@keysysincorporated.com'
  }
};

const MOCK_ADMIN_SESSION_USER = {
  id: 2,
  name: 'Danilo Alvaro Jr. (Super Admin)',
  email: 'finance2@keysysincorporated.com',
  role: 'super_admin',
  department: 'Finance Systems / IT'
};

function createDefaultMockProducts() {
  return [
    {
      id: 9000,
      barcode: VERIFIED_BARCODE,
      code: VERIFIED_SKU,
      name: 'Magnolia Daily Quezo 160g',
      price: 50,
      price_with_vat: 56,
      supplier_name: 'San Miguel Foods',
      unit_name: 'pc',
      is_verified: true,
      sku_versions: [],
      default_version_id: null,
      barcode_role: 'active',
      replaces_barcode: null,
      replaced_by_barcode: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z'
    }
  ];
}

function splitTopLevelCommas(expr) {
  const parts = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function matchLikePattern(val, pattern, caseInsensitive = false) {
  const raw = String(val ?? '');
  const escaped = String(pattern ?? '')
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[*%]/g, '.*');
  const re = new RegExp(`^${escaped}$`, caseInsensitive ? 'is' : 's');
  return re.test(raw);
}

function evaluateSingleCondition(row, col, expr) {
  const val = row?.[col];
  if (expr.startsWith('not.')) {
    return !evaluateSingleCondition(row, col, expr.slice(4));
  }
  if (expr.startsWith('eq.')) {
    const target = expr.slice(3);
    if (target === 'true') return val === true || String(val) === 'true';
    if (target === 'false') return val === false || String(val) === 'false';
    return String(val ?? '') === target;
  }
  if (expr.startsWith('neq.')) {
    const target = expr.slice(4);
    return String(val ?? '') !== target;
  }
  if (expr.startsWith('is.')) {
    const target = expr.slice(3).toLowerCase();
    if (target === 'null') return val === null || val === undefined;
    if (target === 'true') return val === true;
    if (target === 'false') return val === false;
    return false;
  }
  if (expr.startsWith('in.(') && expr.endsWith(')')) {
    const inner = expr.slice(4, -1);
    const items = splitTopLevelCommas(inner).map((s) => s.replace(/^"(.*)"$/, '$1'));
    return items.includes(String(val ?? ''));
  }
  if (expr.startsWith('ilike.')) {
    return matchLikePattern(val, expr.slice(6), true);
  }
  if (expr.startsWith('like.')) {
    return matchLikePattern(val, expr.slice(5), false);
  }
  if (expr.startsWith('gt.')) {
    const target = expr.slice(3);
    return String(val ?? '') > target;
  }
  if (expr.startsWith('gte.')) {
    const target = expr.slice(4);
    return String(val ?? '') >= target;
  }
  if (expr.startsWith('lt.')) {
    const target = expr.slice(3);
    return String(val ?? '') < target;
  }
  if (expr.startsWith('lte.')) {
    const target = expr.slice(4);
    return String(val ?? '') <= target;
  }
  if (expr.startsWith('cs.')) {
    try {
      const targetObj = JSON.parse(expr.slice(3));
      const containsObj = (a, b) => {
        if (b === null || typeof b !== 'object') return a === b;
        if (!a || typeof a !== 'object') return false;
        return Object.entries(b).every(([k, v]) => containsObj(a[k], v));
      };
      return containsObj(val, targetObj);
    } catch {
      return false;
    }
  }
  return true;
}

function evaluateOrExpression(row, orExpr) {
  const inner = orExpr.startsWith('(') && orExpr.endsWith(')') ? orExpr.slice(1, -1) : orExpr;
  const clauses = splitTopLevelCommas(inner);
  return clauses.some((clause) => {
    const dotIdx = clause.indexOf('.');
    if (dotIdx <= 0) return false;
    const col = clause.slice(0, dotIdx);
    const cond = clause.slice(dotIdx + 1);
    return evaluateSingleCondition(row, col, cond);
  });
}

function filterRestRows(rows, searchParams) {
  let out = [...rows];
  for (const [key, value] of searchParams.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue;
    if (key === 'or') {
      out = out.filter((r) => evaluateOrExpression(r, value));
      continue;
    }
    if (key === 'and') continue;
    out = out.filter((r) => evaluateSingleCondition(r, key, value));
  }

  const orderParam = searchParams.get('order');
  if (orderParam) {
    const specs = orderParam.split(',').map((part) => {
      const segs = part.trim().split('.');
      return { col: segs[0], desc: segs[1] === 'desc' };
    });
    out.sort((a, b) => {
      for (const { col, desc } of specs) {
        const av = a?.[col];
        const bv = b?.[col];
        if (av === bv) continue;
        if (av === null || av === undefined) return desc ? 1 : -1;
        if (bv === null || bv === undefined) return desc ? -1 : 1;
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        if (cmp !== 0) return desc ? -cmp : cmp;
      }
      return 0;
    });
  }

  const offset = parseInt(searchParams.get('offset') || '0', 10) || 0;
  const limitParam = searchParams.get('limit');
  if (offset > 0 || limitParam !== null) {
    const limit = limitParam !== null ? parseInt(limitParam, 10) : out.length;
    out = out.slice(offset, offset + limit);
  }
  return out;
}

/**
 * Installs 100% in-memory stateful mocks for Supabase Auth, PostgREST (/rest/v1/*),
 * Storage, Realtime WebSocket, Product Lookup API, and utility /api/send-email endpoints.
 * Guarantees 0 MB live Supabase egress and zero reliance on live Supabase Auth sessions.
 */
async function installZeroEgressMocks(
  page,
  {
    products = createDefaultMockProducts(),
    rma_reports = [],
    rma_settings = [],
    credit_memos = [],
    supplier_claims = [],
    replacement_ledger = [],
    rma_invites = [],
    rma_items = [],
    portal_access_keys = [],
    device_intake_sessions = [],
    pin_requests = [],
    api_keys = [],
    otp_tokens = [],
    rma_tickets = []
  } = {}
) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const state = {
    tables: {
      products: [...products],
      rma_reports: [...rma_reports],
      rma_settings: [...rma_settings],
      admin_users: [
        {
          id: 1,
          name: 'Danilo Alvaro Jr. (Super Admin)',
          email: 'finance2@keysysincorporated.com',
          role: 'super_admin',
          is_active: true,
          department: 'Finance Systems / IT'
        },
        {
          id: 2,
          name: 'Mary T. Gan',
          email: 'mgan@pingconmarketing.com',
          role: 'admin',
          is_active: true,
          department: 'Executive Management'
        }
      ],
      credit_memos: [...credit_memos],
      supplier_claims: [...supplier_claims],
      replacement_ledger: [...replacement_ledger],
      rma_invites: [...rma_invites],
      rma_items: [...rma_items],
      portal_access_keys: [...portal_access_keys],
      device_intake_sessions: [...device_intake_sessions],
      pin_requests: [...pin_requests],
      api_keys: [...api_keys],
      otp_tokens: [...otp_tokens],
      rma_tickets: [...rma_tickets]
    },
    capturedEmails: [],
    liveSupabaseRequestCount: 0
  };

  Object.defineProperty(state, 'products', {
    get: () => state.tables.products,
    set: (v) => { state.tables.products = v; }
  });
  Object.defineProperty(state, 'rma_reports', {
    get: () => state.tables.rma_reports,
    set: (v) => { state.tables.rma_reports = v; }
  });

  // Seed fresh non-expired synthetic Supabase Auth + Admin session in localStorage without clobbering reload edits
  await page.addInitScript(({ storageKey, authUser, adminUser }) => {
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const existingRaw = localStorage.getItem(storageKey);
      let needsAuthSeed = true;
      if (existingRaw) {
        try {
          const parsed = JSON.parse(existingRaw);
          if (parsed?.access_token && parsed?.expires_at && parsed.expires_at > nowSec + 300) {
            needsAuthSeed = false;
          }
        } catch {}
      }
      if (needsAuthSeed) {
        localStorage.setItem(storageKey, JSON.stringify({
          access_token: 'pw-mock-access-token',
          token_type: 'bearer',
          expires_in: 7200,
          expires_at: nowSec + 7200,
          refresh_token: 'pw-mock-refresh-token',
          user: authUser
        }));
      }
      if (!localStorage.getItem('rma_portal_admin_session')) {
        localStorage.setItem('rma_portal_admin_session', JSON.stringify({
          ...adminUser,
          loggedInAt: new Date().toISOString()
        }));
      }
    } catch {}
  }, { storageKey: authStorageKey, authUser: MOCK_AUTH_USER, adminUser: MOCK_ADMIN_SESSION_USER });

  // Close Supabase Realtime WebSockets cleanly without touching live Supabase
  await page.routeWebSocket(/supabase\.co/i, (ws) => {
    ws.close();
  });

  // Safety net (registered FIRST so specific LIFO routes below take precedence): block any unmocked Supabase traffic
  await page.route('**/*supabase.co/**', async (route) => {
    state.liveSupabaseRequestCount += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  // Mock Supabase Auth endpoints
  await page.route('**/auth/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method().toUpperCase();
    const nowSec = Math.floor(Date.now() / 1000);
    if (url.includes('/logout') || method === 'DELETE') {
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/user')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_AUTH_USER)
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'pw-mock-access-token',
        token_type: 'bearer',
        expires_in: 7200,
        expires_at: nowSec + 7200,
        refresh_token: 'pw-mock-refresh-token',
        user: MOCK_AUTH_USER
      })
    });
  });

  // Mock Supabase Storage endpoints
  await page.route('**/storage/v1/**', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ Key: 'rma-photos/pw-mock.png', signedUrl: 'https://localhost:5173/pw-mock.png' })
    });
  });

  // Stateful in-memory PostgREST router for ALL /rest/v1/* tables
  let nextId = 10000;
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const url = new URL(req.url());
    const pathMatch = url.pathname.match(/\/rest\/v1\/([^/?]+)/);
    const tableName = pathMatch ? pathMatch[1] : '';
    if (!tableName) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    if (!Array.isArray(state.tables[tableName])) {
      state.tables[tableName] = [];
    }

    const accept = req.headers()['accept'] || '';
    const prefer = req.headers()['prefer'] || '';
    const wantsSingleObj = accept.includes('application/vnd.pgrst.object+json');
    const wantsCount = prefer.includes('count=exact');

    if (method === 'HEAD') {
      const matched = filterRestRows(state.tables[tableName], url.searchParams);
      return route.fulfill({
        status: 200,
        headers: { 'content-range': `0-0/${matched.length}` },
        body: ''
      });
    }

    if (method === 'GET') {
      let rows = filterRestRows(state.tables[tableName], url.searchParams);
      const total = rows.length;
      const rangeHdr = req.headers()['range'];
      if (rangeHdr) {
        const m = rangeHdr.match(/^(\d+)-(\d+)$/);
        if (m) {
          rows = rows.slice(Number(m[1]), Number(m[2]) + 1);
        }
      }
      const headers = wantsCount ? { 'content-range': `0-${Math.max(0, rows.length - 1)}/${total}` } : {};
      if (wantsSingleObj) {
        if (rows.length === 0) {
          return route.fulfill({
            status: 406,
            contentType: 'application/json',
            headers,
            body: JSON.stringify({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' })
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers,
          body: JSON.stringify(rows[0])
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers,
        body: JSON.stringify(rows)
      });
    }

    if (method === 'POST') {
      const rawBody = req.postDataJSON();
      const items = Array.isArray(rawBody) ? rawBody : [rawBody];
      const onConflict = url.searchParams.get('on_conflict') || (prefer.includes('resolution=merge-duplicates') ? (tableName === 'rma_settings' ? 'key' : 'id') : '');
      const resultRows = [];

      for (const incoming of items) {
        if (!incoming || typeof incoming !== 'object') continue;
        let existingIdx = -1;
        if (onConflict) {
          const conflictCols = onConflict.split(',').map((c) => c.trim()).filter(Boolean);
          existingIdx = state.tables[tableName].findIndex((row) =>
            conflictCols.every((col) => incoming[col] !== undefined && String(row?.[col]) === String(incoming[col]))
          );
        }
        if (existingIdx >= 0) {
          const updated = {
            ...state.tables[tableName][existingIdx],
            ...incoming,
            updated_at: incoming.updated_at || new Date().toISOString()
          };
          state.tables[tableName][existingIdx] = updated;
          resultRows.push(updated);
        } else {
          const created = {
            id: incoming.id ?? nextId++,
            created_at: incoming.created_at || new Date().toISOString(),
            ...incoming
          };
          state.tables[tableName].unshift(created);
          resultRows.push(created);
        }
      }

      const payload = wantsSingleObj ? (resultRows[0] || null) : resultRows;
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(payload)
      });
    }

    if (method === 'PATCH') {
      const patchBody = req.postDataJSON() || {};
      const matchedSet = new Set(filterRestRows(state.tables[tableName], url.searchParams));
      const updatedRows = [];
      state.tables[tableName] = state.tables[tableName].map((row) => {
        if (matchedSet.has(row)) {
          const next = { ...row, ...patchBody };
          updatedRows.push(next);
          return next;
        }
        return row;
      });
      const payload = wantsSingleObj ? (updatedRows[0] || null) : updatedRows;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(payload)
      });
    }

    if (method === 'DELETE') {
      const matchedSet = new Set(filterRestRows(state.tables[tableName], url.searchParams));
      const deletedRows = state.tables[tableName].filter((row) => matchedSet.has(row));
      state.tables[tableName] = state.tables[tableName].filter((row) => !matchedSet.has(row));
      if (prefer.includes('return=representation')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(wantsSingleObj ? (deletedRows[0] || null) : deletedRows)
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  // Mock /api/v1/products/lookup in memory from state.tables.products
  await page.route('**/api/v1/products/lookup**', async (route) => {
    const url = new URL(route.request().url());
    const action = url.searchParams.get('action') || '';
    if (action === 'reverse-geocode') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, address: 'Quezon City, Metro Manila' })
      });
    }
    const bc = String(url.searchParams.get('barcode') || '').trim();
    const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
    if (bc) {
      const found = state.tables.products.find((p) => String(p.barcode) === bc);
      if (!found) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, found: false, product: null })
        });
      }
      const resolved = applyDefaultVersionToProduct(found);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          found: true,
          source: 'database',
          matchedBy: 'barcode',
          product: {
            ...resolved,
            priceWithVat: resolved.price_with_vat,
            supplierName: resolved.supplier_name,
            unitName: resolved.unit_name
          }
        })
      });
    }
    const matches = search
      ? state.tables.products
          .filter((p) =>
            String(p.name || '').toLowerCase().includes(search) ||
            String(p.code || '').toLowerCase().includes(search) ||
            String(p.barcode || '').toLowerCase().includes(search)
          )
          .map((p) => applyDefaultVersionToProduct(p))
      : [];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, products: matches })
    });
  });

  // Mock /api/send-email* (utility endpoints + email capture + stateful weekly-supplier-report dryRun)
  await page.route('**/api/send-email**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method().toUpperCase();

    if (url.includes('action=encrypt-xlsx')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, encrypted: false })
      });
    }
    if (
      url.includes('action=weekly-supplier-report-logs') ||
      url.includes('action=reply-sync-logs') ||
      url.includes('action=followup-logs')
    ) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, statusSummary: null, logs: [] })
      });
    }
    if (url.includes('action=test-connection')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, verified: true, user: 'mock@pingconmarketing.com' })
      });
    }
    if (url.includes('action=second-party-counts')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, countsByKey: {} })
      });
    }
    if (url.includes('action=weekly-supplier-report') && method === 'POST') {
      const body = req.postDataJSON() || {};
      const isTest = Boolean(body.isTestMode);
      const dryRun = Boolean(body.dryRun);
      const settingsMap = new Map(state.tables.rma_settings.map((r) => [r.key, r.value]));
      const cfg = parseWeeklySupplierReportConfig({
        ...parseWeeklySupplierReportConfig(settingsMap.get(getWeeklySupplierReportConfigSettingsKey(isTest))),
        rangeMode: body.rangeMode || undefined,
        rollingDays: body.rollingDays || undefined,
        customStartDate: body.startDate || undefined,
        customEndDate: body.endDate || undefined
      });
      const extCfg = parseExternalEmailConfig(settingsMap.get(getExternalEmailConfigSettingsKey(isTest)), isTest);
      const supDirRaw = parseSupplierDirectoryValue(
        settingsMap.get(isTest ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_SETTINGS_KEY)
      );
      const custDirRaw = parseSupplierDirectoryValue(
        settingsMap.get(isTest ? TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY : CUSTOMER_DIRECTORY_SETTINGS_KEY)
      );
      const supDirMap = new Map();
      for (const entry of supDirRaw) {
        const k = normalizeSupplierDirectoryKey(entry?.supplier_name || entry?.supplierName);
        if (k) {
          supDirMap.set(k, {
            emailToList: splitEmailStringOrList(entry.email_to || entry.supplier_email_to || ''),
            emailCcList: splitEmailStringOrList(entry.email_cc || entry.supplier_email_cc || '')
          });
        }
      }
      const dateWindow = resolveWeeklyReportDateWindow(cfg);
      const { groups, skippedUnassignedCount } = groupSupplierRmasForWeeklyReport({
        reports: state.tables.rma_reports,
        catalogProducts: state.tables.products,
        supplierClaims: state.tables.supplier_claims,
        replacementLedger: state.tables.replacement_ledger,
        supplierDirectory: supDirRaw,
        config: cfg,
        dateWindow,
        isTestMode: isTest
      });

      const sandboxEmail = 'mgan@pingconmarketing.com';
      const suppliers = groups.map((group) => {
        const dirHit = supDirMap.get(group.supplierKey) || null;
        const intendedTo = dirHit?.emailToList || [];
        const intendedCc = dirHit?.emailCcList || [];
        const rawTo = intendedTo.length > 0 ? [...intendedTo] : [sandboxEmail];
        const rawCc = intendedTo.length > 0 ? [...intendedCc, sandboxEmail] : [];
        const policy = classifyAndFilterExternalRecipients({
          toList: rawTo,
          ccList: rawCc,
          emailType: 'weekly_supplier_report',
          partyType: 'supplier',
          partyName: group.supplierName,
          explicitExternalTo: intendedTo,
          explicitExternalCc: intendedCc,
          globalConfig: extCfg,
          supplierDirectory: supDirRaw,
          customerDirectory: custDirRaw,
          internalEmailAllowList: [sandboxEmail],
          internalFallbackTo: [sandboxEmail],
          internalFallbackCc: [],
          sandboxEmail: isTest ? sandboxEmail : ''
        });
        const att = buildWeeklySupplierReportXlsxAttachment({ group, dateWindow, isTestMode: isTest });
        const content = buildWeeklySupplierReportEmailContent({
          group,
          dateWindow,
          isTestMode: isTest,
          attachFilename: att?.filename || ''
        });
        let html = content.html;
        if (policy.hasSuppressedExternal) {
          html = injectSuppressedExternalBanner(html, content.text, policy).html;
        }
        return {
          supplierName: group.supplierName,
          totalRmas: group.allItems.length,
          pendingPickupCount: group.pendingPickup.length,
          completedResolvedCount: group.completedResolved.length,
          autoScrappedHeldCount: group.autoScrappedHeld.length,
          deliveredTo: policy.finalTo.length ? policy.finalTo : [sandboxEmail],
          deliveredCc: policy.finalCc,
          externalSuppressed: Boolean(policy.hasSuppressedExternal),
          suppressedExternalRecipients: policy.suppressedExternalEmails || [],
          suppressionReasons: policy.suppressionReasons || [],
          subject: content.subject,
          attachmentFilename: att?.filename || null,
          status: dryRun ? 'preview' : 'sent',
          ...(dryRun ? { previewHtml: html } : {})
        };
      });

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          dryRun,
          isTestMode: isTest,
          mode: isTest ? 'TEST' : 'LIVE',
          dateWindow,
          config: cfg,
          externalEmailConfig: extCfg,
          suppliersCount: suppliers.length,
          emailsSent: dryRun ? 0 : suppliers.length,
          skippedUnassignedCount,
          suppliers,
          errors: []
        })
      });
    }

    if (method === 'POST') {
      try {
        state.capturedEmails.push(req.postDataJSON());
      } catch {}
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, mocked: true })
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, mocked: true })
    });
  });

  // Mock external Laravel Cloud PO API check so SettingsTab never trips 401 when unconfigured
  await page.route('**/*laravel.cloud/**', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, tables: [] })
    });
  });

  return {
    state,
    capturedEmails: state.capturedEmails,
    assertZeroSupabaseEgress() {
      expect(state.liveSupabaseRequestCount, 'Live Supabase egress must be 0').toBe(0);
    }
  };
}

const SCRATCH_DIR = path.join(
  'C:',
  'Users',
  'Danilo.Alvaro',
  '.gemini',
  'antigravity',
  'brain',
  '5d5965d4-e128-4129-825c-f416a0bb0a63',
  'scratch'
);

/**
 * Unzips stored (method 0) OOXML entries from a Buffer/Uint8Array generated by exportXlsx.js.
 */
function unzipStoredEntries(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries = {};
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    entries[name] = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    offset = dataStart + compSize;
  }
  return entries;
}

async function setAdminTestMode(page, enabled) {
  await navigateAdminSidebar(page, 'settings');
  await openSettingsSubTab(page, 'Test Mode');
  const toggleBtn = page.getByRole('button', { name: /Test Mode:\s*(ON|OFF)/i }).first();
  await expect(toggleBtn).toBeVisible({ timeout: 15_000 });
  const text = await toggleBtn.innerText();
  const isCurrentlyOn = /Test Mode:\s*ON/i.test(text);
  if (isCurrentlyOn !== Boolean(enabled)) {
    await toggleBtn.click();
    await expect(toggleBtn).toContainText(enabled ? /Test Mode:\s*ON/i : /Test Mode:\s*OFF/i, { timeout: 10_000 });
    await page.waitForTimeout(400);
  }
}

test.describe('Pending Playwright Verification Queue (Item #70, Batch 2026-12-11B, Batch 2026-12-12, Batch 2026-12-12B)', () => {
  test('1. Item #70: 3-Tab Audit Matrix Upgrade (Live & Test Mode Downloads, Row 3 Guide, Row 4 Headers A–T, Auto-Scrap vs Manual Scrap, Driver Pickup Cols M–P)', async ({ page }) => {
    test.setTimeout(120_000);
    // Playwright's addInitScript runs in every frame; <iframe sandbox="" srcDoc> rightly blocks scripts in preview
    const guards = attachStrictGuards(page, {
      allowConsole: [/Blocked script execution in 'about:srcdoc'/i]
    });
    const { assertZeroSupabaseEgress } = await installZeroEgressMocks(page, {
      rma_reports: [
        {
          id: 7001,
          rma_number: 'RMA-2026-7001',
          rma_type: 'supplier_outbound',
          status: 'pending',
          supplier_name: 'San Miguel Foods',
          code: VERIFIED_SKU,
          barcode: VERIFIED_BARCODE,
          name: 'Magnolia Daily Quezo 160g',
          quantity: 5,
          price: 50,
          created_at: '2026-12-10T01:00:00Z',
          ai_document_metadata: { is_test: false }
        },
        {
          id: 7002,
          rma_number: 'RMA-TEST-7000',
          rma_type: 'supplier_outbound',
          status: 'pending',
          supplier_name: 'San Miguel Foods',
          code: VERIFIED_SKU,
          barcode: VERIFIED_BARCODE,
          name: 'Magnolia Daily Quezo 160g',
          quantity: 3,
          price: 50,
          created_at: '2026-12-11T01:00:00Z',
          ai_document_metadata: { is_test: true }
        }
      ]
    });

    await gotoAdmin(page);

    // --- Part A: Live Mode Download via RMAMatrixExportModal ---
    await navigateAdminSidebar(page, 'customer_reports');
    const liveMatrixBtn = page.getByRole('button', { name: /Overall RMA Matrix \(\.xlsx\)/i }).first();
    await expect(liveMatrixBtn).toBeVisible({ timeout: 20_000 });
    await liveMatrixBtn.click();

    const auditTabBtn = page.getByRole('button', { name: /3-Tab Audit Matrix/i }).first();
    await expect(auditTabBtn).toBeVisible({ timeout: 10_000 });
    await auditTabBtn.click();

    const allTimeBtn = page.getByRole('button', { name: /All Time \(Start to Finish\)/i }).first();
    if (await allTimeBtn.isVisible().catch(() => false)) {
      await allTimeBtn.click();
    }

    const downloadLivePromise = page.waitForEvent('download', { timeout: 20_000 });
    await page.getByRole('button', { name: /Download.*Audit Matrix|Download Excel|Download.*\.xlsx/i }).last().click();
    const liveDownload = await downloadLivePromise;
    const liveFilePath = await liveDownload.path();
    expect(liveDownload.suggestedFilename()).toMatch(/RMA-AUDITMATRIX/i);
    expect(liveDownload.suggestedFilename()).not.toMatch(/-TEST-/i);
    assertValidXlsxFile(liveDownload, liveFilePath);

    const liveZip = unzipStoredEntries(fs.readFileSync(liveFilePath));
    const liveSheets = [
      ['Result', liveZip['xl/worksheets/sheet1.xml']],
      ['Self', liveZip['xl/worksheets/sheet2.xml']],
      ['Second Party', liveZip['xl/worksheets/sheet3.xml']]
    ];
    for (const [label, xml] of liveSheets) {
      expect(xml, `Live ${label} sheet must exist`).toBeTruthy();
      expect(xml, `Live ${label} must have zero merged cells`).not.toContain('<mergeCells');
      expect(xml, `Live ${label} must have zero frozen panes`).not.toContain('state="frozen"');
      expect(xml, `Live ${label} Row 3 guide height`).toContain('<row r="3" ht="62"');
      expect(xml, `Live ${label} Row 4 header row`).toContain('<row r="4" ht="28"');
      expect(xml, `Live ${label} Col M header`).toContain('Picked Up by Driver?');
      expect(xml, `Live ${label} Col N header`).toContain('Driver Pickup Date &amp; Time');
      expect(xml, `Live ${label} Col O header`).toContain('Driver Name, ID &amp; Truck Plate #');
      expect(xml, `Live ${label} Col P header`).toContain('Pickup Ref / Claim # &amp; Notes');
      expect(xml, `Live ${label} ends at Col T`).toContain('r="T4"');
    }
    expect(liveZip['xl/worksheets/sheet1.xml']).toContain('H = I + J + K + L');
    expect(liveZip['xl/worksheets/sheet1.xml']).toContain('(+) Self &gt; 2nd Party | (0) Matched | (-) 2nd Party &gt; Self');

    // Close modal
    await page.keyboard.press('Escape');
    const closeModalBtn = page.getByRole('button', { name: /Close modal/i }).first();
    if (await closeModalBtn.isVisible().catch(() => false)) {
      await closeModalBtn.click();
    }

    // --- Part B: Test Mode Download via Test Mode Sandbox ---
    await navigateAdminSidebar(page, 'sandbox');
    await expect(page.getByTestId('sandbox-6-tabs-nav')).toBeVisible({ timeout: 15_000 });
    // Switch to Supplier RTV inside Sandbox so Sandbox Overall Matrix button is visible
    await page.getByTestId('sandbox-6-tabs-nav').getByRole('button', { name: /Supplier RTV/i }).first().click();
    await page.waitForTimeout(400);

    const testMatrixBtn = page.getByRole('button', { name: /Sandbox Overall Matrix \(\.xlsx\)/i }).first();
    await expect(testMatrixBtn).toBeVisible({ timeout: 15_000 });
    await testMatrixBtn.click();

    await page.getByRole('button', { name: /3-Tab Audit Matrix/i }).first().click();
    const testAllTimeBtn = page.getByRole('button', { name: /All Time \(Start to Finish\)/i }).first();
    if (await testAllTimeBtn.isVisible().catch(() => false)) {
      await testAllTimeBtn.click();
    }

    const downloadTestPromise = page.waitForEvent('download', { timeout: 20_000 });
    await page.getByRole('button', { name: /Download.*Audit Matrix|Download Excel|Download.*\.xlsx/i }).last().click();
    const testDownload = await downloadTestPromise;
    const testFilePath = await testDownload.path();
    expect(testDownload.suggestedFilename()).toMatch(/RMA-AUDITMATRIX-TEST/i);
    assertValidXlsxFile(testDownload, testFilePath);

    const testZip = unzipStoredEntries(fs.readFileSync(testFilePath));
    expect(testZip['xl/worksheets/sheet1.xml']).toContain('H = I + J + K + L');
    expect(testZip['xl/worksheets/sheet1.xml']).toContain('Picked Up by Driver?');
    expect(testZip['xl/worksheets/sheet2.xml']).toContain('Driver Pickup Date &amp; Time');
    expect(testZip['xl/worksheets/sheet3.xml']).toContain('Pickup Ref / Claim # &amp; Notes');

    // --- Part C: Email Matrix tab parity (intercept POST /api/send-email?action=daily-audit-matrix) ---
    const emailPayloads = [];
    await page.route('**/api/send-email**', async (route) => {
      if (route.request().method() === 'POST' && route.request().url().includes('daily-audit-matrix')) {
        emailPayloads.push(route.request().postDataJSON());
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            to: 'test-sandbox@pingconmarketing.com',
            filename: 'RMA-AUDITMATRIX-TEST-2026-00001-QA123.xlsx',
            subject: '[TEST] 3-Tab Audit Matrix'
          })
        });
      }
      return route.fallback();
    });

    await page.getByRole('button', { name: /Email Matrix/i }).first().click();
    const sendEmailBtn = page.getByRole('button', { name: /Send.*Audit Matrix|Send.*Email|Email.*Now/i }).last();
    await expect(sendEmailBtn).toBeVisible({ timeout: 10_000 });
    await sendEmailBtn.click();
    await expect.poll(() => emailPayloads.length, { timeout: 10_000 }).toBe(1);
    expect(emailPayloads[0].isTestMode).toBe(true);

    // --- Part D: In-browser verification of Auto-Scrap (J) vs Manual Scrap (K) vs Restocked (L) + Driver Pickup Cols (M-P) ---
    const accountingCheck = await page.evaluate(async () => {
      const { buildRmaAuditMatrixXlsxBytes } = await import('/src/utils/exportAuditMatrixXlsx.js');
      const catalog = [{ code: 'SKU-QA-70', barcode: '4800070001', name: 'QA Audit Item', price: 50, price_with_vat: 56 }];
      const reports = [
        {
          id: 'qa-auto',
          rma_number: 'RMA-TEST-7001',
          rma_type: 'supplier_outbound',
          status: 'pending',
          disposition: 'Scrap',
          supplier_name: 'QA Audit Vendor',
          code: 'SKU-QA-70',
          barcode: '4800070001',
          name: 'QA Audit Item',
          quantity: 10,
          created_at: '2026-12-12T01:00:00Z',
          ai_document_metadata: { is_test: true }
        },
        {
          id: 'qa-manual',
          rma_number: 'RMA-TEST-7002',
          rma_type: 'supplier_outbound',
          status: 'scrapped',
          supplier_name: 'QA Audit Vendor',
          code: 'SKU-QA-70',
          barcode: '4800070001',
          name: 'QA Audit Item',
          quantity: 4,
          created_at: '2026-12-12T02:00:00Z',
          ai_document_metadata: { is_test: true, simple_rtv_disposition: 'scrap' }
        },
        {
          id: 'qa-restock',
          rma_number: 'RMA-TEST-7003',
          rma_type: 'customer_inbound',
          status: 'restocked',
          supplier_name: null,
          store_branch: 'QA Store',
          code: 'SKU-QA-70',
          barcode: '4800070001',
          name: 'QA Audit Item',
          quantity: 6,
          created_at: '2026-12-12T03:00:00Z',
          ai_document_metadata: { is_test: true, workflow_resolution: 'restocked' }
        },
        {
          id: 'qa-picked',
          rma_number: 'RMA-TEST-7004',
          rma_type: 'supplier_outbound',
          status: 'picked_up_by_supplier',
          supplier_name: 'QA Audit Vendor',
          code: 'SKU-QA-70',
          barcode: '4800070001',
          name: 'QA Audit Item',
          quantity: 8,
          created_at: '2026-12-12T04:00:00Z',
          ai_document_metadata: {
            is_test: true,
            simple_rtv_disposition: 'supplier_credit',
            supplier_pickup: {
              picked_up_at: '2026-12-12T06:00:00Z',
              driver_name: 'Mario Reyes',
              driver_id_type: 'Driver License',
              driver_license_no: 'D02-99-111222',
              truck_plate: 'XYZ-987',
              claim_number: 'RTV-TEST-7004',
              notes: 'Dock B release'
            }
          }
        }
      ];
      const { dataset } = buildRmaAuditMatrixXlsxBytes({
        reports,
        catalogProducts: catalog,
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        isTestMode: true
      });
      return dataset.rows;
    });

    const autoRow = accountingCheck.find((r) => r.rmaNumber === 'RMA-TEST-7001');
    const manualRow = accountingCheck.find((r) => r.rmaNumber === 'RMA-TEST-7002');
    const restockRow = accountingCheck.find((r) => r.rmaNumber === 'RMA-TEST-7003');
    const pickedRow = accountingCheck.find((r) => r.rmaNumber === 'RMA-TEST-7004');

    expect(autoRow.selfNotReturnedPcs).toBe(10);
    expect(autoRow.selfManuallyScrappedPcs).toBe(0);
    expect(manualRow.selfManuallyScrappedPcs).toBe(4);
    expect(manualRow.selfNotReturnedPcs).toBe(0);
    expect(restockRow.selfRestockedPcs).toBe(6);
    expect(pickedRow.selfPickedUpPcs).toBe(8);
    expect(pickedRow.pickedUpByDriver).toBe('Yes');
    expect(pickedRow.driverAndPlate).toContain('Mario Reyes');
    expect(pickedRow.driverAndPlate).toContain('XYZ-987');
    expect(pickedRow.pickupRefAndNotes).toContain('RTV-TEST-7004');

    assertZeroSupabaseEgress();
    guards.assertClean('Item #70 3-Tab Audit Matrix');
  });

  test('2. Batch 2026-12-11B: Unique Barcode (Zero 400/409, In-Place Update), 1 SKU -> Multi-Barcode Sibling-Safe Delete & Display-Only Multiple Suppliers', async ({ page }) => {
    test.setTimeout(120_000);
    // Playwright's addInitScript runs in every frame; <iframe sandbox="" srcDoc> rightly blocks scripts in preview
    const guards = attachStrictGuards(page, {
      allowConsole: [/Blocked script execution in 'about:srcdoc'/i]
    });

    const { state, assertZeroSupabaseEgress } = await installZeroEgressMocks(page, {
      products: [
        {
          id: 9501,
          barcode: '4801112223331',
          code: 'SKU-11B-UNIQ',
          name: 'Original Unique Barcode Wafer',
          price: 15,
          price_with_vat: 16.8,
          supplier_name: 'Vendor One Corp',
          unit_name: 'pc',
          is_verified: true,
          sku_versions: [],
          default_version_id: null,
          barcode_role: 'active',
          created_at: '2026-11-01T00:00:00Z'
        },
        {
          id: 9502,
          barcode: '4801112224442',
          code: 'SKU-11B-SHARED',
          name: 'Shared SKU Milk 1L',
          price: 80,
          price_with_vat: 89.6,
          supplier_name: 'Dairy Alpha PH',
          unit_name: 'pc',
          is_verified: true,
          sku_versions: [],
          default_version_id: null,
          barcode_role: 'active',
          created_at: '2026-11-02T00:00:00Z'
        },
        {
          id: 9503,
          barcode: '4801112225553',
          code: 'SKU-11B-MULTISUP',
          name: 'Multi-Supplier Soy Sauce 1L',
          price: 55,
          price_with_vat: 61.6,
          supplier_name: 'Condiment Primary Inc',
          unit_name: 'pc',
          is_verified: true,
          sku_versions: [],
          default_version_id: null,
          barcode_role: 'active',
          created_at: '2026-11-03T00:00:00Z'
        }
      ],
      rma_reports: [
        {
          id: 7701,
          rma_number: 'RMA-2026-7701',
          barcode: '4801112225553',
          code: 'SKU-11B-MULTISUP',
          name: 'Multi-Supplier Soy Sauce 1L',
          supplier_name: 'Condiment Secondary Corp',
          rma_type: 'supplier_outbound',
          status: 'pending',
          created_at: '2026-11-10T00:00:00Z'
        },
        {
          id: 7702,
          rma_number: 'RMA-2026-7702',
          barcode: '4801112225553',
          code: 'SKU-11B-MULTISUP',
          name: 'Multi-Supplier Soy Sauce 1L',
          supplier_name: 'Pending Assignment',
          rma_type: 'supplier_outbound',
          status: 'pending',
          created_at: '2026-11-11T00:00:00Z'
        }
      ]
    });

    await gotoAdmin(page);
    await navigateAdminSidebar(page, 'products');
    await expect(page.getByText('Verified Products Catalog')).toBeVisible({ timeout: 20_000 });

    // --- 11B.1: Duplicate Barcode updates existing row cleanly (zero 400/409, no Scanner Default Match checkbox) ---
    await page.getByRole('button', { name: /Add Product/i }).first().click();
    await expect(page.getByText(/Add New Product to Catalog/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Scanner Default Match/i)).toHaveCount(0);

    const modal = page.locator('div.fixed.inset-0').last();
    await modal.locator('input[placeholder*="48000"]').first().fill('4801112223331');
    await expect(modal.getByText(/already exists in catalog/i).first()).toBeVisible({ timeout: 5_000 });
    await modal.locator('input[placeholder*="SS1742P" i]').first().fill('SKU-11B-UNIQ-V2');
    await modal.locator('input[placeholder*="Oishi Popcorn" i]').first().fill('Updated Unique Barcode Wafer V2');
    await modal.getByRole('button', { name: /Save Product|Save Changes|Update/i }).first().click();
    await expect(modal).toBeHidden({ timeout: 10_000 });

    // Must remain exactly 1 row for barcode 4801112223331
    expect(state.products.filter((p) => p.barcode === '4801112223331').length).toBe(1);
    await expect(page.locator('tbody tr', { hasText: '4801112223331' })).toHaveCount(1);

    // --- 11B.2: 1 SKU -> Multiple Barcodes + Filter by Shared SKUs + Sibling-Safe Delete ---
    await page.getByRole('button', { name: /Add Product/i }).first().click();
    const modal2 = page.locator('div.fixed.inset-0').last();
    await modal2.locator('input[placeholder*="48000"]').first().fill('4801112224499');
    await modal2.locator('input[placeholder*="SS1742P" i]').first().fill('SKU-11B-SHARED');
    await modal2.locator('input[placeholder*="Oishi Popcorn" i]').first().fill('Shared SKU Milk 1L New Pack');
    await expect(modal2.getByText(/Shared SKU/i).first()).toBeVisible({ timeout: 5_000 });
    await modal2.getByRole('button', { name: /Save Product|Save Changes/i }).first().click();
    await expect(modal2).toBeHidden({ timeout: 10_000 });

    expect(state.products.filter((p) => p.code === 'SKU-11B-SHARED').length).toBe(2);
    // Filter by Shared SKUs
    const sharedFilterSelect = page.locator('select').filter({ has: page.locator('option[value="shared"]') }).first();
    await expect(sharedFilterSelect).toBeVisible();
    await sharedFilterSelect.selectOption('shared');
    await expect(page.locator('tbody tr')).toHaveCount(2);
    const oldSharedRow = page.locator('tbody tr', { has: page.getByText('4801112224442', { exact: true }) });
    const newSharedRow = page.locator('tbody tr', { has: page.getByText('4801112224499', { exact: true }) });
    await expect(oldSharedRow).toBeVisible();
    await expect(newSharedRow).toBeVisible();
    await expect(newSharedRow).toContainText(/Shared \(2 Barcodes\)/i);
    await expect(page.getByRole('button', { name: /Set as Default Match/i })).toHaveCount(0);

    // Sibling-safe delete of new barcode row (4801112224499)
    page.once('dialog', (d) => d.accept());
    const rowToDelete = newSharedRow.first();
    const delBtn = rowToDelete.locator('button[title*="Delete" i], button:has(svg.lucide-trash-2)').first();
    await expect(delBtn).toBeVisible();
    await delBtn.click();
    // Handle custom confirm modal if present instead of window.confirm
    const confirmModal = page.locator('div.fixed.inset-0').last();
    if (await confirmModal.isVisible({ timeout: 2000 }).catch(() => false)) {
      const confirmDelBtn = confirmModal.getByRole('button', { name: /Confirm|Delete|Yes/i }).last();
      await confirmDelBtn.click();
    }
    await expect.poll(() => state.products.filter((p) => p.barcode === '4801112224499').length, { timeout: 8_000 }).toBe(0);
    expect(state.products.filter((p) => p.barcode === '4801112224442').length).toBe(1);

    // Reset filter back to All
    await sharedFilterSelect.selectOption('all');

    // --- 11B.3: Display-Only Multiple Suppliers (Table, Grid, Filter Dropdown, ProductEditModal) ---
    const multiRow = page.locator('tbody tr', { hasText: 'SKU-11B-MULTISUP' }).first();
    await expect(multiRow.getByTestId('product-suppliers-multi')).toBeVisible();
    await expect(multiRow).toContainText('Condiment Primary Inc');
    await expect(multiRow).toContainText('Condiment Secondary Corp');
    await expect(multiRow).not.toContainText('Pending Assignment');

    // Filter by secondary supplier in Supplier dropdown
    const supplierDropdown = page.locator('select').filter({ has: page.locator('option', { hasText: 'Condiment Secondary Corp' }) }).first();
    await expect(supplierDropdown).toBeVisible();
    await supplierDropdown.selectOption({ label: 'Condiment Secondary Corp' }).catch(async () => {
      const val = await supplierDropdown.locator('option', { hasText: 'Condiment Secondary Corp' }).first().getAttribute('value');
      await supplierDropdown.selectOption(val);
    });
    await expect(page.locator('tbody tr', { hasText: 'SKU-11B-MULTISUP' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: '4801112223331' })).toHaveCount(0);

    // Open ProductEditModal on multi-supplier product -> verify "All Suppliers Seen in Existing Records"
    const editBtn = page.locator('tbody tr', { hasText: 'SKU-11B-MULTISUP' }).first().locator('button[title*="Edit" i], button:has(svg.lucide-pencil), button:has(svg.lucide-edit-3)').first();
    await editBtn.click();
    const editModal = page.locator('div.fixed.inset-0').last();
    await expect(editModal.getByText(/All Suppliers Seen in Existing Records \(2\)/i)).toBeVisible({ timeout: 8_000 });
    await expect(editModal).toContainText('Condiment Primary Inc');
    await expect(editModal).toContainText('Condiment Secondary Corp');

    assertZeroSupabaseEgress();
    guards.assertClean('Batch 2026-12-11B Catalog');
  });

  test('3. Batch 2026-12-12: Settings-Managed Signatories (Live vs Test Isolation), Read-Only Operational Modals/Forms, 3-Role Separation & Real Canvas PDF Layout/Overflow', async ({ page }) => {
    test.setTimeout(150_000);
    // Playwright's addInitScript runs in every frame; <iframe sandbox="" srcDoc> rightly blocks scripts in preview
    const guards = attachStrictGuards(page, {
      allowConsole: [/Blocked script execution in 'about:srcdoc'/i]
    });
    const { capturedEmails, assertZeroSupabaseEgress } = await installZeroEgressMocks(page);
    await mockPhotoUploadSuccess(page);

    await gotoAdmin(page);

    // Ensure Live Mode first and snapshot current Live signatories
    await setAdminTestMode(page, false);
    await openSettingsSubTab(page, 'Email');
    const sigCard = page.getByTestId('form-signatories-settings-card');
    await expect(sigCard).toBeVisible({ timeout: 15_000 });
    await expect(sigCard).toContainText('Live Production');
    const liveFinanceBefore = await page.getByTestId('settings-finance-head-input').inputValue();
    const liveWarehouseBefore = await page.getByTestId('settings-warehouse-head-input').inputValue();
    expect(liveFinanceBefore).toBeTruthy();

    // Switch to Test Mode & customize Test signatories -> save -> reload -> assert persistence & Live isolation
    await setAdminTestMode(page, true);
    await openSettingsSubTab(page, 'Email');
    await expect(sigCard).toContainText('Test Mode Sandbox');

    const TEST_FIN_HEAD = 'Elena Finance QA';
    const TEST_WH_HEAD = 'Marco Warehouse QA';
    await page.getByTestId('settings-finance-head-input').fill(TEST_FIN_HEAD);
    await page.getByTestId('settings-warehouse-head-input').fill(TEST_WH_HEAD);
    await page.getByTestId('save-signatories-btn').click();
    await expect(page.getByTestId('signatories-feedback')).toBeVisible({ timeout: 10_000 });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('header h1').first()).toBeVisible({ timeout: 30_000 });
    await navigateAdminSidebar(page, 'settings');
    await openSettingsSubTab(page, 'Email');
    await expect(page.getByTestId('form-signatories-settings-card')).toContainText('Test Mode Sandbox');
    await expect(page.getByTestId('settings-finance-head-input')).toHaveValue(TEST_FIN_HEAD);
    await expect(page.getByTestId('settings-warehouse-head-input')).toHaveValue(TEST_WH_HEAD);

    // Switch back to Live Mode briefly to confirm Live signatories were NOT overwritten
    await setAdminTestMode(page, false);
    await openSettingsSubTab(page, 'Email');
    await expect(page.getByTestId('form-signatories-settings-card')).toContainText('Live Production');
    await expect(page.getByTestId('settings-finance-head-input')).toHaveValue(liveFinanceBefore);
    await expect(page.getByTestId('settings-warehouse-head-input')).toHaveValue(liveWarehouseBefore);

    // Switch back to Test Mode for operational modal + form + email verification
    await setAdminTestMode(page, true);

    // Seed a real Test Customer Hub RMA -> Dispatch Pickup -> Complete Warehouse Arrival -> Process Resolution
    let createdRma = '';
    try {
      await page.goto('/?mode=test', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText(/Scan Product Barcode or RMA Sticker QR/i)).toBeVisible({ timeout: 25_000 });
      const tmOff = page.getByRole('button', { name: /Test Mode: OFF/i }).first();
      if (await tmOff.isVisible().catch(() => false)) {
        await tmOff.click();
        await page.waitForTimeout(300);
      }
      await page.getByRole('button', { name: /Customer RMA Hub/i }).click();
      await page.locator('input[placeholder*="barcode" i]').first().fill(VERIFIED_BARCODE);
      await expect(page.getByText('Recognized Product')).toBeVisible({ timeout: 45_000 });
      const storeInput = page.locator('input[placeholder*="Store" i], input[placeholder*="Savemore" i], input[placeholder*="Company" i]').first();
      if (await storeInput.isVisible().catch(() => false)) {
        await storeInput.fill('PW Batch12 Signatory Store');
      }
      const expInput = page.locator('input[type="date"]').first();
      if (await expInput.isVisible().catch(() => false)) await expInput.fill('2027-06-15');
      await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({
        name: 'pw-batch12.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER
      });
      await expect(page.getByText('1/10 photos')).toBeVisible({ timeout: 10_000 });
      await page.locator('input[placeholder="Your Full Name *"]').fill('PW Batch12 Reporter');
      await page.locator('input[placeholder="Phone No. or Email *"]').fill('pw-batch12@pingcon.local');
      await page.getByRole('button', { name: /Submit Return Report/i }).click();
      await expect(page.getByText('Printable QR Ready')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('Confirmed saved to records')).toBeVisible({ timeout: 30_000 });
      createdRma = (
        await page.locator('.font-mono.font-black').filter({ hasText: /^RMA-TEST-/ }).first().innerText()
      ).trim();

      // Open Sandbox -> Customer Returns -> Dispatch Pickup -> Confirm Arrival -> Process Resolution
      await gotoAdmin(page);
      await navigateAdminSidebar(page, 'sandbox');
      await expect(page.getByTestId('sandbox-6-tabs-nav')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('sandbox-6-tabs-nav').getByRole('button', { name: /Customer Returns/i }).first().click();

      const searchBox = page.locator('input[placeholder*="Search" i]').first();
      await searchBox.fill(createdRma);
      await page.waitForTimeout(400);

      const rmaRow = page.locator('tbody tr', { hasText: createdRma }).first();
      await expect(rmaRow).toBeVisible({ timeout: 15_000 });

      // Stage 1: Dispatch Pickup
      await rmaRow.getByRole('button', { name: /Dispatch Pickup/i }).first().click();
      const dispModal = page.locator('div.fixed.inset-0').last();
      await expect(dispModal.getByTestId('dispatch-destination-name-input')).toBeVisible({ timeout: 10_000 });
      await dispModal.getByTestId('dispatch-destination-address-input').fill('123 QA Signatory Ave, QC');
      const driverNameInput = dispModal.locator('input[placeholder*="Juan Dela Cruz" i], input[placeholder*="Driver" i]').first();
      if (await driverNameInput.isVisible().catch(() => false)) await driverNameInput.fill('Driver QA 12');
      const plateInput = dispModal.locator('input[placeholder*="NBC-1234" i]').first();
      if (await plateInput.isVisible().catch(() => false)) await plateInput.fill('QAA-1234');
      await dispModal.getByRole('button', { name: /Dispatch Pickup Team/i }).first().click();
      await expect(dispModal).toBeHidden({ timeout: 25_000 });

      // Stage 2: Confirm Warehouse Arrival
      await expect(rmaRow.getByRole('button', { name: /Confirm.*Arrival/i }).first()).toBeVisible({ timeout: 15_000 });
      await rmaRow.getByRole('button', { name: /Confirm.*Arrival/i }).first().click();
      const recModal = page.locator('div.fixed.inset-0').last();
      await expect(recModal).toBeVisible({ timeout: 10_000 });
      const markAllBtn = recModal.getByTestId('receipt-mark-all-expected-btn');
      if (await markAllBtn.isVisible().catch(() => false)) {
        await markAllBtn.click();
      } else {
        const qtyInput = recModal.locator('input[type="number"]').first();
        await qtyInput.fill('1');
      }
      await recModal.getByTestId('confirm-warehouse-receipt-btn').click();
      await expect(recModal).toBeHidden({ timeout: 25_000 });

      // Stage 3: Process Resolution -> Customer Credit Memo (Step 2)
      await expect(rmaRow.getByRole('button', { name: /Process Resolution/i }).first()).toBeVisible({ timeout: 15_000 });
      await rmaRow.getByRole('button', { name: /Process Resolution/i }).first().click();
      const wizModal = page.locator('div.fixed.inset-0').last();
      await expect(wizModal.getByText(/Customer Credit Memo \/ Return Handover/i).first()).toBeVisible({ timeout: 10_000 });
      await wizModal.getByRole('button', { name: /Customer Credit Memo \/ Return Handover/i }).first().click();
      await wizModal.getByRole('button', { name: /Finalize & Print Customer Form/i }).first().click();

      // Verify Step 2 read-only signatories card & zero crash!
      const roBlock = wizModal.getByTestId('wizard-signatories-readonly');
      await expect(roBlock).toBeVisible({ timeout: 10_000 });
      await expect(roBlock).toContainText('Managed in Settings');
      await expect(wizModal.getByTestId('wizard-finance-head-readonly')).toHaveText(TEST_FIN_HEAD);
      await expect(wizModal.getByTestId('wizard-warehouse-head-readonly')).toHaveText(TEST_WH_HEAD);

      // Set distinct Processed By (Staff)
      const STAFF_NAME = 'Danilo Processing Staff';
      await wizModal.locator('#wizard-processed-by-step2').fill(STAFF_NAME);

      const emailCountBefore = capturedEmails.length;
      await wizModal.getByRole('button', { name: /Confirm & Open Credit Memo Form|Save Updates & Open Credit Memo Form/i }).first().click();

      // Wait for printable SupplierPickupFormModal to open
      const sigBanner = page.getByTestId('pickup-form-signatories-banner');
      await expect(sigBanner).toBeVisible({ timeout: 25_000 });
      await expect(sigBanner).toContainText(/Signatories managed in Settings/i);

      const formFin = page.getByTestId('form-finance-head-readonly').first();
      const formWh = page.getByTestId('form-warehouse-head-readonly').first();
      await expect(formFin).toHaveText(TEST_FIN_HEAD);
      await expect(formWh).toHaveText(TEST_WH_HEAD);
      // Must be read-only divs (zero <input> inside signature blocks)
      expect(await formFin.evaluate((el) => el.tagName)).toBe('DIV');
      expect(await formWh.evaluate((el) => el.tagName)).toBe('DIV');
      await expect(page.getByTestId('customer-form-signatures').first()).toContainText('Warehouse Head Approval');
      await expect(page.getByTestId('customer-form-signatures').first()).not.toContainText('Head of Warehouse / Processed By');
      await expect(page.locator('#letter-supplier-pickup-form').first()).toContainText(STAFF_NAME);

      // Verify captured Customer Resolution email shows 3 distinct role rows!
      await expect.poll(() => capturedEmails.length, { timeout: 10_000 }).toBeGreaterThan(emailCountBefore);
      const resEmail = capturedEmails[capturedEmails.length - 1];
      expect(resEmail?.html || '').toContain('Processed By (Staff)');
      expect(resEmail?.html || '').toContain(STAFF_NAME);
      expect(resEmail?.html || '').toContain('Warehouse Head');
      expect(resEmail?.html || '').toContain(TEST_WH_HEAD);
      expect(resEmail?.html || '').toContain('Finance Head');
      expect(resEmail?.html || '').toContain(TEST_FIN_HEAD);
      expect(resEmail?.html || '').not.toContain('Head of Warehouse / Processed By');

      // --- Part 4: Real Canvas PDF Layout & Multi-Page Overflow Check + Visual PNG Export ---
      fs.mkdirSync(SCRATCH_DIR, { recursive: true });
      const pdfEval = await page.evaluate(async ({ finHead, whHead, staffName }) => {
        const mod = await import('/src/utils/pickupFormPdf.js');
        const makeReport = (idx, nameSuffix = '') => ({
          id: `pdf-r-${idx}`,
          rma_number: `RMA-TEST-2026-09${String(idx).padStart(2, '0')}`,
          rma_type: 'customer_inbound',
          store_branch: 'Savemore QA Branch Quezon City',
          code: `SKU-PDF-${idx}`,
          barcode: `4800999000${idx}`,
          name: `Test Biscuit Assortment Family Pack 250g ${nameSuffix}`,
          quantity: 2,
          unit_name: 'pc',
          price: 120.5,
          created_at: '2026-12-12T04:00:00Z',
          ai_document_metadata: {
            is_test: true,
            simple_rtv_disposition: 'customer_credit',
            customer_pickup: {
              destination_name: 'Savemore QA Branch Quezon City',
              destination_address: '888 Commonwealth Ave, Quezon City'
            },
            supplier_pickup: {
              claim_number: 'CM-TEST-2026-0099',
              customer_name: 'Savemore QA Branch Quezon City',
              processed_by: staffName,
              finance_head: finHead,
              warehouse_head: whHead,
              picked_up_at: '2026-12-12T05:30:00Z',
              updated_at: '2026-12-12T05:30:00Z'
            }
          }
        });

        // 1. Single-item Test Mode Customer Credit Memo (compact dual-copy with [TEST MODE RECORD] badge)
        const singleAttachments = mod.generatePickupFormPdfAttachments({
          report: makeReport(1),
          reports: [makeReport(1)],
          layoutMode: 'combined',
          ourCopyCount: 1,
          otherCopyCount: 1
        });

        // 2. Consolidated 10-item batch with long multi-line product names (must auto-promote out of compact dual-copy!)
        const batchReports = Array.from({ length: 10 }, (_, i) =>
          makeReport(i + 1, `— Extra Long Wholesale Description Line ${i + 1} with Multi-Line Wrapping Details for Pagination Test`)
        );
        const batchAttachments = mod.generatePickupFormPdfAttachments({
          report: batchReports[0],
          reports: batchReports,
          layoutMode: 'combined',
          ourCopyCount: 1,
          otherCopyCount: 1
        });

        // Extract JPEG images embedded inside the PDF binary so we can save & visually inspect them!
        const extractJpegsBase64 = (b64Pdf) => {
          const bin = atob(b64Pdf);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const jpegs = [];
          let i = 0;
          while (i < bytes.length - 3) {
            if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
              let end = i + 3;
              while (end < bytes.length - 1) {
                if (bytes[end] === 0xff && bytes[end + 1] === 0xd9) {
                  end += 2;
                  break;
                }
                end++;
              }
              let raw = '';
              for (let k = i; k < end; k++) raw += String.fromCharCode(bytes[k]);
              jpegs.push(btoa(raw));
              i = end;
            } else {
              i++;
            }
          }
          return {
            header: bin.slice(0, 8),
            pageCount: (bin.match(/\/Type \/Page\b/g) || []).length,
            jpegs
          };
        };

        return {
          singleCount: singleAttachments.length,
          singleFilenames: singleAttachments.map((a) => a.filename),
          singleParsed: singleAttachments[0] ? extractJpegsBase64(singleAttachments[0].content || singleAttachments[0].contentBase64) : null,
          batchCount: batchAttachments.length,
          batchFilenames: batchAttachments.map((a) => a.filename),
          batchParsed: batchAttachments.map((a) => extractJpegsBase64(a.content || a.contentBase64))
        };
      }, { finHead: TEST_FIN_HEAD, whHead: TEST_WH_HEAD, staffName: STAFF_NAME });

      expect(pdfEval.singleCount).toBeGreaterThanOrEqual(1);
      expect(pdfEval.singleParsed.header).toBe('%PDF-1.4');
      expect(pdfEval.singleParsed.jpegs.length).toBeGreaterThanOrEqual(1);
      fs.writeFileSync(
        path.join(SCRATCH_DIR, 'pdf-check-single-test.jpg'),
        Buffer.from(pdfEval.singleParsed.jpegs[0], 'base64')
      );

      // Consolidated 10-item batch must auto-promote out of compact Dual-Copy into full-page Letter pagination!
      expect(pdfEval.batchFilenames.join(',')).not.toContain('Dual-Copy');
      const totalBatchPages = pdfEval.batchParsed.reduce((sum, p) => sum + p.pageCount, 0);
      expect(totalBatchPages).toBeGreaterThanOrEqual(2);
      if (pdfEval.batchParsed[0]?.jpegs?.[0]) {
        fs.writeFileSync(
          path.join(SCRATCH_DIR, 'pdf-check-batch-p1.jpg'),
          Buffer.from(pdfEval.batchParsed[0].jpegs[0], 'base64')
        );
      }
      if (pdfEval.batchParsed[0]?.jpegs?.[1]) {
        fs.writeFileSync(
          path.join(SCRATCH_DIR, 'pdf-check-batch-p2.jpg'),
          Buffer.from(pdfEval.batchParsed[0].jpegs[1], 'base64')
        );
      }
    } finally {
      // Restore Test Mode signatories back to factory defaults & turn Test Mode OFF + clean up test RMA
      if (createdRma) {
        await cleanupTestRecords(page, [createdRma]).catch(() => {});
      }
      await gotoAdmin(page).catch(() => {});
      await setAdminTestMode(page, true).catch(() => {});
      await openSettingsSubTab(page, 'Email').catch(() => {});
      const resetBtn = page.getByTestId('reset-signatories-btn');
      if (await resetBtn.isVisible().catch(() => false)) {
        await resetBtn.click();
        await page.waitForTimeout(800);
      }
      await setAdminTestMode(page, false).catch(() => {});
    }

    assertZeroSupabaseEgress();
    guards.assertClean('Batch 2026-12-12 Signatories & PDF');
  });

  test('4. Batch 2026-12-12B: External Email Delivery Controls (Live vs Test Isolation), Per-Contact Toggles, Suppression Banner & Weekly Consolidated Supplier Report', async ({ page }) => {
    test.setTimeout(150_000);
    // Playwright's addInitScript runs in every frame; <iframe sandbox="" srcDoc> rightly blocks scripts in preview
    const guards = attachStrictGuards(page, {
      allowConsole: [/Blocked script execution in 'about:srcdoc'/i]
    });
    const { assertZeroSupabaseEgress } = await installZeroEgressMocks(page, {
      rma_reports: [
        {
          id: 8101,
          rma_number: 'RMA-TEST-8101',
          rma_type: 'supplier_outbound',
          status: 'pending',
          supplier_name: 'QA DryRun Vendor',
          code: VERIFIED_SKU,
          barcode: VERIFIED_BARCODE,
          name: 'Magnolia Daily Quezo 160g',
          quantity: 4,
          price: 50,
          created_at: new Date().toISOString(),
          ai_document_metadata: { is_test: true }
        }
      ],
      rma_settings: [
        {
          id: 501,
          key: TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
          value: [
            {
              id: 'sup_qa_dryrun',
              supplier_name: 'QA DryRun Vendor',
              email_to: 'vendor@external-qa.com',
              email_cc: '',
              email_enabled: true,
              updated_at: new Date().toISOString()
            }
          ],
          updated_at: new Date().toISOString()
        }
      ]
    });

    await gotoAdmin(page);
    await setAdminTestMode(page, false);
    await openSettingsSubTab(page, 'Email');

    // --- 12B.1: Global External Supplier & Customer Email Toggles (Live vs Test Isolation) ---
    const extCard = page.getByTestId('external-email-controls-card');
    await expect(extCard).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('ext-email-scope-live').click();
    await expect(page.getByTestId('toggle-external-supplier-emails')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('toggle-external-customer-emails')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('status-external-supplier-emails')).toContainText(/Suppressed/i);
    await expect(page.getByTestId('status-external-customer-emails')).toContainText(/Suppressed/i);

    // Switch scope to Test Mode -> toggle Supplier ON -> reload -> verify persistence + Live remains OFF
    await page.getByTestId('ext-email-scope-test').click();
    const testSupToggle = page.getByTestId('toggle-external-supplier-emails');
    const wasTestSupOn = (await testSupToggle.getAttribute('aria-checked')) === 'true';
    if (!wasTestSupOn) {
      await testSupToggle.click();
      await expect(page.getByTestId('external-email-controls-feedback')).toBeVisible({ timeout: 10_000 });
    }
    await expect(testSupToggle).toHaveAttribute('aria-checked', 'true');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('header h1').first()).toBeVisible({ timeout: 30_000 });
    await navigateAdminSidebar(page, 'settings');
    await openSettingsSubTab(page, 'Email');
    await page.getByTestId('ext-email-scope-test').click();
    await expect(page.getByTestId('toggle-external-supplier-emails')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('ext-email-scope-live').click();
    await expect(page.getByTestId('toggle-external-supplier-emails')).toHaveAttribute('aria-checked', 'false');

    // Turn Test Mode External Supplier Emails back OFF so global-off banner & suppression work
    await page.getByTestId('ext-email-scope-test').click();
    await page.getByTestId('toggle-external-supplier-emails').click();
    await expect(page.getByTestId('toggle-external-supplier-emails')).toHaveAttribute('aria-checked', 'false');

    // Ensure Test Mode External Customer Emails is also OFF
    const testCustToggle = page.getByTestId('toggle-external-customer-emails');
    if ((await testCustToggle.getAttribute('aria-checked')) === 'true') {
      await testCustToggle.click();
      await expect(testCustToggle).toHaveAttribute('aria-checked', 'false');
    }

    // --- 12B.2: Per-Supplier & Per-Customer Directory Toggles ---
    const TEST_SUP_NAME = 'PW Batch12B Toggle Vendor';
    const TEST_CUST_NAME = 'PW Batch12B Toggle Store';

    // Supplier Directory (Test Mode)
    await navigateAdminSidebar(page, 'supplier_directory');
    await page.getByTestId('supplier-dir-scope-test').click();
    await expect(page.getByTestId('supplier-dir-global-off-banner')).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: /Add Supplier/i }).first().click();
    const supNameInput = page.locator('form input[placeholder*="Mondelez" i]').first();
    await supNameInput.fill(TEST_SUP_NAME);
    const supEmailInput = page.locator('[data-testid="supplier-dir-email-to"] input').first();
    await supEmailInput.fill('pw-12b-sup@pingconmarketing.com');
    const supAddChipBtn = page.getByRole('button', { name: /^\+\s*Add$/i }).first();
    if (await supAddChipBtn.isVisible().catch(() => false)) await supAddChipBtn.click();
    await expect(page.getByTestId('supplier-dir-email-enabled-toggle')).toBeVisible();
    await page.getByRole('button', { name: /Save to Directory|Save Supplier/i }).first().click();

    const supRow = page.locator('tr', { hasText: TEST_SUP_NAME }).first();
    await expect(supRow).toBeVisible({ timeout: 10_000 });
    const supInlineToggle = supRow.locator('[data-testid^="supplier-row-email-toggle-"]').first();
    await expect(supInlineToggle).toContainText(/Enabled/i);
    await supInlineToggle.click();
    await expect(supInlineToggle).toContainText(/Suppressed/i, { timeout: 10_000 });

    // Reload and confirm per-supplier toggle persisted as Suppressed
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('header h1').first()).toBeVisible({ timeout: 30_000 });
    await navigateAdminSidebar(page, 'supplier_directory');
    await page.getByTestId('supplier-dir-scope-test').click();
    const supRowAfter = page.locator('tr', { hasText: TEST_SUP_NAME }).first();
    await expect(supRowAfter.locator('[data-testid^="supplier-row-email-toggle-"]').first()).toContainText(/Suppressed/i);

    // Clean up temporary test supplier
    page.once('dialog', (d) => d.accept());
    await supRowAfter.locator('button[title*="Delete" i], button:has(svg.lucide-trash-2)').first().click();
    await expect(page.locator('tr', { hasText: TEST_SUP_NAME })).toHaveCount(0, { timeout: 10_000 });

    // Customer Directory (Test Mode)
    await navigateAdminSidebar(page, 'customer_directory');
    await page.getByTestId('customer-dir-scope-test').click();
    await expect(page.getByTestId('customer-dir-global-off-banner')).toBeVisible({ timeout: 10_000 });

    await page.getByTestId('customer-dir-add-btn').click();
    await page.getByTestId('customer-dir-name-input').fill(TEST_CUST_NAME);
    await page.getByTestId('customer-dir-address-input').fill('456 QA Toggle St');
    const custForm = page.getByTestId('customer-dir-form');
    const custEmailInput = custForm.locator('[data-testid="customer-dir-email-to"] input').first();
    await custEmailInput.fill('pw-12b-cust@pingconmarketing.com');
    const custAddChipBtn = custForm.getByRole('button', { name: /^\+\s*Add$/i }).first();
    if (await custAddChipBtn.isVisible().catch(() => false)) await custAddChipBtn.click();
    await expect(page.getByTestId('customer-dir-email-enabled-toggle')).toBeVisible();
    await page.getByTestId('customer-dir-save-btn').click();

    const custRow = page.locator('tr', { hasText: TEST_CUST_NAME }).first();
    await expect(custRow).toBeVisible({ timeout: 10_000 });
    const custInlineToggle = custRow.locator('[data-testid^="customer-row-email-toggle-"]').first();
    await expect(custInlineToggle).toContainText(/Enabled/i);
    await custInlineToggle.click();
    await expect(custInlineToggle).toContainText(/Suppressed/i, { timeout: 10_000 });

    // Reload and confirm per-customer toggle persisted
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('header h1').first()).toBeVisible({ timeout: 30_000 });
    await navigateAdminSidebar(page, 'customer_directory');
    await page.getByTestId('customer-dir-scope-test').click();
    const custRowAfter = page.locator('tr', { hasText: TEST_CUST_NAME }).first();
    await expect(custRowAfter.locator('[data-testid^="customer-row-email-toggle-"]').first()).toContainText(/Suppressed/i);

    // Clean up temporary test customer
    page.once('dialog', (d) => d.accept());
    await custRowAfter.locator('button[title*="Delete" i], button:has(svg.lucide-trash-2)').first().click();
    await expect(page.locator('tr', { hasText: TEST_CUST_NAME })).toHaveCount(0, { timeout: 10_000 });

    // --- 12B.3 & 12B.4: Weekly Consolidated Supplier RMA Report (Defaults, Persistence, Real Dry-Run Preview & Safe Test Send) ---
    try {
      await setAdminTestMode(page, true);
      await openSettingsSubTab(page, 'Schedules');
      const weeklyCard = page.getByTestId('weekly-supplier-report-card');
      await expect(weeklyCard).toBeVisible({ timeout: 15_000 });

      // Check defaults
      await expect(page.getByTestId('weekly-supplier-report-day-select')).toHaveValue('2');
      await expect(page.getByTestId('weekly-supplier-report-time-input')).toHaveValue('13:00');
      await expect(page.getByTestId('weekly-supplier-report-range-mode')).toHaveValue('rolling_days');
      await expect(page.getByTestId('weekly-supplier-report-rolling-days')).toHaveValue('7');

      // Edit schedule -> Save -> Reload -> Assert Persistence
      await page.getByTestId('weekly-supplier-report-day-select').selectOption('4');
      await page.getByTestId('weekly-supplier-report-time-input').fill('14:30');
      await page.getByTestId('weekly-supplier-report-rolling-days').fill('14');
      await page.getByTestId('save-weekly-supplier-report-btn').click();
      await expect(page.getByTestId('weekly-supplier-report-feedback')).toBeVisible({ timeout: 10_000 });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('header h1').first()).toBeVisible({ timeout: 30_000 });
      await navigateAdminSidebar(page, 'settings');
      await openSettingsSubTab(page, 'Schedules');
      await expect(page.getByTestId('weekly-supplier-report-day-select')).toHaveValue('4');
      await expect(page.getByTestId('weekly-supplier-report-time-input')).toHaveValue('14:30');
      await expect(page.getByTestId('weekly-supplier-report-rolling-days')).toHaveValue('14');

      // Restore defaults (Tuesday 13:00, 7 days) before Preview & Send
      await page.getByTestId('weekly-supplier-report-day-select').selectOption('2');
      await page.getByTestId('weekly-supplier-report-time-input').fill('13:00');
      await page.getByTestId('weekly-supplier-report-rolling-days').fill('7');
      await page.getByTestId('save-weekly-supplier-report-btn').click();
      await expect(page.getByTestId('weekly-supplier-report-feedback')).toBeVisible({ timeout: 10_000 });

      // Hit REAL backend Dry-Run Preview endpoint!
      const dryRunResPromise = page.waitForResponse(
        (r) => r.url().includes('action=weekly-supplier-report') && r.request().method() === 'POST',
        { timeout: 30_000 }
      );
      await page.getByTestId('preview-weekly-supplier-report-btn').click();
      const dryRunRes = await dryRunResPromise;
      expect(dryRunRes.status()).toBe(200);
      const dryRunJson = await dryRunRes.json();
      expect(dryRunJson.success).toBe(true);
      expect(dryRunJson.dryRun).toBe(true);
      expect(dryRunJson.mode).toBe('TEST');

      const previewPanel = page.getByTestId('weekly-supplier-report-preview-panel');
      await expect(previewPanel).toBeVisible({ timeout: 15_000 });
      if (Array.isArray(dryRunJson.suppliers) && dryRunJson.suppliers.length > 0) {
        const firstSup = dryRunJson.suppliers[0];
        // Verify iframe preview renders cleanly & external suppression obeyed when external emails exist
        await expect(previewPanel.locator('iframe')).toBeVisible();
        if (firstSup.externalSuppressed) {
          expect(firstSup.previewHtml).toContain('Intended External Recipients');
          await expect(previewPanel).toContainText(/External Supplier Emails Suppressed/i);
        }
      }

      // Now test "Send Test Consolidated Report Now" button with route interception (verifying safe Test Mode payload + UI dispatch summary without spamming real SMTP)
      const sendPayloads = [];
      await page.route('**/api/send-email?action=weekly-supplier-report**', async (route) => {
        if (route.request().method() === 'POST') {
          const body = route.request().postDataJSON();
          sendPayloads.push(body);
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              dryRun: false,
              mode: 'TEST',
              emailsSent: 1,
              suppliersCount: 1,
              dateWindow: dryRunJson.dateWindow || { periodLabel: 'Past 7 Days' },
              suppliers: [
                {
                  supplierName: 'QA Test Vendor',
                  totalRmas: 3,
                  pendingPickupCount: 1,
                  completedResolvedCount: 1,
                  autoScrappedHeldCount: 1,
                  deliveredTo: ['mgan@pingconmarketing.com'],
                  deliveredCc: [],
                  externalSuppressed: true,
                  suppressedExternalRecipients: ['vendor@external-test.com'],
                  suppressionReasons: ['Global External Supplier Emails is OFF'],
                  attachmentFilename: 'TEST_Weekly_RMA_QA_Test_Vendor.xlsx',
                  subject: '[TEST] Weekly Consolidated RMA Report — QA Test Vendor',
                  previewHtml: '<div><h3>Intended External Recipients (Not Sent — External Supplier Emails Disabled)</h3><p>vendor@external-test.com</p></div>'
                }
              ]
            })
          });
        }
        return route.fallback();
      });

      await page.getByTestId('send-test-weekly-supplier-report-btn').click();
      await expect.poll(() => sendPayloads.length, { timeout: 10_000 }).toBe(1);
      expect(sendPayloads[0].isTestMode).toBe(true);
      expect(sendPayloads[0].dryRun).toBe(false);
      await expect(page.getByTestId('weekly-supplier-report-feedback')).toContainText(/Dispatched 1 consolidated supplier report/i);
      await expect(previewPanel).toContainText('TEST_Weekly_RMA_QA_Test_Vendor.xlsx');
      await expect(previewPanel).toContainText('External Supplier Emails Suppressed');
      await expect(previewPanel).toContainText('Waiting Pickup (1)');
      await expect(previewPanel).toContainText('Completed/Resolved (1)');
      await expect(previewPanel).toContainText('Past 10-Day Held (1)');
    } finally {
      await setAdminTestMode(page, false).catch(() => {});
    }

    assertZeroSupabaseEgress();
    guards.assertClean('Batch 2026-12-12B External Email Controls & Weekly Supplier Report');
  });
});
