import {
  isTestRecord,
  isTrashedRecord,
  stripCreditMemoMetaTag,
  getCreditMemoConsolidatedItems,
  getCreditMemoRmaNumbers
} from './rmaHelpers.js';

const EMAIL_KEY_REGEX = /(?:^|_)(?:email|emails|mail|to|cc|bcc|recipients?|recipient_list|email_to|email_cc|email_bcc|supplier_email|customer_email|ae_email|customer_ae_email|account_executive_email|credit_issued_by_email|supervisor_email|reporter_email|driver_email|to_email|cc_email)$/i;
const INLINE_EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const RMA_REPORT_CLONE_COLUMNS = [
  'rma_type',
  'barcode',
  'code',
  'name',
  'quantity',
  'supplier_name',
  'price',
  'price_with_vat',
  'unit_name',
  'status',
  'location',
  'reason',
  'explanation',
  'photos',
  'si_number',
  'dr_number',
  'po_number',
  'invoice_dr_number',
  'store_branch',
  'expiry_date',
  'batch_lot_number',
  'gps_latitude',
  'gps_longitude',
  'gps_accuracy',
  'gps_timestamp',
  'reporter_name',
  'reporter_contact',
  'reported_by',
  'disposition',
  'warehouse_location',
  'inspected_by',
  'inspected_at',
  'ae_name',
  'company'
];

function deepCloneJson(value) {
  if (value === null || value === undefined) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

function normalizeEmailValue(raw) {
  return String(raw || '').trim().toLowerCase();
}

/**
 * Recursively scrubs all live external email addresses from any cloned object/metadata tree.
 * Preserves the configured sandbox email if it explicitly matches `allowedSandboxEmail`.
 */
export function scrubLiveEmailsDeep(value, { replacementEmail = '', allowedSandboxEmail = '' } = {}) {
  const safeSandbox = normalizeEmailValue(allowedSandboxEmail);
  const safeReplacement = String(replacementEmail || '').trim();

  const scrubStringIfEmail = (str) => {
    const clean = String(str || '').trim();
    if (!clean) return '';
    if (safeSandbox && clean.toLowerCase() === safeSandbox) return clean;
    if (INLINE_EMAIL_REGEX.test(clean)) {
      INLINE_EMAIL_REGEX.lastIndex = 0;
      return safeReplacement;
    }
    INLINE_EMAIL_REGEX.lastIndex = 0;
    return safeReplacement;
  };

  const walk = (node, keyName = '') => {
    if (node === null || node === undefined) return node;

    const isEmailKey = Boolean(keyName && EMAIL_KEY_REGEX.test(String(keyName)));

    if (typeof node === 'string') {
      if (isEmailKey) {
        return scrubStringIfEmail(node);
      }
      if (node.includes('@')) {
        INLINE_EMAIL_REGEX.lastIndex = 0;
        const replaced = node.replace(INLINE_EMAIL_REGEX, (match) => {
          if (safeSandbox && match.toLowerCase() === safeSandbox) return match;
          return safeReplacement || '[scrubbed-live-email]';
        });
        INLINE_EMAIL_REGEX.lastIndex = 0;
        return replaced;
      }
      return node;
    }

    if (Array.isArray(node)) {
      if (isEmailKey) {
        return safeReplacement ? [safeReplacement] : [];
      }
      return node.map((item) => walk(item, ''));
    }

    if (typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        out[k] = walk(v, k);
      }
      return out;
    }

    return node;
  };

  return walk(deepCloneJson(value), '');
}

/**
 * Standard provenance metadata stored on every cloned Test Mode record.
 */
export function buildClonedProvenance({
  id = null,
  refNumber = '',
  recordType = 'rma',
  clonedBy = 'Super Admin',
  clonedAt = new Date().toISOString()
} = {}) {
  return {
    id: id ?? null,
    refNumber: String(refNumber || '').trim(),
    recordType: String(recordType || 'rma').trim(),
    clonedAt: String(clonedAt || new Date().toISOString()),
    clonedBy: String(clonedBy || 'Super Admin').trim()
  };
}

/**
 * Strip Live-only tags ([RTV: RTV-...], raw JSON CM backups) from notes and enforce [TEST_MODE].
 */
function sanitizeClonedNotes(rawNotes, sourceRef = '') {
  let clean = stripCreditMemoMetaTag(String(rawNotes || '')).trim();
  // If Live notes stored a raw JSON credit_memo_number backup, do not copy Live CM JSON into Test RMA notes
  if (clean.startsWith('{') && clean.includes('credit_memo_number')) {
    clean = '';
  }
  // Remove Live RTV tags so cloned Test RMA never links to Live RTV claims
  clean = clean.replace(/\[RTV:\s*RTV-(?!TEST-)[^\]]+\]/gi, '').trim();
  const prefix = sourceRef ? `[TEST_MODE] Cloned from Live ${sourceRef}` : '[TEST_MODE] Cloned from Live';
  if (!clean) return prefix;
  if (clean.includes('[TEST_MODE]')) return clean;
  return `${prefix}\n${clean}`;
}

/**
 * Builds an isolated, email-scrubbed `rma_reports` INSERT payload from a Live Customer or Supplier RMA.
 * Guarantees the Live source object is never mutated and zero Live IDs, Drive folders, or emails leak.
 */
export function buildClonedTestRmaPayload(
  liveReport,
  {
    newRmaNumber,
    sandboxEmail = '',
    clonedBy = 'Super Admin',
    clonedAt = new Date().toISOString(),
    linkedClaimNumberOverride = null,
    recordTypeOverride = null
  } = {}
) {
  if (!liveReport || typeof liveReport !== 'object') {
    throw new Error('Live RMA report is required for cloning.');
  }
  const cleanNewRma = String(newRmaNumber || '').trim();
  if (!cleanNewRma || !/^RMA-TEST-/i.test(cleanNewRma)) {
    throw new Error('A valid RMA-TEST-... number is required for cloned Test Mode RMAs.');
  }

  const sourceRef = String(liveReport.rma_number || liveReport.rmaNumber || liveReport.id || '').trim();
  const isSupplier = liveReport.rma_type === 'supplier_outbound';
  const provenance = buildClonedProvenance({
    id: liveReport.id ?? null,
    refNumber: sourceRef,
    recordType: recordTypeOverride || (isSupplier ? 'supplier_rtv' : 'customer_rma'),
    clonedBy,
    clonedAt
  });

  const payload = {};
  for (const col of RMA_REPORT_CLONE_COLUMNS) {
    if (liveReport[col] !== undefined) {
      payload[col] = deepCloneJson(liveReport[col]);
    }
  }

  // Explicitly scrub top-level email & contact fields
  payload.ae_email = '';
  if (typeof payload.reporter_contact === 'string' && payload.reporter_contact.includes('@')) {
    payload.reporter_contact = '';
  }

  // Deep-clone and scrub ai_document_metadata
  const rawMeta =
    liveReport.ai_document_metadata && typeof liveReport.ai_document_metadata === 'object'
      ? liveReport.ai_document_metadata
      : {};
  const scrubbedMeta = scrubLiveEmailsDeep(rawMeta, {
    replacementEmail: '',
    allowedSandboxEmail: sandboxEmail
  });

  // Reset Live-only cross-links, trash/archive flags, and historical email/follow-up delivery logs
  delete scrubbedMeta.linked_supplier_rtv;
  delete scrubbedMeta.linked_customer_rma;
  delete scrubbedMeta.is_trashed;
  delete scrubbedMeta.is_archived;
  delete scrubbedMeta.trashed_at;
  delete scrubbedMeta.archived_at;
  delete scrubbedMeta.initial_email_sent_at;
  delete scrubbedMeta.initial_email_audit;

  if (scrubbedMeta.follow_up && typeof scrubbedMeta.follow_up === 'object') {
    scrubbedMeta.follow_up = {
      ...scrubbedMeta.follow_up,
      supplier_email_to: '',
      supplier_email_cc: '',
      customer_email_to: '',
      customer_email_cc: '',
      sent_days: [],
      history: [],
      last_sent_at: null,
      last_sent_day: 0,
      last_sent_pht_date: null,
      auto_disposed_at: null
    };
  }

  if (scrubbedMeta.supplier_pickup && typeof scrubbedMeta.supplier_pickup === 'object') {
    scrubbedMeta.supplier_pickup = {
      ...scrubbedMeta.supplier_pickup,
      supplier_email_to: '',
      supplier_email_cc: '',
      customer_email_to: '',
      customer_email_cc: '',
      ...(linkedClaimNumberOverride ? { claim_number: String(linkedClaimNumberOverride).trim() } : {})
    };
  } else if (linkedClaimNumberOverride) {
    scrubbedMeta.supplier_pickup = {
      claim_number: String(linkedClaimNumberOverride).trim()
    };
  }

  if (scrubbedMeta.customer_pickup && typeof scrubbedMeta.customer_pickup === 'object') {
    scrubbedMeta.customer_pickup = {
      ...scrubbedMeta.customer_pickup,
      customer_email_to: '',
      customer_email_cc: '',
      supplier_email_to: '',
      supplier_email_cc: ''
    };
  }

  scrubbedMeta.is_test = true;
  scrubbedMeta.test_mode = true;
  scrubbedMeta.cloned_from_live = provenance;

  payload.rma_number = cleanNewRma;
  payload.is_test = true;
  payload.test_mode = true;
  payload.notes = sanitizeClonedNotes(liveReport.notes, sourceRef);
  payload.ai_document_metadata = scrubbedMeta;
  payload.google_drive_folder_id = null;
  payload.google_drive_folder_url = null;
  payload.audit_trail = [
    {
      action: 'CLONED_FROM_LIVE',
      source_ref: sourceRef,
      source_id: liveReport.id ?? null,
      actor: String(clonedBy || 'Super Admin').trim(),
      timestamp: clonedAt
    }
  ];

  return payload;
}

/**
 * Builds an isolated, email-scrubbed Credit Memo creation payload (`CM-TEST-...`)
 * pointing strictly to newly cloned Test Mode child RMAs (never Live RMAs).
 */
export function buildClonedTestCreditMemoPayload(
  liveMemo,
  {
    newCmNumber,
    clonedChildReports = [],
    sandboxEmail = '',
    clonedBy = 'Super Admin',
    clonedAt = new Date().toISOString()
  } = {}
) {
  if (!liveMemo || typeof liveMemo !== 'object') {
    throw new Error('Live Credit Memo is required for cloning.');
  }
  const cleanNewCm = String(newCmNumber || '').trim();
  if (!cleanNewCm || !/^CM-TEST-/i.test(cleanNewCm)) {
    throw new Error('A valid CM-TEST-... number is required for cloned Test Mode Credit Memos.');
  }

  const sourceRef = String(liveMemo.credit_memo_number || liveMemo.creditMemoNumber || '').trim();
  const provenance = buildClonedProvenance({
    id: liveMemo.id ?? null,
    refNumber: sourceRef,
    recordType: 'credit_memo',
    clonedBy,
    clonedAt
  });

  // Map Live RMA numbers -> newly cloned Test RMA records
  const clonedBySourceRma = new Map();
  (clonedChildReports || []).forEach((rep) => {
    const src = String(rep?.ai_document_metadata?.cloned_from_live?.refNumber || '').trim().toUpperCase();
    if (src) clonedBySourceRma.set(src, rep);
  });

  const liveConsolidatedItems = getCreditMemoConsolidatedItems(liveMemo);
  const remappedConsolidatedItems = liveConsolidatedItems.length > 0
    ? liveConsolidatedItems.map((it, idx) => {
        const srcKey = String(it?.rma_number || it?.rmaNumber || '').trim().toUpperCase();
        const matchedClone = clonedBySourceRma.get(srcKey) || clonedChildReports[idx] || null;
        const scrubbedItem = scrubLiveEmailsDeep(it, { replacementEmail: '', allowedSandboxEmail: sandboxEmail });
        return {
          ...scrubbedItem,
          rma_number: matchedClone?.rma_number || `${cleanNewCm}-ITEM-${idx + 1}`,
          report_id: matchedClone?.id ?? null,
          is_test: true,
          test_mode: true
        };
      })
    : (clonedChildReports || []).map((rep) => ({
        rma_number: rep.rma_number,
        report_id: rep.id ?? null,
        barcode: rep.barcode || liveMemo.barcode || 'N/A',
        product_name: rep.name || liveMemo.product_name || 'Item',
        sku: rep.code || liveMemo.sku || '',
        quantity: Number(rep.quantity || liveMemo.quantity || 1),
        unit_name: rep.unit_name || liveMemo.unit_name || 'pc',
        unit_price: Number(rep.price_with_vat || rep.price || liveMemo.unit_price || 0),
        amount: Number(rep.quantity || 1) * Number(rep.price_with_vat || rep.price || liveMemo.unit_price || 0),
        is_test: true,
        test_mode: true
      }));

  const clonedRmaNumbers = Array.from(
    new Set(
      (clonedChildReports || [])
        .map((r) => String(r?.rma_number || '').trim())
        .filter(Boolean)
    )
  );
  const clonedReportIds = Array.from(
    new Set(
      (clonedChildReports || [])
        .map((r) => r?.id)
        .filter((id) => id !== null && id !== undefined && /^\d+$/.test(String(id)))
        .map((id) => Number(id))
    )
  );

  const primaryRmaNum =
    clonedRmaNumbers[0] ||
    remappedConsolidatedItems[0]?.rma_number ||
    `RMA-TEST-REF-${cleanNewCm.slice(-4)}`;

  const cleanNotes = sanitizeClonedNotes(liveMemo.clean_notes || liveMemo.notes || '', sourceRef);

  return {
    credit_memo_number: cleanNewCm,
    rma_number: clonedRmaNumbers.length > 1 ? clonedRmaNumbers.join(', ') : primaryRmaNum,
    report_id: clonedReportIds[0] ?? null,
    barcode: liveMemo.barcode || 'N/A',
    product_name: liveMemo.product_name || 'Item',
    sku: liveMemo.sku || null,
    supplier_name: liveMemo.supplier_name || 'Wholesale Customer',
    company: liveMemo.company || 'Wholesale Distribution',
    customer_ae_name: liveMemo.customer_ae_name || 'N/A',
    customer_ae_email: '',
    quantity: Number(liveMemo.quantity || 1),
    unit_name: liveMemo.unit_name || 'pc',
    unit_price: Number(liveMemo.unit_price || 0),
    amount: Number(liveMemo.amount ?? liveMemo.credit_amount ?? 0),
    credit_amount: Number(liveMemo.credit_amount ?? liveMemo.amount ?? 0),
    pull_out_ref: liveMemo.pull_out_ref ? `TEST-${String(liveMemo.pull_out_ref).replace(/^TEST-/i, '')}` : '',
    pull_out_date: liveMemo.pull_out_date || new Date().toISOString().split('T')[0],
    credit_issued_by: liveMemo.credit_issued_by || clonedBy || 'Finance',
    credit_issued_by_email: '',
    notes: cleanNotes,
    status: liveMemo.status || 'generated',
    is_test: true,
    is_test_mode: true,
    test_mode: true,
    consolidated_items: remappedConsolidatedItems,
    consolidated_rma_numbers: clonedRmaNumbers,
    consolidated_report_ids: clonedReportIds,
    cloned_from_live: provenance
  };
}

/**
 * Builds an isolated, email-scrubbed Supplier Debit Claim (`RTV-TEST-...`) payload
 * pointing strictly to newly cloned Test Mode child RMAs (never Live RMAs).
 */
export function buildClonedTestDebitClaimPayload(
  liveClaim,
  {
    newRtvNumber,
    clonedChildReports = [],
    sandboxEmail = '',
    clonedBy = 'Super Admin',
    clonedAt = new Date().toISOString()
  } = {}
) {
  if (!liveClaim || typeof liveClaim !== 'object') {
    throw new Error('Live Supplier Debit Claim is required for cloning.');
  }
  const cleanNewRtv = String(newRtvNumber || '').trim();
  if (!cleanNewRtv || !/^RTV-TEST-/i.test(cleanNewRtv)) {
    throw new Error('A valid RTV-TEST-... number is required for cloned Test Mode Debit Claims.');
  }

  const sourceRef = String(liveClaim.claim_number || liveClaim.claimNumber || '').trim();
  const provenance = buildClonedProvenance({
    id: liveClaim.id ?? null,
    refNumber: sourceRef,
    recordType: 'debit_claim',
    clonedBy,
    clonedAt
  });

  const clonedBySourceRma = new Map();
  (clonedChildReports || []).forEach((rep) => {
    const src = String(rep?.ai_document_metadata?.cloned_from_live?.refNumber || '').trim().toUpperCase();
    if (src) clonedBySourceRma.set(src, rep);
  });

  const sourceItems = Array.isArray(liveClaim.items) ? liveClaim.items : [];
  const mappedItems =
    clonedChildReports.length > 0
      ? clonedChildReports.map((rep) => ({
          id: rep.id ?? null,
          rma_number: rep.rma_number,
          barcode: rep.barcode || 'N/A',
          name: rep.name || 'Item',
          code: rep.code || rep.sku || '',
          quantity: Number(rep.quantity || 1),
          unit_name: rep.unit_name || 'pc',
          price: Number(rep.price || 0),
          price_with_vat: Number(rep.price_with_vat || rep.price || 0),
          reason: rep.reason || '1- Damaged Box / Damaged Packaging',
          is_test: true,
          test_mode: true
        }))
      : sourceItems.map((it, idx) => {
          const scrubbed = scrubLiveEmailsDeep(it, { replacementEmail: '', allowedSandboxEmail: sandboxEmail });
          return {
            ...scrubbed,
            id: null,
            rma_number: `RMA-TEST-CLONE-${idx + 1}`,
            is_test: true,
            test_mode: true
          };
        });

  return {
    claimNumber: cleanNewRtv,
    supplierName: String(liveClaim.supplier_name || liveClaim.supplierName || 'Unknown Supplier').trim(),
    generatedBy: String(clonedBy || liveClaim.generated_by || 'Super Admin').trim(),
    items: mappedItems,
    totalQuantity: Number(liveClaim.total_quantity ?? liveClaim.totalQuantity ?? mappedItems.length) || mappedItems.length,
    totalClaimAmount: Number(liveClaim.total_claim_amount ?? liveClaim.totalClaimAmount ?? 0) || 0,
    notes: sanitizeClonedNotes(liveClaim.notes || '', sourceRef),
    isTest: true,
    preserveReportFields: true,
    clonedFromLive: provenance
  };
}

/**
 * Builds the replacement ledger metadata entry for a cloned Customer (`BUF-TEST-...`)
 * or Supplier (`RTV-TEST-...`) Replacement batch.
 */
export function buildClonedTestReplacementMeta(
  liveBatch,
  {
    newRefNumber,
    stream = 'customer',
    clonedBy = 'Super Admin',
    clonedAt = new Date().toISOString()
  } = {}
) {
  if (!liveBatch || typeof liveBatch !== 'object') {
    throw new Error('Live Replacement batch is required for cloning.');
  }
  const cleanRef = String(newRefNumber || '').trim();
  const expectedPrefix = stream === 'customer' ? /^BUF-TEST-/i : /^RTV-TEST-/i;
  if (!cleanRef || !expectedPrefix.test(cleanRef)) {
    throw new Error(`A valid ${stream === 'customer' ? 'BUF-TEST-' : 'RTV-TEST-'} reference number is required.`);
  }

  const sourceRef = String(liveBatch.ref_number || liveBatch.id || '').trim();
  const provenance = buildClonedProvenance({
    id: liveBatch.id ?? null,
    refNumber: sourceRef,
    recordType: stream === 'customer' ? 'customer_replacement' : 'supplier_replacement',
    clonedBy,
    clonedAt
  });

  return {
    refNumber: cleanRef,
    status: liveBatch.status || 'generated',
    deductionSiNumbers: Array.isArray(liveBatch.deduction_si_numbers) ? [...liveBatch.deduction_si_numbers] : [],
    settlementNotes: liveBatch.settlement_notes
      ? `[TEST_MODE] Cloned from Live ${sourceRef} — ${liveBatch.settlement_notes}`
      : `[TEST_MODE] Cloned from Live ${sourceRef}`,
    updatedBy: String(clonedBy || 'Super Admin').trim(),
    stream,
    isTestMode: true,
    clonedFromLive: provenance
  };
}

/**
 * Checks whether a Live record already has an active (non-trashed, non-deleted) clone in Test Mode.
 */
export function findExistingTestClone(
  liveRecord,
  {
    recordType = 'customer_rma',
    testReportsList = [],
    testCreditMemosList = [],
    testDebitClaimsList = [],
    replacementMetaMap = {}
  } = {}
) {
  if (!liveRecord || typeof liveRecord !== 'object') return null;

  const targetRef = String(
    liveRecord.credit_memo_number ||
      liveRecord.claim_number ||
      liveRecord.ref_number ||
      liveRecord.rma_number ||
      liveRecord.rmaNumber ||
      ''
  )
    .trim()
    .toUpperCase();
  const targetId = liveRecord.id !== undefined && liveRecord.id !== null ? String(liveRecord.id) : '';

  const matchesProvenance = (prov) => {
    if (!prov || typeof prov !== 'object') return false;
    const provRef = String(prov.refNumber || '').trim().toUpperCase();
    const provId = prov.id !== undefined && prov.id !== null ? String(prov.id) : '';
    if (targetRef && provRef && provRef === targetRef) return true;
    if (targetId && provId && provId === targetId && (!prov.recordType || prov.recordType === recordType)) return true;
    return false;
  };

  if (recordType === 'credit_memo') {
    const hit = (testCreditMemosList || []).find((m) => isTestRecord(m) && matchesProvenance(m?.cloned_from_live));
    return hit ? { refNumber: hit.credit_memo_number, record: hit } : null;
  }

  if (recordType === 'debit_claim') {
    const hit = (testDebitClaimsList || []).find((c) => isTestRecord(c) && matchesProvenance(c?.cloned_from_live));
    return hit ? { refNumber: hit.claim_number || hit.claimNumber, record: hit } : null;
  }

  if (recordType === 'customer_replacement' || recordType === 'supplier_replacement') {
    const metaHit = Object.values(replacementMetaMap || {}).find(
      (entry) => entry?.is_test === true && matchesProvenance(entry?.cloned_from_live)
    );
    if (metaHit?.ref_number) {
      return { refNumber: metaHit.ref_number, record: metaHit };
    }
    const repHit = (testReportsList || []).find(
      (r) =>
        isTestRecord(r) &&
        !isTrashedRecord(r) &&
        String(r.status || '').toLowerCase() !== 'deleted' &&
        matchesProvenance(r?.ai_document_metadata?.cloned_from_live)
    );
    const refNo = repHit?.ai_document_metadata?.supplier_pickup?.claim_number || repHit?.rma_number;
    return repHit ? { refNumber: refNo, record: repHit } : null;
  }

  const desiredStream = recordType === 'supplier_rtv' ? 'supplier_outbound' : 'customer_inbound';
  const hit = (testReportsList || []).find(
    (r) =>
      isTestRecord(r) &&
      !isTrashedRecord(r) &&
      String(r.status || '').toLowerCase() !== 'deleted' &&
      (r.rma_type || 'customer_inbound') === desiredStream &&
      matchesProvenance(r?.ai_document_metadata?.cloned_from_live)
  );
  return hit ? { refNumber: hit.rma_number, record: hit } : null;
}

/**
 * Helper to resolve all linked Live child RMA rows for a Credit Memo.
 */
export function resolveLinkedLiveReportsForCreditMemo(liveMemo, liveReportsList = []) {
  if (!liveMemo) return [];
  const rmaNums = new Set(getCreditMemoRmaNumbers(liveMemo).map((n) => String(n || '').trim().toUpperCase()).filter(Boolean));
  const repIds = new Set(
    [
      ...(Array.isArray(liveMemo.consolidated_report_ids) ? liveMemo.consolidated_report_ids : []),
      liveMemo.report_id
    ]
      .filter((id) => id !== null && id !== undefined && String(id).trim() !== '')
      .map((id) => String(id))
  );

  return (liveReportsList || []).filter((r) => {
    if (!r || isTestRecord(r)) return false;
    if (r.rma_type === 'supplier_outbound') return false;
    const rmaKey = String(r.rma_number || '').trim().toUpperCase();
    const idKey = r.id !== undefined && r.id !== null ? String(r.id) : '';
    return (rmaKey && rmaNums.has(rmaKey)) || (idKey && repIds.has(idKey));
  });
}

/**
 * Helper to resolve all linked Live child RMA rows for a Supplier Debit Claim (`RTV-`).
 */
export function resolveLinkedLiveReportsForDebitClaim(liveClaim, liveReportsList = []) {
  if (!liveClaim) return [];
  const rmaNums = new Set(
    (Array.isArray(liveClaim.items) ? liveClaim.items : [])
      .map((it) => String(it?.rma_number || it?.rmaNumber || '').trim().toUpperCase())
      .filter(Boolean)
  );
  const claimNo = String(liveClaim.claim_number || liveClaim.claimNumber || '').trim().toUpperCase();

  return (liveReportsList || []).filter((r) => {
    if (!r || isTestRecord(r)) return false;
    if (r.rma_type !== 'supplier_outbound') return false;
    const rmaKey = String(r.rma_number || '').trim().toUpperCase();
    const puClaim = String(r?.ai_document_metadata?.supplier_pickup?.claim_number || '').trim().toUpperCase();
    return (rmaKey && rmaNums.has(rmaKey)) || (claimNo && puClaim === claimNo);
  });
}
