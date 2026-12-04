import React, { useState } from 'react';
import { VAT_RATE, resolveVatPricePair } from '../utils/rmaHelpers';

/**
 * Reusable VAT-aware unit price input with a clear mode toggle:
 * - "Non-VAT (VAT-Exclusive)" -> auto-computes price_with_vat = price * 1.12
 * - "With 12% VAT (VAT-Inclusive)" -> auto-computes price = price_with_vat / 1.12
 *
 * Persists both `price` (Non-VAT) and `priceWithVat` (w/ 12% VAT) in real time.
 */
export default function VatPriceInput({
  price = '',
  priceWithVat = '',
  onChange,
  defaultMode = 'non_vat',
  label = 'Unit Price (PHP)',
  quantityPcs = 0,
  disabled = false,
  compact = false,
  className = '',
  testIdPrefix = 'vat-price'
}) {
  const [mode, setMode] = useState(defaultMode === 'with_vat' ? 'with_vat' : 'non_vat');

  const resolved = resolveVatPricePair({ price, priceWithVat });
  const activeValue = mode === 'with_vat'
    ? (priceWithVat !== '' && priceWithVat !== null && priceWithVat !== undefined ? String(priceWithVat) : (resolved.unitPriceWithVat > 0 ? resolved.unitPriceWithVat.toFixed(2) : ''))
    : (price !== '' && price !== null && price !== undefined ? String(price) : (resolved.unitPriceNonVat > 0 ? resolved.unitPriceNonVat.toFixed(2) : ''));

  const handleInputChange = (rawVal) => {
    if (typeof onChange !== 'function') return;
    if (rawVal === '' || rawVal === null || rawVal === undefined) {
      onChange({ price: '', priceWithVat: '' });
      return;
    }
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0) {
      if (mode === 'with_vat') {
        onChange({ price: price, priceWithVat: rawVal });
      } else {
        onChange({ price: rawVal, priceWithVat: priceWithVat });
      }
      return;
    }
    if (mode === 'with_vat') {
      const nonVat = Number((num / VAT_RATE).toFixed(2));
      onChange({ price: nonVat.toFixed(2), priceWithVat: rawVal });
    } else {
      const withVat = Number((num * VAT_RATE).toFixed(2));
      onChange({ price: rawVal, priceWithVat: withVat.toFixed(2) });
    }
  };

  const handleBlur = () => {
    if (typeof onChange !== 'function') return;
    const num = Number(activeValue);
    if (!Number.isFinite(num) || activeValue === '') return;
    if (mode === 'with_vat') {
      const withVat = Number(num.toFixed(2));
      const nonVat = Number((withVat / VAT_RATE).toFixed(2));
      onChange({ price: nonVat.toFixed(2), priceWithVat: withVat.toFixed(2) });
    } else {
      const nonVat = Number(num.toFixed(2));
      const withVat = Number((nonVat * VAT_RATE).toFixed(2));
      onChange({ price: nonVat.toFixed(2), priceWithVat: withVat.toFixed(2) });
    }
  };

  const qty = Number(quantityPcs) || 0;
  const totalNonVat = qty > 0 ? Number((resolved.unitPriceNonVat * qty).toFixed(2)) : 0;
  const totalWithVat = qty > 0 ? Number((resolved.unitPriceWithVat * qty).toFixed(2)) : 0;

  return (
    <div className={`space-y-1.5 ${className}`} data-testid={`${testIdPrefix}-container`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className={`font-bold text-slate-700 dark:text-slate-200 ${compact ? 'text-[11px]' : 'text-xs'}`}>
          {label} —{' '}
          <span className={mode === 'with_vat' ? 'text-emerald-700 dark:text-emerald-300' : 'text-indigo-700 dark:text-indigo-300'}>
            {mode === 'with_vat' ? 'With 12% VAT (VAT-Inclusive)' : 'Non-VAT (VAT-Exclusive)'}
          </span>
        </label>
        <div
          className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px] font-bold"
          role="group"
          aria-label="Price Input VAT Mode"
        >
          <button
            type="button"
            disabled={disabled}
            data-testid={`${testIdPrefix}-mode-non-vat`}
            onClick={() => setMode('non_vat')}
            className={`px-2 py-0.5 rounded-md transition-colors ${
              mode === 'non_vat'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Non-VAT
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid={`${testIdPrefix}-mode-with-vat`}
            onClick={() => setMode('with_vat')}
            className={`px-2 py-0.5 rounded-md transition-colors ${
              mode === 'with_vat'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            With 12% VAT
          </button>
        </div>
      </div>

      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
          ₱
        </span>
        <input
          type="number"
          step="0.01"
          min="0"
          disabled={disabled}
          data-testid={`${testIdPrefix}-input`}
          value={activeValue}
          onChange={(e) => handleInputChange(e.target.value)}
          onBlur={handleBlur}
          placeholder="0.00"
          className={`w-full pl-7 pr-3 ${compact ? 'py-1.5 text-xs' : 'py-2 text-sm'} rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/40`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5">
        <span className="text-slate-600 dark:text-slate-300" data-testid={`${testIdPrefix}-non-vat-readout`}>
          Non-VAT:{' '}
          <strong className="font-mono text-slate-900 dark:text-white">
            ₱{resolved.unitPriceNonVat.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
        </span>
        <span className="text-emerald-700 dark:text-emerald-300" data-testid={`${testIdPrefix}-with-vat-readout`}>
          w/ 12% VAT:{' '}
          <strong className="font-mono">
            ₱{resolved.unitPriceWithVat.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
        </span>
        {qty > 0 && (
          <span className="w-full pt-1 mt-0.5 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
            <span>
              Total ({qty.toLocaleString()} pcs) Non-VAT:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                ₱{totalNonVat.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </span>
            <span>
              Total w/ 12% VAT:{' '}
              <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                ₱{totalWithVat.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
