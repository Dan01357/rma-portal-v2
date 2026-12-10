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
  AlertTriangle
} from 'lucide-react';
import { supplierClaimService } from '../services/supplierClaimService';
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

export default function DebitClaimsTab({
  reportsList = [],
  savedProductsList = [],
  onOpenReport = null,
  isTestMode = false,
  currentUser = null
}) {
  const canDeleteClaims = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const [savedClaims, setSavedClaims] = useState([]);
  const [voidedClaimNumbers, setVoidedClaimNumbers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [printModalBatch, setPrintModalBatch] = useState(null);
  const [statusModalClaim, setStatusModalClaim] = useState(null);
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [deleteConfirmClaim, setDeleteConfirmClaim] = useState(null);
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

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedClaims.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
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
  }, [mergedClaims, searchQuery, statusFilter]);

  const totals = useMemo(() => {
    return filteredClaims.reduce(
      (acc, c) => {
        acc.count += 1;
        acc.units += Number(c.total_quantity || 0);
        acc.amount += Number(c.total_claim_amount || 0);
        if (c.status === 'settled') acc.settled += 1;
        return acc;
      },
      { count: 0, units: 0, amount: 0, settled: 0 }
    );
  }, [filteredClaims]);

  const handleSaveStatus = async ({ status, deductionSiNumbers, settlementNotes }) => {
    if (!statusModalClaim) return;
    setIsSavingStatus(true);
    try {
      await supplierClaimService.updateClaimStatus(statusModalClaim.claim_number, status, {
        deductionSiNumbers,
        settlementNotes,
        updatedBy: currentUser?.name || currentUser?.email || 'Staff',
        isTestMode: Boolean(isTestMode),
        fallbackClaim: statusModalClaim
      });
      await loadClaims();
      setStatusModalClaim(null);
      setActionFeedback({
        type: 'success',
        text: `Updated ${statusModalClaim.claim_number} to ${LEDGER_STATUS_BADGES[status]?.label || status}.`
      });
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmClaim) return;
    setIsDeleting(true);
    try {
      await supplierClaimService.deleteClaim(deleteConfirmClaim.claim_number);
      await loadClaims();
      setActionFeedback({
        type: 'success',
        text: `Deleted / voided Supplier Debit Claim ${deleteConfirmClaim.claim_number}.`
      });
      setDeleteConfirmClaim(null);
    } catch (err) {
      setActionFeedback({
        type: 'error',
        text: err?.message || 'Failed deleting Supplier Debit Claim.'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadXlsx = async () => {
    try {
      await downloadLedgerReportXlsx({
        ledgerType: 'supplier_debit_claims',
        records: filteredClaims,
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

  const handleOpenPrintForm = (claim) => {
    const rmaNumbers = new Set(
      (claim.items || []).map((i) => String(i?.rma_number || '').trim()).filter(Boolean)
    );
    const matchedReports = (reportsList || []).filter((r) => rmaNumbers.has(String(r?.rma_number || '').trim()));
    const reportsForPrint = matchedReports.length > 0 ? matchedReports : (claim.items || []);
    if (reportsForPrint.length === 0) return;
    setPrintModalBatch({
      claim,
      reports: reportsForPrint
    });
  };

  return (
    <div className="space-y-4" data-testid="debit-claims-ledger-tab">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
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
                Dedicated ledger of all Supplier RTV Debit Claims (<code>RTV-</code>), Deduction SI #(s), amounts, linked RMAs, and printable forms.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadXlsx}
              disabled={filteredClaims.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel (.xlsx)</span>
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
            <div className="text-[10px] font-black uppercase text-slate-500">Total Units Claimed</div>
            <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">{totals.units.toLocaleString()}</div>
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

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-col sm:flex-row gap-2.5">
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

      {/* Claims Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xs overflow-hidden">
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
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Debit Claim #</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Supplier / Vendor</th>
                  <th className="py-3 px-3">Included RMAs</th>
                  <th className="py-3 px-3 text-right">Units</th>
                  <th className="py-3 px-3 text-right">Claim Amount</th>
                  <th className="py-3 px-3">Status &amp; Deduction SI #(s)</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredClaims.map((claim) => {
                  const badge = LEDGER_STATUS_BADGES[claim.status] || LEDGER_STATUS_BADGES.generated;
                  const siList = claim.deduction_si_numbers || [];
                  return (
                    <tr key={claim.claim_number} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-black text-purple-700 dark:text-purple-300 whitespace-nowrap">
                        {claim.claim_number}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateYmd(claim.created_at) || '—'}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white min-w-[160px]">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{claim.supplier_name}</span>
                        </div>
                        <div className="text-[10px] font-normal text-slate-400">
                          Prepared by {claim.generated_by}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {(claim.items || []).slice(0, 4).map((it, idx) => {
                            const rmaNo = it?.rma_number || `Item ${idx + 1}`;
                            const matched = (reportsList || []).find((r) => r.rma_number === rmaNo);
                            return matched && onOpenReport ? (
                              <button
                                key={`${rmaNo}-${idx}`}
                                type="button"
                                onClick={() => onOpenReport(matched)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-purple-100 dark:bg-slate-800 dark:hover:bg-purple-900/50 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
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
                          {(claim.items || []).length > 4 && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 text-[10px] font-bold">
                              +{claim.items.length - 4} more
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Package className="w-3 h-3 text-slate-400" />
                          {Number(claim.total_quantity || 0).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap">
                        {formatPeso(claim.total_claim_amount || 0)}
                      </td>
                      <td className="py-3 px-3 min-w-[160px]">
                        <button
                          type="button"
                          onClick={() => setStatusModalClaim(claim)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border cursor-pointer hover:opacity-90 ${badge.cls}`}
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
                                className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-mono font-bold text-emerald-800 dark:text-emerald-300"
                                title={`Deduction Sales Invoice: ${si}`}
                              >
                                SI: {si}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setStatusModalClaim(claim)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                            title="Update Status & Deduction SI #(s)"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Update Status</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenPrintForm(claim)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-purple-600 dark:hover:bg-purple-700 text-white text-[11px] font-bold cursor-pointer"
                            title="View or reprint Supplier Debit Claim form"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print Form</span>
                          </button>

                          {canDeleteClaims && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmClaim(claim)}
                              className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                              title="Delete / Void Supplier Debit Claim"
                              aria-label={`Delete ${claim.claim_number}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
          claimNumber={printModalBatch.claim?.claim_number}
          supplierName={printModalBatch.claim?.supplier_name}
          catalogProducts={savedProductsList}
        />
      )}

      {/* Update Status & Optional Deduction SI #(s) Modal */}
      <LedgerStatusModal
        isOpen={Boolean(statusModalClaim)}
        onClose={() => setStatusModalClaim(null)}
        onSave={handleSaveStatus}
        recordNumber={statusModalClaim?.claim_number || ''}
        partyName={statusModalClaim?.supplier_name || ''}
        recordLabel="Supplier Debit Claim"
        initialStatus={statusModalClaim?.status || 'generated'}
        initialDeductionSiNumbers={statusModalClaim?.deduction_si_numbers || []}
        initialSettlementNotes={statusModalClaim?.settlement_notes || ''}
        siFieldLabel="Optional Deduction Sales Invoice (SI) #(s)"
        isSaving={isSavingStatus}
      />

      {/* Admin / Super Admin Delete / Void Confirmation Modal */}
      {deleteConfirmClaim && (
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
                  Delete / Void Supplier Debit Claim?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  Are you sure you want to remove <strong className="font-mono text-slate-900 dark:text-white">{deleteConfirmClaim.claim_number}</strong> ({deleteConfirmClaim.supplier_name}) from the Debit Claims Ledger? This cleans up orphaned or voided claim rows.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmClaim(null)}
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
                {isDeleting ? 'Deleting...' : 'Delete / Void Claim'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
