import { supabase } from '../supabaseClient';
import {
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../utils/ledgerHelpers';

const REPLACEMENT_META_STORAGE_KEY = 'rma_portal_replacement_ledger_meta_v1';
const REPLACEMENT_META_SETTINGS_KEY = 'replacement_ledger_meta_store';

/**
 * Lightweight persistence store for Customer & Supplier Replacement ledger metadata:
 * status ('generated' | 'settled' | 'cancelled'), optional Replacement DR/SI #(s) or Handover Ref(s),
 * and optional settlement notes. Backed by Supabase rma_settings + localStorage.
 */
export const replacementLedgerService = {
  async getMetaMap() {
    let localMap = {};
    try {
      const raw = localStorage.getItem(REPLACEMENT_META_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') localMap = parsed;
      }
    } catch {}

    try {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', REPLACEMENT_META_SETTINGS_KEY)
        .maybeSingle();

      if (!error && data?.value && typeof data.value === 'object') {
        const merged = { ...localMap, ...data.value };
        try {
          localStorage.setItem(REPLACEMENT_META_STORAGE_KEY, JSON.stringify(merged));
        } catch {}
        return merged;
      }
    } catch {}

    return localMap;
  },

  async updateReplacementStatus(refNumber, status, {
    deductionSiNumbers = [],
    settlementNotes = '',
    updatedBy = '',
    stream = 'customer',
    isTestMode = false,
    clonedFromLive = null
  } = {}) {
    const cleanRef = String(refNumber || '').trim();
    if (!cleanRef) throw new Error('Reference number is required');

    const normalizedStatus = normalizeLedgerStatus(status);
    const cleanSiList = normalizeDeductionSiNumbers(deductionSiNumbers);
    const nowIso = new Date().toISOString();
    const key = cleanRef.toUpperCase();

    const current = await this.getMetaMap();
    const nextEntry = {
      ref_number: cleanRef,
      stream,
      status: normalizedStatus,
      deduction_si_numbers: cleanSiList,
      settlement_notes: String(settlementNotes || '').trim(),
      updated_by: String(updatedBy || 'Staff').trim(),
      updated_at: nowIso,
      is_test: Boolean(isTestMode),
      ...(clonedFromLive ? { cloned_from_live: clonedFromLive } : {})
    };
    const nextMap = { ...current, [key]: nextEntry };

    try {
      localStorage.setItem(REPLACEMENT_META_STORAGE_KEY, JSON.stringify(nextMap));
    } catch {}

    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: REPLACEMENT_META_SETTINGS_KEY,
          value: nextMap,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Could not sync replacement_ledger_meta_store to rma_settings:', e?.message || e);
    }

    return nextEntry;
  }
};
