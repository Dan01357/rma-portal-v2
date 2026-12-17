import React, { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Banknote } from 'lucide-react';
import VatPriceInput from './VatPriceInput';
import { catalogService } from '../services/catalogService';
import { formatQuantityWithPackSize, resolveVatPricePair } from '../utils/rmaHelpers';

/**
 * Reusable inline Unit Price Safeguard card for 4-Choice Resolution & Accounting Forms.
 * Lists every included RMA item with a missing, blank, or <= 0 unit price, blocks form
 * release, and allows operators to enter valid VAT-aware unit prices inline (patching
 * only `price`, `price_with_vat`, and `audit_trail` with zero full-table reloads).
 */
export default function MissingUnitPriceGuardCard({
  missingItems = [],
  formLabel = 'Accounting Form',
  actorName = 'Staff',
  canEdit = true,
  onSavedPrices,
  testIdPrefix = 'missing-price-guard'
}) {
  const [draftPrices, setDraftPrices] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const missingSignature = missingItems.map((it) => it.key).join('|');

  useEffect(() => {
    setDraftPrices((prev) => {
      const next = {};
      missingItems.forEach((it) => {
        next[it.key] = prev[it.key] || { price: '', priceWithVat: '' };
      });
      return next;
    });
    setSaveError('');
  }, [missingSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!Array.isArray(missingItems) || missingItems.length === 0) return null;

  const validDraftCount = missingItems.filter((it) => {
    const draft = draftPrices[it.key] || {};
    const pair = resolveVatPricePair({
      price: draft.price === '' ? 0 : Number(draft.price),
      priceWithVat: draft.priceWithVat === '' ? 0 : Number(draft.priceWithVat)
    });
    return Number.isFinite(pair.unitPriceWithVat) && pair.unitPriceWithVat > 0;
  }).length;

  const allDraftsValid = validDraftCount === missingItems.length;

  const handleSaveAll = async () => {
    if (!canEdit || isSaving) return;
    setSaveError('');

    const edits = [];
    for (const it of missingItems) {
      const draft = draftPrices[it.key] || {};
      const pair = resolveVatPricePair({
        price: draft.price === '' ? 0 : Number(draft.price),
        priceWithVat: draft.priceWithVat === '' ? 0 : Number(draft.priceWithVat)
      });
      if (!Number.isFinite(pair.unitPriceWithVat) || pair.unitPriceWithVat <= 0) {
        setSaveError(`Please enter a Unit Price greater than ₱0.00 for ${it.rmaNumber} (${it.name}).`);
        return;
      }
      edits.push({
        report: it.report,
        price: pair.unitPriceNonVat,
        price_with_vat: pair.unitPriceWithVat
      });
    }

    setIsSaving(true);
    try {
      const patchedRows = await catalogService.patchReportUnitPrices(edits, actorName);
      onSavedPrices?.(patchedRows);
    } catch (err) {
      setSaveError(err?.message || 'Could not save unit price(s). Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      data-testid={`${testIdPrefix}-card`}
      className="p-3.5 sm:p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-400 dark:border-rose-700 space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs sm:text-sm font-black text-rose-900 dark:text-rose-100">
              Missing Unit Price — {formLabel} Release Blocked
            </span>
            <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider">
              {missingItems.length} Item{missingItems.length === 1 ? '' : 's'} Missing Price
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-rose-800 dark:text-rose-200 mt-0.5 leading-snug">
            Every included item must have a Unit Price greater than <strong>₱0.00</strong> before releasing this accounting form so totals stay accurate.
            {canEdit
              ? ' Enter the missing unit price(s) below and save to unlock form release immediately:'
              : ' Contact an Admin or Staff operator to enter valid unit prices before printing.'}
          </p>
        </div>
      </div>

      <div className="space-y-2.5">
        {missingItems.map((it) => {
          const draft = draftPrices[it.key] || { price: '', priceWithVat: '' };
          const rep = it.report || {};
          return (
            <div
              key={it.key}
              data-testid={`${testIdPrefix}-row-${it.rmaNumber}`}
              className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 space-y-2"
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-xs font-black text-rose-700 dark:text-rose-300">
                      {it.rmaNumber}
                    </span>
                    {it.sku && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        SKU: {it.sku}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      Qty: {formatQuantityWithPackSize(it.quantity, it.unitName, rep.pieces_per_case)}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white break-words mt-0.5">
                    {it.name}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 text-[10px] font-black shrink-0">
                  <Banknote className="w-3 h-3 shrink-0" />
                  Current: ₱0.00
                </span>
              </div>

              {canEdit && (
                <VatPriceInput
                  price={draft.price}
                  priceWithVat={draft.priceWithVat}
                  defaultMode="with_vat"
                  compact={true}
                  disabled={isSaving}
                  label="Enter Unit Price (PHP)"
                  quantityPcs={it.quantity}
                  testIdPrefix={`${testIdPrefix}-input-${it.rmaNumber}`}
                  onChange={({ price, priceWithVat }) => {
                    setDraftPrices((prev) => ({
                      ...prev,
                      [it.key]: { price, priceWithVat }
                    }));
                    if (saveError) setSaveError('');
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {saveError && (
        <div
          data-testid={`${testIdPrefix}-error`}
          className="px-3 py-2 rounded-lg bg-rose-100 dark:bg-rose-900/50 border border-rose-300 dark:border-rose-700 text-xs font-bold text-rose-900 dark:text-rose-100"
        >
          {saveError}
        </div>
      )}

      {canEdit && (
        <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
          <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
            {validDraftCount} of {missingItems.length} item{missingItems.length === 1 ? '' : 's'} ready
          </span>
          <button
            type="button"
            data-testid={`${testIdPrefix}-save-btn`}
            disabled={isSaving || !allDraftsValid}
            onClick={handleSaveAll}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>
              {isSaving
                ? 'Saving Unit Price(s)...'
                : `Save Unit Price${missingItems.length === 1 ? '' : 's'} & Unlock Form`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
