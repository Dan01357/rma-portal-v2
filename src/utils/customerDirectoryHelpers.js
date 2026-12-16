import {
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY,
  parseSupplierDirectoryValue,
  splitDirectoryEmails,
  isPlaceholderOrTestEmail,
  isSyntheticUnroutableEmail
} from './supplierDirectoryHelpers.js';

export {
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY,
  splitDirectoryEmails,
  isPlaceholderOrTestEmail,
  isSyntheticUnroutableEmail
};

const PLACEHOLDER_CUSTOMER_NAMES = new Set([
  '',
  'pending',
  'pending assignment',
  'unassigned',
  'warehouse',
  'n/a',
  'none',
  'unknown',
  'customer',
  'wholesale customer'
]);

const BLOCKED_LIVE_CUSTOMER_PATTERNS = [
  /^pw\s+test\b/i,
  /^playwright\b/i,
  /^test\s+customer\b/i,
  /^reset preservation customer$/i,
  /^customer\s+[ab]$/i
];

export function isPlaceholderCustomerName(name) {
  return PLACEHOLDER_CUSTOMER_NAMES.has(String(name || '').trim().toLowerCase());
}

export function normalizeCustomerDirectoryKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function getCustomerDirectorySettingsKey(isTestMode = false) {
  return isTestMode ? TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY : CUSTOMER_DIRECTORY_SETTINGS_KEY;
}

export function getCustomerDirectoryStorageKey(isTestMode = false) {
  return isTestMode ? TEST_CUSTOMER_DIRECTORY_STORAGE_KEY : CUSTOMER_DIRECTORY_STORAGE_KEY;
}

export function parseCustomerDirectoryValue(rawValue) {
  return parseSupplierDirectoryValue(rawValue);
}

export function isBlockedLiveCustomerName(customerName) {
  const clean = String(customerName || '').trim();
  if (!clean || isPlaceholderCustomerName(clean)) return true;
  return BLOCKED_LIVE_CUSTOMER_PATTERNS.some((re) => re.test(clean));
}

export function isBlockedLiveCustomerContact(customerName, emailTo = '', emailCc = '', contactEmail = '') {
  if (isBlockedLiveCustomerName(customerName)) return true;
  return (
    isPlaceholderOrTestEmail(emailTo) ||
    isPlaceholderOrTestEmail(emailCc) ||
    isPlaceholderOrTestEmail(contactEmail)
  );
}

/**
 * Splits and deduplicates a comma/semicolon/whitespace-separated email string or array
 * (case-insensitive, trimmed). Preserves first-seen casing in lowercase normalized form.
 */
export function deduplicateEmailList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const clean = String(item || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Checks whether Site Contact Email matches any address in Customer Email TO or CC
 * (case-insensitive, trimmed). Used for the non-blocking Duplicate Email Notice.
 */
export function findDuplicateContactEmails(siteContactEmail = '', customerEmailTo = '', customerEmailCc = '') {
  const contactList = deduplicateEmailList(siteContactEmail);
  if (contactList.length === 0) {
    return { isDuplicate: false, matchedEmails: [], matchedIn: [] };
  }
  const toSet = new Set(deduplicateEmailList(customerEmailTo));
  const ccSet = new Set(deduplicateEmailList(customerEmailCc));
  const matchedEmails = [];
  const matchedInSet = new Set();

  for (const email of contactList) {
    const inTo = toSet.has(email);
    const inCc = ccSet.has(email);
    if (inTo || inCc) {
      matchedEmails.push(email);
      if (inTo) matchedInSet.add('to');
      if (inCc) matchedInSet.add('cc');
    }
  }

  return {
    isDuplicate: matchedEmails.length > 0,
    matchedEmails,
    matchedIn: Array.from(matchedInSet)
  };
}

/**
 * Merges and deduplicates recipient lists (case-insensitive, trimmed).
 * Any address already present in `toList` is automatically excluded from `ccList`.
 */
export function mergeAndDeduplicateRecipients({ to = '', cc = '', extraTo = '', extraCc = '' } = {}) {
  const toList = deduplicateEmailList([
    ...deduplicateEmailList(to),
    ...deduplicateEmailList(extraTo)
  ]);
  const toSet = new Set(toList);
  const ccList = deduplicateEmailList([
    ...deduplicateEmailList(cc),
    ...deduplicateEmailList(extraCc)
  ]).filter((e) => !toSet.has(e));
  return { toList, ccList };
}
