import React, { useState, useEffect } from 'react';
import { X, CheckCircle2, Clock, XCircle, Plus, Receipt, FileText, Save } from 'lucide-react';
import {
  LEDGER_STATUS_OPTIONS,
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../utils/ledgerHelpers';

/**
 * Reusable Ledger Status & Settlement Modal
 * - Supports strictly 3 statuses: Generated, Settled, Cancelled
 * - When Settled is selected, shows an optional multi-chip input for 0, 1, or multiple
 *   Deduction Sales Invoice (SI) #(s) (or Replacement DR/SI #(s)) + optional settlement notes.
 * - Single predictable scroll region with sticky header & footer per senior-frontend-standards.
 */
export default function LedgerStatusModal({
  isOpen = false,
  onClose,
  onSave,
  recordNumber = '',
  partyName = '',
  recordLabel = 'Debit Claim',
  initialStatus = 'generated',
  initialDeductionSiNumbers = [],
  initialSettlementNotes = '',
  siFieldLabel = 'Optional Deduction Sales Invoice (SI) #(s)',
  siPlaceholder = 'e.g. SI-2026-0412 (Enter or comma)',
  siHelperText = 'Leave blank if not yet deducted, or add 1 or multiple Sales Invoice numbers that this record will be deducted against on the next order.',
  isSaving = false
}) {
  const [status, setStatus] = useState(() => normalizeLedgerStatus(initialStatus));
  const [siList, setSiList] = useState(() => normalizeDeductionSiNumbers(initialDeductionSiNumbers));
  const [siDraft, setSiDraft] = useState('');
  const [settlementNotes, setSettlementNotes] = useState(initialSettlementNotes || '');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setStatus(normalizeLedgerStatus(initialStatus));
    setSiList(normalizeDeductionSiNumbers(initialDeductionSiNumbers));
    setSiDraft('');
    setSettlementNotes(initialSettlementNotes || '');
    setErrorMsg('');
  }, [isOpen, recordNumber, initialStatus, initialDeductionSiNumbers, initialSettlementNotes]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const commitDraftTokens = (rawInput) => {
    const incoming = normalizeDeductionSiNumbers(rawInput);
    if (incoming.length === 0) return siList;
    const merged = normalizeDeductionSiNumbers([...siList, ...incoming]);
    setSiList(merged);
    setSiDraft('');
    return merged;
  };

  const handleSiKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      e.preventDefault();
      if (siDraft.trim()) {
        commitDraftTokens(siDraft);
      }
    } else if (e.key === 'Backspace' && !siDraft && siList.length > 0) {
      setSiList((prev) => prev.slice(0, -1));
    }
  };

  const handleRemoveChip = (target) => {
    setSiList((prev) => prev.filter((item) => item !== target));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const finalSiList = siDraft.trim() ? commitDraftTokens(siDraft) : siList;
    try {
      await onSave?.({
        status: normalizeLedgerStatus(status),
        deductionSiNumbers: status === 'settled' ? finalSiList : finalSiList,
        settlementNotes: String(settlementNotes || '').trim()
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Could not update status. Please try again.');
    }
  };

  const getStatusIcon = (val) => {
    if (val === 'settled') return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
    if (val === 'cancelled') return <XCircle className="w-4 h-4 text-slate-500" />;
    return <Clock className="w-4 h-4 text-blue-600" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Update Status for ${recordNumber}`}
      data-testid="ledger-status-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                Update {recordLabel} Status
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
              {recordNumber}{partyName ? ` • ${partyName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close status modal"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Single Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* 3-Status Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              {LEDGER_STATUS_OPTIONS.map((opt) => {
                const selected = status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`status-option-${opt.value}`}
                    onClick={() => setStatus(opt.value)}
                    className={`px-3 py-2.5 rounded-2xl border text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      selected
                        ? opt.value === 'settled'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-200 ring-2 ring-emerald-500/20'
                          : opt.value === 'cancelled'
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-500 text-slate-800 dark:text-slate-200 ring-2 ring-slate-500/20'
                            : 'bg-blue-50 dark:bg-blue-950/60 border-blue-500 text-blue-800 dark:text-blue-200 ring-2 ring-blue-500/20'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    {getStatusIcon(opt.value)}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Multi-Chip Deduction SI #(s) — Shown when Settled */}
          {status === 'settled' && (
            <div className="space-y-2 p-3.5 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/60">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="deduction-si-input"
                  className="text-xs font-black text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5"
                >
                  <Receipt className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{siFieldLabel}</span>
                </label>
                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase">
                  Optional • 0, 1 or Multiple
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="deduction-si-input"
                  type="text"
                  value={siDraft}
                  onChange={(e) => setSiDraft(e.target.value)}
                  onKeyDown={handleSiKeyDown}
                  placeholder={siPlaceholder}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => siDraft.trim() && commitDraftTokens(siDraft)}
                  disabled={!siDraft.trim()}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {siList.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1" data-testid="deduction-si-chips">
                  {siList.map((si) => (
                    <span
                      key={si}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-[11px] font-mono font-bold shadow-2xs"
                    >
                      <span>{si}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveChip(si)}
                        aria-label={`Remove ${si}`}
                        className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/80 leading-relaxed">
                {siHelperText}
              </p>
            </div>
          )}

          {/* Optional Settlement / Status Notes */}
          <div className="space-y-1.5">
            <label
              htmlFor="ledger-settlement-notes"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300"
            >
              Settlement / Status Notes <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <textarea
              id="ledger-settlement-notes"
              rows={3}
              value={settlementNotes}
              onChange={(e) => setSettlementNotes(e.target.value)}
              placeholder="e.g., Deducted on next order SI, confirmed by Finance..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
            />
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            data-testid="save-ledger-status-btn"
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Status'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
