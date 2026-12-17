/**
 * Shared Philippine Mobile Phone & Semaphore SMS Helpers (Frontend + Backend)
 *
 * Cost-control guarantees:
 * - Strictly targets Semaphore's cheapest Standard endpoint (POST https://api.semaphore.co/api/v4/messages)
 *   at 1 credit per <= 160-character GSM-7 SMS.
 * - Normalizes PH mobile numbers (09XXXXXXXXX, +639XXXXXXXXX, 639XXXXXXXXX, 9XXXXXXXXX) -> 09XXXXXXXXX.
 * - Sanitizes non-ASCII / Unicode punctuation (smart quotes, em-dashes, emojis) to plain GSM-7 ASCII
 *   so messages NEVER trigger UCS-2 70-character segmentation (which doubles credit consumption).
 */

export const SEMAPHORE_STANDARD_ENDPOINT = 'https://api.semaphore.co/api/v4/messages';
export const DEFAULT_SMS_SENDER_NAME = 'Pingcon';
export const MAX_SINGLE_SMS_CHARS = 160;

export const TEST_SANDBOX_PHONE_SETTINGS_KEY = 'test_sandbox_phone';
export const TEST_SANDBOX_PHONE_STORAGE_KEY = 'rma_portal_test_sandbox_phone';

/**
 * Normalizes a Philippine mobile number to canonical 11-digit `09XXXXXXXXX` format.
 * Accepts `09171234567`, `+639171234567`, `639171234567`, `9171234567`, with optional spaces/dashes/parens.
 * Returns `''` if the input is empty or not a valid PH mobile number.
 */
export function normalizePhMobileNumber(raw) {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  if (!str) return '';
  // Reject email addresses accidentally stored in legacy contact_phone fields
  if (str.includes('@')) return '';

  // Strip spaces, dashes, parentheses, dots
  const stripped = str.replace(/[\s\-().]/g, '');

  // Handle +639XXXXXXXXX or 639XXXXXXXXX
  if (/^\+?639\d{9}$/.test(stripped)) {
    return '0' + stripped.replace(/^\+?63/, '');
  }
  // Handle 09XXXXXXXXX
  if (/^09\d{9}$/.test(stripped)) {
    return stripped;
  }
  // Handle 9XXXXXXXXX (10-digit missing leading 0)
  if (/^9\d{9}$/.test(stripped)) {
    return '0' + stripped;
  }
  return '';
}

/**
 * Returns true if `raw` is a valid Philippine mobile number.
 */
export function isValidPhMobileNumber(raw) {
  return Boolean(normalizePhMobileNumber(raw));
}

/**
 * Formats a normalized PH mobile number for human-readable display (`0917-123-4567`).
 * Falls back to trimmed raw string if not a standard 11-digit PH mobile.
 */
export function formatPhMobileDisplay(raw) {
  const norm = normalizePhMobileNumber(raw);
  if (!norm) return String(raw || '').trim();
  return `${norm.slice(0, 4)}-${norm.slice(4, 7)}-${norm.slice(7)}`;
}

/**
 * Sanitizes text to plain GSM-7 ASCII (no emojis, smart quotes, or non-ASCII chars that trigger
 * UCS-2 70-char billing) and clamps strictly to `maxLen` (default 160 chars = 1 Semaphore credit).
 */
export function sanitizeGsm7SmsText(rawText, maxLen = MAX_SINGLE_SMS_CHARS) {
  let clean = String(rawText || '')
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    // Strip any remaining non-printable or non-ASCII characters (emojis, accents, etc.)
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const limit = Math.max(10, Number(maxLen) || MAX_SINGLE_SMS_CHARS);
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 3).trimEnd()}...`;
}

/**
 * Builds a concise, <= 160-character GSM-7 SMS message for ALL 7 supplier-facing and
 * 6 customer-facing RMA workflow events (plus test_ping & generic status_update).
 * Always prepends `[TEST] ` when `isTestMode` is true and guarantees `result.length <= 160`.
 */
export function buildRmaSmsTemplate(eventType, data = {}, { isTestMode = false } = {}) {
  const prefix = isTestMode ? '[TEST] ' : '';
  const rmaRef = String(data.rmaNumber || data.batchId || 'RMA').trim();
  const count = Number(data.itemCount || 0);
  const refLabel = count > 1 ? `${rmaRef} (+${count - 1} more)` : rmaRef;
  const driver = String(data.driverName || 'Pickup Team').trim();
  const plate = String(data.truckPlate || '').trim();
  const driverPart = plate ? `${driver} (${plate})` : driver;
  const qtySummary = String(data.qtySummary || '').trim();
  const claimRef = String(data.claimNumber || data.creditMemoNumber || '').trim();
  const partyName = String(data.partyName || data.supplierName || data.customerName || '').trim();
  const periodLabel = String(data.periodLabel || 'Weekly').trim();
  const totalRmas = Number(data.totalRmas || 0);
  const pendingCount = Number(data.pendingPickupCount ?? data.pendingCount ?? 0);
  const closeReason = String(data.closeReason || '').trim().slice(0, 40);
  const rejectReason = String(data.rejectionReason || '').trim().slice(0, 48);
  const inviteUrl = String(data.inviteUrl || '').trim();
  const statusLabel = String(data.statusLabel || 'Updated').trim();
  const actionNote = String(data.actionNote || '').trim();

  let body = '';
  switch (String(eventType || '').trim().toLowerCase()) {
    // --- 7 Supplier External Notification Types ---
    case 'weekly_supplier_report':
      body = `Pingcon RMA: Weekly summary (${periodLabel}) - ${totalRmas} RMA(s), ${pendingCount} pending pickup. Please coordinate with Pingcon RMA.`;
      break;
    case 'supplier_followup':
    case 'rma_status':
      body = `Pingcon RMA: ${refLabel}${qtySummary ? ` (${qtySummary})` : ''} ready for supplier pickup. Please schedule pickup within 10 days.`;
      break;
    case 'pickup_debit_claim':
      body = `Pingcon RMA: Pickup confirmed for ${refLabel}${claimRef ? ` (${claimRef})` : ''}. Debit Claim recorded. Thank you.`;
      break;
    case 'pickup_replacement':
      body = `Pingcon RMA: Exchange pickup confirmed for ${refLabel}${claimRef ? ` (${claimRef})` : ''}. Replacement recorded. Thank you.`;
      break;
    case 'followup_closed':
      body = `Pingcon RMA: ${refLabel} case closed${closeReason ? ` (${closeReason})` : ''}. Thank you for coordinating with Pingcon.`;
      break;
    case 'rma_auto_disposed':
    case 'auto_disposed':
    case 'auto_dispose':
      body = `Pingcon RMA: ${refLabel} unclaimed past 10-day window and auto-disposed per policy. Case closed.`;
      break;
    case 'supplier_invite':
      body = `Pingcon Supplier RTV Portal${partyName ? ` (${partyName.slice(0, 24)})` : ''}: ${inviteUrl || 'Portal access ready. Contact Pingcon RMA.'}`;
      break;

    // --- 6 Customer External Notification Types ---
    case 'customer_pickup_dispatch':
    case 'customer_pickup_dispatched':
      body = `Pingcon RMA: Pickup team ${driverPart} dispatched for ${refLabel}. Please prepare items for handover.`;
      break;
    case 'customer_warehouse_arrival':
    case 'customer_warehouse_arrived':
      body = `Pingcon RMA: ${refLabel} arrived at Pingcon warehouse${qtySummary ? ` (${qtySummary})` : ''}. We will update you on resolution.`;
      break;
    case 'customer_credit_memo':
      body = `Pingcon RMA: Credit Memo issued for ${refLabel}${claimRef ? ` (${claimRef})` : ''}. Case resolved. Thank you.`;
      break;
    case 'customer_replacement':
      body = `Pingcon RMA: Replacement dispatched for ${refLabel}${claimRef ? ` (${claimRef})` : ''}. Case resolved. Thank you.`;
      break;
    case 'customer_claim_rejected':
      body = `Pingcon RMA: Return claim ${refLabel} rejected${rejectReason ? ` (${rejectReason})` : ''}. Please contact Pingcon RMA.`;
      break;
    case 'customer_invite':
      body = `Pingcon Return Portal${partyName ? ` (${partyName.slice(0, 24)})` : ''}: ${inviteUrl || 'Portal access ready. Contact Pingcon RMA.'}`;
      break;

    // --- Utility / Diagnostic ---
    case 'test_ping':
      body = `Pingcon RMA: Test SMS verified via Semaphore Standard tier (1 credit).`;
      break;
    case 'status_update':
    default:
      body = `Pingcon RMA: ${refLabel} - ${statusLabel}.${actionNote ? ` ${actionNote}` : ''}`;
      break;
  }

  return sanitizeGsm7SmsText(`${prefix}${body}`, MAX_SINGLE_SMS_CHARS);
}
