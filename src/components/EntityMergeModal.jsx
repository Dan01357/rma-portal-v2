import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  GitMerge,
  Search,
  CheckSquare,
  Square,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mail,
  Smartphone,
  MapPin,
  User,
  Sparkles,
  Tag
} from 'lucide-react';
import {
  getCompactEntityKey,
  resolveCustomerNameForReport,
  buildMergeImpactPreview
} from '../utils/entityMergeHelpers';
import { normalizeSupplierDirectoryKey, isPlaceholderSupplierName } from '../utils/supplierDirectoryHelpers';
import { normalizeCustomerDirectoryKey, isPlaceholderCustomerName } from '../utils/customerDirectoryHelpers';
import { resolveCanonicalSupplierName } from '../utils/supplierIntegrity';
import { isTestRecord, isTrashedRecord } from '../utils/rmaHelpers';
import { formatPhMobileDisplay } from '../utils/smsHelpers';
import { entityMergeService } from '../services/entityMergeService';
import { notificationService } from '../services/notificationService';

/**
 * Shared Merge / Link Duplicate Names Modal for Suppliers and Customers.
 * Follows Senior Frontend & UX Standards:
 * - Single scrollable body (sticky header + sticky footer, no nested double scrollbars)
 * - Unclipped full-width names (`break-words`) so punctuation differences are unmistakable
 * - Zero-egress live preview of affected RMAs, claims/credit memos, consolidated contacts, and aliases
 * - Strict Live Production vs. Test Mode Sandbox isolation
 */
export default function EntityMergeModal({
  isOpen,
  onClose,
  entityType = 'supplier', // 'supplier' | 'customer'
  isTestMode = false,
  initialSelectedNames = [],
  directory = [],
  reports = [],
  supplierClaims = [],
  creditMemos = [],
  catalogProducts = [],
  currentUser = null,
  onMerged = null
}) {
  const isSupplier = entityType === 'supplier';
  const normalizer = isSupplier ? normalizeSupplierDirectoryKey : normalizeCustomerDirectoryKey;
  const entityLabel = isSupplier ? 'Supplier' : 'Customer';
  const entityLabelPlural = isSupplier ? 'Suppliers' : 'Customers';

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedNames, setSelectedNames] = useState([]);
  const [canonicalMode, setCanonicalMode] = useState('existing'); // 'existing' | 'custom'
  const [selectedCanonical, setSelectedCanonical] = useState('');
  const [customCanonical, setCustomCanonical] = useState('');
  const [preferredAddress, setPreferredAddress] = useState('');
  const [updateCatalogProducts, setUpdateCatalogProducts] = useState(true);
  const [isMerging, setIsMerging] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Build unified candidate list (Directory entries + active RMAs in current mode) with zero extra DB calls
  const candidateItems = useMemo(() => {
    const map = new Map();

    const ensure = (rawName) => {
      const clean = String(rawName || '').trim();
      if (!clean) return null;
      if (isSupplier ? isPlaceholderSupplierName(clean) : isPlaceholderCustomerName(clean)) return null;
      const key = normalizer(clean);
      if (!key) return null;
      if (!map.has(key)) {
        map.set(key, {
          key,
          compactKey: getCompactEntityKey(clean),
          name: clean,
          inDirectory: false,
          directoryEntry: null,
          rmaCount: 0
        });
      }
      return map.get(key);
    };

    for (const entry of (Array.isArray(directory) ? directory : [])) {
      const name = isSupplier
        ? (entry?.supplier_name || entry?.supplierName)
        : (entry?.customer_name || entry?.customerName || entry?.store_branch);
      const item = ensure(name);
      if (!item) continue;
      item.inDirectory = true;
      item.directoryEntry = entry;
      item.name = String(name).trim();
    }

    for (const r of (Array.isArray(reports) ? reports : [])) {
      if (!r || typeof r !== 'object') continue;
      if (isTrashedRecord(r)) continue;
      if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) continue;
      if (isSupplier) {
        if (String(r.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;
        const sName = resolveCanonicalSupplierName(r, { fallback: '' });
        const item = ensure(sName);
        if (item) item.rmaCount += 1;
      } else {
        if (String(r.rma_type || '').toLowerCase() !== 'customer_inbound') continue;
        const cName = resolveCustomerNameForReport(r);
        const item = ensure(cName);
        if (item) item.rmaCount += 1;
      }
    }

    // Detect likely duplicate groups (same compact alphanumeric key, e.g. "Gains Group Inc" & "Gains Group Inc.")
    const compactCounts = new Map();
    for (const item of map.values()) {
      if (!item.compactKey) continue;
      compactCounts.set(item.compactKey, (compactCounts.get(item.compactKey) || 0) + 1);
    }

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        hasSimilarMatch: Boolean(item.compactKey && (compactCounts.get(item.compactKey) || 0) > 1)
      }))
      .sort((a, b) => {
        if (a.hasSimilarMatch !== b.hasSimilarMatch) return a.hasSimilarMatch ? -1 : 1;
        if (a.hasSimilarMatch && b.hasSimilarMatch && a.compactKey !== b.compactKey) {
          return a.compactKey.localeCompare(b.compactKey);
        }
        return a.name.localeCompare(b.name);
      });
  }, [directory, reports, isSupplier, isTestMode, normalizer]);

  // Reset modal state on open
  useEffect(() => {
    if (!isOpen) return;
    const cleanInit = Array.from(
      new Set((Array.isArray(initialSelectedNames) ? initialSelectedNames : []).map((n) => String(n || '').trim()).filter(Boolean))
    );
    setSelectedNames(cleanInit);
    setSearchTerm('');
    setCanonicalMode('existing');
    setCustomCanonical('');
    setPreferredAddress('');
    setUpdateCatalogProducts(!isTestMode);
    setErrorMsg('');
    setIsMerging(false);

    if (cleanInit.length > 0) {
      // Pre-select the candidate with the most RMAs as the default final name
      const byName = new Map(candidateItems.map((it) => [normalizer(it.name), it]));
      const best = [...cleanInit].sort((a, b) => {
        const ra = byName.get(normalizer(a))?.rmaCount || 0;
        const rb = byName.get(normalizer(b))?.rmaCount || 0;
        if (rb !== ra) return rb - ra;
        return b.length - a.length;
      })[0];
      setSelectedCanonical(best || cleanInit[0]);
    } else {
      setSelectedCanonical('');
    }
  }, [isOpen, initialSelectedNames, isTestMode]);

  // Keep selectedCanonical valid when selectedNames changes
  useEffect(() => {
    if (canonicalMode !== 'existing') return;
    if (selectedNames.length === 0) {
      setSelectedCanonical('');
      return;
    }
    if (!selectedCanonical || !selectedNames.includes(selectedCanonical)) {
      const byName = new Map(candidateItems.map((it) => [normalizer(it.name), it]));
      const best = [...selectedNames].sort((a, b) => {
        const ra = byName.get(normalizer(a))?.rmaCount || 0;
        const rb = byName.get(normalizer(b))?.rmaCount || 0;
        if (rb !== ra) return rb - ra;
        return b.length - a.length;
      })[0];
      setSelectedCanonical(best || selectedNames[0]);
    }
  }, [selectedNames, canonicalMode, selectedCanonical, candidateItems, normalizer]);

  const effectiveCanonicalName = canonicalMode === 'custom'
    ? customCanonical.trim()
    : selectedCanonical.trim();

  const weeklyReportConfig = useMemo(
    () => (isSupplier ? notificationService.getWeeklySupplierReportConfig(isTestMode) : null),
    [isSupplier, isTestMode, isOpen]
  );

  const preview = useMemo(() => {
    if (selectedNames.length < 2 || !effectiveCanonicalName) return null;
    return buildMergeImpactPreview({
      entityType,
      sourceNames: selectedNames,
      canonicalName: effectiveCanonicalName,
      preferredAddress,
      reports,
      supplierClaims,
      creditMemos,
      directory,
      catalogProducts,
      weeklyReportConfig,
      isTestMode
    });
  }, [
    entityType,
    selectedNames,
    effectiveCanonicalName,
    preferredAddress,
    reports,
    supplierClaims,
    creditMemos,
    directory,
    catalogProducts,
    weeklyReportConfig,
    isTestMode
  ]);

  const distinctCustomerAddresses = preview?.directoryConsolidation?.distinctAddresses || [];

  const filteredCandidates = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return candidateItems;
    return candidateItems.filter((it) => {
      const e = it.directoryEntry || {};
      const hay = `${it.name} ${e.email_to || ''} ${e.email_cc || ''} ${e.pickup_address || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [candidateItems, searchTerm]);

  const toggleSelectName = (name) => {
    setErrorMsg('');
    setSelectedNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const canConfirm =
    selectedNames.length >= 2 &&
    Boolean(effectiveCanonicalName) &&
    !(isSupplier ? isPlaceholderSupplierName(effectiveCanonicalName) : isPlaceholderCustomerName(effectiveCanonicalName)) &&
    !isMerging;

  const handleConfirmMerge = async () => {
    if (!canConfirm) return;
    setIsMerging(true);
    setErrorMsg('');
    const mergedBy = currentUser?.full_name || currentUser?.name || currentUser?.email || 'Admin';
    try {
      const result = isSupplier
        ? await entityMergeService.mergeSuppliers({
            sourceNames: selectedNames,
            canonicalName: effectiveCanonicalName,
            isTestMode,
            updateCatalogProducts: !isTestMode && updateCatalogProducts,
            reports,
            mergedBy
          })
        : await entityMergeService.mergeCustomers({
            sourceNames: selectedNames,
            canonicalName: effectiveCanonicalName,
            preferredAddress,
            isTestMode,
            reports,
            mergedBy
          });
      onMerged?.(result);
      onClose?.();
    } catch (err) {
      setErrorMsg(err?.message || `Failed merging ${entityLabelPlural.toLowerCase()}.`);
    } finally {
      setIsMerging(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      data-testid="entity-merge-modal"
      className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
      onClick={() => {
        if (!isMerging) onClose?.();
      }}
    >
      <div
        className="w-full max-w-3xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`p-2 rounded-xl border shrink-0 ${
              isSupplier
                ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                : 'bg-sky-500/20 border-sky-400/40 text-sky-300'
            }`}>
              <GitMerge className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black tracking-tight">
                  Merge Duplicate {entityLabelPlural}
                </h2>
                <span
                  data-testid="entity-merge-scope-badge"
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    isTestMode
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-emerald-400 text-slate-950'
                  }`}
                >
                  {isTestMode ? 'Test Mode Sandbox' : 'Live Production'}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                Combine 2 or more duplicate {entityLabel.toLowerCase()} names into one final name. All matching RMAs, ledgers, and directory contacts will be consolidated cleanly.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isMerging}
            onClick={() => onClose?.()}
            aria-label={`Close Merge ${entityLabelPlural}`}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single Scrollable Body (No nested double scrollbars) */}
        <div className="p-5 flex-1 overflow-y-auto space-y-5 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-2xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: Select 2+ Names */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                1. Select 2 or More {entityLabel} Names to Merge
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 font-black text-[11px]">
                {selectedNames.length} Selected
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                data-testid="entity-merge-search-input"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Filter ${entityLabelPlural.toLowerCase()} by name or email...`}
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {filteredCandidates.length === 0 ? (
              <div className="p-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-slate-500">
                No {entityLabelPlural.toLowerCase()} found in {isTestMode ? 'Test Mode Sandbox' : 'Live Production'}.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                {filteredCandidates.map((item) => {
                  const isChecked = selectedNames.includes(item.name);
                  const entry = item.directoryEntry;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      data-testid={`entity-merge-option-${item.key}`}
                      onClick={() => toggleSelectName(item.name)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-start gap-3 transition-colors cursor-pointer ${
                        isChecked
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400">
                        {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-slate-900 dark:text-white break-words">
                            {item.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {item.rmaCount} RMA{item.rmaCount === 1 ? '' : 's'}
                          </span>
                          {item.hasSimilarMatch && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                              <Sparkles className="w-2.5 h-2.5" />
                              Similar Name
                            </span>
                          )}
                          {!item.inDirectory && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500">
                              RMA Only
                            </span>
                          )}
                        </div>
                        {entry && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5 break-all">
                            {entry.email_to && <span>TO: {entry.email_to}</span>}
                            {entry.email_cc && <span>CC: {entry.email_cc}</span>}
                            {entry.contact_phone && <span>SMS: {formatPhMobileDisplay(entry.contact_phone)}</span>}
                            {!isSupplier && entry.pickup_address && <span>Address: {entry.pickup_address}</span>}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* STEP 2: Choose or Enter Final Canonical Name */}
          {selectedNames.length >= 2 && (
            <section className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                2. Choose Final {entityLabel} Name
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                All selected {entityLabel.toLowerCase()} records will be updated to this exact name.
              </p>

              <div className="space-y-2">
                {selectedNames.map((name) => {
                  const active = canonicalMode === 'existing' && selectedCanonical === name;
                  return (
                    <label
                      key={name}
                      className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name="canonicalEntityName"
                        data-testid={`entity-merge-canonical-radio-${normalizer(name)}`}
                        checked={active}
                        onChange={() => {
                          setCanonicalMode('existing');
                          setSelectedCanonical(name);
                        }}
                        className="w-4 h-4 text-emerald-600 focus:ring-emerald-500 shrink-0"
                      />
                      <span className="font-black text-slate-900 dark:text-white break-words">{name}</span>
                    </label>
                  );
                })}

                <div
                  className={`p-3 rounded-xl border transition-colors ${
                    canonicalMode === 'custom'
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="canonicalEntityName"
                      data-testid="entity-merge-canonical-custom-radio"
                      checked={canonicalMode === 'custom'}
                      onChange={() => setCanonicalMode('custom')}
                      className="w-4 h-4 text-emerald-600 focus:ring-emerald-500 shrink-0"
                    />
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      Enter a different final name
                    </span>
                  </label>
                  {canonicalMode === 'custom' && (
                    <input
                      type="text"
                      data-testid="entity-merge-canonical-custom-input"
                      value={customCanonical}
                      onChange={(e) => setCustomCanonical(e.target.value)}
                      placeholder={`Type exact final ${entityLabel.toLowerCase()} name...`}
                      className="mt-2 w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  )}
                </div>
              </div>
            </section>
          )}

          {/* STEP 3: Clear Preview Before Confirming */}
          {preview && (
            <section
              data-testid="entity-merge-preview"
              className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800"
            >
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                3. Review Changes Before Merging
              </h3>

              {/* Affected Records Summary Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-black uppercase text-slate-400">
                    {isSupplier ? 'Supplier RTV RMAs' : 'Customer Hub RMAs'}
                  </div>
                  <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                    {preview.matchedReportsCount} to update
                  </div>
                  {preview.sampleRmaNumbers.length > 0 && (
                    <div className="text-[10px] font-mono text-slate-500 mt-1 break-words">
                      {preview.sampleRmaNumbers.slice(0, 4).join(', ')}
                      {preview.matchedReportsCount > 4 ? ` +${preview.matchedReportsCount - 4} more` : ''}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-black uppercase text-slate-400">
                    {isSupplier ? 'Debit Claims Ledger' : 'Credit Memos'}
                  </div>
                  <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                    {isSupplier
                      ? `${preview.matchedClaimsCount} to update`
                      : `${preview.matchedCreditMemosCount} to update`}
                  </div>
                  {isSupplier && preview.sampleClaimNumbers.length > 0 && (
                    <div className="text-[10px] font-mono text-slate-500 mt-1 break-words">
                      {preview.sampleClaimNumbers.slice(0, 3).join(', ')}
                    </div>
                  )}
                  {!isSupplier && preview.sampleCreditMemoNumbers.length > 0 && (
                    <div className="text-[10px] font-mono text-slate-500 mt-1 break-words">
                      {preview.sampleCreditMemoNumbers.slice(0, 3).join(', ')}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-black uppercase text-slate-400">Directory Entries</div>
                  <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                    {selectedNames.length} → 1 Entry
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {preview.directoryConsolidation?.consolidatedEntry?.aliases?.length || 0} alias(es) preserved
                  </div>
                </div>
              </div>

              {/* Customer Address Picker if merged entries have differing addresses */}
              {!isSupplier && distinctCustomerAddresses.length > 1 && (
                <div className="p-3.5 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-2">
                  <div className="text-[11px] font-black text-sky-900 dark:text-sky-200">
                    Multiple Pickup Addresses Found — Choose Which Address to Keep:
                  </div>
                  {distinctCustomerAddresses.map((addr) => {
                    const chosen = (preferredAddress || distinctCustomerAddresses[0]) === addr;
                    return (
                      <label key={addr} className="flex items-start gap-2 cursor-pointer text-[11px]">
                        <input
                          type="radio"
                          name="preferredCustomerAddress"
                          checked={chosen}
                          onChange={() => setPreferredAddress(addr)}
                          className="mt-0.5 w-3.5 h-3.5 text-sky-600 shrink-0"
                        />
                        <span className="text-slate-800 dark:text-slate-200 break-words">{addr}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Consolidated Directory Entry Preview */}
              {preview.directoryConsolidation?.consolidatedEntry && (
                <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-black text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="break-words">
                        Resulting Directory Contact: {preview.directoryConsolidation.consolidatedEntry.supplier_name || preview.directoryConsolidation.consolidatedEntry.customer_name}
                      </span>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      preview.directoryConsolidation.consolidatedEntry.email_enabled !== false
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                    }`}>
                      External Email: {preview.directoryConsolidation.consolidatedEntry.email_enabled !== false ? 'Enabled' : 'Suppressed'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 break-all">
                        <strong>TO:</strong> {preview.directoryConsolidation.consolidatedEntry.email_to || <span className="italic text-slate-400">None</span>}
                      </div>
                    </div>
                    <div className="flex items-start gap-1.5 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 break-all">
                        <strong>CC:</strong> {preview.directoryConsolidation.consolidatedEntry.email_cc || <span className="italic text-slate-400">None</span>}
                      </div>
                    </div>
                    <div className="flex items-start gap-1.5 min-w-0">
                      <Smartphone className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <strong>Mobile # (SMS):</strong>{' '}
                        {preview.directoryConsolidation.consolidatedEntry.contact_phone
                          ? formatPhMobileDisplay(preview.directoryConsolidation.consolidatedEntry.contact_phone)
                          : <span className="italic text-slate-400">None</span>}
                      </div>
                    </div>
                    <div className="flex items-start gap-1.5 min-w-0">
                      <User className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 break-words">
                        <strong>Contact Person:</strong> {preview.directoryConsolidation.consolidatedEntry.contact_person || <span className="italic text-slate-400">None</span>}
                      </div>
                    </div>
                    {!isSupplier && (
                      <div className="sm:col-span-2 flex items-start gap-1.5 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 break-words">
                          <strong>Pickup Address:</strong> {preview.directoryConsolidation.consolidatedEntry.pickup_address || <span className="italic text-slate-400">None</span>}
                        </div>
                      </div>
                    )}
                    {preview.directoryConsolidation.consolidatedEntry.aliases?.length > 0 && (
                      <div className="sm:col-span-2 flex items-start gap-1.5 min-w-0">
                        <Tag className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 break-words">
                          <strong>Saved Aliases (auto-linked):</strong>{' '}
                          {preview.directoryConsolidation.consolidatedEntry.aliases.join(', ')}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Live-Only Saved Products Catalog Sync Checkbox (Hidden in Test Mode) */}
              {isSupplier && !isTestMode && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="entity-merge-update-catalog-checkbox"
                    checked={updateCatalogProducts}
                    onChange={(e) => setUpdateCatalogProducts(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 dark:text-white">
                      Also update matching Saved Products catalog entries ({preview.matchedCatalogProductsCount} found)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Recommended in Live Production so future RMAs created from Saved Products use <strong>{effectiveCanonicalName}</strong> automatically.
                    </div>
                  </div>
                </label>
              )}

              {isSupplier && preview.weeklyOverridesMigration?.changed && (
                <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-900 dark:text-indigo-200">
                  Weekly Supplier Report custom overrides from merged name(s) will be migrated/cleaned automatically.
                </div>
              )}
            </section>
          )}
        </div>

        {/* Sticky Footer — Single Primary Action */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isMerging}
            onClick={() => onClose?.()}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="entity-merge-confirm-btn"
            disabled={!canConfirm}
            onClick={handleConfirmMerge}
            className={`px-4 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 ${
              isTestMode
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {isMerging ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitMerge className="w-4 h-4" />}
            <span>
              {isMerging
                ? `Merging ${selectedNames.length} ${entityLabelPlural}...`
                : `Merge ${selectedNames.length >= 2 ? selectedNames.length : ''} ${entityLabelPlural}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
