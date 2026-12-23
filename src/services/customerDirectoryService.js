import { supabase } from '../supabaseClient';
import {
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY,
  isPlaceholderCustomerName,
  normalizeCustomerDirectoryKey,
  getCustomerDirectorySettingsKey,
  getCustomerDirectoryStorageKey,
  parseCustomerDirectoryValue,
  splitDirectoryEmails,
  isBlockedLiveCustomerContact
} from '../utils/customerDirectoryHelpers';
import { normalizePhMobileNumber } from '../utils/smsHelpers';
import { normalizeAliasesList } from '../utils/entityMergeHelpers';

export {
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY
};
export const CUSTOMER_DIRECTORY_EVENT = 'rma-customer-directory-changed';

export function normalizeCustomerKey(name) {
  return normalizeCustomerDirectoryKey(name);
}

function normalizeEmailString(raw) {
  return splitDirectoryEmails(raw).join(', ');
}

function normalizeCustomerRecord(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const cleanName = String(
    entry.customer_name || entry.customerName || entry.store_branch || entry.name || ''
  ).trim();
  if (isPlaceholderCustomerName(cleanName)) return null;

  const pickupAddress = String(
    entry.pickup_address || entry.pickupAddress || entry.destination_address || entry.address || ''
  ).trim();
  const contactPerson = String(
    entry.contact_person || entry.contactPerson || entry.destination_contact_person || ''
  ).trim();
  const rawContactEmail = String(
    entry.contact_email || entry.contactEmail || entry.destination_contact_email || ''
  ).trim();
  const rawContactPhone = String(
    entry.contact_phone || entry.contactPhone || entry.destination_contact_phone || entry.phone || ''
  ).trim();
  const legacyEmailFromPhone = rawContactPhone.includes('@') ? rawContactPhone : '';
  const contactPhone = rawContactPhone.includes('@')
    ? ''
    : (normalizePhMobileNumber(rawContactPhone) || rawContactPhone);
  const rawEmailTo = normalizeEmailString(
    entry.email_to || entry.customer_email_to || entry.to || ''
  );
  // Backward-compatible read fallback: fold legacy contact_email into email_to when email_to is blank
  const emailTo = rawEmailTo || normalizeEmailString(rawContactEmail || legacyEmailFromPhone);
  const contactEmail = rawContactEmail;
  const emailCc = normalizeEmailString(
    entry.email_cc || entry.customer_email_cc || entry.cc || ''
  );
  const notes = String(entry.notes || '').trim();
  const emailEnabled = entry.email_enabled !== false;
  const canonicalKey = normalizeCustomerKey(cleanName);
  const aliases = normalizeAliasesList(entry.aliases, canonicalKey, normalizeCustomerKey);
  const id = String(
    entry.id || `cust_${canonicalKey.replace(/[^a-z0-9]+/g, '_')}`
  ).trim();
  const updatedAt = entry.updated_at || new Date().toISOString();

  return {
    id,
    customer_name: cleanName,
    pickup_address: pickupAddress,
    contact_person: contactPerson,
    contact_email: contactEmail,
    contact_phone: contactPhone,
    email_to: emailTo,
    email_cc: emailCc,
    notes,
    email_enabled: emailEnabled,
    ...(aliases.length > 0 ? { aliases } : {}),
    updated_at: updatedAt
  };
}

function normalizeDirectoryList(raw, { isTestMode = false } = {}) {
  const arr = parseCustomerDirectoryValue(raw);
  const map = new Map();
  for (const item of arr) {
    const norm = normalizeCustomerRecord(item);
    if (!norm) continue;
    if (!isTestMode && isBlockedLiveCustomerContact(norm.customer_name, norm.email_to, norm.email_cc, norm.contact_email)) {
      continue;
    }
    const k = normalizeCustomerKey(norm.customer_name);
    const existing = map.get(k);
    if (!existing) {
      map.set(k, norm);
    } else {
      const mergedAliases = normalizeAliasesList(
        [...(existing.aliases || []), ...(norm.aliases || [])],
        k,
        normalizeCustomerKey
      );
      map.set(k, {
        ...existing,
        ...norm,
        pickup_address: norm.pickup_address || existing.pickup_address,
        contact_person: norm.contact_person || existing.contact_person,
        contact_email: norm.contact_email || existing.contact_email,
        contact_phone: norm.contact_phone || existing.contact_phone,
        email_to: norm.email_to || existing.email_to,
        email_cc: norm.email_cc || existing.email_cc,
        notes: norm.notes || existing.notes,
        ...(mergedAliases.length > 0 ? { aliases: mergedAliases } : {}),
        email_enabled: existing.email_enabled === false ? false : norm.email_enabled !== false
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.customer_name.localeCompare(b.customer_name));
}

function writeLocalCache(list, isTestMode = false) {
  const modeFlag = Boolean(isTestMode);
  const storageKey = getCustomerDirectoryStorageKey(modeFlag);
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(list));
      window.dispatchEvent(
        new CustomEvent(CUSTOMER_DIRECTORY_EVENT, {
          detail: { isTestMode: modeFlag, list }
        })
      );
    }
  } catch (err) {
    console.warn('[customerDirectoryService] Cache write warning:', err?.message || err);
  }
}

async function fetchDirectoryFromDb(isTestMode = false) {
  const modeFlag = Boolean(isTestMode);
  const settingsKey = getCustomerDirectorySettingsKey(modeFlag);
  const { data, error } = await supabase
    .from('rma_settings')
    .select('value')
    .eq('key', settingsKey)
    .maybeSingle();

  if (!error && data && (Array.isArray(data.value) || typeof data.value === 'string')) {
    return normalizeDirectoryList(data.value, { isTestMode: modeFlag });
  }
  return null;
}

async function persistDirectoryToDb(list, isTestMode = false) {
  const modeFlag = Boolean(isTestMode);
  const settingsKey = getCustomerDirectorySettingsKey(modeFlag);
  const normalized = normalizeDirectoryList(list, { isTestMode: modeFlag });
  writeLocalCache(normalized, modeFlag);
  try {
    const { error } = await supabase
      .from('rma_settings')
      .upsert(
        {
          key: settingsKey,
          value: normalized,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'key' }
      );
    if (error) {
      console.warn('[customerDirectoryService] Supabase upsert warning:', error.message);
    }
  } catch (err) {
    console.warn('[customerDirectoryService] Supabase upsert exception:', err?.message || err);
  }
  return normalized;
}

export const customerDirectoryService = {
  getCachedDirectory({ isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const storageKey = getCustomerDirectoryStorageKey(modeFlag);
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          return normalizeDirectoryList(raw, { isTestMode: modeFlag });
        }
      }
    } catch {}
    return [];
  },

  async loadDirectory({ isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      if (Array.isArray(dbList)) {
        writeLocalCache(dbList, modeFlag);
        return dbList;
      }
    } catch (err) {
      console.warn('[customerDirectoryService] Load warning:', err?.message || err);
    }
    return this.getCachedDirectory({ isTestMode: modeFlag });
  },

  findByCustomerName(name, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const key = normalizeCustomerKey(name);
    if (!key || isPlaceholderCustomerName(key)) return null;
    const list = this.getCachedDirectory({ isTestMode: modeFlag });
    const exact = list.find((c) => normalizeCustomerKey(c.customer_name) === key);
    if (exact) return exact;
    const aliasExact = list.find(
      (c) => Array.isArray(c.aliases) && c.aliases.some((a) => normalizeCustomerKey(a) === key)
    );
    if (aliasExact) return aliasExact;
    const compactKey = key.replace(/[^a-z0-9]/g, '');
    if (!compactKey) return null;
    return (
      list.find((c) => normalizeCustomerKey(c.customer_name).replace(/[^a-z0-9]/g, '') === compactKey) ||
      list.find(
        (c) =>
          Array.isArray(c.aliases) &&
          c.aliases.some((a) => normalizeCustomerKey(a).replace(/[^a-z0-9]/g, '') === compactKey)
      ) ||
      null
    );
  },

  async replaceDirectory(nextList = [], { isTestMode = false } = {}) {
    return persistDirectoryToDb(nextList, Boolean(isTestMode));
  },

  async upsertContact(contact = {}, { explicitEdit = true, isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const cleanName = String(
      contact.customer_name || contact.customerName || contact.store_branch || ''
    ).trim();
    if (isPlaceholderCustomerName(cleanName)) {
      throw new Error('Please enter a valid Customer / Company / Store Name.');
    }

    const pickupAddress = String(
      contact.pickup_address ?? contact.pickupAddress ?? contact.destination_address ?? ''
    ).trim();
    const contactPerson = String(
      contact.contact_person ?? contact.contactPerson ?? contact.destination_contact_person ?? ''
    ).trim();
    const contactEmail = String(
      contact.contact_email ?? contact.contactEmail ?? contact.destination_contact_email ?? ''
    ).trim();
    const rawPhone = String(
      contact.contact_phone ?? contact.contactPhone ?? contact.destination_contact_phone ?? ''
    ).trim();
    const contactPhone = rawPhone.includes('@')
      ? ''
      : (normalizePhMobileNumber(rawPhone) || rawPhone);
    const emailTo = normalizeEmailString(contact.email_to ?? contact.customer_email_to ?? '');
    const emailCc = normalizeEmailString(contact.email_cc ?? contact.customer_email_cc ?? '');
    const notes = String(contact.notes ?? '').trim();
    const hasExplicitEmailEnabled = typeof contact.email_enabled === 'boolean';

    if (!modeFlag && isBlockedLiveCustomerContact(cleanName, emailTo, emailCc, contactEmail)) {
      if (!explicitEdit) return null;
      throw new Error(
        'Test or placeholder customer names/emails (@example.com, *.local) cannot be saved in the Live Customer Directory. Enable Test Mode Sandbox instead.'
      );
    }

    let current = [];
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      current = Array.isArray(dbList) ? dbList : this.getCachedDirectory({ isTestMode: modeFlag });
    } catch {
      current = this.getCachedDirectory({ isTestMode: modeFlag });
    }

    const targetKey = normalizeCustomerKey(cleanName);
    const prevIdx = current.findIndex(
      (c) => (contact.id && c.id === contact.id) || normalizeCustomerKey(c.customer_name) === targetKey
    );
    const prev = prevIdx >= 0 ? current[prevIdx] : null;

    const merged = {
      id:
        (contact.id && String(contact.id).trim()) ||
        prev?.id ||
        `cust_${targetKey.replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
      customer_name: cleanName,
      pickup_address: explicitEdit ? pickupAddress : (pickupAddress || prev?.pickup_address || ''),
      contact_person: explicitEdit ? contactPerson : (contactPerson || prev?.contact_person || ''),
      contact_email: explicitEdit ? contactEmail : (contactEmail || prev?.contact_email || ''),
      contact_phone: explicitEdit ? contactPhone : (contactPhone || prev?.contact_phone || ''),
      email_to: explicitEdit ? emailTo : (emailTo || prev?.email_to || ''),
      email_cc: explicitEdit ? emailCc : (emailCc || prev?.email_cc || ''),
      notes: explicitEdit ? notes : (notes || prev?.notes || ''),
      email_enabled: hasExplicitEmailEnabled
        ? contact.email_enabled
        : (prev ? prev.email_enabled !== false : true),
      updated_at: new Date().toISOString()
    };

    const nextList = [...current];
    if (prevIdx >= 0) {
      nextList[prevIdx] = merged;
    } else {
      nextList.push(merged);
    }

    const persisted = await persistDirectoryToDb(nextList, modeFlag);
    return {
      saved: persisted.find((c) => normalizeCustomerKey(c.customer_name) === targetKey) || merged,
      directory: persisted
    };
  },

  async upsertFromDispatch(
    {
      customer_name,
      pickup_address,
      contact_person,
      contact_email,
      contact_phone,
      customer_email_to,
      customer_email_cc,
      notes
    } = {},
    { isTestMode = false } = {}
  ) {
    const modeFlag = Boolean(isTestMode);
    const cleanName = String(customer_name || '').trim();
    const cleanAddr = String(pickup_address || '').trim();
    const cleanContactEmail = String(contact_email || '').trim();
    const cleanPhoneRaw = String(contact_phone || '').trim();
    const cleanPhone = cleanPhoneRaw.includes('@')
      ? ''
      : (normalizePhMobileNumber(cleanPhoneRaw) || cleanPhoneRaw);
    const emailTo = normalizeEmailString(customer_email_to || '');
    const emailCc = normalizeEmailString(customer_email_cc || '');
    if (isPlaceholderCustomerName(cleanName) || (!cleanAddr && !cleanContactEmail && !cleanPhone && !emailTo && !emailCc)) {
      return null;
    }
    if (!modeFlag && isBlockedLiveCustomerContact(cleanName, emailTo, emailCc, cleanContactEmail)) {
      return null;
    }
    return this.upsertContact(
      {
        customer_name: cleanName,
        pickup_address: cleanAddr,
        contact_person: String(contact_person || '').trim(),
        contact_email: cleanContactEmail,
        contact_phone: cleanPhone,
        email_to: emailTo,
        email_cc: emailCc,
        notes: String(notes || '').trim()
      },
      { explicitEdit: false, isTestMode: modeFlag }
    );
  },

  async upsertFromSubmission(
    {
      customer_name,
      pickup_address,
      contact_person,
      contact_email,
      contact_phone,
      email_to,
      email_cc,
      customer_email_to,
      customer_email_cc,
      notes
    } = {},
    { isTestMode = false } = {}
  ) {
    return this.upsertFromDispatch(
      {
        customer_name,
        pickup_address,
        contact_person,
        contact_email,
        contact_phone,
        customer_email_to: email_to ?? customer_email_to ?? '',
        customer_email_cc: email_cc ?? customer_email_cc ?? '',
        notes
      },
      { isTestMode }
    );
  },

  /**
   * Batched upsert for multi-stop dispatches: performs 1 DB read + 1 DB write
   * for all customer stops instead of N separate Supabase round-trips.
   */
  async upsertContactsBatch(entries = [], { explicitEdit = false, isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const list = (Array.isArray(entries) ? entries : []).filter(Boolean);
    if (list.length === 0) {
      return { savedByKey: new Map(), directory: this.getCachedDirectory({ isTestMode: modeFlag }) };
    }

    let current = [];
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      current = Array.isArray(dbList) ? dbList : this.getCachedDirectory({ isTestMode: modeFlag });
    } catch {
      current = this.getCachedDirectory({ isTestMode: modeFlag });
    }

    const nextList = [...current];
    const touchedKeys = [];

    for (const raw of list) {
      const cleanName = String(
        raw.customer_name || raw.customerName || raw.store_branch || ''
      ).trim();
      if (isPlaceholderCustomerName(cleanName)) continue;

      const pickupAddress = String(
        raw.pickup_address ?? raw.pickupAddress ?? raw.destination_address ?? ''
      ).trim();
      const contactPerson = String(
        raw.contact_person ?? raw.contactPerson ?? raw.destination_contact_person ?? ''
      ).trim();
      const contactEmail = String(
        raw.contact_email ?? raw.contactEmail ?? raw.destination_contact_email ?? ''
      ).trim();
      const rawPhone = String(
        raw.contact_phone ?? raw.contactPhone ?? raw.destination_contact_phone ?? ''
      ).trim();
      const contactPhone = rawPhone.includes('@')
        ? ''
        : (normalizePhMobileNumber(rawPhone) || rawPhone);
      const emailTo = normalizeEmailString(raw.email_to ?? raw.customer_email_to ?? '');
      const emailCc = normalizeEmailString(raw.email_cc ?? raw.customer_email_cc ?? '');
      const notes = String(raw.notes ?? '').trim();

      if (!pickupAddress && !contactEmail && !contactPhone && !emailTo && !emailCc) continue;
      if (!modeFlag && isBlockedLiveCustomerContact(cleanName, emailTo, emailCc, contactEmail)) continue;

      const targetKey = normalizeCustomerKey(cleanName);
      const prevIdx = nextList.findIndex(
        (c) => (raw.id && c.id === raw.id) || normalizeCustomerKey(c.customer_name) === targetKey
      );
      const prev = prevIdx >= 0 ? nextList[prevIdx] : null;
      const merged = {
        id:
          (raw.id && String(raw.id).trim()) ||
          prev?.id ||
          `cust_${targetKey.replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
        customer_name: cleanName,
        pickup_address: explicitEdit ? pickupAddress : (pickupAddress || prev?.pickup_address || ''),
        contact_person: explicitEdit ? contactPerson : (contactPerson || prev?.contact_person || ''),
        contact_email: explicitEdit ? contactEmail : (contactEmail || prev?.contact_email || ''),
        contact_phone: explicitEdit ? contactPhone : (contactPhone || prev?.contact_phone || ''),
        email_to: explicitEdit ? emailTo : (emailTo || prev?.email_to || ''),
        email_cc: explicitEdit ? emailCc : (emailCc || prev?.email_cc || ''),
        notes: explicitEdit ? notes : (notes || prev?.notes || ''),
        email_enabled:
          typeof raw.email_enabled === 'boolean'
            ? raw.email_enabled
            : (prev ? prev.email_enabled !== false : true),
        updated_at: new Date().toISOString()
      };

      if (prevIdx >= 0) {
        nextList[prevIdx] = merged;
      } else {
        nextList.push(merged);
      }
      touchedKeys.push(targetKey);
    }

    if (touchedKeys.length === 0) {
      return { savedByKey: new Map(), directory: current };
    }

    const persisted = await persistDirectoryToDb(nextList, modeFlag);
    const savedByKey = new Map();
    for (const k of touchedKeys) {
      const found = persisted.find((c) => normalizeCustomerKey(c.customer_name) === k);
      if (found) savedByKey.set(k, found);
    }
    return { savedByKey, directory: persisted };
  },

  async deleteContact(idOrName, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const rawKey = normalizeCustomerKey(idOrName);
    const idTarget = String(idOrName || '').trim();
    if (!idTarget) return this.getCachedDirectory({ isTestMode: modeFlag });

    let current = this.getCachedDirectory({ isTestMode: modeFlag });
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      if (Array.isArray(dbList)) {
        current = dbList;
      }
    } catch {}

    const filtered = current.filter(
      (c) => c.id !== idTarget && normalizeCustomerKey(c.customer_name) !== rawKey
    );
    return persistDirectoryToDb(filtered, modeFlag);
  },

  async setEmailEnabled(idOrName, enabled, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const rawKey = normalizeCustomerKey(idOrName);
    const idTarget = String(idOrName || '').trim();
    if (!idTarget) return this.getCachedDirectory({ isTestMode: modeFlag });

    let current = this.getCachedDirectory({ isTestMode: modeFlag });
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      if (Array.isArray(dbList)) current = dbList;
    } catch {}

    const nextList = current.map((c) => {
      if (c.id === idTarget || normalizeCustomerKey(c.customer_name) === rawKey) {
        return {
          ...c,
          email_enabled: Boolean(enabled),
          updated_at: new Date().toISOString()
        };
      }
      return c;
    });
    return persistDirectoryToDb(nextList, modeFlag);
  },

  /**
   * Idempotent backfill: scans existing customer_inbound rma_reports (strictly filtered by isTestMode)
   * and auto-saves any customer/store + pickup address / email pairs not yet in the directory.
   * Never overwrites manually edited entries.
   */
  async backfillFromReports({ isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    let existing = this.getCachedDirectory({ isTestMode: modeFlag });
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      if (Array.isArray(dbList)) existing = dbList;
    } catch {}

    const byKey = new Map();
    const aliasToCanonicalKey = new Map();
    existing.forEach((c) => {
      const k = normalizeCustomerKey(c.customer_name);
      if (k) {
        byKey.set(k, c);
        if (Array.isArray(c.aliases)) {
          c.aliases.forEach((a) => {
            const ak = normalizeCustomerKey(a);
            if (ak && !aliasToCanonicalKey.has(ak)) aliasToCanonicalKey.set(ak, k);
          });
        }
      }
    });

    const { data: rows, error } = await supabase
      .from('rma_reports')
      .select('rma_type, store_branch, reporter_name, ae_email, rma_number, notes, ai_document_metadata, created_at')
      .eq('rma_type', 'customer_inbound')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error || !Array.isArray(rows)) {
      return { added: 0, updated: 0, directory: existing };
    }

    let added = 0;
    let updated = 0;
    const nowIso = new Date().toISOString();

    for (const row of rows) {
      if (row?.rma_type !== 'customer_inbound') continue;
      const meta =
        row?.ai_document_metadata && typeof row.ai_document_metadata === 'object'
          ? row.ai_document_metadata
          : {};
      const rowIsTest = Boolean(
        meta.is_test === true ||
          meta.test_mode === true ||
          String(row?.notes || '').includes('[TEST_MODE]') ||
          String(row?.rma_number || '').toUpperCase().includes('-TEST-')
      );
      if (rowIsTest !== modeFlag) continue;

      const pickupMeta =
        meta?.customer_pickup && typeof meta.customer_pickup === 'object' ? meta.customer_pickup : {};
      const custName = String(
        pickupMeta.destination_name || row.store_branch || ''
      ).trim();
      if (isPlaceholderCustomerName(custName)) continue;

      const pickupAddress = String(pickupMeta.destination_address || meta?.supplier_pickup?.customer_address || '').trim();
      const contactPerson = String(pickupMeta.destination_contact_person || '').trim();
      const contactEmail = String(pickupMeta.destination_contact_email || '').trim();
      const rawContactPhone = String(
        pickupMeta.destination_contact_phone || meta?.supplier_pickup?.contact_phone || ''
      ).trim();
      const contactPhone = rawContactPhone.includes('@')
        ? ''
        : (normalizePhMobileNumber(rawContactPhone) || rawContactPhone);
      const emailTo = normalizeEmailString(
        pickupMeta.customer_email_to || meta?.supplier_pickup?.customer_email_to || row.ae_email || ''
      );
      const emailCc = normalizeEmailString(
        pickupMeta.customer_email_cc || meta?.supplier_pickup?.customer_email_cc || ''
      );
      if (!pickupAddress && !contactEmail && !contactPhone && !emailTo && !emailCc) continue;
      if (!modeFlag && isBlockedLiveCustomerContact(custName, emailTo, emailCc, contactEmail)) continue;

      const rawKey = normalizeCustomerKey(custName);
      if (!rawKey) continue;
      const key = aliasToCanonicalKey.get(rawKey) || rawKey;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, {
          id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          customer_name: custName,
          pickup_address: pickupAddress,
          contact_person: contactPerson,
          contact_email: contactEmail,
          contact_phone: contactPhone,
          email_to: emailTo,
          email_cc: emailCc,
          notes: 'Auto-synced from existing Customer RMAs',
          updated_at: nowIso
        });
        added += 1;
      } else if (
        (!prev.pickup_address && pickupAddress) ||
        (!prev.email_to && emailTo) ||
        (!prev.email_cc && emailCc) ||
        (!prev.contact_person && contactPerson) ||
        (!prev.contact_email && contactEmail) ||
        (!prev.contact_phone && contactPhone)
      ) {
        byKey.set(key, {
          ...prev,
          pickup_address: prev.pickup_address || pickupAddress,
          contact_person: prev.contact_person || contactPerson,
          contact_email: prev.contact_email || contactEmail,
          contact_phone: prev.contact_phone || contactPhone,
          email_to: prev.email_to || emailTo,
          email_cc: prev.email_cc || emailCc,
          updated_at: nowIso
        });
        updated += 1;
      }
    }

    if (added > 0 || updated > 0) {
      const nextList = Array.from(byKey.values());
      const persisted = await persistDirectoryToDb(nextList, modeFlag);
      return { added, updated, directory: persisted };
    }

    return { added: 0, updated: 0, directory: existing };
  }
};
