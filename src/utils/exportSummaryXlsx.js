/**
 * Daily RMA Summary (.xlsx) Exporter — Current Day 00:00 to 23:59 (Asia/Manila)
 * Supports internal `RMA-SUMMARY` and per-supplier `RMASTATUS-SUMMARY` with:
 *   - Zero frozen panes
 *   - Zero merged cells
 *   - Live Excel =SUM(...) totals footer row
 */
import {
  computeItemPiecesAndValue,
  formatDateTimeYmdHm,
  formatFourChoiceOutcome,
  formatSaveFileTimestamp,
  generateExcelReportRefNumber,
  getCleanSku,
  isRealSupplierName,
  isTestRecord,
  isTrashedRecord
} from './rmaHelpers.js';
import { toManilaDateKey } from './exportMatrixXlsx.js';
import { buildMultiSheetWorkbookBytes, buildTableStylesXml, colToLetter, escapeXml, downloadXlsxBytes } from './exportXlsx.js';

function normalizeSupKey(val) {
  return String(val || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function resolveLineFollowUp(report, line) {
  const fu = report?.ai_document_metadata?.follow_up || {};
  const lineFu = line?.ai_document_metadata?.follow_up || {};
  const trail = Array.isArray(report?.audit_trail)
    ? report.audit_trail.filter((e) => e?.action === 'FOLLOWUP_EMAIL_SENT')
    : [];
  const count = Math.max(0, Number(lineFu.sent_count ?? fu.sent_count ?? trail.length ?? 0) || 0);
  const lastRaw = lineFu.last_sent_at || fu.last_sent_at || (trail.length > 0 ? trail[trail.length - 1]?.timestamp : '');
  return {
    sentCount: count,
    lastSentAt: lastRaw ? formatDateTimeYmdHm(lastRaw) : ''
  };
}

export function buildRmaDailySummaryDataset({
  reports = [],
  catalogProducts = [],
  targetDate = '',
  dateYmd = '',
  stream = 'overall',
  isTestMode = false,
  supplierKeyFilter = ''
} = {}) {
  const rawDate = String(targetDate || dateYmd || '').trim();
  const targetYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : toManilaDateKey(new Date());
  const normalizedSupFilter = normalizeSupKey(supplierKeyFilter);

  const topReports = (Array.isArray(reports) ? reports : []).filter((r) => {
    if (!r || isTrashedRecord(r)) return false;
    if (Boolean(isTestMode) !== isTestRecord(r)) return false;
    if (stream !== 'overall') {
      const rStream = r.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
      if (rStream !== stream) return false;
    }

    const createdYmd = toManilaDateKey(r.created_at);
    const updatedYmd = toManilaDateKey(r.updated_at);
    const pickupYmd = toManilaDateKey(r.ai_document_metadata?.supplier_pickup?.picked_up_at);
    return createdYmd === targetYmd || updatedYmd === targetYmd || pickupYmd === targetYmd;
  });

  const rows = [];
  topReports.forEach((report) => {
    const effectiveLines = [report];
    const rmaNumber = report.rma_number || report.rmaNumber || String(report.id || '');
    const hubLabel = report.rma_type === 'supplier_outbound' ? 'Supplier RTV' : 'Customer Hub';
    const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
      ? report.ai_document_metadata
      : {};
    const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};

    effectiveLines.forEach((line) => {
      const {
        totalPieces,
        unitPriceNonVat,
        unitPriceWithVat,
        totalNonVat,
        totalWithVat
      } = computeItemPiecesAndValue(line, catalogProducts);
      if (totalPieces <= 0) return;

      const bc = String(line.barcode || report.barcode || '').trim();
      const candCode = String(line.code || line.sku || report.code || report.sku || '').trim();
      const matchedCatalog = Array.isArray(catalogProducts)
        ? catalogProducts.find((p) => (bc && String(p.barcode || '').trim() === bc) || (candCode && (String(p.code || '').trim() === candCode || String(p.sku || '').trim() === candCode)))
        : null;

      const supplierName = [
        line.supplier_name,
        line.supplierName,
        pickup.supplier_name,
        report.supplier_name,
        report.supplier,
        matchedCatalog?.supplier_name,
        matchedCatalog?.supplierName
      ].find((c) => isRealSupplierName(c)) || 'Pending Assignment';

      if (normalizedSupFilter && normalizeSupKey(supplierName) !== normalizedSupFilter) {
        return;
      }

      const lineWithParentMeta = {
        ...report,
        ...line,
        ai_document_metadata: {
          ...meta,
          ...(pickup && Object.keys(pickup).length > 0 ? { supplier_pickup: pickup } : {}),
          ...((line.ai_document_metadata && typeof line.ai_document_metadata === 'object') ? line.ai_document_metadata : {})
        }
      };
      const outcome = formatFourChoiceOutcome(lineWithParentMeta);
      const lineMeta = lineWithParentMeta.ai_document_metadata || {};
      const wfRes = String(lineMeta.workflow_resolution || '').toLowerCase().trim();
      const statusLower = String(line.status || report.status || '').toLowerCase().trim();
      const isRestocked = outcome.choiceKey === 'restock' || wfRes === 'restocked' || statusLower === 'restocked';
      const isScrapped = outcome.choiceKey === 'scrap' || wfRes === 'scrapped_no_reorder' || statusLower === 'scrapped' || statusLower === 'disposed';
      const isPickedUp = outcome.isPickedUp;

      const pickedUpPcs = isPickedUp ? totalPieces : 0;
      const notReturnedPcs = (!isPickedUp && !isRestocked && !isScrapped) ? totalPieces : 0;
      const fu = resolveLineFollowUp(report, line, supplierName);
      const cleanSku = getCleanSku(line.code || line.sku || report.code || report.sku || matchedCatalog?.code || matchedCatalog?.sku, bc);
      const desc = line.name || line.product_name || line.productName || report.name || matchedCatalog?.name || (bc ? `Barcode ${bc}` : 'Returned Item');

      const lineSiNumber = String(line.si_number || '').trim() || (!String(report.si_number || '').includes(',') ? String(report.si_number || '').trim() : '');
      const lineDrNumber = String(line.dr_number || '').trim() || (!String(report.dr_number || '').includes(',') ? String(report.dr_number || '').trim() : '');
      const lineOriginalPo = String(line.po_number || '').trim() || (!String(report.po_number || '').includes(',') ? String(report.po_number || '').trim() : '');

      rows.push({
        serialNo: 0,
        rmaNumber,
        reportedAt: formatDateTimeYmdHm(report.created_at || report.updated_at),
        hubLabel,
        supplierName: supplierName ? String(supplierName).trim() : 'Pending Assignment',
        sku: cleanSku,
        barcode: bc,
        description: desc,
        siNumber: lineSiNumber,
        drNumber: lineDrNumber,
        originalPoNumber: lineOriginalPo,
        qtyReturnedPcs: totalPieces,
        pickedUpPcs,
        notReturnedPcs,
        statusLabel: outcome.hasDecision ? outcome.label : 'Pending Decision',
        followUpSentCount: fu.sentCount,
        lastFollowUpSentAt: fu.lastSentAt,
        unitPriceNonVat: Number(unitPriceNonVat.toFixed(2)),
        unitPriceWithVat: Number(unitPriceWithVat.toFixed(2)),
        totalNonVat: Number(totalNonVat.toFixed(2)),
        totalValue: Number(totalWithVat.toFixed(2))
      });
    });
  });

  rows.forEach((r, idx) => {
    r.serialNo = idx + 1;
  });

  return {
    targetDate: targetYmd,
    windowDisplay: `${targetYmd} 00:00 to ${targetYmd} 23:59`,
    lineCount: rows.length,
    totalReturnedPcs: rows.reduce((s, r) => s + r.qtyReturnedPcs, 0),
    totalPickedUpPcs: rows.reduce((s, r) => s + r.pickedUpPcs, 0),
    totalNotReturnedPcs: rows.reduce((s, r) => s + r.notReturnedPcs, 0),
    totalNonVat: Number(rows.reduce((s, r) => s + (Number(r.totalNonVat) || 0), 0).toFixed(2)),
    totalValue: Number(rows.reduce((s, r) => s + r.totalValue, 0).toFixed(2)),
    rows
  };
}

export function buildRmaDailySummaryXlsxBytes(options = {}) {
  const dataset = buildRmaDailySummaryDataset(options);
  const isSupplierView = Boolean(options.supplierKeyFilter);
  const titlePrefix = options.isTestMode ? 'TEST MODE SANDBOX — ' : '';
  const reportCode = isSupplierView ? 'RMASTATUS-SUMMARY' : 'RMA-SUMMARY';
  const resolvedRefNumber = String(options.reportRefNumber || '').trim() || generateExcelReportRefNumber({
    reportCode,
    isTestMode: Boolean(options.isTestMode)
  });
  const title = `${titlePrefix}${reportCode} DAILY REPORT [${resolvedRefNumber}] (${dataset.targetDate})`;
  const subtitle = `Report Ref #: ${resolvedRefNumber} | Window: ${dataset.windowDisplay} | Lines: ${dataset.lineCount} | Returned: ${dataset.totalReturnedPcs} pcs | Picked Up: ${dataset.totalPickedUpPcs} pcs | Not Returned: ${dataset.totalNotReturnedPcs} pcs | Total Value: PHP ${dataset.totalValue.toFixed(2)}`;

  const columns = [
    { key: 'serialNo', header: 'Serial No.', width: 11, type: 'number' },
    { key: 'rmaNumber', header: 'RMA Number', width: 24, type: 'text' },
    { key: 'reportedAt', header: 'Date Reported (YYYY-MM-DD HH:mm)', width: 25, type: 'text' },
    { key: 'hubLabel', header: 'Source / Hub', width: 15, type: 'text' },
    { key: 'supplierName', header: 'Supplier Name', width: 26, type: 'text' },
    { key: 'sku', header: 'SKU', width: 16, type: 'text' },
    { key: 'barcode', header: 'Barcode', width: 18, type: 'text' },
    { key: 'description', header: 'Product Description', width: 38, type: 'text' },
    { key: 'siNumber', header: 'SI #', width: 16, type: 'text' },
    { key: 'drNumber', header: 'DR #', width: 16, type: 'text' },
    { key: 'originalPoNumber', header: 'Original PO #', width: 18, type: 'text' },
    { key: 'qtyReturnedPcs', header: 'Qty Returned (Pcs)', width: 18, type: 'number', sumFooter: true },
    { key: 'pickedUpPcs', header: 'Picked Up (Pcs)', width: 16, type: 'number', sumFooter: true },
    { key: 'notReturnedPcs', header: 'Pcs Not Returned', width: 18, type: 'number', sumFooter: true },
    { key: 'statusLabel', header: 'Status / Workflow Outcome', width: 28, type: 'text' },
    { key: 'followUpSentCount', header: 'Follow-Up Sent Count', width: 20, type: 'number' },
    { key: 'lastFollowUpSentAt', header: 'Last Follow-Up Sent (YYYY-MM-DD HH:mm)', width: 28, type: 'text' },
    { key: 'unitPriceNonVat', header: 'Unit Price (Non-VAT, PHP)', width: 22, type: 'currency' },
    { key: 'unitPriceWithVat', header: 'Unit Price (w/ 12% VAT, PHP)', width: 24, type: 'currency' },
    { key: 'totalNonVat', header: 'Total Price (Non-VAT, PHP)', width: 24, type: 'currency', sumFooter: true },
    { key: 'totalValue', header: 'Total Price (w/ 12% VAT, PHP)', width: 26, type: 'currency', sumFooter: true }
  ];

  const sheetRows = [];
  const lastColIdx = columns.length - 1;
  sheetRows.push(`<row r="1" ht="24" customHeight="1"><c r="A1" s="8" t="inlineStr"><is><t xml:space="preserve">${escapeXml(title)}</t></is></c></row>`);
  const subCells = [`<c r="A2" s="9" t="inlineStr"><is><t xml:space="preserve">${escapeXml(subtitle)}</t></is></c>`];
  for (let c = 1; c <= lastColIdx; c++) subCells.push(`<c r="${colToLetter(c)}2" s="9"/>`);
  sheetRows.push(`<row r="2" ht="18" customHeight="1">${subCells.join('')}</row>`);

  const headerCells = columns.map((col, idx) => `<c r="${colToLetter(idx)}3" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(col.header)}</t></is></c>`);
  sheetRows.push(`<row r="3" ht="24" customHeight="1">${headerCells.join('')}</row>`);

  const firstDataRow = 4;
  dataset.rows.forEach((rowObj, rIdx) => {
    const rowNum = firstDataRow + rIdx;
    const isAlt = rIdx % 2 === 1;
    const cells = columns.map((col, cIdx) => {
      const ref = `${colToLetter(cIdx)}${rowNum}`;
      const val = rowObj[col.key];
      if (col.type === 'number' || col.type === 'currency') {
        const num = Number(val);
        const sIdx = col.type === 'currency' ? (isAlt ? 7 : 6) : (isAlt ? 5 : 4);
        return `<c r="${ref}" s="${sIdx}"><v>${Number.isFinite(num) ? num : 0}</v></c>`;
      }
      return `<c r="${ref}" s="${isAlt ? 3 : 2}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(val ?? '')}</t></is></c>`;
    });
    sheetRows.push(`<row r="${rowNum}" ht="19" customHeight="1">${cells.join('')}</row>`);
  });

  const footerRowNum = firstDataRow + dataset.rows.length;
  const lastDataRow = Math.max(firstDataRow, footerRowNum - 1);
  const footerCells = columns.map((col, cIdx) => {
    const L = colToLetter(cIdx);
    const ref = `${L}${footerRowNum}`;
    if (cIdx === 0) return `<c r="${ref}" s="1" t="inlineStr"><is><t>TOTAL</t></is></c>`;
    if (col.sumFooter) {
      const formula = dataset.rows.length > 0 ? `SUM(${L}${firstDataRow}:${L}${lastDataRow})` : '0';
      const cached = col.key === 'qtyReturnedPcs'
        ? dataset.totalReturnedPcs
        : col.key === 'pickedUpPcs'
          ? dataset.totalPickedUpPcs
          : col.key === 'notReturnedPcs'
            ? dataset.totalNotReturnedPcs
            : col.key === 'totalNonVat'
              ? dataset.totalNonVat
              : dataset.totalValue;
      const sIdx = col.type === 'currency' ? 6 : 4;
      return `<c r="${ref}" s="${sIdx}"><f>${formula}</f><v>${cached}</v></c>`;
    }
    return `<c r="${ref}" s="2"/>`;
  });
  sheetRows.push(`<row r="${footerRowNum}" ht="22" customHeight="1">${footerCells.join('')}</row>`);

  const colsXml = `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>`;
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="19"/>${colsXml}<sheetData>${sheetRows.join('')}</sheetData></worksheet>`;

  const bytes = buildMultiSheetWorkbookBytes({
    sheets: [{ name: reportCode, sheetXml }],
    stylesXml: buildTableStylesXml()
  });

  return { bytes, dataset, reportRefNumber: resolvedRefNumber };
}

export async function downloadRmaDailySummaryXlsx(options = {}) {
  const { bytes, dataset, reportRefNumber } = buildRmaDailySummaryXlsxBytes(options);
  const ts = formatSaveFileTimestamp(new Date());
  const filename = `${reportRefNumber}_${dataset.targetDate} ${ts}.xlsx`;

  await downloadXlsxBytes(bytes, filename);
  return { filename, dataset, reportRefNumber };
}
