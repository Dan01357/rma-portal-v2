import { escapeXml, colToLetter, buildStoredZip } from './exportXlsx.js';
import { formatPrefixedRmaTag } from './followUpWorkflow.js';
import {
  isTestRecord,
  formatDateYmd,
  formatDateTimeYmdHm,
  formatSaveFileTimestamp,
  getGpsAddressDisplay,
  getGpsMapUrl,
  resolveStrictDrNumber
} from './rmaHelpers.js';

function sanitizeFilenameSegment(raw) {
  return String(raw || 'RMA Alert')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

/**
 * Formats any date/time input strictly as `YYYY-MM-DD HHMM` (24-hour Asia/Manila, no colon)
 * e.g. `2026-10-01 1301`.
 */
export function formatDateTimeYmdHhmmCompact(dateInput = new Date()) {
  const raw = formatDateTimeYmdHm(dateInput || new Date());
  return String(raw || '').replace(/(\d{2}):(\d{2})/, '$1$2');
}

/**
 * Generates an email-attached `.xlsx` filename matching the exact email subject
 * with NO trailing date/time suffix (e.g. `RMA-2026-00183-KUYUE.xlsx`).
 */
export function buildRmaAlertFilename(subjectOrRma) {
  const base = sanitizeFilenameSegment(subjectOrRma || 'RMA Alert');
  return `${base}.xlsx`;
}

function makeCellXml(ref, value, styleIdx = 2, type = 'text') {
  if (type === 'formula' && value && typeof value === 'object') {
    const formula = String(value.formula || '').trim();
    const cached = value.value;
    if (typeof cached === 'number' && Number.isFinite(cached)) {
      return `<c r="${ref}" s="${styleIdx}"><f>${escapeXml(formula)}</f><v>${cached}</v></c>`;
    }
    if (typeof cached === 'string') {
      return `<c r="${ref}" t="str" s="${styleIdx}"><f>${escapeXml(formula)}</f><v>${escapeXml(cached)}</v></c>`;
    }
    return `<c r="${ref}" s="${styleIdx}"><f>${escapeXml(formula)}</f></c>`;
  }
  if (value === null || value === undefined || value === '') {
    return `<c r="${ref}" s="${styleIdx}"/>`;
  }
  if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}" s="${styleIdx}"><v>${value}</v></c>`;
  }
  const str = String(value);
  const preserve = /^\s|\s$|\n/.test(str) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t${preserve}>${escapeXml(str)}</t></is></c>`;
}

function estimateRowHeight(cellsWithWidths = [], minHeight = 22) {
  let maxLines = 1;
  for (const [val, width] of cellsWithWidths) {
    if (val === null || val === undefined || val === '') continue;
    const text = typeof val === 'object' ? String(val.display ?? val.value ?? '') : String(val);
    if (!text) continue;
    const effWidth = Math.max(8, (Number(width) || 20) - 3);
    const segments = text.split(/\r?\n/);
    let lines = 0;
    for (const seg of segments) {
      lines += Math.max(1, Math.ceil(seg.length / effWidth));
    }
    if (lines > maxLines) maxLines = lines;
  }
  return Math.max(minHeight, Math.min(180, maxLines * 15 + 7));
}

function buildMirrorStylesXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>',
    '<fonts count="5">',
    '<font><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>',
    '<font><b/><sz val="13"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF1E293B"/></font>',
    '<font><i/><sz val="10"/><name val="Calibri"/><color rgb="FF475569"/></font>',
    '</fonts>',
    '<fills count="6">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>',
    '</fills>',
    '<borders count="2">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    '</borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="8">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    '<xf numFmtId="0" fontId="3" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>',
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    '<xf numFmtId="164" fontId="3" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    '</cellXfs>',
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>'
  ].join('');
}

/**
 * Builds strict OOXML `.xlsx` bytes mirroring a single-item New RMA Email Alert payload.
 * Preserves the clean 4-column Field | Value mapping for 2-way email reply ingestion.
 */
export function buildRmaAlertXlsxBytes(
  report = {},
  {
    subject = '',
    editUrl = '',
    resolvedRecipients = null,
    supplierDirectory = []
  } = {}
) {
  const activeReport = report || {};
  const rmaNumber = String(activeReport.rma_number || activeReport.rmaNumber || 'RMA-PENDING').trim();
  const isTest = isTestRecord(activeReport);
  const meta = (activeReport.ai_document_metadata && typeof activeReport.ai_document_metadata === 'object')
    ? activeReport.ai_document_metadata
    : {};
  const followUpMeta = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};
  const customerPickupMeta = (meta.customer_pickup && typeof meta.customer_pickup === 'object') ? meta.customer_pickup : {};

  const effectiveQuantity = Number(activeReport.quantity ?? activeReport.total_quantity ?? 1) || 1;
  const effectiveTopSupplier = String(activeReport.supplier_name || activeReport.supplierName || '').trim();
  const topSupplierEmailTo = String(followUpMeta.supplier_email_to || activeReport.supplier_email_to || '').trim();
  const topSupplierEmailCc = String(followUpMeta.supplier_email_cc || activeReport.supplier_email_cc || '').trim();
  const rawUnitPrice = Number(activeReport.price || 0);
  const rawPriceVat = Number(activeReport.price_with_vat || activeReport.priceWithVat || 0);
  const effectiveUnitPrice = rawUnitPrice > 0 ? Number(rawUnitPrice.toFixed(2)) : (rawPriceVat > 0 ? Number((rawPriceVat / 1.12).toFixed(2)) : 0);
  const effectivePriceVat = rawPriceVat > 0 ? Number(rawPriceVat.toFixed(2)) : (rawUnitPrice > 0 ? Number((rawUnitPrice * 1.12).toFixed(2)) : 0);
  const effectiveTotalNonVat = Number((effectiveQuantity * effectiveUnitPrice).toFixed(2));
  const effectiveTotalWithVat = Number((effectiveQuantity * effectivePriceVat).toFixed(2));

  const gpsAddress = getGpsAddressDisplay(activeReport) || '';
  const gpsMapUrl = getGpsMapUrl(activeReport) || '';
  const isSupplierStream = activeReport.rma_type === 'supplier_outbound';
  const toSummary = Array.isArray(resolvedRecipients?.toList) ? resolvedRecipients.toList.join(', ') : '';
  const ccSummary = Array.isArray(resolvedRecipients?.ccList) ? resolvedRecipients.ccList.join(', ') : '';

  const colWidths = [11, 30, 44, 38];

  const fieldRows = [
    ['RMA Number', rmaNumber, 'Identifier — do not rename', 'text', true],
    ['Test Mode', isTest ? 'YES (Sandbox)' : 'NO (Live)', 'Test vs Live isolation guard', 'text', true],
    ['Logistics Stream', isSupplierStream ? 'supplier_outbound' : 'customer_inbound', 'customer_inbound or supplier_outbound', 'text', true],
    ...(isSupplierStream ? [] : [['Store / Branch', customerPickupMeta.destination_name || activeReport.store_branch || '', 'Editable text']]),
    ...(!isSupplierStream && customerPickupMeta.pickup_batch_id ? [['Pickup Batch ID', customerPickupMeta.pickup_batch_id, 'Customer pickup dispatch batch', 'text', true]] : []),
    ...(!isSupplierStream && customerPickupMeta.destination_address ? [['Customer Pickup Address', customerPickupMeta.destination_address, 'Customer pickup destination address', 'text', true]] : []),
    ...(!isSupplierStream && customerPickupMeta.destination_contact_person ? [['Site Contact Person', customerPickupMeta.destination_contact_person, 'On-site customer contact person', 'text', true]] : []),
    ...(!isSupplierStream && customerPickupMeta.destination_contact_phone ? [['Customer Mobile # (SMS)', customerPickupMeta.destination_contact_phone, 'Customer mobile number for SMS fallback', 'text', true]] : []),
    ...(!isSupplierStream && customerPickupMeta.customer_email_to ? [['Customer Email (To)', customerPickupMeta.customer_email_to, 'Customer dispatch email TO', 'text', true]] : []),
    ...(!isSupplierStream && customerPickupMeta.customer_email_cc ? [['Customer Email (CC)', customerPickupMeta.customer_email_cc, 'Customer dispatch email CC', 'text', true]] : []),
    ['Supplier / Vendor Name', effectiveTopSupplier, 'Editable supplier / updates Supplier Directory'],
    ['Supplier Email (To)', topSupplierEmailTo, 'Comma-separated emails for auto follow-ups'],
    ['Supplier Email (CC)', topSupplierEmailCc, 'Comma-separated CC emails'],
    ['Barcode', activeReport.barcode || '', 'Plain text barcode'],
    ['Assigned SKU', activeReport.code || activeReport.sku || '', 'Editable SKU / Item Code'],
    ['Product Description', activeReport.name || activeReport.productName || activeReport.product_name || '', 'Editable product name'],
    ['Quantity', effectiveQuantity, 'Numeric quantity', 'number'],
    ['Packaging Unit', activeReport.unit_name || activeReport.unitName || 'pc', 'pc / pack / box / case'],
    ['Unit Price (Non-VAT, PHP)', effectiveUnitPrice, 'Editable Non-VAT unit price', 'currency'],
    ['Unit Price (w/ 12% VAT, PHP)', effectivePriceVat, 'Editable VAT-inclusive unit price', 'currency'],
    ['Total Price (Non-VAT, PHP)', effectiveTotalNonVat, 'Computed Qty x Unit Price (Non-VAT)', 'currency', true],
    ['Total Price (w/ 12% VAT, PHP)', effectiveTotalWithVat, 'Computed Qty x Unit Price (w/ 12% VAT)', 'currency', true],
    ['Defect / Return Reason', activeReport.reason || '', 'Editable defect reason'],
    ['Explanation / Notes', activeReport.explanation || activeReport.notes || '', 'Editable detailed explanation / notes'],
    ['Batch / Lot #', activeReport.batch_lot_number || '', 'Editable batch / lot number'],
    ['Expiry Date (YYYY-MM-DD)', formatDateYmd(activeReport.expiry_date) || '', 'Format: YYYY-MM-DD'],
    ['Sales Invoice (SI) #', activeReport.si_number || '', 'Editable SI number'],
    ['Delivery Receipt (DR) #', resolveStrictDrNumber(activeReport), 'Editable DR number'],
    ['Purchase Order (PO) #', activeReport.po_number || '', 'Editable Original PO number'],
    ['Warehouse Location', activeReport.warehouse_location || '', 'Editable rack / bin location'],
    ['Account Executive (AE)', activeReport.ae_name || '', 'Optional AE Name'],
    ['AE Email', activeReport.ae_email || '', 'Optional AE Email'],
    ['Reported By', activeReport.reporter_name || activeReport.reported_by || '', 'Reporter full name', 'text', true],
    ['Contact Number/Email', activeReport.reporter_contact || '', 'Phone number or email', 'text', true],
    ['Submission Date (YYYY-MM-DD HH:mm)', formatDateTimeYmdHm(activeReport.created_at || new Date()), 'Submission timestamp', 'text', true],
    ['GPS Location', gpsAddress || (activeReport.gps_latitude && activeReport.gps_longitude ? `${activeReport.gps_latitude}, ${activeReport.gps_longitude}` : 'No GPS'), 'Clear Street / Barangay / City / ZIP', 'text', true],
    ['GPS Maps Link', gpsMapUrl, 'Google Maps search URL', 'text', true],
    ['Google Drive Folder', activeReport.google_drive_folder_url || '', 'Attached photos & paperwork folder', 'text', true],
    ['Email Subject', subject || `${isTest ? '[TEST] ' : ''}[RMA Alert] ${rmaNumber}`, 'Email alert mirror subject', 'text', true],
    ['Alert Recipients (To)', toSummary, 'Authorized TO list', 'text', true],
    ['Alert Recipients (CC)', ccSummary, 'Authorized CC list', 'text', true],
    ['Online RMA Editor Link', editUrl || '', 'Never-expiring To/CC portal edit link', 'text', true]
  ];

  const rowsXml = [];
  let rIdx = 1;

  // Title Row
  rowsXml.push(`<row r="${rIdx}" ht="28" customHeight="1">${makeCellXml(`A${rIdx}`, `${isTest ? '[TEST] ' : ''}WHOLESALE RMA ALERT WORKSHEET — ${rmaNumber}`, 1)}${makeCellXml(`B${rIdx}`, '', 1)}${makeCellXml(`C${rIdx}`, '', 1)}${makeCellXml(`D${rIdx}`, '', 1)}</row>`);
  rIdx += 1;

  // Instructions Row
  const instrText = 'Edit any yellow Value cells in Column C, save .xlsx, and Reply / Reply-All to this alert email.';
  const instrHt = estimateRowHeight([
    ['2-WAY EMAIL REPLY EDITABLE WORKSHEET', colWidths[1]],
    [instrText, colWidths[2]],
    [formatSaveFileTimestamp(new Date()), colWidths[3]]
  ], 26);
  rowsXml.push(`<row r="${rIdx}" ht="${instrHt}" customHeight="1">${makeCellXml(`A${rIdx}`, '', 4)}${makeCellXml(`B${rIdx}`, '2-WAY EMAIL REPLY EDITABLE WORKSHEET', 4)}${makeCellXml(`C${rIdx}`, instrText, 2)}${makeCellXml(`D${rIdx}`, formatSaveFileTimestamp(new Date()), 4)}</row>`);
  rIdx += 1;

  // Table Headers
  rowsXml.push(`<row r="${rIdx}" ht="24" customHeight="1">${makeCellXml(`A${rIdx}`, 'Serial No.', 3)}${makeCellXml(`B${rIdx}`, 'Field', 3)}${makeCellXml(`C${rIdx}`, 'Value', 3)}${makeCellXml(`D${rIdx}`, 'Format / Notes', 3)}</row>`);
  rIdx += 1;

  const cleanDirectory = Array.isArray(supplierDirectory)
    ? supplierDirectory
        .map((entry) => ({
          supplier_name: String(entry?.supplier_name || entry?.supplierName || '').trim(),
          email_to: String(entry?.email_to || entry?.supplier_email_to || '').trim(),
          email_cc: String(entry?.email_cc || entry?.supplier_email_cc || '').trim()
        }))
        .filter((entry) => entry.supplier_name)
    : [];
  const hasDirectorySheet = cleanDirectory.length > 0;
  const dirLastRow = cleanDirectory.length + 1;

  let supplierNameRowIdx = null;
  fieldRows.forEach(([label, val, note, kind, isReadOnly], idx) => {
    const valStyle = isReadOnly
      ? (kind === 'currency' ? 6 : 2)
      : (kind === 'currency' ? 7 : 5);
    let valType = (kind === 'number' || kind === 'currency') ? 'number' : 'text';
    let cellVal = val;

    if (label === 'Supplier / Vendor Name') {
      supplierNameRowIdx = rIdx;
    } else if (hasDirectorySheet && supplierNameRowIdx && label === 'Supplier Email (To)') {
      valType = 'formula';
      cellVal = {
        formula: `IFERROR(VLOOKUP(C${supplierNameRowIdx},SupplierDirectory!$A$2:$C$${dirLastRow},2,FALSE),"${String(val || '').replace(/"/g, '""')}")`,
        value: String(val || '')
      };
    } else if (hasDirectorySheet && supplierNameRowIdx && label === 'Supplier Email (CC)') {
      valType = 'formula';
      cellVal = {
        formula: `IFERROR(VLOOKUP(C${supplierNameRowIdx},SupplierDirectory!$A$2:$C$${dirLastRow},3,FALSE),"${String(val || '').replace(/"/g, '""')}")`,
        value: String(val || '')
      };
    }

    const rowHt = estimateRowHeight([
      [label, colWidths[1]],
      [val, colWidths[2]],
      [note, colWidths[3]]
    ], 22);
    rowsXml.push(
      `<row r="${rIdx}" ht="${rowHt}" customHeight="1">` +
      makeCellXml(`A${rIdx}`, idx + 1, 2, 'number') +
      makeCellXml(`B${rIdx}`, label, 4, 'text') +
      makeCellXml(`C${rIdx}`, cellVal, valStyle, valType) +
      makeCellXml(`D${rIdx}`, note, 2, 'text') +
      `</row>`
    );
    rIdx += 1;
  });

  const maxCols = 4;
  const maxRow = rIdx - 1;
  const colsXml = `<cols>${colWidths.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;

  const dataValidationsXml = (hasDirectorySheet && supplierNameRowIdx)
    ? `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="0" errorStyle="information" promptTitle="Supplier Directory" prompt="Pick a saved supplier from the dropdown or type a new supplier name manually." sqref="C${supplierNameRowIdx}"><formula1>SupplierDirectory!$A$2:$A$${dirLastRow}</formula1></dataValidation></dataValidations>`
    : '';

  const sheetXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<dimension ref="A1:${colToLetter(maxCols - 1)}${maxRow}"/>`,
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>',
    '<sheetFormatPr defaultRowHeight="20"/>',
    colsXml,
    `<sheetData>${rowsXml.join('')}</sheetData>`,
    dataValidationsXml,
    '</worksheet>'
  ].join('');

  let dirSheetXml = '';
  if (hasDirectorySheet) {
    const dirRowsXml = [
      `<row r="1" ht="22" customHeight="1">${makeCellXml('A1', 'Supplier Name', 3)}${makeCellXml('B1', 'Supplier Email (To)', 3)}${makeCellXml('C1', 'Supplier Email (CC)', 3)}</row>`
    ];
    cleanDirectory.forEach((entry, idx) => {
      const rowNum = idx + 2;
      dirRowsXml.push(
        `<row r="${rowNum}" ht="20" customHeight="1">` +
        makeCellXml(`A${rowNum}`, entry.supplier_name, 2, 'text') +
        makeCellXml(`B${rowNum}`, entry.email_to, 2, 'text') +
        makeCellXml(`C${rowNum}`, entry.email_cc, 2, 'text') +
        `</row>`
      );
    });
    dirSheetXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      `<dimension ref="A1:C${dirLastRow}"/>`,
      '<sheetViews><sheetView workbookViewId="0"/></sheetViews>',
      '<sheetFormatPr defaultRowHeight="20"/>',
      '<cols><col min="1" max="1" width="36" customWidth="1"/><col min="2" max="2" width="44" customWidth="1"/><col min="3" max="3" width="44" customWidth="1"/></cols>',
      `<sheetData>${dirRowsXml.join('')}</sheetData>`,
      '</worksheet>'
    ].join('');
  }

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    ...(hasDirectorySheet
      ? ['<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>']
      : []),
    '</Types>'
  ].join('');

  const relsRoot = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>'
  ].join('');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets>',
    '<sheet name="RMA Alert Mirror" sheetId="1" r:id="rId1"/>',
    ...(hasDirectorySheet
      ? ['<sheet name="SupplierDirectory" sheetId="2" state="hidden" r:id="rId3"/>']
      : []),
    '</sheets>',
    '</workbook>'
  ].join('');

  const workbookRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    ...(hasDirectorySheet
      ? ['<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>']
      : []),
    '</Relationships>'
  ].join('');

  const zipFiles = [
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: relsRoot },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRels },
    { name: 'xl/styles.xml', content: buildMirrorStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
    ...(hasDirectorySheet ? [{ name: 'xl/worksheets/sheet2.xml', content: dirSheetXml }] : [])
  ];

  return buildStoredZip(zipFiles);
}

function uint8ToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Generates an email-ready base64 `.xlsx` attachment object for `sendRMANotification`.
 */
export function buildRmaAlertXlsxAttachment(report = {}, options = {}) {
  const filename = options.filename || buildRmaAlertFilename(options.subject || report.rma_number || 'RMA Alert');
  const bytes = buildRmaAlertXlsxBytes(report, options);
  return {
    filename,
    content: uint8ToBase64(bytes),
    encoding: 'base64',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    byteLength: bytes.length
  };
}

/**
 * Builds a minimal, unfrozen, unmerged `.xlsx` workbook strictly for Follow-Up (`RMASTATUS` / `RMA`) emails:
 * - Column B: Date & Time (YYYY-MM-DD HHMM)
 * - Right of Product Description: Expiration Date
 * - Includes Step 1-4 SLA & Required Pickup Timeline alert block so suppliers know exact days remaining before auto-scrap.
 */
export function buildFollowUpScopedXlsxBytes(
  report = {},
  {
    prefix = 'RMA',
    workflow = null
  } = {}
) {
  const activeReport = report || {};
  const rawRma = String(activeReport.rma_number || activeReport.rmaNumber || 'RMA-PENDING').trim();
  const rmaNumber = formatPrefixedRmaTag(rawRma, prefix);
  const returnItems = [activeReport];

  const colWidths = [12, 22, 26, 44, 18, 20, 22, 12, 16, 28];
  const headers = [
    'Serial No.',
    'Date & Time (YYYY-MM-DD HHMM)',
    'RMA Reference Number',
    'Product Description',
    'Expiration Date',
    'Assigned SKU',
    'Barcode',
    'Quantity',
    'Packaging Unit',
    'Defect Reason'
  ];

  const rowsXml = [];
  let rIdx = 1;

  // Title Row (no merged cells, no frozen panes)
  rowsXml.push(
    `<row r="${rIdx}" ht="26" customHeight="1">` +
    headers.map((_, i) => makeCellXml(`${colToLetter(i)}${rIdx}`, i === 0 ? `RMA RETURN ITEMS — ${rmaNumber}` : '', 1, 'text')).join('') +
    `</row>`
  );
  rIdx += 1;

  // RMA Reference Row
  rowsXml.push(
    `<row r="${rIdx}" ht="22" customHeight="1">` +
    makeCellXml(`A${rIdx}`, 'RMA Ref #', 4, 'text') +
    makeCellXml(`B${rIdx}`, rmaNumber, 3, 'text') +
    headers.slice(2).map((_, i) => makeCellXml(`${colToLetter(i + 2)}${rIdx}`, '', 2, 'text')).join('') +
    `</row>`
  );
  rIdx += 1;

  // Table Headers
  rowsXml.push(
    `<row r="${rIdx}" ht="24" customHeight="1">` +
    headers.map((h, i) => makeCellXml(`${colToLetter(i)}${rIdx}`, h, 3, 'text')).join('') +
    `</row>`
  );
  rIdx += 1;

  // Return Item Rows
  returnItems.forEach((it, idx) => {
    const qty = Math.max(1, Number(it?.quantity ?? it?.qty) || 1);
    const recordDateTime = formatDateTimeYmdHhmmCompact(
      it?.created_at || activeReport.created_at || it?.reported_at || new Date()
    );
    const expiryDisplay = (it?.expiry_date || activeReport.expiry_date)
      ? formatDateYmd(it?.expiry_date || activeReport.expiry_date)
      : 'N/A';
    const vals = [
      [idx + 1, 'number', 2],
      [recordDateTime, 'text', 2],
      [rmaNumber, 'text', 2],
      [it?.name || it?.productName || it?.product_name || activeReport.name || 'Returned Item', 'text', 2],
      [expiryDisplay, 'text', 2],
      [it?.code || it?.sku || '', 'text', 2],
      [it?.barcode || '', 'text', 2],
      [qty, 'number', 2],
      [it?.unit_name || it?.unit || activeReport.unit_name || 'pc', 'text', 2],
      [it?.reason || activeReport.reason || 'Damaged / Defective', 'text', 2]
    ];
    const rowHt = estimateRowHeight(vals.map(([v], i) => [v, colWidths[i]]), 22);
    rowsXml.push(
      `<row r="${rIdx}" ht="${rowHt}" customHeight="1">` +
      vals.map(([v, t, s], i) => makeCellXml(`${colToLetter(i)}${rIdx}`, v, s, t)).join('') +
      `</row>`
    );
    rIdx += 1;
  });

  // Blank spacer row
  rowsXml.push(
    `<row r="${rIdx}" ht="14" customHeight="1">` +
    headers.map((_, i) => makeCellXml(`${colToLetter(i)}${rIdx}`, '', 0, 'text')).join('') +
    `</row>`
  );
  rIdx += 1;

  // Step 1-4 SLA & Required Pickup Timeline Section (unmerged, unfrozen)
  const maxDays = Number(workflow?.maxDays || 10);
  const calendarDay = Math.max(0, Number(workflow?.calendarDay ?? 0));
  const daysRemaining = Math.max(0, maxDays - calendarDay);
  const startDateDisplay = workflow?.step1?.dateYmd || formatDateYmd(activeReport.created_at || new Date());
  const deadlineDateDisplay = workflow?.step4?.dateYmd || workflow?.deadlineYmd || (() => {
    const base = new Date(activeReport.created_at || Date.now());
    base.setDate(base.getDate() + maxDays);
    return formatDateYmd(base);
  })();
  const isClosed = Boolean(workflow?.isClosed || workflow?.step4?.isClosed);
  const daysRemainingText = isClosed
    ? 'Case Closed'
    : (calendarDay >= maxDays
      ? '0 Days Remaining — EXPIRED (Auto-Scrap Triggered)'
      : `${daysRemaining} Calendar Day(s) Remaining Before Auto-Scrap (Day ${calendarDay} of ${maxDays})`);

  const slaRows = [
    ['PICKUP SLA & AUTO-SCRAP ALERT (STEPS 1–4)', '', '', '', '', '', '', '', '', ''],
    ['Required Pickup Timeline', `${startDateDisplay} to ${deadlineDateDisplay} (10-Calendar-Day Window)`, 'Auto-Scrap Countdown', daysRemainingText, '', '', '', '', '', ''],
    ['Step 1 – RMA Filed', workflow?.step1?.dateDisplay || formatDateTimeYmdHhmmCompact(activeReport.created_at || new Date()), 'Report Logged', `Date: ${startDateDisplay}`, '', '', '', '', '', ''],
    ['Step 2 – Daily Pickup Tracker', isClosed ? 'Completed / Halted' : `Day ${Math.min(calendarDay, maxDays)} of ${maxDays}`, 'Days Remaining', daysRemainingText, '', '', '', '', '', ''],
    ['Step 3 – Health Hazard / Finished Picked Up', workflow?.step3?.dateDisplay || (isClosed ? 'Completed' : 'Pending Pickup'), 'Required Pickup Deadline', `Must be picked up on or before ${deadlineDateDisplay}`, '', '', '', '', '', ''],
    ['Step 4 – RMA Closed / Auto-Scrap', workflow?.step4?.dateDisplay || (isClosed ? 'Case Closed' : `Auto-Scraps after ${deadlineDateDisplay}`), 'Disposition Alert', isClosed ? 'Case Closed' : 'Unpicked items are auto-scrapped after Day 10 due to health & sanitation risks', '', '', '', '', '', '']
  ];

  slaRows.forEach((rowCells, sIdx) => {
    const isBanner = sIdx === 0;
    const isHighlight = sIdx === 1;
    const rowStyle = isBanner ? 1 : (isHighlight ? 4 : 2);
    const labelStyle = isBanner ? 1 : (isHighlight ? 4 : 3);
    const rowHt = isBanner ? 24 : 22;
    rowsXml.push(
      `<row r="${rIdx}" ht="${rowHt}" customHeight="1">` +
      rowCells.map((val, cIdx) => {
        const cellStyle = (cIdx === 0 || cIdx === 2) ? labelStyle : rowStyle;
        return makeCellXml(`${colToLetter(cIdx)}${rIdx}`, val, cellStyle, 'text');
      }).join('') +
      `</row>`
    );
    rIdx += 1;
  });

  const maxCols = headers.length;
  const maxRow = rIdx - 1;
  const colsXml = `<cols>${colWidths.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;

  const sheetXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<dimension ref="A1:${colToLetter(maxCols - 1)}${maxRow}"/>`,
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>',
    '<sheetFormatPr defaultRowHeight="20"/>',
    colsXml,
    `<sheetData>${rowsXml.join('')}</sheetData>`,
    '</worksheet>'
  ].join('');

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '</Types>'
  ].join('');

  const relsRoot = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>'
  ].join('');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets><sheet name="RMA Return Items" sheetId="1" r:id="rId1"/></sheets>',
    '</workbook>'
  ].join('');

  const workbookRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>'
  ].join('');

  return buildStoredZip([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: relsRoot },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRels },
    { name: 'xl/styles.xml', content: buildMirrorStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml }
  ]);
}

/**
 * Generates an email-ready base64 `.xlsx` attachment scoped strictly to the RMA reference
 * and items to be returned for follow-up dispatches.
 */
export function buildFollowUpScopedXlsxAttachment(report = {}, options = {}) {
  const rawRma = String(report.rma_number || report.rmaNumber || 'RMA-PENDING').trim();
  const taggedRma = formatPrefixedRmaTag(rawRma, options.prefix || 'RMA');
  const testPrefix = options.isTestMode ? '[TEST] ' : '';
  const subjectOrTag = options.subject || `${testPrefix}${taggedRma}`;
  const filename = options.filename || buildRmaAlertFilename(subjectOrTag);
  const bytes = buildFollowUpScopedXlsxBytes(report, options);
  return {
    filename,
    content: uint8ToBase64(bytes),
    encoding: 'base64',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    byteLength: bytes.length
  };
}
