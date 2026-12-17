/**
 * Shared External Email Delivery Policy Engine (Global + Per-Supplier & Per-Customer)
 * Pure ES module safe for BOTH browser React components and Vercel Node.js handlers.
 *
 * Defaults:
 * - supplierExternalEmailsEnabled: false (safest rollout; must be explicitly enabled in Settings)
 * - customerExternalEmailsEnabled: false (safest rollout; must be explicitly enabled in Settings)
 * - Per-directory contact `email_enabled`: true by default unless explicitly toggled OFF
 *
 * Visibility Rule When Suppressed:
 * - External supplier/customer addresses are strictly excluded from SMTP To/Cc/Bcc.
 * - Internal recipients still receive the email.
 * - The email body displays a clear audit banner listing the intended external recipients
 *   under "Intended External Recipients (Not Sent — External Supplier/Customer Emails Disabled)".
 */
import {
  normalizeSupplierDirectoryKey,
  parseSupplierDirectoryValue,
  splitDirectoryEmails
} from './supplierDirectoryHelpers.js';
import { normalizePhMobileNumber } from './smsHelpers.js';

export const EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY = 'external_email_delivery_config';
export const TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY = 'test_external_email_delivery_config';
export const EXTERNAL_EMAIL_CONFIG_STORAGE_KEY = 'rma_portal_external_email_delivery_config';
export const TEST_EXTERNAL_EMAIL_CONFIG_STORAGE_KEY = 'rma_portal_test_external_email_delivery_config';

export const SUPPLIER_EXTERNAL_EMAIL_TYPES = [
  {
    id: 'weekly_supplier_report',
    label: 'Weekly Consolidated Supplier RMA Report',
    description: 'Scheduled and manual weekly consolidated Excel summary sent to suppliers.'
  },
  {
    id: 'supplier_followup',
    label: 'Step 2 — 10-Day Pickup Window Notice',
    description: 'Sent once at the start of Step 2 (Day 1 of the 10-day pickup window; not repeated daily).'
  },
  {
    id: 'pickup_debit_claim',
    label: 'Driver Pickup — Debit Claim',
    description: 'Vendor pickup confirmation with signed Debit Claim PDF & photos.'
  },
  {
    id: 'pickup_replacement',
    label: 'Driver Pickup — Replacement',
    description: 'Vendor exchange confirmation with signed Replacement Form PDF & photos.'
  },
  {
    id: 'followup_closed',
    label: 'Case Closed / Thank You Notices',
    description: 'Closure confirmation sent when a supplier RMA pickup or claim is completed.'
  },
  {
    id: 'rma_auto_disposed',
    label: '10-Day Auto-Dispose / Case Closed Notices',
    description: 'Sent when an unclaimed Supplier RTV expires after Day 10 and is auto-disposed. Defaults to OFF (internal staff only unless explicitly enabled).',
    defaultEnabled: false
  },
  {
    id: 'supplier_invite',
    label: 'Supplier Portal Invites',
    description: 'Portal access invite links emailed to external supplier contacts.'
  }
];

export const CUSTOMER_EXTERNAL_EMAIL_TYPES = [
  {
    id: 'customer_pickup_dispatch',
    label: 'Customer Pickup Team Dispatched',
    description: 'Notice sent to the customer store/branch when a pickup team is dispatched.'
  },
  {
    id: 'customer_warehouse_arrival',
    label: 'Warehouse Arrival Confirmation',
    description: 'Confirmation sent when returned goods arrive at the Pingcon warehouse.'
  },
  {
    id: 'customer_credit_memo',
    label: 'Credit Memo Resolution',
    description: 'Resolution email with Credit Memo PDF & details sent to the customer.'
  },
  {
    id: 'customer_replacement',
    label: 'Buffer / Stock Replacement Resolution',
    description: 'Resolution email when replacement stock is dispatched to the customer.'
  },
  {
    id: 'customer_claim_rejected',
    label: 'Claim Rejected Notices',
    description: 'Notice sent when a customer return claim is rejected.'
  },
  {
    id: 'customer_invite',
    label: 'Customer Portal Invites',
    description: 'Portal access invite links emailed to external customer contacts.'
  }
];

const SUPPLIER_TYPE_LABEL_MAP = new Map(SUPPLIER_EXTERNAL_EMAIL_TYPES.map((t) => [t.id, t.label]));
const CUSTOMER_TYPE_LABEL_MAP = new Map(CUSTOMER_EXTERNAL_EMAIL_TYPES.map((t) => [t.id, t.label]));

export const DEFAULT_SUPPLIER_EMAIL_TYPES = Object.freeze(
  Object.fromEntries(SUPPLIER_EXTERNAL_EMAIL_TYPES.map((t) => [t.id, t.defaultEnabled !== false]))
);

export const DEFAULT_CUSTOMER_EMAIL_TYPES = Object.freeze(
  Object.fromEntries(CUSTOMER_EXTERNAL_EMAIL_TYPES.map((t) => [t.id, t.defaultEnabled !== false]))
);

export const DEFAULT_EXTERNAL_EMAIL_CONFIG = {
  supplierExternalEmailsEnabled: false,
  customerExternalEmailsEnabled: false,
  supplierEmailTypes: { ...DEFAULT_SUPPLIER_EMAIL_TYPES },
  customerEmailTypes: { ...DEFAULT_CUSTOMER_EMAIL_TYPES },
  updatedAt: null
};

const INTERNAL_DOMAINS = new Set([
  'pingconmarketing.com',
  'a2z2go.net',
  'keysysincorporated.com'
]);

const ALWAYS_INTERNAL_EMAILS = new Set([
  'azgodev@gmail.com',
  'mgan@pingconmarketing.com',
  'marketing@pingconmarketing.com',
  'azgan@pingconmarketing.com',
  'jaezelle.benito@pingconmarketing.com'
]);

const SUPPLIER_FACING_EMAIL_TYPES = new Set([
  'pickup_debit_claim',
  'pickup_replacement',
  'supplier_followup',
  'followup_closed',
  'rma_auto_disposed',
  'weekly_supplier_report',
  'rma_status'
]);

const CUSTOMER_FACING_EMAIL_TYPES = new Set([
  'customer_pickup_dispatch',
  'customer_warehouse_arrival',
  'customer_claim_rejected',
  'customer_credit_memo',
  'customer_replacement'
]);

export function getExternalEmailConfigSettingsKey(isTestMode = false) {
  return isTestMode ? TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY : EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY;
}

export function getExternalEmailConfigStorageKey(isTestMode = false) {
  return isTestMode ? TEST_EXTERNAL_EMAIL_CONFIG_STORAGE_KEY : EXTERNAL_EMAIL_CONFIG_STORAGE_KEY;
}

function parseTypeToggleMap(rawMap, typeDefs) {
  const src = rawMap && typeof rawMap === 'object' ? rawMap : {};
  const out = {};
  for (const def of typeDefs) {
    const fallback = def.defaultEnabled !== false;
    out[def.id] = typeof src[def.id] === 'boolean' ? src[def.id] : fallback;
  }
  return out;
}

export function normalizeExternalEmailTypeKey(emailType = '', partyKind = '') {
  const clean = String(emailType || '').trim().toLowerCase();
  const kind = String(partyKind || '').trim().toLowerCase();
  if (!clean) return '';

  if (kind === 'supplier') {
    if (clean === 'pickup_debit_claim') return 'pickup_debit_claim';
    if (clean === 'pickup_replacement') return 'pickup_replacement';
    if (clean === 'supplier_followup' || clean === 'rma_status') return 'supplier_followup';
    if (clean === 'followup_closed') return 'followup_closed';
    if (clean === 'rma_auto_disposed' || clean === 'auto_disposed' || clean === 'auto_dispose') return 'rma_auto_disposed';
    if (clean === 'weekly_supplier_report') return 'weekly_supplier_report';
    if (clean === 'invite_email' || clean === 'supplier_invite') return 'supplier_invite';
    return '';
  }

  if (kind === 'customer') {
    if (clean === 'customer_pickup_dispatch') return 'customer_pickup_dispatch';
    if (clean === 'customer_warehouse_arrival') return 'customer_warehouse_arrival';
    if (clean === 'customer_credit_memo' || clean === 'pickup_debit_claim') return 'customer_credit_memo';
    if (clean === 'customer_replacement' || clean === 'pickup_replacement') return 'customer_replacement';
    if (clean === 'customer_claim_rejected') return 'customer_claim_rejected';
    if (clean === 'invite_email' || clean === 'customer_invite') return 'customer_invite';
    return '';
  }

  return '';
}

export function isExternalEmailTypeEnabled(rawConfig, partyKind = 'supplier', emailType = '') {
  const cfg = parseExternalEmailConfig(rawConfig);
  const kind = String(partyKind || '').trim().toLowerCase();
  if (kind === 'supplier') {
    if (!cfg.supplierExternalEmailsEnabled) return false;
    const key = normalizeExternalEmailTypeKey(emailType, 'supplier');
    if (key && Object.prototype.hasOwnProperty.call(cfg.supplierEmailTypes, key)) {
      return cfg.supplierEmailTypes[key] !== false;
    }
    return true;
  }
  if (kind === 'customer') {
    if (!cfg.customerExternalEmailsEnabled) return false;
    const key = normalizeExternalEmailTypeKey(emailType, 'customer');
    if (key && Object.prototype.hasOwnProperty.call(cfg.customerEmailTypes, key)) {
      return cfg.customerEmailTypes[key] !== false;
    }
    return true;
  }
  return false;
}

export function parseExternalEmailConfig(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return {
        ...DEFAULT_EXTERNAL_EMAIL_CONFIG,
        supplierEmailTypes: { ...DEFAULT_SUPPLIER_EMAIL_TYPES },
        customerEmailTypes: { ...DEFAULT_CUSTOMER_EMAIL_TYPES }
      };
    }
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return {
        ...DEFAULT_EXTERNAL_EMAIL_CONFIG,
        supplierEmailTypes: { ...DEFAULT_SUPPLIER_EMAIL_TYPES },
        customerEmailTypes: { ...DEFAULT_CUSTOMER_EMAIL_TYPES }
      };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return {
      ...DEFAULT_EXTERNAL_EMAIL_CONFIG,
      supplierEmailTypes: { ...DEFAULT_SUPPLIER_EMAIL_TYPES },
      customerEmailTypes: { ...DEFAULT_CUSTOMER_EMAIL_TYPES }
    };
  }
  return {
    supplierExternalEmailsEnabled: Boolean(obj.supplierExternalEmailsEnabled === true),
    customerExternalEmailsEnabled: Boolean(obj.customerExternalEmailsEnabled === true),
    supplierEmailTypes: parseTypeToggleMap(obj.supplierEmailTypes, SUPPLIER_EXTERNAL_EMAIL_TYPES),
    customerEmailTypes: parseTypeToggleMap(obj.customerEmailTypes, CUSTOMER_EXTERNAL_EMAIL_TYPES),
    updatedAt: obj.updatedAt || null
  };
}

function escapeBannerHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeEmailList(raw) {
  return splitDirectoryEmails(raw);
}

export function isInternalCorporateEmail(rawEmail, extraInternalSet = null) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return false;
  if (ALWAYS_INTERNAL_EMAILS.has(email)) return true;
  if (extraInternalSet && extraInternalSet.has(email)) return true;
  const domain = email.slice(email.lastIndexOf('@') + 1);
  return INTERNAL_DOMAINS.has(domain);
}

function indexDirectory(rawDirectory, nameFields = ['supplier_name', 'supplierName', 'customer_name', 'customerName']) {
  const list = parseSupplierDirectoryValue(rawDirectory);
  const byName = new Map();
  const byEmail = new Map();
  const byPhone = new Map();

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    let rawName = '';
    for (const field of nameFields) {
      if (entry[field]) {
        rawName = String(entry[field]).trim();
        break;
      }
    }
    const nameKey = normalizeSupplierDirectoryKey(rawName);
    const emailEnabled = entry.email_enabled !== false;
    const toList = normalizeEmailList(entry.email_to ?? entry.supplier_email_to ?? entry.customer_email_to ?? '');
    const ccList = normalizeEmailList(entry.email_cc ?? entry.supplier_email_cc ?? entry.customer_email_cc ?? '');
    const contactEmail = normalizeEmailList(entry.contact_email ?? entry.contactEmail ?? '');
    const contactPhone = normalizePhMobileNumber(
      entry.contact_phone ?? entry.contactPhone ?? entry.phone ?? entry.mobile ?? ''
    );
    const record = {
      name: rawName,
      nameKey,
      emailEnabled,
      contactPhone,
      emails: Array.from(new Set([...toList, ...ccList, ...contactEmail]))
    };

    if (nameKey) {
      byName.set(nameKey, record);
    }
    for (const email of record.emails) {
      const existing = byEmail.get(email);
      // If any matching directory record disables email, preserve disabled status
      if (!existing || (!record.emailEnabled && existing.emailEnabled)) {
        byEmail.set(email, record);
      }
    }
    if (contactPhone) {
      const existingPhone = byPhone.get(contactPhone);
      if (!existingPhone || (!record.emailEnabled && existingPhone.emailEnabled)) {
        byPhone.set(contactPhone, record);
      }
    }
  }

  return { byName, byEmail, byPhone };
}

/**
 * Evaluates whether an external Semaphore SMS fallback is allowed for a Supplier or Customer event.
 *
 * Enforces ALL core business & cost-saving rules:
 * 1. Email is ALWAYS primary: if ANY valid external email address exists -> SKIP SMS (0 credits).
 * 2. Valid PH mobile number (`09XXXXXXXXX` / `+639XXXXXXXXX`) required -> otherwise SKIP SMS.
 * 3. Exact same External Delivery Controls as email:
 *    - Global party toggle (`supplierExternalEmailsEnabled` / `customerExternalEmailsEnabled`) must be ON.
 *    - Per-notification-type toggle (`supplierEmailTypes` / `customerEmailTypes`) must be ON.
 *    - Per-contact toggle (`email_enabled !== false`) in Supplier/Customer Directory must be ON.
 */
export function evaluateExternalSmsFallbackPolicy({
  partyType = '', // 'supplier' | 'customer' | 'internal' | ''
  partyName = '',
  emailType = '',
  externalEmails = [],
  phoneNumber = '',
  globalConfig = DEFAULT_EXTERNAL_EMAIL_CONFIG,
  supplierDirectory = [],
  customerDirectory = []
} = {}) {
  const cfg = parseExternalEmailConfig(globalConfig);
  const cleanType = String(emailType || '').trim().toLowerCase();
  const normalizedPartyType = String(partyType || '').trim().toLowerCase();
  const effectivePartyType =
    normalizedPartyType === 'supplier' || normalizedPartyType === 'customer' || normalizedPartyType === 'internal'
      ? normalizedPartyType
      : (CUSTOMER_FACING_EMAIL_TYPES.has(cleanType)
          ? 'customer'
          : (SUPPLIER_FACING_EMAIL_TYPES.has(cleanType) ? 'supplier' : ''));

  const cleanExternalEmails = normalizeEmailList(externalEmails);
  const normalizedPhone = normalizePhMobileNumber(phoneNumber);

  // Rule 1: Email is ALWAYS the primary channel. Never send SMS if an external email exists.
  if (cleanExternalEmails.length > 0) {
    return {
      allowed: false,
      reasonCode: 'EMAIL_PRESENT',
      reason: 'External email address is present — sending email only (SMS skipped to save credits).',
      normalizedPhone,
      canonicalType: normalizeExternalEmailTypeKey(cleanType, effectivePartyType),
      partyType: effectivePartyType
    };
  }

  // Rule 2: Must have a valid PH mobile number.
  if (!normalizedPhone) {
    return {
      allowed: false,
      reasonCode: 'NO_VALID_MOBILE',
      reason: 'No valid PH mobile number (09XXXXXXXXX / +639XXXXXXXXX) available for SMS fallback.',
      normalizedPhone: '',
      canonicalType: normalizeExternalEmailTypeKey(cleanType, effectivePartyType),
      partyType: effectivePartyType
    };
  }

  if (effectivePartyType !== 'supplier' && effectivePartyType !== 'customer') {
    return {
      allowed: false,
      reasonCode: 'INTERNAL_ONLY',
      reason: 'Internal-only notification type — external SMS fallback does not apply.',
      normalizedPhone,
      canonicalType: '',
      partyType: effectivePartyType
    };
  }

  const canonicalType = normalizeExternalEmailTypeKey(cleanType, effectivePartyType);
  const partyNameKey = normalizeSupplierDirectoryKey(partyName);

  if (effectivePartyType === 'supplier') {
    if (!cfg.supplierExternalEmailsEnabled) {
      return {
        allowed: false,
        reasonCode: 'GLOBAL_TOGGLE_OFF',
        reason: 'Global External Supplier Notifications is disabled in Settings',
        normalizedPhone,
        canonicalType,
        partyType: 'supplier'
      };
    }
    if (canonicalType && cfg.supplierEmailTypes[canonicalType] === false) {
      const typeLabel = SUPPLIER_TYPE_LABEL_MAP.get(canonicalType) || canonicalType;
      return {
        allowed: false,
        reasonCode: 'TYPE_TOGGLE_OFF',
        reason: `External Supplier Notifications disabled for "${typeLabel}" in Settings`,
        normalizedPhone,
        canonicalType,
        partyType: 'supplier'
      };
    }
    const supIdx = indexDirectory(supplierDirectory, ['supplier_name', 'supplierName']);
    const namedRec = partyNameKey ? supIdx.byName.get(partyNameKey) : null;
    const phoneRec = supIdx.byPhone.get(normalizedPhone) || null;
    if ((namedRec && namedRec.emailEnabled === false) || (phoneRec && phoneRec.emailEnabled === false)) {
      const label = namedRec?.name || phoneRec?.name || partyName || 'this supplier';
      return {
        allowed: false,
        reasonCode: 'CONTACT_TOGGLE_OFF',
        reason: `External notifications disabled for supplier "${label}" in Supplier Directory`,
        normalizedPhone,
        canonicalType,
        partyType: 'supplier'
      };
    }
    return {
      allowed: true,
      reasonCode: 'ALLOWED',
      reason: '',
      normalizedPhone,
      canonicalType,
      partyType: 'supplier'
    };
  }

  // Customer party
  if (!cfg.customerExternalEmailsEnabled) {
    return {
      allowed: false,
      reasonCode: 'GLOBAL_TOGGLE_OFF',
      reason: 'Global External Customer Notifications is disabled in Settings',
      normalizedPhone,
      canonicalType,
      partyType: 'customer'
    };
  }
  if (canonicalType && cfg.customerEmailTypes[canonicalType] === false) {
    const typeLabel = CUSTOMER_TYPE_LABEL_MAP.get(canonicalType) || canonicalType;
    return {
      allowed: false,
      reasonCode: 'TYPE_TOGGLE_OFF',
      reason: `External Customer Notifications disabled for "${typeLabel}" in Settings`,
      normalizedPhone,
      canonicalType,
      partyType: 'customer'
    };
  }
  const custIdx = indexDirectory(customerDirectory, ['customer_name', 'customerName', 'store_branch']);
  const namedRec = partyNameKey ? custIdx.byName.get(partyNameKey) : null;
  const phoneRec = custIdx.byPhone.get(normalizedPhone) || null;
  if ((namedRec && namedRec.emailEnabled === false) || (phoneRec && phoneRec.emailEnabled === false)) {
    const label = namedRec?.name || phoneRec?.name || partyName || 'this customer';
    return {
      allowed: false,
      reasonCode: 'CONTACT_TOGGLE_OFF',
      reason: `External notifications disabled for customer "${label}" in Customer Directory`,
      normalizedPhone,
      canonicalType,
      partyType: 'customer'
    };
  }

  return {
    allowed: true,
    reasonCode: 'ALLOWED',
    reason: '',
    normalizedPhone,
    canonicalType,
    partyType: 'customer'
  };
}

/**
 * Evaluates Global + Per-Supplier + Per-Customer External Email Delivery controls
 * and strips any suppressed external addresses from SMTP `to` / `cc` while keeping
 * internal recipients intact and producing structured suppression details for the
 * email body banner.
 */
export function classifyAndFilterExternalRecipients({
  toList = [],
  ccList = [],
  emailType = '',
  partyType = '', // 'supplier' | 'customer' | 'internal' | ''
  partyName = '',
  explicitExternalTo = [],
  explicitExternalCc = [],
  globalConfig = DEFAULT_EXTERNAL_EMAIL_CONFIG,
  supplierDirectory = [],
  customerDirectory = [],
  internalEmailAllowList = [],
  internalFallbackTo = [],
  internalFallbackCc = [],
  sandboxEmail = ''
} = {}) {
  const cfg = parseExternalEmailConfig(globalConfig);
  const cleanTo = normalizeEmailList(toList);
  const cleanCc = normalizeEmailList(ccList).filter((e) => !cleanTo.includes(e));

  const internalSet = new Set(normalizeEmailList(internalEmailAllowList));
  if (sandboxEmail) {
    normalizeEmailList(sandboxEmail).forEach((e) => internalSet.add(e));
  }

  const supIdx = indexDirectory(supplierDirectory, ['supplier_name', 'supplierName']);
  const custIdx = indexDirectory(customerDirectory, ['customer_name', 'customerName', 'store_branch']);

  const explicitExtToSet = new Set(normalizeEmailList(explicitExternalTo));
  const explicitExtCcSet = new Set(normalizeEmailList(explicitExternalCc));
  const explicitExtAllSet = new Set([...explicitExtToSet, ...explicitExtCcSet]);

  const cleanType = String(emailType || '').trim().toLowerCase();
  const normalizedPartyType = String(partyType || '').trim().toLowerCase();
  const effectivePartyType =
    normalizedPartyType === 'supplier' || normalizedPartyType === 'customer' || normalizedPartyType === 'internal'
      ? normalizedPartyType
      : (CUSTOMER_FACING_EMAIL_TYPES.has(cleanType)
          ? 'customer'
          : (SUPPLIER_FACING_EMAIL_TYPES.has(cleanType) ? 'supplier' : ''));

  const partyNameKey = normalizeSupplierDirectoryKey(partyName);
  const namedSupplierRec = effectivePartyType === 'supplier' && partyNameKey ? supIdx.byName.get(partyNameKey) : null;
  const namedCustomerRec = effectivePartyType === 'customer' && partyNameKey ? custIdx.byName.get(partyNameKey) : null;

  const suppressedSupplierTo = [];
  const suppressedSupplierCc = [];
  const suppressedCustomerTo = [];
  const suppressedCustomerCc = [];
  const reasonSet = new Set();

  const evaluateAddress = (email) => {
    // Explicit internal corporate addresses or configured internal staff recipients are NEVER suppressed
    // unless explicitly flagged as an external party address AND not an internal corporate domain.
    const isInternal = isInternalCorporateEmail(email, internalSet);
    if (isInternal) {
      return { suppressed: false, kind: 'internal', reason: '' };
    }

    const supMatch = supIdx.byEmail.get(email) || null;
    const custMatch = custIdx.byEmail.get(email) || null;
    const isExplicitExt = explicitExtAllSet.has(email);

    // Determine whether this non-internal address is Supplier, Customer, or unknown external
    let kind = '';
    if (effectivePartyType === 'supplier' && (isExplicitExt || supMatch || !custMatch)) {
      kind = 'supplier';
    } else if (effectivePartyType === 'customer' && (isExplicitExt || custMatch || !supMatch)) {
      kind = 'customer';
    } else if (supMatch && !custMatch) {
      kind = 'supplier';
    } else if (custMatch && !supMatch) {
      kind = 'customer';
    } else if (supMatch && custMatch) {
      kind = effectivePartyType === 'customer' ? 'customer' : 'supplier';
    }

    if (kind === 'supplier') {
      if (!cfg.supplierExternalEmailsEnabled) {
        return {
          suppressed: true,
          kind: 'supplier',
          reason: 'Global External Supplier Emails is disabled in Settings'
        };
      }
      const canonicalSupplierType = normalizeExternalEmailTypeKey(cleanType, 'supplier');
      if (canonicalSupplierType && cfg.supplierEmailTypes[canonicalSupplierType] === false) {
        const typeLabel = SUPPLIER_TYPE_LABEL_MAP.get(canonicalSupplierType) || canonicalSupplierType;
        return {
          suppressed: true,
          kind: 'supplier',
          reason: `External Supplier Emails disabled for "${typeLabel}" in Settings`
        };
      }
      const contactDisabled =
        (supMatch && supMatch.emailEnabled === false) ||
        (namedSupplierRec && namedSupplierRec.emailEnabled === false);
      if (contactDisabled) {
        const label = supMatch?.name || namedSupplierRec?.name || partyName || 'this supplier';
        return {
          suppressed: true,
          kind: 'supplier',
          reason: `External emails disabled for supplier "${label}" in Supplier Directory`
        };
      }
      return { suppressed: false, kind: 'supplier', reason: '' };
    }

    if (kind === 'customer') {
      if (!cfg.customerExternalEmailsEnabled) {
        return {
          suppressed: true,
          kind: 'customer',
          reason: 'Global External Customer Emails is disabled in Settings'
        };
      }
      const canonicalCustomerType = normalizeExternalEmailTypeKey(cleanType, 'customer');
      if (canonicalCustomerType && cfg.customerEmailTypes[canonicalCustomerType] === false) {
        const typeLabel = CUSTOMER_TYPE_LABEL_MAP.get(canonicalCustomerType) || canonicalCustomerType;
        return {
          suppressed: true,
          kind: 'customer',
          reason: `External Customer Emails disabled for "${typeLabel}" in Settings`
        };
      }
      const contactDisabled =
        (custMatch && custMatch.emailEnabled === false) ||
        (namedCustomerRec && namedCustomerRec.emailEnabled === false);
      if (contactDisabled) {
        const label = custMatch?.name || namedCustomerRec?.name || partyName || 'this customer';
        return {
          suppressed: true,
          kind: 'customer',
          reason: `External emails disabled for customer "${label}" in Customer Directory`
        };
      }
      return { suppressed: false, kind: 'customer', reason: '' };
    }

    return { suppressed: false, kind: 'other', reason: '' };
  };

  const keptTo = [];
  const keptCc = [];

  for (const email of cleanTo) {
    const verdict = evaluateAddress(email);
    if (verdict.suppressed) {
      if (verdict.kind === 'supplier') suppressedSupplierTo.push(email);
      else if (verdict.kind === 'customer') suppressedCustomerTo.push(email);
      if (verdict.reason) reasonSet.add(verdict.reason);
    } else {
      keptTo.push(email);
    }
  }

  for (const email of cleanCc) {
    const verdict = evaluateAddress(email);
    if (verdict.suppressed) {
      if (verdict.kind === 'supplier') suppressedSupplierCc.push(email);
      else if (verdict.kind === 'customer') suppressedCustomerCc.push(email);
      if (verdict.reason) reasonSet.add(verdict.reason);
    } else {
      keptCc.push(email);
    }
  }

  // Also capture any explicit external addresses that were passed separately for preview/audit
  // even if a caller omitted them from toList/ccList (e.g., Test Mode preview or pre-filtered callers)
  for (const email of explicitExtToSet) {
    if (cleanTo.includes(email) || cleanCc.includes(email)) continue;
    const verdict = evaluateAddress(email);
    if (verdict.suppressed) {
      if (verdict.kind === 'supplier' && !suppressedSupplierTo.includes(email)) suppressedSupplierTo.push(email);
      else if (verdict.kind === 'customer' && !suppressedCustomerTo.includes(email)) suppressedCustomerTo.push(email);
      if (verdict.reason) reasonSet.add(verdict.reason);
    }
  }
  for (const email of explicitExtCcSet) {
    if (cleanTo.includes(email) || cleanCc.includes(email)) continue;
    const verdict = evaluateAddress(email);
    if (verdict.suppressed) {
      if (verdict.kind === 'supplier' && !suppressedSupplierCc.includes(email)) suppressedSupplierCc.push(email);
      else if (verdict.kind === 'customer' && !suppressedCustomerCc.includes(email)) suppressedCustomerCc.push(email);
      if (verdict.reason) reasonSet.add(verdict.reason);
    }
  }

  const hasSuppressedExternal =
    suppressedSupplierTo.length > 0 ||
    suppressedSupplierCc.length > 0 ||
    suppressedCustomerTo.length > 0 ||
    suppressedCustomerCc.length > 0;

  let finalTo = [...keptTo];
  let finalCc = [...keptCc];

  // Ensure internal recipients ALWAYS receive the email if all TO addresses were suppressed
  if (finalTo.length === 0) {
    const safeFallbackTo = normalizeEmailList(internalFallbackTo).filter((e) => !evaluateAddress(e).suppressed);
    const safeFallbackCc = normalizeEmailList(internalFallbackCc).filter((e) => !evaluateAddress(e).suppressed);
    if (safeFallbackTo.length > 0) {
      finalTo = safeFallbackTo;
      finalCc = Array.from(new Set([...finalCc, ...safeFallbackCc])).filter((e) => !finalTo.includes(e));
    } else if (finalCc.length > 0) {
      finalTo = [finalCc[0]];
      finalCc = finalCc.slice(1);
    } else if (safeFallbackCc.length > 0) {
      finalTo = [safeFallbackCc[0]];
      finalCc = safeFallbackCc.slice(1);
    } else if (sandboxEmail) {
      finalTo = normalizeEmailList(sandboxEmail);
    } else {
      finalTo = ['azgodev@gmail.com'];
    }
  }

  finalCc = finalCc.filter((e) => !finalTo.includes(e));

  return {
    finalTo,
    finalCc,
    suppressedSupplierTo,
    suppressedSupplierCc,
    suppressedCustomerTo,
    suppressedCustomerCc,
    suppressedExternalEmails: Array.from(new Set([
      ...suppressedSupplierTo,
      ...suppressedSupplierCc,
      ...suppressedCustomerTo,
      ...suppressedCustomerCc
    ])),
    suppressionReasons: Array.from(reasonSet),
    hasSuppressedExternal,
    configUsed: cfg
  };
}

export const SUPPRESSION_BANNER_MARKER = 'data-external-suppression-banner="true"';

export function buildSuppressedExternalRecipientsBannerHtml({
  suppressedSupplierTo = [],
  suppressedSupplierCc = [],
  suppressedCustomerTo = [],
  suppressedCustomerCc = [],
  suppressionReasons = []
} = {}) {
  const hasSup = suppressedSupplierTo.length > 0 || suppressedSupplierCc.length > 0;
  const hasCust = suppressedCustomerTo.length > 0 || suppressedCustomerCc.length > 0;
  if (!hasSup && !hasCust) return '';

  const labelScope = hasSup && hasCust
    ? 'External Supplier & Customer Emails Disabled'
    : (hasSup ? 'External Supplier Emails Disabled' : 'External Customer Emails Disabled');

  const lines = [];
  if (hasSup) {
    lines.push(
      `• <strong>Intended Supplier TO (Not Sent):</strong> <span style="font-family: monospace;">${escapeBannerHtml(suppressedSupplierTo.join(', ') || 'None')}</span>${suppressedSupplierCc.length ? ` &nbsp;|&nbsp; <strong>CC (Not Sent):</strong> <span style="font-family: monospace;">${escapeBannerHtml(suppressedSupplierCc.join(', '))}</span>` : ''}`
    );
  }
  if (hasCust) {
    lines.push(
      `• <strong>Intended Customer TO (Not Sent):</strong> <span style="font-family: monospace;">${escapeBannerHtml(suppressedCustomerTo.join(', ') || 'None')}</span>${suppressedCustomerCc.length ? ` &nbsp;|&nbsp; <strong>CC (Not Sent):</strong> <span style="font-family: monospace;">${escapeBannerHtml(suppressedCustomerCc.join(', '))}</span>` : ''}`
    );
  }
  if (Array.isArray(suppressionReasons) && suppressionReasons.length > 0) {
    lines.push(`• <strong>Reason:</strong> ${escapeBannerHtml(suppressionReasons.join('; '))}`);
  }

  return `
    <div ${SUPPRESSION_BANNER_MARKER} style="background-color: #fff7ed; border: 2px solid #fb923c; color: #9a3412; padding: 14px 18px; border-radius: 12px; margin-bottom: 18px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px;">
      <div style="font-weight: 800; font-size: 14px; margin-bottom: 6px;">🛡️ Intended External Recipients (Not Sent — ${escapeBannerHtml(labelScope)})</div>
      <div style="font-size: 12px; line-height: 1.55;">
        ${lines.join('<br/>')}
      </div>
      <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #fed7aa; font-size: 11px; color: #7c2d12;">
        Delivered to internal recipients only. The external email address(es) listed above were strictly excluded from actual SMTP To/Cc delivery.
      </div>
    </div>
  `;
}

export function buildSuppressedExternalRecipientsBannerText({
  suppressedSupplierTo = [],
  suppressedSupplierCc = [],
  suppressedCustomerTo = [],
  suppressedCustomerCc = [],
  suppressionReasons = []
} = {}) {
  const hasSup = suppressedSupplierTo.length > 0 || suppressedSupplierCc.length > 0;
  const hasCust = suppressedCustomerTo.length > 0 || suppressedCustomerCc.length > 0;
  if (!hasSup && !hasCust) return '';

  const labelScope = hasSup && hasCust
    ? 'External Supplier & Customer Emails Disabled'
    : (hasSup ? 'External Supplier Emails Disabled' : 'External Customer Emails Disabled');

  const lines = [
    `[Intended External Recipients (Not Sent — ${labelScope})]`
  ];
  if (hasSup) {
    lines.push(`- Intended Supplier TO (Not Sent): ${suppressedSupplierTo.join(', ') || 'None'}${suppressedSupplierCc.length ? ` | CC (Not Sent): ${suppressedSupplierCc.join(', ')}` : ''}`);
  }
  if (hasCust) {
    lines.push(`- Intended Customer TO (Not Sent): ${suppressedCustomerTo.join(', ') || 'None'}${suppressedCustomerCc.length ? ` | CC (Not Sent): ${suppressedCustomerCc.join(', ')}` : ''}`);
  }
  if (Array.isArray(suppressionReasons) && suppressionReasons.length > 0) {
    lines.push(`- Reason: ${suppressionReasons.join('; ')}`);
  }
  lines.push('(Delivered to internal recipients only; external addresses excluded from SMTP To/Cc.)');
  return lines.join('\n') + '\n\n';
}

export function injectSuppressedExternalBanner(html, text, suppressionResult) {
  if (!suppressionResult?.hasSuppressedExternal) {
    return { html, text };
  }
  const rawHtml = String(html || '');
  const rawText = String(text || '');
  const alreadyInjected = rawHtml.includes(SUPPRESSION_BANNER_MARKER);
  const bannerHtml = alreadyInjected ? '' : buildSuppressedExternalRecipientsBannerHtml(suppressionResult);
  const bannerText = rawText.includes('[Intended External Recipients (Not Sent')
    ? ''
    : buildSuppressedExternalRecipientsBannerText(suppressionResult);

  return {
    html: bannerHtml ? `${bannerHtml}${rawHtml}` : rawHtml,
    text: bannerText ? `${bannerText}${rawText}` : rawText
  };
}
