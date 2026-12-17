import {
  formatPeso,
  formatDateTimeYmdHm,
  formatSaveFileTimestamp,
  isTestRecord,
  getConsolidatedPickupItems,
  getPickupPhotosSummary
} from './rmaHelpers.js';
import { resolveCompanyProfile } from './companyProfiles.js';
import { getSignatorySettings } from './signatorySettings.js';
import {
  resolvePickupFormDescriptor,
  buildPickupFormSignatureBoxes,
  formatDriverIdDisplay,
  getCutLineLabel
} from './pickupFormDescriptors.js';

export {
  resolvePickupFormDescriptor,
  buildPickupFormSignatureBoxes,
  formatDriverIdDisplay,
  getCutLineLabel
};

// Strict US Letter Portrait (8.5" x 11.0") in PostScript points (72 pt = 1 in)
export const PDF_W = 612;
export const PDF_H = 792;
const PAGE_W = 1700; // Legacy pixel constant preserved for buildPdfFromJpegPages backward compatibility
const PAGE_H = 2200;

const MARGIN_X = 28.8; // 0.4 in
const CONTENT_W = PDF_W - MARGIN_X * 2; // 554.4 pt (7.7 in)
const COMPACT_TOP_START_Y = 26;
const COMPACT_CUT_Y = PDF_H / 2; // 396 pt (exact 50% of 11" US Letter)
const COMPACT_HALF_MAX_H = 342; // 4.75 in max per compact copy (leaves 28 pt around cut line + 26 pt page margin)
const COMPACT_BOTTOM_START_Y = COMPACT_CUT_Y + 28; // 424 pt

// Safe Base64 cap per PDF (~1.8 MB binary) to stay well within Vercel 4.5 MB JSON body & SMTP limits
export const MAX_PDF_BASE64_CHARS = 2_400_000;
const ADAPTIVE_JPEG_QUALITIES = [1.0];

// Standard Adobe AFM glyph widths (1/1000 em) for ASCII 32..126
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
];

const HELVETICA_BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
];

// Unicode -> WinAnsiEncoding byte map for characters above 0x7E
const UNICODE_TO_WINANSI = {
  0x2014: 0x97, // em dash —
  0x2013: 0x96, // en dash –
  0x2022: 0x95, // bullet •
  0x2018: 0x91, // left single quote ‘
  0x2019: 0x92, // right single quote ’
  0x201c: 0x93, // left double quote “
  0x201d: 0x94, // right double quote ”
  0x2026: 0x85, // ellipsis …
  0x2122: 0x99  // trademark ™
};

const isPlaceholderSupplier = (val) => {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'pending assignment' || s === 'pending' || s === 'unassigned' || s === 'warehouse' || s === 'n/a';
};

function sanitizeFilenamePart(val) {
  return String(val || 'RMA').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'RMA';
}

/**
 * Builds the exact ordered list of labeled printable copies (`1..N`) for
 * both Customer Hub and Supplier RTV forms (and Credit Memo Vouchers).
 */
export function buildPickupFormCopiesList({
  ourCopyCount = 1,
  otherCopyCount = 1,
  isCustomerStream = false,
  companyShortLabel = 'PINGCON'
} = {}) {
  const safeOurs = Math.max(0, Math.min(10, parseInt(ourCopyCount, 10) || 0));
  const safeOther = Math.max(0, Math.min(10, parseInt(otherCopyCount, 10) || 0));
  const totalCopies = safeOurs + safeOther;
  if (totalCopies === 0) return [];

  const retainTag = String(companyShortLabel || 'COMPANY').trim().toUpperCase();
  const copies = [];
  let seq = 0;

  for (let i = 0; i < safeOurs; i++) {
    seq += 1;
    const roleLabel = i === 0
      ? `OUR COMPANY COPY (${retainTag} RETAIN)`
      : 'OUR COMPANY COPY (DUPLICATE)';
    copies.push({
      key: `ours-${i}`,
      index: seq,
      total: totalCopies,
      kind: 'ours',
      title: `COPY ${seq} OF ${totalCopies} — ${roleLabel}`,
      shortTitle: i === 0 ? 'OUR COMPANY COPY' : 'OUR COMPANY COPY (DUPLICATE)',
      fileSlug: `Copy-${seq}-Company`
    });
  }

  for (let j = 0; j < safeOther; j++) {
    seq += 1;
    const baseRole = isCustomerStream
      ? 'CUSTOMER COPY'
      : 'SUPPLIER COPY (HAND TO DRIVER)';
    const roleLabel = j === 0
      ? baseRole
      : (isCustomerStream ? 'CUSTOMER COPY (DUPLICATE)' : 'SUPPLIER COPY (DUPLICATE)');
    copies.push({
      key: `other-${j}`,
      index: seq,
      total: totalCopies,
      kind: 'other',
      title: `COPY ${seq} OF ${totalCopies} — ${roleLabel}`,
      shortTitle: j === 0
        ? (isCustomerStream ? 'CUSTOMER COPY' : "SUPPLIER DRIVER'S COPY")
        : (isCustomerStream ? 'CUSTOMER COPY (DUPLICATE)' : 'SUPPLIER COPY (DUPLICATE)'),
      fileSlug: `Copy-${seq}-${isCustomerStream ? 'Customer' : 'Supplier'}`
    });
  }

  return copies;
}

function uint8ToBase64(bytes) {
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

function asciiToBytes(str) {
  const len = str.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function fmtNum(n) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

// Convert top-down Y (0 = top of US Letter page) to PDF bottom-up Y
function py(topY) {
  return PDF_H - topY;
}

function getCharWidth1000(code, fontKey) {
  if (fontKey === 'F3' || fontKey === 'F4') return 600; // Courier / Courier-Bold monospace
  if (fontKey === 'F5') return 790; // ZapfDingbats scissors glyph
  const table = fontKey === 'F2' ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  if (code >= 32 && code <= 126) return table[code - 32];
  if (code === 0x20b1) return (fontKey === 'F2' ? 667 : 667) + 40; // Vector Peso ₱
  if (code === 0x2014) return 1000; // —
  if (code === 0x2013) return 556;  // –
  if (code === 0x2022) return 350;  // •
  if (code === 0x00d7) return 584;  // ×
  if (code === 0x2018 || code === 0x2019) return fontKey === 'F2' ? 278 : 222;
  if (code === 0x201c || code === 0x201d) return fontKey === 'F2' ? 500 : 333;
  if (code === 0x00f1) return fontKey === 'F2' ? 611 : 556; // ñ
  if (code === 0x00d1) return 722; // Ñ
  return 556;
}

function measureVectorText(text, fontKey = 'F1', fontSize = 10) {
  const str = String(text ?? '');
  let total = 0;
  for (let i = 0; i < str.length; i++) {
    total += getCharWidth1000(str.charCodeAt(i), fontKey);
  }
  return (total / 1000) * fontSize;
}

function wrapVectorText(text, fontKey, fontSize, maxWidth) {
  const str = String(text ?? '');
  if (!str) return [''];
  const paragraphs = str.split(/\r?\n/);
  const lines = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureVectorText(candidate, fontKey, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (measureVectorText(word, fontKey, fontSize) <= maxWidth) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            if (measureVectorText(chunk + ch, fontKey, fontSize) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function encodePdfWinAnsiLiteral(str) {
  let out = '(';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    let b;
    if (code >= 0x20 && code <= 0x7e) {
      b = code;
    } else if (UNICODE_TO_WINANSI[code] !== undefined) {
      b = UNICODE_TO_WINANSI[code];
    } else if (code >= 0xa0 && code <= 0xff) {
      b = code;
    } else {
      b = 0x3f; // '?'
    }
    if (b === 0x28 || b === 0x29 || b === 0x5c) {
      out += '\\' + String.fromCharCode(b);
    } else if (b >= 0x20 && b <= 0x7e) {
      out += String.fromCharCode(b);
    } else {
      out += '\\' + b.toString(8).padStart(3, '0');
    }
  }
  out += ')';
  return out;
}

/**
 * Draws crisp vector text at top-down coordinates (x, topY).
 * Handles alignment ('left' | 'center' | 'right'), optional horizontal auto-fit (`maxWidth`),
 * and renders `₱` (U+20B1) as a razor-sharp vector P with dual horizontal crossbars.
 */
function drawVectorText(ops, text, x, topY, {
  font = 'F1',
  size = 9,
  align = 'left',
  maxWidth = null
} = {}) {
  const str = String(text ?? '');
  if (!str) return;

  let effectiveSize = size;
  let measuredW = measureVectorText(str, font, effectiveSize);
  if (maxWidth && measuredW > maxWidth && measuredW > 0) {
    effectiveSize = Math.max(4.5, size * (maxWidth / measuredW));
    measuredW = measureVectorText(str, font, effectiveSize);
  }

  let drawX = x;
  if (align === 'center') drawX = x - measuredW / 2;
  else if (align === 'right') drawX = x - measuredW;

  // Baseline sits ~0.78 * fontSize below topY for standard Helvetica/Courier cap-height alignment
  const baselineY = py(topY + effectiveSize * 0.78);

  if (!str.includes('\u20B1')) {
    ops.push(`BT /${font} ${fmtNum(effectiveSize)} Tf 1 0 0 1 ${fmtNum(drawX)} ${fmtNum(baselineY)} Tm ${encodePdfWinAnsiLiteral(str)} Tj ET`);
    return;
  }

  // Split around Philippine Peso sign ₱ (U+20B1) and draw crisp vector P + dual crossbars inline
  const segments = str.split('\u20B1');
  const isBold = font === 'F2' || font === 'F4';
  const pGlyphW = (getCharWidth1000(80, font) / 1000) * effectiveSize; // 'P'
  const pesoAdvance = (getCharWidth1000(0x20b1, font) / 1000) * effectiveSize;
  const barThickness = Math.max(0.42, effectiveSize * (isBold ? 0.078 : 0.062));
  let curX = drawX;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg) {
      ops.push(`BT /${font} ${fmtNum(effectiveSize)} Tf 1 0 0 1 ${fmtNum(curX)} ${fmtNum(baselineY)} Tm ${encodePdfWinAnsiLiteral(seg)} Tj ET`);
      curX += measureVectorText(seg, font, effectiveSize);
    }
    if (i < segments.length - 1) {
      ops.push(`BT /${font} ${fmtNum(effectiveSize)} Tf 1 0 0 1 ${fmtNum(curX)} ${fmtNum(baselineY)} Tm (P) Tj ET`);
      const barX1 = curX - effectiveSize * 0.05;
      const barX2 = curX + pGlyphW + effectiveSize * 0.03;
      const bar1Y = baselineY + effectiveSize * 0.56;
      const bar2Y = baselineY + effectiveSize * 0.42;
      ops.push(
        `q ${fmtNum(barThickness)} w 0 G ` +
        `${fmtNum(barX1)} ${fmtNum(bar1Y)} m ${fmtNum(barX2)} ${fmtNum(bar1Y)} l S ` +
        `${fmtNum(barX1)} ${fmtNum(bar2Y)} m ${fmtNum(barX2)} ${fmtNum(bar2Y)} l S Q`
      );
      curX += pesoAdvance;
    }
  }
}

function drawRect(ops, x, topY, w, h, lineWidth = 1.0, fillWhite = false) {
  const bottomY = py(topY + h);
  if (fillWhite) {
    ops.push(`q 1 g ${fmtNum(x)} ${fmtNum(bottomY)} ${fmtNum(w)} ${fmtNum(h)} re f Q`);
  }
  if (lineWidth > 0) {
    ops.push(`q ${fmtNum(lineWidth)} w 0 G ${fmtNum(x)} ${fmtNum(bottomY)} ${fmtNum(w)} ${fmtNum(h)} re S Q`);
  }
}

function drawDashedRect(ops, x, topY, w, h, lineWidth = 0.9, dash = [3, 2], fillWhite = true) {
  const bottomY = py(topY + h);
  if (fillWhite) {
    ops.push(`q 1 g ${fmtNum(x)} ${fmtNum(bottomY)} ${fmtNum(w)} ${fmtNum(h)} re f Q`);
  }
  ops.push(`q ${fmtNum(lineWidth)} w [${dash.join(' ')}] 0 d 0 G ${fmtNum(x)} ${fmtNum(bottomY)} ${fmtNum(w)} ${fmtNum(h)} re S Q`);
}

function drawLine(ops, x1, topY1, x2, topY2, lineWidth = 1.0) {
  ops.push(`q ${fmtNum(lineWidth)} w 0 G ${fmtNum(x1)} ${fmtNum(py(topY1))} m ${fmtNum(x2)} ${fmtNum(py(topY2))} l S Q`);
}

function drawDashedLine(ops, x1, topY1, x2, topY2, lineWidth = 1.1, dash = [4, 3]) {
  ops.push(`q ${fmtNum(lineWidth)} w [${dash.join(' ')}] 0 d 0 G ${fmtNum(x1)} ${fmtNum(py(topY1))} m ${fmtNum(x2)} ${fmtNum(py(topY2))} l S Q`);
}

/**
 * Assemble valid PDF 1.4 vector document bytes from an array of PDF content streams (612x792 US Letter).
 * Uses built-in Type 1 vector fonts (/F1 Helvetica, /F2 Helvetica-Bold, /F3 Courier, /F4 Courier-Bold, /F5 ZapfDingbats).
 * Exported for deterministic unit verification in Node.
 */
export function buildVectorPdfDocument(pageStreams = []) {
  if (!Array.isArray(pageStreams) || pageStreams.length === 0) {
    return new Uint8Array(0);
  }

  const parts = [];
  let byteLen = 0;
  const pushBytes = (u8) => {
    parts.push(u8);
    byteLen += u8.length;
  };
  const pushStr = (str) => pushBytes(asciiToBytes(str));

  // Header + binary marker recommended by PDF 1.4 specification
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object allocation:
  // 1 = Catalog, 2 = Pages, 3..7 = Shared Fonts (/F1../F5)
  // For each page i: pageObjId = 8 + i*2, contentObjId = 9 + i*2
  const pageCount = pageStreams.length;
  const totalObjs = 7 + pageCount * 2;
  const offsets = new Array(totalObjs + 1).fill(0);

  const pageKidsRefs = [];
  for (let i = 0; i < pageCount; i++) {
    pageKidsRefs.push(`${8 + i * 2} 0 R`);
  }

  offsets[1] = byteLen;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = byteLen;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${pageKidsRefs.join(' ')} ] /Count ${pageCount} >>\nendobj\n`);

  offsets[3] = byteLen;
  pushStr('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');

  offsets[4] = byteLen;
  pushStr('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');

  offsets[5] = byteLen;
  pushStr('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n');

  offsets[6] = byteLen;
  pushStr('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');

  offsets[7] = byteLen;
  pushStr('7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>\nendobj\n');

  const fontResDict = '/Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R /F5 7 0 R >>';

  for (let i = 0; i < pageCount; i++) {
    const streamStr = String(pageStreams[i] || '');
    const streamBytes = asciiToBytes(streamStr);
    const pageObjId = 8 + i * 2;
    const contentObjId = 9 + i * 2;

    offsets[pageObjId] = byteLen;
    pushStr(
      `${pageObjId} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] ` +
      `/Resources << ${fontResDict} >> ` +
      `/Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    offsets[contentObjId] = byteLen;
    pushStr(`${contentObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = byteLen;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjs; id++) {
    const offStr = String(offsets[id]).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], pos);
    pos += parts[i].length;
  }
  return out;
}

/**
 * Legacy helper preserved for backward compatibility with existing unit tests.
 */
export function buildPdfFromJpegPages(jpegBytePages = [], widthPx = PAGE_W, heightPx = PAGE_H) {
  if (!Array.isArray(jpegBytePages) || jpegBytePages.length === 0) {
    return new Uint8Array(0);
  }

  const encoder = new TextEncoder();
  const parts = [];
  let byteLen = 0;
  const pushBytes = (u8) => {
    parts.push(u8);
    byteLen += u8.length;
  };
  const pushStr = (str) => pushBytes(encoder.encode(str));

  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const pageCount = jpegBytePages.length;
  const totalObjs = 2 + pageCount * 3;
  const offsets = new Array(totalObjs + 1).fill(0);

  const pageKidsRefs = [];
  for (let i = 0; i < pageCount; i++) {
    pageKidsRefs.push(`${3 + i * 3} 0 R`);
  }

  offsets[1] = byteLen;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = byteLen;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${pageKidsRefs.join(' ')} ] /Count ${pageCount} >>\nendobj\n`);

  for (let i = 0; i < pageCount; i++) {
    const jpegBytes = jpegBytePages[i];
    const pageObjId = 3 + i * 3;
    const imgObjId = 4 + i * 3;
    const contentObjId = 5 + i * 3;
    const imName = `/Im${i + 1}`;

    offsets[pageObjId] = byteLen;
    pushStr(
      `${pageObjId} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] ` +
      `/Resources << /XObject << ${imName} ${imgObjId} 0 R >> >> ` +
      `/Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    offsets[imgObjId] = byteLen;
    pushStr(
      `${imgObjId} 0 obj\n` +
      `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\n` +
      `stream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');

    const contentStream = `q\n${PDF_W} 0 0 ${PDF_H} 0 0 cm\n${imName} Do\nQ\n`;
    offsets[contentObjId] = byteLen;
    pushStr(
      `${contentObjId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
    );
  }

  const xrefOffset = byteLen;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjs; id++) {
    const offStr = String(offsets[id]).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], pos);
    pos += parts[i].length;
  }
  return out;
}

/**
 * Pure chunk planner for splitting oversized multi-page PDF attachments into clean
 * per-copy or per-part chunks when a single PDF exceeds `maxBase64Chars`.
 * Exported for deterministic Node unit testing.
 */
export function planPdfAttachmentChunks(copyGroups = [], encodePagesFn, maxBase64Chars = MAX_PDF_BASE64_CHARS) {
  const allPages = copyGroups.flatMap((g) => g.pages || []);
  if (allPages.length === 0) return [];

  const tryEncodeAdaptive = (pages) => {
    let best = null;
    for (const q of ADAPTIVE_JPEG_QUALITIES) {
      const content = encodePagesFn(pages, q);
      best = { content, quality: q };
      if (content.length <= maxBase64Chars) {
        return { ...best, fits: true };
      }
    }
    return { ...(best || { content: '', quality: ADAPTIVE_JPEG_QUALITIES[ADAPTIVE_JPEG_QUALITIES.length - 1] }), fits: false };
  };

  // 1. Default: single multi-page PDF containing all copies
  const singleAttempt = tryEncodeAdaptive(allPages);
  if (singleAttempt.fits || (copyGroups.length === 1 && allPages.length === 1)) {
    return [
      {
        suffix: '',
        content: singleAttempt.content,
        pageCount: allPages.length
      }
    ];
  }

  // 2. Overflow fallback: split per copy first, then by page chunks if an individual copy still overflows
  const chunks = [];
  copyGroups.forEach((group, groupIdx) => {
    const pages = Array.isArray(group.pages) ? group.pages : [];
    if (pages.length === 0) return;
    const copySlug = group.fileSlug || `Copy-${groupIdx + 1}`;
    const copyAttempt = tryEncodeAdaptive(pages);
    if (copyAttempt.fits || pages.length === 1) {
      chunks.push({
        suffix: `-${copySlug}`,
        content: copyAttempt.content,
        pageCount: pages.length
      });
      return;
    }

    // Sub-split a single large copy into balanced page parts that fit within maxBase64Chars
    const subParts = [];
    let cursor = 0;
    while (cursor < pages.length) {
      let end = pages.length;
      let chosen = null;
      while (end > cursor) {
        const slice = pages.slice(cursor, end);
        const attempt = tryEncodeAdaptive(slice);
        if (attempt.fits || slice.length === 1) {
          chosen = { content: attempt.content, pageCount: slice.length };
          break;
        }
        end = cursor + Math.max(1, Math.floor((end - cursor) / 2));
      }
      subParts.push(chosen);
      cursor = end;
    }

    subParts.forEach((part, partIdx) => {
      chunks.push({
        suffix: `-${copySlug}-Part-${partIdx + 1}-of-${subParts.length}`,
        content: part.content,
        pageCount: part.pageCount
      });
    });
  });

  return chunks;
}

function measureBadgeWidth(text, fontSize = 7.5, compact = false) {
  const padX = compact ? 4.5 : 6.0;
  return measureVectorText(text, 'F2', fontSize) + padX * 2;
}

function drawBadge(ops, x, topY, text, fontSize = 7.5, compact = false) {
  const padX = compact ? 4.5 : 6.0;
  const h = compact ? 12.5 : 14.5;
  const w = measureVectorText(text, 'F2', fontSize) + padX * 2;
  drawRect(ops, x, topY, w, h, 1.05, true);
  drawVectorText(ops, text, x + w / 2, topY + (h - fontSize) / 2 - 0.3, {
    font: 'F2',
    size: fontSize,
    align: 'center'
  });
  return { w, h };
}

/**
 * Computes exact point-level geometry for the Header + Party/Meta block so both drawing and
 * compact-vs-full-page overflow detection share one exact source of truth.
 */
function measureHeaderAndMetaLayout(boxWidth, copyTitle, info, compact = false) {
  const padX = compact ? 12 : 14;
  const padY = compact ? 9 : 12;
  const innerW = boxWidth - padX * 2;
  const leftMaxW = innerW * 0.67;
  const rightMaxW = innerW * 0.32;
  const colHalf = innerW / 2;

  const fallbackProfile = resolveCompanyProfile(info.ourCompanyName);
  const companyName = info.ourCompanyName || fallbackProfile.name;
  const companyAddress = info.ourCompanyAddress || fallbackProfile.address;

  const companyFontSize = compact ? 9.5 : 11;
  const addressFontSize = compact ? 6.8 : 7.8;
  const addressLines = wrapVectorText(companyAddress, 'F1', addressFontSize, leftMaxW).slice(0, 2);
  const addressLineH = compact ? 8.2 : 10;
  const companyBlockH = (compact ? 11 : 13.5) + addressLines.length * addressLineH;

  const badgeFontSize = compact ? 6.6 : 7.6;
  const badgeH = compact ? 12.5 : 14.5;
  const badgeGapX = 4;
  const badgeGapY = 3;
  const badgeTexts = [copyTitle.toUpperCase()];
  if (info.batchCount > 1) badgeTexts.push(`BATCH (${info.batchCount} RMAs)`);
  if (info.isTest) badgeTexts.push('[TEST MODE RECORD]');

  const badgeRows = [];
  let currentRow = [];
  let rowW = 0;
  for (const text of badgeTexts) {
    const bw = measureBadgeWidth(text, badgeFontSize, compact);
    if (currentRow.length > 0 && rowW + badgeGapX + bw > leftMaxW) {
      badgeRows.push({ items: currentRow, totalW: rowW });
      currentRow = [];
      rowW = 0;
    }
    currentRow.push({ text, w: bw, h: badgeH });
    rowW = currentRow.length === 1 ? bw : rowW + badgeGapX + bw;
  }
  if (currentRow.length > 0) {
    badgeRows.push({ items: currentRow, totalW: rowW });
  }
  const badgesTotalH = badgeRows.length * badgeH + Math.max(0, badgeRows.length - 1) * badgeGapY;

  const titleFontSize = compact ? 9.8 : 11.5;
  const titleLines = wrapVectorText(info.formHeaderTitle, 'F2', titleFontSize, leftMaxW);
  const titleLineH = compact ? 12 : 14;
  const titleBlockH = titleLines.length * titleLineH;

  const purposeFontSize = compact ? 7.8 : 8.8;
  const purposeLines = wrapVectorText(`Purpose: ${info.claimPurposeLabel}`, 'F2', purposeFontSize, leftMaxW).slice(0, 2);
  const purposeLineH = compact ? 9.8 : 11.2;
  const purposeBlockH = purposeLines.length * purposeLineH;

  const leftHeaderH =
    companyBlockH +
    (compact ? 4 : 5) +
    badgesTotalH +
    (compact ? 5 : 6) +
    titleBlockH +
    (compact ? 2.5 : 3.5) +
    purposeBlockH;
  const rightHeaderH = compact ? 38 : 44;
  const headerH = Math.max(leftHeaderH, rightHeaderH) + (compact ? 6 : 8);

  // Meta box measurements (centered columns matching docs/from save as pdf in print.pdf)
  const emailSummary = [
    info.supplierEmailTo ? `To: ${info.supplierEmailTo}` : '',
    info.supplierEmailCc ? `CC: ${info.supplierEmailCc}` : ''
  ].filter(Boolean).join(' • ');

  const labelFontSize = compact ? 6.8 : 7.5;
  const partyFontSize = compact ? 9.5 : 10.8;
  const partyNameLines = wrapVectorText(info.supplierName, 'F2', partyFontSize, colHalf - 16).slice(0, 2);
  const partyLineH = compact ? 11.2 : 13;

  const emailFontSize = compact ? 6.5 : 7.2;
  const emailLines = emailSummary ? wrapVectorText(emailSummary, 'F3', emailFontSize, colHalf - 16).slice(0, 2) : [];
  const emailLineH = compact ? 8.2 : 9.2;

  const addrFontSize = compact ? 8.2 : 9.2;
  const addrLines = info.isCustomerStream
    ? wrapVectorText(info.customerAddress || '_______________________________', 'F2', addrFontSize, colHalf - 16).slice(0, 2)
    : [];
  const addrLineH = compact ? 10 : 11.5;

  const leftRow1ContentH = 13 + partyNameLines.length * partyLineH + (emailLines.length > 0 ? 2 + emailLines.length * emailLineH : 0) + 4;
  const rightRow1ContentH = info.isCustomerStream
    ? (13 + addrLines.length * addrLineH + 4)
    : (compact ? 25 : 30);
  const row1H = Math.max(compact ? 25 : 32, leftRow1ContentH, rightRow1ContentH);
  const row2H = compact ? 23.5 : 29;
  const row3H = compact ? 24.5 : 31;
  const metaBoxH = info.isCustomerStream ? (row1H + row3H) : (row1H + row2H + row3H);
  const afterDividerGap = compact ? 6 : 9;
  const afterMetaGap = compact ? 6 : 10;

  return {
    padX,
    padY,
    innerW,
    leftMaxW,
    rightMaxW,
    colHalf,
    companyName,
    companyFontSize,
    addressFontSize,
    addressLines,
    addressLineH,
    companyBlockH,
    badgeFontSize,
    badgeH,
    badgeGapX,
    badgeGapY,
    badgeRows,
    badgesTotalH,
    titleFontSize,
    titleLines,
    titleLineH,
    purposeFontSize,
    purposeLines,
    purposeLineH,
    headerH,
    labelFontSize,
    partyFontSize,
    partyNameLines,
    partyLineH,
    emailFontSize,
    emailLines,
    emailLineH,
    addrFontSize,
    addrLines,
    addrLineH,
    row1H,
    row2H,
    row3H,
    metaBoxH,
    afterDividerGap,
    afterMetaGap,
    totalHeight: headerH + afterDividerGap + metaBoxH + afterMetaGap
  };
}

function drawCopyHeaderAndMeta(ops, startX, startY, boxWidth, copyTitle, info, compact = false) {
  const layout = measureHeaderAndMetaLayout(boxWidth, copyTitle, info, compact);
  const {
    padX,
    innerW,
    leftMaxW,
    rightMaxW,
    colHalf,
    companyName,
    companyFontSize,
    addressFontSize,
    addressLines,
    addressLineH,
    companyBlockH,
    badgeFontSize,
    badgeH,
    badgeGapX,
    badgeGapY,
    badgeRows,
    badgesTotalH,
    titleFontSize,
    titleLines,
    titleLineH,
    purposeFontSize,
    purposeLines,
    purposeLineH,
    headerH,
    labelFontSize,
    partyFontSize,
    partyNameLines,
    partyLineH,
    emailFontSize,
    emailLines,
    emailLineH,
    addrFontSize,
    addrLines,
    addrLineH,
    row1H,
    row2H,
    row3H,
    metaBoxH,
    afterDividerGap,
    afterMetaGap
  } = layout;

  const innerX = startX + padX;
  const leftCenterX = innerX + leftMaxW / 2;
  const y = startY;

  // Company letterhead centered in left block (matching docs/from save as pdf in print.pdf)
  drawVectorText(ops, companyName.toUpperCase(), leftCenterX, y, {
    font: 'F2',
    size: companyFontSize,
    align: 'center',
    maxWidth: leftMaxW
  });
  addressLines.forEach((line, idx) => {
    drawVectorText(ops, line, leftCenterX, y + (compact ? 11.5 : 13.5) + idx * addressLineH, {
      font: 'F1',
      size: addressFontSize,
      align: 'center',
      maxWidth: leftMaxW
    });
  });

  // Top-right metadata block (right-aligned)
  const rightEdgeX = innerX + innerW;
  drawVectorText(ops, info.refLineLabel, rightEdgeX, y, {
    font: 'F4',
    size: compact ? 7.8 : 8.8,
    align: 'right',
    maxWidth: rightMaxW
  });
  drawVectorText(
    ops,
    info.batchCount > 1 ? `Batch (${info.batchCount} RMAs)` : `RMA #: ${info.rmaNumber}`,
    rightEdgeX,
    y + (compact ? 11.5 : 13),
    {
      font: 'F4',
      size: compact ? 9.5 : 11,
      align: 'right',
      maxWidth: rightMaxW
    }
  );
  const slotCount = info.photoSlotCount ?? info.photoCount ?? 0;
  const totalPhotos = info.photoTotalCount ?? slotCount;
  const photoSummaryLabel = totalPhotos > 0 && totalPhotos !== slotCount
    ? `${slotCount}/5 Cats (${totalPhotos} Photos) Verified`
    : `${slotCount}/5 Drive Photos Verified`;
  const statusLine = info.isCustomerStream
    ? (info.formattedTime || info.preparedDateTime || '')
    : `${info.formattedTime ? `${info.formattedTime} • ` : ''}${photoSummaryLabel}`;
  drawVectorText(ops, statusLine, rightEdgeX, y + (compact ? 24 : 27.5), {
    font: 'F2',
    size: compact ? 6.8 : 7.6,
    align: 'right',
    maxWidth: rightMaxW
  });

  // Badges row (left-aligned starting at innerX, matching docs/from save as pdf in print.pdf)
  let badgeY = y + companyBlockH + (compact ? 4 : 5);
  badgeRows.forEach((row) => {
    let bx = innerX;
    row.items.forEach((item) => {
      drawBadge(ops, bx, badgeY, item.text, badgeFontSize, compact);
      bx += item.w + badgeGapX;
    });
    badgeY += badgeH + badgeGapY;
  });

  // Form Title & Purpose centered under left column
  const titleStartY = y + companyBlockH + (compact ? 4 : 5) + badgesTotalH + (compact ? 5 : 6);
  titleLines.forEach((line, idx) => {
    drawVectorText(ops, line, leftCenterX, titleStartY + idx * titleLineH, {
      font: 'F2',
      size: titleFontSize,
      align: 'center',
      maxWidth: leftMaxW
    });
  });
  const purposeStartY = titleStartY + titleLines.length * titleLineH + (compact ? 2.5 : 3.5);
  purposeLines.forEach((line, idx) => {
    drawVectorText(ops, line, leftCenterX, purposeStartY + idx * purposeLineH, {
      font: 'F2',
      size: purposeFontSize,
      align: 'center',
      maxWidth: leftMaxW
    });
  });

  // Solid 1.5 pt horizontal header divider
  const dividerY = startY + headerH;
  drawLine(ops, innerX, dividerY, innerX + innerW, dividerY, 1.4);

  // Party & Logistics Meta Box (1 pt solid black border, centered 2-column grid matching print reference)
  const boxX = innerX;
  const boxY = dividerY + afterDividerGap;
  const boxW = innerW;
  const leftColCenter = boxX + colHalf / 2;
  const rightColCenter = boxX + colHalf + colHalf / 2;

  drawRect(ops, boxX, boxY, boxW, metaBoxH, 0.9, false);

  // Row 1 Labels
  drawVectorText(
    ops,
    info.partyFieldLabel || (info.isCustomerStream ? 'CUSTOMER / STORE / ORGANIZATION NAME' : 'SUPPLIER COMPANY NAME'),
    leftColCenter,
    boxY + 4,
    { font: 'F2', size: labelFontSize, align: 'center', maxWidth: colHalf - 12 }
  );
  drawVectorText(
    ops,
    info.isCustomerStream ? 'CUSTOMER ADDRESS / BRANCH' : 'TRUCK PLATE #',
    rightColCenter,
    boxY + 4,
    { font: 'F2', size: labelFontSize, align: 'center', maxWidth: colHalf - 12 }
  );

  // Row 1 Left Value: Party Name + optional emails
  partyNameLines.forEach((line, idx) => {
    drawVectorText(ops, line, leftColCenter, boxY + 13.5 + idx * partyLineH, {
      font: 'F2',
      size: partyFontSize,
      align: 'center',
      maxWidth: colHalf - 14
    });
  });
  if (emailLines.length > 0) {
    const emailStartY = boxY + 13.5 + partyNameLines.length * partyLineH + 1.5;
    emailLines.forEach((line, idx) => {
      drawVectorText(ops, line, leftColCenter, emailStartY + idx * emailLineH, {
        font: 'F3',
        size: emailFontSize,
        align: 'center',
        maxWidth: colHalf - 14
      });
    });
  }

  if (info.isCustomerStream) {
    // Row 1 Right Value: Customer Address / Branch
    addrLines.forEach((line, idx) => {
      drawVectorText(ops, line, rightColCenter, boxY + 13.5 + idx * addrLineH, {
        font: 'F2',
        size: addrFontSize,
        align: 'center',
        maxWidth: colHalf - 14
      });
    });

    // Horizontal divider before Row 2
    const custR2Y = boxY + row1H;
    drawLine(ops, boxX, custR2Y, boxX + boxW, custR2Y, 0.75);

    drawVectorText(ops, 'DATE & TIME (YYYY-MM-DD HH:MM)', leftColCenter, custR2Y + 4, {
      font: 'F2',
      size: labelFontSize,
      align: 'center',
      maxWidth: colHalf - 12
    });
    drawVectorText(ops, 'PROCESSED BY', rightColCenter, custR2Y + 4, {
      font: 'F2',
      size: labelFontSize,
      align: 'center',
      maxWidth: colHalf - 12
    });

    const custDateText = info.handoverDateTime || info.preparedDateTime || '________________________';
    drawVectorText(ops, custDateText, leftColCenter, custR2Y + 14.5, {
      font: 'F4',
      size: compact ? 8.2 : 9.2,
      align: 'center',
      maxWidth: colHalf - 14
    });
    drawVectorText(ops, info.preparedBy || '_______________________________', rightColCenter, custR2Y + 14.5, {
      font: 'F2',
      size: compact ? 8.5 : 9.5,
      align: 'center',
      maxWidth: colHalf - 14
    });

    return boxY + metaBoxH + afterMetaGap;
  }

  // Supplier RTV Row 1 Right Value: Truck Plate #
  drawVectorText(ops, info.truckPlate || '__________________________', rightColCenter, boxY + 14, {
    font: 'F4',
    size: compact ? 8.5 : 9.5,
    align: 'center',
    maxWidth: colHalf - 14
  });

  // Supplier RTV Row 2: Driver Name | Valid PH Gov't / Legal ID #
  const r2Y = boxY + row1H;
  drawVectorText(ops, 'DRIVER / REPRESENTATIVE NAME', leftColCenter, r2Y + 3, {
    font: 'F2',
    size: labelFontSize,
    align: 'center',
    maxWidth: colHalf - 12
  });
  drawVectorText(ops, "VALID PH GOV'T / LEGAL ID #", rightColCenter, r2Y + 3, {
    font: 'F2',
    size: labelFontSize,
    align: 'center',
    maxWidth: colHalf - 12
  });
  drawVectorText(ops, info.driverName || '_______________________________', leftColCenter, r2Y + 12.5, {
    font: 'F2',
    size: compact ? 8.5 : 9.5,
    align: 'center',
    maxWidth: colHalf - 14
  });
  const idDisplay = formatDriverIdDisplay(info.driverIdType, info.driverLicense);
  drawVectorText(ops, idDisplay, rightColCenter, r2Y + 12.5, {
    font: 'F4',
    size: compact ? 8.2 : 9.0,
    align: 'center',
    maxWidth: colHalf - 14
  });

  // Supplier RTV Row 3: Pickup Date & Time | Driver Contact # (write-in lines)
  const r3Y = r2Y + row2H;
  drawLine(ops, boxX + 8, r3Y, boxX + colHalf - 8, r3Y, 0.75);
  drawLine(ops, boxX + colHalf + 8, r3Y, boxX + boxW - 8, r3Y, 0.75);

  drawVectorText(ops, 'PICKUP DATE & TIME (YYYY-MM-DD HH:MM) (DRIVER WRITES)', leftColCenter, r3Y + 4, {
    font: 'F2',
    size: labelFontSize,
    align: 'center',
    maxWidth: colHalf - 14
  });
  drawVectorText(ops, 'DRIVER CONTACT # (DRIVER WRITES)', rightColCenter, r3Y + 4, {
    font: 'F2',
    size: labelFontSize,
    align: 'center',
    maxWidth: colHalf - 14
  });

  const writeLineY = r3Y + row3H - 5;
  drawLine(ops, boxX + 8, writeLineY, boxX + colHalf - 8, writeLineY, 0.8);
  drawLine(ops, boxX + colHalf + 8, writeLineY, boxX + boxW - 8, writeLineY, 0.8);

  return boxY + metaBoxH + afterMetaGap;
}

function getTableColumns(width) {
  const w0 = 20;
  const w2 = 96;
  const w3 = 104;
  const w4 = 84;
  const w5 = 84;
  const w1 = width - (w0 + w2 + w3 + w4 + w5);
  return [
    { x: 0, w: w0, label: '#', align: 'center' },
    { x: w0, w: w1, label: 'ITEM DESCRIPTION / SKU', align: 'left' },
    { x: w0 + w1, w: w2, label: 'EXPIRY DATE (YYYY-MM-DD)', align: 'center' },
    { x: w0 + w1 + w2, w: w3, label: 'QTY (CONVERTED TO PCS)', align: 'right' },
    { x: w0 + w1 + w2 + w3, w: w4, label: 'UNIT PRICE (W/ 12% VAT)', align: 'right' },
    { x: w0 + w1 + w2 + w3 + w4, w: w5, label: 'LINE TOTAL (W/ 12% VAT)', align: 'right' }
  ];
}

function drawTableHeader(ops, tableX, topY, tableW, cols, compact = false) {
  const h = compact ? 18 : 21;
  const fontSize = compact ? 6.6 : 7.2;
  drawRect(ops, tableX, topY, tableW, h, 0.9, false);
  // Stronger bottom header border matching print reference
  drawLine(ops, tableX, topY + h, tableX + tableW, topY + h, 1.3);

  cols.forEach((c, idx) => {
    const cx = tableX + c.x;
    if (idx > 0) {
      drawLine(ops, cx, topY, cx, topY + h, 0.75);
    }
    const textX = c.align === 'center' ? cx + c.w / 2 : (c.align === 'right' ? cx + c.w - 4 : cx + 4);
    drawVectorText(ops, c.label, textX, topY + (h - fontSize) / 2 - 0.2, {
      font: 'F2',
      size: fontSize,
      align: c.align,
      maxWidth: c.w - 7
    });
  });

  return topY + h;
}

function measureItemRowHeight(it, cols, compact = false, showRmaLine = false) {
  const nameFontSize = compact ? 8.2 : 9.0;
  const lineH = compact ? 10.2 : 11.4;
  const nameLines = wrapVectorText(it.name, 'F2', nameFontSize, cols[1].w - 9);
  const skuH = compact ? 9.5 : 10.5;

  let extraRmaH = 0;
  if (showRmaLine && Array.isArray(it.rmaNumbers) && it.rmaNumbers.length > 0) {
    const rmaText = it.rmaNumbers.length > 1 ? `RMAs: ${it.rmaNumbers.join(', ')}` : `RMA: ${it.rmaNumbers[0]}`;
    const rmaLines = wrapVectorText(rmaText, 'F4', compact ? 6.6 : 7.2, cols[1].w - 9);
    extraRmaH = rmaLines.length * (compact ? 8.5 : 9.5);
  }
  return Math.max(compact ? 24 : 28, 7 + nameLines.length * lineH + skuH + extraRmaH + 3);
}

function drawItemRow(ops, tableX, topY, tableW, cols, it, rowH, compact = false, showRmaLine = false) {
  drawRect(ops, tableX, topY, tableW, rowH, 0.75, false);

  cols.forEach((c, idx) => {
    if (idx > 0) {
      drawLine(ops, tableX + c.x, topY, tableX + c.x, topY + rowH, 0.75);
    }
  });

  const cellTopY = topY + 4;
  const numFontSize = compact ? 8.0 : 8.8;

  // Col 0: #
  drawVectorText(ops, String(it.idx), tableX + cols[0].x + cols[0].w / 2, cellTopY, {
    font: 'F3',
    size: numFontSize,
    align: 'center',
    maxWidth: cols[0].w - 4
  });

  // Col 1: Description + SKU + optional RMAs
  const nameFontSize = compact ? 8.2 : 9.0;
  const lineH = compact ? 10.2 : 11.4;
  const nameLines = wrapVectorText(it.name, 'F2', nameFontSize, cols[1].w - 9);
  nameLines.forEach((ln, i) => {
    drawVectorText(ops, ln, tableX + cols[1].x + 4.5, cellTopY + i * lineH, {
      font: 'F2',
      size: nameFontSize,
      align: 'left',
      maxWidth: cols[1].w - 8
    });
  });

  let subY = cellTopY + nameLines.length * lineH + 1;
  drawVectorText(ops, `SKU: ${it.sku}`, tableX + cols[1].x + 4.5, subY, {
    font: 'F3',
    size: compact ? 6.8 : 7.4,
    align: 'left',
    maxWidth: cols[1].w - 8
  });

  if (showRmaLine && Array.isArray(it.rmaNumbers) && it.rmaNumbers.length > 0) {
    subY += compact ? 8.8 : 9.8;
    const rmaText = it.rmaNumbers.length > 1 ? `RMAs: ${it.rmaNumbers.join(', ')}` : `RMA: ${it.rmaNumbers[0]}`;
    const rmaLines = wrapVectorText(rmaText, 'F4', compact ? 6.6 : 7.2, cols[1].w - 9);
    rmaLines.forEach((ln, idx) => {
      drawVectorText(ops, ln, tableX + cols[1].x + 4.5, subY + idx * (compact ? 8.5 : 9.5), {
        font: 'F4',
        size: compact ? 6.6 : 7.2,
        align: 'left',
        maxWidth: cols[1].w - 8
      });
    });
  }

  // Col 2: Expiry Date
  drawVectorText(ops, it.expiry, tableX + cols[2].x + cols[2].w / 2, cellTopY, {
    font: 'F3',
    size: numFontSize,
    align: 'center',
    maxWidth: cols[2].w - 6
  });

  // Col 3: Qty (Converted to Pcs)
  const qtyText = it.isCaseUnit && it.piecesPerCase > 1
    ? `${it.totalPieces.toLocaleString()} pcs (${it.rawQty} ${it.unitName} × ${it.piecesPerCase})`
    : `${it.totalPieces.toLocaleString()} ${it.unitName === 'pc' || it.totalPieces === 1 ? 'pc' : 'pcs'}`;
  drawVectorText(ops, qtyText, tableX + cols[3].x + cols[3].w - 4.5, cellTopY, {
    font: 'F4',
    size: numFontSize,
    align: 'right',
    maxWidth: cols[3].w - 8
  });

  // Col 4: Unit Price (w/ 12% VAT)
  const unitPrice = it.isCaseUnit && it.piecesPerCase > 1 ? it.pricePerPiece : it.recordedUnitPrice;
  drawVectorText(ops, `${formatPeso(unitPrice)}/pc`, tableX + cols[4].x + cols[4].w - 4.5, cellTopY, {
    font: 'F3',
    size: numFontSize,
    align: 'right',
    maxWidth: cols[4].w - 8
  });

  // Col 5: Line Total (w/ 12% VAT)
  drawVectorText(ops, formatPeso(it.lineTotal), tableX + cols[5].x + cols[5].w - 4.5, cellTopY, {
    font: 'F4',
    size: numFontSize,
    align: 'right',
    maxWidth: cols[5].w - 8
  });

  return topY + rowH;
}

function getTotalBlockHeight(isCustomerStream, compact = false) {
  const mainH = compact ? 18 : 21;
  const vatSubH = isCustomerStream ? (compact ? 14 : 16) : 0;
  return mainH + vatSubH;
}

function drawTotalRow(ops, tableX, topY, tableW, cols, info, compact = false) {
  const h = compact ? 18 : 21;
  drawRect(ops, tableX, topY, tableW, h, 0.9, false);
  // Stronger top border matching print reference
  drawLine(ops, tableX, topY, tableX + tableW, topY, 1.3);

  const col3X = tableX + cols[3].x;
  const col4X = tableX + cols[4].x;
  const col5X = tableX + cols[5].x;

  [col3X, col4X, col5X].forEach((vx) => {
    drawLine(ops, vx, topY, vx, topY + h, 0.75);
  });

  const labelSize = compact ? 7.4 : 8.2;
  const valSize = compact ? 8.2 : 9.2;
  const labelY = topY + (h - labelSize) / 2 - 0.2;
  const valY = topY + (h - valSize) / 2 - 0.2;

  drawVectorText(
    ops,
    `TOTAL SUMMARY (${info.normalizedItems.length} LINE${info.normalizedItems.length > 1 ? 'S' : ''}):`,
    col3X - 5,
    labelY,
    { font: 'F2', size: labelSize, align: 'right', maxWidth: cols[0].w + cols[1].w + cols[2].w - 10 }
  );

  drawVectorText(ops, `${info.grandTotalPieces.toLocaleString()} pcs`, col4X - 4.5, valY, {
    font: 'F4',
    size: valSize,
    align: 'right',
    maxWidth: cols[3].w - 8
  });

  drawVectorText(
    ops,
    info.isCustomerStream ? 'Grand Total (w/ 12% VAT):' : 'Total Value:',
    col5X - 4.5,
    labelY,
    { font: 'F2', size: compact ? 7.0 : 7.8, align: 'right', maxWidth: cols[4].w - 8 }
  );

  drawVectorText(ops, formatPeso(info.grandTotalValue), tableX + tableW - 4.5, valY, {
    font: 'F4',
    size: compact ? 8.6 : 9.5,
    align: 'right',
    maxWidth: cols[5].w - 8
  });

  let nextY = topY + h;
  if (info.isCustomerStream) {
    const vatSubH = compact ? 14 : 16;
    const netNonVat = Number(info.grandTotalValue || 0) / 1.12;
    const vat12 = Number(info.grandTotalValue || 0) - netNonVat;
    drawRect(ops, tableX, nextY, tableW, vatSubH, 0.75, false);
    const vatFontSize = compact ? 7.0 : 7.8;
    drawVectorText(
      ops,
      `Non-VAT Base: ${formatPeso(netNonVat)}   |   12% VAT: ${formatPeso(vat12)}   |   Grand Total (w/ 12% VAT): ${formatPeso(info.grandTotalValue)}`,
      tableX + tableW - 5,
      nextY + (vatSubH - vatFontSize) / 2 - 0.2,
      { font: 'F4', size: vatFontSize, align: 'right', maxWidth: tableW - 10 }
    );
    nextY += vatSubH;
  }

  return nextY;
}

function getSignatureBlockHeight(compact = false) {
  return compact ? 60 : 74;
}

function drawSignatures(ops, innerX, topY, innerW, preparedBy, compact = false, isCustomerStream = false, preparedDateTime = '', customerSigners = {}) {
  const gap = 8;
  const boxW = (innerW - gap * 2) / 3;
  const boxH = getSignatureBlockHeight(compact);

  const boxes = buildPickupFormSignatureBoxes({
    isCustomerStream,
    preparedBy,
    preparedDateTime,
    customerSigners
  });

  boxes.forEach((b, idx) => {
    const bx = innerX + idx * (boxW + gap);
    const centerX = bx + boxW / 2;
    drawRect(ops, bx, topY, boxW, boxH, 0.85, false);

    // Box Title
    drawVectorText(ops, b.title, centerX, topY + (compact ? 6 : 7), {
      font: 'F2',
      size: compact ? 6.8 : 7.5,
      align: 'center',
      maxWidth: boxW - 8
    });

    const hasSecondFooterLine = Boolean(b.preparedDateTime || b.subFooter);
    const lineY = hasSecondFooterLine
      ? (topY + boxH - (compact ? 25 : 28))
      : (topY + boxH - (compact ? 20 : 23));

    // Name (placed cleanly above the signature line)
    if (b.name) {
      drawVectorText(ops, b.name, centerX, lineY - (compact ? 11.5 : 13), {
        font: 'F2',
        size: compact ? 8.8 : 9.8,
        align: 'center',
        maxWidth: boxW - 12
      });
    }

    // Signature underline
    drawLine(ops, bx + 8, lineY, bx + boxW - 8, lineY, 0.85);

    // Footer caption
    drawVectorText(ops, b.footer, centerX, lineY + 3.5, {
      font: 'F1',
      size: compact ? 6.8 : 7.4,
      align: 'center',
      maxWidth: boxW - 8
    });

    if (b.preparedDateTime) {
      drawVectorText(ops, `Prepared: ${b.preparedDateTime}`, centerX, lineY + (compact ? 13 : 14.5), {
        font: 'F4',
        size: compact ? 6.5 : 7.2,
        align: 'center',
        maxWidth: boxW - 8
      });
    } else if (b.subFooter) {
      drawVectorText(ops, b.subFooter, centerX, lineY + (compact ? 13 : 14.5), {
        font: 'F1',
        size: compact ? 6.5 : 7.2,
        align: 'center',
        maxWidth: boxW - 8
      });
    }
  });

  return topY + boxH;
}

/**
 * Measures natural height of a single copy in compact mode so dual-copy 1-page mode is only
 * used when BOTH copies fit cleanly without clipping, overlapping, or awkward voids.
 */
function measureCompactCopyNaturalHeight(info, copyTitle) {
  const headerMeta = measureHeaderAndMetaLayout(CONTENT_W, copyTitle, info, true);
  const cols = getTableColumns(headerMeta.innerW);
  const showRmaSub = info.batchCount > 1;
  const tableHeaderH = 18;
  const totalBlockH = getTotalBlockHeight(info.isCustomerStream, true);
  const sigGap = 8;
  const sigH = getSignatureBlockHeight(true);

  let itemsH = 0;
  for (const it of info.normalizedItems) {
    itemsH += measureItemRowHeight(it, cols, true, showRmaSub || (it.rmaNumbers?.length > 1));
  }

  return headerMeta.padY * 2 + headerMeta.totalHeight + tableHeaderH + itemsH + totalBlockH + sigGap + sigH;
}

function canFitCompactDualCopy(info, copiesList = []) {
  if (copiesList.length !== 2) return false;
  for (const cp of copiesList) {
    const needed = measureCompactCopyNaturalHeight(info, cp.title);
    if (needed > COMPACT_HALF_MAX_H) {
      return false;
    }
  }
  return true;
}

/**
 * Renders 2 copies onto a single US Letter page with a dead-center 50% dashed scissors cut-line.
 * Outer frames wrap tightly around each copy's natural content height (eliminating awkward empty gaps).
 */
function renderCompactDualCopyPage(info, copiesList = []) {
  const ops = [];
  const copy1Title = copiesList[0]?.title || 'COPY 1 OF 2 — OUR COMPANY COPY (PINGCON RETAIN)';
  const copy2Title = copiesList[1]?.title || (
    info.isCustomerStream
      ? 'COPY 2 OF 2 — CUSTOMER COPY'
      : 'COPY 2 OF 2 — SUPPLIER COPY (HAND TO DRIVER)'
  );

  const copy1NaturalH = measureCompactCopyNaturalHeight(info, copy1Title);
  const copy2NaturalH = measureCompactCopyNaturalHeight(info, copy2Title);
  const sharedBoxH = Math.min(COMPACT_HALF_MAX_H, Math.max(copy1NaturalH, copy2NaturalH));

  // Position top & bottom copies symmetrically above and below the 50% cut-line
  const topBoxY = COMPACT_TOP_START_Y + Math.max(0, Math.min(18, (COMPACT_HALF_MAX_H - sharedBoxH) / 2));
  const bottomBoxY = COMPACT_BOTTOM_START_Y + Math.max(0, Math.min(18, (COMPACT_HALF_MAX_H - sharedBoxH) / 2));

  [
    { title: copy1Title, y: topBoxY },
    { title: copy2Title, y: bottomBoxY }
  ].forEach(({ title, y }) => {
    const padX = 12;
    const padY = 9;
    const innerX = MARGIN_X + padX;
    const innerW = CONTENT_W - padX * 2;

    let curY = drawCopyHeaderAndMeta(ops, MARGIN_X, y + padY, CONTENT_W, title, info, true);

    const cols = getTableColumns(innerW);
    curY = drawTableHeader(ops, innerX, curY, innerW, cols, true);
    const showRmaSub = info.batchCount > 1;
    for (const it of info.normalizedItems) {
      const showRowRma = showRmaSub || (it.rmaNumbers?.length > 1);
      const rh = measureItemRowHeight(it, cols, true, showRowRma);
      curY = drawItemRow(ops, innerX, curY, innerW, cols, it, rh, true, showRowRma);
    }
    curY = drawTotalRow(ops, innerX, curY, innerW, cols, info, true);

    // Draw signatures directly below the item table with clean compact spacing (NO giant empty void!)
    const sigEndY = drawSignatures(
      ops,
      innerX,
      curY + 8,
      innerW,
      info.preparedBy,
      true,
      info.isCustomerStream,
      info.preparedDateTime,
      {
        financeHead: info.financeHead,
        warehouseHead: info.warehouseHead
      }
    );

    const actualBoxH = Math.max(sharedBoxH, (sigEndY - y) + padY);
    drawRect(ops, MARGIN_X, y, CONTENT_W, actualBoxH, 1.3, false);
  });

  // Centered 50% Scissors Cut-Line matching docs/from save as pdf in print.pdf
  const cutY = COMPACT_CUT_Y;
  drawDashedLine(ops, MARGIN_X, cutY, MARGIN_X + CONTENT_W, cutY, 1.1, [4, 3]);

  const cutLabel = getCutLineLabel(info.isCustomerStream);
  const labelFontSize = 7.4;
  const scissorFontSize = 9.0;
  const scissorW = measureVectorText('"', 'F5', scissorFontSize);
  const labelW = measureVectorText(cutLabel, 'F2', labelFontSize);
  const pillPadX = 9;
  const pillGap = 4;
  const pillW = pillPadX * 2 + scissorW + pillGap + labelW;
  const pillH = 16;
  const pillX = (PDF_W - pillW) / 2;
  const pillTopY = cutY - pillH / 2;

  drawDashedRect(ops, pillX, pillTopY, pillW, pillH, 0.9, [3, 2], true);

  // ZapfDingbats scissors glyph (0x22 = '"') + bold uppercase cut-line label
  const scissorBaselineY = py(pillTopY + (pillH - scissorFontSize) / 2 + scissorFontSize * 0.78);
  ops.push(`BT /F5 ${fmtNum(scissorFontSize)} Tf 1 0 0 1 ${fmtNum(pillX + pillPadX)} ${fmtNum(scissorBaselineY)} Tm (") Tj ET`);
  drawVectorText(ops, cutLabel, pillX + pillPadX + scissorW + pillGap, pillTopY + (pillH - labelFontSize) / 2 - 0.2, {
    font: 'F2',
    size: labelFontSize,
    align: 'left'
  });

  return [ops.join('\n')];
}

function drawPageNumberFooter(ops, boxY, boxH, pageNum, totalPages, copyTitle) {
  if (totalPages <= 1) return;
  const footerY = boxY + boxH - 15;
  drawLine(ops, MARGIN_X + 14, footerY - 4, MARGIN_X + CONTENT_W - 14, footerY - 4, 0.5);
  drawVectorText(ops, copyTitle, MARGIN_X + 14, footerY, {
    font: 'F4',
    size: 7.2,
    align: 'left',
    maxWidth: CONTENT_W - 120
  });
  drawVectorText(ops, `Page ${pageNum} of ${totalPages}`, MARGIN_X + CONTENT_W - 14, footerY, {
    font: 'F4',
    size: 7.2,
    align: 'right'
  });
}

/**
 * Renders a single copy across one or more full US Letter pages with:
 * - Repeating continuation header + repeated table column header on overflow pages
 * - Atomic Totals + 3-Column Signature block (never splits or clips)
 * - Outer frame cleanly wrapping content on final page (zero awkward empty whitespace gap)
 * - `Page X of Y` footers when spanning multiple pages
 */
function renderFullPageCopy(info, copyTitle) {
  const pages = [];
  const boxY = 28.8; // 0.4 in
  const maxBoxH = PDF_H - boxY * 2; // 734.4 pt (10.2 in)
  const padX = 14;
  const padY = 12;
  const footerReserve = 22;
  const bottomLimit = boxY + maxBoxH - padY - footerReserve;
  const innerX = MARGIN_X + padX;
  const innerW = CONTENT_W - padX * 2;
  const cols = getTableColumns(innerW);

  const startNewPage = (isContinuation = false) => {
    const pageObj = { ops: [], endContentY: boxY + padY, isFullHeight: false };
    pages.push(pageObj);

    if (!isContinuation) {
      let curY = drawCopyHeaderAndMeta(pageObj.ops, MARGIN_X, boxY + padY, CONTENT_W, copyTitle, info, false);
      curY = drawTableHeader(pageObj.ops, innerX, curY, innerW, cols, false);
      pageObj.endContentY = curY;
      return { pageObj, curY };
    }

    // Continuation page header strip + repeated table header
    const contText = `${copyTitle} (Continued) — ${info.formHeaderTitle} • ${info.refLineLabel}`;
    drawVectorText(pageObj.ops, contText, innerX, boxY + padY, {
      font: 'F2',
      size: 8.5,
      align: 'left',
      maxWidth: innerW
    });
    drawLine(pageObj.ops, innerX, boxY + padY + 13, innerX + innerW, boxY + padY + 13, 1.2);
    let curY = boxY + padY + 19;
    curY = drawTableHeader(pageObj.ops, innerX, curY, innerW, cols, false);
    pageObj.endContentY = curY;
    return { pageObj, curY };
  };

  let { pageObj, curY } = startNewPage(false);
  const showRmaSub = info.batchCount > 1;
  const totalBlockH = getTotalBlockHeight(info.isCustomerStream, false);
  const sigGap = 14;
  const sigBoxH = getSignatureBlockHeight(false);

  for (let i = 0; i < info.normalizedItems.length; i++) {
    const it = info.normalizedItems[i];
    const showRowRma = showRmaSub || (it.rmaNumbers?.length > 1);
    const rowH = measureItemRowHeight(it, cols, false, showRowRma);

    if (curY + rowH > bottomLimit) {
      pageObj.isFullHeight = true;
      const next = startNewPage(true);
      pageObj = next.pageObj;
      curY = next.curY;
    }

    curY = drawItemRow(pageObj.ops, innerX, curY, innerW, cols, it, rowH, false, showRowRma);
    pageObj.endContentY = curY;
  }

  // Ensure Totals + Signatures stay intact together without clipping or splitting across pages
  if (curY + totalBlockH + sigGap + sigBoxH > bottomLimit) {
    pageObj.isFullHeight = true;
    const next = startNewPage(true);
    pageObj = next.pageObj;
    curY = next.curY;
  }

  curY = drawTotalRow(pageObj.ops, innerX, curY, innerW, cols, info, false);
  const sigEndY = drawSignatures(
    pageObj.ops,
    innerX,
    curY + sigGap,
    innerW,
    info.preparedBy,
    false,
    info.isCustomerStream,
    info.preparedDateTime,
    {
      financeHead: info.financeHead,
      warehouseHead: info.warehouseHead
    }
  );
  pageObj.endContentY = sigEndY;

  const isMultiPage = pages.length > 1;
  pages.forEach((p, idx) => {
    const neededBoxH = (p.endContentY - boxY) + padY + (isMultiPage ? footerReserve : 0);
    const frameH = p.isFullHeight ? maxBoxH : Math.min(maxBoxH, neededBoxH);
    drawRect(p.ops, MARGIN_X, boxY, CONTENT_W, frameH, 1.3, false);
    if (isMultiPage) {
      drawPageNumberFooter(p.ops, boxY, frameH, idx + 1, pages.length, copyTitle);
    }
  });

  return pages.map((p) => p.ops.join('\n'));
}

/**
 * Generates one or more Base64-encoded crisp US Letter Vector PDF 1.4 attachments matching SupplierPickupFormModal.
 * - Works identically in Browser and Node.js (zero Canvas/DOM dependency, zero external libraries).
 * - Default: returns a single compact multi-page vector PDF containing all copies and continuation pages.
 * - Automatic Overflow Split: if an extreme batch ever exceeds `MAX_PDF_BASE64_CHARS`, splits cleanly by copy
 *   (and by page parts if needed) so email attachments never breach Vercel 4.5 MB or SMTP limits.
 */
export function generatePickupFormPdfAttachments({
  report = null,
  reports = [],
  allReports = [],
  catalogProducts = [],
  preparedByOverride = null,
  financeHeadOverride = null,
  warehouseHeadOverride = null,
  isTestMode = null,
  ourCompanyName = null,
  combineIdentical = true,
  ourCopyCount = 1,
  otherCopyCount = 1,
  layoutMode = 'auto',
  forceStream = null,
  claimNumberOverride = '',
  supplierNameOverride = ''
} = {}) {
  const effectiveReports = Array.isArray(reports) && reports.length > 0
    ? reports
    : (report ? [report] : []);
  const primaryReport = effectiveReports[0];
  if (!primaryReport) return [];

  try {
    const meta = primaryReport.ai_document_metadata || {};
    const pickup = meta.supplier_pickup || {};
    const customerPickup = meta.customer_pickup || {};
    const descriptor = resolvePickupFormDescriptor({
      primaryReport,
      forceStream,
      claimNumberOverride
    });
    const {
      isCustomerStream,
      isReplacementForm,
      claimNumber,
      rmaNumber,
      formHeaderTitle,
      claimPurposeLabel,
      refLineLabel,
      outcome
    } = descriptor;

    const rmaNumbersList = Array.from(new Set(
      effectiveReports.map((r) => r.rma_number || r.rmaNumber || String(r.id || '')).filter(Boolean)
    ));
    const isTest = isTestMode !== null && isTestMode !== undefined
      ? Boolean(isTestMode)
      : effectiveReports.some((r) => isTestRecord(r));

    const partyCandidates = isCustomerStream
      ? [
          customerPickup.destination_name,
          pickup.customer_name,
          primaryReport.store_branch,
          primaryReport.customer_name,
          primaryReport.reporter_name
        ]
      : [
          supplierNameOverride,
          pickup.supplier_name,
          primaryReport.supplier_name,
          primaryReport.supplierName,
          primaryReport.supplier
        ];
    const supplierName = partyCandidates.find((cand) => !isPlaceholderSupplier(cand))
      || (isCustomerStream ? 'Wholesale Customer' : 'Pending Assignment');

    const companyProfile = resolveCompanyProfile(ourCompanyName || pickup.our_company_name || meta.our_company_name);
    const settingsSignatories = getSignatorySettings({ isTestMode: isTest });

    const { items: normalizedItems } = getConsolidatedPickupItems({
      report: primaryReport,
      reports: effectiveReports,
      allReports,
      catalogProducts,
      combineIdentical
    });

    const preparedBy = String(
      preparedByOverride ||
      pickup.processed_by ||
      ''
    ).replace(/\s*\([^)]*\)/g, '').trim();
    const preparedDateTime = formatDateTimeYmdHm(
      pickup.updated_at ||
      pickup.picked_up_at ||
      meta.simple_rtv_updated_at ||
      new Date()
    );

    const pickupPhotosStats = getPickupPhotosSummary(pickup.photos);

    const resolvedFinanceHead = String(
      financeHeadOverride ?? settingsSignatories.financeHead ?? pickup.finance_head ?? ''
    ).trim();
    const resolvedWarehouseHead = String(
      warehouseHeadOverride ?? settingsSignatories.warehouseHead ?? pickup.warehouse_head ?? ''
    ).trim();

    const info = {
      rmaNumber,
      batchCount: effectiveReports.length,
      rmaNumbersList,
      claimNumber,
      isTest,
      isCustomerStream,
      isReplacementForm,
      ourCompanyName: companyProfile.name,
      ourCompanyAddress: companyProfile.address,
      ourCompanyShortLabel: companyProfile.shortLabel,
      partyFieldLabel: isCustomerStream ? 'CUSTOMER / STORE / ORGANIZATION NAME' : 'SUPPLIER COMPANY NAME',
      formHeaderTitle,
      claimPurposeLabel,
      refLineLabel,
      formattedTime: outcome.formattedTime || '',
      photoCount: pickupPhotosStats.slotCount,
      photoSlotCount: pickupPhotosStats.slotCount,
      photoTotalCount: pickupPhotosStats.totalPhotos,
      supplierName,
      supplierEmailTo: isCustomerStream
        ? (pickup.customer_email_to || customerPickup.customer_email_to || '')
        : (pickup.supplier_email_to || ''),
      supplierEmailCc: isCustomerStream
        ? (pickup.customer_email_cc || customerPickup.customer_email_cc || '')
        : (pickup.supplier_email_cc || ''),
      customerAddress: customerPickup.destination_address || pickup.customer_address || (primaryReport.store_branch && primaryReport.store_branch !== supplierName ? primaryReport.store_branch : ''),
      customerContact: customerPickup.destination_contact_phone || pickup.contact_phone || primaryReport.customer_phone || '',
      handoverDateTime: pickup.picked_up_at ? formatDateTimeYmdHm(pickup.picked_up_at) : '',
      financeHead: resolvedFinanceHead,
      warehouseHead: resolvedWarehouseHead,
      truckPlate: pickup.truck_plate || customerPickup.truck_plate || '',
      driverName: pickup.driver_name || customerPickup.driver_name || primaryReport.driver_name || '',
      driverIdType: pickup.driver_id_type || '',
      driverLicense: pickup.driver_license_no || '',
      preparedBy,
      preparedDateTime,
      normalizedItems,
      grandTotalPieces: normalizedItems.reduce((s, it) => s + it.totalPieces, 0),
      grandTotalValue: normalizedItems.reduce((s, it) => s + it.lineTotal, 0)
    };

    const copiesList = buildPickupFormCopiesList({
      ourCopyCount,
      otherCopyCount,
      isCustomerStream,
      companyShortLabel: companyProfile.shortLabel
    });
    if (copiesList.length === 0) return [];

    // Measure exact vector height before allowing compact dual-copy mode so nothing ever clips or overlaps
    const useCompactDualCopy =
      layoutMode !== 'separated' &&
      layoutMode !== 'full_page' &&
      canFitCompactDualCopy(info, copiesList);

    const copyGroups = useCompactDualCopy
      ? [{ fileSlug: 'Dual-Copy', pages: renderCompactDualCopyPage(info, copiesList) }]
      : copiesList.map((cp) => ({
          fileSlug: cp.fileSlug,
          pages: renderFullPageCopy(info, cp.title)
        }));

    const encodePages = (pageStreams) => {
      const pdfBytes = buildVectorPdfDocument(pageStreams);
      return uint8ToBase64(pdfBytes);
    };

    const plannedChunks = planPdfAttachmentChunks(copyGroups, encodePages, MAX_PDF_BASE64_CHARS);

    const safeRef = sanitizeFilenamePart(claimNumber || rmaNumber);
    const saveTs = formatSaveFileTimestamp(new Date());
    const basePrefix = isCustomerStream
      ? (isReplacementForm
        ? `Customer-Buffer-Replacement-Form-${safeRef}`
        : `Customer-Credit-Handover-Form-${safeRef}`)
      : (isReplacementForm
        ? `Replacement-Form-${safeRef}`
        : `Debit-Claim-Form-${safeRef}`);

    return plannedChunks.map((chunk) => ({
      filename: `${basePrefix}${chunk.suffix} ${saveTs}.pdf`,
      content: chunk.content,
      encoding: 'base64',
      contentType: 'application/pdf',
      pageCount: chunk.pageCount
    }));
  } catch (err) {
    console.warn('Could not generate pickup PDF attachment(s):', err);
    return [];
  }
}

/**
 * Backward-compatible single-attachment wrapper returning the first generated PDF attachment.
 */
export function generatePickupFormPdfAttachment(options = {}) {
  const list = generatePickupFormPdfAttachments(options);
  return list[0] || null;
}
