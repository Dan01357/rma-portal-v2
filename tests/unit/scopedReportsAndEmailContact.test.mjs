import assert from 'node:assert/strict';
import {
  isValidReporterEmail,
  classifyReportScope,
  mergeScopedReports,
  applyReportScopeFilters
} from '../../src/utils/reportScopeHelpers.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Running Scoped Reports & Email-Only Contact Unit Tests...');

test('isValidReporterEmail accepts valid emails and rejects phone numbers / malformed strings', () => {
  assert.equal(isValidReporterEmail('warehouse@pingconmarketing.com'), true);
  assert.equal(isValidReporterEmail('  danilo.alvaro+rma@keysys.co.ph  '), true);
  assert.equal(isValidReporterEmail('09171234567'), false);
  assert.equal(isValidReporterEmail('+63 917 123 4567'), false);
  assert.equal(isValidReporterEmail('(02) 8123-4567'), false);
  assert.equal(isValidReporterEmail('not-an-email'), false);
  assert.equal(isValidReporterEmail('missing-domain@'), false);
  assert.equal(isValidReporterEmail('missing-tld@company'), false);
  assert.equal(isValidReporterEmail('spaces in@email.com'), false);
  assert.equal(isValidReporterEmail(''), false);
  assert.equal(isValidReporterEmail(null), false);
});

test('classifyReportScope partitions live_active, test_active, and archive_trash disjointly', () => {
  assert.equal(classifyReportScope({ id: 1, rma_number: 'RMA-2026-0001', rma_type: 'supplier_outbound' }), 'live_active');
  assert.equal(classifyReportScope({ id: 2, rma_number: 'RMA-TEST-0001', rma_type: 'supplier_outbound' }), 'test_active');
  assert.equal(classifyReportScope({ id: 3, rma_number: 'RMA-2026-0003', notes: '[TEST_MODE] Sandbox' }), 'test_active');
  assert.equal(classifyReportScope({ id: 4, rma_number: 'RMA-2026-0004', ai_document_metadata: { is_test: true } }), 'test_active');
  assert.equal(classifyReportScope({ id: 5, rma_number: 'RMA-2026-0005', ai_document_metadata: { is_trashed: true } }), 'archive_trash');
  assert.equal(classifyReportScope({ id: 6, rma_number: 'RMA-2026-0006', ai_document_metadata: { is_archived: true } }), 'archive_trash');
  // Trashed test record belongs in archive_trash, not test_active
  assert.equal(classifyReportScope({ id: 7, rma_number: 'RMA-TEST-0007', ai_document_metadata: { is_test: true, is_trashed: true } }), 'archive_trash');
});

test('mergeScopedReports replaces only the target scope and preserves other loaded scopes without eviction', () => {
  const live1 = { id: 1, rma_number: 'RMA-2026-0001', rma_type: 'supplier_outbound', created_at: '2026-12-10T01:00:00Z' };
  const live2 = { id: 2, rma_number: 'RMA-2026-0002', rma_type: 'supplier_outbound', created_at: '2026-12-11T01:00:00Z' };
  const test1 = { id: 101, rma_number: 'RMA-TEST-0101', rma_type: 'supplier_outbound', ai_document_metadata: { is_test: true }, created_at: '2026-12-15T01:00:00Z' };
  const arch1 = { id: 201, rma_number: 'RMA-2026-0201', ai_document_metadata: { is_archived: true }, created_at: '2026-12-12T01:00:00Z' };

  // Start with live1 + test1 + arch1 loaded
  const initial = [test1, arch1, live1];

  // Refreshing live_active with [live1, live2] must keep test1 and arch1 intact
  const afterLiveRefresh = mergeScopedReports(initial, [live2, live1], 'live_active');
  assert.equal(afterLiveRefresh.length, 4);
  assert.deepEqual(afterLiveRefresh.map((r) => r.id), [101, 201, 2, 1]);

  // Refreshing test_active with a new test row must NEVER evict live1, live2, or arch1
  const test2 = { id: 102, rma_number: 'RMA-TEST-0102', ai_document_metadata: { is_test: true }, created_at: '2026-12-16T01:00:00Z' };
  const afterTestRefresh = mergeScopedReports(afterLiveRefresh, [test2, test1], 'test_active');
  assert.equal(afterTestRefresh.length, 5);
  assert.equal(afterTestRefresh.filter((r) => classifyReportScope(r) === 'live_active').length, 2);
  assert.equal(afterTestRefresh.filter((r) => classifyReportScope(r) === 'test_active').length, 2);
  assert.equal(afterTestRefresh.filter((r) => classifyReportScope(r) === 'archive_trash').length, 1);

  // If live2 is moved to archive_trash and archive_trash refreshes, live2 is deduplicated cleanly
  const live2Archived = { ...live2, ai_document_metadata: { is_archived: true } };
  const afterArchiveRefresh = mergeScopedReports(afterTestRefresh, [live2Archived, arch1], 'archive_trash');
  assert.equal(afterArchiveRefresh.filter((r) => r.id === 2).length, 1);
  assert.equal(classifyReportScope(afterArchiveRefresh.find((r) => r.id === 2)), 'archive_trash');
});

test('applyReportScopeFilters builds NULL-safe PostgREST filters for every scope', () => {
  function createFakeQuery() {
    const calls = [];
    const q = {
      calls,
      not(col, op, val) { calls.push(['not', col, op, val]); return q; },
      filter(col, op, val) { calls.push(['filter', col, op, val]); return q; },
      or(expr) { calls.push(['or', expr]); return q; }
    };
    return q;
  }

  const liveQ = applyReportScopeFilters(createFakeQuery(), 'live_active');
  assert.ok(liveQ.calls.some(([m, c, o, v]) => m === 'not' && c === 'status' && o === 'eq' && v === 'deleted'));
  assert.ok(liveQ.calls.some(([m, c, o, v]) => m === 'filter' && c === 'ai_document_metadata->>is_trashed' && o === 'isdistinct' && v === 'true'));
  assert.ok(liveQ.calls.some(([m, c, o, v]) => m === 'filter' && c === 'ai_document_metadata->>is_archived' && o === 'isdistinct' && v === 'true'));
  assert.ok(liveQ.calls.some(([m, c, o, v]) => m === 'filter' && c === 'ai_document_metadata->>is_test' && o === 'isdistinct' && v === 'true'));
  assert.ok(liveQ.calls.some(([m, e]) => m === 'or' && e.includes('rma_number.not.ilike.RMA-TEST-%')));

  const testQ = applyReportScopeFilters(createFakeQuery(), 'test_active');
  assert.ok(testQ.calls.some(([m, c, o, v]) => m === 'filter' && c === 'ai_document_metadata->>is_trashed' && o === 'isdistinct' && v === 'true'));
  assert.ok(testQ.calls.some(([m, e]) => m === 'or' && e.includes('rma_number.ilike.RMA-TEST-%')));

  const archQ = applyReportScopeFilters(createFakeQuery(), 'archive_trash');
  assert.ok(archQ.calls.some(([m, e]) => m === 'or' && e.includes('ai_document_metadata->>is_trashed.eq.true') && e.includes('ai_document_metadata->>is_archived.eq.true')));
});

console.log(`All ${passed} Scoped Reports & Email Contact unit tests passed!`);
