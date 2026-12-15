/**
 * Shared network resilience helpers for RMA submission, photo uploads,
 * database media sync, and notification dispatch.
 *
 * Guarantees bounded AbortController timeouts, deterministic transient-error
 * detection, and jittered exponential backoff so hung sockets never freeze
 * warehouse background sync queues.
 */

export function createTimeoutError(label = 'Request', timeoutMs = 20000) {
  const secs = Math.max(1, Math.round(timeoutMs / 1000));
  const err = new Error(`${label} timed out after ${secs}s`);
  err.name = 'TimeoutError';
  err.code = 'TIMEOUT';
  err.isTimeout = true;
  err.retryable = true;
  return err;
}

/**
 * Fetch wrapper with a strict AbortController timeout.
 * Chains any caller-supplied `options.signal` safely.
 */
export async function fetchWithTimeout(url, options = {}, timeoutMs = 20000, label = 'Network request') {
  const controller = new AbortController();
  const externalSignal = options?.signal;
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(createTimeoutError(label, timeoutMs));
  }, timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw createTimeoutError(label, timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Race any Promise (e.g. Supabase SDK query, inviteService.createInvite,
 * supplierDirectoryService.loadDirectory) against a strict timeout.
 */
export async function withTimeout(promiseOrFactory, timeoutMs = 15000, label = 'Operation') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(createTimeoutError(label, timeoutMs)), timeoutMs);
  });
  try {
    const target = typeof promiseOrFactory === 'function' ? promiseOrFactory() : promiseOrFactory;
    return await Promise.race([target, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Classify whether an error or HTTP status is a transient network/server blip
 * that should be retried automatically with backoff.
 */
export function isTransientNetworkError(err, statusCode = null) {
  const status = Number(statusCode ?? err?.status ?? err?.statusCode ?? 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }
  if (status === 408 || status === 429 || (status >= 500 && status < 600)) {
    return true;
  }
  if (!err) return false;
  if (err.isTimeout || err.retryable === true || err.name === 'TimeoutError' || err.name === 'AbortError') {
    return true;
  }
  const msg = String(err?.message || err || '').toLowerCase();
  if (!msg) return false;
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('socket hang up') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway') ||
    msg.includes('gateway timeout') ||
    msg.includes('too many requests') ||
    msg.includes('connection terminated') ||
    msg.includes('fetch failed')
  );
}

/**
 * Retry an async operation with exponential backoff + light jitter.
 */
export async function retryWithBackoff(
  fn,
  {
    maxAttempts = 3,
    baseDelayMs = 800,
    maxDelayMs = 6000,
    shouldRetry = (err) => isTransientNetworkError(err),
    onRetry = null
  } = {}
) {
  let lastError = null;
  const total = Math.max(1, Number(maxAttempts) || 1);
  for (let attempt = 1; attempt <= total; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const canRetry = attempt < total && Boolean(shouldRetry(err, attempt));
      if (!canRetry) {
        throw err;
      }
      const rawDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const jitter = Math.round(rawDelay * (0.15 * Math.random()));
      const delayMs = rawDelay + jitter;
      if (typeof onRetry === 'function') {
        try {
          onRetry({ attempt, maxAttempts: total, delayMs, error: err });
        } catch {
          // ignore observer errors
        }
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
