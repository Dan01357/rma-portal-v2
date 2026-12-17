import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildPickupFormSignatureBoxes,
  formatDriverIdDisplay,
  getCutLineLabel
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

test('pickupFormPdf.js uses pure Vector PDF 1.4 engine without raster Canvas-to-JPEG rendering', () => {
  const pdfSrc = readSrc('src/utils/pickupFormPdf.js');
  assert.match(pdfSrc, /export function buildVectorPdfDocument/);
  assert.match(pdfSrc, /function canFitCompactDualCopy/);
  assert.match(pdfSrc, /function drawPageNumberFooter/);
  assert.match(pdfSrc, /export function generatePickupFormPdfAttachments/);
  assert.doesNotMatch(pdfSrc, /toDataURL\(['"]image\/jpeg['"]/);
});

test('formatDriverIdDisplay & getCutLineLabel match printed form reference across streams', () => {
  assert.equal(formatDriverIdDisplay("Driver's License (LTO)", ''), "Driver's License (LTO): ___________________");
  assert.equal(formatDriverIdDisplay("Driver's License (LTO)", 'N01-23-456789'), "Driver's License (LTO): N01-23-456789");
  assert.equal(formatDriverIdDisplay('', 'N01-23-456789'), 'N01-23-456789');
  assert.equal(formatDriverIdDisplay('', ''), '__________________________');
  assert.equal(getCutLineLabel(false), 'CUT HERE (50%) — SEPARATE COMPANY & SUPPLIER COPIES');
  assert.equal(getCutLineLabel(true), 'CUT HERE (50%) — SEPARATE COMPANY & CUSTOMER COPIES');
});

test('Vector PDF engine generates crisp US Letter dual-copy & multi-page PDFs across all 4 form types', async () => {
  const { build } = await import('esbuild');
  const os = await import('node:os');
  const tmpOut = path.join(os.tmpdir(), `pickup-form-pdf-test-${Date.now()}.mjs`);
  try {
    await build({
      entryPoints: [path.join(ROOT, 'src/utils/pickupFormPdf.js')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: tmpOut,
      define: { 'import.meta.env': '{}' }
    });
    const { pathToFileURL } = await import('node:url');
    const { generatePickupFormPdfAttachments, MAX_PDF_BASE64_CHARS } = await import(pathToFileURL(tmpOut).href);

    const baseSupplierReport = {
      id: 'sup-1',
      rma_number: 'RMA-TEST-2026-00287-RHY2P',
      rma_type: 'supplier_outbound',
      is_test_mode: true,
      supplier_name: 'Super Shopping Market, Inc.',
      product_name: "SS1235P UFC Swak'to Pack (Spaghetti Pasta 350g + Sweet Filipino with Parmesan Cheese Sauce 500g) x1",
      sku: 'SS1235P',
      quantity: 1,
      unit_name: 'pc',
      price: 72.69,
      price_with_vat: 72.69,
      expiry_date: '2026-12-17',
      ai_document_metadata: {
        our_company_name: 'PINGCON MARKETING CORPORATION',
        supplier_pickup: {
          disposition: 'supplier_debit',
          claim_number: 'RTV-TEST-2026-0045-YLAT',
          supplier_name: 'Super Shopping Market, Inc.',
          truck_plate: 'TEST',
          driver_name: 'test',
          driver_id_type: "Driver's License (LTO)",
          driver_license_no: '',
          processed_by: 'Danilo Alvaro Jr.',
          updated_at: '2026-12-17T05:54:00.000Z',
          photos: {}
        }
      }
    };

    // 1. Single-item Supplier Debit Claim -> 1-page compact dual-copy vector PDF
    const debitAttachments = generatePickupFormPdfAttachments({
      report: baseSupplierReport,
      isTestMode: true,
      preparedByOverride: 'Danilo Alvaro Jr.'
    });
    assert.equal(debitAttachments.length, 1);
    assert.equal(debitAttachments[0].pageCount, 1);
    assert.ok(debitAttachments[0].filename.startsWith('Debit-Claim-Form-RTV-TEST-2026-0045-YLAT'));
    assert.ok(debitAttachments[0].content.length < 60_000, 'Single-page vector PDF should stay compact');
    assert.ok(debitAttachments[0].content.length < MAX_PDF_BASE64_CHARS);

    const debitPdfText = Buffer.from(debitAttachments[0].content, 'base64').toString('latin1');
    assert.ok(debitPdfText.startsWith('%PDF-1.4\n'));
    assert.ok(debitPdfText.endsWith('%%EOF\n'));
    assert.match(debitPdfText, /\/MediaBox \[0 0 612 792\]/);
    assert.match(debitPdfText, /\/Count 1/);
    assert.match(debitPdfText, /\/BaseFont \/Helvetica-Bold/);
    assert.match(debitPdfText, /\/BaseFont \/ZapfDingbats/);
    assert.doesNotMatch(debitPdfText, /\/DCTDecode/, 'Must emit crisp vector PDF, not rasterized JPEG');
    assert.match(debitPdfText, /Driver's License \\\(LTO\\\): ___________________/);
    assert.doesNotMatch(debitPdfText, /\[Driver's License \(LTO\)\]/);
    assert.match(debitPdfText, /SEPARATE COMPANY & SUPPLIER COPIES/);

    // 2. Supplier Replacement -> Replacement-Form-*.pdf
    const supRepAttachments = generatePickupFormPdfAttachments({
      report: {
        ...baseSupplierReport,
        ai_document_metadata: {
          ...baseSupplierReport.ai_document_metadata,
          supplier_pickup: {
            ...baseSupplierReport.ai_document_metadata.supplier_pickup,
            disposition: 'supplier_exchange',
            claim_number: 'REP-TEST-2026-0012'
          }
        }
      },
      isTestMode: true
    });
    assert.equal(supRepAttachments.length, 1);
    assert.ok(supRepAttachments[0].filename.startsWith('Replacement-Form-REP-TEST-2026-0012'));
    const supRepText = Buffer.from(supRepAttachments[0].content, 'base64').toString('latin1');
    assert.match(supRepText, /SUPPLIER REPLACEMENT \/ EXCHANGE & PICKUP FORM/);

    // 3. Customer Credit Memo -> 1-page dual-copy with Finance Head, Warehouse Head & VAT breakdown
    const custCreditReport = {
      id: 'cust-1',
      rma_number: 'RMA-2026-00501-CUST',
      rma_type: 'customer_inbound',
      store_branch: 'SM Hypermarket North EDSA',
      customer_name: 'Super Shopping Market, Inc.',
      product_name: 'Century Tuna Flakes in Oil 180g x 48',
      sku: 'CT-180-48',
      quantity: 2,
      unit_name: 'cs',
      pieces_per_case: 48,
      price: 2150.4,
      price_with_vat: 2150.4,
      expiry_date: '2027-06-30',
      ai_document_metadata: {
        customer_pickup: {
          destination_name: 'Super Shopping Market, Inc.',
          destination_address: 'SM Hypermarket North EDSA, Quezon City'
        },
        supplier_pickup: {
          disposition: 'customer_credit',
          claim_number: 'CM-2026-0099',
          processed_by: 'Maria Santos',
          updated_at: '2026-12-17T06:15:00.000Z',
          picked_up_at: '2026-12-17T06:15:00.000Z'
        }
      }
    };
    const custCreditAttachments = generatePickupFormPdfAttachments({
      report: custCreditReport,
      isTestMode: false,
      financeHeadOverride: 'Analiza B. Benoza',
      warehouseHeadOverride: 'Roberto Reyes'
    });
    assert.equal(custCreditAttachments.length, 1);
    assert.equal(custCreditAttachments[0].pageCount, 1);
    assert.ok(custCreditAttachments[0].filename.startsWith('Customer-Credit-Handover-Form-CM-2026-0099'));
    const custCreditText = Buffer.from(custCreditAttachments[0].content, 'base64').toString('latin1');
    assert.match(custCreditText, /CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM/);
    assert.match(custCreditText, /FINANCE HEAD/);
    assert.match(custCreditText, /WAREHOUSE HEAD/);
    assert.match(custCreditText, /Non-VAT Base:/);
    assert.match(custCreditText, /SEPARATE COMPANY & CUSTOMER COPIES/);

    // 4. Customer Replacement -> Customer-Buffer-Replacement-Form-*.pdf
    const custRepAttachments = generatePickupFormPdfAttachments({
      report: {
        ...custCreditReport,
        ai_document_metadata: {
          ...custCreditReport.ai_document_metadata,
          supplier_pickup: {
            ...custCreditReport.ai_document_metadata.supplier_pickup,
            disposition: 'customer_exchange',
            claim_number: 'REP-2026-0088'
          }
        }
      },
      isTestMode: false
    });
    assert.equal(custRepAttachments.length, 1);
    assert.ok(custRepAttachments[0].filename.startsWith('Customer-Buffer-Replacement-Form-REP-2026-0088'));
    const custRepText = Buffer.from(custRepAttachments[0].content, 'base64').toString('latin1');
    assert.match(custRepText, /CUSTOMER REPLACEMENT & HANDOVER VALIDATION FORM/);

    // 5. Multi-item (20 items) overflow -> clean multi-page pagination with (Continued) & Page X of Y
    const multiReports = Array.from({ length: 20 }, (_, i) => ({
      ...baseSupplierReport,
      id: `multi-${i + 1}`,
      rma_number: `RMA-TEST-2026-${String(300 + i).padStart(5, '0')}-M${i + 1}`,
      product_name: `SKU-${String(i + 1).padStart(3, '0')} Wholesale Sample Product Item #${i + 1} (Family Size Pack 500g x 12)`,
      sku: `SKU-${String(i + 1).padStart(3, '0')}`,
      quantity: (i % 5) + 1,
      price: 125.5 + i * 10,
      price_with_vat: 125.5 + i * 10,
      expiry_date: `2027-0${(i % 9) + 1}-15`
    }));
    const multiAttachments = generatePickupFormPdfAttachments({
      reports: multiReports,
      isTestMode: true,
      preparedByOverride: 'Danilo Alvaro Jr.'
    });
    assert.equal(multiAttachments.length, 1);
    assert.ok(multiAttachments[0].pageCount >= 4, `Expected >=4 US Letter pages for 2 copies of 20 items, got ${multiAttachments[0].pageCount}`);
    assert.ok(multiAttachments[0].content.length < MAX_PDF_BASE64_CHARS);
    const multiText = Buffer.from(multiAttachments[0].content, 'base64').toString('latin1');
    assert.match(multiText, /\\\(Continued\\\)/);
    assert.match(multiText, /Page 1 of /);
    assert.match(multiText, /TOTAL SUMMARY \\\(20 LINES\\\):/);
  } finally {
    if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  }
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
