import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowRightLeft,
  Search,
  Printer,
  CheckCircle2,
  Clock,
  Building2,
  Package,
  RefreshCw,
  ExternalLink,
  XCircle,
  FlaskConical,
  Download,
  Mail,
  Edit3
} from 'lucide-react';
import { replacementLedgerService } from '../services/replacementLedgerService';
import { notificationService } from '../services/notificationService';
import {
  formatDateYmd,
  formatPeso,
  computeItemPiecesAndValue,
  isTestRecord
} from '../utils/rmaHelpers';
import {
  LEDGER_STATUS_BADGES,
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../utils/ledgerHelpers';
import { downloadLedgerReportXlsx } from '../utils/exportLedgerXlsx';
import SupplierPickupFormModal from './SupplierPickupFormModal';
import LedgerStatusModal from './LedgerStatusModal';
import TableRowActionsMenu from './TableRowActionsMenu';

/**
 * Pure extractor for Customer or Supplier Replacement batches from rma_reports.
 * Exported so server-side Excel email handlers & unit tests use the exact same grouping logic.
 */
export function buildReplacementLedgerRows({
  reportsList = [],
  savedProductsList = [],
  metaMap = {},
  stream = 'customer', // 'customer' | 'supplier'
  isTestMode = false
} = {}) {
  const isCustomer = stream === 'customer';
  const grouped = new Map();

  (reportsList || []).forEach((r) => {
    if (!r) return;
    if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) return;

    const isSupplierReport = r.rma_type === 'supplier_outbound';
    if (isCustomer && isSupplierReport) return;
    if (!isCustomer && !isSupplierReport) return;

    const meta = r.ai_document_metadata || {};
    const pu = meta.supplier_pickup || {};
    const cpu = meta.customer_pickup || {};
    const disp = String(pu.disposition || meta.simple_rtv_disposition || r.disposition || '').toLowerCase();
    const claimNo = String(pu.claim_number || '').trim();
    const upperClaim = claimNo.toUpperCase();

    const isMatch = isCustomer
      ? (disp === 'customer_exchange' || disp === 'replacement' || upperClaim.startsWith('BUF-') || upperClaim.startsWith('REP-'))
      : (disp === 'supplier_exchange' || disp === 'replacement');

    if (!isMatch) return;

    const rmaNum = String(r.rma_number || r.rmaNumber || '').trim();
    const refNumber = claimNo || (isCustomer ? `BUF-${rmaNum}` : `RTV-${rmaNum}`);
    const key = refNumber.toUpperCase();
    const savedMeta = metaMap?.[key] || {};

    if (!grouped.has(key)) {
      const partyName = isCustomer
        ? (cpu.destination_name || pu.customer_name || r.store_branch || r.customer_name || 'Wholesale Customer')
        : (pu.supplier_name || r.supplier_name || 'Unknown Supplier');

      const defaultStatus = r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated';
      const defaultRefs = isCustomer
        ? normalizeDeductionSiNumbers(savedMeta.deduction_si_numbers || pu.pull_out_ref || '')
        : normalizeDeductionSiNumbers(savedMeta.deduction_si_numbers || '');

      grouped.set(key, {
        id: refNumber,
        ref_number: refNumber,
        party_name: partyName,
        supplier_name: isCustomer ? '' : partyName,
        customer_branch: isCustomer ? partyName : '',
        status: normalizeLedgerStatus(savedMeta.status || defaultStatus),
        deduction_si_numbers: defaultRefs,
        settlement_notes: String(savedMeta.settlement_notes || '').trim(),
        processed_by: pu.processed_by || r.inspected_by || 'Staff',
        prepared_by: pu.processed_by || r.inspected_by || 'Staff',
        created_at: pu.picked_up_at || pu.prepared_at || meta.simple_rtv_updated_at || r.created_at,
        total_quantity: 0,
        total_value: 0,
        linked_rmas: [],
        items: [],
        cloned_from_live: savedMeta.cloned_from_live || meta.cloned_from_live || null
      });
    }

    const entry = grouped.get(key);
    const calc = computeItemPiecesAndValue(r, savedProductsList);
    entry.total_quantity += calc.totalPieces || Number(r.quantity || 1);
    entry.total_value += calc.totalWithVat || 0;
    if (rmaNum && !entry.linked_rmas.includes(rmaNum)) {
      entry.linked_rmas.push(rmaNum);
    }
    entry.items.push(r);
  });

  return Array.from(grouped.values()).sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
}

/**
 * Dedicated Replacements Ledger for:
 * - stream="customer": Customer Replacements (BUF- / REP- / customer_exchange)
 * - stream="supplier": Supplier Replacements (RTV- / supplier_exchange)
 */
export default function ReplacementsLedgerTab({
  stream = 'customer',
  reportsList = [],
  savedProductsList = [],
  onOpenReport = null,
  isTestMode = false,
  currentUser = null,
  onCloneToTestMode = null
}) {
  const isCustomer = stream === 'customer';
  const ledgerType = isCustomer ? 'customer_replacements' : 'supplier_replacements';
  const [metaMap, setMetaMap] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [printModalBatch, setPrintModalBatch] = useState(null);
  const [statusModalRow, setStatusModalRow] = useState(null);
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [isEmailingReport, setIsEmailingReport] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);

  const loadMeta = async () => {
    setIsLoading(true);
    try {
      const m = await replacementLedgerService.getMetaMap();
      setMetaMap(m && typeof m === 'object' ? m : {});
    } catch (err) {
      console.warn('Could not load replacement ledger metadata:', err?.message || err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, [stream, isTestMode]);

  const rows = useMemo(() => {
    return buildReplacementLedgerRows({
      reportsList,
      savedProductsList,
      metaMap,
      stream,
      isTestMode: Boolean(isTestMode)
    });
  }, [reportsList, savedProductsList, metaMap, stream, isTestMode]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      const itemMatch = (row.items || []).some((it) =>
        String(it?.rma_number || '').toLowerCase().includes(q) ||
        String(it?.name || it?.product_name || '').toLowerCase().includes(q) ||
        String(it?.code || it?.sku || it?.barcode || '').toLowerCase().includes(q)
      );
      const refMatch = (row.deduction_si_numbers || []).some((si) => String(si).toLowerCase().includes(q));
      return (
        String(row.ref_number || '').toLowerCase().includes(q) ||
        String(row.party_name || '').toLowerCase().includes(q) ||
        String(row.processed_by || '').toLowerCase().includes(q) ||
        refMatch ||
        itemMatch
      );
    });
  }, [rows, searchQuery, statusFilter]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.count += 1;
        acc.units += Number(r.total_quantity || 0);
        acc.value += Number(r.total_value || 0);
        if (r.status === 'settled') acc.settled += 1;
        return acc;
      },
      { count: 0, units: 0, value: 0, settled: 0 }
    );
  }, [filteredRows]);

  const handleSaveStatus = async ({ status, deductionSiNumbers, settlementNotes }) => {
    if (!statusModalRow) return;
    setIsSavingStatus(true);
    try {
      await replacementLedgerService.updateReplacementStatus(statusModalRow.ref_number, status, {
        deductionSiNumbers,
        settlementNotes,
        updatedBy: currentUser?.name || currentUser?.email || 'Staff',
        stream,
        isTestMode: Boolean(isTestMode)
      });
      await loadMeta();
      setStatusModalRow(null);
      setActionFeedback({
        type: 'success',
        text: `Updated ${statusModalRow.ref_number} to ${LEDGER_STATUS_BADGES[status]?.label || status}.`
      });
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleDownloadXlsx = async () => {
    try {
      await downloadLedgerReportXlsx({
        ledgerType,
        records: filteredRows,
        isTestMode: Boolean(isTestMode)
      });
    } catch (err) {
      setActionFeedback({ type: 'error', text: err?.message || 'Could not download Excel report.' });
    }
  };

  const handleEmailReportNow = async () => {
    setIsEmailingReport(true);
    setActionFeedback(null);
    try {
      const res = await notificationService.sendLedgerReportEmailNow({
        ledgerType,
        isTestMode: Boolean(isTestMode),
        triggeredBy: currentUser?.name || currentUser?.email || 'Admin'
      });
      if (res?.success) {
        setActionFeedback({
          type: 'success',
          text: res.message || `${isCustomer ? 'Customer' : 'Supplier'} Replacements Report (.xlsx) emailed successfully.`
        });
      } else {
        setActionFeedback({
          type: 'error',
          text: res?.message || res?.error || 'Failed to email Replacements Report.'
        });
      }
    } catch (err) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to email report.' });
    } finally {
      setIsEmailingReport(false);
    }
  };

  const accentBg = isCustomer
    ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400'
    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400';

  return (
    <div
      className="space-y-4"
      data-testid={isCustomer ? 'customer-replacements-ledger-tab' : 'supplier-replacements-ledger-tab'}
    >
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-2xl ${accentBg}`}>
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {isCustomer ? 'Customer Replacements Ledger' : 'Supplier Replacements Ledger'}
                </h2>
                {isTestMode && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                    <FlaskConical className="w-3 h-3" /> Sandbox Mode
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isCustomer
                  ? 'Dedicated log for Customer Buffer / Good-Stock Replacement handovers (BUF- / REP-), status tracking, and Dual-Copy Replacement Forms.'
                  : 'Dedicated log for Supplier Replacement / Exchange pickups (RTV-), Replacement DR/SI #(s), and Dual-Copy Replacement Forms.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadXlsx}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handleEmailReportNow}
              disabled={isEmailingReport}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                isCustomer ? 'bg-sky-600 hover:bg-sky-700' : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{isEmailingReport ? 'Emailing...' : 'Email Report Now'}</span>
            </button>

            <button
              type="button"
              onClick={loadMeta}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {actionFeedback && (
          <div
            className={`mt-3 px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
              actionFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>{actionFeedback.text}</span>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="text-[11px] underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] font-black uppercase text-slate-500">Total Replacements</div>
            <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">{totals.count}</div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] font-black uppercase text-slate-500">Total Units Replaced</div>
            <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">{totals.units.toLocaleString()}</div>
          </div>
          <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900">
            <div className="text-[10px] font-black uppercase text-sky-700 dark:text-sky-300">Total Replacement Value</div>
            <div className="text-xl font-black text-sky-900 dark:text-sky-200 font-mono mt-0.5">{formatPeso(totals.value)}</div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
            <div className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">Settled / Completed</div>
            <div className="text-xl font-black text-emerald-900 dark:text-emerald-200 font-mono mt-0.5">
              {totals.settled} / {totals.count}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isCustomer
                ? 'Search Ref # (BUF-...), Customer/Branch, RMA #, Handover Ref, SKU, or Product...'
                : 'Search Ref # (RTV-...), Supplier, RMA #, Replacement DR/SI #, SKU, or Product...'
            }
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
        <select
          aria-label="Filter Replacements by Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          <option value="all">All Statuses</option>
          <option value="generated">Generated</option>
          <option value="settled">Settled</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {/* Replacements Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-semibold text-slate-500">
            Loading {isCustomer ? 'Customer' : 'Supplier'} Replacements...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ArrowRightLeft className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-black text-slate-700 dark:text-slate-200">
              No {isCustomer ? 'Customer' : 'Supplier'} Replacements Found
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isCustomer
                ? 'Customer Buffer / Good-Stock Replacement handovers (BUF- / REP-) processed in Customer Returns will appear here automatically.'
                : 'Supplier Replacement / Exchange pickups (RTV-) processed in Supplier Claims (RTV) will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Ref #</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">{isCustomer ? 'Customer / Branch' : 'Supplier / Vendor'}</th>
                  <th className="py-3 px-3">Linked RMAs</th>
                  <th className="py-3 px-3 text-right">Units</th>
                  <th className="py-3 px-3 text-right">Value</th>
                  <th className="py-3 px-3">
                    {isCustomer ? 'Status & Handover Ref' : 'Status & Replacement DR/SI #(s)'}
                  </th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const badge = LEDGER_STATUS_BADGES[row.status] || LEDGER_STATUS_BADGES.generated;
                  const refChips = row.deduction_si_numbers || [];
                  return (
                    <tr key={row.ref_number} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-black text-sky-700 dark:text-sky-300 whitespace-nowrap">
                        <div>{row.ref_number}</div>
                        {isTestMode && row.cloned_from_live?.refNumber && (
                          <div
                            className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9.5px] font-mono font-black"
                            title={`Cloned from Live ${row.cloned_from_live.refNumber}`}
                          >
                            <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                            <span>Linked from Live: {row.cloned_from_live.refNumber}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateYmd(row.created_at) || '—'}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white min-w-[160px]">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{row.party_name}</span>
                        </div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {isCustomer ? 'Processed by' : 'Prepared by'} {row.processed_by}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {(row.items || []).slice(0, 4).map((it, idx) => {
                            const rmaNo = it?.rma_number || `Item ${idx + 1}`;
                            return onOpenReport ? (
                              <button
                                key={`${rmaNo}-${idx}`}
                                type="button"
                                onClick={() => onOpenReport(it)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-sky-100 dark:bg-slate-800 dark:hover:bg-sky-900/50 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                {rmaNo}
                                <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                              </button>
                            ) : (
                              <span
                                key={`${rmaNo}-${idx}`}
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300"
                              >
                                {rmaNo}
                              </span>
                            );
                          })}
                          {(row.items || []).length > 4 && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-bold">
                              +{row.items.length - 4} more
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Package className="w-3 h-3 text-slate-400" />
                          {Number(row.total_quantity || 0).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap">
                        {formatPeso(row.total_value || 0)}
                      </td>
                      <td className="py-3 px-3 min-w-[160px]">
                        <button
                          type="button"
                          onClick={() => setStatusModalRow(row)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border cursor-pointer hover:opacity-90 ${badge.cls}`}
                          title="Click to update status"
                        >
                          {row.status === 'settled' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : row.status === 'cancelled' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{badge.label}</span>
                        </button>
                        {refChips.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {refChips.map((chip) => (
                              <span
                                key={chip}
                                className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-mono font-bold text-emerald-800 dark:text-emerald-300"
                              >
                                {isCustomer ? `Ref: ${chip}` : `DR/SI: ${chip}`}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <TableRowActionsMenu
                          primaryAction={{
                            label: 'Print Form',
                            title: 'Print Dual-Copy Replacement Form',
                            variant: 'skySolid',
                            icon: <Printer className="w-3.5 h-3.5" />,
                            onClick: () => setPrintModalBatch(row)
                          }}
                          menuItems={[
                            {
                              key: 'update_status',
                              label: 'Update Status',
                              title: 'Update replacement settlement status',
                              icon: <Edit3 className="w-3.5 h-3.5" />,
                              onClick: () => setStatusModalRow(row)
                            },
                            !isTestMode && onCloneToTestMode && {
                              key: 'clone_to_test',
                              label: 'Clone to Test Mode',
                              title: `Create an isolated Test Mode Sandbox copy of ${row.ref_number}`,
                              tone: 'warning',
                              dividerBefore: true,
                              icon: <FlaskConical className="w-3.5 h-3.5" />,
                              onClick: () =>
                                onCloneToTestMode({
                                  recordType: isCustomer ? 'customer_replacement' : 'supplier_replacement',
                                  record: row,
                                  stream
                                })
                            }
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Printable Replacement Form Modal */}
      {printModalBatch && (
        <SupplierPickupFormModal
          isOpen={Boolean(printModalBatch)}
          onClose={() => setPrintModalBatch(null)}
          reports={printModalBatch.items}
          report={printModalBatch.items[0]}
          forceStream={stream}
          claimNumber={printModalBatch.ref_number}
          supplierName={isCustomer ? '' : printModalBatch.party_name}
          catalogProducts={savedProductsList}
        />
      )}

      {/* Update Status Modal */}
      <LedgerStatusModal
        isOpen={Boolean(statusModalRow)}
        onClose={() => setStatusModalRow(null)}
        onSave={handleSaveStatus}
        recordNumber={statusModalRow?.ref_number || ''}
        partyName={statusModalRow?.party_name || ''}
        recordLabel={isCustomer ? 'Customer Replacement' : 'Supplier Replacement'}
        initialStatus={statusModalRow?.status || 'generated'}
        initialDeductionSiNumbers={statusModalRow?.deduction_si_numbers || []}
        initialSettlementNotes={statusModalRow?.settlement_notes || ''}
        siFieldLabel={isCustomer ? 'Optional Handover / Delivery Ref #(s)' : 'Optional Replacement DR / SI #(s)'}
        siPlaceholder={
          isCustomer
            ? 'Type Handover or DR # (e.g. DR-2026-0110) and press Enter...'
            : 'Type Replacement DR / SI # (e.g. DR-2026-0881) and press Enter...'
        }
        siHelperText={
          isCustomer
            ? 'Optionally record 1 or multiple Delivery Receipt / Handover reference numbers for this replacement.'
            : 'Optionally record 1 or multiple Supplier Replacement DR / Sales Invoice numbers.'
        }
        isSaving={isSavingStatus}
      />
    </div>
  );
}
