import React, { useEffect } from 'react';
import { Trash2, AlertTriangle, RotateCcw, ShieldAlert, X, RefreshCw } from 'lucide-react';

export default function ConfirmActionModal({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  subtitle = '',
  itemName = '',
  itemDetails = '',
  consequenceText = '',
  tone = 'danger', // 'danger' | 'warning'
  icon = 'warning', // 'trash' | 'rotate' | 'warning' | 'shield'
  scopeBadge = null, // { label: string, tone?: 'emerald' | 'amber' | 'slate' }
  confirmLabel = 'Confirm',
  loadingLabel = 'Processing...',
  cancelLabel = 'Cancel',
  isLoading = false
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !isLoading && onClose) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const isWarning = tone === 'warning';

  const scopeBadgeToneClass = scopeBadge?.tone === 'amber'
    ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700'
    : scopeBadge?.tone === 'emerald'
      ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700'
      : 'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700';

  const IconComp = icon === 'trash'
    ? Trash2
    : icon === 'rotate'
      ? RotateCcw
      : icon === 'shield'
        ? ShieldAlert
        : AlertTriangle;

  return (
    <div
      data-testid="confirm-action-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-modal-title"
      className="fixed inset-0 z-[160] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in"
      onClick={() => { if (!isLoading && onClose) onClose(); }}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-150 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile bottom-sheet drag handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700"></div>
        </div>

        {/* Header with Hazard / Warning Icon */}
        <div className="p-5 sm:p-6 pb-4 flex items-start gap-4">
          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-inner ${
            isWarning
              ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-400'
              : 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400'
          }`}>
            <IconComp className="w-6 h-6" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="confirm-action-modal-title"
                className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight"
              >
                {title}
              </h3>
              <button
                type="button"
                onClick={() => { if (!isLoading && onClose) onClose(); }}
                disabled={isLoading}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {scopeBadge?.label && (
              <div className="mt-1.5">
                <span
                  data-testid="confirm-action-scope-badge"
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black border ${scopeBadgeToneClass}`}
                >
                  {scopeBadge.label}
                </span>
              </div>
            )}

            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Details Callout */}
        {(itemName || itemDetails || consequenceText) && (
          <div className="px-6 pb-2">
            <div className={`p-4 border rounded-2xl space-y-1.5 ${
              isWarning
                ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60'
                : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60'
            }`}>
              {itemName && (
                <div className={`text-xs font-black break-words ${
                  isWarning ? 'text-amber-950 dark:text-amber-200' : 'text-rose-950 dark:text-rose-200'
                }`}>
                  {itemName}
                </div>
              )}
              {itemDetails && (
                <div className={`text-[11px] font-mono break-words ${
                  isWarning ? 'text-amber-800/80 dark:text-amber-300/80' : 'text-rose-800/80 dark:text-rose-300/80'
                }`}>
                  {itemDetails}
                </div>
              )}
              {consequenceText && (
                <div className={`text-[11px] pt-1 font-semibold flex items-start gap-1.5 ${
                  isWarning ? 'text-amber-700 dark:text-amber-400' : 'text-rose-700 dark:text-rose-400'
                }`}>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{consequenceText}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="p-4 sm:px-6 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-end gap-2.5 mt-2">
          <button
            type="button"
            data-testid="confirm-action-cancel-btn"
            disabled={isLoading}
            onClick={() => { if (!isLoading && onClose) onClose(); }}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            data-testid="confirm-action-submit-btn"
            disabled={isLoading}
            onClick={onConfirm}
            className={`px-5 py-2.5 text-white font-extrabold text-xs rounded-xl shadow-md flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
              isWarning
                ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/25'
                : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/25'
            }`}
          >
            {isLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <IconComp className="w-4 h-4" />
            )}
            <span>
              {isLoading ? loadingLabel : confirmLabel}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
