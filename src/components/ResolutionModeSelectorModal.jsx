import React, { useEffect } from 'react';
import { X, Building2, Truck, ArrowRight, ArrowRightLeft, Receipt, FileCheck2 } from 'lucide-react';
import { formatFourChoiceOutcome, isTestRecord } from '../utils/rmaHelpers';

/**
 * Explicit 4-Choice Mode Selector Modal shown when opening 4-Choice Resolution
 * on a Customer Hub RMA that is linked to a Supplier RTV record.
 * Clearly separates Customer Accounting vs. Supplier Accounting flows.
 */
export default function ResolutionModeSelectorModal({
  isOpen,
  onClose,
  customerReports = [],
  supplierReports = [],
  linkedRmaNumber = '',
  onSelectCustomer,
  onSelectSupplier
}) {
  useEffect(() => {
    if (!isOpen || !onClose) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const primaryCust = customerReports[0] || null;
  const primarySup = supplierReports[0] || null;
  const displayRma = linkedRmaNumber || primaryCust?.rma_number || primarySup?.rma_number || 'RMA';
  const isTest = [...customerReports, ...supplierReports].some((r) => isTestRecord(r));

  const custOutcome = primaryCust ? formatFourChoiceOutcome(primaryCust) : null;
  const supOutcome = primarySup ? formatFourChoiceOutcome(primarySup) : null;

  const custParty =
    primaryCust?.ai_document_metadata?.customer_pickup?.destination_name ||
    primaryCust?.ai_document_metadata?.supplier_pickup?.customer_name ||
    primaryCust?.store_branch ||
    primaryCust?.customer_name ||
    primaryCust?.reporter_name ||
    'Customer / Store Branch';

  const supParty =
    primarySup?.ai_document_metadata?.supplier_pickup?.supplier_name ||
    primarySup?.supplier_name ||
    'Pending Assignment';

  return (
    <div
      data-testid="resolution-mode-selector-modal"
      className="fixed inset-0 z-[115] flex items-center justify-center p-3 sm:p-4 bg-slate-900/75 backdrop-blur-sm animate-fadeIn"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        {/* Sticky Header */}
        <div
          className={`shrink-0 px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3 border-b ${
            isTest ? 'bg-amber-900 border-amber-800' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-black text-base sm:text-lg tracking-tight">
                {displayRma}
              </span>
              {isTest && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                  Test Mode
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/25 border border-indigo-300/40 text-indigo-100 text-[10px] font-black uppercase tracking-wider">
                <ArrowRightLeft className="w-3 h-3" />
                Linked: Customer Hub ↔ Supplier RTV
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Choose which 4-Choice Resolution window to open so customer and supplier accounting records stay separate.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer shrink-0"
            aria-label="Close mode selector"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
            This Customer RMA is linked to a Supplier RTV record under the same RMA number (<strong className="font-mono">{displayRma}</strong>). Select whether you are settling the <strong>Customer</strong> side or the <strong>Supplier</strong> side:
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Customer Hub Resolution Card */}
            <div
              data-testid="mode-selector-customer-card"
              className="flex flex-col justify-between gap-4 p-4 rounded-2xl border-2 border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="p-2 rounded-xl bg-blue-600 text-white">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/70 border border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 text-[10px] font-black uppercase tracking-wider">
                    Customer Accounting Flow
                  </span>
                </div>

                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                    Customer Hub Resolution
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Issue a <strong>Customer Credit Memo</strong>, <strong>Customer Replacement</strong>, Scrap, or Restock for the customer / store return.
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-800/80 space-y-1 text-[11px]">
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="font-bold text-slate-900 dark:text-white break-words">{custParty}</span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Records: <strong className="text-slate-800 dark:text-slate-200">{customerReports.length} Customer RMA{customerReports.length === 1 ? '' : 's'}</strong>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Status:{' '}
                    <strong className="text-blue-700 dark:text-blue-300">
                      {custOutcome?.hasDecision ? custOutcome.label : 'Pending Customer Resolution'}
                    </strong>
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-testid="mode-selector-customer-btn"
                disabled={customerReports.length === 0}
                onClick={() => onSelectCustomer?.(customerReports)}
                className="w-full px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                <span>Open Customer Hub Resolution</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {/* Supplier RTV Resolution Card */}
            <div
              data-testid="mode-selector-supplier-card"
              className="flex flex-col justify-between gap-4 p-4 rounded-2xl border-2 border-purple-200 dark:border-purple-800 bg-purple-50/40 dark:bg-purple-950/20"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="p-2 rounded-xl bg-purple-600 text-white">
                    <Truck className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/70 border border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-200 text-[10px] font-black uppercase tracking-wider">
                    Supplier Accounting Flow
                  </span>
                </div>

                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                    Supplier RTV Resolution
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Issue a <strong>Supplier Debit Claim</strong>, <strong>Supplier Replacement / Driver Pickup</strong>, Scrap, or Restock with the vendor.
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-purple-200/80 dark:border-purple-800/80 space-y-1 text-[11px]">
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <FileCheck2 className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                    <span className="font-bold text-slate-900 dark:text-white break-words">{supParty}</span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Records: <strong className="text-slate-800 dark:text-slate-200">{supplierReports.length} Supplier RTV{supplierReports.length === 1 ? '' : 's'}</strong>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Status:{' '}
                    <strong className="text-purple-700 dark:text-purple-300">
                      {supOutcome?.hasDecision ? supOutcome.label : 'Pending Supplier Claim / Pickup'}
                    </strong>
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-testid="mode-selector-supplier-btn"
                disabled={supplierReports.length === 0}
                onClick={() => onSelectSupplier?.(supplierReports)}
                className="w-full px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                <span>Open Supplier RTV Resolution</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 sm:px-6 py-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
