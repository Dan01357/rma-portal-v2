import { supabase } from '../supabaseClient';
import { catalogService } from './catalogService';
import { creditMemoService } from './creditMemoService';
import { supplierClaimService } from './supplierClaimService';
import { replacementLedgerService } from './replacementLedgerService';
import { notificationService } from './notificationService';
import {
  buildClonedTestRmaPayload,
  buildClonedTestCreditMemoPayload,
  buildClonedTestDebitClaimPayload,
  buildClonedTestReplacementMeta,
  resolveLinkedLiveReportsForCreditMemo,
  resolveLinkedLiveReportsForDebitClaim
} from '../utils/cloneToTestMode';

/**
 * Safely inserts a cloned Test Mode row into `rma_reports`, automatically dropping any
 * optional schema column (e.g. `test_mode` or `is_test`) if Postgres reports a missing column,
 * while ALWAYS preserving `rma_number` (`RMA-TEST-...`), `notes` (`[TEST_MODE]`), and
 * `ai_document_metadata.is_test = true`.
 */
async function safeInsertClonedRmaReport(payload) {
  const current = { ...payload };
  const maxAttempts = 6;
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const { data, error } = await supabase
      .from('rma_reports')
      .insert([current])
      .select();

    if (!error && Array.isArray(data) && data[0]) {
      return {
        ...data[0],
        is_test: true,
        test_mode: true
      };
    }

    lastError = error;
    const msg = String(error?.message || error?.details || '');
    const missingColMatch =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation "rma_reports" does not exist/i);
    if (missingColMatch && missingColMatch[1] && Object.prototype.hasOwnProperty.call(current, missingColMatch[1])) {
      delete current[missingColMatch[1]];
      continue;
    }
    break;
  }

  throw new Error(lastError?.message || 'Could not insert cloned Test Mode RMA into database.');
}

function getActorLabel(currentUser) {
  return String(currentUser?.name || currentUser?.email || 'Super Admin').trim();
}

function getSandboxEmail() {
  try {
    return notificationService.getSandboxEmail?.() || '';
  } catch {
    return '';
  }
}

export const cloneToTestModeService = {
  /**
   * 1 & 2. Clone a single Live Customer Hub RMA or Supplier RTV RMA into Test Mode Sandbox.
   */
  async cloneRmaToTestMode(
    liveReport,
    { existingReports = [], currentUser = null, linkedClaimNumberOverride = null, recordTypeOverride = null } = {}
  ) {
    const actor = getActorLabel(currentUser);
    const sandboxEmail = getSandboxEmail();
    const newRmaNumber = catalogService.generateRMANumber(existingReports, true);
    const payload = buildClonedTestRmaPayload(liveReport, {
      newRmaNumber,
      sandboxEmail,
      clonedBy: actor,
      linkedClaimNumberOverride,
      recordTypeOverride
    });

    const inserted = await safeInsertClonedRmaReport(payload);
    const isSupplier = inserted.rma_type === 'supplier_outbound';

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'cloned-to-test-mode', refNumber: inserted.rma_number } }));
    }

    return {
      success: true,
      refNumber: inserted.rma_number,
      record: inserted,
      targetSubTab: isSupplier ? 'supplier_rtv' : 'customer_returns'
    };
  },

  /**
   * 3. Clone a Live Customer Credit Memo (`CM-`) + all linked Live child RMAs into Test Mode Sandbox.
   */
  async cloneCreditMemoToTestMode(
    liveMemo,
    { liveReportsList = [], existingReports = [], existingCreditMemos = [], currentUser = null } = {}
  ) {
    const actor = getActorLabel(currentUser);
    const sandboxEmail = getSandboxEmail();
    const linkedLiveReports = resolveLinkedLiveReportsForCreditMemo(liveMemo, liveReportsList);

    const clonedChildren = [];
    const workingReportsPool = [...existingReports];
    for (const childLive of linkedLiveReports) {
      const childRmaNum = catalogService.generateRMANumber(workingReportsPool, true);
      const childPayload = buildClonedTestRmaPayload(childLive, {
        newRmaNumber: childRmaNum,
        sandboxEmail,
        clonedBy: actor,
        recordTypeOverride: 'customer_rma'
      });
      const insertedChild = await safeInsertClonedRmaReport(childPayload);
      clonedChildren.push(insertedChild);
      workingReportsPool.push(insertedChild);
    }

    const testCmCount = (existingCreditMemos || []).filter((m) => /^CM-TEST-/i.test(String(m?.credit_memo_number || ''))).length;
    const newCmNumber = creditMemoService.generateCreditMemoNumber(testCmCount, true);

    const cmPayload = buildClonedTestCreditMemoPayload(liveMemo, {
      newCmNumber,
      clonedChildReports: clonedChildren,
      sandboxEmail,
      clonedBy: actor
    });

    const createRes = await creditMemoService.createCreditMemo(cmPayload);

    return {
      success: true,
      refNumber: createRes?.memo?.credit_memo_number || newCmNumber,
      record: createRes?.memo || cmPayload,
      clonedChildRmas: clonedChildren,
      targetSubTab: 'customer_credit_memos'
    };
  },

  /**
   * 4. Clone a Live Supplier Debit Claim (`RTV-`) + all linked Live child Supplier RTV RMAs into Test Mode Sandbox.
   */
  async cloneDebitClaimToTestMode(
    liveClaim,
    { liveReportsList = [], existingReports = [], existingClaims = [], currentUser = null } = {}
  ) {
    const actor = getActorLabel(currentUser);
    const sandboxEmail = getSandboxEmail();
    const newRtvNumber = supplierClaimService.generateRtvId(existingClaims, true);
    const linkedLiveReports = resolveLinkedLiveReportsForDebitClaim(liveClaim, liveReportsList);

    const clonedChildren = [];
    const workingReportsPool = [...existingReports];
    for (const childLive of linkedLiveReports) {
      const childRmaNum = catalogService.generateRMANumber(workingReportsPool, true);
      const childPayload = buildClonedTestRmaPayload(childLive, {
        newRmaNumber: childRmaNum,
        sandboxEmail,
        clonedBy: actor,
        linkedClaimNumberOverride: newRtvNumber,
        recordTypeOverride: 'supplier_rtv'
      });
      const insertedChild = await safeInsertClonedRmaReport(childPayload);
      clonedChildren.push(insertedChild);
      workingReportsPool.push(insertedChild);
    }

    const claimPayload = buildClonedTestDebitClaimPayload(liveClaim, {
      newRtvNumber,
      clonedChildReports: clonedChildren,
      sandboxEmail,
      clonedBy: actor
    });

    const savedClaim = await supplierClaimService.saveClaim(claimPayload);

    return {
      success: true,
      refNumber: savedClaim?.claim_number || newRtvNumber,
      record: savedClaim,
      clonedChildRmas: clonedChildren,
      targetSubTab: 'supplier_debit_claims'
    };
  },

  /**
   * 5. Clone a Live Customer (`BUF-`) or Supplier (`RTV-`) Replacement batch + all linked child RMAs into Test Mode Sandbox.
   */
  async cloneReplacementBatchToTestMode(
    liveBatch,
    { stream = 'customer', existingReports = [], existingClaims = [], currentUser = null } = {}
  ) {
    const actor = getActorLabel(currentUser);
    const sandboxEmail = getSandboxEmail();
    const isCustomer = stream === 'customer';
    const newRefNumber = isCustomer
      ? supplierClaimService.generateBufferId(existingReports, true)
      : supplierClaimService.generateRtvId([...existingClaims, ...existingReports], true);

    const linkedLiveReports = Array.isArray(liveBatch?.items) ? liveBatch.items : [];
    const clonedChildren = [];
    const workingReportsPool = [...existingReports];

    for (const childLive of linkedLiveReports) {
      const childRmaNum = catalogService.generateRMANumber(workingReportsPool, true);
      const childPayload = buildClonedTestRmaPayload(childLive, {
        newRmaNumber: childRmaNum,
        sandboxEmail,
        clonedBy: actor,
        linkedClaimNumberOverride: newRefNumber,
        recordTypeOverride: isCustomer ? 'customer_replacement' : 'supplier_replacement'
      });
      const insertedChild = await safeInsertClonedRmaReport(childPayload);
      clonedChildren.push(insertedChild);
      workingReportsPool.push(insertedChild);
    }

    const metaPayload = buildClonedTestReplacementMeta(liveBatch, {
      newRefNumber,
      stream,
      clonedBy: actor
    });

    await replacementLedgerService.updateReplacementStatus(metaPayload.refNumber, metaPayload.status, {
      deductionSiNumbers: metaPayload.deductionSiNumbers,
      settlementNotes: metaPayload.settlementNotes,
      updatedBy: metaPayload.updatedBy,
      stream,
      isTestMode: true,
      clonedFromLive: metaPayload.clonedFromLive
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'cloned-replacement-to-test-mode', refNumber: newRefNumber } }));
    }

    return {
      success: true,
      refNumber: newRefNumber,
      record: { ...liveBatch, ref_number: newRefNumber, is_test: true, cloned_from_live: metaPayload.clonedFromLive },
      clonedChildRmas: clonedChildren,
      targetSubTab: isCustomer ? 'customer_replacements' : 'supplier_replacements'
    };
  }
};
