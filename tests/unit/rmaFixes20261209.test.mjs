import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveReportPartyAndEmails,
  buildFollowUpEmailContent
} from '../../src/utils/followUpWorkflow.js';
import { handleDailyFollowUp } from '../../api/_lib/dailyFollowUpHandler.js';
import { inlineCidEmailImages } from '../../api/_lib/emailCidImages.js';
import { resolveExportSupplier } from '../../src/utils/exportCsv.js';
import { buildRmaMatrixXlsxBytes } from '../../src/utils/exportMatrixXlsx.js';
import { buildRmaDailySummaryDataset } from '../../src/utils/exportSummaryXlsx.js';
import { buildRmaAuditMatrixXlsxBytes } from '../../src/utils/exportAuditMatrixXlsx.js';

const MOCK_CATALOG = [
  {
    barcode: '4800024551234',
    code: 'SS1235P',
    name: "UFC Swak'to Pack",
    supplier_name: 'Suy Sing Commercial Corp',
    price: 100,
    price_with_vat: 112
  },
  {
    barcode: '4800024559999',
    code: 'DM900P',
    name: 'Del Monte Pasta 900g',
    supplier_name: 'Marina Sales Inc',
    price: 80,
    price_with_vat: 89.6
  }
];

const MOCK_DIRECTORY = [
  {
    supplier_name: 'Suy Sing Commercial Corp',
    email_to: 's9_sales@suysing.com',
    email_cc: 'billing@suysing.com'
  },
  {
    supplier_name: 'Marina Sales Inc',
    email_to: 'claims@marinasales.com',
    email_cc: ''
  }
];

test('Case 1: Pending Assignment RMA NEVER falls back to catalog supplier or directory email', () => {
  const report = {
    id: 201,
    rma_number: 'RMA-2026-00201-79X9A',
    rma_type: 'supplier_outbound',
    barcode: '4800024551234',
    name: "SS1235P UFC Swak'to Pack",
    supplier_name: 'Pending Assignment',
    quantity: 2,
    photos: ['https://lh3.googleusercontent.com/d/FILE_PHOTO_1'],
    created_at: '2026-12-09T01:00:00.000Z',
    ai_document_metadata: {
      follow_up: {
        enabled: true,
        started_at: '2026-12-09T01:00:00.000Z',
        // Even if stale email existed in metadata while unassigned, must be ignored
        supplier_email_to: 'stale@suysing.com'
      }
    }
  };

  const party = resolveReportPartyAndEmails(report, MOCK_CATALOG, { directory: MOCK_DIRECTORY });
  assert.equal(party.hasValidSupplier, false);
  assert.equal(party.supplierName, 'Pending Assignment');
  assert.deepEqual(party.toEmails, []);
  assert.deepEqual(party.ccEmails, []);
});

test('Case 2: Explicit Supplier RTV name WITH Supplier Directory record resolves supplier & directory email', () => {
  const report = {
    id: 202,
    rma_number: 'RMA-2026-00202-ABCDE',
    rma_type: 'supplier_outbound',
    barcode: '4800024551234',
    name: "SS1235P UFC Swak'to Pack",
    supplier_name: 'Suy Sing Commercial Corp',
    quantity: 1,
    created_at: '2026-12-08T01:00:00.000Z'
  };

  const party = resolveReportPartyAndEmails(report, MOCK_CATALOG, { directory: MOCK_DIRECTORY });
  assert.equal(party.hasValidSupplier, true);
  assert.equal(party.supplierName, 'Suy Sing Commercial Corp');
  assert.deepEqual(party.toEmails, ['s9_sales@suysing.com']);
  assert.deepEqual(party.ccEmails, ['billing@suysing.com']);
});

test('Case 3: Explicit Supplier RTV name NOT in Supplier Directory keeps supplier name but stays internal-only (no email)', () => {
  const report = {
    id: 203,
    rma_number: 'RMA-2026-00203-FGHIJ',
    rma_type: 'supplier_outbound',
    barcode: '4800024551234',
    name: "SS1235P UFC Swak'to Pack",
    supplier_name: 'Brand New Unlisted Vendor Corp',
    quantity: 1,
    created_at: '2026-12-08T01:00:00.000Z'
  };

  const party = resolveReportPartyAndEmails(report, MOCK_CATALOG, { directory: MOCK_DIRECTORY });
  assert.equal(party.hasValidSupplier, true);
  assert.equal(party.supplierName, 'Brand New Unlisted Vendor Corp');
  assert.deepEqual(party.toEmails, []);
  assert.deepEqual(party.ccEmails, []);
});

function createMockSupabase({ settingsRows = [], reportRows = [], productRows = [] } = {}) {
  const updatedRows = [];
  const makeQuery = (table) => {
    const rows = table === 'rma_settings'
      ? settingsRows
      : table === 'products'
        ? productRows
        : reportRows;
    const api = {
      select() { return api; },
      in() { return Promise.resolve({ data: rows, error: null }); },
      ilike() { return Promise.resolve({ data: rows, error: null }); },
      order() { return Promise.resolve({ data: rows, error: null }); },
      update(payload) {
        return {
          eq(_col, id) {
            return {
              select() {
                updatedRows.push({ id, payload });
                return Promise.resolve({ data: [{ id, ...payload }], error: null });
              }
            };
          }
        };
      },
      upsert() {
        return Promise.resolve({ data: null, error: null });
      }
    };
    return api;
  };
  return {
    from(table) { return makeQuery(table); },
    _updatedRows: updatedRows
  };
}

function createMockRes() {
  const out = { statusCode: 200, body: null, headers: {} };
  return {
    setHeader(k, v) { out.headers[k] = v; },
    status(code) { out.statusCode = code; return this; },
    json(payload) { out.body = payload; return out; },
    _out: out
  };
}

test('handleDailyFollowUp: Pending Assignment RMA stays internal-only (NEVER emails Suy Sing) & embeds proof photo', async () => {
  const now = new Date('2026-12-09T03:00:00.000Z'); // 11:00 AM PHT
  const sentEmails = [];
  const report = {
    id: 201,
    rma_number: 'RMA-2026-00201-79X9A',
    rma_type: 'supplier_outbound',
    barcode: '4800024551234',
    code: 'SS1235P',
    name: "SS1235P UFC Swak'to Pack",
    supplier_name: 'Pending Assignment',
    quantity: 1,
    status: 'pending',
    photos: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='],
    created_at: '2026-12-08T02:00:00.000Z', // Day 1 (yesterday)
    ai_document_metadata: {
      media_upload_pending: false,
      follow_up: { enabled: true, started_at: '2026-12-08T02:00:00.000Z' }
    }
  };

  const mockDb = createMockSupabase({
    settingsRows: [
      { key: 'supplier_directory', value: MOCK_DIRECTORY },
      { key: 'email_recipients', value: { toList: ['internal-ops@pingconmarketing.com'], baseCcList: [] } }
    ],
    reportRows: [report],
    productRows: MOCK_CATALOG
  });

  const res = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: { operation: 'run_all' } },
    res,
    { operation: 'run_all' },
    {
      supabaseClient: mockDb,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa-test' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'finance@pingconmarketing.com',
        transporter: {
          async sendMail(msg) {
            sentEmails.push(msg);
            return { messageId: 'msg-1' };
          }
        }
      }),
      now
    }
  );

  assert.equal(res._out.statusCode, 200);
  assert.equal(sentEmails.length, 1);
  const mail = sentEmails[0];
  assert.equal(mail.to, 'internal-ops@pingconmarketing.com');
  assert.ok(!String(mail.to).includes('suysing.com'), 'Must NEVER email external supplier for Pending Assignment RMA');
  assert.ok(!String(mail.cc || '').includes('suysing.com'), 'Must NEVER CC external supplier for Pending Assignment RMA');
  assert.ok(!mail.html.includes('Suy Sing Commercial Corp'), 'Email body must NOT leak catalog supplier name');
  assert.ok(mail.html.includes('Pending Assignment'), 'Email body must display Pending Assignment');
  assert.ok(mail.html.includes('cid:rma_photo_1@pingcon.local'), 'Proof photo must be CID-inlined in email HTML');
  assert.ok(mail.attachments.some((a) => a.cid === 'rma_photo_1@pingcon.local'), 'Proof photo CID attachment must exist');
});

test('handleDailyFollowUp: Skips RMA with media_upload_pending=true or fresh (<3 min) with empty photos', async () => {
  const now = new Date('2026-12-09T02:48:30.000Z');
  const sentEmails = [];
  const reportPendingFlag = {
    id: 301,
    rma_number: 'RMA-2026-00301-AAAAA',
    rma_type: 'supplier_outbound',
    barcode: '4800024551234',
    name: 'Pending Upload Item',
    supplier_name: 'Pending Assignment',
    quantity: 1,
    status: 'pending',
    photos: [],
    created_at: '2026-12-09T02:44:00.000Z', // 4.5 min old, still flagged pending
    ai_document_metadata: {
      media_upload_pending: true,
      follow_up: { enabled: true, started_at: '2026-12-09T02:44:00.000Z' }
    }
  };
  const reportFreshEmpty = {
    id: 302,
    rma_number: 'RMA-2026-00302-BBBBB',
    rma_type: 'supplier_outbound',
    barcode: '4800024559999',
    name: 'Fresh Empty Photo Item',
    supplier_name: 'Pending Assignment',
    quantity: 1,
    status: 'pending',
    photos: [],
    created_at: '2026-12-09T02:47:30.000Z', // 1 min old, no flag
    ai_document_metadata: {
      follow_up: { enabled: true, started_at: '2026-12-09T02:47:30.000Z' }
    }
  };

  const mockDb = createMockSupabase({
    settingsRows: [
      { key: 'email_recipients', value: { toList: ['internal-ops@pingconmarketing.com'], baseCcList: [] } }
    ],
    reportRows: [reportPendingFlag, reportFreshEmpty],
    productRows: MOCK_CATALOG
  });

  const res = createMockRes();
  await handleDailyFollowUp(
    { method: 'POST', query: {}, body: { operation: 'run_all' } },
    res,
    { operation: 'run_all' },
    {
      supabaseClient: mockDb,
      authorizeCronOrAdmin: async () => ({ authorized: true, callerType: 'admin', actor: 'qa-test' }),
      createSmtpTransport: () => ({
        configured: true,
        smtpUser: 'finance@pingconmarketing.com',
        transporter: { async sendMail(msg) { sentEmails.push(msg); return { messageId: 'x' }; } }
      }),
      now
    }
  );

  assert.equal(sentEmails.length, 0, 'Must not dispatch 0-photo follow-up while media upload is pending/fresh');
  assert.equal(res._out.body.skippedItems.length, 2);
  assert.equal(res._out.body.skippedItems[0].reason, 'MEDIA_UPLOAD_PENDING');
  assert.equal(res._out.body.skippedItems[1].reason, 'WAITING_FOR_MEDIA_SYNC');
});

test('inlineCidEmailImages: falls back to Google Drive thumbnail on HTML interstitial, and clickable link when all fetches fail', async () => {
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const html = `
    <img src="https://lh3.googleusercontent.com/d/GOOD_FILE_ID" alt="Photo 1" />
    <img src="https://example.com/broken-image.jpg" alt="Photo 2" />
  `;

  const mockFetch = async (url) => {
    if (url === 'https://lh3.googleusercontent.com/d/GOOD_FILE_ID') {
      // Simulate Google Drive returning an HTML interstitial page
      return {
        ok: true,
        headers: { get: () => 'text/html; charset=utf-8' },
        arrayBuffer: async () => Buffer.from('<html>Interstitial</html>')
      };
    }
    if (url === 'https://drive.google.com/thumbnail?id=GOOD_FILE_ID&sz=w1200') {
      return {
        ok: true,
        headers: { get: () => 'image/png' },
        arrayBuffer: async () => pngBytes
      };
    }
    return { ok: false, status: 404, headers: { get: () => 'text/plain' }, arrayBuffer: async () => Buffer.alloc(0) };
  };

  const out = await inlineCidEmailImages({ html, attachments: [], fetchFn: mockFetch });
  assert.equal(out.inlinedCount, 1);
  assert.ok(out.html.includes('src="cid:rma_photo_1@pingcon.local"'), 'Google Drive thumbnail fallback should be CID-inlined');
  assert.ok(out.html.includes('href="https://example.com/broken-image.jpg"'), 'Unfetchable image should degrade to clickable fallback link');
  assert.ok(out.html.includes('View Proof Photo'));
});

test('Exports (CSV, Matrix, Summary, AuditMatrix) preserve Pending Assignment without leaking catalog supplier', () => {
  const unassignedReport = {
    id: 200,
    rma_number: 'RMA-2026-00200-D3H5R',
    rma_type: 'supplier_outbound',
    barcode: '4800024559999',
    code: 'DM900P',
    name: 'Del Monte Pasta 900g',
    supplier_name: 'Pending Assignment',
    quantity: 3,
    status: 'pending',
    created_at: '2026-12-09T02:00:00.000Z'
  };

  assert.equal(resolveExportSupplier(unassignedReport, MOCK_CATALOG), 'Pending Assignment');

  const matrix = buildRmaMatrixXlsxBytes({
    reports: [unassignedReport],
    catalogProducts: MOCK_CATALOG,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    includeAllRecords: true
  });
  const matrixRow = matrix.dataset.rows[0];
  assert.equal(matrixRow.supplierName ?? matrixRow.supplier, 'Pending Assignment');

  const summary = buildRmaDailySummaryDataset({
    reports: [unassignedReport],
    catalogProducts: MOCK_CATALOG,
    dateYmd: '2026-12-09'
  });
  const summaryRow = summary.rows[0];
  assert.equal(summaryRow.supplierName ?? summaryRow.supplier, 'Pending Assignment');

  const audit = buildRmaAuditMatrixXlsxBytes({
    reports: [unassignedReport],
    catalogProducts: MOCK_CATALOG,
    startDate: '2026-12-01',
    endDate: '2026-12-31'
  });
  const auditRow = audit.dataset.rows[0];
  assert.equal(auditRow.supplierName ?? auditRow.supplier, 'Pending Assignment');
});
