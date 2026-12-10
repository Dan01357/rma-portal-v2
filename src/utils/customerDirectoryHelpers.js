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

export function isBlockedLiveCustomerContact(customerName, emailTo = '', emailCc = '') {
  if (isBlockedLiveCustomerName(customerName)) return true;
  return isPlaceholderOrTestEmail(emailTo) || isPlaceholderOrTestEmail(emailCc);
}
