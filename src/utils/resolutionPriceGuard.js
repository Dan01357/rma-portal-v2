import {
  computeItemPiecesAndValue,
  resolveVatPricePair,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord
} from './rmaHelpers.js';

const ACCOUNTING_DISPOSITIONS = new Set([
  'customer_credit',
  'customer_exchange',
  'supplier_credit',
  'supplier_exchange',
  'debit',
  'replacement',
  'credit_memo',
  'debit_claim'
]);

/**
 * Returns true if the given 4-Choice option ID or outcome descriptor
 * releases an accounting form (Customer Credit Memo / Replacement, or
 * Supplier Debit Claim / Replacement). Scrap and Restock return false.
 */
export function isAccountingFormDisposition(optionOrOutcome) {
  if (!optionOrOutcome) return false;
  if (typeof optionOrOutcome === 'object') {
    if (optionOrOutcome.needsPickupForm === true) return true;
    if (optionOrOutcome.formType === 'debit' || optionOrOutcome.formType === 'replacement') return true;
    return isAccountingFormDisposition(
      optionOrOutcome.id || optionOrOutcome.choiceKey || optionOrOutcome.disposition || ''
    );
  }
  const normalized = String(optionOrOutcome).trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === 'scrap' || normalized === 'restock_good' || normalized === 'restock') {
    return false;
  }
  return ACCOUNTING_DISPOSITIONS.has(normalized);
}

/**
 * Stable lookup key for a report row in inline price edit maps.
 */
export function getResolutionReportKey(report) {
  if (!report) return '';
  if (report.id !== undefined && report.id !== null && String(report.id).trim() !== '') {
    return `id:${String(report.id).trim()}`;
  }
  const stream = report.rma_type === 'supplier_outbound' ? 'supplier' : 'customer';
  const rma = String(report.rma_number || report.rmaNumber || '').trim();
  const bc = String(report.barcode || '').trim();
  return `${stream}:${rma}:${bc}`;
}

/**
 * Computes the effective unit price (Non-VAT & With 12% VAT) for an RMA item,
 * taking into account any unsaved inline override, the report row itself, and
 * the matched catalog product (already loaded in memory).
 */
export function getEffectiveItemUnitPrice(item, catalogProducts = [], priceOverride = null) {
  if (!item) {
    return {
      unitPriceNonVat: 0,
      unitPriceWithVat: 0,
      recordedUnitPrice: 0,
      isValid: false
    };
  }

  if (priceOverride && typeof priceOverride === 'object') {
    const rawNonVat = priceOverride.price;
    const rawWithVat = priceOverride.priceWithVat ?? priceOverride.price_with_vat;
    const pair = resolveVatPricePair({
      price: rawNonVat === '' || rawNonVat === null || rawNonVat === undefined ? 0 : Number(rawNonVat),
      priceWithVat: rawWithVat === '' || rawWithVat === null || rawWithVat === undefined ? 0 : Number(rawWithVat)
    });
    const recorded = pair.unitPriceWithVat || pair.unitPriceNonVat || 0;
    return {
      unitPriceNonVat: pair.unitPriceNonVat,
      unitPriceWithVat: pair.unitPriceWithVat,
      recordedUnitPrice: recorded,
      isValid: Number.isFinite(recorded) && recorded > 0
    };
  }

  const calc = computeItemPiecesAndValue(item, catalogProducts);
  const recorded = Number(calc.recordedUnitPrice || 0);
  return {
    unitPriceNonVat: Number(calc.unitPriceNonVat || 0),
    unitPriceWithVat: Number(calc.unitPriceWithVat || 0),
    recordedUnitPrice: recorded,
    isValid: Number.isFinite(recorded) && recorded > 0
  };
}

/**
 * Detects any RMA items in the given batch whose effective unit price is
 * missing, blank, NaN, or <= 0. Uses only already-loaded data (zero DB queries).
 */
export function findMissingUnitPriceItems(reports = [], catalogProducts = [], priceOverridesMap = {}) {
  const list = Array.isArray(reports) ? reports.filter(Boolean) : (reports ? [reports] : []);
  const missing = [];

  for (const rep of list) {
    const key = getResolutionReportKey(rep);
    const override = key && priceOverridesMap && Object.prototype.hasOwnProperty.call(priceOverridesMap, key)
      ? priceOverridesMap[key]
      : null;
    const priceInfo = getEffectiveItemUnitPrice(rep, catalogProducts, override);
    if (!priceInfo.isValid) {
      missing.push({
        key,
        report: rep,
        id: rep.id ?? null,
        rmaNumber: String(rep.rma_number || rep.rmaNumber || rep.id || 'N/A').trim(),
        name: String(rep.name || rep.product_name || rep.productName || rep.barcode || 'Unnamed Item').trim(),
        sku: String(rep.code || rep.sku || '').trim(),
        barcode: String(rep.barcode || '').trim(),
        quantity: Number(rep.quantity) || 1,
        unitName: String(rep.unit_name || rep.unit || 'pc').trim() || 'pc',
        recordedUnitPrice: priceInfo.recordedUnitPrice
      });
    }
  }

  return missing;
}

/**
 * Given a Customer Hub or Supplier RTV report (or batch) and the already-loaded
 * `allReports` list, resolves its active linked counterpart across streams
 * (Customer Hub <-> Supplier RTV) with strict Live vs. Test isolation.
 */
export function resolveLinkedResolutionPair(reportOrList, allReports = []) {
  const list = Array.isArray(reportOrList)
    ? reportOrList.filter(Boolean)
    : (reportOrList ? [reportOrList] : []);

  if (list.length === 0) {
    return {
      hasLinkedPair: false,
      sourceStream: 'customer',
      customerReports: [],
      supplierReports: [],
      linkedRmaNumber: ''
    };
  }

  const primary = list[0];
  const sourceIsSupplier = primary.rma_type === 'supplier_outbound';
  const activeAll = (Array.isArray(allReports) ? allReports : []).filter(
    (r) => r && !isTrashedRecord(r) && !isArchivedRecord(r) && String(r.status || '').toLowerCase() !== 'deleted'
  );

  const findCounterpart = (rep, expectSupplier) => {
    const repIsTest = Boolean(isTestRecord(rep));
    const meta = (rep?.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
      ? rep.ai_document_metadata
      : {};
    const linkObj = expectSupplier ? meta.linked_supplier_rtv : meta.linked_customer_rma;
    if (!linkObj || (!linkObj.id && !linkObj.rma_number)) return null;

    const targetId = linkObj.id !== undefined && linkObj.id !== null ? String(linkObj.id) : '';
    const targetRma = String(linkObj.rma_number || '').trim();

    return activeAll.find((cand) => {
      const candIsSupplier = cand.rma_type === 'supplier_outbound';
      if (candIsSupplier !== expectSupplier) return false;
      if (Boolean(isTestRecord(cand)) !== repIsTest) return false;
      if (targetId && cand.id !== undefined && cand.id !== null && String(cand.id) === targetId) {
        return true;
      }
      if (targetRma && String(cand.rma_number || '').trim() === targetRma) {
        return true;
      }
      return false;
    }) || null;
  };

  const dedupe = (arr) => {
    const seen = new Set();
    const out = [];
    for (const r of arr) {
      if (!r) continue;
      const k = getResolutionReportKey(r);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
    return out;
  };

  if (sourceIsSupplier) {
    const linkedCustomers = dedupe(list.map((r) => findCounterpart(r, false)).filter(Boolean));
    return {
      hasLinkedPair: linkedCustomers.length > 0,
      sourceStream: 'supplier',
      customerReports: linkedCustomers,
      supplierReports: dedupe(list),
      linkedRmaNumber: linkedCustomers[0]?.rma_number || primary.rma_number || ''
    };
  }

  const linkedSuppliers = dedupe(list.map((r) => findCounterpart(r, true)).filter(Boolean));
  return {
    hasLinkedPair: linkedSuppliers.length > 0,
    sourceStream: 'customer',
    customerReports: dedupe(list),
    supplierReports: linkedSuppliers,
    linkedRmaNumber: linkedSuppliers[0]?.rma_number || primary.rma_number || ''
  };
}
