import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

function readText(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf-8');
}

function listApiFunctions(dir, base = dir) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (rel === '_lib' || rel.startsWith('_lib/')) continue;
      out = out.concat(listApiFunctions(full, base));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.ts')) {
      out.push(rel);
    }
  }
  return out;
}

test('Vercel Hobby guardrails: <= 12 serverless functions in api/ and <= 2 crons in vercel.json', () => {
  const apiFuncs = listApiFunctions(path.join(rootDir, 'api'));
  assert.ok(apiFuncs.length <= 12, `Expected <= 12 Vercel functions in api/, found ${apiFuncs.length}: ${apiFuncs.join(', ')}`);

  const vercelJson = JSON.parse(readText('vercel.json'));
  const crons = Array.isArray(vercelJson.crons) ? vercelJson.crons : [];
  assert.ok(crons.length <= 2, `Expected <= 2 Vercel crons in vercel.json, found ${crons.length}`);
});

test('Archive & Trash Bin has zero window.confirm dialogs and uses DeleteConfirmationModal', () => {
  const archiveTabSrc = readText('src/components/ArchiveAndTrashTab.jsx');
  assert.equal(archiveTabSrc.includes('window.confirm'), false, 'ArchiveAndTrashTab.jsx must not call window.confirm');
  assert.ok(archiveTabSrc.includes('data-testid="archive-empty-trash-btn"'), 'Empty Trash button should expose data-testid');
  assert.ok(archiveTabSrc.includes('trash-delete-forever-btn-'), 'Single Delete Forever button should expose data-testid');

  const appSrc = readText('src/App.jsx');
  const emptyTrashStart = appSrc.indexOf('const handleEmptyTrash');
  const emptyTrashEnd = appSrc.indexOf('const requestBulkDeleteProducts', emptyTrashStart);
  assert.ok(emptyTrashStart > 0 && emptyTrashEnd > emptyTrashStart, 'Could not locate handleEmptyTrash in App.jsx');
  const emptyTrashBlock = appSrc.slice(emptyTrashStart, emptyTrashEnd);
  assert.equal(emptyTrashBlock.includes('window.confirm'), false, 'handleEmptyTrash must not call window.confirm');
  assert.ok(emptyTrashBlock.includes("type: 'empty_trash'"), 'handleEmptyTrash must open DeleteConfirmationModal with type empty_trash');
  assert.ok(emptyTrashBlock.includes('isPermanent: true'), 'handleEmptyTrash must mark modal as isPermanent');

  const confirmStart = appSrc.indexOf("else if (deleteModalState.type === 'empty_trash')");
  const confirmEnd = appSrc.indexOf("else if (deleteModalState.type === 'clear_sandbox')", confirmStart);
  assert.ok(confirmStart > 0 && confirmEnd > confirmStart, 'Could not locate empty_trash branch in handleConfirmDelete');
  const confirmBlock = appSrc.slice(confirmStart, confirmEnd);
  assert.ok(confirmBlock.includes('catalogService.deleteMultipleReports(items)'), 'empty_trash must use catalogService.deleteMultipleReports');
  assert.ok(confirmBlock.includes('mutationEpochRef.current += 1'), 'empty_trash must bump mutationEpochRef');
  assert.ok(confirmBlock.includes('failedCount'), 'empty_trash must check failedCount for honest toast reporting');
});

test('catalogService bulk purge uses chunked narrow queries, split-child unlink, and bulk autoPurgeExpiredTrash', () => {
  const svcSrc = readText('src/services/catalogService.js');

  const deleteReportStart = svcSrc.indexOf('async deleteReport(');
  const deleteReportEnd = svcSrc.indexOf('async deleteMultipleReports(', deleteReportStart);
  const deleteReportBlock = svcSrc.slice(deleteReportStart, deleteReportEnd);
  assert.ok(deleteReportBlock.includes("await query.select('id')"), 'deleteReport must select only id to avoid SELECT * egress');
  assert.equal(deleteReportBlock.includes('await query.select()'), false, 'deleteReport must not run bare .select()');

  const bulkStart = svcSrc.indexOf('async deleteMultipleReports(');
  const bulkEnd = svcSrc.indexOf('async getUniqueSuppliers(', bulkStart);
  const bulkBlock = svcSrc.slice(bulkStart, bulkEnd);
  assert.ok(bulkBlock.includes('enqueueLifecycleOp('), 'deleteMultipleReports must serialize via enqueueLifecycleOp');
  assert.ok(bulkBlock.includes('const DB_CHUNK_SIZE = 50;'), 'deleteMultipleReports must chunk DB queries in batches of 50');
  assert.ok(bulkBlock.includes(".update({ parent_rma_id: null })"), 'deleteMultipleReports must bulk unlink split children');
  assert.ok(bulkBlock.includes(".delete()\n            .in('id', idChunk)\n            .select('id')"), 'deleteMultipleReports must bulk hard-delete with .select(id)');
  assert.ok(bulkBlock.includes('deletedCount'), 'deleteMultipleReports must return deletedCount');
  assert.ok(bulkBlock.includes('failedCount'), 'deleteMultipleReports must return failedCount');
  assert.ok(bulkBlock.includes('failedItems'), 'deleteMultipleReports must return failedItems');

  const autoPurgeStart = svcSrc.indexOf('async autoPurgeExpiredTrash(');
  const autoPurgeEnd = svcSrc.indexOf('async _resolveLatestRmaParentRow(', autoPurgeStart);
  const autoPurgeBlock = svcSrc.slice(autoPurgeStart, autoPurgeEnd);
  assert.ok(autoPurgeBlock.includes('await this.deleteMultipleReports(expired)'), 'autoPurgeExpiredTrash must delegate to deleteMultipleReports');
  assert.equal(autoPurgeBlock.includes('permanentlyDeleteReport'), false, 'autoPurgeExpiredTrash must not loop permanentlyDeleteReport');
});

test('DeleteConfirmationModal supports scopeBadge, custom labels, and blocks dismissal while isDeleting', () => {
  const modalSrc = readText('src/components/DeleteConfirmationModal.jsx');
  assert.ok(modalSrc.includes('scopeBadge = null'), 'DeleteConfirmationModal should accept scopeBadge prop');
  assert.ok(modalSrc.includes('data-testid="delete-confirmation-scope-badge"'), 'DeleteConfirmationModal should render scope badge testid');
  assert.ok(modalSrc.includes('if (!isDeleting && onClose) onClose()'), 'DeleteConfirmationModal must block dismissal while isDeleting');
  assert.ok(modalSrc.includes('confirmLabel'), 'DeleteConfirmationModal should accept confirmLabel');
  assert.ok(modalSrc.includes('deletingLabel'), 'DeleteConfirmationModal should accept deletingLabel');
});
