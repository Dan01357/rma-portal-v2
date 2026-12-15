import { supabase } from '../supabaseClient';
import { isTestRecord } from '../utils/rmaHelpers';
import {
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../utils/ledgerHelpers';

const CLAIMS_STORAGE_KEY = 'rma_portal_supplier_claims_v2';
const SETTINGS_KEY = 'supplier_claims_store';
const VOIDED_CLAIMS_STORAGE_KEY = 'rma_portal_voided_supplier_claims_v1';
const VOIDED_CLAIMS_SETTINGS_KEY = 'voided_supplier_claims_store';

const VOIDED_CLAIMS_CACHE_TTL_MS = 300_000;
let voidedClaimsCache = null;
let voidedClaimsCacheAt = 0;

export const supplierClaimService = {
  /**
   * Shared helper to generate sequential prefixed tracking IDs (`RTV-` / `BUF-`)
   */
  _generatePrefixedRefId(prefix, existingItems = [], extractors = [], isTestMode = false) {
    const currentYear = new Date().getFullYear();
    const seqRegex = new RegExp(`^${prefix}-(?:TEST-)?\\d{4}-(\\d+)-`, 'i');
    let maxSeq = 0;

    if (Array.isArray(existingItems)) {
      existingItems.forEach((item) => {
        extractors.forEach((getVal) => {
          const num = getVal(item) || '';
          const match = String(num).match(seqRegex);
          if (match && match[1]) {
            const parsed = parseInt(match[1], 10);
            if (!isNaN(parsed) && parsed > maxSeq) {
              maxSeq = parsed;
            }
          }
        });
      });
    }

    const nextSeq = String(maxSeq + 1).padStart(4, '0');
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let rand = '';
    for (let i = 0; i < 4; i++) {
      rand += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    return `${prefix}-${isTestMode ? 'TEST-' : ''}${currentYear}-${nextSeq}-${rand}`;
  },

  /**
   * GENERATE UNIQUE RTV ID
   * Format: RTV-YYYY-XXXX-RAND (e.g. RTV-2026-0001-HY67)
   */
  generateRtvId(existingClaims = [], isTestMode = false) {
    return this._generatePrefixedRefId(
      'RTV',
      existingClaims,
      [(c) => c?.claim_number || c?.claimNumber],
      isTestMode
    );
  },

  /**
   * GENERATE UNIQUE CUSTOMER BUFFER REPLACEMENT ID
   * Format: BUF-YYYY-XXXX-RAND (or BUF-TEST-YYYY-XXXX-RAND in Test Mode)
   */
  generateBufferId(existingReports = [], isTestMode = false) {
    return this._generatePrefixedRefId(
      'BUF',
      existingReports,
      [
        (r) => r?.ai_document_metadata?.supplier_pickup?.claim_number,
        (r) => r?.claim_number || r?.claimNumber
      ],
      isTestMode
    );
  },

  async getVoidedClaimNumbers(options = {}) {
    const forceRefresh = Boolean(options?.forceRefresh);
    if (!forceRefresh && Array.isArray(voidedClaimsCache) && Date.now() - voidedClaimsCacheAt < VOIDED_CLAIMS_CACHE_TTL_MS) {
      return voidedClaimsCache;
    }

    let localSet = [];
    try {
      const raw = localStorage.getItem(VOIDED_CLAIMS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) localSet = parsed;
      }
    } catch {}

    try {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', VOIDED_CLAIMS_SETTINGS_KEY)
        .maybeSingle();
      if (!error && Array.isArray(data?.value)) {
        const merged = Array.from(new Set([...localSet, ...data.value].map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)));
        voidedClaimsCache = merged;
        voidedClaimsCacheAt = Date.now();
        try {
          localStorage.setItem(VOIDED_CLAIMS_STORAGE_KEY, JSON.stringify(merged));
        } catch {}
        return merged;
      }
    } catch {}

    const fallback = Array.from(new Set(localSet.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)));
    voidedClaimsCache = fallback;
    voidedClaimsCacheAt = Date.now();
    return fallback;
  },

  /**
   * GET ALL SAVED SUPPLIER DEBIT CLAIMS
   * Supports optional `{ isTestMode }` strict filtering (`true` = Sandbox only, `false` = Live only).
   * Fetches from:
   * 1. Supabase public.supplier_claims table (if exists)
   * 2. Supabase rma_settings table (key: 'supplier_claims_store')
   * 3. LocalStorage fallback
   */
  async getClaims(options = {}) {
    const filterByTestMode = options && typeof options.isTestMode === 'boolean';
    const wantTestMode = filterByTestMode ? Boolean(options.isTestMode) : null;
    let tableClaims = null;
    let settingsClaims = null;

    // 1. Try dedicated table first
    try {
      const { data, error } = await supabase
        .from('supplier_claims')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        tableClaims = data;
      }
    } catch (e) {
      // Table may not exist yet in Postgres
    }

    // 2. Batch-read rma_settings.supplier_claims_store + voided_supplier_claims_store in ONE round-trip
    let voidedFromSettings = null;
    try {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('key, value')
        .in('key', [SETTINGS_KEY, VOIDED_CLAIMS_SETTINGS_KEY]);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row?.key === SETTINGS_KEY && Array.isArray(row.value)) {
            settingsClaims = row.value;
          } else if (row?.key === VOIDED_CLAIMS_SETTINGS_KEY && Array.isArray(row.value)) {
            voidedFromSettings = row.value;
          }
        }
      }
    } catch (e) {
      console.warn('Could not read supplier claims settings from rma_settings:', e.message);
    }

    // 3. Fallback to localStorage if offline or first load
    let localClaims = [];
    try {
      const raw = localStorage.getItem(CLAIMS_STORAGE_KEY);
      if (raw) {
        localClaims = JSON.parse(raw);
      }
    } catch (e) {}

    let voidedList;
    if (Array.isArray(voidedFromSettings)) {
      let localVoided = [];
      try {
        const rawV = localStorage.getItem(VOIDED_CLAIMS_STORAGE_KEY);
        if (rawV) {
          const parsedV = JSON.parse(rawV);
          if (Array.isArray(parsedV)) localVoided = parsedV;
        }
      } catch {}
      voidedList = Array.from(new Set([...localVoided, ...voidedFromSettings].map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)));
      voidedClaimsCache = voidedList;
      voidedClaimsCacheAt = Date.now();
      try {
        localStorage.setItem(VOIDED_CLAIMS_STORAGE_KEY, JSON.stringify(voidedList));
      } catch {}
    } else {
      voidedList = await this.getVoidedClaimNumbers();
    }
    const voidedSet = new Set(voidedList);

    // Merge by claim_number (preserving deduction_si_numbers & settlement_notes across sources)
    const claimMap = new Map();
    const upsertIntoMap = (c, preferIncoming = true) => {
      const id = String(c?.claim_number || c?.claimNumber || '').trim();
      if (!id) return;
      const key = id.toUpperCase();
      if (voidedSet.has(key)) return;
      const prev = claimMap.get(key) || {};
      const mergedObj = preferIncoming ? { ...prev, ...c } : { ...c, ...prev };
      const siList = normalizeDeductionSiNumbers(
        mergedObj.deduction_si_numbers ?? prev.deduction_si_numbers ?? c.deduction_si_numbers
      );
      claimMap.set(key, {
        ...mergedObj,
        claim_number: id,
        claimNumber: id,
        status: normalizeLedgerStatus(mergedObj.status),
        deduction_si_numbers: siList,
        settlement_notes: String(mergedObj.settlement_notes ?? prev.settlement_notes ?? '').trim()
      });
    };

    localClaims.forEach((c) => upsertIntoMap(c, true));
    (tableClaims || []).forEach((c) => upsertIntoMap(c, true));
    (settingsClaims || []).forEach((c) => upsertIntoMap(c, true));

    const merged = Array.from(claimMap.values()).sort((a, b) => {
      const dateA = new Date(a.created_at || a.createdAt || 0).getTime();
      const dateB = new Date(b.created_at || b.createdAt || 0).getTime();
      return dateB - dateA;
    });

    // Cache full merged list to localStorage
    try {
      localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(merged));
    } catch (e) {}

    if (filterByTestMode) {
      return merged.filter((c) => Boolean(isTestRecord(c)) === wantTestMode);
    }
    return merged;
  },

  /**
   * SAVE NEW SUPPLIER DEBIT CLAIM (RTV)
   * Automatically persists to Supabase (supplier_claims table & rma_settings)
   * and updates linked rma_reports with the RTV identifier and audit trail.
   */
  async saveClaim({
    claimNumber,
    supplierName,
    generatedBy,
    items = [],
    totalQuantity = 0,
    totalClaimAmount = 0,
    notes = '',
    isTest = null,
    preserveReportFields = false,
    clonedFromLive = null
  }) {
    const effectiveIsTest = Boolean(
      isTest === true ||
      /^RTV-TEST-/i.test(String(claimNumber || '')) ||
      String(notes || '').includes('[TEST_MODE]') ||
      (Array.isArray(items) && items.some(it => isTestRecord(it)))
    );
    const trimmedNotes = String(notes || '').trim();
    const finalClaimNotes = effectiveIsTest && !trimmedNotes.includes('[TEST_MODE]')
      ? (trimmedNotes ? `[TEST_MODE] ${trimmedNotes}` : '[TEST_MODE] Sandbox RTV Claim')
      : trimmedNotes;
    if (!claimNumber) throw new Error('Claim number is required');
    if (!items.length) throw new Error('At least one item is required to save claim');

    const cleanClaimNumber = String(claimNumber).trim();
    const cleanSupplier = String(supplierName || 'Savemore').trim();
    const cleanGeneratedBy = String(generatedBy || 'Warehouse Staff').trim();
    const nowIso = new Date().toISOString();

    const claimRecord = {
      claim_number: cleanClaimNumber,
      claimNumber: cleanClaimNumber,
      supplier_name: cleanSupplier,
      supplierName: cleanSupplier,
      generated_by: cleanGeneratedBy,
      generatedBy: cleanGeneratedBy,
      total_quantity: Number(totalQuantity) || items.length,
      totalQuantity: Number(totalQuantity) || items.length,
      total_claim_amount: Number(totalClaimAmount) || 0,
      totalClaimAmount: Number(totalClaimAmount) || 0,
      created_at: nowIso,
      createdAt: nowIso,
      notes: finalClaimNotes,
      status: 'generated',
      deduction_si_numbers: [],
      settlement_notes: '',
      is_test: effectiveIsTest,
      test_mode: effectiveIsTest,
      ...(clonedFromLive ? { cloned_from_live: clonedFromLive } : {}),
      items: items.map(item => ({
        rma_number: item.rma_number,
        barcode: item.barcode,
        name: item.name,
        code: item.code || item.sku || '',
        quantity: Number(item.quantity) || 1,
        unit_name: item.unit_name || 'pc',
        price: Number(item.price_with_vat || item.price || 0),
        total: (Number(item.quantity) || 1) * Number(item.price_with_vat || item.price || 0),
        reason: item.reason || '1- Damaged Box / Damaged Packaging'
      }))
    };

    // 1. Try inserting into public.supplier_claims table
    let savedToTable = false;
    try {
      const { error } = await supabase
        .from('supplier_claims')
        .upsert([
          {
            claim_number: cleanClaimNumber,
            supplier_name: cleanSupplier,
            generated_by: cleanGeneratedBy,
            total_quantity: claimRecord.total_quantity,
            total_claim_amount: claimRecord.total_claim_amount,
            items: claimRecord.items,
            notes: claimRecord.notes || '',
            status: 'generated',
            created_at: nowIso
          }
        ], { onConflict: 'claim_number' });

      if (!error) savedToTable = true;
    } catch (e) {
      // Table may not exist yet
    }

    // 2. Persist to rma_settings (key: 'supplier_claims_store') as universal sync
    try {
      const existing = await this.getClaims();
      const updatedList = [claimRecord, ...existing.filter(c => (c.claim_number || c.claimNumber) !== cleanClaimNumber)];
      
      await supabase
        .from('rma_settings')
        .upsert({
          key: SETTINGS_KEY,
          value: updatedList,
          updated_at: nowIso
        });

      localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(updatedList));
    } catch (e) {
      console.warn('Could not update rma_settings with new claim:', e);
    }

    // 3. Update all linked rma_reports: set disposition to RTV and append to audit_trail & notes
    try {
      for (const item of items) {
        const rmaNum = item.rma_number;
        if (!rmaNum) continue;

        // Fetch current supplier_outbound row by numeric id first, or scope rma_number by supplier_outbound
        const hasNumericItemId = item.id !== undefined && item.id !== null && /^\d+$/.test(String(item.id));
        let rowQuery = supabase
          .from('rma_reports')
          .select('id, audit_trail, notes, rma_type');
        if (hasNumericItemId) {
          rowQuery = rowQuery.eq('id', Number(item.id));
        } else {
          rowQuery = rowQuery.eq('rma_number', rmaNum).eq('rma_type', 'supplier_outbound');
        }
        const { data: currentRows } = await rowQuery;

        const row = currentRows && currentRows[0];
        if (row) {
          const currentAudit = Array.isArray(row.audit_trail) ? row.audit_trail : [];
          const hasExistingAudit = currentAudit.some(
            (a) => a?.action === 'RTV_CLAIM_GENERATED' && a?.rtv_number === cleanClaimNumber
          );
          const updatedAudit = hasExistingAudit
            ? currentAudit
            : [
                ...currentAudit,
                {
                  action: 'RTV_CLAIM_GENERATED',
                  rtv_number: cleanClaimNumber,
                  supplier_name: cleanSupplier,
                  generated_by: cleanGeneratedBy,
                  timestamp: nowIso
                }
              ];

          const existingNotes = row.notes || '';
          const tag = `[RTV: ${cleanClaimNumber}]`;
          const updatedNotes = existingNotes.includes(tag) 
            ? existingNotes 
            : (existingNotes ? `${existingNotes}\n${tag}` : tag);

          const reportUpdate = {
            audit_trail: updatedAudit,
            notes: updatedNotes
          };
          if (!preserveReportFields) {
            reportUpdate.status = 'vendor_claimed';
            reportUpdate.disposition = 'Return to Vendor (RTV)';
          }

          await supabase
            .from('rma_reports')
            .update(reportUpdate)
            .eq('id', row.id);
        }
      }
    } catch (e) {
      console.warn('Could not update linked rma_reports with RTV info:', e);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'supplier-claims-saved', claimNumber: cleanClaimNumber } }));
    }

    return claimRecord;
  },

  /**
   * UPDATE STATUS & OPTIONAL DEDUCTION SI #(s) FOR A SUPPLIER DEBIT CLAIM
   * Works for both stored supplier_claims rows AND legacy rows sourced from rma_reports
   * (auto-upserting fallbackClaim into supplier_claims + rma_settings.supplier_claims_store + localStorage).
   */
  async updateClaimStatus(claimNumberOrId, status, {
    deductionSiNumbers = [],
    settlementNotes = '',
    updatedBy = '',
    isTestMode = false,
    fallbackClaim = null
  } = {}) {
    const cleanRef = String(fallbackClaim?.claim_number || claimNumberOrId || '').trim();
    if (!cleanRef) throw new Error('Claim number is required to update status.');

    const normalizedStatus = normalizeLedgerStatus(status);
    const cleanSiList = normalizeDeductionSiNumbers(deductionSiNumbers);
    const cleanSettlementNotes = String(settlementNotes || '').trim();
    const nowIso = new Date().toISOString();

    const allExisting = await this.getClaims();
    const matchIdx = allExisting.findIndex(
      (c) => String(c.claim_number || c.claimNumber || '').trim().toUpperCase() === cleanRef.toUpperCase()
    );
    const baseRecord = matchIdx >= 0
      ? allExisting[matchIdx]
      : {
          claim_number: cleanRef,
          claimNumber: cleanRef,
          supplier_name: fallbackClaim?.supplier_name || 'Unknown Supplier',
          supplierName: fallbackClaim?.supplier_name || 'Unknown Supplier',
          generated_by: fallbackClaim?.generated_by || updatedBy || 'Staff',
          generatedBy: fallbackClaim?.generated_by || updatedBy || 'Staff',
          total_quantity: Number(fallbackClaim?.total_quantity || 0),
          totalQuantity: Number(fallbackClaim?.total_quantity || 0),
          total_claim_amount: Number(fallbackClaim?.total_claim_amount || 0),
          totalClaimAmount: Number(fallbackClaim?.total_claim_amount || 0),
          created_at: fallbackClaim?.created_at || nowIso,
          createdAt: fallbackClaim?.created_at || nowIso,
          notes: fallbackClaim?.notes || (isTestMode ? '[TEST_MODE] Sandbox RTV Claim' : ''),
          items: Array.isArray(fallbackClaim?.items) ? fallbackClaim.items : [],
          is_test: Boolean(isTestMode || isTestRecord(fallbackClaim) || /^RTV-TEST-/i.test(cleanRef))
        };

    const effectiveIsTest = Boolean(
      isTestMode || baseRecord.is_test || isTestRecord(baseRecord) || /^RTV-TEST-/i.test(cleanRef)
    );
    const existingNotes = String(baseRecord.notes || '').trim();
    const finalNotes = effectiveIsTest && !existingNotes.includes('[TEST_MODE]')
      ? (existingNotes ? `[TEST_MODE] ${existingNotes}` : '[TEST_MODE] Sandbox RTV Claim')
      : existingNotes;

    const updatedRecord = {
      ...baseRecord,
      claim_number: cleanRef,
      claimNumber: cleanRef,
      status: normalizedStatus,
      deduction_si_numbers: cleanSiList,
      settlement_notes: cleanSettlementNotes,
      updated_by: String(updatedBy || 'Staff').trim(),
      updated_at: nowIso,
      notes: finalNotes,
      is_test: effectiveIsTest
    };

    // 1. Upsert into public.supplier_claims table (gracefully fallback if optional columns do not exist yet)
    try {
      const fullPayload = {
        claim_number: cleanRef,
        supplier_name: updatedRecord.supplier_name || 'Unknown Supplier',
        generated_by: updatedRecord.generated_by || 'Staff',
        total_quantity: Number(updatedRecord.total_quantity || 0),
        total_claim_amount: Number(updatedRecord.total_claim_amount || 0),
        items: Array.isArray(updatedRecord.items) ? updatedRecord.items : [],
        notes: updatedRecord.notes || '',
        status: normalizedStatus,
        deduction_si_numbers: cleanSiList,
        settlement_notes: cleanSettlementNotes,
        created_at: updatedRecord.created_at || nowIso
      };
      const { error } = await supabase
        .from('supplier_claims')
        .upsert([fullPayload], { onConflict: 'claim_number' });

      if (error) {
        // Retry without optional columns if schema does not yet include deduction_si_numbers/settlement_notes
        const { deduction_si_numbers: _si, settlement_notes: _sn, ...minimalPayload } = fullPayload;
        await supabase
          .from('supplier_claims')
          .upsert([minimalPayload], { onConflict: 'claim_number' });
      }
    } catch (e) {
      console.warn('supplier_claims table status upsert notice:', e?.message || e);
    }

    // 2. Persist to rma_settings.supplier_claims_store + localStorage (guaranteed universal sync)
    try {
      const nextList = [
        updatedRecord,
        ...allExisting.filter(
          (c) => String(c.claim_number || c.claimNumber || '').trim().toUpperCase() !== cleanRef.toUpperCase()
        )
      ];
      try {
        localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(nextList));
      } catch {}
      await supabase
        .from('rma_settings')
        .upsert({
          key: SETTINGS_KEY,
          value: nextList,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Could not sync updated supplier claim to rma_settings:', e?.message || e);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'supplier-claims-updated', claimNumber: cleanRef } }));
    }

    return updatedRecord;
  },

  /**
   * BULK UPDATE STATUS + OPTIONAL DEDUCTION SI #(S) FOR MULTIPLE SUPPLIER DEBIT CLAIMS
   * Updates supplier_claims table and atomically writes rma_settings.supplier_claims_store once
   * to avoid race conditions across parallel updates.
   */
  async updateMultipleClaimsStatus(claimsOrNumbers = [], status, options = {}) {
    const list = Array.isArray(claimsOrNumbers) ? claimsOrNumbers : [];
    if (list.length === 0) return [];
    const {
      deductionSiNumbers = [],
      settlementNotes = '',
      updatedBy = 'Staff',
      isTestMode = false
    } = options || {};

    const normalizedStatus = normalizeLedgerStatus(status);
    const cleanSiList = normalizeDeductionSiNumbers(deductionSiNumbers);
    const cleanSettlementNotes = String(settlementNotes || '').trim();
    const nowIso = new Date().toISOString();

    const allExisting = await this.getClaims();
    const existingByKey = new Map(
      allExisting.map((c) => [String(c.claim_number || c.claimNumber || '').trim().toUpperCase(), c])
    );

    const updatedRecords = [];
    for (const item of list) {
      const fallbackClaim = typeof item === 'object' && item !== null ? item : null;
      const cleanRef = String(fallbackClaim?.claim_number || fallbackClaim?.claimNumber || item || '').trim();
      if (!cleanRef) continue;
      const keyUpper = cleanRef.toUpperCase();
      const baseRecord = existingByKey.get(keyUpper) || {
        claim_number: cleanRef,
        claimNumber: cleanRef,
        supplier_name: fallbackClaim?.supplier_name || 'Unknown Supplier',
        supplierName: fallbackClaim?.supplier_name || 'Unknown Supplier',
        generated_by: fallbackClaim?.generated_by || updatedBy || 'Staff',
        generatedBy: fallbackClaim?.generated_by || updatedBy || 'Staff',
        total_quantity: Number(fallbackClaim?.total_quantity || 0),
        totalQuantity: Number(fallbackClaim?.total_quantity || 0),
        total_claim_amount: Number(fallbackClaim?.total_claim_amount || 0),
        totalClaimAmount: Number(fallbackClaim?.total_claim_amount || 0),
        created_at: fallbackClaim?.created_at || nowIso,
        createdAt: fallbackClaim?.created_at || nowIso,
        notes: fallbackClaim?.notes || (isTestMode ? '[TEST_MODE] Sandbox RTV Claim' : ''),
        items: Array.isArray(fallbackClaim?.items) ? fallbackClaim.items : [],
        is_test: Boolean(isTestMode || isTestRecord(fallbackClaim) || /^RTV-TEST-/i.test(cleanRef))
      };

      const effectiveIsTest = Boolean(
        isTestMode || baseRecord.is_test || isTestRecord(baseRecord) || /^RTV-TEST-/i.test(cleanRef)
      );
      const existingNotes = String(baseRecord.notes || '').trim();
      const finalNotes = effectiveIsTest && !existingNotes.includes('[TEST_MODE]')
        ? (existingNotes ? `[TEST_MODE] ${existingNotes}` : '[TEST_MODE] Sandbox RTV Claim')
        : existingNotes;

      const updatedRecord = {
        ...baseRecord,
        claim_number: cleanRef,
        claimNumber: cleanRef,
        status: normalizedStatus,
        deduction_si_numbers: normalizedStatus === 'settled'
          ? (cleanSiList.length > 0 ? cleanSiList : normalizeDeductionSiNumbers(baseRecord.deduction_si_numbers))
          : cleanSiList,
        settlement_notes: cleanSettlementNotes || String(baseRecord.settlement_notes || '').trim(),
        updated_by: String(updatedBy || 'Staff').trim(),
        updated_at: nowIso,
        notes: finalNotes,
        is_test: effectiveIsTest
      };

      existingByKey.set(keyUpper, updatedRecord);
      updatedRecords.push(updatedRecord);

      try {
        const fullPayload = {
          claim_number: cleanRef,
          supplier_name: updatedRecord.supplier_name || 'Unknown Supplier',
          generated_by: updatedRecord.generated_by || 'Staff',
          total_quantity: Number(updatedRecord.total_quantity || 0),
          total_claim_amount: Number(updatedRecord.total_claim_amount || 0),
          items: Array.isArray(updatedRecord.items) ? updatedRecord.items : [],
          notes: updatedRecord.notes || '',
          status: normalizedStatus,
          deduction_si_numbers: updatedRecord.deduction_si_numbers,
          settlement_notes: updatedRecord.settlement_notes,
          created_at: updatedRecord.created_at || nowIso
        };
        const { error } = await supabase
          .from('supplier_claims')
          .upsert([fullPayload], { onConflict: 'claim_number' });
        if (error) {
          const { deduction_si_numbers: _si, settlement_notes: _sn, ...minimalPayload } = fullPayload;
          await supabase
            .from('supplier_claims')
            .upsert([minimalPayload], { onConflict: 'claim_number' });
        }
      } catch (e) {
        console.warn('supplier_claims bulk status upsert notice:', e?.message || e);
      }
    }

    try {
      const nextList = Array.from(existingByKey.values()).sort(
        (a, b) => new Date(b.created_at || b.createdAt || 0).getTime() - new Date(a.created_at || a.createdAt || 0).getTime()
      );
      try {
        localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(nextList));
      } catch {}
      await supabase
        .from('rma_settings')
        .upsert({
          key: SETTINGS_KEY,
          value: nextList,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Could not sync bulk updated supplier claims to rma_settings:', e?.message || e);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'supplier-claims-updated' } }));
    }
    return updatedRecords;
  },

  /**
   * DELETE / VOID A SUPPLIER CLAIM
   * Removes from supplier_claims, rma_settings.supplier_claims_store, and localStorage,
   * and records the claim number in voided_supplier_claims_store so legacy rma_reports-derived
   * phantom rows stay cleaned up.
   */
  async deleteClaim(claimNumber) {
    const cleanRef = String(claimNumber || '').trim();
    if (!cleanRef) return;
    const keyUpper = cleanRef.toUpperCase();
    const nowIso = new Date().toISOString();

    // 1. Delete from supplier_claims table
    try {
      await supabase
        .from('supplier_claims')
        .delete()
        .eq('claim_number', cleanRef);
    } catch (e) {}

    // 2. Record in voided_supplier_claims_store so rma_reports fallback cannot resurrect phantom rows
    try {
      const existingVoided = await this.getVoidedClaimNumbers();
      const nextVoided = Array.from(new Set([...existingVoided, keyUpper]));
      try {
        localStorage.setItem(VOIDED_CLAIMS_STORAGE_KEY, JSON.stringify(nextVoided));
      } catch {}
      await supabase
        .from('rma_settings')
        .upsert({
          key: VOIDED_CLAIMS_SETTINGS_KEY,
          value: nextVoided,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {}

    // 3. Remove from rma_settings.supplier_claims_store & localStorage
    try {
      const existing = await this.getClaims();
      const updatedList = existing.filter(
        (c) => String(c.claim_number || c.claimNumber || '').trim().toUpperCase() !== keyUpper
      );

      try {
        localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(updatedList));
      } catch {}

      await supabase
        .from('rma_settings')
        .upsert({
          key: SETTINGS_KEY,
          value: updatedList,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'supplier-claims-deleted', claimNumber: cleanRef } }));
    }
  },

  /**
   * BULK DELETE / VOID MULTIPLE SUPPLIER DEBIT CLAIMS
   * Atomically deletes from supplier_claims, adds all claim numbers to voided_supplier_claims_store,
   * and updates rma_settings.supplier_claims_store + localStorage once.
   */
  async deleteMultipleClaims(claimNumbers = []) {
    const cleanRefs = Array.from(
      new Set((Array.isArray(claimNumbers) ? claimNumbers : []).map((n) => String(n || '').trim()).filter(Boolean))
    );
    if (cleanRefs.length === 0) return;
    const upperSet = new Set(cleanRefs.map((n) => n.toUpperCase()));
    const nowIso = new Date().toISOString();

    try {
      await supabase
        .from('supplier_claims')
        .delete()
        .in('claim_number', cleanRefs);
    } catch (e) {}

    try {
      const existingVoided = await this.getVoidedClaimNumbers();
      const nextVoided = Array.from(new Set([...existingVoided, ...Array.from(upperSet)]));
      try {
        localStorage.setItem(VOIDED_CLAIMS_STORAGE_KEY, JSON.stringify(nextVoided));
      } catch {}
      await supabase
        .from('rma_settings')
        .upsert({
          key: VOIDED_CLAIMS_SETTINGS_KEY,
          value: nextVoided,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {}

    try {
      const existing = await this.getClaims();
      const updatedList = existing.filter(
        (c) => !upperSet.has(String(c.claim_number || c.claimNumber || '').trim().toUpperCase())
      );
      try {
        localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(updatedList));
      } catch {}
      await supabase
        .from('rma_settings')
        .upsert({
          key: SETTINGS_KEY,
          value: updatedList,
          updated_at: nowIso
        }, { onConflict: 'key' });
    } catch (e) {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'supplier-claims-bulk-deleted', count: cleanRefs.length } }));
    }
  }
};
