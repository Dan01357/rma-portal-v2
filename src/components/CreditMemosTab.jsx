import React, { useState, useMemo, useEffect } from 'react';
import {
  Receipt,
  Search,
  Plus,
  Printer,
  Edit3,
  Trash2,
  DollarSign,
  Package,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  RotateCcw,
  Building2,
  Calendar,
  CheckCircle,
  AlertCircle,
  Database,
  CheckSquare,
  Square,
  Mail,
  Clock,
  CheckCircle2,
  XCircle,
  FlaskConical
} from 'lucide-react';
import TablePagination from './TablePagination';
import TableRowActionsMenu from './TableRowActionsMenu';
import LedgerStatusModal from './LedgerStatusModal';
import { creditMemoService } from '../services/creditMemoService';
import { getSignatorySettings } from '../utils/signatorySettings';
import { notificationService } from '../services/notificationService';
import { downloadLedgerReportXlsx } from '../utils/exportLedgerXlsx';
import {
  LEDGER_STATUS_BADGES,
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../utils/ledgerHelpers';
import {
  formatDateYmd,
  formatSaveFileTimestamp,
  getCreditMemoConsolidatedItems,
  getCreditMemoRmaNumbers,
  compareRmaNumbers,
  computeItemPiecesAndValue,
  isTestRecord
} from '../utils/rmaHelpers';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';

export default function CreditMemosTab({
  creditMemosList = [],
  onViewVoucher,
  onOpenPickupForm = null,
  onPrintBulk,
  onRequestDeleteCreditMemo,
  onRequestBulkDeleteCreditMemo,
  recentReportsList = [],
  savedProductsList = [],
  currentUser,
  isTestMode = false,
  onCloneToTestMode = null
}) {
  const canManageCreditMemos = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const isDesktopMd = useIsDesktopMd();
  const [searchQuery, setSearchQuery] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortField, setSortField] = useState('credit_issued_at');
  const [sortDirection, setSortDirection] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedMemoNumbers, setSelectedMemoNumbers] = useState(new Set());
  const [statusOverrides, setStatusOverrides] = useState({});
  const [statusModalMemo, setStatusModalMemo] = useState(null);
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [isEmailingReport, setIsEmailingReport] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);

  // Merge historical `credit_memos` records + unified Customer Hub `customer_credit` RMAs
  const mergedCreditMemos = useMemo(() => {
    const list = (creditMemosList || []).map((m) => ({ ...m, _source: 'credit_memos' }));
    const knownCmNumbers = new Set(
      list.map((m) => String(m.credit_memo_number || '').trim().toUpperCase()).filter(Boolean)
    );
    const knownRmas = new Set();
    list.forEach((m) => {
      getCreditMemoRmaNumbers(m).forEach((num) => knownRmas.add(String(num).trim().toUpperCase()));
    });

    const groupedUnified = new Map();
    (recentReportsList || []).forEach((r) => {
      if (!r || r.rma_type === 'supplier_outbound') return;
      if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) return;
      const meta = r.ai_document_metadata || {};
      const pu = meta.supplier_pickup || {};
      const cpu = meta.customer_pickup || {};
      const disp = String(pu.disposition || meta.simple_rtv_disposition || r.disposition || '').toLowerCase();
      if (disp !== 'customer_credit') return;
      const rmaNum = String(r.rma_number || r.rmaNumber || '').trim();
      if (!rmaNum || knownRmas.has(rmaNum.toUpperCase())) return;
      const claimNo = String(pu.claim_number || '').trim() || `CM-${rmaNum}`;
      const key = claimNo.toUpperCase();
      if (knownCmNumbers.has(key)) return;

      const calc = computeItemPiecesAndValue(r, savedProductsList);
      if (!groupedUnified.has(key)) {
        groupedUnified.set(key, {
          credit_memo_number: claimNo,
          rma_number: rmaNum,
          supplier_name: cpu.destination_name || pu.customer_name || r.store_branch || r.customer_name || 'Wholesale Customer',
          product_name: r.name || r.product_name || 'Item',
          barcode: r.barcode || 'N/A',
          sku: r.code || r.sku || '',
          quantity: 0,
          unit_name: r.unit_name || 'pc',
          unit_price: calc.recordedUnitPrice || 0,
          amount: 0,
          credit_amount: 0,
          pull_out_ref: pu.pull_out_ref || 'Customer Hub Resolution',
          pull_out_date: formatDateYmd(pu.picked_up_at || meta.simple_rtv_updated_at || r.created_at) || '',
          credit_issued_at: pu.picked_up_at || meta.simple_rtv_updated_at || r.created_at,
          credit_issued_by: pu.finance_head || getSignatorySettings({ isTestMode: Boolean(isTestMode || isTestRecord(r)) }).financeHead,
          warehouse_head: pu.warehouse_head ?? getSignatorySettings({ isTestMode: Boolean(isTestMode || isTestRecord(r)) }).warehouseHead,
          processed_by: pu.processed_by || '',
          customer_ae_name: r.ae_name || '',
          consolidated_rma_numbers: [],
          consolidated_items: [],
          _source: 'unified_rma',
          _reports: []
        });
      }
      const entry = groupedUnified.get(key);
      entry.quantity += Number(r.quantity || 1);
      entry.amount += calc.lineTotal || 0;
      entry.credit_amount += calc.lineTotal || 0;
      entry.consolidated_rma_numbers.push(rmaNum);
      entry.consolidated_items.push({
        rma_number: rmaNum,
        product_name: r.name || r.product_name || 'Item',
        barcode: r.barcode || 'N/A',
        sku: r.code || r.sku || '',
        quantity: Number(r.quantity || 1),
        unit_name: r.unit_name || 'pc',
        unit_price: calc.recordedUnitPrice || 0,
        amount: calc.lineTotal || 0
      });
      entry._reports.push(r);
    });

    return [...list, ...Array.from(groupedUnified.values())].map((m) => {
      const ov = statusOverrides[m.credit_memo_number] || {};
      return {
        ...m,
        status: normalizeLedgerStatus(ov.status ?? m.status),
        deduction_si_numbers: normalizeDeductionSiNumbers(ov.deduction_si_numbers ?? m.deduction_si_numbers),
        settlement_notes: String(ov.settlement_notes ?? m.settlement_notes ?? '').trim()
      };
    });
  }, [creditMemosList, recentReportsList, savedProductsList, isTestMode, statusOverrides]);

  // Extract unique customers / branches from credit memos
  const suppliers = useMemo(() => {
    const set = new Set();
    mergedCreditMemos.forEach(m => {
      const cust = (m.supplier_name || 'Wholesale Customer').trim();
      if (cust) set.add(cust);
    });
    return ['All', ...Array.from(set).sort()];
  }, [mergedCreditMemos]);

  // Automatically prune orphan credit memo selection numbers whenever mergedCreditMemos updates
  useEffect(() => {
    setSelectedMemoNumbers(prev => {
      if (prev.size === 0) return prev;
      const valid = new Set(mergedCreditMemos.map(m => m.credit_memo_number).filter(Boolean));
      const next = new Set([...prev].filter(num => valid.has(num)));
      return next.size === prev.size ? prev : next;
    });
  }, [mergedCreditMemos]);

  // Financial summary metrics
  const metrics = useMemo(() => {
    let totalCredited = 0;
    let totalGross = 0;
    let totalUnits = 0;

    mergedCreditMemos.forEach(m => {
      totalCredited += Number(m.credit_amount || m.amount || 0);
      totalGross += Number(m.amount || 0);
      totalUnits += Number(m.quantity || 1);
    });

    return {
      count: mergedCreditMemos.length,
      totalCredited,
      totalGross,
      totalUnits
    };
  }, [mergedCreditMemos]);

  // Filter & sort (with date range support)
  const processedMemos = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    let list = mergedCreditMemos.filter(item => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (supplierFilter !== 'All') {
        const itemCust = (item.supplier_name || 'Wholesale Customer').toLowerCase();
        if (itemCust !== supplierFilter.toLowerCase()) return false;
      }

      if (q) {
        const linkedRmasStr = getCreditMemoRmaNumbers(item).join(' ').toLowerCase();
        const deductionSiStr = (item.deduction_si_numbers || []).join(' ').toLowerCase();
        const matches = (
          (item.credit_memo_number || '').toLowerCase().includes(q) ||
          (item.rma_number || '').toLowerCase().includes(q) ||
          linkedRmasStr.includes(q) ||
          deductionSiStr.includes(q) ||
          (item.barcode || '').toLowerCase().includes(q) ||
          (item.product_name || '').toLowerCase().includes(q) ||
          (item.pull_out_ref || '').toLowerCase().includes(q) ||
          (item.credit_issued_by || '').toLowerCase().includes(q) ||
          (item.supplier_name || '').toLowerCase().includes(q)
        );
        if (!matches) return false;
      }

      if (dateFrom) {
        const itemDate = new Date(item.credit_issued_at || item.created_at || 0).toISOString().slice(0, 10);
        if (itemDate < dateFrom) return false;
      }

      if (dateTo) {
        const itemDate = new Date(item.credit_issued_at || item.created_at || 0).toISOString().slice(0, 10);
        if (itemDate > dateTo) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sortField === 'rma_number') {
        const cmp = compareRmaNumbers(a, b);
        return sortDirection === 'asc' ? cmp : -cmp;
      }
      let valA, valB;
      switch (sortField) {
        case 'credit_memo_number':
          valA = String(a.credit_memo_number || '').toLowerCase();
          valB = String(b.credit_memo_number || '').toLowerCase();
          break;
        case 'supplier_name':
          valA = String(a.supplier_name || '').toLowerCase();
          valB = String(b.supplier_name || '').toLowerCase();
          break;
        case 'credit_amount':
          valA = Number(a.credit_amount || 0);
          valB = Number(b.credit_amount || 0);
          break;
        case 'quantity':
          valA = Number(a.quantity || 0);
          valB = Number(b.quantity || 0);
          break;
        case 'gross_amount':
          valA = Number(a.amount || 0);
          valB = Number(b.amount || 0);
          break;
        case 'pull_out_ref':
          valA = String(a.pull_out_ref || '').toLowerCase();
          valB = String(b.pull_out_ref || '').toLowerCase();
          break;
        case 'credit_issued_by':
          valA = String(a.credit_issued_by || '').toLowerCase();
          valB = String(b.credit_issued_by || '').toLowerCase();
          break;
        case 'product_name':
          valA = String(a.product_name || '').toLowerCase();
          valB = String(b.product_name || '').toLowerCase();
          break;
        case 'credit_issued_at':
        default:
          valA = new Date(a.credit_issued_at || 0).getTime();
          valB = new Date(b.credit_issued_at || 0).getTime();
          break;
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [mergedCreditMemos, searchQuery, supplierFilter, statusFilter, dateFrom, dateTo, sortField, sortDirection]);

  // Paginated slice
  const paginatedMemos = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return processedMemos.slice(start, start + pageSize);
  }, [processedMemos, currentPage, pageSize]);

  // Selection handlers
  const isAllPageSelected = paginatedMemos.length > 0 && paginatedMemos.every(m => selectedMemoNumbers.has(m.credit_memo_number));
  const isSomeSelected = selectedMemoNumbers.size > 0;

  const toggleSelect = (cmNum) => {
    setSelectedMemoNumbers(prev => {
      const next = new Set(prev);
      if (next.has(cmNum)) {
        next.delete(cmNum);
      } else {
        next.add(cmNum);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (isAllPageSelected) {
      setSelectedMemoNumbers(prev => {
        const next = new Set(prev);
        paginatedMemos.forEach(m => next.delete(m.credit_memo_number));
        return next;
      });
    } else {
      setSelectedMemoNumbers(prev => {
        const next = new Set(prev);
        paginatedMemos.forEach(m => next.add(m.credit_memo_number));
        return next;
      });
    }
  };

  const clearSelection = () => {
    setSelectedMemoNumbers(new Set());
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSupplierFilter('All');
    setStatusFilter('all');
    setDateFrom('');
    setDateTo('');
    setCurrentPage(1);
    setSelectedMemoNumbers(new Set());
  };

  const handleSaveCreditMemoStatus = async ({ status, deductionSiNumbers, settlementNotes }) => {
    if (!statusModalMemo) return;
    setIsSavingStatus(true);
    try {
      await creditMemoService.updateCreditMemoStatus(statusModalMemo.credit_memo_number, status, {
        deductionSiNumbers,
        settlementNotes,
        updatedBy: currentUser?.name || currentUser?.email || 'Finance',
        isTestMode: Boolean(isTestMode),
        fallbackMemo: statusModalMemo
      });
      setStatusOverrides((prev) => ({
        ...prev,
        [statusModalMemo.credit_memo_number]: {
          status,
          deduction_si_numbers: deductionSiNumbers,
          settlement_notes: settlementNotes
        }
      }));
      setStatusModalMemo(null);
      setActionFeedback({
        type: 'success',
        text: `Updated ${statusModalMemo.credit_memo_number} to ${LEDGER_STATUS_BADGES[status]?.label || status}.`
      });
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleEmailReportNow = async () => {
    setIsEmailingReport(true);
    setActionFeedback(null);
    try {
      const res = await notificationService.sendLedgerReportEmailNow({
        ledgerType: 'customer_credit_memos',
        isTestMode: Boolean(isTestMode),
        triggeredBy: currentUser?.name || currentUser?.email || 'Admin'
      });
      if (res?.success) {
        setActionFeedback({
          type: 'success',
          text: res.message || 'Customer Credit Memos Report (.xlsx) emailed successfully.'
        });
      } else {
        setActionFeedback({
          type: 'error',
          text: res?.message || res?.error || 'Failed to email Customer Credit Memos Report.'
        });
      }
    } catch (err) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to email report.' });
    } finally {
      setIsEmailingReport(false);
    }
  };

  const handleOpenUnifiedPrint = (memo) => {
    if (!memo) return;
    if (memo._source === 'unified_rma' && Array.isArray(memo._reports) && memo._reports.length > 0 && onOpenPickupForm) {
      onOpenPickupForm(memo._reports.length > 1 ? memo._reports : memo._reports[0]);
      return;
    }
    if (onViewVoucher) onViewVoucher(memo);
  };

  const handleBulkPrint = () => {
    const selected = mergedCreditMemos.filter(m => selectedMemoNumbers.has(m.credit_memo_number));
    if (selected.length === 0) return;
    if (onPrintBulk) {
      onPrintBulk(selected);
    } else if (onViewVoucher) {
      onViewVoucher(selected);
    }
  };

  const handleBulkDelete = () => {
    const selected = mergedCreditMemos.filter(
      m => selectedMemoNumbers.has(m.credit_memo_number) && m._source !== 'unified_rma'
    );
    if (selected.length === 0) return;
    if (onRequestBulkDeleteCreditMemo) {
      onRequestBulkDeleteCreditMemo(selected);
    }
  };

  const handleSort = (field) => {
    setCurrentPage(1);
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  const resolveMemoCustomerName = (memo) => {
    if (!memo) return 'Direct Customer Return';
    let parsedNotes = {};
    if (memo.notes && typeof memo.notes === 'string') {
      try {
        const parsed = JSON.parse(memo.notes);
        if (parsed && typeof parsed === 'object') parsedNotes = parsed;
      } catch { }
    }
    return (
      memo.store_branch ||
      memo.customer_name ||
      parsedNotes.customer_branch ||
      parsedNotes.store_branch ||
      parsedNotes.customer_name ||
      memo.company_branch ||
      'Direct Customer Return'
    );
  };

  // Genuine Excel (.xlsx) Export using standardized Customer Credit Memos Ledger generator
  const handleExportXlsx = async () => {
    if (!processedMemos.length) return;
    try {
      await downloadLedgerReportXlsx({
        ledgerType: 'customer_credit_memos',
        records: processedMemos.map((m) => ({
          ...m,
          customer_branch: resolveMemoCustomerName(m)
        })),
        isTestMode: Boolean(isTestMode)
      });
    } catch (err) {
      setActionFeedback({ type: 'error', text: err?.message || 'Could not download Excel report.' });
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in">

      {/* Financial Summary KPI Strip: Fluid responsive grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 mb-1.5">
            <Receipt className="w-5 h-5" />
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              Approved
            </span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white font-mono">
            {metrics.count}
          </div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-0.5">Credit Memos</div>
          <div className="text-[11px] text-slate-400">Total vouchers issued</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 mb-1.5">
            <DollarSign className="w-5 h-5" />
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              Credited
            </span>
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
            ₱{metrics.totalCredited.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-0.5">Total Credit Amount</div>
          <div className="text-[11px] text-slate-400">Financial deductions granted</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-blue-600 dark:text-blue-400 mb-1.5">
            <Package className="w-5 h-5" />
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
              Logistics
            </span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white font-mono">
            {metrics.totalUnits}
          </div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-0.5">Units Pulled Out</div>
          <div className="text-[11px] text-slate-400">Total defective/pull-out pcs</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400 mb-1.5">
            <Building2 className="w-5 h-5" />
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
              Ledger
            </span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white font-mono">
            ₱{metrics.totalGross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-0.5">Gross Invoiced Value</div>
          <div className="text-[11px] text-slate-400">Initial gross claim</div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-sm space-y-4 w-full min-w-0 box-border">

        {/* Title and Top Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                Finance Credit Memorandum Section
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono shrink-0">
                {mergedCreditMemos.length} Total
              </span>
              {isTestMode && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-slate-950 shrink-0">
                  🧪 Sandbox Test Mode
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              View, export, and re-print Customer Credit Memos using the unified Dual-Copy Letter format. Issue new Credit Memos from <strong>Customer Returns → Process Resolution</strong>.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleExportXlsx}
              disabled={processedMemos.length === 0}
              className="px-3 py-1.5 sm:px-3.5 sm:py-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs shrink-0 disabled:opacity-40"
              title="Download Customer Credit Memos Report (.xlsx)"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handleEmailReportNow}
              disabled={isEmailingReport}
              className="px-3 py-1.5 sm:px-3.5 sm:py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs shrink-0 disabled:opacity-50"
              title="Email Customer Credit Memos Report (.xlsx) now"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{isEmailingReport ? 'Emailing...' : 'Email Report Now'}</span>
            </button>
          </div>
        </div>

        {actionFeedback && (
          <div
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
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

        {/* Search & Date Range Toolbar */}
        <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 sm:p-3.5 space-y-2.5 w-full min-w-0 box-border">
          <div className="flex flex-col md:flex-row md:items-center gap-2.5 w-full min-w-0">
            {/* Search Input */}
            <div className="relative w-full md:flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search by CM #, RMA #, Deduction SI #, barcode, item name, pull-out ref, or issuer..."
                className="w-full min-w-0 pl-10 pr-9 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-emerald-600 transition-all box-border"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCurrentPage(1);
                  }}
                  className="absolute right-3 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Controls Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:items-center gap-2 w-full md:w-auto min-w-0">
              {/* Customer / Branch Filter Dropdown */}
              <div className="flex items-center gap-1.5 w-full md:w-auto min-w-0">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
                  Customer:
                </label>
                <select
                  value={supplierFilter}
                  onChange={(e) => {
                    setSupplierFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full md:w-auto px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-600 cursor-pointer shadow-2xs truncate box-border"
                  title="Filter by Customer / Branch"
                >
                  {suppliers.map(sup => (
                    <option key={sup} value={sup}>
                      {sup === 'All' ? 'All Customers' : sup}
                    </option>
                  ))}
                </select>
              </div>

              {/* Custom Date Range Filter */}
              <div className="grid grid-cols-2 gap-1 w-full sm:w-auto min-w-0">
                <div className="flex flex-col gap-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2 py-1 rounded-xl text-xs min-w-0 box-border">
                  <span className="text-[9px] font-bold text-slate-400 uppercase truncate">From Date</span>
                  <input
                    type="date"
                    aria-label="Credit Memos From Date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="bg-transparent text-slate-900 dark:text-white font-mono text-[11px] focus:outline-none cursor-pointer w-full min-w-0"
                    title="Filter credit memos from date"
                  />
                </div>
                <div className="flex flex-col gap-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2 py-1 rounded-xl text-xs min-w-0 box-border">
                  <span className="text-[9px] font-bold text-slate-400 uppercase truncate">To Date</span>
                  <input
                    type="date"
                    aria-label="Credit Memos To Date"
                    value={dateTo}
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="bg-transparent text-slate-900 dark:text-white font-mono text-[11px] focus:outline-none cursor-pointer w-full min-w-0"
                    title="Filter credit memos to date"
                  />
                </div>
              </div>

              {/* Status Filter Dropdown (3-status lifecycle) */}
              <select
                aria-label="Filter Credit Memos by Status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full md:w-auto px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-600 cursor-pointer shadow-2xs box-border"
              >
                <option value="all">All Statuses</option>
                <option value="generated">Generated</option>
                <option value="settled">Settled</option>
                <option value="cancelled">Cancelled</option>
              </select>

              {/* Reset Filters */}
              {(searchQuery || supplierFilter !== 'All' || statusFilter !== 'all' || dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="w-full sm:w-auto px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer box-border"
                  title="Reset all filters"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 px-1 font-medium">
            <span>
              Showing <strong className="text-slate-900 dark:text-white font-bold">{processedMemos.length}</strong> of {mergedCreditMemos.length} credit memos
              {(searchQuery || dateFrom || dateTo) && (
                <span className="text-emerald-600 dark:text-emerald-400 font-bold ml-1.5">• Date / search filters active</span>
              )}
            </span>
            <span className="text-slate-400">
              Click column headers to sort (<strong className="text-slate-700 dark:text-slate-300">{{
                credit_issued_at: 'Issued Date',
                credit_memo_number: 'CM #',
                rma_number: 'RMA #',
                supplier_name: 'Customer',
                product_name: 'Product',
                quantity: 'Qty',
                pull_out_ref: 'Pull-Out Ref',
                credit_amount: 'Credit Amount',
                credit_issued_by: 'Issued By'
              }[sortField] || sortField}</strong> {sortDirection === 'asc' ? '▲' : '▼'})
            </span>
          </div>
        </div>

        {/* Floating Bulk Action Bar (When items are selected) */}
        {isSomeSelected && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/70 border-2 border-emerald-300 dark:border-emerald-800 rounded-2xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-black text-emerald-950 dark:text-emerald-200">
                {selectedMemoNumbers.size} Credit Memo{selectedMemoNumbers.size > 1 ? 's' : ''} Selected
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBulkPrint}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                title="Print all selected credit memos sequentially"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Selected ({selectedMemoNumbers.size})</span>
              </button>

              {canManageCreditMemos && onRequestBulkDeleteCreditMemo && (
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                  title="Void and delete all selected credit memos"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected ({selectedMemoNumbers.size})</span>
                </button>
              )}

              <button
                type="button"
                onClick={clearSelection}
                className="px-2.5 py-1.5 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Clear Selection
              </button>
            </div>
          </div>
        )}

        {/* Table Records */}
        {mergedCreditMemos.length === 0 ? (
          <div className="text-center py-12 space-y-3 bg-slate-50/50 dark:bg-slate-800/40 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-6">
            <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
              <Receipt className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              No Credit Memos Issued Yet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              When customer returns are confirmed Complete Received in <strong>Customer Returns</strong>, click <strong>Process Resolution → Customer Credit Memo</strong> to generate unified Dual-Copy Letter Credit Memos.
            </p>
          </div>
        ) : processedMemos.length === 0 ? (
          <div className="text-center py-10 text-xs font-bold text-slate-500 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700">
            No credit memos match "{searchQuery}"
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-xs">
            {isDesktopMd ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">

                    {/* Header Select All Checkbox */}
                    <th className="py-3 px-2.5 text-center w-9">
                      <input
                        type="checkbox"
                        checked={isAllPageSelected}
                        onChange={toggleSelectAll}
                        title="Select All on this page"
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                    </th>

                    <th className="py-3 px-2 w-12 font-black text-slate-900 dark:text-white">
                      SN
                    </th>

                    <th
                      onClick={() => handleSort('credit_memo_number')}
                      className="py-3 px-2.5 font-black text-slate-900 dark:text-white cursor-pointer select-none hover:text-emerald-600 transition-colors whitespace-nowrap"
                    >
                      <div className="flex items-center gap-1">
                        <span>CM # &amp; Issued</span>
                        {sortField === 'credit_memo_number' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('rma_number')}
                      className="py-3 px-2.5 font-bold cursor-pointer select-none hover:text-emerald-600 transition-colors"
                    >
                      <div className="flex items-center gap-1">
                        <span>RMA &amp; Customer</span>
                        {sortField === 'rma_number' || sortField === 'supplier_name' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('product_name')}
                      className="py-3 px-2.5 font-bold cursor-pointer select-none hover:text-emerald-600 transition-colors"
                    >
                      <div className="flex items-center gap-1">
                        <span>Product &amp; Barcode</span>
                        {sortField === 'product_name' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('quantity')}
                      className="py-3 px-2 font-bold text-center cursor-pointer select-none hover:text-emerald-600 transition-colors whitespace-nowrap"
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>Qty</span>
                        {sortField === 'quantity' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('pull_out_ref')}
                      className="py-3 px-2.5 font-bold cursor-pointer select-none hover:text-emerald-600 transition-colors"
                    >
                      <div className="flex items-center gap-1">
                        <span>Pull-Out Ref</span>
                        {sortField === 'pull_out_ref' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('credit_amount')}
                      className="py-3 px-2.5 font-black text-right cursor-pointer select-none hover:text-emerald-600 transition-colors whitespace-nowrap"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Credit (₱)</span>
                        {sortField === 'credit_amount' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('credit_issued_by')}
                      className="py-3 px-2.5 font-bold cursor-pointer select-none hover:text-emerald-600 transition-colors"
                    >
                      <div className="flex items-center gap-1">
                        <span>Issued By</span>
                        {sortField === 'credit_issued_by' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                        ) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                      </div>
                    </th>
                    <th className="py-3 px-2.5 font-bold whitespace-nowrap">
                      Status &amp; Deduction SI #(s)
                    </th>
                    <th className="py-3 px-2.5 text-center font-bold whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                  {paginatedMemos.map((memo, idx) => {
                    const isSelected = selectedMemoNumbers.has(memo.credit_memo_number);
                    return (
                      <tr
                        key={memo.credit_memo_number}
                        className={`transition-colors ${isSelected ? 'bg-emerald-50/50 dark:bg-emerald-950/30' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/50'}`}
                      >
                        {/* Checkbox */}
                        <td className="py-2.5 px-2.5 text-center w-9">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(memo.credit_memo_number)}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                        </td>

                        {/* SN */}
                        <td className="py-2.5 px-2 font-mono whitespace-nowrap">
                          <span className="font-black text-emerald-900 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded-lg text-[11px]">
                            #{(currentPage - 1) * pageSize + idx + 1}
                          </span>
                        </td>

                        {/* CM # */}
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenUnifiedPrint(memo)}
                            className="font-mono font-black text-xs text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            title="Click to print unified Dual-Copy Letter Credit Memo Form"
                          >
                            <Receipt className="w-3.5 h-3.5 shrink-0" />
                            <span>{memo.credit_memo_number}</span>
                          </button>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono mt-0.5">
                            {memo.credit_issued_at ? formatDateYmd(memo.credit_issued_at) : '—'}
                          </div>
                          {isTestMode && memo.cloned_from_live?.refNumber && (
                            <div
                              className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9.5px] font-mono font-black"
                              title={`Cloned from Live ${memo.cloned_from_live.refNumber}`}
                            >
                              <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                              <span>Linked from Live: {memo.cloned_from_live.refNumber}</span>
                            </div>
                          )}
                        </td>

                        {/* RMA # */}
                        <td className="py-2.5 px-2.5 font-mono font-bold text-blue-700 dark:text-blue-400 text-xs max-w-[185px]">
                          {(() => {
                            const cmRmas = getCreditMemoRmaNumbers(memo);
                            const cmItems = getCreditMemoConsolidatedItems(memo);
                            const count = Math.max(cmRmas.length, cmItems.length);
                            const isMulti = count > 1;
                            return (
                              <>
                                <div className="truncate" title={cmRmas.join(', ') || memo.rma_number || 'N/A'}>
                                  {isMulti ? `${cmRmas[0] || memo.rma_number} (+${count - 1})` : (memo.rma_number || 'N/A')}
                                </div>
                                {isMulti && (
                                  <span
                                    className="mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 inline-flex items-center gap-0.5 whitespace-nowrap"
                                    title={`Consolidated RMA Tickets: ${cmRmas.join(', ')}`}
                                  >
                                    🔗 Consolidated ({count} RMAs)
                                  </span>
                                )}
                                <div className="text-[11px] text-slate-600 dark:text-slate-300 font-sans mt-0.5 break-words leading-snug" title={resolveMemoCustomerName(memo)}>
                                  {resolveMemoCustomerName(memo)}
                                </div>
                              </>
                            );
                          })()}
                        </td>

                        {/* Product Name & Barcode */}
                        <td className="py-2.5 px-2.5 min-w-[220px] max-w-[300px]">
                          <div className="font-bold text-slate-900 dark:text-white leading-snug break-words" title={memo.product_name}>
                            {memo.product_name}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap gap-x-1.5">
                            <span className="whitespace-nowrap">{memo.barcode}</span>
                            {memo.sku && <span className="whitespace-nowrap">• {memo.sku}</span>}
                          </div>
                        </td>

                        {/* Quantity */}
                        <td className="py-2.5 px-2 text-center font-bold font-mono text-slate-900 dark:text-white whitespace-nowrap">
                          {memo.quantity} {memo.unit_name || 'pc'}
                        </td>

                        {/* Pull Out Reference */}
                        <td className="py-2.5 px-2.5 max-w-[140px]">
                          <div className="font-bold text-slate-800 dark:text-slate-200 truncate" title={memo.pull_out_ref}>
                            {memo.pull_out_ref || 'Warehouse Pull-Out'}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
                            {memo.pull_out_date || 'N/A'}
                          </div>
                        </td>

                        {/* Credit Amount (₱) & Gross Rate */}
                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="font-black font-mono text-emerald-700 dark:text-emerald-400 text-xs">
                            ₱{Number(memo.credit_amount || memo.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                          {Number(memo.amount || 0) > 0 && (
                            <div className="text-[10px] font-mono text-slate-400">
                              Gross: ₱{Number(memo.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                          )}
                        </td>

                        {/* Credit Issued By */}
                        <td className="py-2.5 px-2.5 max-w-[120px]">
                          <div className="font-bold text-slate-900 dark:text-white text-[11px] truncate" title={memo.credit_issued_by}>
                            {memo.credit_issued_by || 'Finance'}
                          </div>
                          {memo.credit_issued_by_email && (
                            <div className="text-[9.5px] text-slate-400 font-mono truncate" title={memo.credit_issued_by_email}>
                              {memo.credit_issued_by_email}
                            </div>
                          )}
                        </td>

                        {/* Status & Deduction SI #(s) */}
                        <td className="py-2.5 px-2.5 min-w-[140px]">
                          {(() => {
                            const badge = LEDGER_STATUS_BADGES[memo.status] || LEDGER_STATUS_BADGES.generated;
                            const siList = memo.deduction_si_numbers || [];
                            return (
                              <div>
                                <button
                                  type="button"
                                  onClick={() => setStatusModalMemo(memo)}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border cursor-pointer hover:opacity-90 ${badge.cls}`}
                                  title="Click to update status or add Deduction SI #(s)"
                                >
                                  {memo.status === 'settled' ? (
                                    <CheckCircle2 className="w-3 h-3" />
                                  ) : memo.status === 'cancelled' ? (
                                    <XCircle className="w-3 h-3" />
                                  ) : (
                                    <Clock className="w-3 h-3" />
                                  )}
                                  <span>{badge.label}</span>
                                </button>
                                {siList.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {siList.map((si) => (
                                      <span
                                        key={si}
                                        className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-mono font-bold text-emerald-800 dark:text-emerald-300"
                                      >
                                        SI: {si}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Actions */}
                        <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                          <TableRowActionsMenu
                            primaryAction={{
                              label: 'Print',
                              title: 'Print Unified Dual-Copy Credit Memo Form',
                              variant: 'emeraldSubtle',
                              icon: <Printer className="w-3.5 h-3.5" />,
                              onClick: () => handleOpenUnifiedPrint(memo)
                            }}
                            menuItems={[
                              {
                                key: 'update_status',
                                label: 'Update Status & SI #',
                                title: 'Update Status & Deduction SI #(s)',
                                icon: <Edit3 className="w-3.5 h-3.5" />,
                                onClick: () => setStatusModalMemo(memo)
                              },
                              !isTestMode && onCloneToTestMode && {
                                key: 'clone_to_test',
                                label: 'Clone to Test Mode',
                                title: `Create an isolated Test Mode Sandbox copy of ${memo.credit_memo_number}`,
                                tone: 'warning',
                                dividerBefore: true,
                                icon: <FlaskConical className="w-3.5 h-3.5" />,
                                onClick: () => onCloneToTestMode({ recordType: 'credit_memo', record: memo })
                              },
                              canManageCreditMemos && onRequestDeleteCreditMemo && memo._source !== 'unified_rma' && {
                                key: 'delete_cm',
                                label: 'Void / Delete Memo',
                                title: 'Void / Delete Credit Memo',
                                tone: 'danger',
                                dividerBefore: true,
                                icon: <Trash2 className="w-3.5 h-3.5" />,
                                onClick: () => onRequestDeleteCreditMemo(memo)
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
            ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedMemos.map((memo, idx) => {
                const isSelected = selectedMemoNumbers.has(memo.credit_memo_number);
                const cmRmas = getCreditMemoRmaNumbers(memo);
                const cmItems = getCreditMemoConsolidatedItems(memo);
                const count = Math.max(cmRmas.length, cmItems.length);
                const isMulti = count > 1;
                return (
                  <div
                    key={`mob-${memo.credit_memo_number}`}
                    className={`p-3.5 space-y-2 transition-colors ${isSelected ? 'bg-emerald-50/50 dark:bg-emerald-950/30' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(memo.credit_memo_number)}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <span className="font-mono font-black text-emerald-900 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded-lg text-[10.5px]">
                          #{(currentPage - 1) * pageSize + idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenUnifiedPrint(memo)}
                          className="font-mono font-black text-xs text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5 shrink-0" />
                          <span>{memo.credit_memo_number}</span>
                        </button>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="font-black text-emerald-700 dark:text-emerald-400 text-xs">
                          ₱{Number(memo.credit_amount || memo.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        {Number(memo.amount || 0) > 0 && (
                          <div className="text-[10px] text-slate-400">
                            Gross: ₱{Number(memo.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-slate-900 dark:text-white break-words">{memo.product_name}</div>
                      <div className="font-mono text-[10.5px] text-slate-500 flex items-center flex-wrap gap-x-2 gap-y-0.5">
                        <span className="font-bold text-blue-700 dark:text-blue-400">
                          {isMulti ? `${cmRmas[0] || memo.rma_number} (+${count - 1})` : (memo.rma_number || 'N/A')}
                        </span>
                        <span>• {memo.supplier_name || 'Savemore'}</span>
                        <span>• {memo.quantity} {memo.unit_name || 'pc'}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 flex items-center flex-wrap gap-x-2 gap-y-0.5">
                        <span>Pull-out: <strong className="text-slate-700 dark:text-slate-300">{memo.pull_out_ref || 'Warehouse Pull-Out'}</strong> ({memo.pull_out_date || 'N/A'})</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500 min-w-0">
                        <span className="font-bold text-slate-800 dark:text-slate-200">{memo.credit_issued_by || 'Finance'}</span>
                        <span className="font-mono ml-1.5">{memo.credit_issued_at ? formatDateYmd(memo.credit_issued_at) : '—'}</span>
                      </div>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setStatusModalMemo(memo)}
                          className="p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          title="Update Status & Deduction SI #(s)"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenUnifiedPrint(memo)}
                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          title="Print Unified Dual-Copy Credit Memo Form"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {canManageCreditMemos && onRequestDeleteCreditMemo && memo._source !== 'unified_rma' && (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteCreditMemo(memo)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                            title="Void / Delete Credit Memo"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {/* Pagination */}
            <TablePagination
              currentPage={currentPage}
              pageSize={pageSize}
              totalItems={processedMemos.length}
              onPageChange={setCurrentPage}
              onPageSizeChange={(newSize) => {
                setPageSize(newSize);
                setCurrentPage(1);
              }}
            />
          </div>
        )}

      </div>

      {/* Update Status & Optional Deduction SI #(s) Modal */}
      <LedgerStatusModal
        isOpen={Boolean(statusModalMemo)}
        onClose={() => setStatusModalMemo(null)}
        onSave={handleSaveCreditMemoStatus}
        recordNumber={statusModalMemo?.credit_memo_number || ''}
        partyName={resolveMemoCustomerName(statusModalMemo)}
        recordLabel="Customer Credit Memo"
        initialStatus={statusModalMemo?.status || 'generated'}
        initialDeductionSiNumbers={statusModalMemo?.deduction_si_numbers || []}
        initialSettlementNotes={statusModalMemo?.settlement_notes || ''}
        siFieldLabel="Optional Deduction Sales Invoice (SI) #(s)"
        isSaving={isSavingStatus}
      />
    </div>
  );
}

