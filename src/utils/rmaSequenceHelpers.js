const RMA_SUFFIX_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates an unambiguous 5-character alphanumeric suffix (excludes 0/O/1/I).
 */
export function generateRmaRandomSuffix(length = 5) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += RMA_SUFFIX_CHARS.charAt(Math.floor(Math.random() * RMA_SUFFIX_CHARS.length));
  }
  return out;
}

/**
 * Formats an authoritative sequence integer into the standardized RMA identifier:
 * - Live Mode: RMA-YYYY-NNNNN-XXXXX
 * - Test Mode: RMA-TEST-YYYY-NNNNN-XXXXX
 */
export function formatRmaNumberFromSeq(
  seq,
  { year = new Date().getFullYear(), isTestMode = false, randomSuffix = null } = {}
) {
  const numSeq = Math.max(1, parseInt(seq, 10) || 1);
  const seqStr = String(numSeq).padStart(5, '0');
  const suffix = randomSuffix ? String(randomSuffix).trim().toUpperCase() : generateRmaRandomSuffix(5);
  const isTest = Boolean(isTestMode === true || isTestMode === 'true');
  return isTest
    ? `RMA-TEST-${year}-${seqStr}-${suffix}`
    : `RMA-${year}-${seqStr}-${suffix}`;
}

/**
 * Extracts a positive integer sequence value from a Supabase RPC scalar response.
 * Returns null if the RPC result is missing, invalid, or non-positive.
 */
export function parsePositiveSequence(rpcData) {
  if (typeof rpcData === 'number' && Number.isInteger(rpcData) && rpcData > 0) {
    return rpcData;
  }
  if (typeof rpcData === 'string' && /^\d+$/.test(rpcData.trim())) {
    const parsed = parseInt(rpcData.trim(), 10);
    return parsed > 0 ? parsed : null;
  }
  if (Array.isArray(rpcData) && rpcData.length > 0) {
    return parsePositiveSequence(rpcData[0]);
  }
  if (rpcData && typeof rpcData === 'object') {
    const candidate = rpcData.get_next_rma_sequence ?? rpcData.last_seq ?? rpcData.seq ?? rpcData.next_seq;
    if (candidate !== undefined) {
      return parsePositiveSequence(candidate);
    }
  }
  return null;
}
