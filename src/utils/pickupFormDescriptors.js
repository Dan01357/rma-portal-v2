import { formatFourChoiceOutcome } from './rmaHelpers.js';

/**
 * Pure descriptor resolver for Customer Hub & Supplier RTV Dual-Copy Letter Forms.
 * Supports explicit `forceStream` ('supplier' | 'customer') so Supplier Debit Claims
 * never fall back to the Customer Credit Memo template even when fallback items omit `rma_type`.
 */
export function resolvePickupFormDescriptor({
  primaryReport = {},
  forceStream = null,
  claimNumberOverride = ''
} = {}) {
  const meta = primaryReport?.ai_document_metadata || {};
  const pickup = meta.supplier_pickup || {};
  const outcome = formatFourChoiceOutcome(primaryReport || {});
  const rmaNumber = primaryReport?.rma_number || primaryReport?.rmaNumber || primaryReport?.id || 'N/A';

  const normalizedForceStream = String(forceStream || '').trim().toLowerCase();
  const isCustomerStream = normalizedForceStream === 'customer'
    ? true
    : normalizedForceStream === 'supplier'
      ? false
      : primaryReport?.rma_type !== 'supplier_outbound';

  const dispositionCode = String(pickup.disposition || meta.simple_rtv_disposition || primaryReport?.disposition || '').toLowerCase();
  const claimNumber = claimNumberOverride || outcome.claimNumber || pickup.claim_number || '';
  const isReplacementForm =
    dispositionCode === 'supplier_exchange' ||
    dispositionCode === 'customer_exchange' ||
    dispositionCode === 'replacement' ||
    String(claimNumber || '').toUpperCase().startsWith('REP-') ||
    outcome.choiceKey === 'replacement';

  const formHeaderTitle = isCustomerStream
    ? (isReplacementForm
      ? 'CUSTOMER REPLACEMENT & HANDOVER VALIDATION FORM'
      : 'CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM')
    : (isReplacementForm
      ? 'SUPPLIER REPLACEMENT / EXCHANGE & PICKUP FORM'
      : 'SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM');

  const claimPurposeLabel = isCustomerStream
    ? (isReplacementForm
      ? '1-to-1 Replacement / Good Stock Exchange with Customer'
      : 'Customer Return Accepted for Credit Memo / Account Deduction')
    : (isReplacementForm
      ? 'Return to Supplier for Replacement / Exchange'
      : 'Return to Supplier for Debit Claim / AP Deduction');

  const refLineLabel = isCustomerStream
    ? (isReplacementForm ? `Replacement Ref #: ${claimNumber || rmaNumber}` : `Credit Memo #: ${claimNumber || rmaNumber}`)
    : (isReplacementForm ? `Replacement Ref #: ${claimNumber || rmaNumber}` : `Credit Memo #: ${claimNumber || rmaNumber}`);

  return {
    isCustomerStream,
    isReplacementForm,
    claimNumber,
    rmaNumber,
    formHeaderTitle,
    claimPurposeLabel,
    refLineLabel,
    outcome
  };
}

/**
 * Shared Driver / Representative Valid PH Gov't ID formatter used by both
 * `SupplierPickupFormModal.jsx` (browser print) and `pickupFormPdf.js` (emailed vector PDF)
 * so both always render identical text (e.g. `Driver's License (LTO): ___________________`).
 */
export function formatDriverIdDisplay(driverIdType = '', driverLicense = '') {
  const idType = String(driverIdType || '').trim();
  const license = String(driverLicense || '').trim();
  if (license) {
    return idType ? `${idType}: ${license}` : license;
  }
  return idType ? `${idType}: ___________________` : '__________________________';
}

/**
 * Shared 50% cut-line banner label for dual-copy US Letter sheets.
 */
export function getCutLineLabel(isCustomerStream = false) {
  return isCustomerStream
    ? 'CUT HERE (50%) — SEPARATE COMPANY & CUSTOMER COPIES'
    : 'CUT HERE (50%) — SEPARATE COMPANY & SUPPLIER COPIES';
}

/**
 * Pure 3-column signature boxes builder for both Customer Hub and Supplier RTV forms.
 * - Customer Hub:
 *   1. FINANCE HEAD — Settings-managed read-only signatory (`customerSigners.financeHead`)
 *   2. WAREHOUSE HEAD — Settings-managed read-only signatory (`customerSigners.warehouseHead`)
 *   3. CUSTOMER / STORE REPRESENTATIVE — blank line for physical signature
 *   (Strictly separate from `preparedBy`, which appears in the `PROCESSED BY` cell of the Customer meta box.)
 * - Supplier RTV:
 *   1. PREPARED BY (LOGISTICS / WAREHOUSE) — `preparedBy` (processing staff)
 *   2. SUPPLIER DRIVER'S SIGNATURE
 *   3. RELEASING STAFF'S SIGNATURE
 */
export function buildPickupFormSignatureBoxes({
  isCustomerStream = false,
  preparedBy = '',
  preparedDateTime = '',
  customerSigners = {}
} = {}) {
  if (isCustomerStream) {
    return [
      {
        title: 'FINANCE HEAD',
        name: String(customerSigners?.financeHead ?? '').trim(),
        footer: 'Finance Head Approval',
        subFooter: '',
        preparedDateTime: preparedDateTime || ''
      },
      {
        title: 'WAREHOUSE HEAD',
        name: String(customerSigners?.warehouseHead ?? '').trim(),
        footer: 'Warehouse Head Approval',
        subFooter: '',
        preparedDateTime: ''
      },
      {
        title: 'CUSTOMER / STORE REPRESENTATIVE',
        name: '',
        footer: 'Received & Acknowledged',
        subFooter: 'Signature Over Printed Name & Date',
        preparedDateTime: ''
      }
    ];
  }

  return [
    {
      title: 'PREPARED BY (LOGISTICS / WAREHOUSE)',
      name: preparedBy,
      footer: 'Printed Name & Date',
      subFooter: '',
      preparedDateTime: preparedDateTime || ''
    },
    {
      title: "SUPPLIER DRIVER'S SIGNATURE",
      name: '',
      footer: 'Signature Over Printed Name & Date',
      subFooter: '',
      preparedDateTime: ''
    },
    {
      title: "RELEASING STAFF'S SIGNATURE",
      name: '',
      footer: 'Verified & Released (Sign & Date)',
      subFooter: '',
      preparedDateTime: ''
    }
  ];
}
