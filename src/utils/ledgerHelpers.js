/**
 * Shared Ledger Status & Deduction SI #(s) Helpers
 * Used across Supplier Debit Claims, Supplier Replacements, Customer Credit Memos,
 * Customer Replacements, REST APIs, and Excel (.xlsx) report exports.
 */

export const LEDGER_STATUS_OPTIONS = [
  { value: 'generated', label: 'Generated' },
  { value: 'settled', label: 'Settled' },
  { value: 'cancelled', label: 'Cancelled' }
];

export const LEDGER_STATUS_BADGES = {
  generated: {
    label: 'Generated',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
  },
  settled: {
    label: 'Settled',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
  },
  cancelled: {
    label: 'Cancelled',
    cls: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
  }
};

/**
 * Normalize any legacy or raw status into the strict 3-status lifecycle:
 * 'generated' | 'settled' | 'cancelled'
 */
export function normalizeLedgerStatus(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'settled' || s === 'completed' || s === 'closed' || s === 'resolved' || s === 'paid') {
    return 'settled';
  }
  if (s === 'cancelled' || s === 'canceled' || s === 'void' || s === 'voided') {
    return 'cancelled';
  }
  // Legacy 'issued', 'acknowledged', 'pending', or empty map cleanly to 'generated'
  return 'generated';
}

export function formatLedgerStatusLabel(rawStatus) {
  const key = normalizeLedgerStatus(rawStatus);
  return LEDGER_STATUS_BADGES[key]?.label || 'Generated';
}

/**
 * Parse and normalize optional single or multiple Deduction SI #(s) / Replacement DR/SI #(s)
 * Accepts an array of strings, a comma/semicolon/newline-delimited string, or null/undefined.
 * Returns a deduplicated array of trimmed non-empty strings.
 */
export function normalizeDeductionSiNumbers(raw) {
  if (!raw) return [];
  const pieces = Array.isArray(raw)
    ? raw.flatMap((item) => String(item ?? '').split(/[,;\r\n]+/))
    : String(raw).split(/[,;\r\n]+/);

  const seen = new Set();
  const out = [];
  for (const part of pieces) {
    const clean = String(part || '').trim();
    if (!clean) continue;
    const key = clean.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function formatDeductionSiDisplay(list) {
  const normalized = normalizeDeductionSiNumbers(list);
  return normalized.join(', ');
}
