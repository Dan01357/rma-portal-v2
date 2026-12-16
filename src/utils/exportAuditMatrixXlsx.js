/**
 * 3-Tab Audit Matrix (.xlsx) Exporter — `Result`, `Self`, `Second Party`
 *   - Tab 1 (`Result`): Live Excel subtraction formulas `=Self!<col><row>-'Second Party'!<col><row>`
 *   - Tab 2 (`Self`): Warehouse / RMA Portal recorded quantities (Oct 1, 2026 to current date/time)
 *   - Tab 3 (`Second Party`): Recorded external/supplier quantities (from `second_party_audit_counts`, default 0)
 *   - Strict Quantity Equation: H (Returned) = I (Picked Up) + J (Not Returned) + K (Manually Scrapped) + L (Restocked)
 *   - Auto-labeled intake scrap stays in J (Not Returned) until explicitly scrapped by an Admin.
 *   - Row 3: Wrapped Formula & Positive/Negative Sign Guide directly above Row 4 Column Headers (Row 5+ Data).
 *   - Zero frozen panes, zero merged cells, strict Live vs Test isolation
 */
import {
  computeItemPiecesAndValue,
  formatDateTimeYmdHm,
  formatFourChoiceOutcome,
  formatSaveFileTimestamp,
  generateExcelReportRefNumber,
  getCleanSku,
  isManuallyScrappedRecord,
  isRealSupplierName,
  isTestRecord,
  isTrashedRecord
} from './rmaHelpers.js';
import { DEFAULT_MATRIX_START_DATE, toManilaDateKey } from './exportMatrixXlsx.js';
import { buildMultiSheetWorkbookBytes, buildTableStylesXml, colToLetter, escapeXml, downloadXlsxBytes } from './exportXlsx.js';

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

  // Index consolidated pickup metadata by RMA # so sibling RMAs in a consolidated pickup inherit driver/claim details
  const consolidatedPickupByRma = new Map();
  (Array.isArray(reports) ? reports : []).forEach((r) => {
    if (!r || isTrashedRecord(r)) return;
    if (Boolean(isTestMode) !== isTestRecord(r)) return;
    const p = r.ai_document_metadata?.supplier_pickup;
    if (p && typeof p === 'object' && Array.isArray(p.consolidated_rma_numbers)) {
      p.consolidated_rma_numbers.forEach((rmaNum) => {
        const clean = String(rmaNum || '').trim();
        if (clean && !consolidatedPickupByRma.has(clean)) {
          consolidatedPickupByRma.set(clean, {
            pickup: p,
            simpleDisp: r.ai_document_metadata?.simple_rtv_disposition,
            simpleLabel: r.ai_document_metadata?.simple_rtv_label,
            updatedAt: r.ai_document_metadata?.simple_rtv_updated_at
          });
        }
      });
    }
  });

  const topReports = (Array.isArray(reports) ? reports : []).filter((r) => {
    if (!r || isTrashedRecord(r)) return false;
    if (Boolean(isTestMode) !== isTestRecord(r)) return false;
    if (stream !== 'overall') {
      const rStream = r.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
      if (rStream !== stream) return false;
    }
    const ymd = toManilaDateKey(r.created_at || r.updated_at);
    return Boolean(ymd && ymd >= safeStart && ymd <= safeEnd);
  });

  const rows = [];
  topReports.forEach((report) => {
    const effectiveLines = [report];
    const rmaNumber = report.rma_number || report.rmaNumber || String(report.id || '');
    const meta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
      ? report.ai_document_metadata
      : {};
    const batchFallback = consolidatedPickupByRma.get(String(rmaNumber).trim()) || null;
    const supplierPickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
      ? meta.supplier_pickup
      : (batchFallback?.pickup || {});
    const customerPickup = (meta.customer_pickup && typeof meta.customer_pickup === 'object')
      ? meta.customer_pickup
      : {};
    const pickup = Object.keys(supplierPickup).length > 0 ? supplierPickup : customerPickup;

    effectiveLines.forEach((line, lIdx) => {
      const {
        totalPieces,
        unitPriceNonVat,
        unitPriceWithVat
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
        supplierPickup.supplier_name,
        report.supplier_name,
        report.supplier
      ].find((c) => isRealSupplierName(c)) || 'Pending Assignment';

      if (normalizedSupFilter && normalizeSupKey(supplierName) !== normalizedSupFilter) {
        return;
      }

      const lineWithParentMeta = {
        ...report,
        ...line,
        ai_document_metadata: {
          ...(batchFallback?.simpleDisp ? {
            simple_rtv_disposition: batchFallback.simpleDisp,
            simple_rtv_label: batchFallback.simpleLabel,
            simple_rtv_updated_at: batchFallback.updatedAt
          } : {}),
          ...meta,
          ...(supplierPickup && Object.keys(supplierPickup).length > 0 ? { supplier_pickup: supplierPickup } : {}),
          ...((line.ai_document_metadata && typeof line.ai_document_metadata === 'object') ? line.ai_document_metadata : {})
        }
      };
      const outcome = formatFourChoiceOutcome(lineWithParentMeta);
      const lineMeta = lineWithParentMeta.ai_document_metadata || {};
      const wfRes = String(lineMeta.workflow_resolution || '').toLowerCase().trim();
      const statusLower = String(line.status || report.status || '').toLowerCase().trim();

      const isPickedUp = outcome.isPickedUp;
      // Strict Manual Scrap rule: raw intake `disposition` text NEVER counts as scrapped
      const isManuallyScrapped = isManuallyScrappedRecord(lineWithParentMeta);
      const isRestocked = outcome.choiceKey === 'restock' || wfRes === 'restocked' || statusLower === 'restocked';

      // Mutually exclusive allocation guaranteeing: H = I + J + K + L
      const selfReturnedPcs = totalPieces;
      const selfPickedUpPcs = isPickedUp ? totalPieces : 0;
      const selfManuallyScrappedPcs = (!isPickedUp && isManuallyScrapped) ? totalPieces : 0;
      const selfRestockedPcs = (!isPickedUp && !isManuallyScrapped && isRestocked) ? totalPieces : 0;
      const selfNotReturnedPcs = (!isPickedUp && !isManuallyScrapped && !isRestocked) ? totalPieces : 0;

      // Driver pickup details (aligned with exportMatrixXlsx.js)
      const pickedUpAtRaw = supplierPickup.picked_up_at || customerPickup.picked_up_at || customerPickup.received_at || customerPickup.dispatched_at || '';
      const pickupDateTime = (isPickedUp || Boolean(customerPickup.dispatched_at)) && pickedUpAtRaw ? formatDateTimeYmdHm(pickedUpAtRaw) : '';
      const driverName = String(pickup.driver_name || '').trim();
      const driverIdStr = [pickup.driver_id_type, pickup.driver_license_no].filter(Boolean).join(': ');
      const truckPlate = String(pickup.truck_plate || '').trim();
      const driverAndPlate = [driverName, driverIdStr ? `[${driverIdStr}]` : '', truckPlate ? `(${truckPlate})` : ''].filter(Boolean).join(' ');
      const claimOrMemoNo = outcome.claimNumber || supplierPickup.claim_number || report.credit_memo_no || report.credit_memo_number || customerPickup.pickup_batch_id || '';
      const pickupNotes = String(pickup.notes || pickup.remarks || '').trim();
      const pickupRefAndNotes = [claimOrMemoNo, customerPickup.destination_name ? `Dest: ${customerPickup.destination_name}` : '', pickupNotes].filter(Boolean).join(' — ');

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
      const spManuallyScrappedPcs = Math.max(0, Number(spEntry.manuallyScrappedPcs ?? spEntry.manually_scrapped_pcs ?? spEntry.scrappedPcs ?? spEntry.scrapped_pcs ?? 0) || 0);
      const spRestockedPcs = Math.max(0, Number(spEntry.restockedPcs ?? spEntry.restocked_pcs ?? 0) || 0);
      const hasExplicitNotReturned = spEntry.notReturnedPcs !== undefined || spEntry.not_returned_pcs !== undefined || spEntry.pcsNotReturned !== undefined;
      const spNotReturnedPcs = hasExplicitNotReturned
        ? Math.max(0, Number(spEntry.notReturnedPcs ?? spEntry.not_returned_pcs ?? spEntry.pcsNotReturned ?? 0) || 0)
        : Math.max(0, spReturnedPcs - spPickedUpPcs - spManuallyScrappedPcs - spRestockedPcs);

      const selfTotalNonVat = Number((selfReturnedPcs * unitPriceNonVat).toFixed(2));
      const selfTotalWithVat = Number((selfReturnedPcs * unitPriceWithVat).toFixed(2));
      const spTotalNonVat = Number((spReturnedPcs * unitPriceNonVat).toFixed(2));
      const spTotalWithVat = Number((spReturnedPcs * unitPriceWithVat).toFixed(2));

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
        selfManuallyScrappedPcs,
        selfRestockedPcs,
        spReturnedPcs,
        spPickedUpPcs,
        spNotReturnedPcs,
        spManuallyScrappedPcs,
        spRestockedPcs,
        diffReturnedPcs: selfReturnedPcs - spReturnedPcs,
        diffPickedUpPcs: selfPickedUpPcs - spPickedUpPcs,
        diffNotReturnedPcs: selfNotReturnedPcs - spNotReturnedPcs,
        diffManuallyScrappedPcs: selfManuallyScrappedPcs - spManuallyScrappedPcs,
        diffRestockedPcs: selfRestockedPcs - spRestockedPcs,
        pickedUpByDriver: isPickedUp ? 'Yes' : 'No',
        pickupDateTime,
        driverAndPlate,
        pickupRefAndNotes,
        unitPriceNonVat: Number(unitPriceNonVat.toFixed(2)),
        unitPriceWithVat: Number(unitPriceWithVat.toFixed(2)),
        selfTotalNonVat,
        selfTotalWithVat,
        spTotalNonVat,
        spTotalWithVat,
        diffTotalNonVat: Number((selfTotalNonVat - spTotalNonVat).toFixed(2)),
        diffTotalWithVat: Number((selfTotalWithVat - spTotalWithVat).toFixed(2)),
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
      notReturned: rows.reduce((s, r) => s + r.selfNotReturnedPcs, 0),
      manuallyScrapped: rows.reduce((s, r) => s + r.selfManuallyScrappedPcs, 0),
      restocked: rows.reduce((s, r) => s + r.selfRestockedPcs, 0),
      totalNonVat: Number(rows.reduce((s, r) => s + (r.selfTotalNonVat || 0), 0).toFixed(2)),
      totalWithVat: Number(rows.reduce((s, r) => s + (r.selfTotalWithVat || 0), 0).toFixed(2))
    },
    secondPartyTotals: {
      returned: rows.reduce((s, r) => s + r.spReturnedPcs, 0),
      pickedUp: rows.reduce((s, r) => s + r.spPickedUpPcs, 0),
      notReturned: rows.reduce((s, r) => s + r.spNotReturnedPcs, 0),
      manuallyScrapped: rows.reduce((s, r) => s + r.spManuallyScrappedPcs, 0),
      restocked: rows.reduce((s, r) => s + r.spRestockedPcs, 0),
      totalNonVat: Number(rows.reduce((s, r) => s + (r.spTotalNonVat || 0), 0).toFixed(2)),
      totalWithVat: Number(rows.reduce((s, r) => s + (r.spTotalWithVat || 0), 0).toFixed(2))
    },
    resultTotals: {
      returned: rows.reduce((s, r) => s + r.diffReturnedPcs, 0),
      pickedUp: rows.reduce((s, r) => s + r.diffPickedUpPcs, 0),
      notReturned: rows.reduce((s, r) => s + r.diffNotReturnedPcs, 0),
      manuallyScrapped: rows.reduce((s, r) => s + r.diffManuallyScrappedPcs, 0),
      restocked: rows.reduce((s, r) => s + r.diffRestockedPcs, 0),
      totalNonVat: Number(rows.reduce((s, r) => s + (r.diffTotalNonVat || 0), 0).toFixed(2)),
      totalWithVat: Number(rows.reduce((s, r) => s + (r.diffTotalWithVat || 0), 0).toFixed(2))
    },
    rows
  };
}

function buildAuditSheetXml({ title, subtitle, columns, rows, firstDataRow = 5, tabMode = 'self', totals }) {
  const lastColIdx = columns.length - 1;
  const sheetRows = [];

  // Row 1: Title
  sheetRows.push(`<row r="1" ht="24" customHeight="1"><c r="A1" s="8" t="inlineStr"><is><t xml:space="preserve">${escapeXml(title)}</t></is></c></row>`);

  // Row 2: Metadata Subtitle
  const subCells = [`<c r="A2" s="9" t="inlineStr"><is><t xml:space="preserve">${escapeXml(subtitle)}</t></is></c>`];
  for (let c = 1; c <= lastColIdx; c++) subCells.push(`<c r="${colToLetter(c)}2" s="9"/>`);
  sheetRows.push(`<row r="2" ht="18" customHeight="1">${subCells.join('')}</row>`);

  // Row 3: Formula & Positive/Negative Sign Guide directly above Column Headers (Row 4)
  const guideCells = columns.map((col, idx) => {
    const ref = `${colToLetter(idx)}3`;
    const styleIdx = idx === 0 ? 11 : 10;
    const text = col.guideText || '';
    if (!text) return `<c r="${ref}" s="${styleIdx}"/>`;
    return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
  });
  sheetRows.push(`<row r="3" ht="62" customHeight="1">${guideCells.join('')}</row>`);

  // Row 4: Bold Navy Column Headers
  const hdrCells = columns.map((col, idx) => `<c r="${colToLetter(idx)}4" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(col.header)}</t></is></c>`);
  sheetRows.push(`<row r="4" ht="28" customHeight="1">${hdrCells.join('')}</row>`);

  // Row 5+: Data Rows
  rows.forEach((rowObj, rIdx) => {
    const rowNum = firstDataRow + rIdx;
    const isAlt = rIdx % 2 === 1;
    const cells = columns.map((col, cIdx) => {
      const L = colToLetter(cIdx);
      const ref = `${L}${rowNum}`;
      if (col.formulaCol && tabMode === 'result') {
        const formula = `Self!${L}${rowNum}-'Second Party'!${L}${rowNum}`;
        const cached = Number(rowObj[col.key]) || 0;
        const sIdx = col.type === 'currency' ? (isAlt ? 7 : 6) : (isAlt ? 5 : 4);
        return `<c r="${ref}" s="${sIdx}"><f>${escapeXml(formula)}</f><v>${cached}</v></c>`;
      }
      if (col.type === 'number' || col.type === 'currency') {
        const num = Number(rowObj[col.key]) || 0;
        const sIdx = col.type === 'currency' ? (isAlt ? 7 : 6) : (isAlt ? 5 : 4);
        return `<c r="${ref}" s="${sIdx}"><v>${num}</v></c>`;
      }
      return `<c r="${ref}" s="${isAlt ? 3 : 2}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(rowObj[col.key] ?? '')}</t></is></c>`;
    });
    sheetRows.push(`<row r="${rowNum}" ht="19" customHeight="1">${cells.join('')}</row>`);
  });

  // TOTAL Footer Row
  const footerRowNum = firstDataRow + rows.length;
  const lastDataRow = Math.max(firstDataRow, footerRowNum - 1);
  const footerCells = columns.map((col, cIdx) => {
    const L = colToLetter(cIdx);
    const ref = `${L}${footerRowNum}`;
    if (cIdx === 0) return `<c r="${ref}" s="1" t="inlineStr"><is><t>TOTAL</t></is></c>`;
    if (col.sumFooter) {
      const formula = rows.length > 0 ? `SUM(${L}${firstDataRow}:${L}${lastDataRow})` : '0';
      const cached = Number(totals[col.totalKey]) || 0;
      const sIdx = col.type === 'currency' ? 6 : 4;
      return `<c r="${ref}" s="${sIdx}"><f>${formula}</f><v>${cached}</v></c>`;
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
  const resolvedRefNumber = String(options.reportRefNumber || '').trim() || generateExcelReportRefNumber({
    reportCode,
    isTestMode: Boolean(options.isTestMode)
  });
  const genTime = formatDateTimeYmdHm(new Date());

  const makeColumns = (mode) => [
    {
      key: 'serialNo',
      header: 'Serial No.',
      width: 13,
      type: 'number',
      guideText: 'FORMULA & SIGN GUIDE'
    },
    { key: 'rmaNumber', header: 'RMA Number', width: 24, type: 'text' },
    { key: 'reportedAt', header: 'Date Reported (YYYY-MM-DD HH:mm)', width: 24, type: 'text' },
    { key: 'supplierName', header: 'Supplier Name', width: 26, type: 'text' },
    { key: 'sku', header: 'SKU', width: 16, type: 'text' },
    { key: 'barcode', header: 'Barcode', width: 18, type: 'text' },
    {
      key: 'description',
      header: 'Product Description',
      width: 36,
      type: 'text',
      guideText: mode === 'result'
        ? 'Tab 1 (Result) = Tab 2 (Self) - Tab 3 (Second Party). Quantity balance: H = I + J + K + L.'
        : mode === 'self'
          ? 'Warehouse / Portal Counts. Balance: H = I + J + K + L (auto-labeled intake scrap stays in J).'
          : 'Counterparty Recorded Counts. Balance: H = I + J + K + L.'
    },
    {
      key: mode === 'result' ? 'diffReturnedPcs' : mode === 'self' ? 'selfReturnedPcs' : 'spReturnedPcs',
      header: mode === 'result' ? 'Variance Returned (Self - 2nd Party)' : 'Qty Returned (Pcs)',
      width: 28,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'returned',
      guideText: mode === 'result'
        ? "H = I + J + K + L | =Self!H - 'Second Party'!H | (+) Self > 2nd Party | (0) Matched | (-) 2nd Party > Self"
        : 'H = I + J + K + L (Total Returned = Picked Up + Not Returned + Manually Scrapped + Restocked)'
    },
    {
      key: mode === 'result' ? 'diffPickedUpPcs' : mode === 'self' ? 'selfPickedUpPcs' : 'spPickedUpPcs',
      header: mode === 'result' ? 'Variance Picked Up (Self - 2nd Party)' : 'Picked Up (Pcs)',
      width: 28,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'pickedUp',
      guideText: mode === 'result'
        ? "=Self!I - 'Second Party'!I | (+) Warehouse logged more Picked Up | (0) Matched | (-) 2nd Party logged more Picked Up"
        : 'Picked Up by Driver (Pcs). Part of H = I + J + K + L.'
    },
    {
      key: mode === 'result' ? 'diffNotReturnedPcs' : mode === 'self' ? 'selfNotReturnedPcs' : 'spNotReturnedPcs',
      header: mode === 'result' ? 'Variance Not Returned (Self - 2nd Party)' : 'Pcs Not Returned',
      width: 28,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'notReturned',
      guideText: mode === 'result'
        ? "=Self!J - 'Second Party'!J | (+) Warehouse holds more unreturned stock | (0) Matched | (-) 2nd Party shows more unreturned"
        : 'Not Returned (Pcs) = H - I - K - L. Includes auto-labeled intake scrap still in warehouse.'
    },
    {
      key: mode === 'result' ? 'diffManuallyScrappedPcs' : mode === 'self' ? 'selfManuallyScrappedPcs' : 'spManuallyScrappedPcs',
      header: mode === 'result' ? 'Variance Manually Scrapped (Self - 2nd Party)' : 'Manually Scrapped (Pcs)',
      width: 28,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'manuallyScrapped',
      guideText: mode === 'result'
        ? "=Self!K - 'Second Party'!K | (+) Self manually scrapped more | (0) Matched | (-) 2nd Party recorded more scrap"
        : 'Manual Admin Scrap ONLY (excludes auto-labeled intake scrap). Part of H = I + J + K + L.'
    },
    {
      key: mode === 'result' ? 'diffRestockedPcs' : mode === 'self' ? 'selfRestockedPcs' : 'spRestockedPcs',
      header: mode === 'result' ? 'Variance Restocked (Self - 2nd Party)' : 'Restocked (Pcs)',
      width: 26,
      type: 'number',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'restocked',
      guideText: mode === 'result'
        ? "=Self!L - 'Second Party'!L | (+) Self restocked more | (0) Matched | (-) 2nd Party recorded more restocked"
        : 'Restocked to Good Inventory (Pcs). Part of H = I + J + K + L.'
    },
    {
      key: 'pickedUpByDriver',
      header: 'Picked Up by Driver?',
      width: 20,
      type: 'text',
      guideText: 'Yes / No driver handover confirmation.'
    },
    {
      key: 'pickupDateTime',
      header: 'Driver Pickup Date & Time (YYYY-MM-DD HH:mm)',
      width: 28,
      type: 'text',
      guideText: 'Actual driver pickup timestamp (PHT).'
    },
    {
      key: 'driverAndPlate',
      header: 'Driver Name, ID & Truck Plate #',
      width: 34,
      type: 'text',
      guideText: 'Driver Name [ID Type: License/ID #] (Truck Plate #).'
    },
    {
      key: 'pickupRefAndNotes',
      header: 'Pickup Ref / Claim # & Notes',
      width: 30,
      type: 'text',
      guideText: 'RTV / BUF / Claim # and pickup notes (if any).'
    },
    {
      key: 'unitPriceNonVat',
      header: 'Unit Price (Non-VAT, PHP)',
      width: 22,
      type: 'currency'
    },
    {
      key: 'unitPriceWithVat',
      header: 'Unit Price (w/ 12% VAT, PHP)',
      width: 24,
      type: 'currency'
    },
    {
      key: mode === 'result' ? 'diffTotalNonVat' : mode === 'self' ? 'selfTotalNonVat' : 'spTotalNonVat',
      header: mode === 'result' ? 'Variance Total Price (Non-VAT, PHP)' : 'Total Price (Non-VAT, PHP)',
      width: 28,
      type: 'currency',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'totalNonVat',
      guideText: mode === 'result'
        ? "=Self!S - 'Second Party'!S | (+) Self value > 2nd Party | (0) Matched | (-) 2nd Party > Self"
        : 'Qty Returned (H) x Unit Price (Non-VAT, Q)'
    },
    {
      key: mode === 'result' ? 'diffTotalWithVat' : mode === 'self' ? 'selfTotalWithVat' : 'spTotalWithVat',
      header: mode === 'result' ? 'Variance Total Price (w/ 12% VAT, PHP)' : 'Total Price (w/ 12% VAT, PHP)',
      width: 28,
      type: 'currency',
      formulaCol: mode === 'result',
      sumFooter: true,
      totalKey: 'totalWithVat',
      guideText: mode === 'result'
        ? "=Self!T - 'Second Party'!T | (+) Self value > 2nd Party | (0) Matched | (-) 2nd Party > Self"
        : 'Qty Returned (H) x Unit Price (w/ 12% VAT, R)'
    }
  ];

  const sheet1Xml = buildAuditSheetXml({
    title: `${titlePrefix}${reportCode} [${resolvedRefNumber}] — TAB 1: RESULT (SELF - SECOND PARTY)`,
    subtitle: `Report Ref #: ${resolvedRefNumber} | Period: ${dataset.startDate} to ${dataset.endDate} | Generated (PHT): ${genTime} | Formula: Tab 1 (Result) = Tab 2 (Self) - Tab 3 (Second Party) | Balance: H = I + J + K + L`,
    columns: makeColumns('result'),
    rows: dataset.rows,
    firstDataRow: 5,
    tabMode: 'result',
    totals: dataset.resultTotals
  });

  const sheet2Xml = buildAuditSheetXml({
    title: `${titlePrefix}${reportCode} [${resolvedRefNumber}] — TAB 2: SELF (WAREHOUSE RECORDS)`,
    subtitle: `Report Ref #: ${resolvedRefNumber} | Period: ${dataset.startDate} to ${dataset.endDate} | Generated (PHT): ${genTime} | Returned: ${dataset.selfTotals.returned} | Picked Up: ${dataset.selfTotals.pickedUp} | Not Returned: ${dataset.selfTotals.notReturned} | Manual Scrap: ${dataset.selfTotals.manuallyScrapped} | Restocked: ${dataset.selfTotals.restocked}`,
    columns: makeColumns('self'),
    rows: dataset.rows,
    firstDataRow: 5,
    tabMode: 'self',
    totals: dataset.selfTotals
  });

  const sheet3Xml = buildAuditSheetXml({
    title: `${titlePrefix}${reportCode} [${resolvedRefNumber}] — TAB 3: SECOND PARTY (COUNTERPARTY COUNTS)`,
    subtitle: `Report Ref #: ${resolvedRefNumber} | Period: ${dataset.startDate} to ${dataset.endDate} | Generated (PHT): ${genTime} | Recorded 2nd Party Returned: ${dataset.secondPartyTotals.returned} pcs`,
    columns: makeColumns('second_party'),
    rows: dataset.rows,
    firstDataRow: 5,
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

  return { bytes, dataset, reportRefNumber: resolvedRefNumber };
}

export async function downloadRmaAuditMatrixXlsx(options = {}) {
  const { bytes, dataset, reportRefNumber } = buildRmaAuditMatrixXlsxBytes(options);
  const ts = formatSaveFileTimestamp(new Date());
  const filename = `${reportRefNumber}_${dataset.startDate}_to_${dataset.endDate} ${ts}.xlsx`;

  await downloadXlsxBytes(bytes, filename);
  return { filename, dataset, reportRefNumber };
}
