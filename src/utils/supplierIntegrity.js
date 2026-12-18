import { isPlaceholderSupplierName } from './supplierDirectoryHelpers.js';

/**
 * Pure, zero-dependency supplier data-integrity helpers shared by both browser (`src/`)
 * and Vercel serverless (`api/_lib/`) modules with zero DB/network overhead.
 *
 * Guarantees:
 * 1. Single source of truth for canonical supplier name across tables, modals,
 *    Weekly Supplier Reports, Ledger/Matrix exports, and REST API serializers.
 * 2. Zero-egress detection of already-processed supplier/accounting documents
 *    (Debit Claim, Supplier Replacement, Credit Memo, verified pickup).
 * 3. Synchronized metadata updates so `rma_reports.supplier_name`,
 *    `ai_document_metadata.supplier_pickup.supplier_name`, and
 *    `ai_document_metadata.follow_up.supplier_name` never drift apart.
 */

export function isValidRealSupplierName(val) {
  return !isPlaceholderSupplierName(val);
}

/**
 * Inspects an RMA report (and optional already-loaded linked claim object) to determine
 * whether it already has a processed accounting/pickup document that should protect
 * `supplier_name` from accidental or automated overwrites.
 *
 * Zero DB queries — uses only fields already present on the report/claim object.
 */
export function getProcessedSupplierDocuments(report, { linkedClaim = null } = {}) {
  if (!report || typeof report !== 'object') {
    return { isProtected: false, documents: [], summaryLabel: '' };
  }

  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
    ? meta.supplier_pickup
    : {};
  const creditMemoMeta = (meta.credit_memo && typeof meta.credit_memo === 'object')
    ? meta.credit_memo
    : {};

  const statusLower = String(report.status || '').trim().toLowerCase();
  const pickupDispLower = String(pickup.disposition || '').trim().toLowerCase();
  const simpleRtvDispLower = String(meta.simple_rtv_disposition || '').trim().toLowerCase();
  const workflowResLower = String(meta.workflow_resolution || '').trim().toLowerCase();
  const formTypeLower = String(pickup.form_type || '').trim().toLowerCase();
  const pickupClaimNum = String(pickup.claim_number || meta.claim_number || '').trim();
  const linkedClaimNum = String(linkedClaim?.claim_number || '').trim();
  const effectiveClaimNum = linkedClaimNum || pickupClaimNum;

  const documents = [];
  const seenKeys = new Set();
  const addDoc = (type, label, refNumber = '') => {
    const cleanRef = String(refNumber || '').trim();
    const key = `${type}::${cleanRef.toUpperCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    documents.push({ type, label, refNumber: cleanRef || null });
  };

  // 1. Supplier Replacement Form
  const isReplacement = Boolean(
    pickupDispLower === 'supplier_replacement' ||
    pickupDispLower === 'supplier_exchange' ||
    pickupDispLower === 'replacement' ||
    simpleRtvDispLower === 'supplier_exchange' ||
    workflowResLower === 'supplier_replacement' ||
    formTypeLower === 'replacement' ||
    meta.supplier_replacement ||
    /^BUF-/i.test(effectiveClaimNum)
  );
  if (isReplacement) {
    addDoc('supplier_replacement', 'Supplier Replacement', effectiveClaimNum);
  }

  // 2. Supplier Debit Claim (RTV-)
  const isDebitClaim = Boolean(
    linkedClaimNum ||
    (!isReplacement && (
      /^RTV-/i.test(pickupClaimNum) ||
      (pickupClaimNum && pickupDispLower !== 'supplier_replacement') ||
      (pickupDispLower === 'supplier_credit' && Boolean(pickup.picked_up_at))
    ))
  );
  if (isDebitClaim) {
    addDoc('debit_claim', 'Debit Claim', effectiveClaimNum);
  }

  // 3. Credit Memo
  const cmNum = String(
    creditMemoMeta.cm_number ||
    creditMemoMeta.credit_memo_number ||
    meta.credit_memo_no ||
    ''
  ).trim();
  if (cmNum || statusLower === 'credit_memo_issued') {
    addDoc('credit_memo', 'Credit Memo', cmNum);
  }

  // 4. Verified Supplier Pickup (even if no claim_number was generated yet)
  if (documents.length === 0 && (Boolean(pickup.picked_up_at) || (statusLower === 'picked_up' && Object.keys(pickup).length > 0))) {
    addDoc('supplier_pickup', 'Supplier Pickup', effectiveClaimNum);
  }

  const summaryLabel = documents
    .map((d) => (d.refNumber ? `${d.label} ${d.refNumber}` : d.label))
    .join(', ');

  return {
    isProtected: documents.length > 0,
    documents,
    summaryLabel
  };
}

/**
 * Resolves the single canonical supplier name for a Supplier RTV (`supplier_outbound`) RMA.
 *
 * Rules:
 * - Customer Hub (`customer_inbound`) RMAs always return `null`.
 * - Processed RMAs (Debit Claim / Supplier Replacement / Credit Memo / Verified Pickup):
 *   prefer linkedClaim.supplier_name -> supplier_pickup.supplier_name -> report.supplier_name -> follow_up.supplier_name.
 * - Unprocessed RMAs:
 *   prefer report.supplier_name -> supplier_pickup.supplier_name -> follow_up.supplier_name.
 * - Returns `fallback` (default `'Pending Assignment'`) when only blank/placeholder values exist.
 */
export function resolveCanonicalSupplierName(report, { linkedClaim = null, fallback = 'Pending Assignment' } = {}) {
  if (!report || typeof report !== 'object') return fallback;
  if (report.rma_type && report.rma_type !== 'supplier_outbound') {
    return null;
  }

  const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
    ? meta.supplier_pickup
    : {};
  const followUp = (meta.follow_up && typeof meta.follow_up === 'object')
    ? meta.follow_up
    : {};

  const { isProtected } = getProcessedSupplierDocuments(report, { linkedClaim });

  const candidates = isProtected
    ? [
        pickup.supplier_name,
        linkedClaim?.supplier_name,
        report.supplier_name,
        report.supplierName,
        followUp.supplier_name,
        meta.vendor_name
      ]
    : [
        report.supplier_name,
        report.supplierName,
        pickup.supplier_name,
        followUp.supplier_name,
        meta.vendor_name
      ];

  for (const cand of candidates) {
    if (isValidRealSupplierName(cand)) {
      return String(cand).trim();
    }
  }
  return fallback;
}

/**
 * Synchronizes `supplier_name` across `ai_document_metadata.follow_up` and (when present)
 * `ai_document_metadata.supplier_pickup` so all supplier fields remain strictly aligned
 * with `rma_reports.supplier_name` in a single atomic PATCH.
 */
export function syncSupplierNameAcrossMetadata(existingMeta, nextSupplierName, { createPickupIfMissing = false } = {}) {
  const cleanSupplier = String(nextSupplierName || '').trim();
  const baseMeta = (existingMeta && typeof existingMeta === 'object') ? { ...existingMeta } : {};
  if (!cleanSupplier) return baseMeta;

  const prevFollowUp = (baseMeta.follow_up && typeof baseMeta.follow_up === 'object')
    ? { ...baseMeta.follow_up }
    : {};
  baseMeta.follow_up = {
    ...prevFollowUp,
    supplier_name: cleanSupplier
  };

  if ((baseMeta.supplier_pickup && typeof baseMeta.supplier_pickup === 'object') || createPickupIfMissing) {
    const prevPickup = (baseMeta.supplier_pickup && typeof baseMeta.supplier_pickup === 'object')
      ? { ...baseMeta.supplier_pickup }
      : {};
    baseMeta.supplier_pickup = {
      ...prevPickup,
      supplier_name: cleanSupplier
    };
  }

  return baseMeta;
}
