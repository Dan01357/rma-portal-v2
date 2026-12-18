import { supabase } from './supabase.js';
import { sendJson, setCorsHeaders } from './auth.js';
import { authorizeCronOrAdmin } from './cronAuth.js';
import {
  createSmtpTransport,
  formatTestEmailSubject,
  escapeEmailHtml,
  DEFAULT_EMAIL_RECIPIENTS,
  DEFAULT_SANDBOX_EMAIL,
  normalizeSandboxEmail
} from './smtpMailer.js';
import {
  buildLedgerReportXlsx,
  LEDGER_REPORT_DEFINITIONS
} from '../../src/utils/exportLedgerXlsx.js';
import {
  isTestRecord,
  computeItemPiecesAndValue,
  formatDateYmd
} from '../../src/utils/rmaHelpers.js';
import {
  normalizeLedgerStatus,
  normalizeDeductionSiNumbers
} from '../../src/utils/ledgerHelpers.js';
import { resolveCanonicalSupplierName } from '../../src/utils/supplierIntegrity.js';
import {
  toManilaDateKey,
  formatManilaTimestampDisplay
} from '../../src/utils/exportMatrixXlsx.js';
import {
  normalizeTimeHhmm,
  hasReachedManilaSchedule
} from '../../src/utils/followUpWorkflow.js';
import {
  XLSX_PROTECTION_SETTINGS_KEY,
  parseXlsxProtectionValue,
  protectXlsxAttachment
} from './xlsxCrypto.js';

const EMAIL_RECIPIENTS_KEY = 'email_recipients';
const EMAIL_RECIPIENTS_BY_TYPE_KEY = 'email_recipients_by_type';
const TEST_EMAIL_RECIPIENTS_KEY = 'test_email_recipients';
const TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY = 'test_email_recipients_by_type';
const TEST_SANDBOX_EMAIL_KEY = 'test_sandbox_email';
const LEDGER_SCHEDULES_KEY = 'ledger_reports_schedule_config';
const LEDGER_LAST_SENT_KEY = 'ledger_reports_last_sent_pht';

function parseJsonSetting(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }
  return raw;
}

function splitEmailList(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const unique = new Set();
  for (const entry of arr) {
    const clean = String(entry || '').trim().toLowerCase();
    if (clean && clean.includes('@') && clean.includes('.') && !clean.endsWith('.test')) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

export const DEFAULT_LEDGER_REPORT_SCHEDULES = {
  supplier_debit_claims: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' },
  supplier_replacements: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' },
  customer_credit_memos: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' },
  customer_replacements: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' }
};

async function fetchSettingsMap(keys = []) {
  const { data } = await supabase
    .from('rma_settings')
    .select('key, value')
    .in('key', keys);
  const map = new Map();
  (data || []).forEach((row) => map.set(row.key, row.value));
  return map;
}

/**
 * Resolves Live and Effective recipients for a ledger report.
 * Defaults to the exact same recipients as `new_rma` (New RMA Return Report Alert),
 * with strict Live vs. Test Mode separation.
 */
function resolveLedgerRecipients(settingsMap, profileId, isTestMode) {
  const sandboxEmail = normalizeSandboxEmail(settingsMap.get(TEST_SANDBOX_EMAIL_KEY) || DEFAULT_SANDBOX_EMAIL);

  const liveGlobal = parseJsonSetting(settingsMap.get(EMAIL_RECIPIENTS_KEY), {});
  const liveByType = parseJsonSetting(settingsMap.get(EMAIL_RECIPIENTS_BY_TYPE_KEY), {});
  const liveNewRma = liveByType?.new_rma || {};
  const liveCustom = liveByType?.[profileId] || {};

  const liveToList = splitEmailList(
    liveCustom.toList ?? liveCustom.toEmail ?? liveNewRma.toList ?? liveNewRma.toEmail ?? liveGlobal.toList ?? liveGlobal.toEmail
  );
  const liveCcList = splitEmailList(
    liveCustom.ccList ?? liveNewRma.ccList ?? liveGlobal.baseCcList ?? DEFAULT_EMAIL_RECIPIENTS.baseCcList
  );
  const finalLiveTo = liveToList.length > 0 ? liveToList : [...DEFAULT_EMAIL_RECIPIENTS.toList];
  const finalLiveCc = liveCcList.filter((e) => !finalLiveTo.includes(e));

  if (!isTestMode) {
    return {
      toList: finalLiveTo,
      ccList: finalLiveCc,
      liveRecipientsPreview: null,
      sandboxEmail
    };
  }

  const testGlobal = parseJsonSetting(settingsMap.get(TEST_EMAIL_RECIPIENTS_KEY), {});
  const testByType = parseJsonSetting(settingsMap.get(TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY), {});
  const testNewRma = testByType?.new_rma || {};
  const testCustom = testByType?.[profileId] || {};

  const testToList = splitEmailList(
    testCustom.toList ?? testCustom.toEmail ?? testNewRma.toList ?? testNewRma.toEmail ?? testGlobal.toList ?? testGlobal.toEmail
  );
  const testCcList = splitEmailList(
    testCustom.ccList ?? testNewRma.ccList ?? testGlobal.baseCcList ?? []
  );
  const finalTestTo = testToList.length > 0 ? testToList : [sandboxEmail];
  const finalTestCc = testCcList.filter((e) => !finalTestTo.includes(e));

  return {
    toList: finalTestTo,
    ccList: finalTestCc,
    liveRecipientsPreview: { to: finalLiveTo, cc: finalLiveCc },
    sandboxEmail
  };
}

async function loadLedgerRecords(ledgerType, isTestMode) {
  const LEDGER_RMA_COLUMNS =
    'id, rma_number, rma_type, barcode, code, name, quantity, supplier_name, price, price_with_vat, unit_name, status, reason, si_number, dr_number, po_number, invoice_dr_number, store_branch, expiry_date, batch_lot_number, ai_document_metadata, reporter_name, notes, disposition, warehouse_location, inspected_by, inspected_at, ae_name, ae_email, company, created_at';
  const LEDGER_PRODUCT_COLUMNS =
    'id, barcode, code, name, supplier_name, price, price_with_vat, unit_name, brand_name';
  const LEDGER_SUPPLIER_CLAIM_COLUMNS =
    'id, claim_number, supplier_name, generated_by, total_quantity, total_claim_amount, items, status, notes, created_at, updated_at';
  const LEDGER_CREDIT_MEMO_COLUMNS =
    'id, credit_memo_number, rma_number, report_id, barcode, product_name, sku, supplier_name, company, customer_ae_name, customer_ae_email, quantity, unit_name, unit_price, amount, pull_out_ref, pull_out_date, credit_amount, credit_issued_by, credit_issued_by_email, credit_issued_at, notes, status, created_at, updated_at';

  const isSupplierLedger =
    ledgerType === 'supplier_debit_claims' || ledgerType === 'supplier_replacements';
  let reportsQuery = supabase
    .from('rma_reports')
    .select(LEDGER_RMA_COLUMNS)
    .not('status', 'eq', 'deleted')
    .eq('rma_type', isSupplierLedger ? 'supplier_outbound' : 'customer_inbound');
  if (isTestMode) {
    reportsQuery = reportsQuery.or(
      'rma_number.ilike.RMA-TEST-%,notes.ilike.%[TEST_MODE]%,ai_document_metadata->>is_test.eq.true,ai_document_metadata->>test_mode.eq.true'
    );
  }
  reportsQuery = reportsQuery.order('created_at', { ascending: false }).limit(3000);

  const [reportsRes, productsRes, settingsMap] = await Promise.all([
    reportsQuery,
    supabase.from('products').select(LEDGER_PRODUCT_COLUMNS).limit(3000),
    fetchSettingsMap([
      'supplier_claims_store',
      'voided_supplier_claims_store',
      'consolidated_cm_items_store',
      'replacement_ledger_meta_store',
      isTestMode ? 'test_form_signatories_store' : 'form_signatories_store'
    ])
  ]);

  const allReports = (reportsRes?.data || []).filter((r) => Boolean(isTestRecord(r)) === Boolean(isTestMode));
  const savedProducts = productsRes?.data || [];

  if (ledgerType === 'supplier_debit_claims') {
    const { data: dbClaims } = await supabase
      .from('supplier_claims')
      .select(LEDGER_SUPPLIER_CLAIM_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(2000);
    const storeClaims = parseJsonSetting(settingsMap.get('supplier_claims_store'), []);
    const voidedSet = new Set(
      (parseJsonSetting(settingsMap.get('voided_supplier_claims_store'), []) || [])
        .map((v) => String(v || '').trim().toUpperCase())
    );
    const map = new Map();
    const mergeIn = (c) => {
      const no = String(c?.claim_number || c?.claimNumber || '').trim();
      if (!no) return;
      const key = no.toUpperCase();
      if (voidedSet.has(key)) return;
      if (Boolean(isTestRecord(c)) !== Boolean(isTestMode)) return;
      const prev = map.get(key) || {};
      map.set(key, {
        ...prev,
        ...c,
        claim_number: no,
        status: normalizeLedgerStatus(c.status ?? prev.status),
        deduction_si_numbers: normalizeDeductionSiNumbers(c.deduction_si_numbers ?? prev.deduction_si_numbers)
      });
    };
    (dbClaims || []).forEach(mergeIn);
    (Array.isArray(storeClaims) ? storeClaims : []).forEach(mergeIn);

    allReports.forEach((r) => {
      if (r.rma_type !== 'supplier_outbound') return;
      const pu = r?.ai_document_metadata?.supplier_pickup || {};
      const disp = String(pu.disposition || r?.ai_document_metadata?.simple_rtv_disposition || '').toLowerCase();
      if (disp === 'supplier_exchange' || disp === 'replacement') return;
      const claimNo = String(pu.claim_number || '').trim();
      if (!claimNo || (!claimNo.toUpperCase().startsWith('RTV-') && disp !== 'supplier_credit')) return;
      const key = claimNo.toUpperCase();
      if (voidedSet.has(key) || map.has(key)) return;
      const calc = computeItemPiecesAndValue(r, savedProducts);
      map.set(key, {
        claim_number: claimNo,
        supplier_name: resolveCanonicalSupplierName(r, { fallback: 'Unknown Supplier' }) || 'Unknown Supplier',
        status: normalizeLedgerStatus(r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated'),
        deduction_si_numbers: [],
        generated_by: pu.processed_by || r.inspected_by || 'Staff',
        created_at: pu.picked_up_at || r.created_at,
        total_quantity: calc.totalPieces || Number(r.quantity || 1),
        total_claim_amount: calc.totalWithVat || 0,
        items: [r]
      });
    });

    return Array.from(map.values()).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  if (ledgerType === 'customer_credit_memos') {
    const { data: dbMemos } = await supabase
      .from('credit_memos')
      .select(LEDGER_CREDIT_MEMO_COLUMNS)
      .order('credit_issued_at', { ascending: false })
      .limit(2000);
    const cmStore = parseJsonSetting(settingsMap.get('consolidated_cm_items_store'), {});
    const sigRaw = parseJsonSetting(settingsMap.get(isTestMode ? 'test_form_signatories_store' : 'form_signatories_store'), {});
    const configuredFinanceHead = String(sigRaw?.financeHead ?? sigRaw?.finance_head ?? 'Analiza B. Benoza').trim();
    const filtered = (dbMemos || [])
      .filter((m) => Boolean(isTestRecord(m)) === Boolean(isTestMode))
      .map((m) => {
        const entry = cmStore?.[m.credit_memo_number] || {};
        return {
          ...m,
          credit_issued_by: m.credit_issued_by || configuredFinanceHead,
          status: normalizeLedgerStatus(entry.status ?? m.status),
          deduction_si_numbers: normalizeDeductionSiNumbers(entry.deduction_si_numbers ?? m.deduction_si_numbers),
          consolidated_rma_numbers: Array.isArray(entry.rma_numbers) ? entry.rma_numbers : undefined
        };
      });
    return filtered;
  }

  // customer_replacements or supplier_replacements
  const isCustomer = ledgerType === 'customer_replacements';
  const metaMap = parseJsonSetting(settingsMap.get('replacement_ledger_meta_store'), {});
  const grouped = new Map();

  allReports.forEach((r) => {
    const isSupplierReport = r.rma_type === 'supplier_outbound';
    if (isCustomer && isSupplierReport) return;
    if (!isCustomer && !isSupplierReport) return;

    const meta = r.ai_document_metadata || {};
    const pu = meta.supplier_pickup || {};
    const cpu = meta.customer_pickup || {};
    const disp = String(pu.disposition || meta.simple_rtv_disposition || r.disposition || '').toLowerCase();
    const claimNo = String(pu.claim_number || '').trim();
    const upperClaim = claimNo.toUpperCase();
    const isMatch = isCustomer
      ? (disp === 'customer_exchange' || disp === 'replacement' || upperClaim.startsWith('BUF-') || upperClaim.startsWith('REP-'))
      : (disp === 'supplier_exchange' || disp === 'replacement');
    if (!isMatch) return;

    const rmaNum = String(r.rma_number || '').trim();
    const refNumber = claimNo || (isCustomer ? `BUF-${rmaNum}` : `RTV-${rmaNum}`);
    const key = refNumber.toUpperCase();
    const savedMeta = metaMap?.[key] || {};

    if (!grouped.has(key)) {
      const partyName = isCustomer
        ? (cpu.destination_name || pu.customer_name || r.store_branch || r.customer_name || 'Wholesale Customer')
        : (resolveCanonicalSupplierName(r, { fallback: 'Unknown Supplier' }) || 'Unknown Supplier');
      grouped.set(key, {
        ref_number: refNumber,
        party_name: partyName,
        supplier_name: isCustomer ? '' : partyName,
        customer_branch: isCustomer ? partyName : '',
        status: normalizeLedgerStatus(savedMeta.status || (r.status === 'closed' || r.status === 'resolved' ? 'settled' : 'generated')),
        deduction_si_numbers: normalizeDeductionSiNumbers(savedMeta.deduction_si_numbers || (isCustomer ? pu.pull_out_ref : '')),
        processed_by: pu.processed_by || r.inspected_by || 'Staff',
        prepared_by: pu.processed_by || r.inspected_by || 'Staff',
        created_at: pu.picked_up_at || r.created_at,
        total_quantity: 0,
        total_value: 0,
        linked_rmas: []
      });
    }
    const entry = grouped.get(key);
    const calc = computeItemPiecesAndValue(r, savedProducts);
    entry.total_quantity += calc.totalPieces || Number(r.quantity || 1);
    entry.total_value += calc.totalWithVat || 0;
    if (rmaNum && !entry.linked_rmas.includes(rmaNum)) entry.linked_rmas.push(rmaNum);
  });

  return Array.from(grouped.values()).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

export async function executeLedgerReportEmail(req, payload = {}) {
  const ledgerType = String(payload?.ledgerType || req.query?.ledgerType || '').trim();
  const def = LEDGER_REPORT_DEFINITIONS[ledgerType];
  if (!def) {
    return {
      status: 400,
      data: {
        success: false,
        error: 'INVALID_LEDGER_TYPE',
        message: `ledgerType must be one of: ${Object.keys(LEDGER_REPORT_DEFINITIONS).join(', ')}`
      }
    };
  }

  const isTestMode = Boolean(
    payload?.isTestMode === true ||
    req.query?.test_mode === 'true' ||
    req.query?.isTestMode === 'true'
  );
  const triggeredBy = String(payload?.triggeredBy || 'Admin Portal').trim();

  const settingsMap = await fetchSettingsMap([
    EMAIL_RECIPIENTS_KEY,
    EMAIL_RECIPIENTS_BY_TYPE_KEY,
    TEST_EMAIL_RECIPIENTS_KEY,
    TEST_EMAIL_RECIPIENTS_BY_TYPE_KEY,
    TEST_SANDBOX_EMAIL_KEY,
    XLSX_PROTECTION_SETTINGS_KEY
  ]);

  const records = await loadLedgerRecords(ledgerType, isTestMode);
  const now = new Date();
  const generatedManila = formatManilaTimestampDisplay(now);
  const { bytes, filename, rows } = buildLedgerReportXlsx({
    ledgerType,
    records,
    isTestMode,
    generatedAt: now
  });

  const xlsxProtection = parseXlsxProtectionValue(settingsMap.get(XLSX_PROTECTION_SETTINGS_KEY));
  let attachment = {
    filename,
    content: Buffer.from(bytes),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };
  if (xlsxProtection?.enabled && xlsxProtection?.password) {
    attachment = await protectXlsxAttachment(attachment, xlsxProtection);
  }

  const { toList, ccList, liveRecipientsPreview, sandboxEmail } = resolveLedgerRecipients(
    settingsMap,
    def.profileId,
    isTestMode
  );

  const smtp = createSmtpTransport();
  if (!smtp.configured || !smtp.cleanPass) {
    return {
      status: 200,
      data: {
        success: false,
        notConfigured: true,
        message: 'SMTP credentials (GMAIL_APP_PASSWORD) are not configured on the server.'
      }
    };
  }

  const baseSubject = `${def.label} (${rows.length} Record${rows.length === 1 ? '' : 's'}) — ${formatDateYmd(now)}`;
  const finalSubject = isTestMode ? formatTestEmailSubject(baseSubject) : baseSubject;

  const testBannerHtml = isTestMode
    ? `<div style="margin:0 0 16px;padding:12px 14px;border-radius:10px;background:#fef3c7;border:2px solid #f59e0b;color:#78350f;font-size:12px;">
        <strong>🧪 TEST MODE SANDBOX ISOLATION BANNER</strong><br/>
        This ledger report contains <strong>Test Mode Sandbox records only</strong> and was routed exclusively to Sandbox recipients (<code>${escapeEmailHtml(toList.join(', '))}</code>).<br/>
        <strong>Live Recipients Preview (NOT emailed):</strong> To: <code>${escapeEmailHtml((liveRecipientsPreview?.to || []).join(', '))}</code>${liveRecipientsPreview?.cc?.length ? ` • CC: <code>${escapeEmailHtml(liveRecipientsPreview.cc.join(', '))}</code>` : ''}
      </div>`
    : '';

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#0f172a;">
      ${testBannerHtml}
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:20px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#6366f1;letter-spacing:0.06em;">
          Pingcon RMA Portal • Ledger Excel Report
        </div>
        <h2 style="margin:6px 0 8px;font-size:18px;color:#0f172a;">${escapeEmailHtml(def.label)}</h2>
        <p style="margin:0 0 14px;font-size:13px;color:#475569;">
          Attached is the latest <strong>${escapeEmailHtml(filename)}</strong> report generated on <strong>${escapeEmailHtml(generatedManila)}</strong> (${isTestMode ? 'Test Mode Sandbox' : 'Live Operations'}).
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px;">
          <tr>
            <td style="padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;"><strong>Total Records</strong></td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-family:monospace;">${rows.length}</td>
          </tr>
          <tr>
            <td style="padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;"><strong>Triggered By</strong></td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;">${escapeEmailHtml(triggeredBy)}</td>
          </tr>
          <tr>
            <td style="padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;"><strong>Scope</strong></td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;">${isTestMode ? 'Test Mode Sandbox (Isolated)' : 'Live Operations'}</td>
          </tr>
        </table>
        <div style="font-size:11px;color:#64748b;">
          File attached: <code>${escapeEmailHtml(attachment.filename)}</code>
        </div>
      </div>
    </div>
  `;

  await smtp.transporter.sendMail({
    from: `"Pingcon RMA Portal" <${smtp.smtpUser}>`,
    to: toList.join(', '),
    ...(ccList.length > 0 ? { cc: ccList.join(', ') } : {}),
    subject: finalSubject,
    html,
    attachments: [attachment]
  });

  return {
    status: 200,
    data: {
      success: true,
      ledgerType,
      isTestMode,
      recordCount: rows.length,
      filename: attachment.filename,
      to: toList,
      cc: ccList,
      liveRecipientsPreview,
      sandboxEmail,
      message: `${def.label} (${rows.length} record${rows.length === 1 ? '' : 's'}) emailed to ${toList.join(', ')}.`
    }
  };
}

export async function handleLedgerReportEmail(req, res, payload = {}) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST' && req.method !== 'GET') {
    return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: 'Use POST or GET.' }, req);
  }

  const caller = await authorizeCronOrAdmin(req);
  if (!caller.authorized) {
    return sendJson(res, caller.status, { success: false, error: caller.error, message: caller.message }, req);
  }

  try {
    const out = await executeLedgerReportEmail(req, payload);
    return sendJson(res, out.status, out.data, req);
  } catch (err) {
    console.error('[Ledger Report Email Error]:', err);
    return sendJson(res, 500, {
      success: false,
      error: 'LEDGER_REPORT_EMAIL_ERROR',
      message: err?.message || 'Failed sending ledger report email.'
    }, req);
  }
}

/**
 * Invoked during scheduled Vercel cron runs (`daily-matrix?respectSchedule=true`).
 * All 4 ledgers default to `enabled: false`; only explicitly enabled & due ledgers dispatch.
 */
export async function dispatchScheduledLedgerReports(req) {
  const settingsMap = await fetchSettingsMap([LEDGER_SCHEDULES_KEY, LEDGER_LAST_SENT_KEY]);
  const savedSchedules = parseJsonSetting(settingsMap.get(LEDGER_SCHEDULES_KEY), {});
  const lastSentMap = parseJsonSetting(settingsMap.get(LEDGER_LAST_SENT_KEY), {});

  const now = new Date();
  const todayManila = toManilaDateKey(now);
  const results = {};
  let updatedLastSent = false;

  for (const ledgerType of Object.keys(DEFAULT_LEDGER_REPORT_SCHEDULES)) {
    const cfg = {
      ...DEFAULT_LEDGER_REPORT_SCHEDULES[ledgerType],
      ...(savedSchedules?.[ledgerType] || {})
    };
    if (cfg.enabled !== true) {
      results[ledgerType] = { skipped: true, reason: 'DISABLED' };
      continue;
    }
    if (lastSentMap?.[ledgerType] === todayManila) {
      results[ledgerType] = { skipped: true, reason: 'ALREADY_SENT_TODAY' };
      continue;
    }
    if (cfg.scheduleDate && cfg.scheduleDate !== todayManila) {
      results[ledgerType] = { skipped: true, reason: 'DATE_NOT_MATCHED', scheduleDate: cfg.scheduleDate };
      continue;
    }
    const targetTime = normalizeTimeHhmm(cfg.sendTimePht, '13:00');
    if (!hasReachedManilaSchedule(now, targetTime)) {
      results[ledgerType] = { skipped: true, reason: 'BEFORE_SCHEDULED_TIME', sendTimePht: targetTime };
      continue;
    }
    try {
      const out = await executeLedgerReportEmail(req, {
        ledgerType,
        isTestMode: false,
        triggeredBy: 'Scheduled Auto-Send Cron'
      });
      results[ledgerType] = out.data;
      if (out.data?.success) {
        lastSentMap[ledgerType] = todayManila;
        updatedLastSent = true;
      }
    } catch (err) {
      results[ledgerType] = { success: false, error: err?.message || 'Dispatch failed' };
    }
  }

  if (updatedLastSent) {
    try {
      await supabase.from('rma_settings').upsert({
        key: LEDGER_LAST_SENT_KEY,
        value: lastSentMap,
        updated_at: now.toISOString()
      }, { onConflict: 'key' });
    } catch {}
  }

  return results;
}
