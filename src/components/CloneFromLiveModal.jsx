import React, { useState, useMemo, useEffect } from 'react';
import {
  FlaskConical,
  X,
  Search,
  CheckCircle2,
  ArrowRight,
  Loader2,
  ShieldCheck,
  Building2,
  Receipt,
  FileText,
  ArrowRightLeft,
  Package
} from 'lucide-react';
import { formatDateYmd, formatPeso, isTestRecord } from '../utils/rmaHelpers';
import { findExistingTestClone } from '../utils/cloneToTestMode';
import { buildReplacementLedgerRows } from './ReplacementsLedgerTab';

const CATEGORY_TABS = [
  { id: 'customer_rma', label: 'Customer RMAs', icon: Package },
  { id: 'supplier_rtv', label: 'Supplier RTV', icon: Building2 },
  { id: 'credit_memo', label: 'Credit Memos', icon: Receipt },
  { id: 'debit_claim', label: 'Debit Claims', icon: FileText },
  { id: 'replacements', label: 'Replacements', icon: ArrowRightLeft }
];

export default function CloneFromLiveModal({
  isOpen,
  onClose,
  liveReportsList = [],
  liveCreditMemosList = [],
  liveDebitClaimsList = [],
  testReportsList = [],
  testCreditMemosList = [],
  testDebitClaimsList = [],
  savedProductsList = [],
  onCloneToTestMode,
  onBatchCloneToTestMode = null,
  onNavigateToSandboxSubTab
}) {
  const [activeCategory, setActiveCategory] = useState('customer_rma');
  const [searchQuery, setSearchQuery] = useState('');
  const [cloningKey, setCloningKey] = useState(null);
  const [lastResult, setLastResult] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [isBatchCloning, setIsBatchCloning] = useState(false);
  const [batchProgress, setBatchProgress] = useState(null);
  const [batchResult, setBatchResult] = useState(null);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setCloningKey(null);
      setLastResult(null);
      setSelectedKeys(new Set());
      setIsBatchCloning(false);
      setBatchProgress(null);
      setBatchResult(null);
    }
  }, [isOpen]);

  // Clear selection when switching categories to keep batch actions explicit and single-category
  useEffect(() => {
    setSelectedKeys(new Set());
  }, [activeCategory]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const liveCustomerRmas = useMemo(
    () => (liveReportsList || []).filter((r) => r && !isTestRecord(r) && r.rma_type !== 'supplier_outbound'),
    [liveReportsList]
  );

  const liveSupplierRmas = useMemo(
    () => (liveReportsList || []).filter((r) => r && !isTestRecord(r) && r.rma_type === 'supplier_outbound'),
    [liveReportsList]
  );

  const liveCreditMemos = useMemo(
    () => (liveCreditMemosList || []).filter((m) => m && !isTestRecord(m)),
    [liveCreditMemosList]
  );

  const liveDebitClaims = useMemo(
    () => (liveDebitClaimsList || []).filter((c) => c && !isTestRecord(c)),
    [liveDebitClaimsList]
  );

  const liveReplacements = useMemo(() => {
    const cust = buildReplacementLedgerRows({
      reportsList: liveReportsList,
      savedProductsList,
      stream: 'customer',
      isTestMode: false
    }).map((r) => ({ ...r, _stream: 'customer', _recordType: 'customer_replacement' }));
    const sup = buildReplacementLedgerRows({
      reportsList: liveReportsList,
      savedProductsList,
      stream: 'supplier',
      isTestMode: false
    }).map((r) => ({ ...r, _stream: 'supplier', _recordType: 'supplier_replacement' }));
    return [...cust, ...sup].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }, [liveReportsList, savedProductsList]);

  const counts = {
    customer_rma: liveCustomerRmas.length,
    supplier_rtv: liveSupplierRmas.length,
    credit_memo: liveCreditMemos.length,
    debit_claim: liveDebitClaims.length,
    replacements: liveReplacements.length
  };

  const normalizedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [];
    if (activeCategory === 'customer_rma') {
      list = liveCustomerRmas.map((r) => ({
        key: `cust-${r.id || r.rma_number}`,
        recordType: 'customer_rma',
        refNumber: r.rma_number || `RMA #${r.id}`,
        party: r.store_branch || r.supplier_name || 'Customer Return',
        summary: r.name || 'Item',
        qty: r.quantity || 1,
        amount: null,
        date: r.created_at,
        raw: r
      }));
    } else if (activeCategory === 'supplier_rtv') {
      list = liveSupplierRmas.map((r) => ({
        key: `sup-${r.id || r.rma_number}`,
        recordType: 'supplier_rtv',
        refNumber: r.rma_number || `RMA #${r.id}`,
        party: r.supplier_name || 'Unknown Supplier',
        summary: r.name || 'Item',
        qty: r.quantity || 1,
        amount: null,
        date: r.created_at,
        raw: r
      }));
    } else if (activeCategory === 'credit_memo') {
      list = liveCreditMemos.map((m) => ({
        key: `cm-${m.credit_memo_number}`,
        recordType: 'credit_memo',
        refNumber: m.credit_memo_number,
        party: m.supplier_name || 'Wholesale Customer',
        summary: m.product_name || m.rma_number || 'Credit Memo',
        qty: m.quantity || 1,
        amount: m.credit_amount ?? m.amount ?? 0,
        date: m.credit_issued_at || m.created_at,
        raw: m
      }));
    } else if (activeCategory === 'debit_claim') {
      list = liveDebitClaims.map((c) => ({
        key: `rtv-${c.claim_number || c.claimNumber}`,
        recordType: 'debit_claim',
        refNumber: c.claim_number || c.claimNumber,
        party: c.supplier_name || c.supplierName || 'Unknown Supplier',
        summary: `${Array.isArray(c.items) ? c.items.length : 1} linked RMA(s)`,
        qty: c.total_quantity || 1,
        amount: c.total_claim_amount ?? 0,
        date: c.created_at,
        raw: c
      }));
    } else {
      list = liveReplacements.map((b) => ({
        key: `rep-${b._stream}-${b.ref_number}`,
        recordType: b._recordType,
        stream: b._stream,
        refNumber: b.ref_number,
        party: `${b._stream === 'customer' ? 'Customer' : 'Supplier'}: ${b.party_name}`,
        summary: `${Array.isArray(b.items) ? b.items.length : 1} linked RMA(s)`,
        qty: b.total_quantity || 1,
        amount: b.total_value ?? 0,
        date: b.created_at,
        raw: b
      }));
    }

    if (!q) return list.slice(0, 60);
    return list
      .filter((row) =>
        `${row.refNumber} ${row.party} ${row.summary}`.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [activeCategory, searchQuery, liveCustomerRmas, liveSupplierRmas, liveCreditMemos, liveDebitClaims, liveReplacements]);

  const visibleSelectedRows = useMemo(
    () => normalizedRows.filter((row) => selectedKeys.has(row.key)),
    [normalizedRows, selectedKeys]
  );

  const isAllVisibleSelected = normalizedRows.length > 0 && visibleSelectedRows.length === normalizedRows.length;

  const toggleSelectRow = (rowKey) => {
    if (isBatchCloning) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (isBatchCloning) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (isAllVisibleSelected) {
        normalizedRows.forEach((row) => next.delete(row.key));
      } else {
        normalizedRows.forEach((row) => next.add(row.key));
      }
      return next;
    });
  };

  if (!isOpen) return null;

  const isBusy = Boolean(cloningKey) || isBatchCloning;

  const handleCloneRow = async (row) => {
    if (!onCloneToTestMode || isBusy) return;
    setCloningKey(row.key);
    setLastResult(null);
    setBatchResult(null);
    try {
      const res = await onCloneToTestMode({
        recordType: row.recordType,
        record: row.raw,
        stream: row.stream || undefined,
        forceDuplicate: true,
        suppressToast: true
      });
      if (res?.success) {
        setLastResult({
          sourceRef: row.refNumber,
          newRef: res.refNumber,
          targetSubTab: res.targetSubTab
        });
      }
    } finally {
      setCloningKey(null);
    }
  };

  const handleBatchCloneSelected = async () => {
    if (visibleSelectedRows.length === 0 || isBusy) return;
    setIsBatchCloning(true);
    setLastResult(null);
    setBatchResult(null);
    setBatchProgress({ completed: 0, total: visibleSelectedRows.length });

    try {
      const batchItems = visibleSelectedRows.map((row) => ({
        recordType: row.recordType,
        record: row.raw,
        stream: row.stream || undefined
      }));

      let res = null;
      if (onBatchCloneToTestMode) {
        res = await onBatchCloneToTestMode(batchItems, {
          onProgress: (prog) => setBatchProgress(prog)
        });
      } else if (onCloneToTestMode) {
        const succeeded = [];
        const failed = [];
        let lastTab = 'customer_returns';
        for (let i = 0; i < visibleSelectedRows.length; i++) {
          const row = visibleSelectedRows[i];
          setBatchProgress({ completed: i, total: visibleSelectedRows.length, currentRef: row.refNumber });
          const singleRes = await onCloneToTestMode({
            recordType: row.recordType,
            record: row.raw,
            stream: row.stream || undefined,
            forceDuplicate: true,
            suppressToast: true
          });
          if (singleRes?.success) {
            lastTab = singleRes.targetSubTab || lastTab;
            succeeded.push({ sourceRef: row.refNumber, newRef: singleRes.refNumber, targetSubTab: singleRes.targetSubTab });
          } else {
            failed.push({ sourceRef: row.refNumber, error: singleRes?.error || 'Failed to clone' });
          }
        }
        res = { success: succeeded.length > 0, succeeded, failed, targetSubTab: lastTab };
      }

      if (res) {
        setBatchResult({
          succeeded: Array.isArray(res.succeeded) ? res.succeeded : [],
          failed: Array.isArray(res.failed) ? res.failed : [],
          targetSubTab: res.targetSubTab || 'customer_returns'
        });
        if (Array.isArray(res.succeeded) && res.succeeded.length > 0) {
          setSelectedKeys(new Set());
        }
      }
    } finally {
      setIsBatchCloning(false);
      setBatchProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clone-from-live-title"
      data-testid="clone-from-live-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-50 to-orange-50/60 dark:from-amber-950/40 dark:to-slate-900 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-xl bg-amber-500 text-white shrink-0">
                  <FlaskConical className="w-4 h-4" />
                </span>
                <h2
                  id="clone-from-live-title"
                  className="text-base font-black text-slate-900 dark:text-white leading-tight"
                >
                  Import / Clone Live Record to Test Mode
                </h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Creates an isolated <code className="font-mono font-bold text-amber-800 dark:text-amber-300">-TEST-</code> copy. Test Mode only — real suppliers and customers will not be emailed, and Live records are never modified.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Import from Live modal"
              className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-clone-category={tab.id}
                  onClick={() => setActiveCategory(tab.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {counts[tab.id] || 0}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Input & Select-All Row */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Live Ref #, Customer / Store, Supplier, or Product..."
                aria-label="Search Live records to clone"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {normalizedRows.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-1 text-xs">
                <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="clone-live-select-all"
                    checked={isAllVisibleSelected}
                    disabled={isBatchCloning}
                    onChange={toggleSelectAllVisible}
                    className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                  />
                  <span>
                    Select all visible ({normalizedRows.length})
                  </span>
                </label>
                {visibleSelectedRows.length > 0 && (
                  <span className="text-[11px] font-black text-amber-800 dark:text-amber-300">
                    {visibleSelectedRows.length} selected
                  </span>
                )}
              </div>
            )}
          </div>

          {batchResult && (
            <div
              data-testid="clone-batch-result-banner"
              className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Cloned {batchResult.succeeded.length} of {batchResult.succeeded.length + batchResult.failed.length} Live record{batchResult.succeeded.length + batchResult.failed.length === 1 ? '' : 's'} to Test Mode
                  {batchResult.failed.length > 0 ? ` (${batchResult.failed.length} failed)` : ''}
                </span>
              </span>
              {onNavigateToSandboxSubTab && batchResult.succeeded.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateToSandboxSubTab(batchResult.targetSubTab);
                    onClose?.();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer"
                >
                  <span>View in Sandbox</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {lastResult && (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Cloned <span className="font-mono">{lastResult.sourceRef}</span> →{' '}
                  <span className="font-mono">{lastResult.newRef}</span>
                </span>
              </span>
              {onNavigateToSandboxSubTab && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateToSandboxSubTab(lastResult.targetSubTab);
                    onClose?.();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer"
                >
                  <span>View in Sandbox</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Single Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {normalizedRows.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <FlaskConical className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <div className="text-sm font-black text-slate-700 dark:text-slate-200">
                No matching Live records
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try switching categories or clearing your search filter.
              </p>
            </div>
          ) : (
            normalizedRows.map((row) => {
              const existingClone = findExistingTestClone(row.raw, {
                recordType: row.recordType,
                testReportsList,
                testCreditMemosList,
                testDebitClaimsList
              });
              const isCloning = cloningKey === row.key;
              const isSelected = selectedKeys.has(row.key);
              return (
                <div
                  key={row.key}
                  data-testid="clone-live-row"
                  className={`p-3.5 rounded-2xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isSelected
                      ? 'border-amber-400 dark:border-amber-600 bg-amber-50/70 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-amber-300 dark:hover:border-amber-700'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      data-testid={`clone-live-checkbox-${row.refNumber}`}
                      checked={isSelected}
                      disabled={isBatchCloning}
                      onChange={() => toggleSelectRow(row.key)}
                      aria-label={`Select ${row.refNumber} for batch clone`}
                      className="mt-0.5 w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-xs text-slate-900 dark:text-white">
                        {row.refNumber}
                      </span>
                      {row.date && (
                        <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                          {formatDateYmd(row.date)}
                        </span>
                      )}
                      {existingClone && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                          title={`Existing Test Mode copy: ${existingClone.refNumber}`}
                        >
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>In Sandbox: {existingClone.refNumber}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 break-words">
                      {row.party}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 break-words">
                      {row.summary} • Qty: {row.qty}
                      {row.amount !== null && row.amount !== undefined ? ` • ${formatPeso(row.amount)}` : ''}
                    </div>
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCloneRow(row)}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {isCloning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FlaskConical className="w-3.5 h-3.5" />
                      )}
                      <span>{isCloning ? 'Cloning...' : existingClone ? 'Clone Another Copy' : 'Clone to Test Mode'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Sticky Footer / Batch Action Bar */}
        {visibleSelectedRows.length > 0 ? (
          <div
            data-testid="clone-batch-action-bar"
            className="shrink-0 px-5 py-3 border-t border-amber-300 dark:border-amber-800 bg-slate-900 dark:bg-slate-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2.5 text-xs">
              <span className="w-6 h-6 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center font-black shrink-0">
                {visibleSelectedRows.length}
              </span>
              <span className="font-bold text-slate-100">
                {isBatchCloning && batchProgress
                  ? `Cloning ${Math.min(batchProgress.completed + 1, batchProgress.total)} of ${batchProgress.total}...`
                  : `${visibleSelectedRows.length} Live record${visibleSelectedRows.length === 1 ? '' : 's'} selected`}
              </span>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={isBatchCloning}
                onClick={() => setSelectedKeys(new Set())}
                className="px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                data-testid="clone-batch-submit-btn"
                disabled={isBusy}
                onClick={handleBatchCloneSelected}
                className="flex-1 sm:flex-none px-4 py-2 sm:py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isBatchCloning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="w-3.5 h-3.5" />
                )}
                <span>
                  {isBatchCloning
                    ? `Cloning (${batchProgress?.completed || 0}/${batchProgress?.total || visibleSelectedRows.length})...`
                    : `Clone Selected (${visibleSelectedRows.length}) to Test Mode`}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="shrink-0 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Test Mode only — real suppliers and customers will not be emailed.</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
