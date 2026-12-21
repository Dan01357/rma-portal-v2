import tls from 'node:tls';
import zlib from 'node:zlib';
import { supabase } from './supabase.js';
import { authorizeCronOrAdmin } from './cronAuth.js';
import {
  isRealSupplierName
} from '../../src/utils/rmaHelpers.js';

const DEFAULT_SANDBOX_EMAIL = 'mgan@pingconmarketing.com';
const DEFAULT_EMAIL_RECIPIENTS = {
  toEmail: 'azgodev@gmail.com',
  baseCcList: [
    'mgan@pingconmarketing.com',
    'marketing@pingconmarketing.com',
    'azgan@pingconmarketing.com',
    'jaezelle.benito@pingconmarketing.com'
  ]
};
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  getSupplierDirectorySettingsKey,
  parseSupplierDirectoryValue,
  isBlockedLiveDirectoryContact
} from '../../src/utils/supplierDirectoryHelpers.js';
import {
  normalizeSupplierGroupKey,
  buildSupplierDirectoryMap,
  lookupSupplierDirectoryContact,
  splitEmailStringOrList
} from '../../src/utils/followUpWorkflow.js';
import { getProcessedSupplierDocuments } from '../../src/utils/supplierIntegrity.js';

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function colLettersToZeroIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function excelSerialToYmd(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 20000 || n > 80000) return '';
  const utcMs = Math.round((n - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function normalizeYmdInput(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const converted = excelSerialToYmd(s);
    if (converted) return converted;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Extracts entries from a ZIP/XLSX Buffer using the ZIP Central Directory
 * so both Stored (method 0) and Deflate-compressed (method 8, Excel/Sheets/Calc) workbooks parse cleanly.
 */
export function parseZipEntriesFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid XLSX/ZIP buffer.');
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP End-Of-Central-Directory signature not found.');
  }

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const entries = new Map();

  let offset = cdOffset;
  for (let idx = 0; idx < totalEntries && offset + 46 <= buf.length; idx += 1) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');

    if (localHeaderOffset + 30 <= buf.length && buf.readUInt32LE(localHeaderOffset) === 0x04034b50) {
      const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const slice = buf.subarray(dataStart, dataStart + compSize);
      let rawBytes;
      if (method === 0) {
        rawBytes = slice;
      } else if (method === 8) {
        rawBytes = zlib.inflateRawSync(slice);
      } else {
        rawBytes = slice;
      }
      entries.set(name, rawBytes);
    }

    offset += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function parseSharedStringsXml(xmlText) {
  if (!xmlText) return [];
  const strings = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = siRe.exec(xmlText)) !== null) {
    const inner = match[1];
    const tParts = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch;
    while ((tMatch = tRe.exec(inner)) !== null) {
      tParts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(tParts.join(''));
  }
  return strings;
}

function parseWorksheetRows(sheetXml, sharedStrings = []) {
  const rows = [];
  const rowRe = /<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const rowNumber = parseInt(rowMatch[1], 10);
    const rowInner = rowMatch[2];
    const rowArr = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;
    while ((cellMatch = cellRe.exec(rowInner)) !== null) {
      const attrs = cellMatch[1] || '';
      const body = cellMatch[2] || '';
      const refM = /\br="([A-Z]+)\d+"/.exec(attrs);
      const colIdx = refM ? colLettersToZeroIndex(refM[1]) : rowArr.length;
      const typeM = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeM ? typeM[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const isParts = [];
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(body)) !== null) {
          isParts.push(decodeXmlEntities(tm[1]));
        }
        value = isParts.join('');
      } else {
        const vM = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const rawVal = vM ? decodeXmlEntities(vM[1]) : '';
        if (cellType === 's') {
          const sIdx = parseInt(rawVal, 10);
          value = Number.isFinite(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : '';
        } else if (cellType === 'b') {
          value = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = rawVal;
        }
      }

      rowArr[colIdx] = value;
    }
    rows[rowNumber - 1] = rowArr;
  }
  return Array.from({ length: rows.length }, (_, idx) => (Array.isArray(rows[idx]) ? rows[idx] : []));
}

/**
 * Parses an edited or original single-item RMA Alert mirror `.xlsx` buffer into structured field updates.
 */
export function extractRmaUpdatesFromXlsxBuffer(buffer, { subjectHint = '' } = {}) {
  const entries = parseZipEntriesFromBuffer(buffer);
  let sharedStringsEntry = entries.get('xl/sharedStrings.xml');
  if (!sharedStringsEntry) {
    for (const [k, v] of entries.entries()) {
      if (/^xl\/sharedstrings\.xml$/i.test(k)) {
        sharedStringsEntry = v;
        break;
      }
    }
  }
  const sharedStrings = sharedStringsEntry
    ? parseSharedStringsXml(sharedStringsEntry.toString('utf8'))
    : [];

  let sheetEntryName = 'xl/worksheets/sheet1.xml';
  if (!entries.has(sheetEntryName)) {
    for (const key of entries.keys()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
        sheetEntryName = key;
        break;
      }
    }
  }
  if (!entries.has(sheetEntryName)) {
    throw new Error('Worksheet XML not found inside uploaded .xlsx workbook.');
  }

  const rows = parseWorksheetRows(entries.get(sheetEntryName).toString('utf8'), sharedStrings);
  const fieldMap = {};
  let fieldColIdx = -1;
  let valueColIdx = -1;
  let hasRmaHeaderBanner = false;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] || [];
    const trimmedCells = Array.from(row, (c) => String(c ?? '').trim());
    if (!trimmedCells.some(Boolean)) continue;

    const detectedFieldCol = trimmedCells.findIndex((c) => /^field$/i.test(c));
    const detectedValueCol = trimmedCells.findIndex((c) => /^value$/i.test(c));
    if (detectedFieldCol >= 0 && detectedValueCol >= 0) {
      fieldColIdx = detectedFieldCol;
      valueColIdx = detectedValueCol;
      continue;
    }

    if (trimmedCells.some((c) => /^(?:\[TEST\]\s*)?WHOLESALE RMA|2-WAY EMAIL/i.test(c))) {
      hasRmaHeaderBanner = true;
      continue;
    }

    const effFieldIdx = fieldColIdx >= 0 ? fieldColIdx : 0;
    const effValueIdx = valueColIdx >= 0 ? valueColIdx : 1;
    const fieldName = String(row[effFieldIdx] ?? '').trim();
    if (!fieldName || /^(?:serial\s*no\.?|field|sn)$/i.test(fieldName)) continue;

    const fieldVal = row[effValueIdx] !== undefined && row[effValueIdx] !== null ? String(row[effValueIdx]).trim() : '';
    fieldMap[fieldName.toLowerCase()] = fieldVal;
  }

  const getField = (...keys) => {
    for (const k of keys) {
      const v = fieldMap[k.toLowerCase()];
      if (v !== undefined) return v;
    }
    return undefined;
  };

  const rmaNumber = String(getField('RMA Number', 'rma_number') || '').trim().toUpperCase();
  const hasFieldValueHeader = fieldColIdx >= 0 && valueColIdx >= 0;
  const hasRmaNumberLabel =
    Object.prototype.hasOwnProperty.call(fieldMap, 'rma number') ||
    Object.prototype.hasOwnProperty.call(fieldMap, 'rma_number');
  const hasValidRmaFormat = /^(?:RMA|RMASTATUS)-(?:TEST-)?\d{4}-/i.test(rmaNumber);
  const hasKnownRmaMetaLabel = [
    'test mode',
    'logistics stream',
    'supplier / vendor name',
    'supplier / vendor',
    'defect / return reason',
    'barcode',
    'product description'
  ].some((k) => Object.prototype.hasOwnProperty.call(fieldMap, k));
  const isRmaWorksheet = Boolean(
    hasRmaHeaderBanner ||
    (hasRmaNumberLabel && (hasValidRmaFormat || hasFieldValueHeader || hasKnownRmaMetaLabel))
  );

  const testModeVal = String(getField('Test Mode', 'is_test') || '').trim().toLowerCase();
  const emailSubjectVal = String(subjectHint || getField('Email Subject', 'Subject') || '').trim();
  const hasTestSubjectTag = /\[TEST\]/i.test(emailSubjectVal);
  const isTestHint = /^(?:rma|rmastatus)-test-/i.test(rmaNumber) || testModeVal.startsWith('yes') || testModeVal === 'true' || hasTestSubjectTag;

  const patch = {
    store_branch: getField('Store / Branch'),
    supplier_name: getField('Supplier / Vendor Name', 'Supplier / Vendor'),
    supplier_email_to: sanitizeEmailListStr(getField('Supplier Email (To)')),
    supplier_email_cc: sanitizeEmailListStr(getField('Supplier Email (CC)')),
    code: getField('Assigned SKU', 'SKU'),
    name: getField('Product Description', 'Product Name'),
    quantity: getField('Quantity'),
    unit_name: getField('Packaging Unit', 'Unit'),
    price: getField('Unit Price (Non-VAT, PHP)', 'Unit Price (PHP)', 'Price'),
    price_with_vat: getField('Unit Price (w/ 12% VAT, PHP)', 'Price w/ VAT (PHP)'),
    reason: getField('Defect / Return Reason'),
    explanation: getField('Explanation / Notes', 'Explanation'),
    si_number: getField('Sales Invoice (SI) #'),
    dr_number: getField('Delivery Receipt (DR) #'),
    po_number: getField('Purchase Order (PO) #'),
    batch_lot_number: getField('Batch / Lot #'),
    expiry_date: getField('Expiry Date (YYYY-MM-DD)'),
    warehouse_location: getField('Warehouse Location'),
    ae_name: getField('Account Executive (AE)'),
    ae_email: getField('AE Email')
  };

  return {
    isRmaWorksheet,
    rmaNumber,
    isTestHint,
    fieldMap,
    patch
  };
}

function cleanEmailAddr(raw) {
  const m = String(raw || '').match(/<([^>]+)>/);
  const candidate = (m ? m[1] : String(raw || ''))
    .trim()
    .replace(/^mailto:/i, '')
    .trim()
    .toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : '';
}

function sanitizeEmailListStr(raw) {
  if (raw === undefined || raw === null) return undefined;
  return String(raw)
    .split(/[,;\n]+/)
    .map((part) => part.trim().replace(/^mailto:/i, '').trim())
    .filter(Boolean)
    .join(', ');
}

export function extractInviteEmailsForReport(settingsRows = [], targetRma = '', existingIsTest = false) {
  const inviteEmailsSet = new Set();
  const normTarget = String(targetRma || '').trim().toUpperCase();
  if (!normTarget) return inviteEmailsSet;

  const inviteRow = (settingsRows || []).find((s) => s?.key === 'customer_rma_invites_store');
  if (!inviteRow?.value) return inviteEmailsSet;

  let list = [];
  try {
    const parsed = typeof inviteRow.value === 'string' ? JSON.parse(inviteRow.value) : inviteRow.value;
    if (Array.isArray(parsed)) list = parsed;
  } catch { }

  for (const inv of list) {
    if (!inv || typeof inv !== 'object') continue;
    if (String(inv.status || 'active').toLowerCase() === 'revoked') continue;
    if (String(inv.rma_number || '').trim().toUpperCase() !== normTarget) continue;
    const invIsTest = Boolean(
      inv.is_test ||
      /^RMA-TEST-/i.test(inv.rma_number || '') ||
      String(inv.token || '').startsWith('inv_test_')
    );
    if (invIsTest !== Boolean(existingIsTest)) continue;

    const candidates = [
      ...(Array.isArray(inv.allowed_emails) ? inv.allowed_emails : []),
      ...(Array.isArray(inv.authorized_emails) ? inv.authorized_emails : []),
      inv.authorized_email
    ];
    for (const raw of candidates) {
      const clean = cleanEmailAddr(raw);
      if (clean) inviteEmailsSet.add(clean);
    }
  }
  return inviteEmailsSet;
}

export function extractAuthorizedEmailsFromSettings(settingsRows = []) {
  const liveEmailsSet = new Set([
    DEFAULT_EMAIL_RECIPIENTS.toEmail.toLowerCase(),
    ...DEFAULT_EMAIL_RECIPIENTS.baseCcList.map((e) => e.toLowerCase())
  ]);
  const testEmailsSet = new Set([
    String(DEFAULT_SANDBOX_EMAIL || 'mgan@pingconmarketing.com').trim().toLowerCase()
  ]);

  const addEmailsToSet = (targetSet, raw) => {
    if (!raw) return;
    const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
    arr.forEach((entry) => {
      const c = cleanEmailAddr(entry);
      if (c) targetSet.add(c);
    });
  };

  for (const row of settingsRows) {
    if (!row?.key) continue;
    try {
      const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
      if (row.key === 'email_recipients' && parsed && typeof parsed === 'object') {
        addEmailsToSet(liveEmailsSet, parsed.toList);
        addEmailsToSet(liveEmailsSet, parsed.toEmail);
        addEmailsToSet(liveEmailsSet, parsed.to);
        addEmailsToSet(liveEmailsSet, parsed.baseCcList);
        addEmailsToSet(liveEmailsSet, parsed.ccList);
        addEmailsToSet(liveEmailsSet, parsed.cc);
      }
      if (row.key === 'email_recipients_by_type' && parsed && typeof parsed === 'object') {
        Object.values(parsed).forEach((prof) => {
          if (!prof || typeof prof !== 'object') return;
          addEmailsToSet(liveEmailsSet, prof.toList);
          addEmailsToSet(liveEmailsSet, prof.toEmail);
          addEmailsToSet(liveEmailsSet, prof.to);
          addEmailsToSet(liveEmailsSet, prof.ccList);
          addEmailsToSet(liveEmailsSet, prof.cc);
        });
      }
      if (row.key === 'test_sandbox_email' && parsed) {
        addEmailsToSet(testEmailsSet, parsed);
      }
      if (row.key === 'test_email_recipients' && parsed && typeof parsed === 'object') {
        addEmailsToSet(testEmailsSet, parsed.toList);
        addEmailsToSet(testEmailsSet, parsed.toEmail);
        addEmailsToSet(testEmailsSet, parsed.to);
        addEmailsToSet(testEmailsSet, parsed.baseCcList);
        addEmailsToSet(testEmailsSet, parsed.ccList);
        addEmailsToSet(testEmailsSet, parsed.cc);
      }
      if (row.key === 'test_email_recipients_by_type' && parsed && typeof parsed === 'object') {
        Object.values(parsed).forEach((prof) => {
          if (!prof || typeof prof !== 'object') return;
          addEmailsToSet(testEmailsSet, prof.toList);
          addEmailsToSet(testEmailsSet, prof.toEmail);
          addEmailsToSet(testEmailsSet, prof.to);
          addEmailsToSet(testEmailsSet, prof.ccList);
          addEmailsToSet(testEmailsSet, prof.cc);
        });
      }
    } catch { }
  }
  return { liveEmailsSet, testEmailsSet };
}

export function isSenderAuthorizedForReport(senderEmail, report, adminEmailsSet, { liveEmailsSet, testEmailsSet, inviteEmailsSet } = {}) {
  const clean = cleanEmailAddr(senderEmail);
  if (!clean) return false;
  if (adminEmailsSet?.has(clean)) return true;
  if (liveEmailsSet?.has(clean)) return true;
  if (inviteEmailsSet?.has(clean)) return true;
  const reportIsTest = Boolean(
    report?.ai_document_metadata?.is_test ||
    report?.ai_document_metadata?.test_mode ||
    /^RMA-TEST-/i.test(report?.rma_number || '') ||
    String(report?.notes || '').includes('[TEST_MODE]')
  );
  if (reportIsTest && testEmailsSet?.has(clean)) return true;
  if (report?.ae_email && cleanEmailAddr(report.ae_email) === clean) return true;
  if (report?.reporter_contact && cleanEmailAddr(report.reporter_contact) === clean) return true;

  const assignedSupplierEmails = new Set();
  const collectEmails = (raw) => {
    splitEmailStringOrList(raw).forEach((e) => assignedSupplierEmails.add(e));
  };
  const fu = report?.ai_document_metadata?.follow_up;
  const pickup = report?.ai_document_metadata?.supplier_pickup;
  collectEmails(report?.supplier_email_to);
  collectEmails(report?.supplier_email_cc);
  collectEmails(fu?.supplier_email_to);
  collectEmails(fu?.supplier_email_cc);
  collectEmails(pickup?.supplier_email_to);
  collectEmails(pickup?.supplier_email_cc);
  if (assignedSupplierEmails.has(clean)) return true;

  const domain = clean.split('@')[1] || '';
  return ['pingconmarketing.com', 'a2z2go.net', 'keysysincorporated.com'].includes(domain);
}

const IMAP_RMA_UPDATE_COLUMNS =
  'id, rma_number, rma_type, parent_rma_id, status, disposition, supplier_name, store_branch, code, name, quantity, total_quantity, unit_name, price, price_with_vat, reason, explanation, si_number, dr_number, po_number, invoice_dr_number, batch_lot_number, expiry_date, warehouse_location, ae_name, ae_email, reporter_contact, notes, ai_document_metadata, audit_trail, created_at';

async function safeUpdateTableRow(table, rowId, rowUpdates) {
  if (!rowId || !rowUpdates || Object.keys(rowUpdates).length === 0) return null;
  let candidate = { ...rowUpdates };
  const returnCols = table === 'rma_reports' ? 'id, rma_number, status' : 'id';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (Object.keys(candidate).length === 0) return null;
    const { data, error } = await supabase
      .from(table)
      .update(candidate)
      .eq('id', rowId)
      .select(returnCols);
    if (!error) {
      return Array.isArray(data) && data[0] ? data[0] : null;
    }
    const errMsg = String(error.message || '');
    const colM =
      errMsg.match(/Could not find the '([^']+)' column/i) ||
      errMsg.match(/column [a-zA-Z0-9_.]*\.([a-zA-Z0-9_]+) does not exist/i);
    if (colM?.[1] && colM[1] in candidate) {
      delete candidate[colM[1]];
      continue;
    }
    throw new Error(errMsg);
  }
  return null;
}

/**
 * Applies parsed `.xlsx` reply changes onto Supabase `rma_reports` and `supplier_directory_store`.
 */
export async function applyRmaXlsxUpdates({
  buffer,
  rmaNumberHint = '',
  senderEmail = '',
  subjectHint = '',
  sourceLabel = 'manual_upload',
  bypassSenderCheck = false,
  xlsxPasswords = null
}) {
  const { resolveXlsxProtectionConfig, decryptXlsxBufferIfNeeded } = await import('./xlsxCrypto.js');
  let effectivePasswords = Array.isArray(xlsxPasswords) ? xlsxPasswords : (xlsxPasswords ? [xlsxPasswords] : []);
  if (effectivePasswords.length === 0) {
    const protCfg = await resolveXlsxProtectionConfig(supabase);
    if (Array.isArray(protCfg?.allPasswords) && protCfg.allPasswords.length > 0) {
      effectivePasswords = protCfg.allPasswords;
    } else if (protCfg?.rawPassword) {
      effectivePasswords = [protCfg.rawPassword];
    }
  }
  const { buffer: decryptedBuffer } = await decryptXlsxBufferIfNeeded(buffer, effectivePasswords);
  const parsed = extractRmaUpdatesFromXlsxBuffer(decryptedBuffer, { subjectHint });
  if (!parsed.isRmaWorksheet) {
    if (bypassSenderCheck) {
      throw new Error('Uploaded .xlsx is not a recognized RMA Alert worksheet (missing RMA Number field).');
    }
    return {
      skipped: true,
      nonRmaWorksheet: true,
      reason: 'NOT_AN_RMA_WORKSHEET',
      rmaNumber: null,
      senderEmail
    };
  }
  const targetRma = parsed.rmaNumber || String(rmaNumberHint || '').trim().toUpperCase();
  if (!targetRma || !/^RMA-(?:TEST-)?\d{4}-/i.test(targetRma)) {
    throw new Error(`Invalid or missing RMA Number in uploaded .xlsx (${targetRma || 'blank'}).`);
  }

  const [{ data: matchedRows, error: fetchErr }, { data: adminRows }, { data: settingsRows }] = await Promise.all([
    supabase.from('rma_reports').select(IMAP_RMA_UPDATE_COLUMNS).ilike('rma_number', targetRma).limit(20),
    supabase.from('admin_users').select('email, is_active'),
    supabase
      .from('rma_settings')
      .select('key, value')
      .in('key', [
        'email_recipients',
        'email_recipients_by_type',
        'test_email_recipients',
        'test_email_recipients_by_type',
        'test_sandbox_email',
        SUPPLIER_DIRECTORY_SETTINGS_KEY,
        TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
        'customer_rma_invites_store'
      ])
  ]);

  if (fetchErr) throw new Error(`Failed loading target RMA ${targetRma}: ${fetchErr.message}`);
  const exactMatchedRows = (matchedRows || []).filter(
    (r) => String(r.rma_number || '').toUpperCase() === targetRma && !r.parent_rma_id
  );
  // Prefer supplier_outbound when Customer & Supplier rows share the same rma_number (email reply sync targets Supplier RTV follow-ups)
  const existing =
    exactMatchedRows.find((r) => r.rma_type === 'supplier_outbound') ||
    exactMatchedRows[0] ||
    (matchedRows || []).find((r) => r.rma_type === 'supplier_outbound') ||
    matchedRows?.[0];
  if (!existing) {
    throw new Error(`RMA record ${targetRma} not found in database.`);
  }

  const existingIsTest = Boolean(existing?.ai_document_metadata?.is_test || existing?.ai_document_metadata?.test_mode || /^RMA-TEST-/i.test(existing.rma_number || '') || String(existing.notes || '').includes('[TEST_MODE]'));
  if (parsed.isTestHint && !existingIsTest) {
    throw new Error(`Test Mode worksheet cannot modify Live Production RMA ${targetRma}.`);
  }
  if (!parsed.isTestHint && existingIsTest) {
    throw new Error(`Live worksheet cannot modify Test Mode Sandbox RMA ${targetRma}.`);
  }

  const adminSet = new Set(
    (adminRows || [])
      .filter((a) => a.is_active !== false && a.email)
      .map((a) => cleanEmailAddr(a.email))
      .filter(Boolean)
  );
  const authorizedSets = extractAuthorizedEmailsFromSettings(settingsRows || []);
  const inviteEmailsSet = extractInviteEmailsForReport(settingsRows || [], targetRma, existingIsTest);

  if (
    !bypassSenderCheck &&
    senderEmail &&
    !isSenderAuthorizedForReport(senderEmail, existing, adminSet, { ...authorizedSets, inviteEmailsSet })
  ) {
    return {
      skipped: true,
      reason: 'UNAUTHORIZED_SENDER',
      rmaNumber: targetRma,
      senderEmail
    };
  }

  const activeDirKey = getSupplierDirectorySettingsKey(existingIsTest);
  const activeDirRow = (settingsRows || []).find((s) => s.key === activeDirKey);
  const activeDirMap = buildSupplierDirectoryMap(activeDirRow?.value);

  const patch = parsed.patch || {};
  const updates = {};
  const changedFields = [];
  const compareAssignStr = (col, incoming, allowClear = false) => {
    if (incoming === undefined) return;
    const clean = String(incoming).trim();
    if (!clean && !allowClear) return;
    const prev = String(existing[col] ?? '').trim();
    if (clean !== prev) {
      updates[col] = clean || null;
      changedFields.push(col);
    }
  };

  if (existing.rma_type !== 'supplier_outbound') {
    compareAssignStr('store_branch', patch.store_branch);
  }
  const processedDocGuard = getProcessedSupplierDocuments(existing);
  const skippedProtectedSupplier = Boolean(
    processedDocGuard.isProtected &&
    patch.supplier_name !== undefined &&
    String(patch.supplier_name || '').trim() &&
    String(patch.supplier_name || '').trim().toLowerCase() !== String(existing.supplier_name || '').trim().toLowerCase()
  );
  if (!processedDocGuard.isProtected) {
    compareAssignStr('supplier_name', patch.supplier_name);
  }
  compareAssignStr('code', patch.code);
  compareAssignStr('name', patch.name);
  compareAssignStr('unit_name', patch.unit_name);
  compareAssignStr('reason', patch.reason);
  compareAssignStr('explanation', patch.explanation);
  compareAssignStr('si_number', patch.si_number);
  compareAssignStr('dr_number', patch.dr_number);
  compareAssignStr('po_number', patch.po_number);
  compareAssignStr('batch_lot_number', patch.batch_lot_number);
  compareAssignStr('warehouse_location', patch.warehouse_location);
  compareAssignStr('ae_name', patch.ae_name);
  compareAssignStr('ae_email', patch.ae_email);
  if (patch.dr_number !== undefined && String(patch.dr_number).trim()) {
    const cleanDr = String(patch.dr_number).trim();
    if (cleanDr !== String(existing.invoice_dr_number || '').trim()) {
      updates.invoice_dr_number = cleanDr;
    }
  }

  if (patch.expiry_date !== undefined && String(patch.expiry_date).trim()) {
    const ymd = normalizeYmdInput(patch.expiry_date);
    if (ymd && ymd !== String(existing.expiry_date || '').slice(0, 10)) {
      updates.expiry_date = ymd;
      if (!changedFields.includes('expiry_date')) changedFields.push('expiry_date');
    }
  }

  const assignNum = (col, rawVal) => {
    if (rawVal === undefined || String(rawVal).trim() === '') return;
    const parsedNum = Number(String(rawVal).replace(/[,\s]/g, ''));
    if (Number.isFinite(parsedNum) && parsedNum >= 0 && parsedNum !== Number(existing[col] ?? 0)) {
      updates[col] = parsedNum;
      changedFields.push(col);
    }
  };
  assignNum('quantity', patch.quantity);
  if (updates.quantity !== undefined) {
    updates.total_quantity = updates.quantity;
  }
  assignNum('price', patch.price);
  assignNum('price_with_vat', patch.price_with_vat);

  const resolveEmailsWithDirAutoFill = ({ nextSup, prevSup, incomingTo, incomingCc, prevTo, prevCc }) => {
    const cleanNextTo = incomingTo !== undefined ? String(incomingTo).trim() : '';
    const cleanNextCc = incomingCc !== undefined ? String(incomingCc).trim() : '';
    const cleanPrevTo = String(prevTo || '').trim();
    const cleanPrevCc = String(prevCc || '').trim();
    const supChanged = Boolean(
      isRealSupplierName(nextSup) &&
      normalizeSupplierGroupKey(nextSup) !== normalizeSupplierGroupKey(prevSup)
    );
    const toExplicitlyEdited = incomingTo !== undefined && cleanNextTo !== cleanPrevTo;
    const ccExplicitlyEdited = incomingCc !== undefined && cleanNextCc !== cleanPrevCc;

    if (toExplicitlyEdited || ccExplicitlyEdited) {
      return {
        emailTo: toExplicitlyEdited ? cleanNextTo : cleanPrevTo,
        emailCc: ccExplicitlyEdited ? cleanNextCc : cleanPrevCc,
        explicitClear: toExplicitlyEdited && !cleanNextTo
      };
    }

    if (supChanged) {
      const dirMatch = lookupSupplierDirectoryContact(activeDirMap, nextSup);
      if (dirMatch) {
        return {
          emailTo: dirMatch.emailToList.join(', '),
          emailCc: dirMatch.emailCcList.join(', '),
          explicitClear: false
        };
      }
      return { emailTo: '', emailCc: '', explicitClear: true };
    }

    if (!cleanPrevTo && isRealSupplierName(nextSup)) {
      const dirMatch = lookupSupplierDirectoryContact(activeDirMap, nextSup);
      if (dirMatch) {
        return {
          emailTo: dirMatch.emailToList.join(', '),
          emailCc: cleanPrevCc || dirMatch.emailCcList.join(', '),
          explicitClear: false
        };
      }
    }

    return { emailTo: cleanPrevTo, emailCc: cleanPrevCc, explicitClear: false };
  };

  const prevMeta = (existing.ai_document_metadata && typeof existing.ai_document_metadata === 'object')
    ? existing.ai_document_metadata
    : {};
  const prevFollowUp = (prevMeta.follow_up && typeof prevMeta.follow_up === 'object') ? prevMeta.follow_up : {};
  const prevPickup = (prevMeta.supplier_pickup && typeof prevMeta.supplier_pickup === 'object') ? prevMeta.supplier_pickup : {};
  const nextFollowUp = { ...prevFollowUp };
  delete nextFollowUp.by_supplier;
  delete nextFollowUp.item_emails;
  let nextPickup = prevMeta.supplier_pickup ? { ...prevPickup } : null;
  let metaChanged = false;

  const prevTopSup = String(existing.supplier_name || '').trim();
  const nextTopSup = String(updates.supplier_name || prevTopSup).trim();
  const prevTopTo = String(prevFollowUp.supplier_email_to || prevPickup.supplier_email_to || '').trim();
  const prevTopCc = String(prevFollowUp.supplier_email_cc || prevPickup.supplier_email_cc || '').trim();
  const resolvedTopEmails = resolveEmailsWithDirAutoFill({
    nextSup: nextTopSup,
    prevSup: prevTopSup,
    incomingTo: patch.supplier_email_to,
    incomingCc: patch.supplier_email_cc,
    prevTo: prevTopTo,
    prevCc: prevTopCc
  });

  if (resolvedTopEmails.emailTo !== prevTopTo || resolvedTopEmails.explicitClear) {
    if (resolvedTopEmails.emailTo || (patch.supplier_email_to !== undefined && prevTopTo) || resolvedTopEmails.explicitClear) {
      nextFollowUp.supplier_email_to = resolvedTopEmails.emailTo;
      if (resolvedTopEmails.explicitClear && !resolvedTopEmails.emailTo) {
        nextFollowUp.supplier_email_cleared = true;
      } else {
        delete nextFollowUp.supplier_email_cleared;
      }
      if (nextPickup) nextPickup.supplier_email_to = resolvedTopEmails.emailTo;
      if (!changedFields.includes('supplier_email_to')) changedFields.push('supplier_email_to');
      metaChanged = true;
    }
  }
  if (resolvedTopEmails.emailCc !== prevTopCc) {
    nextFollowUp.supplier_email_cc = resolvedTopEmails.emailCc;
    if (nextPickup) nextPickup.supplier_email_cc = resolvedTopEmails.emailCc;
    if (!changedFields.includes('supplier_email_cc')) changedFields.push('supplier_email_cc');
    metaChanged = true;
  }
  if (nextTopSup && isRealSupplierName(nextTopSup)) {
    nextFollowUp.supplier_name = nextTopSup;
    if (nextPickup) {
      nextPickup.supplier_name = nextTopSup;
      metaChanged = true;
    }
  }

  if (
    prevFollowUp.manually_disabled !== true &&
    nextFollowUp.enabled !== true &&
    (nextFollowUp.supplier_email_to || patch.supplier_name)
  ) {
    nextFollowUp.enabled = true;
    if (!nextFollowUp.started_at) {
      nextFollowUp.started_at = existing.created_at || new Date().toISOString();
    }
    metaChanged = true;
  }

  if (changedFields.length === 0) {
    return {
      success: true,
      noChanges: true,
      rmaNumber: targetRma,
      changedFields: [],
      report: existing
    };
  }

  const actorLabel = cleanEmailAddr(senderEmail) || sourceLabel;
  const nowIso = new Date().toISOString();
  if (metaChanged || (existingIsTest && (!prevMeta.is_test || !prevMeta.test_mode))) {
    updates.ai_document_metadata = {
      ...prevMeta,
      ...(existingIsTest ? { is_test: true, test_mode: true } : {}),
      ...(nextPickup ? { supplier_pickup: nextPickup } : {}),
      follow_up: nextFollowUp
    };
  }
  if (existingIsTest) {
    const existingNotesStr = String(existing.notes || '').trim();
    if (updates.notes !== undefined) {
      if (!String(updates.notes).includes('[TEST_MODE]')) {
        updates.notes = `[TEST_MODE] ${String(updates.notes).trim()}`.trim();
      }
    } else if (!existingNotesStr.includes('[TEST_MODE]')) {
      updates.notes = existingNotesStr ? `[TEST_MODE] ${existingNotesStr}` : '[TEST_MODE]';
    }
  }

  const prevAudit = Array.isArray(existing.audit_trail) ? existing.audit_trail : [];
  updates.audit_trail = [
    ...prevAudit,
    {
      timestamp: nowIso,
      action: 'EMAIL_XLSX_REPLY_UPDATE',
      stage: String(existing.status || 'PENDING').toUpperCase(),
      actor: actorLabel,
      note: `${existingIsTest ? '[TEST] ' : ''}Updated via replied .xlsx mirror (${changedFields.join(', ')})`
    }
  ];

  const savedParent = await safeUpdateTableRow('rma_reports', existing.id, updates);

  // Upsert Supplier Directory entry for updated supplier/email pair (isolated Live vs Test)
  const dirUpsertCandidates = [];
  const effectiveSupplier = String(updates.supplier_name || existing.supplier_name || '').trim();
  const effectiveSupTo = nextFollowUp.supplier_email_to || '';
  const effectiveSupCc = nextFollowUp.supplier_email_cc || '';
  if (isRealSupplierName(effectiveSupplier) && (effectiveSupTo || effectiveSupCc)) {
    dirUpsertCandidates.push({ supplier_name: effectiveSupplier, email_to: effectiveSupTo, email_cc: effectiveSupCc });
  }

  const validDirUpserts = [];
  const seenDirKeys = new Set();
  for (const cand of dirUpsertCandidates) {
    const lower = cand.supplier_name.toLowerCase();
    if (seenDirKeys.has(lower)) continue;
    if (!existingIsTest && isBlockedLiveDirectoryContact(cand.supplier_name, cand.email_to, cand.email_cc)) continue;
    seenDirKeys.add(lower);
    validDirUpserts.push(cand);
  }

  if (validDirUpserts.length > 0) {
    try {
      const dirKey = getSupplierDirectorySettingsKey(existingIsTest);
      const dirRow = (settingsRows || []).find((s) => s.key === dirKey);
      let dirList = parseSupplierDirectoryValue(dirRow?.value);
      validDirUpserts.forEach((cand) => {
        const lower = cand.supplier_name.toLowerCase();
        const idx = dirList.findIndex((e) => String(e?.supplier_name || '').trim().toLowerCase() === lower);
        const nextEntry = {
          supplier_name: cand.supplier_name,
          email_to: cand.email_to,
          email_cc: cand.email_cc,
          updated_at: nowIso,
          updated_by: actorLabel
        };
        if (idx >= 0) dirList[idx] = { ...dirList[idx], ...nextEntry };
        else dirList.push(nextEntry);
      });
      await supabase.from('rma_settings').upsert({ key: dirKey, value: dirList, updated_at: nowIso }, { onConflict: 'key' });
    } catch { }
  }

  return {
    success: true,
    rmaNumber: targetRma,
    changedFields,
    report: savedParent || { ...existing, ...updates }
  };
}

function decodeMimeHeader(headerVal) {
  return String(headerVal || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]+)\?=/g, (_, _cs, enc, text) => {
    try {
      if (enc.toUpperCase() === 'B') return Buffer.from(text, 'base64').toString('utf8');
      const qp = text.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (__, h) => String.fromCharCode(parseInt(h, 16)));
      return qp;
    } catch {
      return text;
    }
  });
}

function splitHeadersAndBody(rawStr) {
  const norm = rawStr.replace(/\r\n/g, '\n');
  const idx = norm.indexOf('\n\n');
  if (idx === -1) return { headerText: norm, bodyText: '' };
  return { headerText: norm.slice(0, idx), bodyText: norm.slice(idx + 2) };
}

function parseMimeHeaders(headerText) {
  const unfolded = headerText.replace(/\n[ \t]+/g, ' ');
  const headers = {};
  for (const line of unfolded.split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = decodeMimeHeader(line.slice(colon + 1).trim());
    headers[key] = val;
  }
  return headers;
}

function decodeQuotedPrintableToBuffer(str) {
  const cleaned = String(str || '').replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    if (cleaned[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(cleaned.slice(i + 1, i + 3))) {
      bytes.push(parseInt(cleaned.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(cleaned.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function extractMimeFilename(cdisp, ctype) {
  const combined = `${cdisp}; ${ctype}`;
  const rfc2231Parts = [];
  const segRe = /(?:filename|name)\*(\d+)\*?\s*=\s*(?:"([^"]*)"|([^;\s]*))/gi;
  let sm;
  while ((sm = segRe.exec(combined)) !== null) {
    const idx = parseInt(sm[1], 10);
    const val = (sm[3] ?? sm[4] ?? '').replace(/^[A-Za-z0-9_-]+''/, '');
    rfc2231Parts[idx] = val;
  }
  if (rfc2231Parts.length > 0) {
    const joined = rfc2231Parts.filter((v) => v !== undefined).join('');
    try {
      return decodeMimeHeader(decodeURIComponent(joined));
    } catch {
      return decodeMimeHeader(joined);
    }
  }
  const nameM = combined.match(/(?:filename|name)\*?\s*=\s*(?:[A-Za-z0-9_-]+'')?(?:"([^"]+)"|([^;\s]+))/i);
  const rawName = nameM ? (nameM[1] || nameM[2] || '') : '';
  if (!rawName) return '';
  try {
    return decodeMimeHeader(decodeURIComponent(rawName));
  } catch {
    return decodeMimeHeader(rawName);
  }
}

function extractXlsxAttachmentsFromMime(rawMessage) {
  const results = [];
  const walkPart = (partStr) => {
    if (!partStr) return;
    const { headerText, bodyText } = splitHeadersAndBody(partStr);
    const headers = parseMimeHeaders(headerText);
    const ctype = headers['content-type'] || '';
    const ctypeLower = ctype.toLowerCase();
    const cdisp = headers['content-disposition'] || '';
    const cenc = (headers['content-transfer-encoding'] || '').toLowerCase();

    // Recursively walk nested multipart/* containers (mixed -> related / alternative -> leaf parts)
    const boundaryM = ctype.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (boundaryM || ctypeLower.startsWith('multipart/')) {
      const boundary = boundaryM ? (boundaryM[1] || boundaryM[2]) : '';
      if (boundary) {
        const sections = bodyText.split(`--${boundary}`);
        for (let i = 1; i < sections.length; i += 1) {
          const sec = sections[i];
          if (sec.startsWith('--')) break;
          walkPart(sec.replace(/^\r?\n/, '').replace(/\r?\n$/, ''));
        }
        return;
      }
    }

    // Handle forwarded/embedded RFC822 message parts recursively
    if (ctypeLower.includes('message/rfc822') && bodyText) {
      walkPart(bodyText);
      return;
    }

    const filename = extractMimeFilename(cdisp, ctype);
    const hasXlsxExt = /\.xlsx$/i.test(filename);
    const hasXlsxMime =
      ctypeLower.includes('spreadsheetml.sheet') ||
      ctypeLower.includes('application/xlsx') ||
      ctypeLower.includes('application/x-xlsx');
    const isOctetStream = ctypeLower.includes('application/octet-stream');
    if (hasXlsxExt || hasXlsxMime || isOctetStream) {
      let decodedBuf;
      if (cenc.includes('base64')) {
        decodedBuf = Buffer.from(bodyText.replace(/\s+/g, ''), 'base64');
      } else if (cenc.includes('quoted-printable')) {
        decodedBuf = decodeQuotedPrintableToBuffer(bodyText);
      } else {
        decodedBuf = Buffer.from(bodyText, 'latin1');
      }
      const hasZipMagic = Boolean(decodedBuf && decodedBuf.length >= 4 && decodedBuf[0] === 0x50 && decodedBuf[1] === 0x4b);
      const hasOle2Magic = Boolean(decodedBuf && decodedBuf.length >= 4 && decodedBuf[0] === 0xd0 && decodedBuf[1] === 0xcf && decodedBuf[2] === 0x11 && decodedBuf[3] === 0xe0);
      if (decodedBuf && decodedBuf.length > 0 && (hasXlsxExt || hasXlsxMime || (isOctetStream && (hasZipMagic || hasOle2Magic)))) {
        results.push({ filename: filename || 'reply.xlsx', buffer: decodedBuf });
      }
    }
  };

  walkPart(rawMessage);
  return results;
}

function quoteImapStr(str) {
  return `"${String(str || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function extractImapLiteralPayload(payloadBuf) {
  const rawStr = payloadBuf.toString('latin1');
  const litM = /\{(\d+)\}\r\n/.exec(rawStr);
  if (litM) {
    const litLen = parseInt(litM[1], 10);
    const startByte = rawStr.indexOf(litM[0]) + litM[0].length;
    return payloadBuf.subarray(startByte, startByte + litLen).toString('latin1');
  }
  return rawStr;
}

const IMAP_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PROCESSED_IDS_KEY = 'processed_reply_message_ids';
const SYNC_LOGS_KEY = 'email_reply_sync_logs';
const SYNC_STATUS_KEY = 'email_reply_sync_status';
const SYNC_LOCK_KEY = 'email_reply_sync_lock';
const MAX_SYNC_LOG_ENTRIES = 100;
const SYNC_LOCK_TTL_MS = 35000;
const MAX_IMAP_SCAN_MS = 18000;
const IMAP_SOCKET_TIMEOUT_MS = 18000;
const LOG_DEDUPE_WINDOW_MS = 15 * 60 * 1000;

export function parseHeaderAndBodystructure(payloadBuf) {
  const rawStr = payloadBuf.toString('latin1');
  const litM = /\{(\d+)\}\r\n/.exec(rawStr);
  let headerStr = '';
  let metaStr = rawStr;
  if (litM) {
    const litLen = parseInt(litM[1], 10);
    const startByte = litM.index + litM[0].length;
    headerStr = payloadBuf.subarray(startByte, startByte + litLen).toString('latin1');
    metaStr = `${rawStr.slice(0, litM.index)} ${rawStr.slice(startByte + litLen)}`;
  }
  const decodedMeta = decodeMimeHeader(metaStr).toLowerCase();
  const maybeHasXlsx =
    decodedMeta.includes('.xlsx') ||
    decodedMeta.includes('spreadsheetml') ||
    decodedMeta.includes('octet-stream') ||
    decodedMeta.includes('message/rfc822');
  return { headerStr, bodystructureRaw: metaStr, maybeHasXlsx };
}

function formatImapSinceDate(daysAgo = 2) {
  const d = new Date(Date.now() - Math.max(0, daysAgo) * 24 * 60 * 60 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = IMAP_MONTHS[d.getUTCMonth()] || 'Jan';
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mon}-${yyyy}`;
}

/**
 * Builds TLS options with explicit SNI `servername` so Google IMAP (`imap.gmail.com:993`)
 * serves the valid leaf certificate instead of its `invalid2.invalid` fallback cert.
 */
export function getImapTlsConnectOptions(host, port) {
  return {
    host,
    port,
    servername: host,
    rejectUnauthorized: true
  };
}

export function categorizeImapError(err) {
  const codeRaw = String(err?.code || '').trim();
  const msg = String(err?.message || err || 'Unknown IMAP error');
  const lower = msg.toLowerCase();

  if (
    codeRaw === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    codeRaw.startsWith('CERT_') ||
    codeRaw === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    lower.includes('self-signed certificate') ||
    lower.includes('certificate')
  ) {
    return {
      code: codeRaw || 'TLS_CERT_ERROR',
      message: msg,
      diagnosticHint: 'TLS handshake certificate check failed. Verify IMAP host and TLS SNI servername.'
    };
  }
  if (lower.includes('imap access is disabled') || lower.includes('webalert') || lower.includes('not enabled for imap')) {
    return {
      code: 'IMAP_DISABLED',
      message: msg,
      diagnosticHint: 'IMAP access appears disabled on this Google Workspace mailbox. Enable IMAP in Gmail Settings or Workspace Admin Console.'
    };
  }
  if (lower.includes('authenticationfailed') || lower.includes('invalid credentials') || lower.includes('application-specific password')) {
    return {
      code: 'IMAP_AUTH_FAILED',
      message: msg,
      diagnosticHint: 'Gmail rejected the IMAP login credentials. Verify GMAIL_USER and the 16-character GMAIL_APP_PASSWORD in Vercel.'
    };
  }
  if (lower.includes('too many simultaneous connections')) {
    return {
      code: 'IMAP_TOO_MANY_CONNECTIONS',
      message: msg,
      diagnosticHint: 'Gmail temporary simultaneous connection limit reached. Next sync tick will retry automatically.'
    };
  }
  if (lower.includes('timed out') || codeRaw === 'ETIMEDOUT' || codeRaw === 'ECONNRESET') {
    return {
      code: codeRaw || 'IMAP_TIMEOUT',
      message: msg,
      diagnosticHint: 'IMAP connection timed out or reset before completion. Next sync tick will retry automatically.'
    };
  }
  return {
    code: codeRaw || 'IMAP_SYNC_ERROR',
    message: msg,
    diagnosticHint: null
  };
}

function parseSettingJson(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  return raw;
}

async function readSettingsMap(dbClient, keys) {
  const map = new Map();
  try {
    const { data } = await dbClient
      .from('rma_settings')
      .select('key, value')
      .in('key', keys);
    if (Array.isArray(data)) {
      for (const row of data) {
        if (row?.key) map.set(row.key, row.value);
      }
    }
  } catch { }
  return map;
}

async function upsertSetting(dbClient, key, value) {
  try {
    await dbClient
      .from('rma_settings')
      .upsert({ key, value }, { onConflict: 'key' });
  } catch { }
}

export async function fetchRecentImapXlsxReplies({ host, port, user, pass, processedSet, onProcessMessages }) {
  return await new Promise((resolve, reject) => {
    const socket = tls.connect(getImapTlsConnectOptions(host, port));
    socket.setTimeout(IMAP_SOCKET_TIMEOUT_MS);

    let buf = Buffer.alloc(0);
    let tagCounter = 1;
    let activeCmd = null;
    let connectedGreeted = false;

    const cleanup = () => {
      try { socket.destroy(); } catch { }
    };

    socket.on('timeout', () => {
      cleanup();
      reject(new Error('IMAP connection timed out.'));
    });

    socket.on('error', (err) => {
      cleanup();
      reject(err);
    });

    const sendCommand = (cmdBody) => new Promise((resCmd, rejCmd) => {
      const tag = `A${String(tagCounter++).padStart(4, '0')}`;
      activeCmd = { tag, resolve: resCmd, reject: rejCmd, chunks: [] };
      socket.write(`${tag} ${cmdBody}\r\n`);
    });

    const processBuffer = () => {
      if (!connectedGreeted) {
        const text = buf.toString('latin1');
        const lineEnd = text.indexOf('\r\n');
        if (lineEnd !== -1) {
          connectedGreeted = true;
          buf = buf.subarray(lineEnd + 2);
          activeCmd?.resolve?.({ ok: true, line: text.slice(0, lineEnd) });
          activeCmd = null;
        }
        return;
      }

      if (!activeCmd) return;
      // Scan only the trailing 2 KB window so large multi-MB attachment payloads remain O(1) per TCP chunk
      const tailOffset = Math.max(0, buf.length - 2048);
      const tailText = buf.subarray(tailOffset).toString('latin1');
      const re = tailOffset === 0
        ? new RegExp(`(?:^|\\r\\n)${activeCmd.tag} (OK|NO|BAD) ([^\\r\\n]*)\\r\\n`, 'm')
        : new RegExp(`\\r\\n${activeCmd.tag} (OK|NO|BAD) ([^\\r\\n]*)\\r\\n`, 'm');
      const m = re.exec(tailText);
      if (m) {
        const matchAbsIdx = tailOffset + m.index;
        const fullEndIdx = matchAbsIdx + m[0].length;
        const payloadBuf = buf.subarray(0, matchAbsIdx);
        buf = buf.subarray(fullEndIdx);
        const status = m[1];
        const infoLine = m[2];
        const cmd = activeCmd;
        activeCmd = null;
        if (status === 'OK') {
          cmd.resolve({ status, infoLine, payload: payloadBuf });
        } else {
          cmd.reject(new Error(`IMAP ${status}: ${infoLine}`));
        }
      }
    };

    const run = async () => {
      const scanDeadlineMs = Date.now() + MAX_IMAP_SCAN_MS;
      await new Promise((resGreet) => {
        activeCmd = { resolve: resGreet, reject };
      });
      await sendCommand(`LOGIN ${quoteImapStr(user)} ${quoteImapStr(pass)}`);
      await sendCommand('SELECT INBOX');
      const sinceStr = formatImapSinceDate(5);
      const searchRes = await sendCommand(`UID SEARCH SINCE ${sinceStr}`);
      const searchText = searchRes.payload.toString('utf8');
      const searchLine = (searchText.match(/\* SEARCH([^\r\n]*)/i)?.[1] || '').trim();
      const uids = searchLine ? searchLine.split(/\s+/).filter((u) => /^\d+$/.test(u)) : [];

      const messages = [];
      const scannedNonXlsxKeys = [];
      const diagnosticNoXlsx = [];
      const recentUids = uids.slice(-40).reverse();
      let scannedCount = 0;
      let partialScan = false;

      for (const uid of recentUids) {
        if (Date.now() >= scanDeadlineMs) {
          partialScan = true;
          break;
        }
        scannedCount += 1;

        // Lightweight header + BODYSTRUCTURE probe first so already-processed or non-XLSX emails skip BODY.PEEK[]
        const probeRes = await sendCommand(
          `UID FETCH ${uid} (BODY.PEEK[HEADER.FIELDS (MESSAGE-ID FROM SUBJECT)] BODYSTRUCTURE)`
        );
        const { headerStr, maybeHasXlsx } = parseHeaderAndBodystructure(probeRes.payload);
        const hdrs = parseMimeHeaders(headerStr);
        const msgIdHeader = String(hdrs['message-id'] || '').trim();
        const hdrFrom = cleanEmailAddr(hdrs.from || '');
        const hdrSubject = String(hdrs.subject || '').trim();
        const dedupeKey = msgIdHeader || `uid-${uid}-${hdrFrom}`;
        if (processedSet?.has(dedupeKey)) {
          continue;
        }
        if (!maybeHasXlsx) {
          if (msgIdHeader) scannedNonXlsxKeys.push(msgIdHeader);
          if (/\b(?:RMA|RMASTATUS)-(?:TEST-)?\d{4}-|\[RMA\s*Alert\]/i.test(hdrSubject)) {
            diagnosticNoXlsx.push({
              from: hdrFrom,
              subject: hdrSubject,
              messageId: msgIdHeader,
              reason: 'NO_XLSX_IN_BODYSTRUCTURE'
            });
          }
          continue;
        }
        if (Date.now() >= scanDeadlineMs) {
          partialScan = true;
          break;
        }

        const fetchRes = await sendCommand(`UID FETCH ${uid} (BODY.PEEK[])`);
        const rfc822 = extractImapLiteralPayload(fetchRes.payload);
        const { headerText } = splitHeadersAndBody(rfc822);
        const headers = parseMimeHeaders(headerText);
        const messageId = String(headers['message-id'] || msgIdHeader || '').trim();
        const from = cleanEmailAddr(headers.from || hdrFrom || '');
        const subject = headers.subject || hdrSubject || '';
        const fullKey = messageId || dedupeKey;
        const attachments = extractXlsxAttachmentsFromMime(rfc822);
        if (attachments.length > 0) {
          messages.push({
            uid,
            dedupeKey: fullKey,
            messageId,
            from,
            subject,
            attachments
          });
        } else {
          if (messageId) scannedNonXlsxKeys.push(messageId);
          if (/\b(?:RMA|RMASTATUS)-(?:TEST-)?\d{4}-|\[RMA\s*Alert\]/i.test(subject)) {
            diagnosticNoXlsx.push({
              from,
              subject,
              messageId,
              reason: 'NO_XLSX_ATTACHMENT_FOUND'
            });
          }
        }
      }

      const processedUids = await onProcessMessages(messages, scannedNonXlsxKeys, diagnosticNoXlsx);
      if (processedUids.length > 0) {
        await sendCommand(`UID STORE ${processedUids.join(',')} +FLAGS.SILENT (\\Seen)`).catch(() => { });
      }
      await sendCommand('LOGOUT').catch(() => { });
      cleanup();
      return {
        scannedRecentMessages: scannedCount,
        totalRecentUids: recentUids.length,
        partialScan,
        messagesWithXlsx: messages.length
      };
    };

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      processBuffer();
    });

    run().then(resolve).catch((err) => {
      cleanup();
      reject(err);
    });
  });
}

/**
 * In-app / Webhook `.xlsx` upload handler (`POST /api/send-email?action=ingest-xlsx-reply`).
 */
export async function handleIngestXlsxReply(req, res, payload = {}) {
  const auth = await authorizeCronOrAdmin(req);
  if (!auth?.authorized) {
    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Admin Bearer token or CRON_SECRET required to ingest edited .xlsx updates.'
    });
  }

  try {
    const fileBase64 = String(payload.fileBase64 || payload.content || '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!fileBase64) {
      return res.status(400).json({
        success: false,
        error: 'MISSING_XLSX_FILE',
        message: 'Provide base64-encoded .xlsx workbook bytes under fileBase64.'
      });
    }

    const buffer = Buffer.from(fileBase64, 'base64');
    const result = await applyRmaXlsxUpdates({
      buffer,
      rmaNumberHint: payload.rmaNumber || '',
      senderEmail: payload.senderEmail || '',
      subjectHint: payload.subject || '',
      sourceLabel: payload.actorName || 'Admin Manual .xlsx Upload',
      bypassSenderCheck: true
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error('[XLSX Ingest Error]:', err);
    return res.status(400).json({
      success: false,
      error: err?.message || 'Failed to parse or apply uploaded .xlsx updates.'
    });
  }
}

function buildSyncLogDedupeSignature(status, errorInfo, results) {
  if (status === 'error' || status === 'partial') {
    if (errorInfo) {
      return `err:${errorInfo.code || ''}:${String(errorInfo.message || '').slice(0, 120)}`;
    }
    const errItems = (results || [])
      .filter((r) => !r.success && r.reason !== 'UNAUTHORIZED_SENDER' && r.reason !== 'NOT_AN_RMA_WORKSHEET')
      .map((r) => `${r.messageId || r.filename || ''}:${String(r.error || '').slice(0, 60)}`);
    if (errItems.length > 0) {
      return `item_err:${status}:${errItems.slice(0, 8).join('|')}`;
    }
  }
  if (status === 'unauthorized') {
    const first = (results || []).find((r) => r.reason === 'UNAUTHORIZED_SENDER');
    if (first) return `unauth:${first.messageId || ''}:${first.from || first.senderEmail || ''}:${first.rmaNumber || ''}`;
  }
  if (status === 'skipped_non_rma' || status === 'skipped_no_xlsx') {
    const skipIds = (results || [])
      .filter((r) => r.reason === 'NOT_AN_RMA_WORKSHEET' || r.reason === 'NO_XLSX_IN_BODYSTRUCTURE' || r.reason === 'NO_XLSX_ATTACHMENT_FOUND')
      .map((r) => r.messageId || r.filename || '');
    if (skipIds.length > 0) return `${status}:${skipIds.slice(0, 8).join('|')}`;
  }
  return null;
}

async function persistSyncOutcome({
  dbClient,
  settingsMap,
  nowIso,
  durationMs,
  triggerSource,
  caller,
  runStatus,
  errorInfo = null,
  scanStats = null,
  results = [],
  processedCount = 0,
  includeIdleLogs = false
}) {
  const prevStatus = parseSettingJson(settingsMap.get(SYNC_STATUS_KEY), {});
  const updatedCount = results.filter((r) => r.success && !r.noChanges).length;
  const noChangesCount = results.filter((r) => r.success && r.noChanges).length;
  const isSkippedReason = (r) =>
    r.reason === 'NOT_AN_RMA_WORKSHEET' ||
    r.reason === 'NO_XLSX_IN_BODYSTRUCTURE' ||
    r.reason === 'NO_XLSX_ATTACHMENT_FOUND';
  const skippedNonRmaCount = results.filter((r) => r.reason === 'NOT_AN_RMA_WORKSHEET').length;
  const skippedNoXlsxCount = results.filter((r) => r.reason === 'NO_XLSX_IN_BODYSTRUCTURE' || r.reason === 'NO_XLSX_ATTACHMENT_FOUND').length;
  const unauthorizedCount = results.filter((r) => r.reason === 'UNAUTHORIZED_SENDER').length;
  const errorCount = results.filter(
    (r) => !r.success && r.reason !== 'UNAUTHORIZED_SENDER' && !isSkippedReason(r)
  ).length;
  const firstItemErr =
    results.find((r) => !r.success && r.reason !== 'UNAUTHORIZED_SENDER' && !isSkippedReason(r))?.error ||
    null;

  const nextStatus = {
    lastRunAt: nowIso,
    lastStatus: runStatus,
    lastTriggerSource: triggerSource,
    lastCaller: caller,
    durationMs,
    lastSuccessAt: runStatus !== 'error' ? nowIso : (prevStatus?.lastSuccessAt || null),
    lastUpdatedAt: updatedCount > 0 ? nowIso : (prevStatus?.lastUpdatedAt || null),
    lastErrorAt: runStatus === 'error' ? nowIso : (prevStatus?.lastErrorAt || null),
    lastErrorCode: errorInfo?.code || (errorCount > 0 ? 'ATTACHMENT_PROCESSING_ERROR' : null),
    lastErrorMessage: errorInfo?.message || firstItemErr || null,
    lastDiagnosticHint: errorInfo?.diagnosticHint || null,
    processedCount,
    lastStats: {
      scannedRecentMessages: scanStats?.scannedRecentMessages || 0,
      messagesWithXlsx: scanStats?.messagesWithXlsx || 0,
      updatedCount,
      noChangesCount,
      skippedNonRmaCount,
      skippedNoXlsxCount,
      unauthorizedCount,
      errorCount
    }
  };

  const prevRunMs = prevStatus?.lastRunAt ? new Date(prevStatus.lastRunAt).getTime() : 0;
  const nowMsForStatus = new Date(nowIso).getTime();
  const isRedundantIdleStatusWrite =
    runStatus === 'idle' &&
    !includeIdleLogs &&
    prevStatus?.lastStatus === 'idle' &&
    Number.isFinite(prevRunMs) &&
    Number.isFinite(nowMsForStatus) &&
    nowMsForStatus - prevRunMs < 15 * 60 * 1000;

  if (!isRedundantIdleStatusWrite) {
    await upsertSetting(dbClient, SYNC_STATUS_KEY, nextStatus);
  }

  const shouldLogEntry = runStatus !== 'idle' || includeIdleLogs;
  if (!shouldLogEntry) return nextStatus;

  // Free-Tier Egress Guardrail: fetch SYNC_LOGS_KEY only on non-idle runs where a log entry will be written
  let rawLogsVal = settingsMap.get(SYNC_LOGS_KEY);
  if (rawLogsVal === undefined) {
    const logMap = await readSettingsMap(dbClient, [SYNC_LOGS_KEY]);
    rawLogsVal = logMap.get(SYNC_LOGS_KEY);
  }
  const rawLogs = parseSettingJson(rawLogsVal, []);
  const logs = Array.isArray(rawLogs) ? [...rawLogs] : [];
  const sig = buildSyncLogDedupeSignature(runStatus, errorInfo, results);
  const nowMs = new Date(nowIso).getTime();

  if (sig && logs[0] && logs[0].signature === sig) {
    const prevMs = new Date(logs[0].lastSeenAt || logs[0].timestamp || 0).getTime();
    if (Number.isFinite(prevMs) && nowMs - prevMs <= LOG_DEDUPE_WINDOW_MS) {
      logs[0] = {
        ...logs[0],
        lastSeenAt: nowIso,
        triggerSource,
        caller,
        durationMs,
        attemptCount: (Number(logs[0].attemptCount) || 1) + 1
      };
      await upsertSetting(dbClient, SYNC_LOGS_KEY, logs.slice(0, MAX_SYNC_LOG_ENTRIES));
      return nextStatus;
    }
  }

  const compactDetails = results.slice(0, 15).map((r) => ({
    rmaNumber: r.rmaNumber || null,
    from: r.from || r.senderEmail || null,
    filename: r.filename || null,
    messageId: r.messageId || null,
    status: r.success
      ? (r.noChanges ? 'no_changes' : 'updated')
      : (r.reason === 'UNAUTHORIZED_SENDER'
        ? 'unauthorized'
        : (isSkippedReason(r) ? 'skipped' : 'error')),
    changedFields: Array.isArray(r.changedFields) ? r.changedFields : [],
    reason: r.reason || null,
    error: r.error || null
  }));

  const newEntry = {
    id: `sync_${nowMs}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: nowIso,
    lastSeenAt: nowIso,
    attemptCount: 1,
    signature: sig,
    triggerSource,
    caller,
    status: runStatus,
    durationMs,
    scannedRecentMessages: scanStats?.scannedRecentMessages || 0,
    messagesWithXlsx: scanStats?.messagesWithXlsx || 0,
    updatedCount,
    noChangesCount,
    skippedNonRmaCount,
    unauthorizedCount,
    errorCount,
    errorCode: nextStatus.lastErrorCode,
    error: nextStatus.lastErrorMessage,
    diagnosticHint: nextStatus.lastDiagnosticHint,
    details: compactDetails
  };

  logs.unshift(newEntry);
  await upsertSetting(dbClient, SYNC_LOGS_KEY, logs.slice(0, MAX_SYNC_LOG_ENTRIES));
  return nextStatus;
}

/**
 * Reusable internal Gmail IMAP SINCE `.xlsx` reply poller (searches recent INBOX messages,
 * including read/opened replies, deduplicated via `processed_reply_message_ids`).
 * Never marks failed or `UNAUTHORIZED_SENDER` replies as processed.
 */
export async function syncEmailRepliesInternal({
  triggerSource = 'internal',
  caller = 'system',
  includeIdleLogs = false,
  imapFetcher = fetchRecentImapXlsxReplies,
  applyXlsxFn = applyRmaXlsxUpdates,
  dbClient = supabase,
  credentials = null
} = {}) {
  const startedAt = Date.now();
  const smtpUser = String(credentials?.user ?? (process.env.SMTP_USER || process.env.GMAIL_USER || '')).trim();
  const cleanPass = String(credentials?.pass ?? (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASSWORD || '')).replace(/\s+/g, '').trim();
  const imapHost = String(credentials?.host ?? (process.env.IMAP_HOST || 'imap.gmail.com')).trim();
  const imapPort = Number(credentials?.port ?? (process.env.IMAP_PORT || 993));

  if (!smtpUser || !cleanPass) {
    return {
      success: false,
      skipped: true,
      configured: false,
      message: 'Gmail IMAP/SMTP credentials not configured in server environment.'
    };
  }

  // Free-Tier Egress Guardrail: omit SYNC_LOGS_KEY upfront (only read on non-idle runs inside persistSyncOutcome)
  const settingsMap = await readSettingsMap(dbClient, [
    PROCESSED_IDS_KEY,
    SYNC_STATUS_KEY,
    SYNC_LOCK_KEY
  ]);

  const existingLock = parseSettingJson(settingsMap.get(SYNC_LOCK_KEY), null);
  const lockNow = Date.now();
  if (existingLock && Number(existingLock.lockedUntil) > lockNow) {
    return {
      success: true,
      skipped: true,
      reason: 'SYNC_IN_PROGRESS',
      lockedUntil: existingLock.lockedUntil,
      message: `Another IMAP reply sync (${existingLock.triggerSource || 'active'}) is already in progress.`
    };
  }

  // Multi-tab Disk-IO & Vercel Fluid CPU cooldown: if another admin tab or cron just ran an IMAP sync within 10 minutes (600s),
  // skip acquiring/releasing the DB lock and avoid redundant IMAP TLS connections and rma_settings WAL writes.
  if (triggerSource === 'admin_auto_poll') {
    const prevSyncStatus = parseSettingJson(settingsMap.get(SYNC_STATUS_KEY), null);
    const prevSyncMs = prevSyncStatus?.lastRunAt ? new Date(prevSyncStatus.lastRunAt).getTime() : 0;
    if (Number.isFinite(prevSyncMs) && lockNow - prevSyncMs < 600_000) {
      return {
        success: true,
        skipped: true,
        reason: 'SYNC_COOLDOWN',
        syncStatus: prevSyncStatus,
        message: 'Recent IMAP sync already completed within the last 10 minutes.'
      };
    }
  }

  const lockId = `lock_${lockNow}_${Math.random().toString(36).slice(2, 8)}`;
  await upsertSetting(dbClient, SYNC_LOCK_KEY, {
    lockId,
    lockedAt: new Date(lockNow).toISOString(),
    lockedUntil: lockNow + SYNC_LOCK_TTL_MS,
    triggerSource,
    caller
  });

  try {
    const rawProcessed = parseSettingJson(settingsMap.get(PROCESSED_IDS_KEY), []);
    const processedIds = Array.isArray(rawProcessed) ? rawProcessed : [];
    const processedSet = new Set(processedIds);
    const initialSize = processedSet.size;

    const results = [];
    const seenUidsToMark = [];

    const scanStats = await imapFetcher({
      host: imapHost,
      port: imapPort,
      user: smtpUser,
      pass: cleanPass,
      processedSet,
      onProcessMessages: async (messages, nonXlsxKeys = [], diagnosticNoXlsx = []) => {
        nonXlsxKeys.forEach((k) => {
          if (k) processedSet.add(k);
        });
        if (Array.isArray(diagnosticNoXlsx)) {
          for (const d of diagnosticNoXlsx) {
            const rmaMatch = String(d.subject || '').match(/\b((?:RMA|RMASTATUS)-(?:TEST-)?\d{4}-[A-Z0-9-]+)\b/i)?.[1]?.toUpperCase() || null;
            results.push({
              skipped: true,
              reason: d.reason || 'NO_XLSX_ATTACHMENT_FOUND',
              rmaNumber: rmaMatch,
              from: d.from || null,
              filename: null,
              messageId: d.messageId || null
            });
          }
        }
        for (const msg of messages) {
          const dedupeKey = msg.dedupeKey || msg.messageId || `uid-${msg.uid}-${msg.from}`;
          if (processedSet.has(dedupeKey)) {
            continue;
          }

          let allAttachmentsResolved = msg.attachments.length > 0;
          let hasGenuineRmaSuccess = false;
          let hasPermanentDecryptQuarantine = false;
          for (const att of msg.attachments) {
            try {
              const applyRes = await applyXlsxFn({
                buffer: att.buffer,
                senderEmail: msg.from,
                subjectHint: msg.subject || '',
                sourceLabel: msg.from || 'Email Reply .xlsx'
              });
              results.push({ ...applyRes, filename: att.filename, from: msg.from, messageId: msg.messageId });
              if (applyRes?.reason === 'NOT_AN_RMA_WORKSHEET') {
                // Cleanly skip unrelated workbooks and cache Message-ID without marking Gmail \Seen
                continue;
              }
              if (applyRes?.skipped || applyRes?.success === false) {
                allAttachmentsResolved = false;
              } else {
                hasGenuineRmaSuccess = true;
              }
            } catch (attErr) {
              const errMsg = attErr?.message || 'Failed applying .xlsx reply update.';
              const isPermanentDecryptErr = /^XLSX_DECRYPT_FAILED:|^XLSX_PASSWORD_REQUIRED:/i.test(errMsg);
              if (isPermanentDecryptErr) {
                // Record once and quarantine this Message-ID so mismatched/legacy encrypted attachments
                // never cause infinite poll retry loops (e.g. x70 / x26 repeated log errors).
                hasPermanentDecryptQuarantine = true;
              } else {
                allAttachmentsResolved = false;
              }
              results.push({
                success: false,
                quarantined: isPermanentDecryptErr,
                error: errMsg,
                filename: att.filename,
                from: msg.from,
                messageId: msg.messageId
              });
            }
          }

          // Cache Message-ID if every attachment succeeded, was cleanly skipped as NOT_AN_RMA_WORKSHEET,
          // or was permanently quarantined for password mismatch (so it logs once instead of looping forever).
          // Never burn transient errors or UNAUTHORIZED_SENDER replies, and only mark Gmail \Seen for genuine RMA workbooks.
          if (allAttachmentsResolved || hasPermanentDecryptQuarantine) {
            processedSet.add(dedupeKey);
            if (hasGenuineRmaSuccess) {
              seenUidsToMark.push(msg.uid);
            }
          }
        }
        return seenUidsToMark;
      }
    });

    if (seenUidsToMark.length > 0 || processedSet.size !== initialSize) {
      const nextList = Array.from(processedSet).slice(-800);
      await upsertSetting(dbClient, PROCESSED_IDS_KEY, nextList);
    }

    const updatedCount = results.filter((r) => r.success && !r.noChanges).length;
    const noChangesCount = results.filter((r) => r.success && r.noChanges).length;
    const skippedNonRmaCount = results.filter((r) => r.reason === 'NOT_AN_RMA_WORKSHEET').length;
    const skippedNoXlsxCount = results.filter((r) => r.reason === 'NO_XLSX_IN_BODYSTRUCTURE' || r.reason === 'NO_XLSX_ATTACHMENT_FOUND').length;
    const unauthorizedCount = results.filter((r) => r.reason === 'UNAUTHORIZED_SENDER').length;
    const errorCount = results.filter(
      (r) => !r.success && r.reason !== 'UNAUTHORIZED_SENDER' && r.reason !== 'NOT_AN_RMA_WORKSHEET' && r.reason !== 'NO_XLSX_IN_BODYSTRUCTURE' && r.reason !== 'NO_XLSX_ATTACHMENT_FOUND'
    ).length;

    let runStatus = 'idle';
    if (errorCount > 0 && updatedCount > 0) runStatus = 'partial';
    else if (errorCount > 0) runStatus = 'error';
    else if (unauthorizedCount > 0) runStatus = 'unauthorized';
    else if (updatedCount > 0) runStatus = 'updated';
    else if (noChangesCount > 0) runStatus = 'no_changes';
    else if (skippedNonRmaCount > 0) runStatus = 'skipped_non_rma';
    else if (skippedNoXlsxCount > 0) runStatus = 'skipped_no_xlsx';

    const nowIso = new Date().toISOString();
    const durationMs = Date.now() - startedAt;
    const syncStatus = await persistSyncOutcome({
      dbClient,
      settingsMap,
      nowIso,
      durationMs,
      triggerSource,
      caller,
      runStatus,
      scanStats,
      results,
      processedCount: processedSet.size,
      includeIdleLogs
    });

    return {
      success: errorCount === 0,
      status: runStatus,
      triggerSource,
      durationMs,
      scannedUnseenWithXlsx: scanStats?.messagesWithXlsx || 0,
      scannedRecentMessages: scanStats?.scannedRecentMessages || 0,
      updatedCount,
      noChangesCount,
      skippedNonRmaCount,
      skippedNoXlsxCount,
      unauthorizedCount,
      errorCount,
      syncStatus,
      results
    };
  } catch (err) {
    console.error('[IMAP Reply Sync Error]:', err);
    const errorInfo = categorizeImapError(err);
    const nowIso = new Date().toISOString();
    const durationMs = Date.now() - startedAt;
    const syncStatus = await persistSyncOutcome({
      dbClient,
      settingsMap,
      nowIso,
      durationMs,
      triggerSource,
      caller,
      runStatus: 'error',
      errorInfo,
      includeIdleLogs: true
    });
    return {
      success: false,
      status: 'error',
      triggerSource,
      durationMs,
      errorCode: errorInfo.code,
      error: errorInfo.message,
      diagnosticHint: errorInfo.diagnosticHint,
      syncStatus
    };
  } finally {
    try {
      const { data: curLockRow } = await dbClient
        .from('rma_settings')
        .select('value')
        .eq('key', SYNC_LOCK_KEY)
        .maybeSingle();
      const curLock = parseSettingJson(curLockRow?.value, null);
      if (!curLock || curLock.lockId === lockId) {
        await upsertSetting(dbClient, SYNC_LOCK_KEY, {
          lockId: null,
          lockedUntil: 0,
          releasedAt: new Date().toISOString()
        });
      }
    } catch { }
  }
}

/**
 * Automated Gmail IMAP SINCE `.xlsx` reply poller (`GET`/`POST /api/send-email?action=sync-email-replies`).
 */
export async function handleSyncEmailReplies(req, res, payload = {}) {
  const auth = await authorizeCronOrAdmin(req);
  if (!auth?.authorized) {
    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Unauthorized IMAP sync caller. Provide CRON_SECRET or Admin JWT.'
    });
  }

  const triggerSource = String(
    req.query?.source || payload?.source || (auth.callerType === 'cron' ? 'external_cron' : 'admin_manual_or_poll')
  ).trim();
  const includeIdleLogs = Boolean(
    req.query?.includeIdleLogs === '1' ||
    req.query?.includeIdleLogs === 'true' ||
    payload?.includeIdleLogs === true
  );
  const strictStatus = Boolean(
    auth.callerType === 'cron' ||
    req.query?.strict === '1' ||
    req.query?.strict === 'true'
  );

  const syncResult = await syncEmailRepliesInternal({
    triggerSource,
    caller: auth.actor || auth.callerType || 'unknown',
    includeIdleLogs
  });

  const httpStatus =
    strictStatus && syncResult.configured !== false && syncResult.success === false && !syncResult.skipped
      ? 502
      : 200;

  return res.status(httpStatus).json(syncResult);
}

/**
 * Admin / Cron diagnostics endpoint (`GET /api/send-email?action=reply-sync-logs`)
 * returning persisted IMAP sync health status and recent run/error logs.
 */
export async function handleGetReplySyncLogs(req, res) {
  const auth = await authorizeCronOrAdmin(req);
  if (!auth?.authorized) {
    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Unauthorized caller. Provide CRON_SECRET or Admin Bearer JWT.'
    });
  }

  const settingsMap = await readSettingsMap(supabase, [
    SYNC_STATUS_KEY,
    SYNC_LOGS_KEY,
    PROCESSED_IDS_KEY
  ]);

  const statusSummary = parseSettingJson(settingsMap.get(SYNC_STATUS_KEY), null);
  const rawLogs = parseSettingJson(settingsMap.get(SYNC_LOGS_KEY), []);
  const logs = Array.isArray(rawLogs) ? rawLogs : [];
  const rawProcessed = parseSettingJson(settingsMap.get(PROCESSED_IDS_KEY), []);
  const processedMessageIdCount = Array.isArray(rawProcessed) ? rawProcessed.length : 0;

  return res.status(200).json({
    success: true,
    statusSummary,
    logs,
    processedMessageIdCount
  });
}
