/**
 * 3-Tab Audit Matrix (.xlsx) Exporter — `Result`, `Self`, `Second Party`
 *   - Tab 1 (`Result`): Live Excel subtraction formulas `=Self!<col><row>-'Second Party'!<col><row>`
 *   - Tab 2 (`Self`): Warehouse / RMA Portal recorded quantities (Oct 1, 2026 to current date/time)
 *   - Tab 3 (`Second Party`): Recorded external/supplier quantities (from `second_party_audit_counts`, default 0)
 *   - Zero frozen panes, zero merged cells, strict Live vs Test isolation
 */
import {
  computeItemPiecesAndValue,
  formatDateTimeYmdHm,
  formatFourChoiceOutcome,
  formatSaveFileTimestamp,
  getCleanSku,
  getReportManifestItems,
  isBatchManifest,
  isManifestSubItem,
  isMixedSuppliersSummary,
  isRealSupplierName,
  isTestRecord,
  isTrashedRecord
} from './rmaHelpers.js';
import { DEFAULT_MATRIX_START_DATE, toManilaDateKey } from './exportMatrixXlsx.js';
import { buildMultiSheetWorkbookBytes, buildTableStylesXml, colToLetter, escapeXml } from './exportXlsx.js';

function normalizeSupKey(val) {
  return String(val || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function buildAuditKey(rmaNumber, skuOrBarcode, lineIdx = 0) {
  return `${String(rmaNumber || '').trim().toUpperCase()}::${String(skuOrBarcode || `LINE_${lineIdx + 1}`).trim().toUpperCase()}`;
}

export function buildRmaAuditMatrixDataset({
  reports = [],
  catalogProducts = [],
  startDate = DEFAULT_MATRIX_START_DATE,
  endDate = '',
  stream = 'overall',
  isTestMode = false,
  supplierKeyFilter = '',
  secondPartyCounts = {}
} = {}) {
  const todayManila = toManilaDateKey(new Date());
  const safeStart = /^\d{4}-\d{2}-\d{2}$/.test(String(startDate || '').trim())
    ? String(startDate).trim()
    : DEFAULT_MATRIX_START_DATE;
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(endDate || '').trim())
    ? String(endDate).trim()
    : todayManila;
  const normalizedSupFilter = normalizeSupKey(supplierKeyFilter);
  const spMap = {};
  if (Array.isArray(secondPartyCounts)) {
    secondPartyCounts.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return;
      [entry.key, entry.rmaNumber, entry.sku, entry.barcode]
        .map((k) => String(k || '').trim().toUpperCase())
        .filter(Boolean)
        .forEach((k) => { spMap[k] = entry; });
    });
  } else if (secondPartyCounts && typeof secondPartyCounts === 'object') {
    Object.entries(secondPartyCounts).forEach(([k, v]) => {
      if (v && typeof v === 'object') spMap[String(k || '').trim().toUpperCase()] = v;
    });
  }

  const topReports = (Array.isArray(reports) ? reports : []).filter((r) => {
    if (!r || isTrashedRecord(r)) return false;
    if (Boolean(isTestMode) !== isTestRecord(r)) return false;
    if (stream !== 'overall') {
      const rStream = r.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
      if (rStream !== stream) return false;
    }
    if (isManifestSubItem(r, reports)) return false;
    const ymd = toManilaDateKey(r.created_at || r.updated_at);
    return Boolean(ymd && ymd >= safeStart && ymd <= safeEnd);
  });

  const rows = [];
  topReports.forEach((report) => {
    const lines = isBatchManifest(report, reports) ? getReportManifestItems(report, reports) : [report];
    const effectiveLines = lines.length > 0 ? lines : [report];
    const rmaNumber = report.rma_number || report.rmaNumber || String(report.id || '');
    const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
      ? report.ai_document_metadata
      : {};
    const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};

    effectiveLines.forEach((line, lIdx) => {
      const { totalPieces } = computeItemPiecesAndValue(line, catalogProducts);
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
        !isMixedSuppliersSummary(report.supplier_name) ? report.supplier_name : '',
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

      const selfReturnedPcs = totalPieces;
      const selfPickedUpPcs = isPickedUp ? totalPieces : 0;
      const selfNotReturnedPcs = (!isPickedUp && !isRestocked && !isScrapped) ? totalPieces : 0;

      const cleanSku = getCleanSku(line.code || line.sku || report.code || report.sku || matchedCatalog?.code || matchedCatalog?.sku, bc);
      const desc = line.name || line.product_name || line.productName || report.name || matchedCatalog?.name || (bc ? `Barcode ${bc}` : 'Returned Item');
      const auditKey = buildAuditKey(rmaNumber, cleanSku || bc, lIdx);
      const spEntry =
        spMap[auditKey] ||
        spMap[String(rmaNumber || '').toUpperCase()] ||
        (cleanSku ? spMap[String(cleanSku).toUpperCase()] : null) ||
        (bc ? spMap[String(bc).toUpperCase()] : null) ||
        {};

      const spReturnedPcs = Math.max(0, Number(spEntry.returnedPcs ?? spEntry.returned_pcs ?? spEntry.pcsReturned ?? 0) || 0);
      const spPickedUpPcs = Math.max(0, Number(spEntry.pickedUpPcs ?? spEntry.picked_up_pcs ?? spEntry.pcsPickedUp ?? 0) || 0);
      const hasExplicitNotReturned = spEntry.notReturnedPcs !== undefined || spEntry.not_returned_pcs !== undefined || spEntry.pcsNotReturned !== undefined;
      const spNotReturnedPcs = hasExplicitNotReturned
        ? Math.max(0, Number(spEntry.notReturnedPcs ?? spEntry.not_returned_pcs ?? spEntry.pcsNotReturned ?? 0) || 0)
        : Math.max(0, spReturnedPcs - spPickedUpPcs);

      rows.push({
        serialNo: 0,
        auditKey,
        rmaNumber,
        reportedAt: formatDateTimeYmdHm(report.created_at || report.updated_at),
        supplierName: supplierName ? String(supplierName).trim() : 'Pending Assignment',
        sku: cleanSku,
        barcode: bc,
        description: desc,
        selfReturnedPcs,
        selfPickedUpPcs,
        selfNotReturnedPcs,
        spReturnedPcs,
        spPickedUpPcs,
        spNotReturnedPcs,
        diffReturnedPcs: selfReturnedPcs - spReturnedPcs,
        diffPickedUpPcs: selfPickedUpPcs - spPickedUpPcs,
        diffNotReturnedPcs: selfNotReturnedPcs - spNotReturnedPcs,
        _sortTs: new Date(report.created_at || report.updated_at || 0).getTime() || 0
      });
    });
  });

  rows.sort((a, b) => a._sortTs - b._sortTs || a.rmaNumber.localeCompare(b.rmaNumber));
  rows.forEach((r, idx) => {
    r.serialNo = idx + 1;
  });

  return {
    startDate: safeStart,
    endDate: safeEnd,
    lineCount: rows.length,
    selfTotals: {
      returned: rows.reduce((s, r) => s + r.selfReturnedPcs, 0),
      pickedUp: rows.reduce((s, r) => s + r.selfPickedUpPcs, 0),
      notReturned: rows.reduce((s, r) => s + r.selfNotReturnedPcs, 0)
    },
    secondPartyTotals: {
      returned: rows.reduce((s, r) => s + r.spReturnedPcs, 0),
      pickedUp: rows.reduce((s, r) => s + r.spPickedUpPcs, 0),
      notReturned: rows.reduce((s, r) => s + r.spNotReturnedPcs, 0)
    },
    resultTotals: {
      returned: rows.reduce((s, r) => s + r.diffReturnedPcs, 0),
      pickedUp: rows.reduce((s, r) => s + r.diffPickedUpPcs, 0),
      notReturned: rows.reduce((s, r) => s + r.diffNotReturnedPcs, 0)
    },
    rows
  };
}

function buildAuditSheetXml({ title, subtitle, columns, rows, firstDataRow = 4, tabMode = 'self', totals }) {
  const lastColIdx = columns.length - 1;
  const sheetRows = [];

  sheetRows.push(`<row r="1" ht="24" customHeight="1"><c r="A1" s="8" t="inlineStr"><is><t xml:space="preserve">${escapeXml(title)}</t></is></c></row>`);
  const subCells = [`<c r="A2" s="9" t="inlineStr"><is><t xml:space="preserve">${escapeXml(subtitle)}</t></is></c>`];
  for (let c = 1; c <= lastColIdx; c++) subCells.push(`<c r="${colToLetter(c)}2" s="9"/>`);
  sheetRows.push(`<row r="2" ht="18" customHeight="1">${subCells.join('')}</row>`);

  const hdrCells = columns.map((col, idx) => `<c r="${colToLetter(idx)}3" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(col.header)}</t></is></c>`);
  sheetRows.push(`<row r="3" ht="24" customHeight="1">${hdrCells.join('')}</row>`);

  rows.forEach((rowObj, rIdx) => {
    const rowNum = firstDataRow + rIdx;
    const isAlt = rIdx % 2 === 1;
    const cells = columns.map((col, cIdx) => {
      const L = colToLetter(cIdx);
      const ref = `${L}${rowNum}`;
      if (col.formulaCol && tabMode === 'result') {
        const formula = `Self!${L}${rowNum}-'Second Party'!${L}${rowNum}`;
        const cached = Number(rowObj[col.key]) || 0;
        return `<c r="${ref}" s="${isAlt ? 5 : 4}"><f>${escapeXml(formula)}</f><v>${cached}</v></c>`;
      }
      if (col.type === 'number') {
        const num = Number(rowObj[col.key]) || 0;
        return `<c r="${ref}" s="${isAlt ? 5 : 4}"><v>${num}</v></c>`;
      }
      return `<c r="${ref}" s="${isAlt ? 3 : 2}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(rowObj[col.key] ?? '')}</t></is></c>`;
    });
    sheetRows.push(`<row r="${rowNum}" ht="19" customHeight="1">${cells.join('')}</row>`);
  });

  const footerRowNum = firstDataRow + rows.length;
  const lastDataRow = Math.max(firstDataRow, footerRowNum - 1);
  const footerCells = columns.map((col, cIdx) => {
    const L = colToLetter(cIdx);
    const ref = `${L}${footerRowNum}`;
    if (cIdx === 0) return `<c r="${ref}" s="1" t="inlineStr"><is><t>TOTAL</t></is></c>`;
    if (col.sumFooter) {
      const formula = rows.length > 0 ? `SUM(${L}${firstDataRow}:${L}${lastDataRow})` : '0';
      const cached = Number(totals[col.totalKey]) || 0;
      return `<c r="${ref}" s="4"><f>${formula}</f><v>${cached}</v></c>`;
    }
    return `<c r="${ref}" s="2"/>`;
  });
  sheetRows.push(`<row r="${footerRowNum}" ht="22" customHeight="1">${footerCells.join('')}</row>`);

  const colsXml = `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="19"/>${colsXml}<sheetData>${sheetRows.join('')}</sheetData></worksheet>`;
}

export function buildRmaAuditMatrixXlsxBytes(options = {}) {
  const dataset = buildRmaAuditMatrixDataset(options);
  const isSupplierView = Boolean(options.supplierKeyFilter);
  const titlePrefix = options.isTestMode ? 'TEST MODE SANDBOX — ' : '';
  const reportCode = isSupplierView ? 'RMASTATUS-AUDITMATRIX' : 'RMA-AUDITMATRIX';
  const genTime = formatDateTimeYmdHm(new Date());

  const makeColumns = (mode) => [
    { key: 'serialNo', header: 'Serial No.', width: 11, type: 'number' },
    { key: 'rmaNumber', header: 'RMA Number', width: 24, type: 'text' },
    { key: 'reportedAt', header: 'Date Reported (YYYY-MM-DD HH:mm)', width: 24, type: 'text' },
    { key: 'supplierName', header: 'Supplier Name', width: 26, type: 'text' },
    { key: 'sku', header: 'SKU', width: 16, type: 'text' },
    { key: 'barcode', header: 'Barcode', width: 18, type: 'text' },
    { key: 'description', header: 'Product Description', width: 36, type: 'text' },
    {
      key: mode === 'result' ? 'diffReturnedPcs' : mode === 'self' ? 'selfReturnedPcs' : 'spReturnedPcs',
      header: mode === 'result' ? 'Variance Returned (Self - 2nd Party)' : 'Qty Returned (Pcs)',
      width: 24,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'returned'
    },
    {
      key: mode === 'result' ? 'diffPickedUpPcs' : mode === 'self' ? 'selfPickedUpPcs' : 'spPickedUpPcs',
      header: mode === 'result' ? 'Variance Picked Up (Self - 2nd Party)' : 'Picked Up (Pcs)',
      width: 24,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'pickedUp'
    },
    {
      key: mode === 'result' ? 'diffNotReturnedPcs' : mode === 'self' ? 'selfNotReturnedPcs' : 'spNotReturnedPcs',
      header: mode === 'result' ? 'Variance Not Returned (Self - 2nd Party)' : 'Pcs Not Returned',
      width: 24,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'notReturned'
    }
  ];

  const sheet1Xml = buildAuditSheetXml({
    title: `${titlePrefix}${reportCode} — TAB 1: RESULT (SELF - SECOND PARTY)`,
    subtitle: `Period: ${dataset.startDate} to ${dataset.endDate} | Generated (PHT): ${genTime} | Formula: Tab 1 (Result) = Tab 2 (Self) - Tab 3 (Second Party)`,
    columns: makeColumns('result'),
    rows: dataset.rows,
    tabMode: 'result',
    totals: dataset.resultTotals
  });

  const sheet2Xml = buildAuditSheetXml({
    title: `${titlePrefix}${reportCode} — TAB 2: SELF (WAREHOUSE RECORDS)`,
    subtitle: `Period: ${dataset.startDate} to ${dataset.endDate} | Generated (PHT): ${genTime} | Total Returned: ${dataset.selfTotals.returned} pcs | Not Returned: ${dataset.selfTotals.notReturned} pcs`,
    columns: makeColumns('self'),
    rows: dataset.rows,
    tabMode: 'self',
    totals: dataset.selfTotals
  });

  const sheet3Xml = buildAuditSheetXml({
    title: `${titlePrefix}${reportCode} — TAB 3: SECOND PARTY (COUNTERPARTY COUNTS)`,
    subtitle: `Period: ${dataset.startDate} to ${dataset.endDate} | Generated (PHT): ${genTime} | Recorded 2nd Party Returned: ${dataset.secondPartyTotals.returned} pcs`,
    columns: makeColumns('second_party'),
    rows: dataset.rows,
    tabMode: 'second_party',
    totals: dataset.secondPartyTotals
  });

  const bytes = buildMultiSheetWorkbookBytes({
    sheets: [
      { name: 'Result', sheetXml: sheet1Xml },
      { name: 'Self', sheetXml: sheet2Xml },
      { name: 'Second Party', sheetXml: sheet3Xml }
    ],
    stylesXml: buildTableStylesXml()
  });

  return { bytes, dataset };
}

export function downloadRmaAuditMatrixXlsx(options = {}) {
  const { bytes, dataset } = buildRmaAuditMatrixXlsxBytes(options);
  const prefix = options.isTestMode ? 'TEST_' : '';
  const code = options.supplierKeyFilter ? 'RMASTATUS-AUDITMATRIX' : 'RMA-AUDITMATRIX';
  const ts = formatSaveFileTimestamp(new Date());
  const filename = `${prefix}${code}_${dataset.startDate}_to_${dataset.endDate} ${ts}.xlsx`;

  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, dataset };
}
