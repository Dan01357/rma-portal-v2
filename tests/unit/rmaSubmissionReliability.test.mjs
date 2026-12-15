import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  fetchWithTimeout,
  withTimeout,
  isTransientNetworkError,
  retryWithBackoff
} from '../../src/utils/networkRetry.js';

const ROOT = process.cwd();

test('networkRetry: fetchWithTimeout aborts hung fetch cleanly with isTimeout=true', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (_url, opts) =>
    new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener('abort', () => {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      });
    });

  try {
    await assert.rejects(
      () => fetchWithTimeout('https://example.test/hung', {}, 40, 'Hung upload'),
      (err) => err?.isTimeout === true && err?.retryable === true && /timed out/i.test(err.message)
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('networkRetry: withTimeout rejects cleanly when inner promise hangs', async () => {
  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 30, 'Slow query'),
    (err) => err?.isTimeout === true && /Slow query timed out/i.test(err.message)
  );
});

test('networkRetry: retryWithBackoff retries transient 503/network errors and stops on 400', async () => {
  let attempts = 0;
  const okVal = await retryWithBackoff(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new TypeError('Failed to fetch');
      }
      return 'recovered';
    },
    { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 30 }
  );
  assert.equal(okVal, 'recovered');
  assert.equal(attempts, 3);

  let badReqAttempts = 0;
  await assert.rejects(
    () =>
      retryWithBackoff(
        async () => {
          badReqAttempts += 1;
          const err = new Error('Bad Request');
          err.status = 400;
          throw err;
        },
        { maxAttempts: 3, baseDelayMs: 10 }
      ),
    /Bad Request/
  );
  assert.equal(badReqAttempts, 1);
  assert.equal(isTransientNetworkError({ status: 400 }), false);
  assert.equal(isTransientNetworkError({ status: 403 }), false);
  assert.equal(isTransientNetworkError({ status: 429 }), true);
  assert.equal(isTransientNetworkError({ status: 503 }), true);
  assert.equal(isTransientNetworkError(new TypeError('Failed to fetch')), true);
});

test('App.jsx: zero base64 fallback in uploadAndSyncSubmissionMedia, two-lane fast DB save, synchronous ref mutations, and online auto-resume', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
  assert.equal(appSrc.includes('compressFallbackBase64'), false, 'Base64 fallback must be removed from App.jsx');
  assert.equal(appSrc.includes('const runFastLaneDbSave = async'), true, 'Fast-lane DB save worker must exist');
  assert.equal(appSrc.includes('const mutateBgSyncJobs ='), true, 'Synchronous bgSyncJobsRef mutation helper must exist');
  assert.equal(appSrc.includes("window.addEventListener('online'"), true, 'Window online auto-resume listener must exist');
  assert.equal(appSrc.includes('verifiedInDb'), true, 'photosSynced must require DB verification');
});

test('catalogService.js & api/upload-photo.js: idempotent rma_number lookup and strict base64 rejection in syncReportMedia', () => {
  const catalogSrc = fs.readFileSync(path.join(ROOT, 'src/services/catalogService.js'), 'utf8');
  const uploadApiSrc = fs.readFileSync(path.join(ROOT, 'api/upload-photo.js'), 'utf8');

  assert.equal(catalogSrc.includes('_findExistingReportByRmaNumber'), true, 'Idempotent lookup helper must exist');
  assert.equal(catalogSrc.includes("code === '23505'"), true, 'Unique constraint 23505 conflict handling must exist');
  assert.equal(
    catalogSrc.includes('Refusing to sync report photos: no valid remote photo URLs provided'),
    true,
    'syncReportMedia must reject base64-only input instead of writing photos: []'
  );
  assert.equal(
    uploadApiSrc.includes('Only remote photo URLs can be synced to database'),
    true,
    'Server sync_report_photos fallback must also reject base64-only photo lists'
  );
});

test('notificationService.js: _extractSafeReportPhotos strictly rejects data:image/ base64 URLs and sendRMANotification uses bounded timeouts + retry', () => {
  const notifSrc = fs.readFileSync(path.join(ROOT, 'src/services/notificationService.js'), 'utf8');
  assert.equal(
    notifSrc.includes('const isValidPhotoSrc = (s) => /^https?:\\/\\//i.test'),
    true,
    '_extractSafeReportPhotos must only accept remote https?:// URLs'
  );
  assert.equal(notifSrc.includes("'Editor invite generation'"), true, 'createInvite must be timeout-bounded');
  assert.equal(notifSrc.includes("'RMA alert email dispatch'"), true, 'send-email fetch must be timeout-bounded');
});
