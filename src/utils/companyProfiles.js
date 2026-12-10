import { supabase } from '../supabaseClient.js';

/**
 * Official Operating Company Profiles for ALL Printable Forms:
 * - Supplier Debit Claim & Pickup Validation Form
 * - Supplier Replacement / Exchange & Pickup Form
 * - Customer Buffer Replacement & Handover Form
 * - Customer Credit Memo / Return Handover Form & Finance Credit Memo Voucher
 *
 * Addresses are editable in Admin Settings (persisted to Supabase `rma_settings`
 * key `company_profiles_store` + localStorage cache) with built-in defaults below.
 */

export const COMPANY_PROFILES_SETTINGS_KEY = 'company_profiles_store';
export const COMPANY_PROFILES_STORAGE_KEY = 'rma_portal_company_profiles_store';

export const DEFAULT_COMPANY_PROFILES = [
  {
    name: 'Pingcon Marketing Corporation',
    shortLabel: 'PINGCON',
    address: '73 Kaingin Road Apolonio Samson 1106 Quezon City'
  },
  {
    name: 'Keysys, Inc.',
    shortLabel: 'KEYSYS',
    address: '37 Insurance St. Brgy Sangandaan Quezon City, 1116'
  },
  {
    name: 'A2Z2GO Marketing Corp.',
    shortLabel: 'A2Z2GO',
    address: '37 Insurance St. Brgy Sangandaan Quezon City, 1116'
  },
  {
    name: 'Bonita Tissue Clean Corp.',
    shortLabel: 'BONITA',
    address: 'Lot 4 1st Metro Industrial Compound Baesa 1106 Quezon City'
  }
];

function mergeWithDefaults(overrides) {
  if (!Array.isArray(overrides) || overrides.length === 0) {
    return DEFAULT_COMPANY_PROFILES.map((c) => ({ ...c }));
  }
  return DEFAULT_COMPANY_PROFILES.map((def) => {
    const match = overrides.find(
      (item) =>
        item &&
        (String(item.shortLabel || '').trim().toUpperCase() === def.shortLabel ||
          String(item.name || '').trim().toLowerCase() === def.name.toLowerCase())
    );
    return {
      name: String(match?.name || def.name).trim() || def.name,
      shortLabel: def.shortLabel,
      address: String(match?.address ?? def.address).trim() || def.address
    };
  });
}

function readCachedProfiles() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_COMPANY_PROFILES.map((c) => ({ ...c }));
    }
    const raw = window.localStorage.getItem(COMPANY_PROFILES_STORAGE_KEY);
    if (!raw) return DEFAULT_COMPANY_PROFILES.map((c) => ({ ...c }));
    const parsed = JSON.parse(raw);
    return mergeWithDefaults(Array.isArray(parsed) ? parsed : parsed?.profiles);
  } catch {
    return DEFAULT_COMPANY_PROFILES.map((c) => ({ ...c }));
  }
}

function writeCachedProfiles(profiles) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(COMPANY_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
      window.dispatchEvent(new CustomEvent('rma-company-profiles-changed', { detail: { profiles } }));
    }
  } catch {
    // Ignore storage quota errors
  }
}

let liveProfilesCache = readCachedProfiles();

// Backward-compatible exported array reference (mutated in-place on load/save so existing imports stay fresh)
export const COMPANY_PROFILES = liveProfilesCache;

function syncExportedArray(nextProfiles) {
  liveProfilesCache = nextProfiles;
  COMPANY_PROFILES.splice(0, COMPANY_PROFILES.length, ...nextProfiles);
}

export const DEFAULT_COMPANY_NAME = DEFAULT_COMPANY_PROFILES[0].name;

/**
 * Returns the latest active company profiles (including any admin-edited addresses).
 */
export function getCompanyProfiles() {
  const latest = readCachedProfiles();
  syncExportedArray(latest);
  return latest;
}

/**
 * Loads saved company addresses from Supabase `rma_settings` and updates local cache.
 */
export async function loadCompanyProfiles() {
  try {
    if (supabase) {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', COMPANY_PROFILES_SETTINGS_KEY)
        .maybeSingle();

      if (!error && data?.value) {
        const list = Array.isArray(data.value) ? data.value : data.value?.profiles;
        const merged = mergeWithDefaults(list);
        syncExportedArray(merged);
        writeCachedProfiles(merged);
        return merged;
      }
    }
  } catch (err) {
    console.warn('Could not load company profiles from Supabase:', err?.message || err);
  }
  return getCompanyProfiles();
}

/**
 * Persists edited company profiles/addresses to Supabase `rma_settings` and localStorage.
 */
export async function saveCompanyProfiles(profilesInput) {
  const merged = mergeWithDefaults(profilesInput);
  syncExportedArray(merged);
  writeCachedProfiles(merged);

  if (supabase) {
    const { error } = await supabase
      .from('rma_settings')
      .upsert(
        {
          key: COMPANY_PROFILES_SETTINGS_KEY,
          value: { profiles: merged, updated_at: new Date().toISOString() },
          updated_at: new Date().toISOString()
        },
        { onConflict: 'key' }
      );
    if (error) {
      throw new Error(error.message || 'Failed to save company addresses to Supabase.');
    }
  }
  return merged;
}

/**
 * Resets all 4 operating company addresses back to their factory defaults.
 */
export async function resetCompanyProfiles() {
  return saveCompanyProfiles(DEFAULT_COMPANY_PROFILES);
}

/**
 * Resolves a company name (or metadata object) into its full profile { name, shortLabel, address }.
 * Always reads the latest saved company addresses.
 */
export function resolveCompanyProfile(input) {
  const activeProfiles = getCompanyProfiles();
  const rawName = typeof input === 'string'
    ? input
    : (
        input?.our_company_name ||
        input?.ourCompanyName ||
        input?.company_name ||
        input?.company ||
        ''
      );
  const clean = String(rawName || '').trim().toLowerCase();
  if (clean) {
    const exact = activeProfiles.find((c) => c.name.toLowerCase() === clean);
    if (exact) return exact;
    const partial = activeProfiles.find(
      (c) => clean.includes(c.shortLabel.toLowerCase()) || c.name.toLowerCase().includes(clean)
    );
    if (partial) return partial;
  }
  return activeProfiles[0];
}
