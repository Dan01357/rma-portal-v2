/**
 * Egress-Minimal Entity Merge Service (Suppliers & Customers)
 *
 * Updates all matching records across:
 * - Supplier Merge:
 *   1. `rma_reports` (`supplier_outbound`, strictly matching `isTestMode`)
 *   2. `supplier_claims` + `rma_settings.supplier_claims_store` (strictly matching `isTestMode`)
 *   3. `rma_settings.supplier_directory_store` / `test_supplier_directory_store` (consolidated + `aliases`)
 *   4. `rma_settings.weekly_supplier_report_config` / `test_weekly_supplier_report_config` (override migration)
 *   5. `products` (`supplier_name`) — Live Mode ONLY when explicitly enabled by admin
 *
 * - Customer Merge:
 *   1. `rma_reports` (`customer_inbound`, strictly matching `isTestMode`)
 *   2. `credit_memos` + `rma_settings.consolidated_cm_items_store` (strictly matching `isTestMode`)
 *   3. `rma_invites` + `rma_settings.customer_rma_invites_store` (strictly matching `isTestMode`)
 *   4. `rma_settings.customer_directory_store` / `test_customer_directory_store` (consolidated + `aliases`)
 *
 * Supabase Free-Tier Egress Guardrails:
 * - Zero `select('*')` full-table downloads.
 * - Targeted `.in(...)` queries fetching only minimal columns for matching rows.
 * - Updates return only minimal keys (`.select('id')`, `.select('claim_number')`, `.select('credit_memo_number')`).
 * - Batched writes in chunks of 10 to prevent PostgREST connection spikes.
 */
import { supabase } from '../supabaseClient';
import { isTestRecord } from '../utils/rmaHelpers';
import { normalizeSupplierDirectoryKey } from '../utils/supplierDirectoryHelpers';
import { normalizeCustomerDirectoryKey } from '../utils/customerDirectoryHelpers';
import { syncSupplierNameAcrossMetadata, resolveCanonicalSupplierName } from '../utils/supplierIntegrity';
import {
  consolidateSupplierDirectoryEntries,
  consolidateCustomerDirectoryEntries,
  migrateWeeklySupplierReportOverrides,
  syncCustomerNameAcrossMetadata
} from '../utils/entityMergeHelpers';
import { supplierDirectoryService } from './supplierDirectoryService';
import { customerDirectoryService } from './customerDirectoryService';
import { notificationService } from './notificationService';
import { isTestInviteToken } from './inviteService';

const CLAIMS_STORAGE_KEY = 'rma_portal_supplier_claims_v2';
const CLAIMS_SETTINGS_KEY = 'supplier_claims_store';
const CREDIT_MEMOS_STORAGE_KEY = 'rma_portal_credit_memos_v2';
const CONSOLIDATED_CM_SETTINGS_KEY = 'consolidated_cm_items_store';
const CONSOLIDATED_CM_LOCAL_KEY = 'rma_consolidated_cm_items_v1';
const INVITES_SETTINGS_KEY = 'customer_rma_invites_store';
const INVITES_LOCAL_KEY = 'rma_customer_invites_v1';

const PATCH_CHUNK_SIZE = 10;

async function runInChunks(items, chunkSize, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const slice = items.slice(i, i + chunkSize);
    const settled = await Promise.allSettled(slice.map(fn));
    results.push(...settled);
  }
  return results;
}

export const entityMergeService = {
  /**
   * Merges 2+ duplicate Supplier Names into ONE canonical Supplier Name
   * strictly within the active mode (`Live Production` vs `Test Mode Sandbox`).
   */
  async mergeSuppliers({
    sourceNames = [],
    canonicalName = '',
    isTestMode = false,
    updateCatalogProducts = true,
    reports = [],
    mergedBy = 'Admin'
  } = {}) {
    const modeFlag = Boolean(isTestMode);
    const cleanCanonical = String(canonicalName || '').trim();
    if (!cleanCanonical) throw new Error('Final Supplier Name is required.');

    const cleanSources = Array.from(
      new Set((Array.isArray(sourceNames) ? sourceNames : []).map((n) => String(n || '').trim()).filter(Boolean))
    );
    if (cleanSources.length < 2) {
      throw new Error('Select at least 2 supplier names to merge.');
    }

    const canonicalKey = normalizeSupplierDirectoryKey(cleanCanonical);
    const sourceKeySet = new Set(cleanSources.map((n) => normalizeSupplierDirectoryKey(n)).filter(Boolean));
    const oldNames = cleanSources.filter((n) => n !== cleanCanonical);
    const nowIso = new Date().toISOString();

    const summary = {
      entityType: 'supplier',
      isTestMode: modeFlag,
      canonicalName: cleanCanonical,
      sourceNames: cleanSources,
      updatedRmasCount: 0,
      updatedClaimsCount: 0,
      updatedCatalogProductsCount: 0,
      weeklyOverridesUpdated: false,
      directory: null,
      consolidatedEntry: null,
      errors: []
    };

    // 1. Targeted rma_reports lookup (minimal columns, matching source names + in-memory IDs)
    const candidateRowsById = new Map();
    for (const r of (Array.isArray(reports) ? reports : [])) {
      if (!r || typeof r !== 'object' || !r.id) continue;
      if (String(r.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;
      if (Boolean(isTestRecord(r)) !== modeFlag) continue;
      const meta = (r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {};
      const cands = [
        r.supplier_name,
        resolveCanonicalSupplierName(r, { fallback: '' }),
        meta?.supplier_pickup?.supplier_name,
        meta?.follow_up?.supplier_name
      ];
      if (cands.some((c) => {
        const k = normalizeSupplierDirectoryKey(c);
        return k && sourceKeySet.has(k) && String(c || '').trim() !== cleanCanonical;
      })) {
        candidateRowsById.set(String(r.id), r);
      }
    }

    if (oldNames.length > 0) {
      try {
        const { data: dbRows, error } = await supabase
          .from('rma_reports')
          .select('id, rma_number, rma_type, supplier_name, notes, ai_document_metadata')
          .eq('rma_type', 'supplier_outbound')
          .in('supplier_name', oldNames);
        if (!error && Array.isArray(dbRows)) {
          for (const row of dbRows) {
            if (!row?.id) continue;
            if (Boolean(isTestRecord(row)) !== modeFlag) continue;
            candidateRowsById.set(String(row.id), row);
          }
        }
      } catch (err) {
        summary.errors.push(`RMA query warning: ${err?.message || err}`);
      }
    }

    const rowsToPatch = Array.from(candidateRowsById.values());
    if (rowsToPatch.length > 0) {
      const patchResults = await runInChunks(rowsToPatch, PATCH_CHUNK_SIZE, async (row) => {
        const nextMeta = syncSupplierNameAcrossMetadata(row.ai_document_metadata, cleanCanonical);
        nextMeta.last_supplier_merge = {
          from: String(row.supplier_name || '').trim() || oldNames[0] || '',
          to: cleanCanonical,
          merged_by: String(mergedBy || 'Admin').trim(),
          merged_at: nowIso
        };
        const { data, error } = await supabase
          .from('rma_reports')
          .update({
            supplier_name: cleanCanonical,
            ai_document_metadata: nextMeta
          })
          .eq('id', row.id)
          .select('id');
        if (error) throw error;
        return Array.isArray(data) ? data.length : 1;
      });

      for (const res of patchResults) {
        if (res.status === 'fulfilled') {
          summary.updatedRmasCount += Number(res.value || 1);
        } else {
          summary.errors.push(`RMA update failed: ${res.reason?.message || res.reason}`);
        }
      }
    }

    // 2. Update Supplier Debit Claims (`rma_settings.supplier_claims_store` + `public.supplier_claims`)
    try {
      const { data: settingsRow } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', CLAIMS_SETTINGS_KEY)
        .maybeSingle();

      const storeClaims = Array.isArray(settingsRow?.value) ? settingsRow.value : [];
      const matchedClaimNumbers = new Set();
      let storeChanged = false;

      const nextStoreClaims = storeClaims.map((c) => {
        if (!c || typeof c !== 'object') return c;
        if (Boolean(isTestRecord(c)) !== modeFlag) return c;
        const rawSup = String(c.supplier_name || c.supplierName || '').trim();
        const k = normalizeSupplierDirectoryKey(rawSup);
        if (k && sourceKeySet.has(k) && rawSup !== cleanCanonical) {
          storeChanged = true;
          const claimNo = String(c.claim_number || c.claimNumber || '').trim();
          if (claimNo) matchedClaimNumbers.add(claimNo);
          return {
            ...c,
            supplier_name: cleanCanonical,
            supplierName: cleanCanonical,
            updated_at: nowIso
          };
        }
        return c;
      });

      if (storeChanged) {
        await supabase
          .from('rma_settings')
          .upsert({
            key: CLAIMS_SETTINGS_KEY,
            value: nextStoreClaims,
            updated_at: nowIso
          }, { onConflict: 'key' });
        try {
          localStorage.setItem(CLAIMS_STORAGE_KEY, JSON.stringify(nextStoreClaims));
        } catch {}
      }

      // Targeted update on dedicated `supplier_claims` table (no select('*'))
      if (oldNames.length > 0) {
        const { data: tableMatched, error: tblErr } = await supabase
          .from('supplier_claims')
          .select('claim_number, supplier_name, notes')
          .in('supplier_name', oldNames);
        if (!tblErr && Array.isArray(tableMatched)) {
          for (const row of tableMatched) {
            if (Boolean(isTestRecord(row)) !== modeFlag) continue;
            if (row.claim_number) matchedClaimNumbers.add(String(row.claim_number).trim());
          }
        }
      }

      const claimNumbersArr = Array.from(matchedClaimNumbers);
      if (claimNumbersArr.length > 0) {
        const { error: updErr } = await supabase
          .from('supplier_claims')
          .update({ supplier_name: cleanCanonical })
          .in('claim_number', claimNumbersArr)
          .select('claim_number');
        if (updErr) {
          summary.errors.push(`Debit claims table notice: ${updErr.message}`);
        }
        summary.updatedClaimsCount = claimNumbersArr.length;
      }
    } catch (err) {
      summary.errors.push(`Debit claims merge warning: ${err?.message || err}`);
    }

    // 3. Consolidate Supplier Directory (strictly mode-isolated, with aliases)
    try {
      const currentDir = await supplierDirectoryService.loadDirectory({
        isTestMode: modeFlag,
        forceRefresh: true
      });
      const { consolidatedEntry, nextDirectory } = consolidateSupplierDirectoryEntries(
        currentDir,
        cleanCanonical,
        cleanSources,
        { nowIso }
      );
      const persistedDir = await supplierDirectoryService.replaceDirectory(nextDirectory, {
        isTestMode: modeFlag
      });
      summary.directory = persistedDir;
      summary.consolidatedEntry = consolidatedEntry;
    } catch (err) {
      summary.errors.push(`Directory consolidation error: ${err?.message || err}`);
    }

    // 4. Migrate / clean weekly_supplier_report_config overrides (only write if changed)
    try {
      const currentWeeklyCfg = notificationService.getWeeklySupplierReportConfig(modeFlag);
      const { nextConfig, changed } = migrateWeeklySupplierReportOverrides(
        currentWeeklyCfg,
        cleanSources,
        cleanCanonical
      );
      if (changed) {
        await notificationService.saveWeeklySupplierReportConfig(nextConfig, modeFlag);
        summary.weeklyOverridesUpdated = true;
      }
    } catch (err) {
      summary.errors.push(`Weekly report overrides notice: ${err?.message || err}`);
    }

    // 5. Saved Products catalog (`products.supplier_name`) — LIVE MODE ONLY
    if (!modeFlag && updateCatalogProducts && oldNames.length > 0) {
      try {
        const { data: updatedProds, error: prodErr } = await supabase
          .from('products')
          .update({ supplier_name: cleanCanonical, updated_at: nowIso })
          .in('supplier_name', oldNames)
          .select('id');
        if (prodErr) {
          summary.errors.push(`Catalog products update notice: ${prodErr.message}`);
        } else {
          summary.updatedCatalogProductsCount = Array.isArray(updatedProds) ? updatedProds.length : 0;
        }
      } catch (err) {
        summary.errors.push(`Catalog products update warning: ${err?.message || err}`);
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('rma-data-changed', {
          detail: { type: 'suppliers-merged', canonicalName: cleanCanonical, isTestMode: modeFlag }
        })
      );
    }

    return summary;
  },

  /**
   * Merges 2+ duplicate Customer / Store Names into ONE canonical Customer Name
   * strictly within the active mode (`Live Production` vs `Test Mode Sandbox`).
   */
  async mergeCustomers({
    sourceNames = [],
    canonicalName = '',
    preferredAddress = '',
    isTestMode = false,
    reports = [],
    mergedBy = 'Admin'
  } = {}) {
    const modeFlag = Boolean(isTestMode);
    const cleanCanonical = String(canonicalName || '').trim();
    if (!cleanCanonical) throw new Error('Final Customer / Store Name is required.');

    const cleanSources = Array.from(
      new Set((Array.isArray(sourceNames) ? sourceNames : []).map((n) => String(n || '').trim()).filter(Boolean))
    );
    if (cleanSources.length < 2) {
      throw new Error('Select at least 2 customer names to merge.');
    }

    const sourceKeySet = new Set(cleanSources.map((n) => normalizeCustomerDirectoryKey(n)).filter(Boolean));
    const oldNames = cleanSources.filter((n) => n !== cleanCanonical);
    const nowIso = new Date().toISOString();

    const summary = {
      entityType: 'customer',
      isTestMode: modeFlag,
      canonicalName: cleanCanonical,
      sourceNames: cleanSources,
      updatedRmasCount: 0,
      updatedCreditMemosCount: 0,
      updatedInvitesCount: 0,
      directory: null,
      consolidatedEntry: null,
      errors: []
    };

    // 1. Targeted rma_reports lookup (`customer_inbound`, strictly matching `isTestMode`)
    const candidateRowsById = new Map();
    for (const r of (Array.isArray(reports) ? reports : [])) {
      if (!r || typeof r !== 'object' || !r.id) continue;
      if (String(r.rma_type || '').toLowerCase() !== 'customer_inbound') continue;
      if (Boolean(isTestRecord(r)) !== modeFlag) continue;
      const meta = (r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {};
      const cp = (meta.customer_pickup && typeof meta.customer_pickup === 'object') ? meta.customer_pickup : {};
      const stopNames = Array.isArray(cp.stops) ? cp.stops.map((s) => s?.destination_name || s?.destinationName) : [];
      const cands = [r.store_branch, cp.destination_name, ...stopNames];
      if (cands.some((c) => {
        const k = normalizeCustomerDirectoryKey(c);
        return k && sourceKeySet.has(k) && String(c || '').trim() !== cleanCanonical;
      })) {
        candidateRowsById.set(String(r.id), r);
      }
    }

    if (oldNames.length > 0) {
      try {
        const { data: dbRows, error } = await supabase
          .from('rma_reports')
          .select('id, rma_number, rma_type, store_branch, notes, ai_document_metadata')
          .eq('rma_type', 'customer_inbound')
          .in('store_branch', oldNames);
        if (!error && Array.isArray(dbRows)) {
          for (const row of dbRows) {
            if (!row?.id) continue;
            if (Boolean(isTestRecord(row)) !== modeFlag) continue;
            candidateRowsById.set(String(row.id), row);
          }
        }
      } catch (err) {
        summary.errors.push(`Customer RMA query warning: ${err?.message || err}`);
      }
    }

    const rowsToPatch = Array.from(candidateRowsById.values());
    if (rowsToPatch.length > 0) {
      const patchResults = await runInChunks(rowsToPatch, PATCH_CHUNK_SIZE, async (row) => {
        const nextMeta = syncCustomerNameAcrossMetadata(
          row.ai_document_metadata,
          cleanCanonical,
          sourceKeySet
        );
        nextMeta.last_customer_merge = {
          from: String(row.store_branch || '').trim() || oldNames[0] || '',
          to: cleanCanonical,
          merged_by: String(mergedBy || 'Admin').trim(),
          merged_at: nowIso
        };
        const { data, error } = await supabase
          .from('rma_reports')
          .update({
            store_branch: cleanCanonical,
            ai_document_metadata: nextMeta
          })
          .eq('id', row.id)
          .select('id');
        if (error) throw error;
        return Array.isArray(data) ? data.length : 1;
      });

      for (const res of patchResults) {
        if (res.status === 'fulfilled') {
          summary.updatedRmasCount += Number(res.value || 1);
        } else {
          summary.errors.push(`Customer RMA update failed: ${res.reason?.message || res.reason}`);
        }
      }
    }

    // 2. Update Credit Memos (`public.credit_memos` + `rma_settings.consolidated_cm_items_store`)
    try {
      const matchedCmNumbers = new Set();
      if (oldNames.length > 0) {
        const { data: cmRows, error: cmErr } = await supabase
          .from('credit_memos')
          .select('credit_memo_number, supplier_name, notes')
          .in('supplier_name', oldNames);
        if (!cmErr && Array.isArray(cmRows)) {
          for (const m of cmRows) {
            if (Boolean(isTestRecord(m)) !== modeFlag) continue;
            if (m.credit_memo_number) matchedCmNumbers.add(String(m.credit_memo_number).trim());
          }
        }
      }

      const cmNumsArr = Array.from(matchedCmNumbers);
      if (cmNumsArr.length > 0) {
        const { error: cmUpdErr } = await supabase
          .from('credit_memos')
          .update({ supplier_name: cleanCanonical, updated_at: nowIso })
          .in('credit_memo_number', cmNumsArr)
          .select('credit_memo_number');
        if (cmUpdErr) {
          summary.errors.push(`Credit memos update notice: ${cmUpdErr.message}`);
        }
        summary.updatedCreditMemosCount = cmNumsArr.length;
      }

      // Sync `consolidated_cm_items_store` if any consolidated item references an old name
      const { data: cmStoreRow } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', CONSOLIDATED_CM_SETTINGS_KEY)
        .maybeSingle();

      if (cmStoreRow?.value && typeof cmStoreRow.value === 'object') {
        let storeChanged = false;
        const nextStore = { ...cmStoreRow.value };
        for (const [cmNo, entry] of Object.entries(nextStore)) {
          if (!entry || typeof entry !== 'object') continue;
          const entryIsTest = Boolean(entry.is_test || /^CM-TEST-/i.test(cmNo));
          if (entryIsTest !== modeFlag) continue;
          if (Array.isArray(entry.consolidated_items)) {
            let entryModified = false;
            const nextItems = entry.consolidated_items.map((it) => {
              const rawName = String(it?.supplier_name || '').trim();
              const k = normalizeCustomerDirectoryKey(rawName);
              if (k && sourceKeySet.has(k) && rawName !== cleanCanonical) {
                entryModified = true;
                return { ...it, supplier_name: cleanCanonical };
              }
              return it;
            });
            if (entryModified) {
              nextStore[cmNo] = { ...entry, consolidated_items: nextItems, updated_at: nowIso };
              storeChanged = true;
              if (!matchedCmNumbers.has(cmNo)) {
                matchedCmNumbers.add(cmNo);
                summary.updatedCreditMemosCount = matchedCmNumbers.size;
              }
            }
          }
        }
        if (storeChanged) {
          await supabase
            .from('rma_settings')
            .upsert({
              key: CONSOLIDATED_CM_SETTINGS_KEY,
              value: nextStore,
              updated_at: nowIso
            }, { onConflict: 'key' });
          try {
            localStorage.setItem(CONSOLIDATED_CM_LOCAL_KEY, JSON.stringify(nextStore));
          } catch {}
        }
      }

      // Update localStorage credit memos cache if present
      try {
        const rawLocal = localStorage.getItem(CREDIT_MEMOS_STORAGE_KEY);
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal);
          if (Array.isArray(parsed)) {
            const nextLocal = parsed.map((m) => {
              if (!m || Boolean(isTestRecord(m)) !== modeFlag) return m;
              const rawName = String(m.supplier_name || '').trim();
              const k = normalizeCustomerDirectoryKey(rawName);
              if (k && sourceKeySet.has(k) && rawName !== cleanCanonical) {
                return { ...m, supplier_name: cleanCanonical, updated_at: nowIso };
              }
              return m;
            });
            localStorage.setItem(CREDIT_MEMOS_STORAGE_KEY, JSON.stringify(nextLocal));
          }
        }
      } catch {}
    } catch (err) {
      summary.errors.push(`Credit memos merge warning: ${err?.message || err}`);
    }

    // 3. Targeted `rma_invites` update (only if any invites match old customer names in active mode)
    if (oldNames.length > 0) {
      try {
        const { data: invRows, error: invErr } = await supabase
          .from('rma_invites')
          .select('token, entity_name, store_branch, stream_type')
          .eq('stream_type', 'customer_inbound')
          .in('store_branch', oldNames);
        if (!invErr && Array.isArray(invRows) && invRows.length > 0) {
          const matchedTokens = invRows
            .filter((inv) => Boolean(isTestInviteToken(inv)) === modeFlag)
            .map((inv) => inv.token)
            .filter(Boolean);
          if (matchedTokens.length > 0) {
            await supabase
              .from('rma_invites')
              .update({
                entity_name: cleanCanonical,
                store_branch: cleanCanonical,
                updated_at: nowIso
              })
              .in('token', matchedTokens)
              .select('token');
            summary.updatedInvitesCount = matchedTokens.length;

            // Mirror to rma_settings.customer_rma_invites_store only if tokens were updated
            const { data: invSettings } = await supabase
              .from('rma_settings')
              .select('value')
              .eq('key', INVITES_SETTINGS_KEY)
              .maybeSingle();
            if (Array.isArray(invSettings?.value)) {
              const tokenSet = new Set(matchedTokens);
              const nextInvList = invSettings.value.map((inv) =>
                tokenSet.has(inv?.token)
                  ? { ...inv, entity_name: cleanCanonical, store_branch: cleanCanonical, updated_at: nowIso }
                  : inv
              );
              await supabase
                .from('rma_settings')
                .upsert({
                  key: INVITES_SETTINGS_KEY,
                  value: nextInvList,
                  updated_at: nowIso
                }, { onConflict: 'key' });
              try {
                localStorage.setItem(INVITES_LOCAL_KEY, JSON.stringify(nextInvList));
              } catch {}
            }
          }
        }
      } catch (err) {
        summary.errors.push(`Customer invites merge notice: ${err?.message || err}`);
      }
    }

    // 4. Consolidate Customer Directory (strictly mode-isolated, with aliases)
    try {
      const currentDir = await customerDirectoryService.loadDirectory({ isTestMode: modeFlag });
      const { consolidatedEntry, nextDirectory } = consolidateCustomerDirectoryEntries(
        currentDir,
        cleanCanonical,
        cleanSources,
        { preferredAddress, nowIso }
      );
      const persistedDir = await customerDirectoryService.replaceDirectory(nextDirectory, {
        isTestMode: modeFlag
      });
      summary.directory = persistedDir;
      summary.consolidatedEntry = consolidatedEntry;
    } catch (err) {
      summary.errors.push(`Customer directory consolidation error: ${err?.message || err}`);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('rma-data-changed', {
          detail: { type: 'customers-merged', canonicalName: cleanCanonical, isTestMode: modeFlag }
        })
      );
    }

    return summary;
  }
};
