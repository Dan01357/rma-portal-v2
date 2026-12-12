import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildPickupFormSignatureBoxes
} from '../../src/utils/pickupFormDescriptors.js';

const ROOT = process.cwd();
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractFunctionFromFile(relPath, fnName, prelude = '') {
  const src = readSrc(relPath);
  const startPattern = new RegExp(`export\\s+function\\s+${fnName}\\s*\\(`);
  const match = startPattern.exec(src);
  assert.ok(match, `${fnName} should exist in ${relPath}`);
  // Skip balanced parameter list (...) before locating function body '{'
  let parenDepth = 0;
  let bodyStart = -1;
  for (let i = src.indexOf('(', match.index); i < src.length; i++) {
    if (src[i] === '(') parenDepth += 1;
    else if (src[i] === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        bodyStart = src.indexOf('{', i);
        break;
      }
    }
  }
  assert.ok(bodyStart > 0, `Body start not found for ${fnName}`);
  let depth = 0;
  let endIdx = bodyStart;
  for (let i = bodyStart; i < src.length; i++) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        endIdx = i + 1;
        break;
      }
    }
  }
  const fnSrc = src.slice(match.index, endIdx).replace(/^export\s+/, '');
  return new Function(`${prelude}\n${fnSrc}\nreturn ${fnName};`)();
}

test('signatorySettings defaults keep Finance Head = Analiza B. Benoza and Warehouse Head blank', () => {
  const DEFAULT_FORM_SIGNATORIES = { financeHead: 'Analiza B. Benoza', warehouseHead: '' };
  const normalizeSignatorySettings = extractFunctionFromFile(
    'src/utils/signatorySettings.js',
    'normalizeSignatorySettings',
    `const DEFAULT_FORM_SIGNATORIES = ${JSON.stringify(DEFAULT_FORM_SIGNATORIES)};`
  );

  const normalizedEmpty = normalizeSignatorySettings({});
  assert.equal(normalizedEmpty.financeHead, 'Analiza B. Benoza');
  assert.equal(normalizedEmpty.warehouseHead, '');

  const normalizedCustom = normalizeSignatorySettings({
    financeHead: '  Maria Finance  ',
    warehouseHead: '  Pedro Warehouse  '
  });
  assert.equal(normalizedCustom.financeHead, 'Maria Finance');
  assert.equal(normalizedCustom.warehouseHead, 'Pedro Warehouse');

  const normalizedExplicitBlank = normalizeSignatorySettings({
    financeHead: '',
    warehouseHead: ''
  });
  assert.equal(normalizedExplicitBlank.financeHead, '');
  assert.equal(normalizedExplicitBlank.warehouseHead, '');
});

test('signatorySettings strictly isolates Live and Test storage keys', () => {
  const src = readSrc('src/utils/signatorySettings.js');
  assert.match(src, /form_signatories_store/);
  assert.match(src, /test_form_signatories_store/);
  assert.match(src, /rma_portal_form_signatories_store/);
  assert.match(src, /rma_portal_test_form_signatories_store/);
});

test('buildPickupFormSignatureBoxes strictly separates Processed By from Warehouse Head and Finance Head', () => {
  const boxes = buildPickupFormSignatureBoxes({
    isCustomerStream: true,
    preparedBy: 'Processing Staff Alice',
    preparedDateTime: '2026-12-12 09:45',
    customerSigners: {
      financeHead: 'Analiza B. Benoza',
      warehouseHead: 'Roberto Warehouse'
    }
  });

  assert.equal(boxes.length, 3);
  assert.equal(boxes[0].title, 'FINANCE HEAD');
  assert.equal(boxes[0].name, 'Analiza B. Benoza');
  assert.equal(boxes[0].footer, 'Finance Head Approval');

  assert.equal(boxes[1].title, 'WAREHOUSE HEAD');
  assert.equal(boxes[1].name, 'Roberto Warehouse');
  assert.equal(boxes[1].footer, 'Warehouse Head Approval');
  assert.notEqual(boxes[1].name, 'Processing Staff Alice');
  assert.doesNotMatch(boxes[1].footer, /Processed By/i);

  assert.equal(boxes[2].title, 'CUSTOMER / STORE REPRESENTATIVE');
  assert.equal(boxes[2].name, '');

  // When Warehouse Head is blank in Settings, box 2 name stays blank (never falls back to preparedBy)
  const blankWhBoxes = buildPickupFormSignatureBoxes({
    isCustomerStream: true,
    preparedBy: 'Processing Staff Alice',
    customerSigners: {
      financeHead: 'Analiza B. Benoza',
      warehouseHead: ''
    }
  });
  assert.equal(blankWhBoxes[1].name, '');
});

test('Operational modals & email service remove conflated Head of Warehouse / Processed By wording', () => {
  const modalSrc = readSrc('src/components/SupplierPickupFormModal.jsx');
  const wizardSrc = readSrc('src/components/SimpleSupplierRtvWizardModal.jsx');
  const pdfSrc = readSrc('src/utils/pickupFormPdf.js');
  const notifSrc = readSrc('src/services/notificationService.js');
  const cmTabSrc = readSrc('src/components/CreditMemosTab.jsx');

  assert.doesNotMatch(modalSrc, /Head of Warehouse \/ Processed By/);
  assert.doesNotMatch(pdfSrc, /Head of Warehouse \/ Processed By/);
  assert.match(wizardSrc, /wizard-signatories-readonly/);
  assert.match(notifSrc, /Processed By \(Staff\):/);
  assert.match(notifSrc, /Warehouse Head:/);
  assert.match(notifSrc, /Finance Head:/);
  assert.doesNotMatch(cmTabSrc, /credit_issued_by:\s*pu\.finance_head\s*\|\|\s*pu\.processed_by/);
});

test('pickupFormPdf.js restores canvas state in drawBadge and measures compact overflow before rendering', () => {
  const pdfSrc = readSrc('src/utils/pickupFormPdf.js');
  assert.match(pdfSrc, /function drawBadge[\s\S]*?ctx\.save\(\)[\s\S]*?ctx\.restore\(\)/);
  assert.match(pdfSrc, /function canFitCompactDualCopy/);
  assert.match(pdfSrc, /function drawPageNumberFooter/);
  assert.match(pdfSrc, /export function generatePickupFormPdfAttachments/);
});

test('planPdfAttachmentChunks keeps single multi-page PDF when under limit and splits by copy/part on overflow', () => {
  const buildPickupFormCopiesList = extractFunctionFromFile('src/utils/pickupFormPdf.js', 'buildPickupFormCopiesList');
  const planPdfAttachmentChunks = extractFunctionFromFile(
    'src/utils/pickupFormPdf.js',
    'planPdfAttachmentChunks',
    'const MAX_PDF_BASE64_CHARS = 2400000; const ADAPTIVE_JPEG_QUALITIES = [0.82, 0.72, 0.62];'
  );

  const copies = buildPickupFormCopiesList({
    ourCopyCount: 1,
    otherCopyCount: 1,
    isCustomerStream: true,
    companyShortLabel: 'PINGCON'
  });
  const copyGroups = [
    { fileSlug: copies[0].fileSlug, pages: ['c1p1', 'c1p2'] },
    { fileSlug: copies[1].fileSlug, pages: ['c2p1', 'c2p2'] }
  ];

  // Case 1: Fits in single PDF (100 chars per page <= 1000 cap)
  const singleChunks = planPdfAttachmentChunks(
    copyGroups,
    (pages) => 'A'.repeat(pages.length * 100),
    1000
  );
  assert.equal(singleChunks.length, 1);
  assert.equal(singleChunks[0].suffix, '');
  assert.equal(singleChunks[0].pageCount, 4);

  // Case 2: Total 4 pages exceeds 300 cap, but each 2-page copy fits (200 <= 300) -> splits cleanly by copy
  const byCopyChunks = planPdfAttachmentChunks(
    copyGroups,
    (pages) => 'B'.repeat(pages.length * 100),
    300
  );
  assert.equal(byCopyChunks.length, 2);
  assert.equal(byCopyChunks[0].suffix, '-Copy-1-Company');
  assert.equal(byCopyChunks[0].pageCount, 2);
  assert.equal(byCopyChunks[1].suffix, '-Copy-2-Customer');
  assert.equal(byCopyChunks[1].pageCount, 2);

  // Case 3: Even a 2-page copy exceeds 150 cap -> splits into Part-1-of-2 and Part-2-of-2 per copy
  const byPartChunks = planPdfAttachmentChunks(
    copyGroups,
    (pages) => 'C'.repeat(pages.length * 100),
    150
  );
  assert.equal(byPartChunks.length, 4);
  assert.equal(byPartChunks[0].suffix, '-Copy-1-Company-Part-1-of-2');
  assert.equal(byPartChunks[1].suffix, '-Copy-1-Company-Part-2-of-2');
  assert.equal(byPartChunks[2].suffix, '-Copy-2-Customer-Part-1-of-2');
  assert.equal(byPartChunks[3].suffix, '-Copy-2-Customer-Part-2-of-2');
});

test('buildPdfFromJpegPages emits valid multi-page US Letter PDF 1.4 bytes', () => {
  const buildPdfFromJpegPages = extractFunctionFromFile(
    'src/utils/pickupFormPdf.js',
    'buildPdfFromJpegPages',
    'const PAGE_W = 1700; const PAGE_H = 2200; const PDF_W = 612; const PDF_H = 792;'
  );
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfBytes = buildPdfFromJpegPages([fakeJpeg, fakeJpeg]);
  const text = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/MediaBox \[0 0 612 792\]/);
  assert.ok(text.endsWith('%%EOF\n'));
});
