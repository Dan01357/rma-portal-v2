import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  Package,
  Truck,
  FileText,
  RefreshCw,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CheckCircle2
} from 'lucide-react';
import { receivingLookupService } from '../services/receivingLookupService';
import { formatReceivingDeliveredDateYmd } from '../utils/receivingLookupHelpers';

export default function WarehouseReceivingInspectorModal({
  isOpen,
  onClose,
  initialMode = 'sku',
  initialQuery = ''
}) {
  const [searchMode, setSearchMode] = useState(initialMode === 'reference' ? 'reference' : 'sku');
  const [queryInput, setQueryInput] = useState(initialQuery || '');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // On-demand full slip expansion keyed by reference_number
  const [expandedSlipRef, setExpandedSlipRef] = useState(null);
  const [slipLoadingRef, setSlipLoadingRef] = useState(null);
  const [slipByRef, setSlipByRef] = useState({});

  const runSearch = async (modeToUse, rawQ, { forceRefresh = false } = {}) => {
    const cleanQ = String(rawQ || '').trim();
    if (!cleanQ) {
      setErrorMsg(modeToUse === 'reference' ? 'Enter a Receiving Reference # (e.g. RCV-2026-0881).' : 'Enter a product SKU to inspect warehouse deliveries.');
      return;
    }
    setIsLoading(true);
    setErrorMsg('');
    setExpandedSlipRef(null);
    try {
      if (modeToUse === 'reference') {
        const res = await receivingLookupService.lookupByReference(cleanQ, { forceRefresh });
        setResult({ mode: 'reference', query: cleanQ, ...res });
      } else {
        const res = await receivingLookupService.lookupBySku(cleanQ, { forceRefresh });
        setResult({ mode: 'sku', query: cleanQ, ...res });
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to query Warehouse Receiving System right now.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const nextMode = initialMode === 'reference' ? 'reference' : 'sku';
    setSearchMode(nextMode);
    setQueryInput(initialQuery || '');
    setErrorMsg('');
    setExpandedSlipRef(null);
    if (initialQuery && String(initialQuery).trim()) {
      runSearch(nextMode, initialQuery);
    } else {
      setResult(null);
    }
  }, [isOpen, initialMode, initialQuery]);

  if (!isOpen) return null;

  const handleToggleFullSlip = async (refNumber) => {
    const cleanRef = String(refNumber || '').trim();
    if (!cleanRef) return;
    if (expandedSlipRef === cleanRef) {
      setExpandedSlipRef(null);
      return;
    }
    setExpandedSlipRef(cleanRef);
    if (slipByRef[cleanRef]) return;
    setSlipLoadingRef(cleanRef);
    try {
      const slipRes = await receivingLookupService.lookupByReference(cleanRef);
      setSlipByRef((prev) => ({
        ...prev,
        [cleanRef]: slipRes?.data || { _unavailable: true }
      }));
    } catch {
      setSlipByRef((prev) => ({
        ...prev,
        [cleanRef]: { _unavailable: true }
      }));
    } finally {
      setSlipLoadingRef(null);
    }
  };

  const renderItemsTable = (items = [], emptyLabel = 'No line items returned.') => {
    if (!Array.isArray(items) || items.length === 0) {
      return <p className="text-xs text-slate-500 dark:text-slate-400 italic py-2">{emptyLabel}</p>;
    }
    return (
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <th className="py-2 px-2.5 font-black">SKU</th>
              <th className="py-2 px-2.5 font-black">Item / Catalog Name</th>
              <th className="py-2 px-2.5 font-black">Barcode</th>
              <th className="py-2 px-2.5 font-black text-right">Qty / Unit</th>
              <th className="py-2 px-2.5 font-black text-right">Pcs/Unit</th>
              <th className="py-2 px-2.5 font-black text-right">Total Pcs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700 bg-white dark:bg-slate-900">
            {items.map((it, idx) => (
              <tr key={`${it.id || it.sku || idx}-${idx}`}>
                <td className="py-2 px-2.5 font-mono font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {it.sku || '—'}
                </td>
                <td className="py-2 px-2.5 text-slate-800 dark:text-slate-100 min-w-[180px]">
                  <div className="font-bold leading-snug">{it.item_name || it.catalog_name || 'Unnamed Item'}</div>
                  {it.catalog_name && it.item_name && it.catalog_name !== it.item_name && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">{it.catalog_name}</div>
                  )}
                </td>
                <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {it.barcode || '—'}
                </td>
                <td className="py-2 px-2.5 text-right font-bold whitespace-nowrap">
                  {it.quantity ?? 0} {it.unit || 'pc'}
                </td>
                <td className="py-2 px-2.5 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {it.pieces_per_unit ?? '—'}
                </td>
                <td className="py-2 px-2.5 text-right font-black text-teal-700 dark:text-teal-300 whitespace-nowrap">
                  {it.total_pieces ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div
      data-testid="warehouse-receiving-inspector-modal"
      className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
        {/* Sticky Header */}
        <div className="px-4 sm:px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Truck className="w-5 h-5 text-teal-400 shrink-0" />
              <h2 className="text-base sm:text-lg font-black truncate">Warehouse Receiving Inspector</h2>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Live read-only lookup from Procurement &amp; Receiving System (on-demand, zero Supabase sync).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Warehouse Receiving Inspector"
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Search Controls */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(searchMode, queryInput);
            }}
            className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="receiving-inspector-mode-sku"
                onClick={() => {
                  setSearchMode('sku');
                  setErrorMsg('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  searchMode === 'sku'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600'
                }`}
              >
                Search by SKU
              </button>
              <button
                type="button"
                data-testid="receiving-inspector-mode-ref"
                onClick={() => {
                  setSearchMode('reference');
                  setErrorMsg('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  searchMode === 'reference'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600'
                }`}
              >
                Search by Receiving Ref #
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="receiving-inspector-query-input"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder={searchMode === 'reference' ? 'Enter Receiving Ref # (e.g. RCV-2026-0881)' : 'Enter exact SKU (e.g. SKU-1001)'}
                  className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <button
                type="submit"
                data-testid="receiving-inspector-search-btn"
                disabled={isLoading}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                <span>{isLoading ? 'Checking...' : 'Inspect Receiving'}</span>
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{errorMsg}</p>
            )}
          </form>

          {/* Server unconfigured notice */}
          {result && result.configured === false && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div>
                <strong>Receiving API Key Not Configured Yet:</strong> Add server-side <code className="font-mono font-bold">RECEIVING_API_KEY</code> in <code className="font-mono">.env.local</code> (local) and Vercel Project Environment Variables (production) to enable live warehouse receiving inspection.
              </div>
            </div>
          )}

          {/* Rate limit notice */}
          {result && result.rate_limited && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs">
              Upstream Receiving API rate limit reached (60 req/min). Please wait a few seconds and try again.
            </div>
          )}

          {/* Upstream API error notice */}
          {result && result.configured !== false && result.success === false && !result.rate_limited && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="space-y-0.5">
                <div>
                  <strong>Warehouse Receiving API Error:</strong>{' '}
                  {result.upstream_status
                    ? `Upstream returned HTTP ${result.upstream_status} (verify RECEIVING_API_KEY & RECEIVING_API_BASE_URL in Vercel).`
                    : `${result.error || 'UPSTREAM_ERROR'}${result.error_detail ? ` — ${result.error_detail}` : ''}`}
                </div>
              </div>
            </div>
          )}

          {/* SKU Search Results */}
          {result && result.mode === 'sku' && result.configured !== false && result.success !== false && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    SKU: <span className="font-mono text-teal-700 dark:text-teal-300">{result.query}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold">
                    {Array.isArray(result.suppliers) ? result.suppliers.length : 0} Unique Supplier(s)
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold">
                    {Array.isArray(result.records) ? result.records.length : 0} Delivery Slip(s)
                  </span>
                </div>
                {result.cached && (
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Cached (5m TTL)</span>
                )}
              </div>

              {Array.isArray(result.records) && result.records.length > 0 ? (
                <div className="space-y-3" data-testid="receiving-inspector-records-list">
                  {result.records.map((rec, idx) => {
                    const refNum = rec.reference_number || `Record #${rec.id || idx + 1}`;
                    const deliveredYmd = formatReceivingDeliveredDateYmd(rec.received_at);
                    const isExpanded = expandedSlipRef === rec.reference_number;
                    const fullSlip = rec.reference_number ? slipByRef[rec.reference_number] : null;
                    return (
                      <div
                        key={`${rec.id || refNum}-${idx}`}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2.5 shadow-2xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-black text-indigo-700 dark:text-indigo-300">
                                {refNum}
                              </span>
                              {deliveredYmd && (
                                <span className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold">
                                  Delivered: {deliveredYmd}
                                </span>
                              )}
                              {rec.status && (
                                <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold uppercase">
                                  {rec.status}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-black text-slate-900 dark:text-white break-words">
                              {rec.supplier_name}
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 font-mono">
                              <span>PO #: <strong>{rec.po_number || '—'}</strong></span>
                              <span>SI #: <strong>{rec.sales_invoice_number || '—'}</strong></span>
                            </div>
                          </div>

                          {rec.reference_number && (
                            <button
                              type="button"
                              data-testid={`receiving-inspector-view-slip-${rec.reference_number}`}
                              onClick={() => handleToggleFullSlip(rec.reference_number)}
                              className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>{isExpanded ? 'Hide Full Slip' : 'View Full Slip'}</span>
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>

                        {/* Matched SKU item(s) */}
                        <div>
                          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                            Matched SKU Line Item(s)
                          </div>
                          {renderItemsTable(rec.matched_items)}
                        </div>

                        {/* Expanded Full Slip (all items on that delivery) */}
                        {isExpanded && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                            <div className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                              Full Receiving Slip Items ({rec.reference_number})
                            </div>
                            {slipLoadingRef === rec.reference_number ? (
                              <p className="text-xs text-slate-500 animate-pulse py-1">Loading full receiving slip...</p>
                            ) : fullSlip?._unavailable ? (
                              <p className="text-xs text-amber-600 dark:text-amber-400">Full receiving slip details could not be loaded for {rec.reference_number}.</p>
                            ) : (
                              renderItemsTable(fullSlip?.items || [], 'No additional items on this receiving slip.')
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 space-y-1">
                  <Package className="w-7 h-7 mx-auto opacity-50" />
                  <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    No exact SKU receiving records found for <span className="font-mono">{result.query}</span>
                  </div>
                  <p className="text-xs">
                    RMAs for this SKU will remain <span className="font-bold">Pending Assignment</span> until a matching warehouse delivery exists.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Reference # Search Results */}
          {result && result.mode === 'reference' && result.configured !== false && result.success !== false && (
            <div className="space-y-3">
              {result.data ? (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3" data-testid="receiving-inspector-slip-detail">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        <span className="font-mono text-sm font-black text-indigo-700 dark:text-indigo-300">
                          {result.data.reference_number || result.query}
                        </span>
                        {result.data.received_at && (
                          <span className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold">
                            Delivered: {formatReceivingDeliveredDateYmd(result.data.received_at)}
                          </span>
                        )}
                      </div>
                      <div className="text-base font-black text-slate-900 dark:text-white mt-1">
                        {result.data.supplier_name || 'Unknown Supplier'}
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                        <span>PO #: <strong>{result.data.po_number || '—'}</strong></span>
                        <span>SI #: <strong>{result.data.sales_invoice_number || '—'}</strong></span>
                        <span>Status: <strong className="uppercase">{result.data.status || '—'}</strong></span>
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      Received Items ({Array.isArray(result.data.items) ? result.data.items.length : 0})
                    </div>
                    {renderItemsTable(result.data.items || [])}
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  No receiving slip found for reference <span className="font-mono font-bold">{result.query}</span>.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
