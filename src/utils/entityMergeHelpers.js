/**
 * Pure, zero-dependency helpers for merging & linking duplicate Supplier Names
 * and Customer Names across Live Production and Test Sandbox.
 *
 * Safe for both browser React components and Node.js unit tests (0 DB/network calls).
 */
import {
  normalizeSupplierDirectoryKey,
  splitDirectoryEmails,
  isPlaceholderSupplierName
} from './supplierDirectoryHelpers.js';
import {
  normalizeCustomerDirectoryKey,
  isPlaceholderCustomerName
} from './customerDirectoryHelpers.js';
import { isTestRecord, isTrashedRecord } from './rmaHelpers.js';
import { resolveCanonicalSupplierName } from './supplierIntegrity.js';
import { normalizePhMobileNumber } from './smsHelpers.js';

const AUTO_SYNC_BOILERPLATE_PATTERNS = [
  /^auto-synced from existing/i,
  /^auto-discovered from warehouse receiving system/i
];

export function getCompactEntityKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function normalizeAliasesList(rawAliases, excludeCanonicalKey = '', normalizer = normalizeSupplierDirectoryKey) {
  const arr = Array.isArray(rawAliases)
    ? rawAliases
    : (typeof rawAliases === 'string' ? rawAliases.split(/[,;\n]+/) : []);
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = normalizer(clean);
    if (!key) continue;
    if (excludeCanonicalKey && key === excludeCanonicalKey) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function mergeDistinctNotes(notesList = []) {
  const seen = new Set();
  const meaningful = [];
  const boilerplate = [];

  for (const raw of notesList) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    if (AUTO_SYNC_BOILERPLATE_PATTERNS.some((re) => re.test(clean))) {
      boilerplate.push(clean);
    } else {
      meaningful.push(clean);
    }
  }

  if (meaningful.length > 0) return meaningful.join(' | ');
  return boilerplate[0] || '';
}

function mergeEmailToAndCc(toValues = [], ccValues = []) {
  const toList = [];
  const toSeen = new Set();
  for (const raw of toValues) {
    for (const email of splitDirectoryEmails(raw)) {
      if (!toSeen.has(email)) {
        toSeen.add(email);
        toList.push(email);
      }
    }
  }

  const ccList = [];
  const ccSeen = new Set();
  for (const raw of ccValues) {
    for (const email of splitDirectoryEmails(raw)) {
      if (!toSeen.has(email) && !ccSeen.has(email)) {
        ccSeen.add(email);
        ccList.push(email);
      }
    }
  }

  return {
    email_to: toList.join(', '),
    email_cc: ccList.join(', '),
    toList,
    ccList
  };
}

function pickFirstValidPhone(phoneValues = []) {
  for (const raw of phoneValues) {
    const clean = String(raw || '').trim();
    if (!clean || clean.includes('@')) continue;
    return normalizePhMobileNumber(clean) || clean;
  }
  return '';
}

/**
 * Resolves the canonical customer / store name for a Customer Hub (`customer_inbound`) RMA.
 */
export function resolveCustomerNameForReport(report) {
  if (!report || typeof report !== 'object') return '';
  if (report.rma_type && String(report.rma_type).toLowerCase() !== 'customer_inbound') return '';
  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const cp = (meta.customer_pickup && typeof meta.customer_pickup === 'object')
    ? meta.customer_pickup
    : {};
  const candidates = [cp.destination_name, report.store_branch];
  for (const cand of candidates) {
    const clean = String(cand || '').trim();
    if (!clean || clean === 'Direct Return' || isPlaceholderCustomerName(clean)) continue;
    return clean;
  }
  return '';
}

/**
 * Consolidates 2+ supplier directory entries (and/or RMA-only supplier names) into
 * ONE canonical supplier directory entry, preserving all unique emails, phone, contact person,
 * notes, and merged `aliases`.
 */
export function consolidateSupplierDirectoryEntries(
  directory = [],
  canonicalName = '',
  sourceNames = [],
  { nowIso = new Date().toISOString() } = {}
) {
  const cleanCanonical = String(canonicalName || '').trim();
  if (!cleanCanonical || isPlaceholderSupplierName(cleanCanonical)) {
    throw new Error('Please choose or enter a valid final Supplier Name.');
  }

  const canonicalKey = normalizeSupplierDirectoryKey(cleanCanonical);
  const sourceNameList = Array.from(
    new Set(
      (Array.isArray(sourceNames) ? sourceNames : [])
        .map((n) => String(n || '').trim())
        .filter((n) => n && !isPlaceholderSupplierName(n))
    )
  );
  const sourceKeySet = new Set([canonicalKey, ...sourceNameList.map((n) => normalizeSupplierDirectoryKey(n))]);

  const list = Array.isArray(directory) ? directory : [];
  const matchedEntries = [];
  const untouchedEntries = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const entryKey = normalizeSupplierDirectoryKey(entry.supplier_name || entry.supplierName);
    const entryAliasKeys = normalizeAliasesList(entry.aliases, '', normalizeSupplierDirectoryKey)
      .map((a) => normalizeSupplierDirectoryKey(a));
    const isMatch = sourceKeySet.has(entryKey) || entryAliasKeys.some((ak) => sourceKeySet.has(ak));
    if (isMatch) {
      matchedEntries.push(entry);
    } else {
      untouchedEntries.push(entry);
    }
  }

  // Prefer existing canonical entry first so its ID, contact person, phone, and email_enabled take precedence
  matchedEntries.sort((a, b) => {
    const aIsCanon = normalizeSupplierDirectoryKey(a.supplier_name || a.supplierName) === canonicalKey ? 0 : 1;
    const bIsCanon = normalizeSupplierDirectoryKey(b.supplier_name || b.supplierName) === canonicalKey ? 0 : 1;
    return aIsCanon - bIsCanon;
  });

  const canonicalEntry = matchedEntries.find(
    (e) => normalizeSupplierDirectoryKey(e.supplier_name || e.supplierName) === canonicalKey
  ) || null;

  const { email_to, email_cc } = mergeEmailToAndCc(
    matchedEntries.map((e) => e.email_to || e.supplier_email_to || ''),
    matchedEntries.map((e) => e.email_cc || e.supplier_email_cc || '')
  );

  const contact_person = matchedEntries
    .map((e) => String(e.contact_person || e.contactPerson || '').trim())
    .find(Boolean) || '';

  const contact_phone = pickFirstValidPhone(
    matchedEntries.map((e) => e.contact_phone || e.contactPhone || e.phone || '')
  );

  const notes = mergeDistinctNotes(matchedEntries.map((e) => e.notes || ''));

  const email_enabled = canonicalEntry
    ? canonicalEntry.email_enabled !== false
    : (matchedEntries.length > 0 ? matchedEntries.some((e) => e.email_enabled !== false) : true);

  const rawAliases = [
    ...sourceNameList,
    ...matchedEntries.map((e) => e.supplier_name || e.supplierName || ''),
    ...matchedEntries.flatMap((e) => (Array.isArray(e.aliases) ? e.aliases : []))
  ];
  const aliases = normalizeAliasesList(rawAliases, canonicalKey, normalizeSupplierDirectoryKey);

  const consolidatedEntry = {
    id:
      (canonicalEntry?.id && String(canonicalEntry.id).trim()) ||
      (matchedEntries[0]?.id && String(matchedEntries[0].id).trim()) ||
      `sup_${canonicalKey.replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
    supplier_name: cleanCanonical,
    email_to,
    email_cc,
    contact_person,
    contact_phone,
    notes,
    email_enabled,
    aliases,
    updated_at: nowIso
  };

  const nextDirectory = [...untouchedEntries, consolidatedEntry].sort((a, b) =>
    String(a.supplier_name || '').localeCompare(String(b.supplier_name || ''))
  );

  const removedNames = matchedEntries
    .map((e) => String(e.supplier_name || e.supplierName || '').trim())
    .filter((n) => normalizeSupplierDirectoryKey(n) !== canonicalKey);

  return {
    consolidatedEntry,
    matchedEntriesCount: matchedEntries.length,
    removedNames,
    nextDirectory
  };
}

/**
 * Consolidates 2+ customer directory entries (and/or RMA-only customer names) into
 * ONE canonical customer directory entry, preserving pickup address, emails, phone,
 * contact person, notes, and merged `aliases`.
 */
export function consolidateCustomerDirectoryEntries(
  directory = [],
  canonicalName = '',
  sourceNames = [],
  { preferredAddress = '', nowIso = new Date().toISOString() } = {}
) {
  const cleanCanonical = String(canonicalName || '').trim();
  if (!cleanCanonical || isPlaceholderCustomerName(cleanCanonical)) {
    throw new Error('Please choose or enter a valid final Customer / Store Name.');
  }

  const canonicalKey = normalizeCustomerDirectoryKey(cleanCanonical);
  const sourceNameList = Array.from(
    new Set(
      (Array.isArray(sourceNames) ? sourceNames : [])
        .map((n) => String(n || '').trim())
        .filter((n) => n && !isPlaceholderCustomerName(n))
    )
  );
  const sourceKeySet = new Set([canonicalKey, ...sourceNameList.map((n) => normalizeCustomerDirectoryKey(n))]);

  const list = Array.isArray(directory) ? directory : [];
  const matchedEntries = [];
  const untouchedEntries = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const entryKey = normalizeCustomerDirectoryKey(entry.customer_name || entry.customerName || entry.store_branch);
    const entryAliasKeys = normalizeAliasesList(entry.aliases, '', normalizeCustomerDirectoryKey)
      .map((a) => normalizeCustomerDirectoryKey(a));
    const isMatch = sourceKeySet.has(entryKey) || entryAliasKeys.some((ak) => sourceKeySet.has(ak));
    if (isMatch) {
      matchedEntries.push(entry);
    } else {
      untouchedEntries.push(entry);
    }
  }

  matchedEntries.sort((a, b) => {
    const aIsCanon = normalizeCustomerDirectoryKey(a.customer_name || a.customerName) === canonicalKey ? 0 : 1;
    const bIsCanon = normalizeCustomerDirectoryKey(b.customer_name || b.customerName) === canonicalKey ? 0 : 1;
    return aIsCanon - bIsCanon;
  });

  const canonicalEntry = matchedEntries.find(
    (e) => normalizeCustomerDirectoryKey(e.customer_name || e.customerName) === canonicalKey
  ) || null;

  const { email_to, email_cc } = mergeEmailToAndCc(
    matchedEntries.flatMap((e) => [
      e.email_to || e.customer_email_to || '',
      e.contact_email || e.contactEmail || ''
    ]),
    matchedEntries.map((e) => e.email_cc || e.customer_email_cc || '')
  );

  const distinctAddresses = Array.from(
    new Set(
      matchedEntries
        .map((e) => String(e.pickup_address || e.pickupAddress || e.destination_address || '').trim())
        .filter(Boolean)
    )
  );
  const pickup_address = String(preferredAddress || '').trim() || distinctAddresses[0] || '';

  const contact_person = matchedEntries
    .map((e) => String(e.contact_person || e.contactPerson || '').trim())
    .find(Boolean) || '';

  const contact_phone = pickFirstValidPhone(
    matchedEntries.map((e) => e.contact_phone || e.contactPhone || e.phone || '')
  );

  const notes = mergeDistinctNotes(matchedEntries.map((e) => e.notes || ''));

  const email_enabled = canonicalEntry
    ? canonicalEntry.email_enabled !== false
    : (matchedEntries.length > 0 ? matchedEntries.some((e) => e.email_enabled !== false) : true);

  const rawAliases = [
    ...sourceNameList,
    ...matchedEntries.map((e) => e.customer_name || e.customerName || ''),
    ...matchedEntries.flatMap((e) => (Array.isArray(e.aliases) ? e.aliases : []))
  ];
  const aliases = normalizeAliasesList(rawAliases, canonicalKey, normalizeCustomerDirectoryKey);

  const consolidatedEntry = {
    id:
      (canonicalEntry?.id && String(canonicalEntry.id).trim()) ||
      (matchedEntries[0]?.id && String(matchedEntries[0].id).trim()) ||
      `cust_${canonicalKey.replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
    customer_name: cleanCanonical,
    pickup_address,
    contact_person,
    contact_email: '',
    contact_phone,
    email_to,
    email_cc,
    notes,
    email_enabled,
    aliases,
    updated_at: nowIso
  };

  const nextDirectory = [...untouchedEntries, consolidatedEntry].sort((a, b) =>
    String(a.customer_name || '').localeCompare(String(b.customer_name || ''))
  );

  const removedNames = matchedEntries
    .map((e) => String(e.customer_name || e.customerName || '').trim())
    .filter((n) => normalizeCustomerDirectoryKey(n) !== canonicalKey);

  return {
    consolidatedEntry,
    distinctAddresses,
    matchedEntriesCount: matchedEntries.length,
    removedNames,
    nextDirectory
  };
}

/**
 * Migrates per-supplier overrides in `weekly_supplier_report_config` from old merged keys
 * to `canonicalName` and deletes obsolete source keys.
 */
export function migrateWeeklySupplierReportOverrides(config, sourceNames = [], canonicalName = '') {
  const base = (config && typeof config === 'object') ? { ...config } : {};
  const prevOverrides = (base.supplierOverrides && typeof base.supplierOverrides === 'object')
    ? { ...base.supplierOverrides }
    : {};
  const canonicalKey = normalizeSupplierDirectoryKey(canonicalName);
  if (!canonicalKey) return { nextConfig: base, changed: false, migratedFrom: null, removedKeys: [] };

  const sourceKeys = Array.from(
    new Set(
      (Array.isArray(sourceNames) ? sourceNames : [])
        .map((n) => normalizeSupplierDirectoryKey(n))
        .filter((k) => k && k !== canonicalKey)
    )
  );

  let changed = false;
  let migratedFrom = null;
  const removedKeys = [];

  for (const oldKey of sourceKeys) {
    if (Object.prototype.hasOwnProperty.call(prevOverrides, oldKey)) {
      if (!prevOverrides[canonicalKey]) {
        prevOverrides[canonicalKey] = { ...prevOverrides[oldKey] };
        migratedFrom = oldKey;
      }
      delete prevOverrides[oldKey];
      removedKeys.push(oldKey);
      changed = true;
    }
  }

  return {
    nextConfig: {
      ...base,
      supplierOverrides: prevOverrides
    },
    changed,
    migratedFrom,
    removedKeys
  };
}

/**
 * Synchronizes customer/store name across `ai_document_metadata.customer_pickup`
 * (both `destination_name` and matching `stops[].destination_name`).
 */
export function syncCustomerNameAcrossMetadata(existingMeta, nextCustomerName, sourceKeySet = new Set()) {
  const cleanName = String(nextCustomerName || '').trim();
  const baseMeta = (existingMeta && typeof existingMeta === 'object') ? { ...existingMeta } : {};
  if (!cleanName) return baseMeta;

  if (baseMeta.customer_pickup && typeof baseMeta.customer_pickup === 'object') {
    const prevCp = { ...baseMeta.customer_pickup };
    const prevDestKey = normalizeCustomerDirectoryKey(prevCp.destination_name);
    if (!prevDestKey || sourceKeySet.size === 0 || sourceKeySet.has(prevDestKey)) {
      prevCp.destination_name = cleanName;
    }
    if (Array.isArray(prevCp.stops)) {
      prevCp.stops = prevCp.stops.map((stop) => {
        if (!stop || typeof stop !== 'object') return stop;
        const stopKey = normalizeCustomerDirectoryKey(stop.destination_name || stop.destinationName);
        if (stopKey && (sourceKeySet.size === 0 || sourceKeySet.has(stopKey))) {
          return {
            ...stop,
            destination_name: cleanName,
            ...(stop.destinationName !== undefined ? { destinationName: cleanName } : {})
          };
        }
        return stop;
      });
    }
    baseMeta.customer_pickup = prevCp;
  }

  return baseMeta;
}

/**
 * Computes a 100% client-side, zero-egress preview of every record and directory field
 * that will be affected when merging `sourceNames` into `canonicalName` for `isTestMode`.
 */
export function buildMergeImpactPreview({
  entityType = 'supplier',
  sourceNames = [],
  canonicalName = '',
  preferredAddress = '',
  reports = [],
  supplierClaims = [],
  creditMemos = [],
  directory = [],
  catalogProducts = [],
  weeklyReportConfig = null,
  isTestMode = false
} = {}) {
  const isSupplier = entityType === 'supplier';
  const normalizer = isSupplier ? normalizeSupplierDirectoryKey : normalizeCustomerDirectoryKey;
  const cleanCanonical = String(canonicalName || '').trim();
  const canonicalKey = normalizer(cleanCanonical);

  const cleanSources = Array.from(
    new Set((Array.isArray(sourceNames) ? sourceNames : []).map((n) => String(n || '').trim()).filter(Boolean))
  );
  const sourceKeySet = new Set(cleanSources.map((n) => normalizer(n)).filter(Boolean));
  const oldKeySet = new Set(Array.from(sourceKeySet).filter((k) => k !== canonicalKey));

  const matchedReports = [];
  for (const r of (Array.isArray(reports) ? reports : [])) {
    if (!r || typeof r !== 'object') continue;
    if (isTrashedRecord(r) && String(r.status || '').toLowerCase() === 'deleted') continue;
    if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) continue;

    if (isSupplier) {
      if (String(r.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;
      const meta = (r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {};
      const candidates = [
        r.supplier_name,
        resolveCanonicalSupplierName(r, { fallback: '' }),
        meta?.supplier_pickup?.supplier_name,
        meta?.follow_up?.supplier_name
      ];
      const matchesOld = candidates.some((c) => {
        const k = normalizer(c);
        return k && (oldKeySet.has(k) || (sourceKeySet.has(k) && String(c || '').trim() !== cleanCanonical));
      });
      if (matchesOld) matchedReports.push(r);
    } else {
      if (String(r.rma_type || '').toLowerCase() !== 'customer_inbound') continue;
      const meta = (r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {};
      const cp = (meta.customer_pickup && typeof meta.customer_pickup === 'object') ? meta.customer_pickup : {};
      const stopNames = Array.isArray(cp.stops) ? cp.stops.map((s) => s?.destination_name || s?.destinationName) : [];
      const candidates = [r.store_branch, cp.destination_name, ...stopNames];
      const matchesOld = candidates.some((c) => {
        const k = normalizer(c);
        return k && (oldKeySet.has(k) || (sourceKeySet.has(k) && String(c || '').trim() !== cleanCanonical));
      });
      if (matchesOld) matchedReports.push(r);
    }
  }

  const matchedClaims = [];
  if (isSupplier) {
    for (const c of (Array.isArray(supplierClaims) ? supplierClaims : [])) {
      if (!c || typeof c !== 'object') continue;
      if (Boolean(isTestRecord(c)) !== Boolean(isTestMode)) continue;
      const rawName = String(c.supplier_name || c.supplierName || '').trim();
      const k = normalizer(rawName);
      if (k && (oldKeySet.has(k) || (sourceKeySet.has(k) && rawName !== cleanCanonical))) {
        matchedClaims.push(c);
      }
    }
  }

  const matchedCreditMemos = [];
  if (!isSupplier) {
    for (const m of (Array.isArray(creditMemos) ? creditMemos : [])) {
      if (!m || typeof m !== 'object') continue;
      if (Boolean(isTestRecord(m)) !== Boolean(isTestMode)) continue;
      const rawName = String(m.supplier_name || '').trim();
      const k = normalizer(rawName);
      const itemMatch = Array.isArray(m.consolidated_items) && m.consolidated_items.some((it) => {
        const ik = normalizer(it?.supplier_name);
        return ik && (oldKeySet.has(ik) || (sourceKeySet.has(ik) && String(it?.supplier_name || '').trim() !== cleanCanonical));
      });
      if (itemMatch || (k && (oldKeySet.has(k) || (sourceKeySet.has(k) && rawName !== cleanCanonical)))) {
        matchedCreditMemos.push(m);
      }
    }
  }

  // Live-only Saved Products catalog count (never touched in Test Mode)
  const matchedCatalogProducts = [];
  if (isSupplier && !isTestMode) {
    for (const p of (Array.isArray(catalogProducts) ? catalogProducts : [])) {
      if (!p || typeof p !== 'object') continue;
      const rawName = String(p.supplier_name || '').trim();
      const k = normalizer(rawName);
      if (k && (oldKeySet.has(k) || (sourceKeySet.has(k) && rawName !== cleanCanonical))) {
        matchedCatalogProducts.push(p);
      }
    }
  }

  let directoryConsolidation = null;
  if (cleanCanonical) {
    try {
      directoryConsolidation = isSupplier
        ? consolidateSupplierDirectoryEntries(directory, cleanCanonical, cleanSources)
        : consolidateCustomerDirectoryEntries(directory, cleanCanonical, cleanSources, { preferredAddress });
    } catch {
      directoryConsolidation = null;
    }
  }

  const weeklyOverridesMigration = isSupplier && weeklyReportConfig && cleanCanonical
    ? migrateWeeklySupplierReportOverrides(weeklyReportConfig, cleanSources, cleanCanonical)
    : { changed: false, migratedFrom: null, removedKeys: [] };

  return {
    entityType,
    isTestMode: Boolean(isTestMode),
    canonicalName: cleanCanonical,
    sourceNames: cleanSources,
    matchedReportsCount: matchedReports.length,
    sampleRmaNumbers: matchedReports.slice(0, 8).map((r) => r.rma_number || `#${r.id}`),
    matchedClaimsCount: matchedClaims.length,
    sampleClaimNumbers: matchedClaims.slice(0, 6).map((c) => c.claim_number || c.claimNumber),
    matchedCreditMemosCount: matchedCreditMemos.length,
    sampleCreditMemoNumbers: matchedCreditMemos.slice(0, 6).map((m) => m.credit_memo_number),
    matchedCatalogProductsCount: matchedCatalogProducts.length,
    directoryConsolidation,
    weeklyOverridesMigration
  };
}
