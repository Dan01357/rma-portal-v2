/**
 * Enterprise Accounting & Logistics Excel (.xlsx) Exporter
 * Formats financial and warehouse records into genuine OOXML (.xlsx) spreadsheets
 * with bold frozen headers, clean column widths, numeric/currency cells, and plain-text IDs/barcodes.
 */
import {
  normalizeWarehouseLocation,
  isTestRecord,
  formatDateYmd,
  formatDateTimeYmdHm,
  formatFourChoiceOutcome,
  formatSaveFileTimestamp,
  stripCreditMemoMetaTag,
  getGpsAddressDisplay,
  getGpsMapUrl,
  summarizeBatchSuppliers,
  isRealSupplierName,
  isMixedSuppliersSummary,
  isBatchManifest,
  isManifestSubItem,
  getReportManifestItems,
  resolveReorderStatus,
  computeItemPiecesAndValue
} from './rmaHelpers.js';
import { getCleanHumanWorkflowStatus } from './followUpWorkflow.js';
import { downloadTableXlsx } from './exportXlsx.js';

function getWorkflowExportFields(r, savedProducts = []) {
  const statusInfo = getCleanHumanWorkflowStatus(r, savedProducts);
  const outcome = formatFourChoiceOutcome(r);
  const reorderInfo = resolveReorderStatus(r);
  const wf = statusInfo.workflow;
  const followUpDay = wf.isClosed
    ? (wf.isAutoDisposed ? 'Expired (>10)' : 'Closed')
    : (wf.followUpEnabled ? `Day ${wf.calendarDay} of 10` : 'Paused / Off');
  const pickedUpDate = wf.step3.dateYmd || (wf.isAutoClosed || wf.isExpiredAfter10Days ? 'Expired (>10 Days)' : '');
  const caseClosedDate = wf.step4.dateYmd || '';
  const { totalPieces } = computeItemPiecesAndValue(r, savedProducts);
  const notReturnedPcs = (!wf.isPickedUp && !wf.isRestocked && !wf.isScrapped && !wf.isClosed)
    ? totalPieces
    : 0;
  const fuMeta = (r?.ai_document_metadata?.follow_up && typeof r.ai_document_metadata.follow_up === 'object')
    ? r.ai_document_metadata.follow_up
    : {};
  const trailFollowUps = Array.isArray(r?.audit_trail)
    ? r.audit_trail.filter((e) => e?.action === 'FOLLOWUP_EMAIL_SENT')
    : [];
  const followUpSentCount = Math.max(0, Number(wf.sentCount ?? fuMeta.sent_count ?? trailFollowUps.length ?? 0) || 0);
  const rawLastAt = fuMeta.last_sent_at || (trailFollowUps.length > 0 ? trailFollowUps[trailFollowUps.length - 1]?.timestamp : '');
  const lastFollowUpSentAt = rawLastAt ? formatDateTimeYmdHm(rawLastAt) : '';

  return {
    cleanStatusLabel: outcome?.shortStatus || statusInfo.label,
    workflowStep: wf.stepSummary,
    followUpDay,
    pickedUpDate,
    caseClosedDate,
    notReturnedPcs,
    followUpSentCount,
    lastFollowUpSentAt,
    reorderStatusLabel: reorderInfo.isReordered ? 'Reordered' : 'Pending',
    reorderPoNumber: reorderInfo.poNumber || '',
    reorderedDateTime: reorderInfo.isReordered && reorderInfo.reorderedAt
      ? formatDateTimeYmdHm(reorderInfo.reorderedAt)
      : ''
  };
}

/**
 * Format timestamp strictly for filenames:
 * "Nov 25, 2026 0832" (Asia/Manila, zero colons) so local files never collide.
 */
export function formatFilenameDateTime(date = new Date()) {
  return formatSaveFileTimestamp(date);
}

export function resolveFilenameWithTimestamp(defaultPrefix, customFilename, isTestMode = false) {
  const ts = formatFilenameDateTime();
  const modePrefix = isTestMode ? 'TEST_' : '';
  if (!customFilename) return `${modePrefix}${defaultPrefix} ${ts}.xlsx`;
  const cleanName = customFilename.replace(/\.(csv|xlsx)$/i, '');
  const hasTestPrefix = /^(TEST_|Sandbox_)/i.test(cleanName);
  return `${hasTestPrefix ? '' : modePrefix}${cleanName} ${ts}.xlsx`;
}

/**
 * Format any date or timestamp strictly to 24-hour military time without colons:
 * YYYY-MM-DD HHMM (e.g. 2026-11-06 0845)
 */
export function formatMilitaryDateTime(val) {
  return formatDateTimeYmdHm(val);
}

/**
 * Format date cleanly as YYYY-MM-DD stripping time parts to prevent overflow in Excel.
 */
export function formatCleanDateOnly(val) {
  return formatDateYmd(val);
}

function extractPhotoLink(r) {
  if (!r) return 'N/A';
  if (r.google_drive_folder_url && r.google_drive_folder_url.startsWith('http')) {
    return r.google_drive_folder_url;
  }
  if (Array.isArray(r.photos) && r.photos.length > 0 && typeof r.photos[0] === 'string') {
    return r.photos[0];
  }
  if (typeof r.photos === 'string' && r.photos.startsWith('http')) {
    return r.photos;
  }
  if (r.photo_url && typeof r.photo_url === 'string' && r.photo_url.startsWith('http')) {
    return r.photo_url;
  }
  return 'N/A';
}

/**
 * Resolve master supplier name with robust fallback to catalog products
 */
export function resolveExportSupplier(r, savedProducts = []) {
  if (!r) return 'Pending Assignment';
  if (Array.isArray(r.items) && r.items.length > 1) {
    const rawParentSup = isRealSupplierName(r.supplier_name) ? r.supplier_name : (isRealSupplierName(r.supplier) ? r.supplier : '');
    return summarizeBatchSuppliers(r.items, rawParentSup);
  }
  const cleanBarcode = String(r.barcode || '').trim();
  const matched = (Array.isArray(savedProducts) && cleanBarcode)
    ? savedProducts.find(p => p.barcode && String(p.barcode).trim() === cleanBarcode)
    : null;

  const rawSup = String(r.supplier_name || r.supplier || '').trim();
  if (isMixedSuppliersSummary(rawSup)) return rawSup;
  if (isRealSupplierName(rawSup)) return rawSup;
  if (matched?.supplier_name && isRealSupplierName(matched.supplier_name)) return matched.supplier_name.trim();
  if (matched?.supplierName && isRealSupplierName(matched.supplierName)) return matched.supplierName.trim();
  if (r.items?.[0]?.supplier_name && isRealSupplierName(r.items[0].supplier_name)) return r.items[0].supplier_name.trim();
  if (r.items?.[0]?.supplier && isRealSupplierName(r.items[0].supplier)) return r.items[0].supplier.trim();
  return 'Pending Assignment';
}

export function expandReportsForLineExport(reports = []) {
  if (!Array.isArray(reports) || reports.length === 0) return [];
  const out = [];
  const topReports = reports.filter((r) => r && !isManifestSubItem(r, reports));
  topReports.forEach((r) => {
    const isBatch = !r.is_unpacked_manifest_item && isBatchManifest(r, reports);
    const lines = isBatch ? getReportManifestItems(r, reports) : [];
    if (isBatch && lines.length > 0) {
      const parentSiFb = !String(r.si_number || '').includes(',') ? (r.si_number || '') : '';
      const parentDrFb = !String(r.dr_number || '').includes(',') ? (r.dr_number || '') : '';
      const parentPoFb = !String(r.po_number || '').includes(',') ? (r.po_number || '') : '';
      lines.forEach((line) => {
        const lineSi = String(line.si_number || '').trim() || parentSiFb;
        const lineDr = String(line.dr_number || '').trim() || parentDrFb;
        const linePo = String(line.po_number || '').trim() || parentPoFb;
        const lineSup = [
          line.supplier_name,
          line.supplierName,
          line.supplier,
          !isMixedSuppliersSummary(r.supplier_name) ? r.supplier_name : ''
        ].find((s) => isRealSupplierName(s)) || 'Pending Assignment';
        out.push({
          ...r,
          ...line,
          is_parent: false,
          is_unpacked_manifest_item: true,
          items: [],
          rma_number: r.rma_number,
          barcode: line.barcode || r.barcode || '',
          code: line.code || line.sku || '',
          sku: line.sku || line.code || '',
          name: line.name || line.productName || line.product_name || r.name || '',
          quantity: Math.max(1, Number(line.quantity ?? line.qty) || 1),
          unit_name: line.unit_name || line.unit || r.unit_name || 'pc',
          price: Number(line.price || 0),
          price_with_vat: Number(line.price_with_vat || line.priceWithVat || 0),
          supplier_name: lineSup,
          si_number: lineSi,
          dr_number: lineDr,
          po_number: linePo,
          invoice_dr_number: lineDr || lineSi || linePo || '',
          batch_lot_number: String(line.batch_lot_number || '').trim() || '',
          expiry_date: line.expiry_date || null,
          reason: line.reason || r.reason || '',
          explanation: line.explanation || r.explanation || '',
          ai_document_metadata: {
            ...((r.ai_document_metadata && typeof r.ai_document_metadata === 'object') ? r.ai_document_metadata : {}),
            ...((line.ai_document_metadata && typeof line.ai_document_metadata === 'object') ? line.ai_document_metadata : {})
          }
        });
      });
      return;
    }
    out.push(r);
  });
  return out;
}

function inferTestMode(records, explicitIsTestMode) {
  if (typeof explicitIsTestMode === 'boolean') return explicitIsTestMode;
  return Array.isArray(records) && records.length > 0 && records.every(r => isTestRecord(r));
}

/**
 * Export RMA Reports to genuine .xlsx
 */
export async function exportRMAReportsToXlsx(reports, filename = null, savedProducts = [], isTestMode = undefined) {
  if (!reports || reports.length === 0) {
    alert('No reports available to export.');
    return;
  }

  const testActive = inferTestMode(reports, isTestMode);

  const columns = [
    { header: 'Serial No.', width: 11, type: 'number' },
    { header: 'RMA Number', width: 20, type: 'text' },
    { header: 'Date Logged (YYYY-MM-DD HH:mm)', width: 25, type: 'text' },
    { header: 'Store / Branch', width: 24, type: 'text' },
    { header: 'Sales Invoice (SI) #', width: 18, type: 'text' },
    { header: 'Delivery Receipt (DR) #', width: 18, type: 'text' },
    { header: 'Original PO #', width: 18, type: 'text' },
    { header: 'Batch / Lot #', width: 16, type: 'text' },
    { header: 'Expiry Date (YYYY-MM-DD)', width: 22, type: 'text' },
    { header: 'Status', width: 28, type: 'text' },
    { header: 'Disposition', width: 26, type: 'text' },
    { header: 'Condition Grade', width: 18, type: 'text' },
    { header: 'Warehouse Location', width: 20, type: 'text' },
    { header: 'Supplier / Vendor', width: 24, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Assigned SKU', width: 16, type: 'text' },
    { header: 'Product Description', width: 38, type: 'text' },
    { header: 'Quantity', width: 11, type: 'number' },
    { header: 'Packaging Unit', width: 14, type: 'text' },
    { header: 'Net Unit Price (PHP)', width: 18, type: 'currency' },
    { header: 'Price w/ VAT (PHP)', width: 18, type: 'currency' },
    { header: 'Total Claim Value (PHP)', width: 20, type: 'currency' },
    { header: 'Reporter Name', width: 20, type: 'text' },
    { header: 'Reported By', width: 20, type: 'text' },
    { header: 'Inspected By', width: 20, type: 'text' },
    { header: 'Defect Reason', width: 28, type: 'text' },
    { header: 'Google Drive Photo Link', width: 36, type: 'text' },
    { header: 'Google Drive Folder', width: 36, type: 'text' },
    { header: 'Notes', width: 32, type: 'text' },
    { header: 'Workflow Step (1-4)', width: 28, type: 'text' },
    { header: 'Follow-Up Day (of 10)', width: 18, type: 'text' },
    { header: 'Pcs Not Returned', width: 18, type: 'number' },
    { header: 'Follow-Up Sent Count', width: 20, type: 'number' },
    { header: 'Last Follow-Up Sent (YYYY-MM-DD HH:mm)', width: 28, type: 'text' },
    { header: 'Reorder Status', width: 16, type: 'text' },
    { header: 'Reorder PO #', width: 18, type: 'text' },
    { header: 'Reordered Date (YYYY-MM-DD HH:mm)', width: 24, type: 'text' },
    { header: 'Picked Up / Handover Date (YYYY-MM-DD)', width: 24, type: 'text' },
    { header: 'Case Closed Date (YYYY-MM-DD)', width: 24, type: 'text' },
    { header: 'GPS Street Address', width: 38, type: 'text' },
    { header: 'GPS Maps URL', width: 36, type: 'text' }
  ];

  const exportLines = expandReportsForLineExport(reports);
  const rows = exportLines.map((r, index) => {
    const qty = Number(r.quantity || 1);
    const unitPrice = Number(r.price_with_vat || r.price || 0);
    const { lineTotal } = computeItemPiecesAndValue(r, savedProducts);
    const totalVal = lineTotal > 0 ? Number(lineTotal.toFixed(2)) : Number((qty * unitPrice).toFixed(2));
    const dateStr = formatMilitaryDateTime(r.created_at);
    const photoLink = extractPhotoLink(r);
    const cleanExpiry = formatCleanDateOnly(r.expiry_date);
    const loc = normalizeWarehouseLocation(r.warehouse_location, r);
    const supplier = resolveExportSupplier(r, savedProducts);
    const wfExport = getWorkflowExportFields(r, savedProducts);
    const outcome = formatFourChoiceOutcome(r);

    return [
      index + 1,
      r.rma_number || '',
      dateStr,
      r.store_branch || '',
      r.si_number || '',
      r.dr_number || r.invoice_dr_number || '',
      r.po_number || '',
      r.batch_lot_number || '',
      cleanExpiry,
      wfExport.cleanStatusLabel,
      outcome.label,
      r.condition_grade || 'Unassessed',
      loc,
      supplier,
      r.barcode || '',
      r.code || r.sku || '',
      r.name || '',
      qty,
      r.unit_name || 'pc',
      Number(Number(r.price || 0).toFixed(2)),
      Number(Number(r.price_with_vat || 0).toFixed(2)),
      totalVal,
      r.reporter_name || '',
      r.reported_by || '',
      r.inspected_by || '',
      r.reason || '',
      photoLink,
      r.google_drive_folder_url || '',
      r.notes || '',
      wfExport.workflowStep,
      wfExport.followUpDay,
      wfExport.notReturnedPcs,
      wfExport.followUpSentCount,
      wfExport.lastFollowUpSentAt,
      wfExport.reorderStatusLabel,
      wfExport.reorderPoNumber,
      wfExport.reorderedDateTime,
      wfExport.pickedUpDate,
      wfExport.caseClosedDate,
      getGpsAddressDisplay(r) || '',
      getGpsMapUrl(r) || ''
    ];
  });

  const actualFilename = resolveFilenameWithTimestamp('Pingcon_RMA_Reports', filename, testActive);
  return await downloadTableXlsx({
    sheetName: testActive ? 'Test RMA Audit Log' : 'RMA Audit Log',
    title: `${testActive ? 'TEST MODE SANDBOX — ' : ''}PINGCON RMA FULL AUDIT LOG REPORT`,
    subtitle: `Generated: ${formatFilenameDateTime()} (Asia/Manila) | Total Records: ${rows.length}`,
    filename: actualFilename,
    columns,
    rows
  });
}

/**
 * Export Customer Inbound RMAs to genuine .xlsx
 */
export async function exportCustomerInboundRMAsToXlsx(reports, filename = null, savedProducts = [], isTestMode = undefined) {
  if (!reports || reports.length === 0) {
    alert('No customer return reports available to export.');
    return;
  }

  const testActive = inferTestMode(reports, isTestMode);

  const columns = [
    { header: 'Serial No.', width: 11, type: 'number' },
    { header: 'RMA Number', width: 20, type: 'text' },
    { header: 'Date Logged (YYYY-MM-DD HH:mm)', width: 25, type: 'text' },
    { header: 'Customer Store / Branch', width: 26, type: 'text' },
    { header: 'Reporter Name', width: 20, type: 'text' },
    { header: 'Reporter Contact', width: 22, type: 'text' },
    { header: 'Sales Invoice (SI) #', width: 18, type: 'text' },
    { header: 'Delivery Receipt (DR) #', width: 18, type: 'text' },
    { header: 'Original PO #', width: 18, type: 'text' },
    { header: 'Account Executive (AE)', width: 22, type: 'text' },
    { header: 'AE Email', width: 26, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Assigned SKU', width: 16, type: 'text' },
    { header: 'Product Description', width: 38, type: 'text' },
    { header: 'Quantity', width: 11, type: 'number' },
    { header: 'Packaging Unit', width: 14, type: 'text' },
    { header: 'Unit Price (PHP)', width: 16, type: 'currency' },
    { header: 'Total Credit Claim (PHP)', width: 20, type: 'currency' },
    { header: 'Lifecycle Stage / Status', width: 28, type: 'text' },
    { header: 'Disposition', width: 26, type: 'text' },
    { header: 'Condition Grade', width: 18, type: 'text' },
    { header: 'Defect Reason', width: 28, type: 'text' },
    { header: 'Credit Memo #', width: 18, type: 'text' },
    { header: 'Google Drive Photo Link', width: 36, type: 'text' },
    { header: 'Google Drive Folder', width: 36, type: 'text' },
    { header: 'Customer Notes', width: 32, type: 'text' },
    { header: 'Workflow Step (1-4)', width: 28, type: 'text' },
    { header: 'Follow-Up Day (of 10)', width: 18, type: 'text' },
    { header: 'Pcs Not Returned', width: 18, type: 'number' },
    { header: 'Follow-Up Sent Count', width: 20, type: 'number' },
    { header: 'Last Follow-Up Sent (YYYY-MM-DD HH:mm)', width: 28, type: 'text' },
    { header: 'Reorder Status', width: 16, type: 'text' },
    { header: 'Reorder PO #', width: 18, type: 'text' },
    { header: 'Reordered Date (YYYY-MM-DD HH:mm)', width: 24, type: 'text' },
    { header: 'Handover Date (YYYY-MM-DD)', width: 24, type: 'text' },
    { header: 'Case Closed Date (YYYY-MM-DD)', width: 24, type: 'text' },
    { header: 'GPS Street Address', width: 38, type: 'text' },
    { header: 'GPS Maps URL', width: 36, type: 'text' }
  ];

  const exportLines = expandReportsForLineExport(reports);
  const rows = exportLines.map((r, index) => {
    const qty = Number(r.quantity || 1);
    const unitPrice = Number(r.price_with_vat || r.price || 0);
    const { lineTotal } = computeItemPiecesAndValue(r, savedProducts);
    const totalVal = lineTotal > 0 ? Number(lineTotal.toFixed(2)) : Number((qty * unitPrice).toFixed(2));
    const dateStr = formatMilitaryDateTime(r.created_at);
    const photoLink = extractPhotoLink(r);
    const wfExport = getWorkflowExportFields(r, savedProducts);
    const outcome = formatFourChoiceOutcome(r);

    return [
      index + 1,
      r.rma_number || '',
      dateStr,
      r.store_branch || '',
      r.reporter_name || '',
      r.reporter_contact || '',
      r.si_number || '',
      r.dr_number || r.invoice_dr_number || '',
      r.po_number || '',
      r.ae_name || '',
      r.ae_email || '',
      r.barcode || '',
      r.code || r.sku || '',
      r.name || '',
      qty,
      r.unit_name || 'pc',
      Number(unitPrice.toFixed(2)),
      totalVal,
      wfExport.cleanStatusLabel,
      outcome.label,
      r.condition_grade || 'Unassessed',
      r.reason || '',
      r.credit_memo_no || r.credit_memo_number || '',
      photoLink,
      r.google_drive_folder_url || '',
      r.notes || '',
      wfExport.workflowStep,
      wfExport.followUpDay,
      wfExport.notReturnedPcs,
      wfExport.followUpSentCount,
      wfExport.lastFollowUpSentAt,
      wfExport.reorderStatusLabel,
      wfExport.reorderPoNumber,
      wfExport.reorderedDateTime,
      wfExport.pickedUpDate,
      wfExport.caseClosedDate,
      getGpsAddressDisplay(r) || '',
      getGpsMapUrl(r) || ''
    ];
  });

  const actualFilename = resolveFilenameWithTimestamp('Pingcon_Customer_Inbound_RMAs', filename, testActive);
  return await downloadTableXlsx({
    sheetName: testActive ? 'Test Customer RMAs' : 'Customer Inbound RMAs',
    title: `${testActive ? 'TEST MODE SANDBOX — ' : ''}CUSTOMER RMA HUB — INBOUND RETURNS REPORT`,
    subtitle: `Generated: ${formatFilenameDateTime()} (Asia/Manila) | Total Inbound RMAs: ${rows.length}`,
    filename: actualFilename,
    columns,
    rows
  });
}

/**
 * Export Supplier Outbound / RTV Debit Claims to genuine .xlsx
 */
export async function exportSupplierOutboundClaimsToXlsx(reports, filename = null, savedProducts = [], isTestMode = undefined) {
  if (!reports || reports.length === 0) {
    alert('No supplier outbound claims available to export.');
    return;
  }

  const testActive = inferTestMode(reports, isTestMode);

  const columns = [
    { header: 'Serial No.', width: 11, type: 'number' },
    { header: 'RMA Number', width: 20, type: 'text' },
    { header: 'Date Logged (YYYY-MM-DD HH:mm)', width: 25, type: 'text' },
    { header: 'Master Supplier / Vendor', width: 26, type: 'text' },
    { header: 'Warehouse Bin / Location', width: 22, type: 'text' },
    { header: 'Batch / Lot #', width: 16, type: 'text' },
    { header: 'Expiry Date (YYYY-MM-DD)', width: 22, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Assigned SKU', width: 16, type: 'text' },
    { header: 'Product Description', width: 38, type: 'text' },
    { header: 'Quantity', width: 11, type: 'number' },
    { header: 'Packaging Unit', width: 14, type: 'text' },
    { header: 'Net Purchase Price (PHP)', width: 20, type: 'currency' },
    { header: 'Total Debit Value (PHP)', width: 20, type: 'currency' },
    { header: 'Condition Grade', width: 18, type: 'text' },
    { header: 'Disposition', width: 26, type: 'text' },
    { header: 'Debit Claim Status', width: 28, type: 'text' },
    { header: 'Inspected By', width: 20, type: 'text' },
    { header: 'Defect Reason / Diagnosis', width: 28, type: 'text' },
    { header: 'Sales Invoice (SI) #', width: 18, type: 'text' },
    { header: 'Delivery Receipt (DR) #', width: 18, type: 'text' },
    { header: 'Original PO #', width: 18, type: 'text' },
    { header: 'Google Drive Photo Link', width: 36, type: 'text' },
    { header: 'Google Drive Folder', width: 36, type: 'text' },
    { header: 'Warehouse Notes', width: 32, type: 'text' },
    { header: 'Workflow Step (1-4)', width: 28, type: 'text' },
    { header: 'Follow-Up Day (of 10)', width: 18, type: 'text' },
    { header: 'Pcs Not Returned', width: 18, type: 'number' },
    { header: 'Follow-Up Sent Count', width: 20, type: 'number' },
    { header: 'Last Follow-Up Sent (YYYY-MM-DD HH:mm)', width: 28, type: 'text' },
    { header: 'Reorder Status', width: 16, type: 'text' },
    { header: 'Reorder PO #', width: 18, type: 'text' },
    { header: 'Reordered Date (YYYY-MM-DD HH:mm)', width: 24, type: 'text' },
    { header: 'Picked Up Date (YYYY-MM-DD)', width: 24, type: 'text' },
    { header: 'Case Closed Date (YYYY-MM-DD)', width: 24, type: 'text' }
  ];

  const exportLines = expandReportsForLineExport(reports);
  const rows = exportLines.map((r, index) => {
    const qty = Number(r.quantity || 1);
    const unitPrice = Number(r.price || r.price_with_vat || 0);
    const { lineTotal } = computeItemPiecesAndValue(r, savedProducts);
    const totalVal = lineTotal > 0 ? Number(lineTotal.toFixed(2)) : Number((qty * unitPrice).toFixed(2));
    const dateStr = formatMilitaryDateTime(r.created_at);
    const photoLink = extractPhotoLink(r);
    const cleanExpiry = formatCleanDateOnly(r.expiry_date);
    const loc = normalizeWarehouseLocation(r.warehouse_location, r);
    const supplier = resolveExportSupplier(r, savedProducts);
    const wfExport = getWorkflowExportFields(r, savedProducts);
    const outcome = formatFourChoiceOutcome(r);

    return [
      index + 1,
      r.rma_number || '',
      dateStr,
      supplier,
      loc,
      r.batch_lot_number || '',
      cleanExpiry,
      r.barcode || '',
      r.code || r.sku || '',
      r.name || '',
      qty,
      r.unit_name || 'pc',
      Number(unitPrice.toFixed(2)),
      totalVal,
      r.condition_grade || 'Unassessed',
      outcome.label,
      wfExport.cleanStatusLabel,
      r.inspected_by || '',
      r.reason || r.explanation || '',
      r.si_number || '',
      r.dr_number || r.invoice_dr_number || '',
      r.po_number || r.supplier_po_no || '',
      photoLink,
      r.google_drive_folder_url || '',
      r.notes || '',
      wfExport.workflowStep,
      wfExport.followUpDay,
      wfExport.notReturnedPcs,
      wfExport.followUpSentCount,
      wfExport.lastFollowUpSentAt,
      wfExport.reorderStatusLabel,
      wfExport.reorderPoNumber,
      wfExport.reorderedDateTime,
      wfExport.pickedUpDate,
      wfExport.caseClosedDate
    ];
  });

  const actualFilename = resolveFilenameWithTimestamp('Pingcon_Supplier_Outbound_Claims', filename, testActive);
  return await downloadTableXlsx({
    sheetName: testActive ? 'Test Supplier RTV' : 'Supplier Outbound Claims',
    title: `${testActive ? 'TEST MODE SANDBOX — ' : ''}SUPPLIER RTV HUB — OUTBOUND VENDOR CLAIMS REPORT`,
    subtitle: `Generated: ${formatFilenameDateTime()} (Asia/Manila) | Total Supplier RTV Claims: ${rows.length}`,
    filename: actualFilename,
    columns,
    rows
  });
}

/**
 * Export Credit Memos to genuine .xlsx
 */
export async function exportCreditMemosToXlsx(memos, filename = null, isTestMode = undefined) {
  if (!memos || memos.length === 0) {
    alert('No credit memos available to export.');
    return;
  }

  const testActive = inferTestMode(memos, isTestMode);

  const columns = [
    { header: 'Serial No.', width: 11, type: 'number' },
    { header: 'Credit Memo Number', width: 20, type: 'text' },
    { header: 'RMA Number', width: 20, type: 'text' },
    { header: 'Pull-Out Slip Ref', width: 18, type: 'text' },
    { header: 'Pull-Out Date (YYYY-MM-DD)', width: 22, type: 'text' },
    { header: 'Date Issued (YYYY-MM-DD HH:mm)', width: 26, type: 'text' },
    { header: 'Supplier / Vendor', width: 24, type: 'text' },
    { header: 'Product Description', width: 38, type: 'text' },
    { header: 'SKU', width: 16, type: 'text' },
    { header: 'Barcode', width: 18, type: 'text' },
    { header: 'Quantity', width: 11, type: 'number' },
    { header: 'Packaging Unit', width: 14, type: 'text' },
    { header: 'Unit Price (PHP)', width: 16, type: 'currency' },
    { header: 'Amount (PHP)', width: 16, type: 'currency' },
    { header: 'Final Credit Amount (PHP)', width: 22, type: 'currency' },
    { header: 'Status', width: 14, type: 'text' },
    { header: 'Issued By', width: 20, type: 'text' },
    { header: 'Account Executive', width: 22, type: 'text' },
    { header: 'AE Email', width: 26, type: 'text' },
    { header: 'Notes', width: 32, type: 'text' }
  ];

  const rows = memos.map((cm, index) => {
    const pullOutDate = formatCleanDateOnly(cm.pull_out_date);
    const dateIssued = formatMilitaryDateTime(cm.created_at);

    return [
      index + 1,
      cm.credit_memo_number || '',
      cm.rma_number || '',
      cm.pull_out_ref || '',
      pullOutDate,
      dateIssued,
      cm.supplier_name || 'Savemore',
      cm.product_name || '',
      cm.sku || '',
      cm.barcode || '',
      Number(cm.quantity || 1),
      cm.unit_name || 'pc',
      Number(Number(cm.unit_price || 0).toFixed(2)),
      Number(Number(cm.amount || 0).toFixed(2)),
      Number(Number(cm.credit_amount || 0).toFixed(2)),
      cm.status || 'issued',
      cm.credit_issued_by || '',
      cm.customer_ae_name || '',
      cm.customer_ae_email || '',
      stripCreditMemoMetaTag(cm.clean_notes ?? cm.notes ?? '')
    ];
  });

  const actualFilename = resolveFilenameWithTimestamp('Pingcon_Credit_Memos_Export', filename, testActive);
  return await downloadTableXlsx({
    sheetName: testActive ? 'Test Credit Memos' : 'Credit Memos',
    title: `${testActive ? 'TEST MODE SANDBOX — ' : ''}PINGCON FINANCE CREDIT MEMOS REPORT`,
    subtitle: `Generated: ${formatFilenameDateTime()} (Asia/Manila) | Total Credit Memos: ${rows.length}`,
    filename: actualFilename,
    columns,
    rows
  });
}

// Backwards-compatible aliases (all output genuine .xlsx)
export const exportRMAReportsToCSV = exportRMAReportsToXlsx;
export const exportCustomerInboundRMAsToCSV = exportCustomerInboundRMAsToXlsx;
export const exportSupplierOutboundClaimsToCSV = exportSupplierOutboundClaimsToXlsx;
export const exportCreditMemosToCSV = exportCreditMemosToXlsx;
