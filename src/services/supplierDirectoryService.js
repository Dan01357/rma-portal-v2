import { supabase } from '../supabaseClient';
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  SUPPLIER_DIRECTORY_STORAGE_KEY,
  TEST_SUPPLIER_DIRECTORY_STORAGE_KEY,
  isPlaceholderSupplierName,
  normalizeSupplierDirectoryKey,
  getSupplierDirectorySettingsKey,
  getSupplierDirectoryStorageKey,
  parseSupplierDirectoryValue,
  splitDirectoryEmails,
  isBlockedLiveDirectoryContact
} from '../utils/supplierDirectoryHelpers';
import { normalizePhMobileNumber } from '../utils/smsHelpers';
import { normalizeAliasesList } from '../utils/entityMergeHelpers';

export {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  SUPPLIER_DIRECTORY_STORAGE_KEY,
  TEST_SUPPLIER_DIRECTORY_STORAGE_KEY
};
export const SUPPLIER_DIRECTORY_EVENT = 'rma-supplier-directory-changed';

export function normalizeSupplierKey(name) {
  return normalizeSupplierDirectoryKey(name);
}

function normalizeEmailString(raw) {
  return splitDirectoryEmails(raw).join(', ');
}

function normalizeContactRecord(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const cleanName = String(entry.supplier_name || entry.supplierName || '').trim();
  if (isPlaceholderSupplierName(cleanName)) return null;
  const emailTo = normalizeEmailString(entry.email_to || entry.supplier_email_to || entry.to || '');
  const emailCc = normalizeEmailString(entry.email_cc || entry.supplier_email_cc || entry.cc || '');
  const contactPerson = String(entry.contact_person || entry.contactPerson || '').trim();
  const rawPhone = String(entry.contact_phone || entry.contactPhone || entry.phone || '').trim();
  const contactPhone = rawPhone.includes('@') ? '' : (normalizePhMobileNumber(rawPhone) || rawPhone);
  const notes = String(entry.notes || '').trim();
  const emailEnabled = entry.email_enabled !== false;
  const canonicalKey = normalizeSupplierKey(cleanName);
  const aliases = normalizeAliasesList(entry.aliases, canonicalKey, normalizeSupplierKey);
  const id = String(entry.id || `sup_${canonicalKey.replace(/[^a-z0-9]+/g, '_')}`).trim();
  const updatedAt = entry.updated_at || new Date().toISOString();

  return {
    id,
    supplier_name: cleanName,
    email_to: emailTo,
    email_cc: emailCc,
    contact_person: contactPerson,
    contact_phone: contactPhone,
    notes,
    email_enabled: emailEnabled,
    ...(aliases.length > 0 ? { aliases } : {}),
    updated_at: updatedAt
  };
}

function normalizeDirectoryList(raw, { isTestMode = false } = {}) {
  const arr = parseSupplierDirectoryValue(raw);
  const map = new Map();
  for (const item of arr) {
    const norm = normalizeContactRecord(item);
    if (!norm) continue;
    if (!isTestMode && isBlockedLiveDirectoryContact(norm.supplier_name, norm.email_to, norm.email_cc)) {
      continue;
    }
    const k = normalizeSupplierKey(norm.supplier_name);
    const existing = map.get(k);
    if (!existing) {
      map.set(k, norm);
    } else {
      const mergedAliases = normalizeAliasesList(
        [...(existing.aliases || []), ...(norm.aliases || [])],
        k,
        normalizeSupplierKey
      );
      map.set(k, {
        ...existing,
        ...norm,
        email_to: norm.email_to || existing.email_to,
        email_cc: norm.email_cc || existing.email_cc,
        contact_person: norm.contact_person || existing.contact_person,
        contact_phone: norm.contact_phone || existing.contact_phone,
        notes: norm.notes || existing.notes,
        ...(mergedAliases.length > 0 ? { aliases: mergedAliases } : {}),
        email_enabled: existing.email_enabled === false ? false : norm.email_enabled !== false
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));
}

const _directoryLoadCache = { live: null, test: null };
const _directoryLoadAt = { live: 0, test: 0 };
const _directoryInFlight = { live: null, test: null };
const DIRECTORY_LOAD_TTL_MS = 60_000;

function writeLocalCache(list, isTestMode = false, { forceDispatch = false } = {}) {
  const modeFlag = Boolean(isTestMode);
  const modeKey = modeFlag ? 'test' : 'live';
  const storageKey = getSupplierDirectoryStorageKey(modeFlag);
  _directoryLoadCache[modeKey] = Array.isArray(list) ? list : [];
  _directoryLoadAt[modeKey] = Date.now();
  try {
    if (typeof window !== 'undefined') {
      const nextJson = JSON.stringify(list);
      const prevJson = localStorage.getItem(storageKey);
      const changed = prevJson !== nextJson;
      if (changed) {
        localStorage.setItem(storageKey, nextJson);
      }
      if (changed || forceDispatch) {
        window.dispatchEvent(
          new CustomEvent(SUPPLIER_DIRECTORY_EVENT, {
            detail: { isTestMode: modeFlag, list }
          })
        );
      }
    }
  } catch (err) {
    console.warn('[supplierDirectoryService] Cache write warning:', err?.message || err);
  }
}

async function fetchDirectoryFromDb(isTestMode = false) {
  const modeFlag = Boolean(isTestMode);
  const settingsKey = getSupplierDirectorySettingsKey(modeFlag);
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
  const settingsKey = getSupplierDirectorySettingsKey(modeFlag);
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
      console.warn('[supplierDirectoryService] Supabase upsert warning:', error.message);
    }
  } catch (err) {
    console.warn('[supplierDirectoryService] Supabase upsert exception:', err?.message || err);
  }
  return normalized;
}

export const supplierDirectoryService = {
  getCachedDirectory({ isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const storageKey = getSupplierDirectoryStorageKey(modeFlag);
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

  async loadDirectory({ isTestMode = false, forceRefresh = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const modeKey = modeFlag ? 'test' : 'live';
    const now = Date.now();
    if (!forceRefresh && Array.isArray(_directoryLoadCache[modeKey]) && now - _directoryLoadAt[modeKey] < DIRECTORY_LOAD_TTL_MS) {
      return _directoryLoadCache[modeKey];
    }
    if (!forceRefresh && _directoryInFlight[modeKey]) {
      return _directoryInFlight[modeKey];
    }
    const task = (async () => {
      try {
        const dbList = await fetchDirectoryFromDb(modeFlag);
        if (Array.isArray(dbList)) {
          writeLocalCache(dbList, modeFlag);
          return dbList;
        }
      } catch (err) {
        console.warn('[supplierDirectoryService] Load warning:', err?.message || err);
      } finally {
        _directoryInFlight[modeKey] = null;
      }
      return this.getCachedDirectory({ isTestMode: modeFlag });
    })();
    _directoryInFlight[modeKey] = task;
    return task;
  },

  findBySupplierName(name, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const key = normalizeSupplierKey(name);
    if (!key || isPlaceholderSupplierName(key)) return null;
    const list = this.getCachedDirectory({ isTestMode: modeFlag });
    const exact = list.find((c) => normalizeSupplierKey(c.supplier_name) === key);
    if (exact) return exact;
    const aliasExact = list.find(
      (c) => Array.isArray(c.aliases) && c.aliases.some((a) => normalizeSupplierKey(a) === key)
    );
    if (aliasExact) return aliasExact;
    const compactKey = key.replace(/[^a-z0-9]/g, '');
    if (!compactKey) return null;
    return (
      list.find((c) => normalizeSupplierKey(c.supplier_name).replace(/[^a-z0-9]/g, '') === compactKey) ||
      list.find(
        (c) =>
          Array.isArray(c.aliases) &&
          c.aliases.some((a) => normalizeSupplierKey(a).replace(/[^a-z0-9]/g, '') === compactKey)
      ) ||
      null
    );
  },

  async replaceDirectory(nextList = [], { isTestMode = false } = {}) {
    return persistDirectoryToDb(nextList, Boolean(isTestMode));
  },

  async upsertContact(contact = {}, { explicitEdit = true, isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const cleanName = String(contact.supplier_name || contact.supplierName || '').trim();
    if (isPlaceholderSupplierName(cleanName)) {
      throw new Error('Please enter a valid Supplier / Company Name.');
    }
    const emailTo = normalizeEmailString(contact.email_to ?? contact.supplier_email_to ?? '');
    const emailCc = normalizeEmailString(contact.email_cc ?? contact.supplier_email_cc ?? '');
    const contactPerson = String(contact.contact_person ?? contact.contactPerson ?? '').trim();
    const rawPhone = String(contact.contact_phone ?? contact.contactPhone ?? contact.phone ?? '').trim();
    const contactPhone = rawPhone.includes('@') ? '' : (normalizePhMobileNumber(rawPhone) || rawPhone);
    const notes = String(contact.notes ?? '').trim();
    const hasExplicitEmailEnabled = typeof contact.email_enabled === 'boolean';

    // Never permit placeholder/test emails or test supplier names into Live Supplier Directory
    if (!modeFlag && isBlockedLiveDirectoryContact(cleanName, emailTo, emailCc)) {
      if (!explicitEdit) return null;
      throw new Error('Test or placeholder supplier names/emails (@example.com, *.local) cannot be saved in the Live Supplier Directory. Enable Test Mode Sandbox instead.');
    }

    let current = [];
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      current = Array.isArray(dbList) ? dbList : this.getCachedDirectory({ isTestMode: modeFlag });
    } catch {
      current = this.getCachedDirectory({ isTestMode: modeFlag });
    }

    const targetKey = normalizeSupplierKey(cleanName);
    const prevIdx = current.findIndex((c) => (contact.id && c.id === contact.id) || normalizeSupplierKey(c.supplier_name) === targetKey);
    const prev = prevIdx >= 0 ? current[prevIdx] : null;

    const merged = {
      id: (contact.id && String(contact.id).trim()) || prev?.id || `sup_${targetKey.replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
      supplier_name: cleanName,
      email_to: explicitEdit ? emailTo : (emailTo || prev?.email_to || ''),
      email_cc: explicitEdit ? emailCc : (emailCc || prev?.email_cc || ''),
      contact_person: explicitEdit ? contactPerson : (contactPerson || prev?.contact_person || ''),
      contact_phone: explicitEdit ? contactPhone : (contactPhone || prev?.contact_phone || ''),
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
      saved: persisted.find((c) => normalizeSupplierKey(c.supplier_name) === targetKey) || merged,
      directory: persisted
    };
  },

  async upsertFromSubmission({ supplier_name, supplier_email_to, supplier_email_cc, contact_phone }, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const cleanName = String(supplier_name || '').trim();
    const emailTo = normalizeEmailString(supplier_email_to || '');
    const emailCc = normalizeEmailString(supplier_email_cc || '');
    const rawPhone = String(contact_phone || '').trim();
    const cleanPhone = rawPhone.includes('@') ? '' : (normalizePhMobileNumber(rawPhone) || rawPhone);
    if (isPlaceholderSupplierName(cleanName) || (!emailTo && !emailCc && !cleanPhone)) {
      return null;
    }
    if (!modeFlag && isBlockedLiveDirectoryContact(cleanName, emailTo, emailCc)) {
      return null;
    }
    return this.upsertContact(
      {
        supplier_name: cleanName,
        email_to: emailTo,
        email_cc: emailCc,
        contact_phone: cleanPhone
      },
      { explicitEdit: false, isTestMode: modeFlag }
    );
  },

  /**
   * Idempotently ensures a supplier name exists in the active mode's Supplier Directory
   * (Live vs. Test strictly isolated). If already present, performs zero DB writes.
   * If absent, registers a stub entry (blank email) so admins can store its email once
   * and future RMAs will auto-populate it.
   */
  async ensureSupplierEntry(supplierName, { isTestMode = false, notes = 'Auto-discovered from Warehouse Receiving System' } = {}) {
    const modeFlag = Boolean(isTestMode);
    const cleanName = String(supplierName || '').trim();
    if (isPlaceholderSupplierName(cleanName)) return null;
    if (!modeFlag && isBlockedLiveDirectoryContact(cleanName, '', '')) return null;

    await this.loadDirectory({ isTestMode: modeFlag }).catch(() => { });
    const existing = this.findBySupplierName(cleanName, { isTestMode: modeFlag });
    if (existing) {
      return { saved: existing, created: false };
    }

    const res = await this.upsertContact(
      {
        supplier_name: cleanName,
        email_to: '',
        email_cc: '',
        notes
      },
      { explicitEdit: false, isTestMode: modeFlag }
    );
    return res ? { saved: res.saved, created: true, directory: res.directory } : null;
  },

  async deleteContact(idOrName, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const rawKey = normalizeSupplierKey(idOrName);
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
      (c) => c.id !== idTarget && normalizeSupplierKey(c.supplier_name) !== rawKey
    );
    return persistDirectoryToDb(filtered, modeFlag);
  },

  async setEmailEnabled(idOrName, enabled, { isTestMode = false } = {}) {
    const modeFlag = Boolean(isTestMode);
    const rawKey = normalizeSupplierKey(idOrName);
    const idTarget = String(idOrName || '').trim();
    if (!idTarget) return this.getCachedDirectory({ isTestMode: modeFlag });

    let current = this.getCachedDirectory({ isTestMode: modeFlag });
    try {
      const dbList = await fetchDirectoryFromDb(modeFlag);
      if (Array.isArray(dbList)) current = dbList;
    } catch {}

    const nextList = current.map((c) => {
      if (c.id === idTarget || normalizeSupplierKey(c.supplier_name) === rawKey) {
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
   * Idempotent backfill: scans existing rma_reports (strictly filtered by isTestMode)
   * and auto-saves any supplier_name + email_to/email_cc pairs not yet in the directory.
   * Never overwrites manually edited entries that already have emails.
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
      const k = normalizeSupplierKey(c.supplier_name);
      if (k) {
        byKey.set(k, c);
        if (Array.isArray(c.aliases)) {
          c.aliases.forEach((a) => {
            const ak = normalizeSupplierKey(a);
            if (ak && !aliasToCanonicalKey.has(ak)) aliasToCanonicalKey.set(ak, k);
          });
        }
      }
    });

    const { data: rows, error } = await supabase
      .from('rma_reports')
      .select('rma_type, supplier_name, rma_number, notes, ai_document_metadata, created_at')
      .eq('rma_type', 'supplier_outbound')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error || !Array.isArray(rows)) {
      return { added: 0, updated: 0, directory: existing };
    }

    let added = 0;
    let updated = 0;
    const nowIso = new Date().toISOString();

    for (const row of rows) {
      if (row?.rma_type !== 'supplier_outbound') continue;
      const meta = (row?.ai_document_metadata && typeof row.ai_document_metadata === 'object')
        ? row.ai_document_metadata
        : {};
      const rowIsTest = Boolean(
        meta.is_test === true ||
        meta.test_mode === true ||
        String(row?.notes || '').includes('[TEST_MODE]') ||
        String(row?.rma_number || '').toUpperCase().includes('-TEST-')
      );
      if (rowIsTest !== modeFlag) continue;

      const supName = String(
        row.supplier_name ||
        meta?.follow_up?.supplier_name ||
        meta?.supplier_pickup?.supplier_name ||
        ''
      ).trim();
      if (isPlaceholderSupplierName(supName)) continue;

      const emailTo = normalizeEmailString(
        meta?.follow_up?.supplier_email_to ||
        meta?.supplier_pickup?.supplier_email_to ||
        ''
      );
      const emailCc = normalizeEmailString(
        meta?.follow_up?.supplier_email_cc ||
        meta?.supplier_pickup?.supplier_email_cc ||
        ''
      );
      const rawPhone = String(
        meta?.follow_up?.supplier_contact_phone ||
        meta?.supplier_pickup?.contact_phone ||
        ''
      ).trim();
      const contactPhone = rawPhone.includes('@')
        ? ''
        : (normalizePhMobileNumber(rawPhone) || rawPhone);
      if (!emailTo && !emailCc && !contactPhone) continue;
      if (!modeFlag && isBlockedLiveDirectoryContact(supName, emailTo, emailCc)) continue;

      const rawKey = normalizeSupplierKey(supName);
      if (!rawKey) continue;
      const key = aliasToCanonicalKey.get(rawKey) || rawKey;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, {
          id: `sup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          supplier_name: supName,
          email_to: emailTo,
          email_cc: emailCc,
          contact_person: '',
          contact_phone: contactPhone,
          notes: 'Auto-synced from existing RMA records',
          created_at: nowIso,
          updated_at: nowIso
        });
        added += 1;
      } else if ((!prev.email_to && emailTo) || (!prev.email_cc && emailCc) || (!prev.contact_phone && contactPhone)) {
        byKey.set(key, {
          ...prev,
          email_to: prev.email_to || emailTo,
          email_cc: prev.email_cc || emailCc,
          contact_phone: prev.contact_phone || contactPhone,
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
