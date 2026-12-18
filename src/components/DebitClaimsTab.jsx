import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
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
  Trash2,
  Download,
  Mail,
  Edit3,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  CheckSquare
} from 'lucide-react';
import { supplierClaimService } from '../services/supplierClaimService';
import { notificationService } from '../services/notificationService';
import {
  formatDateTimeYmdHm,
  formatPeso,
  computeItemPiecesAndValue,
  isTestRecord,
  compareRmaNumbers
} from '../utils/rmaHelpers';
import {
  LEDGER_STATUS_BADGES,
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../utils/ledgerHelpers';
import { downloadLedgerReportXlsx } from '../utils/exportLedgerXlsx';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import SupplierPickupFormModal from './SupplierPickupFormModal';
import LedgerStatusModal from './LedgerStatusModal';
import TablePagination from './TablePagination';
import TableRowActionsMenu from './TableRowActionsMenu';

export default function DebitClaimsTab({
  reportsList = [],
  savedProductsList = [],
  onOpenReport = null,
  isTestMode = false,
  currentUser = null,
  onCloneToTestMode = null
}) {
  const isDesktopMd = useIsDesktopMd();
  const canDeleteClaims = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';

  const [savedClaims, setSavedClaims] = useState([]);
  const [voidedClaimNumbers, setVoidedClaimNumbers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [sortField, setSortField] = useState('rma_number');
  const [sortDirection, setSortDirection] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Multi-select & expandable RMA drawers
  const [selectedClaimNumbers, setSelectedClaimNumbers] = useState(new Set());
  const [expandedRmaClaims, setExpandedRmaClaims] = useState(new Set());

  // Modals & async feedback
  const [printModalBatch, setPrintModalBatch] = useState(null);
  const [statusModalTarget, setStatusModalTarget] = useState(null); // { mode: 'single' | 'bulk', claims: [...] }
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [deleteConfirmTargets, setDeleteConfirmTargets] = useState(null); // array of claim objects
  const [isDeleting, setIsDeleting] = useState(false);
  const [isEmailingReport, setIsEmailingReport] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);

  const loadClaims = async () => {
    setIsLoading(true);
    try {
      const [list, voided] = await Promise.all([
        supplierClaimService.getClaims({ isTestMode: Boolean(isTestMode) }),
        supplierClaimService.getVoidedClaimNumbers()
      ]);
      setSavedClaims(Array.isArray(list) ? list : []);
      setVoidedClaimNumbers(Array.isArray(voided) ? voided : []);
    } catch (err) {
      console.warn('Could not load supplier debit claims:', err?.message || err);
      setSavedClaims([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadClaims();
  }, [isTestMode]);

  // Merge stored supplier_claims with any supplier_outbound RMAs that have a Debit Claim # in metadata
  const mergedClaims = useMemo(() => {
    const voidedSet = new Set((voidedClaimNumbers || []).map((v) => String(v || '').trim().toUpperCase()));
    const map = new Map();

    (savedClaims || []).forEach((claim) => {
      const claimNo = String(claim?.claim_number || claim?.claimNumber || '').trim();
      if (!claimNo) return;
      const key = claimNo.toUpperCase();
      if (voidedSet.has(key)) return;
      if (Boolean(isTestRecord(claim)) !== Boolean(isTestMode)) return;
      map.set(key, {
        id: claim.id || claimNo,
        claim_number: claimNo,
        supplier_name: claim.supplier_name || 'Unknown Supplier',
        status: normalizeLedgerStatus(claim.status),
        deduction_si_numbers: normalizeDeductionSiNumbers(claim.deduction_si_numbers),
        settlement_notes: String(claim.settlement_notes || '').trim(),
        generated_by: claim.generated_by || 'Staff',
        created_at: claim.created_at || claim.updated_at || new Date().toISOString(),
        total_quantity: Number(claim.total_quantity || 0),
        total_claim_amount: Number(claim.total_claim_amount || 0),
        items: Array.isArray(claim.items) ? claim.items : [],
        notes: claim.notes || '',
        source: 'supplier_claims'
      });
    });

    // Also include any supplier debit claim batches recorded on rma_reports metadata (excluding supplier_exchange replacements)
    const byClaimFromReports = new Map();
    (reportsList || []).forEach((r) => {
      if (!r || r.rma_type !== 'supplier_outbound') return;
      if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) return;
      const pu = r?.ai_document_metadata?.supplier_pickup || {};
      const disp = String(pu.disposition || r?.ai_document_metadata?.simple_rtv_disposition || '').toLowerCase();
      if (disp === 'supplier_exchange' || disp === 'replacement') return;
      const claimNo = String(pu.claim_number || '').trim();
      if (!claimNo || (!claimNo.toUpperCase().startsWith('RTV-') && disp !== 'supplier_credit')) return;
      const key = claimNo.toUpperCase();
      if (voidedSet.has(key) || map.has(key)) return;
      if (!byClaimFromReports.has(key)) {
        byClaimFromReports.set(key, {
          id: claimNo,
          claim_number: claimNo,
          supplier_name: pu.supplier_name || r.supplier_name || 'Unknown Supplier',
          status: normalizeLedgerStatus(r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated'),
          deduction_si_numbers: [],
          settlement_notes: '',
          generated_by: pu.processed_by || r.inspected_by || 'Staff',
          created_at: pu.picked_up_at || pu.prepared_at || r.created_at,
          total_quantity: 0,
          total_claim_amount: 0,
          items: [],
          notes: '',
          source: 'rma_reports'
        });
      }
      const entry = byClaimFromReports.get(key);
      const calc = computeItemPiecesAndValue(r, savedProductsList);
      entry.total_quantity += calc.totalPieces || Number(r.quantity || 1);
      entry.total_claim_amount += calc.totalWithVat || 0;
      entry.items.push(r);
    });

    byClaimFromReports.forEach((val, key) => {
      if (!map.has(key)) map.set(key, val);
    });

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
  }, [savedClaims, voidedClaimNumbers, reportsList, savedProductsList, isTestMode]);

  // Prune stale selections if claims list changes
  useEffect(() => {
    const validNumbers = new Set(mergedClaims.map((c) => c.claim_number));
    setSelectedClaimNumbers((prev) => {
      let changed = false;
      const next = new Set();
      prev.forEach((num) => {
        if (validNumbers.has(num)) next.add(num);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [mergedClaims]);

  const supplierOptions = useMemo(() => {
    return Array.from(
      new Set(mergedClaims.map((c) => String(c.supplier_name || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
  }, [mergedClaims]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = mergedClaims.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (supplierFilter !== 'all' && c.supplier_name !== supplierFilter) return false;
      if (!q) return true;
      const itemMatch = (c.items || []).some((it) =>
        String(it?.rma_number || '').toLowerCase().includes(q) ||
        String(it?.name || it?.product_name || '').toLowerCase().includes(q) ||
        String(it?.code || it?.sku || it?.barcode || '').toLowerCase().includes(q)
      );
      const siMatch = (c.deduction_si_numbers || []).some((si) => String(si).toLowerCase().includes(q));
      return (
        String(c.claim_number || '').toLowerCase().includes(q) ||
        String(c.supplier_name || '').toLowerCase().includes(q) ||
        String(c.generated_by || '').toLowerCase().includes(q) ||
        siMatch ||
        itemMatch
      );
    });

    const getHighestClaimRma = (claim) => {
      const items = Array.isArray(claim?.items) ? claim.items : [];
      let best = '';
      for (const it of items) {
        const rma = String(it?.rma_number || '').trim();
        if (!rma) continue;
        if (!best || compareRmaNumbers(rma, best) > 0) best = rma;
      }
      return best;
    };

    const dir = sortDirection === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortField === 'rma_number') {
        const rmaA = getHighestClaimRma(a);
        const rmaB = getHighestClaimRma(b);
        const cmp = compareRmaNumbers(rmaA, rmaB);
        if (cmp !== 0) return cmp * dir;
        return String(a.claim_number || '').localeCompare(String(b.claim_number || ''), undefined, { numeric: true, sensitivity: 'base' }) * dir;
      }
      if (sortField === 'claim_number') {
        return String(a.claim_number || '').localeCompare(String(b.claim_number || ''), undefined, { numeric: true, sensitivity: 'base' }) * dir;
      }
      if (sortField === 'supplier_name') {
        return String(a.supplier_name || '').localeCompare(String(b.supplier_name || '')) * dir;
      }
      if (sortField === 'total_quantity') {
        return (Number(a.total_quantity || 0) - Number(b.total_quantity || 0)) * dir;
      }
      if (sortField === 'total_claim_amount') {
        return (Number(a.total_claim_amount || 0) - Number(b.total_claim_amount || 0)) * dir;
      }
      if (sortField === 'status') {
        return String(a.status || '').localeCompare(String(b.status || '')) * dir;
      }
      const rmaA = getHighestClaimRma(a);
      const rmaB = getHighestClaimRma(b);
      const cmp = compareRmaNumbers(rmaA, rmaB);
      if (cmp !== 0) return cmp * dir;
      return String(a.claim_number || '').localeCompare(String(b.claim_number || ''), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [mergedClaims, searchQuery, statusFilter, supplierFilter, sortField, sortDirection]);

  // Reset to page 1 when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, supplierFilter, sortField, sortDirection, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredClaims.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedClaims = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredClaims.slice(start, start + pageSize);
  }, [filteredClaims, safePage, pageSize]);

  const selectedClaims = useMemo(
    () => mergedClaims.filter((c) => selectedClaimNumbers.has(c.claim_number)),
    [mergedClaims, selectedClaimNumbers]
  );

  const selectedTotals = useMemo(() => {
    return selectedClaims.reduce(
      (acc, c) => {
        acc.pieces += Number(c.total_quantity || 0);
        acc.amount += Number(c.total_claim_amount || 0);
        return acc;
      },
      { pieces: 0, amount: 0 }
    );
  }, [selectedClaims]);

  const isAllPageSelected =
    paginatedClaims.length > 0 && paginatedClaims.every((c) => selectedClaimNumbers.has(c.claim_number));

  const totals = useMemo(() => {
    return filteredClaims.reduce(
      (acc, c) => {
        acc.count += 1;
        acc.pieces += Number(c.total_quantity || 0);
        acc.amount += Number(c.total_claim_amount || 0);
        if (c.status === 'settled') acc.settled += 1;
        return acc;
      },
      { count: 0, pieces: 0, amount: 0, settled: 0 }
    );
  }, [filteredClaims]);

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'rma_number' || field === 'claim_number' || field === 'total_claim_amount' || field === 'total_quantity' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (field) => {
    if (sortField === field) {
      return sortDirection === 'asc'
        ? <ArrowUp className="w-3 h-3 text-purple-600 shrink-0" />
        : <ArrowDown className="w-3 h-3 text-purple-600 shrink-0" />;
    }
    return <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />;
  };

  const handleToggleSelect = (claimNumber) => {
    setSelectedClaimNumbers((prev) => {
      const next = new Set(prev);
      if (next.has(claimNumber)) next.delete(claimNumber);
      else next.add(claimNumber);
      return next;
    });
  };

  const handleSelectAllPage = () => {
    if (isAllPageSelected) {
      setSelectedClaimNumbers((prev) => {
        const next = new Set(prev);
        paginatedClaims.forEach((c) => next.delete(c.claim_number));
        return next;
      });
    } else {
      setSelectedClaimNumbers((prev) => {
        const next = new Set(prev);
        paginatedClaims.forEach((c) => next.add(c.claim_number));
        return next;
      });
    }
  };

  const handleClearSelection = () => setSelectedClaimNumbers(new Set());

  const handleToggleExpandRmas = (claimNumber) => {
    setExpandedRmaClaims((prev) => {
      const next = new Set(prev);
      if (next.has(claimNumber)) next.delete(claimNumber);
      else next.add(claimNumber);
      return next;
    });
  };

  const handleSaveStatus = async ({ status, deductionSiNumbers, settlementNotes }) => {
    if (!statusModalTarget || !statusModalTarget.claims?.length) return;
    setIsSavingStatus(true);
    try {
      const targetClaims = statusModalTarget.claims;
      if (targetClaims.length === 1) {
        const single = targetClaims[0];
        await supplierClaimService.updateClaimStatus(single.claim_number, status, {
          deductionSiNumbers,
          settlementNotes,
          updatedBy: currentUser?.name || currentUser?.email || 'Staff',
          isTestMode: Boolean(isTestMode),
          fallbackClaim: single
        });
        setActionFeedback({
          type: 'success',
          text: `Updated ${single.claim_number} to ${LEDGER_STATUS_BADGES[status]?.label || status}.`
        });
      } else {
        await supplierClaimService.updateMultipleClaimsStatus(targetClaims, status, {
          deductionSiNumbers,
          settlementNotes,
          updatedBy: currentUser?.name || currentUser?.email || 'Staff',
          isTestMode: Boolean(isTestMode)
        });
        setSelectedClaimNumbers(new Set());
        setActionFeedback({
          type: 'success',
          text: `Updated ${targetClaims.length} Debit Claims to ${LEDGER_STATUS_BADGES[status]?.label || status}.`
        });
      }
      await loadClaims();
      setStatusModalTarget(null);
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmTargets || deleteConfirmTargets.length === 0) return;
    setIsDeleting(true);
    try {
      if (deleteConfirmTargets.length === 1) {
        const single = deleteConfirmTargets[0];
        await supplierClaimService.deleteClaim(single.claim_number);
        setSelectedClaimNumbers((prev) => {
          const next = new Set(prev);
          next.delete(single.claim_number);
          return next;
        });
        setActionFeedback({
          type: 'success',
          text: `Deleted / voided Supplier Debit Claim ${single.claim_number}.`
        });
      } else {
        const numbers = deleteConfirmTargets.map((c) => c.claim_number);
        await supplierClaimService.deleteMultipleClaims(numbers);
        setSelectedClaimNumbers(new Set());
        setActionFeedback({
          type: 'success',
          text: `Deleted / voided ${numbers.length} Supplier Debit Claims.`
        });
      }
      await loadClaims();
      setDeleteConfirmTargets(null);
    } catch (err) {
      setActionFeedback({
        type: 'error',
        text: err?.message || 'Failed deleting Supplier Debit Claim(s).'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadXlsx = async (targetRecords = null) => {
    const recordsToExport = Array.isArray(targetRecords) && targetRecords.length > 0
      ? targetRecords
      : (selectedClaims.length > 0 ? selectedClaims : filteredClaims);
    if (recordsToExport.length === 0) return;
    try {
      await downloadLedgerReportXlsx({
        ledgerType: 'supplier_debit_claims',
        records: recordsToExport,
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
        ledgerType: 'supplier_debit_claims',
        isTestMode: Boolean(isTestMode),
        triggeredBy: currentUser?.name || currentUser?.email || 'Admin'
      });
      if (res?.success) {
        setActionFeedback({
          type: 'success',
          text: res.message || 'Supplier Debit Claims Report (.xlsx) emailed successfully.'
        });
      } else {
        setActionFeedback({
          type: 'error',
          text: res?.message || res?.error || 'Failed to email Supplier Debit Claims Report.'
        });
      }
    } catch (err) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to email report.' });
    } finally {
      setIsEmailingReport(false);
    }
  };

  const resolveClaimReportsForPrint = (claim) => {
    const rmaNumbers = new Set(
      (claim.items || []).map((i) => String(i?.rma_number || '').trim()).filter(Boolean)
    );
    const matchedReports = (reportsList || []).filter((r) => rmaNumbers.has(String(r?.rma_number || '').trim()));
    return matchedReports.length > 0 ? matchedReports : (claim.items || []);
  };

  const handleOpenPrintForm = (claim) => {
    const reportsForPrint = resolveClaimReportsForPrint(claim);
    if (reportsForPrint.length === 0) return;
    setPrintModalBatch({
      claimNumber: claim.claim_number,
      supplierName: claim.supplier_name,
      reports: reportsForPrint
    });
  };

  const handleOpenBulkPrint = () => {
    if (selectedClaims.length === 0) return;
    if (selectedClaims.length === 1) {
      handleOpenPrintForm(selectedClaims[0]);
      return;
    }
    const seenKeys = new Set();
    const combinedReports = [];
    selectedClaims.forEach((claim) => {
      resolveClaimReportsForPrint(claim).forEach((rep, idx) => {
        const key = String(rep?.id || rep?.rma_number || `${claim.claim_number}-${idx}`);
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          combinedReports.push(rep);
        }
      });
    });
    if (combinedReports.length === 0) return;
    const uniqueSuppliers = Array.from(new Set(selectedClaims.map((c) => c.supplier_name).filter(Boolean)));
    setPrintModalBatch({
      claimNumber: selectedClaims.map((c) => c.claim_number).join(', '),
      supplierName: uniqueSuppliers.length === 1 ? uniqueSuppliers[0] : `${uniqueSuppliers.length} Suppliers (${selectedClaims.length} Claims)`,
      reports: combinedReports
    });
  };

  const renderDateTimeDisplay = (isoVal) => {
    const formatted = formatDateTimeYmdHm(isoVal);
    if (!formatted) return <span className="text-slate-400">—</span>;
    const [datePart, timePart] = formatted.split(' ');
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
        <span>{datePart}</span>
        {timePart && <span className="text-slate-400 dark:text-slate-500">{timePart} PHT</span>}
      </span>
    );
  };

  const renderRmaPill = (it, idx) => {
    const rmaNo = it?.rma_number || `Item ${idx + 1}`;
    const matched = (reportsList || []).find((r) => r.rma_number === rmaNo);
    return matched && onOpenReport ? (
      <button
        key={`${rmaNo}-${idx}`}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenReport(matched);
        }}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-purple-100 dark:bg-slate-800 dark:hover:bg-purple-900/50 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer transition-colors"
      >
        <span>{rmaNo}</span>
        <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" />
      </button>
    ) : (
      <span
        key={`${rmaNo}-${idx}`}
        className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap"
      >
        {rmaNo}
      </span>
    );
  };

  const statusModalProps = useMemo(() => {
    if (!statusModalTarget || !statusModalTarget.claims?.length) return null;
    const list = statusModalTarget.claims;
    if (list.length === 1) {
      const single = list[0];
      return {
        recordNumber: single.claim_number,
        partyName: single.supplier_name,
        recordLabel: 'Supplier Debit Claim',
        initialStatus: single.status || 'generated',
        initialDeductionSiNumbers: single.deduction_si_numbers || [],
        initialSettlementNotes: single.settlement_notes || ''
      };
    }
    const uniqueSuppliers = Array.from(new Set(list.map((c) => c.supplier_name).filter(Boolean)));
    return {
      recordNumber: `${list.length} Selected Debit Claims`,
      partyName: uniqueSuppliers.length === 1 ? uniqueSuppliers[0] : `${uniqueSuppliers.length} Suppliers`,
      recordLabel: 'Bulk Debit Claims',
      initialStatus: list[0]?.status || 'generated',
      initialDeductionSiNumbers: [],
      initialSettlementNotes: ''
    };
  }, [statusModalTarget]);

  const hasActiveFilters = Boolean(searchQuery.trim() || statusFilter !== 'all' || supplierFilter !== 'all');

  return (
    <div className="space-y-4" data-testid="debit-claims-ledger-tab">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  Supplier Debit Claims Ledger
                </h2>
                {isTestMode && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                    <FlaskConical className="w-3 h-3" /> Sandbox Mode
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dedicated ledger of Supplier RTV Debit Claims (<code>RTV-</code>), Deduction SI #(s), exact PHT timestamps, linked RMAs, and printable forms.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleDownloadXlsx()}
              disabled={filteredClaims.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{selectedClaims.length > 0 ? `Export Selected (${selectedClaims.length})` : 'Download Excel (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={handleEmailReportNow}
              disabled={isEmailingReport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{isEmailingReport ? 'Emailing...' : 'Email Report Now'}</span>
            </button>

            <button
              type="button"
              onClick={loadClaims}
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
            <div className="text-[10px] font-black uppercase text-slate-500">Total Debit Claims</div>
            <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">{totals.count}</div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] font-black uppercase text-slate-500">Total Pieces Claimed</div>
            <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">
              {totals.pieces.toLocaleString()} <span className="text-xs font-bold text-slate-400">pcs</span>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900">
            <div className="text-[10px] font-black uppercase text-purple-700 dark:text-purple-300">Total Claim Value</div>
            <div className="text-xl font-black text-purple-900 dark:text-purple-200 font-mono mt-0.5">{formatPeso(totals.amount)}</div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
            <div className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">Settled Claims</div>
            <div className="text-xl font-black text-emerald-900 dark:text-emerald-200 font-mono mt-0.5">
              {totals.settled} / {totals.count}
            </div>
          </div>
        </div>
      </div>

      {/* Filters & Bulk Action Bar (Supplier RTV Style) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 space-y-2.5 shadow-xs">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Claim # (RTV-...), Supplier, RMA #, Deduction SI #, SKU, or Product..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
          <select
            aria-label="Filter Debit Claims by Supplier"
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 sm:max-w-[220px]"
          >
            <option value="all">All Suppliers ({supplierOptions.length})</option>
            {supplierOptions.map((sup) => (
              <option key={sup} value={sup}>{sup}</option>
            ))}
          </select>
          <select
            aria-label="Filter Debit Claims by Status"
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

        {/* Multi-Select Bulk Action Bar */}
        {selectedClaimNumbers.size > 0 && (
          <div
            data-testid="debit-claims-bulk-bar"
            className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2"
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 text-xs font-black">
              <CheckSquare className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>
                {selectedClaimNumbers.size} selected • {selectedTotals.pieces.toLocaleString()} pcs • {formatPeso(selectedTotals.amount)}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setStatusModalTarget({ mode: 'bulk', claims: selectedClaims })}
              className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Update Status ({selectedClaimNumbers.size})</span>
            </button>

            <button
              type="button"
              onClick={handleOpenBulkPrint}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-white rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Forms ({selectedClaimNumbers.size})</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownloadXlsx(selectedClaims)}
              className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Selected (.xlsx)</span>
            </button>

            {canDeleteClaims && (
              <button
                type="button"
                onClick={() => setDeleteConfirmTargets(selectedClaims)}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/70 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Selected ({selectedClaimNumbers.size})</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClearSelection}
              className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold ml-1 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Claims Table (Desktop) / Cards (Mobile) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-semibold text-slate-500">
            Loading Supplier Debit Claims...
          </div>
        ) : filteredClaims.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-black text-slate-700 dark:text-slate-200">
              No Debit Claims Found
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Supplier Debit Claims (<code>RTV-</code>) generated from the Supplier Claims (RTV) workflow will appear here automatically.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setSupplierFilter('all');
                }}
                className="text-purple-600 hover:underline font-bold text-xs cursor-pointer"
              >
                Clear all filters
              </button>
            )}
          </div>
        ) : isDesktopMd ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 select-none">
                  {/* Select All Checkbox */}
                  <th className="py-2.5 px-2 w-7 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all debit claims on this page"
                      checked={isAllPageSelected}
                      onChange={handleSelectAllPage}
                      className="rounded-md border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                      title="Select all on this page"
                    />
                  </th>

                  {/* SN Column */}
                  <th className="py-2.5 px-1 w-9 font-black text-slate-900 dark:text-white">
                    SN
                  </th>

                  {/* Debit Claim # */}
                  <th
                    onClick={() => handleSort('claim_number')}
                    className="py-2.5 px-2 min-w-[155px] cursor-pointer hover:text-purple-600 transition-colors group whitespace-nowrap"
                    title="Click to sort by Debit Claim #"
                  >
                    <div className="flex items-center gap-1">
                      <span>Debit Claim #</span>
                      {renderSortIcon('claim_number')}
                    </div>
                  </th>

                  {/* Supplier / Vendor */}
                  <th
                    onClick={() => handleSort('supplier_name')}
                    className="py-2.5 px-2 min-w-[145px] cursor-pointer hover:text-purple-600 transition-colors group whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1">
                      <span>Supplier / Vendor</span>
                      {renderSortIcon('supplier_name')}
                    </div>
                  </th>

                  {/* Included RMAs */}
                  <th
                    onClick={() => handleSort('rma_number')}
                    className="py-2.5 px-2 min-w-[165px] cursor-pointer hover:text-purple-600 transition-colors group whitespace-nowrap"
                    title="Click to sort by RMA # (numeric sequence)"
                  >
                    <div className="flex items-center gap-1">
                      <span>Included RMAs</span>
                      {renderSortIcon('rma_number')}
                    </div>
                  </th>

                  {/* Total Pieces */}
                  <th
                    onClick={() => handleSort('total_quantity')}
                    className="py-2.5 px-2 text-right cursor-pointer hover:text-purple-600 transition-colors group whitespace-nowrap"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Total Pieces</span>
                      {renderSortIcon('total_quantity')}
                    </div>
                  </th>

                  {/* Claim Amount */}
                  <th
                    onClick={() => handleSort('total_claim_amount')}
                    className="py-2.5 px-2 text-right cursor-pointer hover:text-purple-600 transition-colors group whitespace-nowrap"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Claim Amount</span>
                      {renderSortIcon('total_claim_amount')}
                    </div>
                  </th>

                  {/* Status & SI # */}
                  <th
                    onClick={() => handleSort('status')}
                    className="py-2.5 px-2 min-w-[108px] cursor-pointer hover:text-purple-600 transition-colors group whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1">
                      <span>Status &amp; SI #</span>
                      {renderSortIcon('status')}
                    </div>
                  </th>

                  {/* Actions */}
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedClaims.map((claim, idx) => {
                  const badge = LEDGER_STATUS_BADGES[claim.status] || LEDGER_STATUS_BADGES.generated;
                  const siList = claim.deduction_si_numbers || [];
                  const items = claim.items || [];
                  const isSelected = selectedClaimNumbers.has(claim.claim_number);
                  const isExpanded = expandedRmaClaims.has(claim.claim_number);
                  const visibleItems = items.slice(0, 2);
                  const hiddenCount = Math.max(0, items.length - 2);
                  const snNumber = (safePage - 1) * pageSize + idx + 1;

                  return (
                    <React.Fragment key={claim.claim_number}>
                      <tr
                        className={`hover:bg-purple-50/40 dark:hover:bg-slate-800/50 transition-colors ${
                          isSelected ? 'bg-purple-50/70 dark:bg-purple-950/30' : ''
                        }`}
                      >
                        {/* Checkbox */}
                        <td className="py-2.5 px-2 text-center w-7">
                          <input
                            type="checkbox"
                            aria-label={`Select ${claim.claim_number}`}
                            checked={isSelected}
                            onChange={() => handleToggleSelect(claim.claim_number)}
                            className="rounded-md border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                          />
                        </td>

                        {/* SN Badge */}
                        <td className="py-2.5 px-1 font-mono whitespace-nowrap w-9">
                          <span className="font-black text-purple-900 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 px-1.5 py-0.5 rounded-lg text-[10.5px]">
                            #{snNumber}
                          </span>
                        </td>

                        {/* Debit Claim # & Exact Date/Time (PHT) */}
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <div className="font-mono font-black text-purple-700 dark:text-purple-300 text-xs">
                            {claim.claim_number}
                          </div>
                          {isTestMode && claim.cloned_from_live?.refNumber && (
                            <div
                              className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9.5px] font-mono font-black"
                              title={`Cloned from Live ${claim.cloned_from_live.refNumber}`}
                            >
                              <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                              <span>Linked from Live: {claim.cloned_from_live.refNumber}</span>
                            </div>
                          )}
                          <div className="mt-0.5">
                            {renderDateTimeDisplay(claim.created_at)}
                          </div>
                        </td>

                        {/* Supplier / Vendor */}
                        <td className="py-2.5 px-2 min-w-[145px] max-w-[200px]">
                          <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="leading-snug truncate" title={claim.supplier_name}>{claim.supplier_name}</span>
                          </div>
                          <div className="text-[10px] font-normal text-slate-400 mt-0.5 truncate" title={`Prepared by ${claim.generated_by}`}>
                            Prepared by {claim.generated_by}
                          </div>
                        </td>

                        {/* Included RMAs — Compact 1–2 pills + expandable "+N more" */}
                        <td className="py-2.5 px-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {visibleItems.map((it, itemIdx) => renderRmaPill(it, itemIdx))}
                            {hiddenCount > 0 && (
                              <button
                                type="button"
                                onClick={() => handleToggleExpandRmas(claim.claim_number)}
                                data-testid={`expand-rmas-${claim.claim_number}`}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/60 dark:hover:bg-purple-900/70 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 text-[10px] font-black whitespace-nowrap cursor-pointer transition-colors"
                                title={isExpanded ? 'Hide extra RMAs' : `Show all ${items.length} included RMAs`}
                              >
                                <span>{isExpanded ? 'Hide' : `+${hiddenCount} more`}</span>
                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Total Pieces */}
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1 font-mono font-black text-slate-900 dark:text-white">
                            <Package className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{Number(claim.total_quantity || 0).toLocaleString()}</span>
                            <span className="text-[10px] font-bold text-slate-400">pcs</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-semibold">
                            {items.length} RMA{items.length === 1 ? '' : 's'}
                          </div>
                        </td>

                        {/* Claim Amount */}
                        <td className="py-2.5 px-2 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap">
                          {formatPeso(claim.total_claim_amount || 0)}
                        </td>

                        {/* Status & Deduction SI # */}
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            onClick={() => setStatusModalTarget({ mode: 'single', claims: [claim] })}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border cursor-pointer hover:opacity-90 whitespace-nowrap ${badge.cls}`}
                            title="Click to update status or add Deduction SI #(s)"
                          >
                            {claim.status === 'settled' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : claim.status === 'cancelled' ? (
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
                                  className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-mono font-bold text-emerald-800 dark:text-emerald-300 whitespace-nowrap"
                                  title={`Deduction Sales Invoice: ${si}`}
                                >
                                  SI: {si}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <TableRowActionsMenu
                            primaryAction={{
                              label: 'Print',
                              title: 'View or reprint Supplier Debit Claim form',
                              variant: 'indigoSolid',
                              icon: <Printer className="w-3.5 h-3.5" />,
                              onClick: () => handleOpenPrintForm(claim)
                            }}
                            menuItems={[
                              {
                                key: 'update_status',
                                label: 'Update Status & SI #',
                                title: 'Update Status & Deduction SI #(s)',
                                icon: <Edit3 className="w-3.5 h-3.5" />,
                                onClick: () => setStatusModalTarget({ mode: 'single', claims: [claim] })
                              },
                              !isTestMode && onCloneToTestMode && {
                                key: 'clone_to_test',
                                label: 'Clone to Test Mode',
                                title: `Create an isolated Test Mode Sandbox copy of ${claim.claim_number}`,
                                tone: 'warning',
                                dividerBefore: true,
                                icon: <FlaskConical className="w-3.5 h-3.5" />,
                                onClick: () => onCloneToTestMode({ recordType: 'debit_claim', record: claim })
                              },
                              canDeleteClaims && {
                                key: 'delete_claim',
                                label: 'Delete / Void Claim',
                                title: 'Delete / Void Supplier Debit Claim',
                                tone: 'danger',
                                dividerBefore: true,
                                icon: <Trash2 className="w-3.5 h-3.5" />,
                                onClick: () => setDeleteConfirmTargets([claim])
                              }
                            ]}
                          />
                        </td>
                      </tr>

                      {/* Expandable Inline Tray for All Included RMAs (keeps main row height uniform!) */}
                      {isExpanded && items.length > 2 && (
                        <tr className="bg-purple-50/30 dark:bg-slate-950/60">
                          <td colSpan={9} className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 dark:text-purple-300 mr-1">
                                All {items.length} Included RMAs ({claim.claim_number}):
                              </span>
                              {items.map((it, itemIdx) => renderRmaPill(it, itemIdx))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Mobile Responsive Card View (zero horizontal overflow, zero blank gaps) */
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAllPageSelected}
                  onChange={handleSelectAllPage}
                  className="rounded-md border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                />
                <span>Select all on page ({paginatedClaims.length})</span>
              </label>
              <span className="text-[11px] font-semibold text-slate-500">
                Sorted by {sortField === 'created_at' ? 'Date/Time' : sortField.replace('_', ' ')}
              </span>
            </div>

            {paginatedClaims.map((claim, idx) => {
              const badge = LEDGER_STATUS_BADGES[claim.status] || LEDGER_STATUS_BADGES.generated;
              const siList = claim.deduction_si_numbers || [];
              const items = claim.items || [];
              const isSelected = selectedClaimNumbers.has(claim.claim_number);
              const isExpanded = expandedRmaClaims.has(claim.claim_number);
              const displayedItems = isExpanded ? items : items.slice(0, 2);
              const hiddenCount = Math.max(0, items.length - 2);
              const snNumber = (safePage - 1) * pageSize + idx + 1;

              return (
                <div
                  key={claim.claim_number}
                  className={`p-3.5 space-y-2.5 ${isSelected ? 'bg-purple-50/60 dark:bg-purple-950/30' : ''}`}
                >
                  {/* Card Top Row: Checkbox + SN + Claim # + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        aria-label={`Select ${claim.claim_number}`}
                        checked={isSelected}
                        onChange={() => handleToggleSelect(claim.claim_number)}
                        className="mt-0.5 rounded-md border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-black text-purple-900 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 px-1.5 py-0.5 rounded text-[10px]">
                            #{snNumber}
                          </span>
                          <span className="font-mono font-black text-purple-700 dark:text-purple-300 text-xs">
                            {claim.claim_number}
                          </span>
                          {isTestMode && claim.cloned_from_live?.refNumber && (
                            <span
                              data-testid="linked-from-live-badge"
                              className="inline-flex flex-wrap items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9.5px] font-mono font-black"
                              title={`Cloned from Live ${claim.cloned_from_live.refNumber}`}
                            >
                              <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                              <span>Linked from Live:</span>
                              <span className="whitespace-nowrap">{claim.cloned_from_live.refNumber}</span>
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5">{renderDateTimeDisplay(claim.created_at)}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setStatusModalTarget({ mode: 'single', claims: [claim] })}
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border shrink-0 cursor-pointer ${badge.cls}`}
                    >
                      {claim.status === 'settled' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : claim.status === 'cancelled' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      <span>{badge.label}</span>
                    </button>
                  </div>

                  {/* Supplier & Metrics */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{claim.supplier_name}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        Prepared by {claim.generated_by}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-black text-sm text-slate-900 dark:text-white">
                        {formatPeso(claim.total_claim_amount || 0)}
                      </div>
                      <div className="text-[10.5px] font-mono font-bold text-slate-500">
                        {Number(claim.total_quantity || 0).toLocaleString()} pcs • {items.length} RMA{items.length === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  {/* Deduction SI Chips */}
                  {siList.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {siList.map((si) => (
                        <span
                          key={si}
                          className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-mono font-bold text-emerald-800 dark:text-emerald-300"
                        >
                          SI: {si}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Compact Included RMAs */}
                  {items.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {displayedItems.map((it, itemIdx) => renderRmaPill(it, itemIdx))}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleToggleExpandRmas(claim.claim_number)}
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 text-[10px] font-black cursor-pointer"
                        >
                          <span>{isExpanded ? 'Hide' : `+${hiddenCount} more`}</span>
                          {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Card Actions */}
                  <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setStatusModalTarget({ mode: 'single', claims: [claim] })}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Update Status</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPrintForm(claim)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-purple-600 text-white text-xs font-bold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Form</span>
                    </button>
                    {canDeleteClaims && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmTargets([claim])}
                        className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 hover:bg-rose-100 cursor-pointer shrink-0"
                        aria-label={`Delete ${claim.claim_number}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination (Matching Supplier RTV) */}
        {!isLoading && filteredClaims.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800">
            <TablePagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={filteredClaims.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setCurrentPage(1);
              }}
            />
          </div>
        )}
      </div>

      {/* Printable Debit Claim Form Modal — explicit forceStream="supplier" */}
      {printModalBatch && (
        <SupplierPickupFormModal
          isOpen={Boolean(printModalBatch)}
          onClose={() => setPrintModalBatch(null)}
          reports={printModalBatch.reports}
          report={printModalBatch.reports[0]}
          forceStream="supplier"
          claimNumber={printModalBatch.claimNumber}
          supplierName={printModalBatch.supplierName}
          catalogProducts={savedProductsList}
        />
      )}

      {/* Update Status & Optional Deduction SI #(s) Modal (Single or Bulk) */}
      <LedgerStatusModal
        isOpen={Boolean(statusModalProps)}
        onClose={() => setStatusModalTarget(null)}
        onSave={handleSaveStatus}
        recordNumber={statusModalProps?.recordNumber || ''}
        partyName={statusModalProps?.partyName || ''}
        recordLabel={statusModalProps?.recordLabel || 'Supplier Debit Claim'}
        initialStatus={statusModalProps?.initialStatus || 'generated'}
        initialDeductionSiNumbers={statusModalProps?.initialDeductionSiNumbers || []}
        initialSettlementNotes={statusModalProps?.initialSettlementNotes || ''}
        siFieldLabel="Optional Deduction Sales Invoice (SI) #(s)"
        isSaving={isSavingStatus}
      />

      {/* Admin / Super Admin Delete / Void Confirmation Modal (Single or Bulk) */}
      {deleteConfirmTargets && deleteConfirmTargets.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Supplier Debit Claim"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {deleteConfirmTargets.length === 1
                    ? 'Delete / Void Supplier Debit Claim?'
                    : `Delete / Void ${deleteConfirmTargets.length} Supplier Debit Claims?`}
                </h3>
                {deleteConfirmTargets.length === 1 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Are you sure you want to remove <strong className="font-mono text-slate-900 dark:text-white">{deleteConfirmTargets[0].claim_number}</strong> ({deleteConfirmTargets[0].supplier_name}) from the Debit Claims Ledger? This cleans up orphaned or voided claim rows.
                  </p>
                ) : (
                  <div className="text-xs text-slate-600 dark:text-slate-400 mt-1 space-y-2 leading-relaxed">
                    <p>
                      Are you sure you want to remove <strong>{deleteConfirmTargets.length} selected debit claims</strong> from the Debit Claims Ledger?
                    </p>
                    <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      {deleteConfirmTargets.map((c) => (
                        <span key={c.claim_number} className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px] font-bold text-slate-700 dark:text-slate-300">
                          {c.claim_number}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmTargets(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {isDeleting
                  ? 'Deleting...'
                  : deleteConfirmTargets.length === 1
                    ? 'Delete / Void Claim'
                    : `Delete / Void ${deleteConfirmTargets.length} Claims`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
