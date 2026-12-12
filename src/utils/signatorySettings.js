import { supabase } from '../supabaseClient.js';

/**
 * Official Form Signatories (`Finance Head` & `Warehouse Head`) managed exclusively in Admin Settings.
 * - Strictly separated between Live Production (`form_signatories_store`) and Test Mode (`test_form_signatories_store`).
 * - Operational modals, printable forms, PDFs, and emails display these as read-only values,
 *   distinct from each RMA's `Processed By` (processing staff member).
 */

export const FORM_SIGNATORIES_SETTINGS_KEY = 'form_signatories_store';
export const TEST_FORM_SIGNATORIES_SETTINGS_KEY = 'test_form_signatories_store';

export const FORM_SIGNATORIES_STORAGE_KEY = 'rma_portal_form_signatories_store';
export const TEST_FORM_SIGNATORIES_STORAGE_KEY = 'rma_portal_test_form_signatories_store';

export const DEFAULT_FORM_SIGNATORIES = Object.freeze({
  financeHead: 'Analiza B. Benoza',
  warehouseHead: ''
});

function getSettingsKey(isTestMode = false) {
  return isTestMode ? TEST_FORM_SIGNATORIES_SETTINGS_KEY : FORM_SIGNATORIES_SETTINGS_KEY;
}

function getStorageKey(isTestMode = false) {
  return isTestMode ? TEST_FORM_SIGNATORIES_STORAGE_KEY : FORM_SIGNATORIES_STORAGE_KEY;
}

export function normalizeSignatorySettings(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const hasFinanceField = Object.prototype.hasOwnProperty.call(obj, 'financeHead') || Object.prototype.hasOwnProperty.call(obj, 'finance_head');
  const rawFinance = hasFinanceField ? (obj.financeHead ?? obj.finance_head ?? '') : DEFAULT_FORM_SIGNATORIES.financeHead;
  const rawWarehouse = obj.warehouseHead ?? obj.warehouse_head ?? DEFAULT_FORM_SIGNATORIES.warehouseHead;
  return {
    financeHead: String(rawFinance ?? '').trim(),
    warehouseHead: String(rawWarehouse ?? '').trim()
  };
}

function readCachedSignatories(isTestMode = false) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_FORM_SIGNATORIES };
    }
    const raw = window.localStorage.getItem(getStorageKey(isTestMode));
    if (!raw) return { ...DEFAULT_FORM_SIGNATORIES };
    return normalizeSignatorySettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FORM_SIGNATORIES };
  }
}

function writeCachedSignatories(signatories, isTestMode = false) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(getStorageKey(isTestMode), JSON.stringify(signatories));
      window.dispatchEvent(
        new CustomEvent('rma-signatories-changed', {
          detail: { signatories, isTestMode: Boolean(isTestMode) }
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Synchronously returns cached signatory settings for the requested scope (Live or Test).
 * Strictly isolated: Test Mode never reads Live Mode values and vice versa.
 */
export function getSignatorySettings({ isTestMode = false } = {}) {
  return readCachedSignatories(Boolean(isTestMode));
}

/**
 * Loads saved signatory settings from Supabase `rma_settings` for the requested scope
 * and refreshes the local cache.
 */
export async function loadSignatorySettings({ isTestMode = false } = {}) {
  const testFlag = Boolean(isTestMode);
  try {
    if (supabase) {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', getSettingsKey(testFlag))
        .maybeSingle();

      if (!error && data?.value) {
        const normalized = normalizeSignatorySettings(data.value);
        writeCachedSignatories(normalized, testFlag);
        return normalized;
      }
    }
  } catch (err) {
    console.warn('Could not load signatory settings from Supabase:', err?.message || err);
  }
  return getSignatorySettings({ isTestMode: testFlag });
}

/**
 * Persists edited Finance Head & Warehouse Head to Supabase `rma_settings` and localStorage
 * for the requested scope (Live or Test, strictly isolated).
 */
export async function saveSignatorySettings(input, { isTestMode = false } = {}) {
  const testFlag = Boolean(isTestMode);
  const normalized = normalizeSignatorySettings(input);
  writeCachedSignatories(normalized, testFlag);

  if (supabase) {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('rma_settings')
      .upsert(
        {
          key: getSettingsKey(testFlag),
          value: {
            financeHead: normalized.financeHead,
            warehouseHead: normalized.warehouseHead,
            finance_head: normalized.financeHead,
            warehouse_head: normalized.warehouseHead,
            updated_at: nowIso
          },
          updated_at: nowIso
        },
        { onConflict: 'key' }
      );
    if (error) {
      throw new Error(error.message || 'Failed to save signatory settings to Supabase.');
    }
  }
  return normalized;
}

/**
 * Resets Finance Head & Warehouse Head for the requested scope back to factory defaults.
 */
export async function resetSignatorySettings({ isTestMode = false } = {}) {
  return saveSignatorySettings({ ...DEFAULT_FORM_SIGNATORIES }, { isTestMode });
}
