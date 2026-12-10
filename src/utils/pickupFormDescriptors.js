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
 * Pure 3-column signature boxes builder for both Customer Hub and Supplier RTV forms.
 * - Customer Hub: Finance Head (editable, default Analiza B. Benoza), Account Executive (clean blank when unassigned, no "N/A"),
 *   and Received & Acknowledged (clean blank above signature line, no "(Customer Signature)").
 */
export function buildPickupFormSignatureBoxes({
  isCustomerStream = false,
  preparedBy = '',
  preparedDateTime = '',
  customerSigners = {}
} = {}) {
  const rawAe = String(customerSigners?.accountExecutive || '').trim();
  const cleanAe = rawAe && rawAe.toLowerCase() !== 'n/a' ? rawAe : '';

  if (isCustomerStream) {
    return [
      {
        title: 'FINANCE HEAD',
        name: String(customerSigners?.financeHead || 'Analiza B. Benoza').trim() || 'Analiza B. Benoza',
        footer: 'Finance Head Approval',
        subFooter: '',
        preparedDateTime: preparedDateTime || ''
      },
      {
        title: 'ACCOUNT EXECUTIVE',
        name: cleanAe,
        footer: 'Customer Coordination',
        subFooter: '',
        preparedDateTime: ''
      },
      {
        title: 'RECEIVED & ACKNOWLEDGED',
        name: '',
        footer: 'Signature Over Printed Name & Date',
        subFooter: 'Customer Authorized Rep',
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
