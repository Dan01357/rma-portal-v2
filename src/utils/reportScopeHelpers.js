import { isArchivedRecord, isTestRecord, isTrashedRecord } from './rmaHelpers.js';

/**
 * Validates that a Public Portal reporter contact value is a properly formatted email address
 * (strictly rejecting phone numbers or plain non-email strings).
 */
export function isValidReporterEmail(value) {
  const clean = String(value || '').trim();
  if (!clean) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/**
 * Classifies an RMA report into one of three disjoint operational lifecycle buckets:
 * - 'archive_trash' : soft-trashed (30-day bin) or archived (Enterprise Vault)
 * - 'test_active'   : active Test Mode Sandbox record
 * - 'live_active'   : active Live Production record
 */
export function classifyReportScope(report) {
  if (!report) return 'live_active';
  if (isTrashedRecord(report) || isArchivedRecord(report)) return 'archive_trash';
  if (isTestRecord(report)) return 'test_active';
  return 'live_active';
}

/**
 * Applies NULL-safe PostgREST scope filters onto a Supabase `rma_reports` query builder
 * so Live Active, Test Mode Sandbox, and Archive/Trash queries never evict each other
 * from bounded result windows.
 */
export function applyReportScopeFilters(query, scope = 'all') {
  if (!query) return query;
  let q = query.not('status', 'eq', 'deleted');

  if (scope === 'live_active') {
    q = q
      .filter('ai_document_metadata->>is_trashed', 'isdistinct', 'true')
      .filter('ai_document_metadata->>is_archived', 'isdistinct', 'true')
      .filter('ai_document_metadata->>is_test', 'isdistinct', 'true')
      .filter('ai_document_metadata->>test_mode', 'isdistinct', 'true')
      .or('rma_number.is.null,rma_number.not.ilike.RMA-TEST-%')
      .or('notes.is.null,notes.not.ilike.%[TEST_MODE]%')
      .or('notes.is.null,notes.not.ilike.%[TRASHED]%')
      .or('notes.is.null,notes.not.ilike.%[ARCHIVED]%');
  } else if (scope === 'test_active') {
    q = q
      .filter('ai_document_metadata->>is_trashed', 'isdistinct', 'true')
      .filter('ai_document_metadata->>is_archived', 'isdistinct', 'true')
      .or('notes.is.null,notes.not.ilike.%[TRASHED]%')
      .or('notes.is.null,notes.not.ilike.%[ARCHIVED]%')
      .or('rma_number.ilike.RMA-TEST-%,ai_document_metadata->>is_test.eq.true,ai_document_metadata->>test_mode.eq.true,notes.ilike.%[TEST_MODE]%');
  } else if (scope === 'archive_trash') {
    q = q.or('ai_document_metadata->>is_trashed.eq.true,ai_document_metadata->>is_archived.eq.true,notes.ilike.%[TRASHED]%,notes.ilike.%[ARCHIVED]%');
  }

  return q;
}

function getReportDedupKey(row) {
  if (!row) return '';
  if (row.id !== undefined && row.id !== null && String(row.id).trim() !== '') {
    return `id:${String(row.id).trim()}`;
  }
  const rmaNum = String(row.rma_number || row.rmaNumber || '').trim().toUpperCase();
  return rmaNum ? `rma:${rmaNum}` : '';
}

function getCreatedAtMs(row) {
  const ms = Date.parse(String(row?.created_at || ''));
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Merges a scoped fetch result into the existing in-memory `recentReportsList` without
 * disturbing rows belonging to other lifecycle scopes.
 */
export function mergeScopedReports(prevReports = [], incomingReports = [], scope = 'all') {
  const prev = Array.isArray(prevReports) ? prevReports : [];
  const incomingRaw = Array.isArray(incomingReports) ? incomingReports : [];

  const incoming = scope === 'all'
    ? incomingRaw
    : incomingRaw.filter((r) => classifyReportScope(r) === scope);

  if (scope === 'all') {
    const byKey = new Map();
    for (const r of incoming) {
      const k = getReportDedupKey(r);
      if (k) byKey.set(k, r);
    }
    return Array.from(byKey.values()).sort((a, b) => getCreatedAtMs(b) - getCreatedAtMs(a));
  }

  const incomingIds = new Set();
  const incomingRmas = new Set();
  for (const r of incoming) {
    if (r?.id !== undefined && r?.id !== null) incomingIds.add(String(r.id));
    const rma = String(r?.rma_number || r?.rmaNumber || '').trim().toUpperCase();
    if (rma) incomingRmas.add(rma);
  }

  const retainedOtherScopes = prev.filter((r) => {
    if (!r) return false;
    if (classifyReportScope(r) === scope) return false;
    if (r.id !== undefined && r.id !== null && incomingIds.has(String(r.id))) return false;
    const rma = String(r.rma_number || r.rmaNumber || '').trim().toUpperCase();
    if (rma && incomingRmas.has(rma)) return false;
    return true;
  });

  const merged = new Map();
  for (const r of [...incoming, ...retainedOtherScopes]) {
    const k = getReportDedupKey(r);
    if (k && !merged.has(k)) {
      merged.set(k, r);
    }
  }

  return Array.from(merged.values()).sort((a, b) => getCreatedAtMs(b) - getCreatedAtMs(a));
}
