/**
 * Dedicated Excel (.xlsx) Report Generators for All 4 Separated RMA Ledgers:
 *  1. Supplier Debit Claims Report (.xlsx)
 *  2. Supplier Replacements Report (.xlsx)
 *  3. Customer Credit Memos Report (.xlsx)
 *  4. Customer Replacements Report (.xlsx)
 *
 * Zero-dependency OOXML builders compatible with both Browser downloads and Vercel/Node email attachments.
 */
import { buildTableXlsxBytes, downloadTableXlsx } from './exportXlsx.js';
import { formatDateYmd, formatDateTimeYmdHm, formatSaveFileTimestamp, getCreditMemoRmaNumbers } from './rmaHelpers.js';
import {
  formatLedgerStatusLabel,
  formatDeductionSiDisplay
} from './ledgerHelpers.js';

function joinLinkedRmas(row) {
  if (Array.isArray(row?.linked_rmas) && row.linked_rmas.length > 0) {
    return Array.from(new Set(row.linked_rmas.map((x) => String(x || '').trim()).filter(Boolean))).join(', ');
  }
  if (Array.isArray(row?.consolidated_rma_numbers) && row.consolidated_rma_numbers.length > 0) {
    return Array.from(new Set(row.consolidated_rma_numbers.map((x) => String(x || '').trim()).filter(Boolean))).join(', ');
  }
  if (Array.isArray(row?.items) && row.items.length > 0) {
    const rmas = row.items.map((it) => String(it?.rma_number || it?.rmaNumber || '').trim()).filter(Boolean);
    if (rmas.length > 0) return Array.from(new Set(rmas)).join(', ');
  }
  const cmRmas = getCreditMemoRmaNumbers(row || {});
  if (cmRmas.length > 0) return cmRmas.join(', ');
  return String(row?.rma_number || '').trim();
}

function resolveCustomerBranchLabel(m = {}) {
  if (m.customer_branch) return String(m.customer_branch).trim();
  if (m.ai_document_metadata?.customer_pickup?.destination_name) {
    return String(m.ai_document_metadata.customer_pickup.destination_name).trim();
  }
  if (m.store_branch) return String(m.store_branch).trim();
  if (m.customer_name) return String(m.customer_name).trim();
  if (m.notes && typeof m.notes === 'string') {
    try {
      const parsed = JSON.parse(m.notes);
      if (parsed && typeof parsed === 'object') {
        const cand = parsed.customer_branch || parsed.store_branch || parsed.customer_name;
        if (cand) return String(cand).trim();
      }
    } catch {}
  }
  return String(m.supplier_name || m.party_name || 'Wholesale Customer').trim();
}

export const LEDGER_REPORT_DEFINITIONS = {
  supplier_debit_claims: {
    id: 'supplier_debit_claims',
    profileId: 'ledger_supplier_debit_claims',
    label: 'Supplier Debit Claims Report',
    shortLabel: 'Supplier Debit Claims',
    reportCode: 'SUP-DEBIT',
    sheetName: 'Supplier Debit Claims',
    filePrefix: 'Supplier_Debit_Claims_Report',
    columns: [
      { header: 'Claim #', width: 24, type: 'text' },
      { header: 'Date & Time (PHT)', width: 18, type: 'text' },
      { header: 'Supplier', width: 28, type: 'text' },
      { header: 'Linked RMAs', width: 30, type: 'text' },
      { header: 'Total Pieces', width: 14, type: 'number' },
      { header: 'Claim Amount', width: 18, type: 'currency' },
      { header: 'Status', width: 14, type: 'text' },
      { header: 'Deduction SI #(s)', width: 26, type: 'text' },
      { header: 'Prepared By', width: 22, type: 'text' }
    ]
  },
  supplier_replacements: {
    id: 'supplier_replacements',
    profileId: 'ledger_supplier_replacements',
    label: 'Supplier Replacements Report',
    shortLabel: 'Supplier Replacements',
    reportCode: 'SUP-REPL',
    sheetName: 'Supplier Replacements',
    filePrefix: 'Supplier_Replacements_Report',
    columns: [
      { header: 'Ref #', width: 24, type: 'text' },
      { header: 'Date', width: 14, type: 'text' },
      { header: 'Supplier', width: 28, type: 'text' },
      { header: 'Linked RMAs', width: 30, type: 'text' },
      { header: 'Qty', width: 10, type: 'number' },
      { header: 'Value', width: 18, type: 'currency' },
      { header: 'Status', width: 14, type: 'text' },
      { header: 'Replacement DR/SI #(s)', width: 26, type: 'text' },
      { header: 'Prepared By', width: 22, type: 'text' }
    ]
  },
  customer_credit_memos: {
    id: 'customer_credit_memos',
    profileId: 'ledger_customer_credit_memos',
    label: 'Customer Credit Memos Report',
    shortLabel: 'Customer Credit Memos',
    reportCode: 'CUST-CM',
    sheetName: 'Customer Credit Memos',
    filePrefix: 'Customer_Credit_Memos_Report',
    columns: [
      { header: 'CM #', width: 24, type: 'text' },
      { header: 'Date', width: 14, type: 'text' },
      { header: 'Customer/Branch', width: 28, type: 'text' },
      { header: 'Linked RMAs', width: 30, type: 'text' },
      { header: 'Qty', width: 10, type: 'number' },
      { header: 'Credit Amount', width: 18, type: 'currency' },
      { header: 'Status', width: 14, type: 'text' },
      { header: 'Deduction SI #(s)', width: 26, type: 'text' },
      { header: 'Finance Head / Issued By', width: 24, type: 'text' }
    ]
  },
  customer_replacements: {
    id: 'customer_replacements',
    profileId: 'ledger_customer_replacements',
    label: 'Customer Replacements Report',
    shortLabel: 'Customer Replacements',
    reportCode: 'CUST-REPL',
    sheetName: 'Customer Replacements',
    filePrefix: 'Customer_Replacements_Report',
    columns: [
      { header: 'Ref #', width: 24, type: 'text' },
      { header: 'Date', width: 14, type: 'text' },
      { header: 'Customer/Branch', width: 28, type: 'text' },
      { header: 'Linked RMAs', width: 30, type: 'text' },
      { header: 'Qty', width: 10, type: 'number' },
      { header: 'Value', width: 18, type: 'currency' },
      { header: 'Status', width: 14, type: 'text' },
      { header: 'Handover Ref', width: 26, type: 'text' },
      { header: 'Processed By', width: 22, type: 'text' }
    ]
  }
};

function mapRowsForLedger(ledgerType, records = []) {
  const list = Array.isArray(records) ? records : [];
  if (ledgerType === 'supplier_debit_claims') {
    return list.map((c) => [
      String(c.claim_number || c.claimNumber || '').trim(),
      formatDateTimeYmdHm(c.created_at || c.createdAt) || '',
      String(c.supplier_name || c.supplierName || 'Unknown Supplier').trim(),
      joinLinkedRmas(c),
      Number(c.total_quantity ?? c.totalQuantity ?? c.quantity ?? 0),
      Number(Number(c.total_claim_amount ?? c.totalClaimAmount ?? c.amount ?? 0).toFixed(2)),
      formatLedgerStatusLabel(c.status),
      formatDeductionSiDisplay(c.deduction_si_numbers),
      String(c.generated_by || c.generatedBy || c.prepared_by || 'Staff').trim()
    ]);
  }
  if (ledgerType === 'supplier_replacements') {
    return list.map((r) => [
      String(r.ref_number || r.claim_number || r.rma_number || '').trim(),
      formatDateYmd(r.created_at || r.date) || '',
      String(r.supplier_name || r.party_name || 'Unknown Supplier').trim(),
      joinLinkedRmas(r),
      Number(r.total_quantity ?? r.quantity ?? 0),
      Number(Number(r.total_value ?? r.value ?? r.amount ?? 0).toFixed(2)),
      formatLedgerStatusLabel(r.status),
      formatDeductionSiDisplay(r.deduction_si_numbers || r.replacement_dr_si),
      String(r.prepared_by || r.processed_by || r.generated_by || 'Staff').trim()
    ]);
  }
  if (ledgerType === 'customer_credit_memos') {
    return list.map((m) => [
      String(m.credit_memo_number || '').trim(),
      formatDateYmd(m.credit_issued_at || m.created_at) || '',
      resolveCustomerBranchLabel(m),
      joinLinkedRmas(m),
      Number(m.quantity ?? 0),
      Number(Number(m.credit_amount ?? m.amount ?? 0).toFixed(2)),
      formatLedgerStatusLabel(m.status),
      formatDeductionSiDisplay(m.deduction_si_numbers),
      String(m.credit_issued_by || m.finance_head || 'Analiza B. Benoza').trim()
    ]);
  }
  // customer_replacements
  return list.map((r) => [
    String(r.ref_number || r.claim_number || r.rma_number || '').trim(),
    formatDateYmd(r.created_at || r.date) || '',
    resolveCustomerBranchLabel(r),
    joinLinkedRmas(r),
    Number(r.total_quantity ?? r.quantity ?? 0),
    Number(Number(r.total_value ?? r.value ?? r.amount ?? 0).toFixed(2)),
    formatLedgerStatusLabel(r.status),
    formatDeductionSiDisplay(r.deduction_si_numbers || r.handover_ref || r.pull_out_ref),
    String(r.processed_by || r.prepared_by || r.generated_by || 'Staff').trim()
  ]);
}

export function buildLedgerReportXlsx({
  ledgerType,
  records = [],
  isTestMode = false,
  generatedAt = new Date()
} = {}) {
  const def = LEDGER_REPORT_DEFINITIONS[ledgerType];
  if (!def) {
    throw new Error(`Unsupported ledgerType: ${ledgerType}`);
  }
  const rows = mapRowsForLedger(ledgerType, records);
  const saveTs = formatSaveFileTimestamp(generatedAt);
  const prefix = isTestMode ? 'TEST MODE SANDBOX — ' : '';
  const sheetName = isTestMode ? `Test ${def.sheetName}`.slice(0, 31) : def.sheetName;
  const title = `${prefix}PINGCON ${def.label.toUpperCase()}`;
  const subtitle = `Generated: ${saveTs} | Total Records: ${rows.length} | Scope: ${isTestMode ? 'Test Mode Sandbox' : 'Live Operations'}`;
  const filename = `${isTestMode ? 'Sandbox_' : ''}${def.filePrefix} ${saveTs}.xlsx`;

  const bytes = buildTableXlsxBytes({
    sheetName,
    title,
    subtitle,
    columns: def.columns,
    rows
  });

  return {
    bytes,
    filename,
    sheetName,
    title,
    subtitle,
    columns: def.columns,
    rows,
    definition: def
  };
}

export function buildSupplierDebitClaimsXlsxBytes(records = [], opts = {}) {
  return buildLedgerReportXlsx({ ledgerType: 'supplier_debit_claims', records, ...opts });
}

export function buildSupplierReplacementsXlsxBytes(records = [], opts = {}) {
  return buildLedgerReportXlsx({ ledgerType: 'supplier_replacements', records, ...opts });
}

export function buildCustomerCreditMemosXlsxBytes(records = [], opts = {}) {
  return buildLedgerReportXlsx({ ledgerType: 'customer_credit_memos', records, ...opts });
}

export function buildCustomerReplacementsXlsxBytes(records = [], opts = {}) {
  return buildLedgerReportXlsx({ ledgerType: 'customer_replacements', records, ...opts });
}

export async function downloadLedgerReportXlsx({
  ledgerType,
  records = [],
  isTestMode = false
} = {}) {
  const def = LEDGER_REPORT_DEFINITIONS[ledgerType];
  if (!def) throw new Error(`Unsupported ledgerType: ${ledgerType}`);
  const rows = mapRowsForLedger(ledgerType, records);
  const saveTs = formatSaveFileTimestamp(new Date());
  const prefix = isTestMode ? 'TEST MODE SANDBOX — ' : '';
  return await downloadTableXlsx({
    sheetName: isTestMode ? `Test ${def.sheetName}`.slice(0, 31) : def.sheetName,
    title: `${prefix}PINGCON ${def.label.toUpperCase()}`,
    subtitle: `Generated: ${saveTs} | Total Records: ${rows.length} | Scope: ${isTestMode ? 'Test Mode Sandbox' : 'Live Operations'}`,
    filename: `${isTestMode ? 'Sandbox_' : ''}${def.filePrefix} ${saveTs}.xlsx`,
    columns: def.columns,
    rows
  });
}
