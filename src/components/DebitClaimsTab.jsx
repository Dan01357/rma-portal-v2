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
  FlaskConical
} from 'lucide-react';
import { supplierClaimService } from '../services/supplierClaimService';
import {
  formatDateYmd,
  formatPeso,
  computeItemPiecesAndValue,
  isTestRecord
} from '../utils/rmaHelpers';
import SupplierPickupFormModal from './SupplierPickupFormModal';

const STATUS_BADGES = {
  generated: {
    label: 'Generated',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
  },
  acknowledged: {
    label: 'Acknowledged',
    cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
  },
  settled: {
    label: 'Settled',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
  },
  cancelled: {
    label: 'Cancelled',
    cls: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
  }
};

export default function DebitClaimsTab({
  reportsList = [],
  savedProductsList = [],
  onOpenReport = null,
  isTestMode = false,
  currentUser = null
}) {
  const [savedClaims, setSavedClaims] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [updatingId, setUpdatingId] = useState(null);
  const [printModalBatch, setPrintModalBatch] = useState(null);

  const loadClaims = async () => {
    setIsLoading(true);
    try {
      const list = await supplierClaimService.getClaims({ isTestMode: Boolean(isTestMode) });
      setSavedClaims(Array.isArray(list) ? list : []);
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
    const map = new Map();

    (savedClaims || []).forEach((claim) => {
      const claimNo = String(claim?.claim_number || claim?.claimNumber || '').trim();
      if (!claimNo) return;
      if (Boolean(isTestRecord(claim)) !== Boolean(isTestMode)) return;
      map.set(claimNo.toUpperCase(), {
        id: claim.id || claimNo,
        claim_number: claimNo,
        supplier_name: claim.supplier_name || 'Unknown Supplier',
        status: String(claim.status || 'generated').toLowerCase(),
        generated_by: claim.generated_by || 'Staff',
        created_at: claim.created_at || claim.updated_at || new Date().toISOString(),
        total_quantity: Number(claim.total_quantity || 0),
        total_claim_amount: Number(claim.total_claim_amount || 0),
        items: Array.isArray(claim.items) ? claim.items : [],
        notes: claim.notes || '',
        source: 'supplier_claims'
      });
    });

    // Also include any supplier debit claim batches recorded on rma_reports metadata
    const byClaimFromReports = new Map();
    (reportsList || []).forEach((r) => {
      if (!r || r.rma_type !== 'supplier_outbound') return;
      if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) return;
      const pu = r?.ai_document_metadata?.supplier_pickup || {};
      const disp = String(pu.disposition || r?.ai_document_metadata?.simple_rtv_disposition || '').toLowerCase();
      const claimNo = String(pu.claim_number || '').trim();
      if (!claimNo || (!claimNo.toUpperCase().startsWith('RTV-') && disp !== 'supplier_credit')) return;
      const key = claimNo.toUpperCase();
      if (map.has(key)) return;
      if (!byClaimFromReports.has(key)) {
        byClaimFromReports.set(key, {
          id: claimNo,
          claim_number: claimNo,
          supplier_name: pu.supplier_name || r.supplier_name || 'Unknown Supplier',
          status: r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated',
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
  }, [savedClaims, reportsList, savedProductsList, isTestMode]);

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
      return (
        String(c.claim_number || '').toLowerCase().includes(q) ||
        String(c.supplier_name || '').toLowerCase().includes(q) ||
        String(c.generated_by || '').toLowerCase().includes(q) ||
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

  const handleStatusChange = async (claim, nextStatus) => {
    if (!claim || claim.source !== 'supplier_claims') return;
    setUpdatingId(claim.claim_number);
    try {
      await supplierClaimService.updateClaimStatus(claim.id || claim.claim_number, nextStatus, {
        isTestMode: Boolean(isTestMode)
      });
      await loadClaims();
    } catch (err) {
      console.error('Failed updating debit claim status:', err);
    } finally {
      setUpdatingId(null);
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
                Dedicated ledger of all Supplier RTV Debit Claims (<code>RTV-</code>), amounts, linked RMAs, and printable forms.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadClaims}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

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
            placeholder="Search Claim # (RTV-...), Supplier, RMA #, SKU, or Product..."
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
          <option value="acknowledged">Acknowledged</option>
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
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredClaims.map((claim) => {
                  const badge = STATUS_BADGES[claim.status] || STATUS_BADGES.generated;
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
                      <td className="py-3 px-3 whitespace-nowrap">
                        {claim.source === 'supplier_claims' ? (
                          <select
                            aria-label={`Status for ${claim.claim_number}`}
                            value={claim.status}
                            disabled={updatingId === claim.claim_number}
                            onChange={(e) => handleStatusChange(claim, e.target.value)}
                            className={`px-2 py-1 rounded-full text-[10px] font-black border cursor-pointer ${badge.cls}`}
                          >
                            <option value="generated">Generated</option>
                            <option value="acknowledged">Acknowledged</option>
                            <option value="settled">Settled</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        ) : (
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${badge.cls}`}>
                            {claim.status === 'settled' ? <CheckCircle2 className="w-3 h-3" /> : claim.status === 'cancelled' ? <XCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                            {badge.label}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenPrintForm(claim)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-purple-600 dark:hover:bg-purple-700 text-white text-[11px] font-bold cursor-pointer"
                          title="View or reprint Debit Claim form"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print Form
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Printable Debit Claim Form Modal */}
      {printModalBatch && (
        <SupplierPickupFormModal
          isOpen={Boolean(printModalBatch)}
          onClose={() => setPrintModalBatch(null)}
          reports={printModalBatch.reports}
          report={printModalBatch.reports[0]}
          claimNumber={printModalBatch.claim?.claim_number}
          supplierName={printModalBatch.claim?.supplier_name}
          catalogProducts={savedProductsList}
          currentUser={currentUser}
          isTestMode={Boolean(isTestMode)}
        />
      )}
    </div>
  );
}
