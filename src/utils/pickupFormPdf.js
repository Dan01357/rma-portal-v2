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
  buildPickupFormSignatureBoxes
} from './pickupFormDescriptors.js';

export { resolvePickupFormDescriptor, buildPickupFormSignatureBoxes };

const PAGE_W = 1700; // 8.5 in * 200 dpi
const PAGE_H = 2200; // 11.0 in * 200 dpi
const PDF_W = 612;   // 8.5 in * 72 pt
const PDF_H = 792;   // 11.0 in * 72 pt

const MARGIN_X = 76;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 1548 px

// Safe Base64 cap per PDF (~1.8 MB binary) to stay well within Vercel 4.5 MB JSON body & SMTP limits
export const MAX_PDF_BASE64_CHARS = 2_400_000;
const ADAPTIVE_JPEG_QUALITIES = [0.82, 0.72, 0.62];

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
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Assemble valid PDF 1.4 binary bytes from JPEG page buffers (612x792 US Letter pt).
 * Exported for deterministic unit verification in Node.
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

  // Header + 4-byte binary marker recommended by PDF 1.4 spec
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object ID allocation:
  // 1 = Catalog, 2 = Pages
  // For each page i: pageObjId = 3 + i*3, imgObjId = 4 + i*3, contentObjId = 5 + i*3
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

function wrapTextLines(ctx, text, maxWidth) {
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
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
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

function createBlankPageCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  return { canvas, ctx };
}

function measureBadgeWidth(ctx, text, fontSize = 15, compact = false) {
  ctx.save();
  ctx.font = `900 ${fontSize}px Arial, Helvetica, sans-serif`;
  const padX = compact ? 10 : 12;
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  ctx.restore();
  return w;
}

function drawBadge(ctx, x, y, text, fontSize = 15, compact = false) {
  ctx.save();
  ctx.font = `900 ${fontSize}px Arial, Helvetica, sans-serif`;
  const padX = compact ? 10 : 12;
  const h = compact ? 26 : 30;
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 0.5);
  ctx.restore();
  return { w, h };
}

/**
 * Computes exact layout geometry for the Header + Party/Meta block so both drawing and
 * compact-vs-full-page overflow detection share one exact source of truth.
 */
function measureHeaderAndMetaLayout(ctx, width, copyTitle, info, compact = false) {
  const pad = compact ? 18 : 24;
  const innerW = width - pad * 2;
  const leftMaxW = innerW * 0.62;
  const colHalf = innerW / 2;

  const fallbackProfile = resolveCompanyProfile(info.ourCompanyName);
  const companyName = info.ourCompanyName || fallbackProfile.name;
  const companyAddress = info.ourCompanyAddress || fallbackProfile.address;

  ctx.save();
  ctx.font = `600 ${compact ? 12 : 13.5}px Arial, Helvetica, sans-serif`;
  const addressLines = wrapTextLines(ctx, companyAddress, leftMaxW).slice(0, 2);
  const addressLineH = compact ? 15 : 17;
  const companyBlockH = (compact ? 21 : 25) + addressLines.length * addressLineH;

  const badgeFontSize = compact ? 13.5 : 15;
  const badgeH = compact ? 26 : 30;
  const badgeGapX = 8;
  const badgeGapY = 6;
  const badgeTexts = [copyTitle.toUpperCase()];
  if (info.batchCount > 1) badgeTexts.push(`BATCH (${info.batchCount} RMAs)`);
  if (info.isTest) badgeTexts.push('[TEST MODE RECORD]');

  const badgePlacements = [];
  let bx = 0;
  let by = 0;
  for (const text of badgeTexts) {
    const bw = measureBadgeWidth(ctx, text, badgeFontSize, compact);
    if (bx > 0 && bx + bw > leftMaxW) {
      bx = 0;
      by += badgeH + badgeGapY;
    }
    badgePlacements.push({ text, xOffset: bx, yOffset: by, w: bw, h: badgeH });
    bx += bw + badgeGapX;
  }
  const badgesTotalH = by + badgeH;

  ctx.font = `900 ${compact ? 20 : 25}px Arial, Helvetica, sans-serif`;
  const titleLines = wrapTextLines(ctx, info.formHeaderTitle, leftMaxW);
  const titleLineH = compact ? 24 : 30;
  const titleBlockH = titleLines.length * titleLineH;

  ctx.font = `700 ${compact ? 14.5 : 16.5}px Arial, Helvetica, sans-serif`;
  const purposeLines = wrapTextLines(ctx, `Purpose: ${info.claimPurposeLabel}`, leftMaxW).slice(0, 2);
  const purposeLineH = compact ? 18 : 21;
  const purposeBlockH = purposeLines.length * purposeLineH;

  const leftHeaderH =
    companyBlockH +
    (compact ? 8 : 10) +
    badgesTotalH +
    (compact ? 10 : 12) +
    titleBlockH +
    (compact ? 4 : 6) +
    purposeBlockH;
  const rightHeaderH = compact ? 70 : 84;
  const headerH = Math.max(leftHeaderH, rightHeaderH) + (compact ? 10 : 12);

  // Meta box measurements
  const emailSummary = [
    info.supplierEmailTo ? `To: ${info.supplierEmailTo}` : '',
    info.supplierEmailCc ? `CC: ${info.supplierEmailCc}` : ''
  ].filter(Boolean).join(' • ');

  ctx.font = `900 ${compact ? 18 : 21}px Arial, Helvetica, sans-serif`;
  const partyNameLines = wrapTextLines(ctx, info.supplierName, colHalf - 24).slice(0, 2);
  const partyLineH = compact ? 21 : 25;

  ctx.font = `600 ${compact ? 12.5 : 13.5}px "Courier New", Courier, monospace`;
  const emailLines = emailSummary ? wrapTextLines(ctx, emailSummary, colHalf - 24).slice(0, 2) : [];
  const emailLineH = compact ? 15 : 17;

  ctx.font = `700 ${compact ? 15.5 : 17.5}px Arial, Helvetica, sans-serif`;
  const addrLines = info.isCustomerStream
    ? wrapTextLines(ctx, info.customerAddress || '________________________', colHalf - 24).slice(0, 2)
    : [];
  const addrLineH = compact ? 19 : 22;

  const leftRow1ContentH = 26 + partyNameLines.length * partyLineH + (emailLines.length > 0 ? 4 + emailLines.length * emailLineH : 0) + 8;
  const rightRow1ContentH = info.isCustomerStream
    ? (26 + addrLines.length * addrLineH + 8)
    : (compact ? 54 : 62);
  const row1H = Math.max(compact ? 56 : 66, leftRow1ContentH, rightRow1ContentH);
  const row2H = compact ? 44 : 52;
  const row3H = compact ? 52 : 62;
  const metaBoxH = info.isCustomerStream ? (row1H + row3H) : (row1H + row2H + row3H);
  const afterDividerGap = compact ? 10 : 14;
  const afterMetaGap = compact ? 10 : 14;
  ctx.restore();

  return {
    pad,
    innerW,
    leftMaxW,
    colHalf,
    companyName,
    addressLines,
    addressLineH,
    companyBlockH,
    badgeFontSize,
    badgePlacements,
    badgesTotalH,
    titleLines,
    titleLineH,
    purposeLines,
    purposeLineH,
    headerH,
    partyNameLines,
    partyLineH,
    emailLines,
    emailLineH,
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

function drawCopyHeaderAndMeta(ctx, startX, startY, width, copyTitle, info, compact = false) {
  const layout = measureHeaderAndMetaLayout(ctx, width, copyTitle, info, compact);
  const {
    pad,
    innerW,
    leftMaxW,
    colHalf,
    companyName,
    addressLines,
    addressLineH,
    companyBlockH,
    badgeFontSize,
    badgePlacements,
    badgesTotalH,
    titleLines,
    titleLineH,
    purposeLines,
    purposeLineH,
    headerH,
    partyNameLines,
    partyLineH,
    emailLines,
    emailLineH,
    addrLines,
    addrLineH,
    row1H,
    row2H,
    metaBoxH,
    afterDividerGap,
    afterMetaGap
  } = layout;

  const innerX = startX + pad;
  let y = startY;

  // Company Name & Address at top-left
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000000';
  ctx.font = `900 ${compact ? 17 : 20}px Arial, Helvetica, sans-serif`;
  ctx.fillText(companyName.toUpperCase(), innerX, y, leftMaxW);
  ctx.font = `600 ${compact ? 12 : 13.5}px Arial, Helvetica, sans-serif`;
  addressLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, y + (compact ? 21 : 25) + idx * addressLineH, leftMaxW);
  });

  // Right column info (aligned with top-right)
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000000';
  ctx.font = `900 ${compact ? 16.5 : 19}px "Courier New", Courier, monospace`;
  ctx.fillText(info.refLineLabel, innerX + innerW, y, innerW * 0.36);
  ctx.font = `900 ${compact ? 19.5 : 23}px "Courier New", Courier, monospace`;
  ctx.fillText(
    info.batchCount > 1 ? `BATCH: ${info.batchCount} RMAs` : `RMA #: ${info.rmaNumber}`,
    innerX + innerW,
    y + (compact ? 22 : 26),
    innerW * 0.36
  );
  ctx.font = `600 ${compact ? 13.5 : 15}px Arial, Helvetica, sans-serif`;
  const slotCount = info.photoSlotCount ?? info.photoCount ?? 0;
  const totalPhotos = info.photoTotalCount ?? slotCount;
  const photoSummaryLabel = totalPhotos > 0 && totalPhotos !== slotCount
    ? `${slotCount}/5 Cats (${totalPhotos} Photos) Verified`
    : `${slotCount}/5 Drive Photos Verified`;
  const statusLine = info.isCustomerStream
    ? (info.formattedTime || info.preparedDateTime || '')
    : `${info.formattedTime ? `${info.formattedTime} • ` : ''}${photoSummaryLabel}`;
  ctx.fillText(statusLine, innerX + innerW, y + (compact ? 47 : 54), innerW * 0.36);

  // Badges row below company letterhead (auto-wraps within leftMaxW; drawBadge restores canvas state)
  const badgesStartY = y + companyBlockH + (compact ? 8 : 10);
  badgePlacements.forEach((bp) => {
    drawBadge(ctx, innerX + bp.xOffset, badgesStartY + bp.yOffset, bp.text, badgeFontSize, compact);
  });

  // Form Title & Purpose strictly below badges with explicit textBaseline = 'top'
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000000';
  let titleY = badgesStartY + badgesTotalH + (compact ? 10 : 12);
  ctx.font = `900 ${compact ? 20 : 25}px Arial, Helvetica, sans-serif`;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, titleY + idx * titleLineH, leftMaxW);
  });
  let purposeY = titleY + titleLines.length * titleLineH + (compact ? 4 : 6);
  ctx.font = `700 ${compact ? 14.5 : 16.5}px Arial, Helvetica, sans-serif`;
  purposeLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, purposeY + idx * purposeLineH, leftMaxW);
  });

  // Horizontal header divider
  const dividerY = startY + headerH;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#000000';
  ctx.beginPath();
  ctx.moveTo(innerX, dividerY);
  ctx.lineTo(innerX + innerW, dividerY);
  ctx.stroke();

  // Party & Logistics Meta Box
  const boxX = innerX;
  const boxY = dividerY + afterDividerGap;
  const boxW = innerW;

  ctx.lineWidth = 1.6;
  ctx.strokeRect(boxX, boxY, boxW, metaBoxH);

  // Row 1: Party Name | Customer Address / Branch (Customer Hub) OR Truck Plate # (Supplier RTV)
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${compact ? 12.5 : 14}px Arial, Helvetica, sans-serif`;
  ctx.fillText(
    info.partyFieldLabel || (info.isCustomerStream ? 'CUSTOMER / STORE / ORGANIZATION NAME' : 'SUPPLIER COMPANY NAME'),
    boxX + 12,
    boxY + 8
  );
  ctx.fillText(
    info.isCustomerStream ? 'CUSTOMER ADDRESS / BRANCH' : 'TRUCK PLATE #',
    boxX + colHalf + 12,
    boxY + 8
  );

  ctx.font = `900 ${compact ? 18 : 21}px Arial, Helvetica, sans-serif`;
  partyNameLines.forEach((line, idx) => {
    ctx.fillText(line, boxX + 12, boxY + 26 + idx * partyLineH, colHalf - 24);
  });
  if (emailLines.length > 0) {
    const emailStartY = boxY + 26 + partyNameLines.length * partyLineH + 4;
    ctx.font = `600 ${compact ? 12.5 : 13.5}px "Courier New", Courier, monospace`;
    emailLines.forEach((line, idx) => {
      ctx.fillText(line, boxX + 12, emailStartY + idx * emailLineH, colHalf - 24);
    });
  }

  if (info.isCustomerStream) {
    ctx.font = `700 ${compact ? 15.5 : 17.5}px Arial, Helvetica, sans-serif`;
    addrLines.forEach((line, idx) => {
      ctx.fillText(line, boxX + colHalf + 12, boxY + 26 + idx * addrLineH, colHalf - 24);
    });

    // Customer Stream Row 2: Date & Time | Processed By (Staff)
    const custR2Y = boxY + row1H;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(boxX, custR2Y);
    ctx.lineTo(boxX + boxW, custR2Y);
    ctx.stroke();

    ctx.font = `700 ${compact ? 12.5 : 14}px Arial, Helvetica, sans-serif`;
    ctx.fillText('DATE & TIME (YYYY-MM-DD HH:mm)', boxX + 12, custR2Y + 7);
    ctx.fillText('PROCESSED BY', boxX + colHalf + 12, custR2Y + 7);

    const custDateText = info.handoverDateTime || info.preparedDateTime || '';
    ctx.font = `700 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
    ctx.fillText(custDateText || '________________________', boxX + 12, custR2Y + (compact ? 26 : 31), colHalf - 24);
    ctx.font = `700 ${compact ? 16 : 18}px Arial, Helvetica, sans-serif`;
    ctx.fillText(info.preparedBy || '________________________', boxX + colHalf + 12, custR2Y + (compact ? 26 : 31), colHalf - 24);

    return boxY + metaBoxH + afterMetaGap;
  }

  ctx.font = `700 ${compact ? 18 : 20}px "Courier New", Courier, monospace`;
  ctx.fillText(info.truckPlate || '________________________', boxX + colHalf + 12, boxY + 27, colHalf - 24);

  // Row 2: Driver / Representative Name | Valid Gov't ID (Supplier RTV)
  const r2Y = boxY + row1H;
  ctx.font = `700 ${compact ? 12.5 : 14}px Arial, Helvetica, sans-serif`;
  ctx.fillText('DRIVER / REPRESENTATIVE NAME', boxX + 12, r2Y + 4);
  ctx.fillText("VALID PH GOV'T / LEGAL ID #", boxX + colHalf + 12, r2Y + 4);
  ctx.font = `700 ${compact ? 17 : 19}px Arial, Helvetica, sans-serif`;
  ctx.fillText(info.driverName || '___________________________', boxX + 12, r2Y + 21, colHalf - 24);
  const idDisplay = info.driverLicense
    ? (info.driverIdType ? `[${info.driverIdType}] ${info.driverLicense}` : info.driverLicense)
    : (info.driverIdType ? `[${info.driverIdType}] ________________` : '___________________________');
  ctx.font = `700 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
  ctx.fillText(idDisplay, boxX + colHalf + 12, r2Y + 21, colHalf - 24);

  // Row 3: Pickup Date & Time | Driver Contact # (Supplier RTV)
  const r3Y = r2Y + row2H;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(boxX, r3Y);
  ctx.lineTo(boxX + boxW, r3Y);
  ctx.stroke();

  ctx.font = `700 ${compact ? 12.5 : 14}px Arial, Helvetica, sans-serif`;
  ctx.fillText('PICKUP DATE & TIME (YYYY-MM-DD HH:mm) (DRIVER WRITES)', boxX + 12, r3Y + 7);
  ctx.fillText('DRIVER CONTACT # (DRIVER WRITES)', boxX + colHalf + 12, r3Y + 7);

  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(boxX + 12, r3Y + metaBoxH - row1H - row2H - 10);
  ctx.lineTo(boxX + colHalf - 16, r3Y + metaBoxH - row1H - row2H - 10);
  ctx.moveTo(boxX + colHalf + 12, r3Y + metaBoxH - row1H - row2H - 10);
  ctx.lineTo(boxX + boxW - 12, r3Y + metaBoxH - row1H - row2H - 10);
  ctx.stroke();

  return boxY + metaBoxH + afterMetaGap;
}

function getTableColumns(width) {
  const w0 = 48;
  const w2 = 225;
  const w3 = 270;
  const w4 = 175;
  const w5 = 185;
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

function drawTableHeader(ctx, tableX, y, tableW, cols, compact = false) {
  const h = compact ? 32 : 38;
  ctx.save();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(tableX, y, tableW, h);
  ctx.font = `900 ${compact ? 12.5 : 13.5}px Arial, Helvetica, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000000';

  cols.forEach((c, idx) => {
    const cx = tableX + c.x;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx, y + h);
      ctx.stroke();
    }
    ctx.textAlign = c.align;
    const textX = c.align === 'center' ? cx + c.w / 2 : (c.align === 'right' ? cx + c.w - 8 : cx + 8);
    ctx.fillText(c.label, textX, y + h / 2 + 1, c.w - 14);
  });
  ctx.restore();

  return y + h;
}

function measureItemRowHeight(ctx, it, cols, compact = false, showRmaLine = false) {
  ctx.save();
  ctx.font = `700 ${compact ? 16 : 18}px Arial, Helvetica, sans-serif`;
  const nameLines = wrapTextLines(ctx, it.name, cols[1].w - 16);
  const lineH = compact ? 20 : 23;
  let extraRmaH = 0;
  if (showRmaLine && Array.isArray(it.rmaNumbers) && it.rmaNumbers.length > 0) {
    ctx.font = `700 ${compact ? 12 : 13}px "Courier New", Courier, monospace`;
    const rmaLines = wrapTextLines(ctx, `RMAs: ${it.rmaNumbers.join(', ')}`, cols[1].w - 16);
    extraRmaH = rmaLines.length * (compact ? 15 : 17);
  }
  ctx.restore();
  return Math.max(compact ? 42 : 48, 12 + nameLines.length * lineH + (compact ? 16 : 19) + extraRmaH);
}

function drawItemRow(ctx, tableX, y, tableW, cols, it, rowH, compact = false, showRmaLine = false) {
  ctx.save();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(tableX, y, tableW, rowH);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';

  cols.forEach((c, idx) => {
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(tableX + c.x, y);
      ctx.lineTo(tableX + c.x, y + rowH);
      ctx.stroke();
    }
  });

  // Col 0: #
  ctx.font = `700 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(String(it.idx), tableX + cols[0].x + cols[0].w / 2, y + 8);

  // Col 1: Description + SKU + Consolidated RMAs
  ctx.font = `700 ${compact ? 16 : 18}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'left';
  const nameLines = wrapTextLines(ctx, it.name, cols[1].w - 16);
  const lineH = compact ? 20 : 23;
  nameLines.forEach((ln, i) => {
    ctx.fillText(ln, tableX + cols[1].x + 8, y + 7 + i * lineH, cols[1].w - 14);
  });
  let subY = y + 7 + nameLines.length * lineH;
  ctx.font = `600 ${compact ? 13 : 14}px "Courier New", Courier, monospace`;
  ctx.fillText(`SKU: ${it.sku}`, tableX + cols[1].x + 8, subY, cols[1].w - 14);
  if (showRmaLine && Array.isArray(it.rmaNumbers) && it.rmaNumbers.length > 0) {
    subY += compact ? 16 : 18;
    ctx.font = `700 ${compact ? 12 : 13}px "Courier New", Courier, monospace`;
    const rmaLines = wrapTextLines(ctx, `RMAs: ${it.rmaNumbers.join(', ')}`, cols[1].w - 16);
    rmaLines.forEach((ln, idx) => {
      ctx.fillText(ln, tableX + cols[1].x + 8, subY + idx * (compact ? 15 : 17), cols[1].w - 14);
    });
  }

  // Col 2: Expiry Date
  ctx.font = `600 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(it.expiry, tableX + cols[2].x + cols[2].w / 2, y + 8, cols[2].w - 12);

  // Col 3: Qty
  const qtyText = it.isCaseUnit && it.piecesPerCase > 1
    ? `${it.totalPieces.toLocaleString()} pcs (${it.rawQty} ${it.unitName} × ${it.piecesPerCase})`
    : `${it.totalPieces.toLocaleString()} ${it.unitName === 'pc' || it.totalPieces === 1 ? 'pc' : 'pcs'}`;
  ctx.font = `700 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
  ctx.textAlign = 'right';
  ctx.fillText(qtyText, tableX + cols[3].x + cols[3].w - 8, y + 8, cols[3].w - 14);

  // Col 4: Unit Price
  const unitPrice = it.isCaseUnit && it.piecesPerCase > 1 ? it.pricePerPiece : it.recordedUnitPrice;
  ctx.font = `600 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
  ctx.fillText(`${formatPeso(unitPrice)}/pc`, tableX + cols[4].x + cols[4].w - 8, y + 8, cols[4].w - 14);

  // Col 5: Line Total
  ctx.font = `700 ${compact ? 15 : 17}px "Courier New", Courier, monospace`;
  ctx.fillText(formatPeso(it.lineTotal), tableX + cols[5].x + cols[5].w - 8, y + 8, cols[5].w - 14);

  ctx.restore();
  return y + rowH;
}

function getTotalBlockHeight(isCustomerStream, compact = false) {
  const mainH = compact ? 36 : 42;
  const vatSubH = isCustomerStream ? (compact ? 26 : 30) : 0;
  return mainH + vatSubH;
}

function drawTotalRow(ctx, tableX, y, tableW, cols, info, compact = false) {
  const h = compact ? 36 : 42;
  ctx.save();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(tableX, y, tableW, h);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';

  const col3X = tableX + cols[3].x;
  const col4X = tableX + cols[4].x;
  const col5X = tableX + cols[5].x;

  [col3X, col4X, col5X].forEach((vx) => {
    ctx.beginPath();
    ctx.moveTo(vx, y);
    ctx.lineTo(vx, y + h);
    ctx.stroke();
  });

  ctx.textAlign = 'right';
  ctx.font = `900 ${compact ? 14 : 16}px Arial, Helvetica, sans-serif`;
  ctx.fillText(
    `TOTAL SUMMARY (${info.normalizedItems.length} LINE${info.normalizedItems.length > 1 ? 'S' : ''}):`,
    col3X - 10,
    y + h / 2 + 1
  );

  ctx.font = `900 ${compact ? 16 : 18}px "Courier New", Courier, monospace`;
  ctx.fillText(`${info.grandTotalPieces.toLocaleString()} pcs`, col4X - 8, y + h / 2 + 1, cols[3].w - 14);

  ctx.font = `700 ${compact ? 13.5 : 14.5}px Arial, Helvetica, sans-serif`;
  ctx.fillText(info.isCustomerStream ? 'Grand Total (w/ 12% VAT):' : 'Total Value:', col5X - 8, y + h / 2 + 1, cols[4].w - 14);

  ctx.font = `900 ${compact ? 17 : 19}px "Courier New", Courier, monospace`;
  ctx.fillText(formatPeso(info.grandTotalValue), tableX + tableW - 8, y + h / 2 + 1, cols[5].w - 14);

  let nextY = y + h;
  if (info.isCustomerStream) {
    const vatSubH = compact ? 26 : 30;
    const netNonVat = Number(info.grandTotalValue || 0) / 1.12;
    const vat12 = Number(info.grandTotalValue || 0) - netNonVat;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(tableX, nextY, tableW, vatSubH);
    ctx.textAlign = 'right';
    ctx.font = `700 ${compact ? 12.5 : 14}px "Courier New", Courier, monospace`;
    ctx.fillText(
      `Non-VAT Base: ${formatPeso(netNonVat)}   |   12% VAT: ${formatPeso(vat12)}   |   Grand Total (w/ 12% VAT): ${formatPeso(info.grandTotalValue)}`,
      tableX + tableW - 10,
      nextY + vatSubH / 2 + 1,
      tableW - 20
    );
    nextY += vatSubH;
  }

  ctx.restore();
  return nextY;
}

function drawSignatures(ctx, innerX, y, innerW, preparedBy, compact = false, isCustomerStream = false, preparedDateTime = '', customerSigners = {}) {
  const gap = 20;
  const boxW = (innerW - gap * 2) / 3;
  const boxH = compact ? 112 : 134;

  const boxes = buildPickupFormSignatureBoxes({
    isCustomerStream,
    preparedBy,
    preparedDateTime,
    customerSigners
  });

  ctx.save();
  boxes.forEach((b, idx) => {
    const bx = innerX + idx * (boxW + gap);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(bx, y, boxW, boxH);

    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${compact ? 12.5 : 13.5}px Arial, Helvetica, sans-serif`;
    ctx.fillText(b.title, bx + boxW / 2, y + (compact ? 9 : 11), boxW - 14);

    if (b.name) {
      ctx.font = `700 ${compact ? 16 : 18}px Arial, Helvetica, sans-serif`;
      ctx.fillText(b.name, bx + boxW / 2, y + (compact ? 30 : 38), boxW - 20);
    }

    const hasSecondFooterLine = Boolean(b.preparedDateTime || b.subFooter);
    const lineY = hasSecondFooterLine ? (y + boxH - (compact ? 42 : 48)) : (y + boxH - (compact ? 30 : 34));
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx + 18, lineY);
    ctx.lineTo(bx + boxW - 18, lineY);
    ctx.stroke();

    ctx.font = `500 ${compact ? 11.5 : 12.5}px Arial, Helvetica, sans-serif`;
    ctx.fillText(b.footer, bx + boxW / 2, lineY + 5, boxW - 14);

    if (b.preparedDateTime) {
      ctx.font = `700 ${compact ? 11.5 : 12.5}px "Courier New", Courier, monospace`;
      ctx.fillText(`Prepared: ${b.preparedDateTime}`, bx + boxW / 2, lineY + (compact ? 21 : 24), boxW - 14);
    } else if (b.subFooter) {
      ctx.font = `600 ${compact ? 11 : 12}px Arial, Helvetica, sans-serif`;
      ctx.fillText(b.subFooter, bx + boxW / 2, lineY + (compact ? 20 : 23), boxW - 14);
    }
  });
  ctx.restore();

  return y + boxH;
}

function canFitCompactDualCopy(ctx, info, copiesList = []) {
  if (copiesList.length !== 2) return false;
  const boxH = 950;
  const pad = 18;
  const innerW = CONTENT_W - pad * 2;
  const cols = getTableColumns(innerW);
  const showRmaSub = info.batchCount > 1;
  const sigH = 112;
  const sigGap = 14;
  const tableHeaderH = 32;
  const totalBlockH = getTotalBlockHeight(info.isCustomerStream, true);

  let itemsH = 0;
  for (const it of info.normalizedItems) {
    itemsH += measureItemRowHeight(ctx, it, cols, true, showRmaSub || (it.rmaNumbers?.length > 1));
  }

  for (const cp of copiesList) {
    const headerMeta = measureHeaderAndMetaLayout(ctx, CONTENT_W, cp.title, info, true);
    const totalNeeded = pad * 2 + headerMeta.totalHeight + tableHeaderH + itemsH + totalBlockH + sigGap + sigH;
    if (totalNeeded > boxH - 4) {
      return false;
    }
  }
  return true;
}

function renderCompactDualCopyPage(info, copiesList = []) {
  const { canvas, ctx } = createBlankPageCanvas();
  const topBoxY = 64;
  const boxH = 950;
  const bottomBoxY = 1186;

  const copy1Title = copiesList[0]?.title || 'COPY 1 OF 2 — OUR COMPANY COPY (PINGCON RETAIN)';
  const copy2Title = copiesList[1]?.title || (
    info.isCustomerStream
      ? 'COPY 2 OF 2 — CUSTOMER COPY'
      : 'COPY 2 OF 2 — SUPPLIER COPY (HAND TO DRIVER)'
  );

  [
    { title: copy1Title, y: topBoxY },
    { title: copy2Title, y: bottomBoxY }
  ].forEach(({ title, y }) => {
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(MARGIN_X, y, CONTENT_W, boxH);

    const pad = 18;
    const innerX = MARGIN_X + pad;
    const innerW = CONTENT_W - pad * 2;
    let curY = drawCopyHeaderAndMeta(ctx, MARGIN_X, y + pad, CONTENT_W, title, info, true);

    const cols = getTableColumns(innerW);
    curY = drawTableHeader(ctx, innerX, curY, innerW, cols, true);
    const showRmaSub = info.batchCount > 1;
    for (const it of info.normalizedItems) {
      const rh = measureItemRowHeight(ctx, it, cols, true, showRmaSub || (it.rmaNumbers?.length > 1));
      curY = drawItemRow(ctx, innerX, curY, innerW, cols, it, rh, true, showRmaSub || (it.rmaNumbers?.length > 1));
    }
    drawTotalRow(ctx, innerX, curY, innerW, cols, info, true);

    drawSignatures(ctx, innerX, y + boxH - pad - 112, innerW, info.preparedBy, true, info.isCustomerStream, info.preparedDateTime, {
      financeHead: info.financeHead,
      warehouseHead: info.warehouseHead
    });
  });

  // Dead-center cut line
  const cutY = 1100;
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#000000';
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, cutY);
  ctx.lineTo(MARGIN_X + CONTENT_W, cutY);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = `900 17px Arial, Helvetica, sans-serif`;
  const cutLabel = '  CUT HERE (50% US LETTER)  ';
  const tw = ctx.measureText(cutLabel).width;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect((PAGE_W - tw) / 2 - 12, cutY - 14, tw + 24, 28);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cutLabel, PAGE_W / 2, cutY);
  ctx.restore();

  return [canvas];
}

function drawPageNumberFooter(ctx, boxY, boxH, pageNum, totalPages, copyTitle) {
  if (totalPages <= 1) return;
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.font = `700 13px "Courier New", Courier, monospace`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(copyTitle, MARGIN_X + 24, boxY + boxH - 26, CONTENT_W - 220);
  ctx.textAlign = 'right';
  ctx.fillText(`Page ${pageNum} of ${totalPages}`, MARGIN_X + CONTENT_W - 24, boxY + boxH - 26);
  ctx.restore();
}

function renderFullPageCopy(info, copyTitle) {
  const pages = [];
  const boxY = 70;
  const boxH = PAGE_H - 140;
  const pad = 24;
  const footerReserve = 34;
  const bottomLimit = boxY + boxH - pad - footerReserve;
  const innerX = MARGIN_X + pad;
  const innerW = CONTENT_W - pad * 2;
  const cols = getTableColumns(innerW);

  const startNewPage = (isContinuation = false) => {
    const pageObj = createBlankPageCanvas();
    pages.push(pageObj);
    const { ctx } = pageObj;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(MARGIN_X, boxY, CONTENT_W, boxH);

    if (!isContinuation) {
      let curY = drawCopyHeaderAndMeta(ctx, MARGIN_X, boxY + pad, CONTENT_W, copyTitle, info, false);
      curY = drawTableHeader(ctx, innerX, curY, innerW, cols, false);
      return { pageObj, curY };
    }

    ctx.save();
    ctx.font = `900 17px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `${copyTitle} (Continued) — ${info.formHeaderTitle} • ${info.batchCount > 1 ? `Credit Memo #: ${info.claimNumber || info.rmaNumber}` : `RMA #: ${info.rmaNumber}`}`,
      innerX,
      boxY + pad,
      innerW
    );
    ctx.restore();
    let curY = boxY + pad + 32;
    curY = drawTableHeader(ctx, innerX, curY, innerW, cols, false);
    return { pageObj, curY };
  };

  let { pageObj, curY } = startNewPage(false);
  let { ctx } = pageObj;
  const showRmaSub = info.batchCount > 1;
  const totalBlockH = getTotalBlockHeight(info.isCustomerStream, false);
  const sigGap = 18;
  const sigBoxH = 134;

  for (let i = 0; i < info.normalizedItems.length; i++) {
    const it = info.normalizedItems[i];
    const showRowRma = showRmaSub || (it.rmaNumbers?.length > 1);
    const rowH = measureItemRowHeight(ctx, it, cols, false, showRowRma);

    if (curY + rowH > bottomLimit) {
      const next = startNewPage(true);
      pageObj = next.pageObj;
      ctx = pageObj.ctx;
      curY = next.curY;
    }

    curY = drawItemRow(ctx, innerX, curY, innerW, cols, it, rowH, false, showRowRma);
  }

  // Ensure Totals + Signatures never clip outside the outer frame
  if (curY + totalBlockH + sigGap + sigBoxH > bottomLimit) {
    const next = startNewPage(true);
    pageObj = next.pageObj;
    ctx = pageObj.ctx;
    curY = next.curY;
  }

  curY = drawTotalRow(ctx, innerX, curY, innerW, cols, info, false);
  drawSignatures(ctx, innerX, curY + sigGap, innerW, info.preparedBy, false, info.isCustomerStream, info.preparedDateTime, {
    financeHead: info.financeHead,
    warehouseHead: info.warehouseHead
  });

  pages.forEach((p, idx) => {
    drawPageNumberFooter(p.ctx, boxY, boxH, idx + 1, pages.length, copyTitle);
  });

  return pages.map((p) => p.canvas);
}

/**
 * Generates one or more Base64-encoded US Letter Plain B&W PDF attachments matching SupplierPickupFormModal.
 * - Default: returns a single multi-page PDF containing all copies and continuation pages.
 * - Automatic Overflow Split: if a large batch exceeds `MAX_PDF_BASE64_CHARS` even at adaptive quality,
 *   splits cleanly by copy (and by page parts if needed) so email attachments never fail size limits.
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
  if (!primaryReport || typeof document === 'undefined') return [];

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

    // Measure exact height before allowing compact dual-copy mode so nothing ever clips or overlaps
    const measureCanvas = createBlankPageCanvas();
    const useCompactDualCopy =
      layoutMode !== 'separated' &&
      layoutMode !== 'full_page' &&
      canFitCompactDualCopy(measureCanvas.ctx, info, copiesList);

    const copyGroups = useCompactDualCopy
      ? [{ fileSlug: 'Dual-Copy', pages: renderCompactDualCopyPage(info, copiesList) }]
      : copiesList.map((cp) => ({
          fileSlug: cp.fileSlug,
          pages: renderFullPageCopy(info, cp.title)
        }));

    const encodePages = (pages, quality) => {
      const jpegPages = pages.map((c) => {
        const dataUrl = c.toDataURL('image/jpeg', quality);
        const b64 = dataUrl.split(',')[1] || '';
        return base64ToUint8(b64);
      });
      const pdfBytes = buildPdfFromJpegPages(jpegPages, PAGE_W, PAGE_H);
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
