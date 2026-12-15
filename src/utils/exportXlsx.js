/**
 * Zero-dependency OOXML (.xlsx) Table & ZIP Builder
 * Generates genuine .xlsx files (Stored ZIP + OOXML workbook) compatible with Microsoft Excel, Google Sheets, and Vercel/browser.
 * - Optional Title Row 1 + Metadata Subtitle Row 2 (no merged cells, no frozen panes)
 * - Bold navy header row
 * - Auto-fitted column widths
 * - Numeric & currency cells for quantities/prices/totals
 * - Plain inlineStr text cells for barcodes/SKUs/RMA#/phone numbers (no scientific notation, no ="..." raw formulas)
 */

const textEncoder = new TextEncoder();

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function colToLetter(colIdxZeroBased) {
  let n = colIdxZeroBased + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

// ==========================================
// Minimal CRC-32 + Stored ZIP Builder
// ==========================================
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildStoredZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach((file) => {
    const nameBytes = textEncoder.encode(file.name);
    const dataBytes = textEncoder.encode(file.content);
    const crc = crc32(dataBytes);

    const lh = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(lh, 30).set(nameBytes);

    localParts.push(new Uint8Array(lh), dataBytes);

    const ch = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(ch);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(ch, 46).set(nameBytes);

    centralParts.push(new Uint8Array(ch));
    offset += 30 + nameBytes.length + dataBytes.length;
  });

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  [...localParts, ...centralParts, new Uint8Array(eocd)].forEach((chunk) => {
    out.set(chunk, pos);
    pos += chunk.length;
  });
  return out;
}

export function buildTableStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="#,##0"/>
    <numFmt numFmtId="165" formatCode="#,##0.00"/>
  </numFmts>
  <fonts count="9">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><i/><sz val="10"/><color rgb="FF334155"/><name val="Arial"/></font>
    <font><i/><sz val="9"/><color rgb="FF1E3A5F"/><name val="Arial"/></font>
    <font><b/><sz val="9"/><color rgb="FF1E3A5F"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF991B1B"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF92400E"/><name val="Arial"/></font>
  </fonts>
  <fills count="9">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF9C3"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="21">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="8" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="8" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="7" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="8" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="6" fillId="8" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;
}

/**
 * Build a single OOXML worksheet XML string from tabular columns & rows.
 * Optional `rowTints` array entries: `'amber' | 'rose' | 'total' | ''`.
 */
export function buildTableWorksheetXml({
  title = '',
  subtitle = '',
  columns = [],
  rows = [],
  rowTints = [],
  tabSelected = true
} = {}) {
  const colWidths = columns.map((col, cIdx) => {
    if (col.width) return col.width;
    let maxLen = String(col.header || '').length;
    const sampleLimit = Math.min(rows.length, 200);
    for (let r = 0; r < sampleLimit; r++) {
      const valLen = String(rows[r]?.[cIdx] ?? '').length;
      if (valLen > maxLen) maxLen = valLen;
    }
    return Math.min(48, Math.max(12, maxLen + 4));
  });

  const colsXml = `<cols>${colWidths.map((w, idx) => {
    const n = idx + 1;
    return `<col min="${n}" max="${n}" width="${w}" customWidth="1"/>`;
  }).join('')}</cols>`;

  const sheetRows = [];
  const lastColIdx = Math.max(0, columns.length - 1);
  let currentRow = 1;

  if (title) {
    sheetRows.push(
      `<row r="${currentRow}" ht="24" customHeight="1"><c r="A${currentRow}" s="8" t="inlineStr"><is><t xml:space="preserve">${escapeXml(title)}</t></is></c></row>`
    );
    currentRow += 1;
  }

  if (subtitle) {
    const subCells = [
      `<c r="A${currentRow}" s="9" t="inlineStr"><is><t xml:space="preserve">${escapeXml(subtitle)}</t></is></c>`
    ];
    for (let c = 1; c <= lastColIdx; c++) {
      subCells.push(`<c r="${colToLetter(c)}${currentRow}" s="9"/>`);
    }
    sheetRows.push(`<row r="${currentRow}" ht="18" customHeight="1">${subCells.join('')}</row>`);
    currentRow += 1;
  }

  // Bold Navy Header Row
  const headerRowNum = currentRow;
  const headerCells = columns.map((col, cIdx) => {
    const ref = `${colToLetter(cIdx)}${headerRowNum}`;
    return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(col.header)}</t></is></c>`;
  });
  sheetRows.push(`<row r="${headerRowNum}" ht="24" customHeight="1">${headerCells.join('')}</row>`);
  currentRow += 1;

  const firstDataRowNum = currentRow;

  const resolveCellStyle = (colType, isAlt, tint) => {
    if (tint === 'total') {
      return colType === 'currency' ? 20 : (colType === 'number' ? 19 : 18);
    }
    if (tint === 'rose') {
      return colType === 'currency' ? 17 : (colType === 'number' ? 16 : 15);
    }
    if (tint === 'amber') {
      return colType === 'currency' ? 14 : (colType === 'number' ? 13 : 12);
    }
    if (colType === 'currency') return isAlt ? 7 : 6;
    if (colType === 'number') return isAlt ? 5 : 4;
    return isAlt ? 3 : 2;
  };

  // Data Rows
  rows.forEach((row, rIdx) => {
    const rowNum = firstDataRowNum + rIdx;
    const isAlt = rIdx % 2 === 1;
    const tint = Array.isArray(rowTints) ? (rowTints[rIdx] || '') : '';
    const cells = columns.map((col, cIdx) => {
      const ref = `${colToLetter(cIdx)}${rowNum}`;
      const rawVal = row[cIdx];
      const colType = col.type || 'text';

      if (colType === 'number' || colType === 'currency') {
        const num = Number(rawVal);
        if (rawVal !== '' && rawVal !== null && rawVal !== undefined && Number.isFinite(num)) {
          const styleIdx = resolveCellStyle(colType, isAlt, tint);
          return `<c r="${ref}" s="${styleIdx}"><v>${num}</v></c>`;
        }
      }

      const textStyle = resolveCellStyle('text', isAlt, tint);
      const strVal = rawVal === null || rawVal === undefined ? '' : String(rawVal);
      return `<c r="${ref}" s="${textStyle}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(strVal)}</t></is></c>`;
    });
    const rowHt = tint === 'total' ? 22 : 19;
    sheetRows.push(`<row r="${rowNum}" ht="${rowHt}" customHeight="1">${cells.join('')}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView${tabSelected ? ' tabSelected="1"' : ''} workbookViewId="0"/>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="19"/>
  ${colsXml}
  <sheetData>
    ${sheetRows.join('\n    ')}
  </sheetData>
</worksheet>`;
}

/**
 * Build genuine .xlsx bytes from tabular columns & rows.
 * @param {{ sheetName?: string, title?: string, subtitle?: string, columns: Array<{header: string, width?: number, type?: 'text'|'number'|'currency'}>, rows: Array<Array<any>>, rowTints?: Array<string> }} params
 */
export function buildTableXlsxBytes({ sheetName = 'Export', title = '', subtitle = '', columns = [], rows = [], rowTints = [] }) {
  const safeSheetName = String(sheetName || 'Export').replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || 'Export';
  const sheetXml = buildTableWorksheetXml({ title, subtitle, columns, rows, rowTints, tabSelected: true });

  return buildMultiSheetWorkbookBytes({
    sheets: [{ name: safeSheetName, sheetXml }],
    stylesXml: buildTableStylesXml()
  });
}

/**
 * Builds a multi-worksheet OOXML `.xlsx` package with compact OPC XML
 * (zero inter-element whitespace inside `<Types>`, `<Relationships>`, or `<workbook>`).
 */
export function buildMultiSheetWorkbookBytes({ sheets = [], stylesXml = buildTableStylesXml() } = {}) {
  const normalizedSheets = (Array.isArray(sheets) && sheets.length > 0 ? sheets : [{
    name: 'Sheet1',
    sheetXml: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetData/></worksheet>'
  }]).map((sh, idx) => ({
    name: String(sh.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${idx + 1}`,
    sheetXml: sh.sheetXml
  }));

  const sheetTags = normalizedSheets
    .map((sh, idx) => `<sheet name="${escapeXml(sh.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('');
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags}</sheets></workbook>`;

  const sheetOverrides = normalizedSheets
    .map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  const sheetRels = normalizedSheets
    .map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`)
    .join('');
  const stylesRelId = `rId${normalizedSheets.length + 1}`;
  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetRels}<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  const zipFiles = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: wbRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    ...normalizedSheets.map((sh, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      content: sh.sheetXml
    }))
  ];

  return buildStoredZip(zipFiles);
}

function uint8ToBase64(u8) {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < u8.length; i += chunkSize) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

function base64ToUint8(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Encrypts `.xlsx` bytes via `/api/send-email?action=encrypt-xlsx` when Admin password
 * protection (`rma_settings.xlsx_protection_config`) is enabled, then triggers browser download.
 */
export async function downloadXlsxBytes(bytes, filename) {
  const rawU8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let finalU8 = rawU8;

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    let localProtEnabled = false;
    try {
      const rawCfg = localStorage.getItem('rma_portal_xlsx_protection_config');
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg);
        localProtEnabled = Boolean(parsed?.enabled && String(parsed?.password || '').length > 0);
      }
    } catch {}

    try {
      const res = await fetch('/api/send-email?action=encrypt-xlsx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64: uint8ToBase64(rawU8) })
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json().catch(() => null);
      if (data?.success && data.encrypted && data.fileBase64) {
        finalU8 = base64ToUint8(data.fileBase64);
      } else if (!data?.success) {
        throw new Error(data?.message || data?.error || 'Encryption endpoint returned failure');
      }
    } catch (encErr) {
      if (localProtEnabled) {
        throw new Error(`Unable to password-protect .xlsx download (${encErr?.message || 'network error'}). Please check your connection and try again.`);
      }
    }
  }

  const blob = new Blob([finalU8], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);

  return filename;
}

/**
 * Download a genuine .xlsx file in the browser (password-protected when configured).
 */
export async function downloadTableXlsx({ sheetName = 'Export', title = '', subtitle = '', filename, columns = [], rows = [] }) {
  const bytes = buildTableXlsxBytes({ sheetName, title, subtitle, columns, rows });
  const rawBase = String(filename || 'Export.xlsx').replace(/\.(csv|xlsx)$/i, '');
  let safeFilename = `${rawBase}.xlsx`;
  if (!/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{2},\s+\d{4}\s+\d{4}\b/.test(rawBase)) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila',
        month: 'short',
        day: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(new Date());
      const m = {};
      parts.forEach((p) => { if (p.type !== 'literal') m[p.type] = p.value; });
      const hh = m.hour === '24' ? '00' : String(m.hour || '00').padStart(2, '0');
      safeFilename = `${rawBase} ${m.month || 'Jan'} ${String(m.day || '01').padStart(2, '0')}, ${m.year || new Date().getFullYear()} ${hh}${String(m.minute || '00').padStart(2, '0')}.xlsx`;
    } catch {
      safeFilename = `${rawBase}.xlsx`;
    }
  }
  return await downloadXlsxBytes(bytes, safeFilename);
}
