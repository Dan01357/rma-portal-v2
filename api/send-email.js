/**
 * Multiplexed Email / Cron / XLSX / SMS Serverless Handler (`api/send-email.js`)
 *
 * Vercel Fluid Active CPU Optimization:
 * - Zero heavy static top-level imports: every action lazily loads ONLY the exact module it needs via `await import(...)`.
 * - Scheduled cron actions (`daily-matrix`, `daily-summary`, `daily-audit-matrix`, `daily-followup`,
 *   `weekly-supplier-report`, `sync-email-replies`) run `tryCronPreflightSkip()` BEFORE loading any heavy
 *   XLSX / crypto / SMTP / IMAP modules so skipped ticks return `200 { skipped: true, preflightOnly: true }` in <50ms CPU.
 */

export default async function handler(req, res) {
  // CORS configuration
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-cron-secret, x-vercel-cron'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    let payload = req.body;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch (e) {
        // use as-is
      }
    }

    const requestedAction = String(req.query?.action || payload?.action || '').trim().toLowerCase();

    // Ultra-fast pre-import cron preflight gate (avoids loading XLSX/crypto/SMTP/IMAP on skipped ticks)
    if (
      requestedAction === 'daily-matrix' ||
      requestedAction === 'daily-summary' ||
      requestedAction === 'daily-audit-matrix' ||
      requestedAction === 'daily-followup' ||
      requestedAction === 'weekly-supplier-report' ||
      requestedAction === 'sync-email-replies'
    ) {
      const { tryCronPreflightSkip } = await import('./_lib/cronPreflight.js');
      const preflight = await tryCronPreflightSkip(requestedAction, req, payload);
      if (preflight?.handled) {
        return res.status(preflight.status || 200).json(preflight.body);
      }
    }

    // On-demand dynamic imports per action
    if (requestedAction === 'daily-matrix') {
      const { handleDailyMatrixEmail } = await import('./_lib/dailyMatrixEmailHandler.js');
      return await handleDailyMatrixEmail(req, res, payload);
    }
    if (requestedAction === 'daily-summary') {
      const { handleDailySummaryEmail } = await import('./_lib/dailyMatrixEmailHandler.js');
      return await handleDailySummaryEmail(req, res, payload);
    }
    if (requestedAction === 'daily-audit-matrix') {
      const { handleDailyAuditMatrixEmail } = await import('./_lib/dailyMatrixEmailHandler.js');
      return await handleDailyAuditMatrixEmail(req, res, payload);
    }
    if (requestedAction === 'second-party-counts') {
      const { handleSecondPartyCounts } = await import('./_lib/dailyMatrixEmailHandler.js');
      return await handleSecondPartyCounts(req, res, payload);
    }
    if (requestedAction === 'ledger-report') {
      const { handleLedgerReportEmail } = await import('./_lib/ledgerReportEmailHandler.js');
      return await handleLedgerReportEmail(req, res, payload);
    }
    if (requestedAction === 'daily-followup') {
      const { handleDailyFollowUp } = await import('./_lib/dailyFollowUpHandler.js');
      return await handleDailyFollowUp(req, res, payload);
    }
    if (requestedAction === 'followup-logs') {
      const { handleGetDailyFollowUpLogs } = await import('./_lib/dailyFollowUpHandler.js');
      return await handleGetDailyFollowUpLogs(req, res);
    }
    if (requestedAction === 'weekly-supplier-report') {
      const { handleWeeklySupplierReport } = await import('./_lib/weeklySupplierReportHandler.js');
      return await handleWeeklySupplierReport(req, res, payload);
    }
    if (requestedAction === 'weekly-supplier-report-logs') {
      const { handleGetWeeklySupplierReportLogs } = await import('./_lib/weeklySupplierReportHandler.js');
      return await handleGetWeeklySupplierReportLogs(req, res);
    }
    if (requestedAction === 'sync-email-replies') {
      const { handleSyncEmailReplies } = await import('./_lib/imapReplySyncHandler.js');
      return await handleSyncEmailReplies(req, res, payload);
    }
    if (requestedAction === 'reply-sync-logs') {
      const { handleGetReplySyncLogs } = await import('./_lib/imapReplySyncHandler.js');
      return await handleGetReplySyncLogs(req, res);
    }
    if (requestedAction === 'ingest-xlsx-reply') {
      const { handleIngestXlsxReply } = await import('./_lib/imapReplySyncHandler.js');
      return await handleIngestXlsxReply(req, res, payload);
    }
    if (requestedAction === 'encrypt-xlsx') {
      const { handleEncryptXlsx } = await import('./_lib/xlsxCrypto.js');
      return await handleEncryptXlsx(req, res, payload);
    }
    if (requestedAction === 'send-sms') {
      const { handleSendSms } = await import('./_lib/semaphoreSmsHandler.js');
      return await handleSendSms(req, res, payload);
    }
    if (requestedAction === 'sms-status') {
      const { handleSmsStatus } = await import('./_lib/semaphoreSmsHandler.js');
      return await handleSmsStatus(req, res);
    }

    // Default SMTP dispatch path — lazily load SMTP & policy helpers only here
    const {
      createSmtpTransport,
      DEFAULT_EMAIL_RECIPIENTS,
      DEFAULT_SANDBOX_EMAIL,
      normalizeSandboxEmail,
      formatTestEmailSubject,
      getDiagnosticHelp
    } = await import('./_lib/smtpMailer.js');

    const smtp = createSmtpTransport();
    const { smtpUser, rawPass, cleanPass, transporter, configured } = smtp;

    if (!configured || !cleanPass) {
      console.warn('SMTP credentials (GMAIL_APP_PASSWORD) not configured in Vercel environment variables yet.');
      return res.status(200).json({
        success: false,
        notConfigured: true,
        user: smtpUser,
        message: 'SMTP credentials (GMAIL_APP_PASSWORD) not configured in Vercel environment variables. Email notifications will be logged in console.'
      });
    }

    // Diagnostic/Testing Connection Ping
    if (req.method === 'GET' || payload?.action === 'test-connection') {
      try {
        console.log(`[SMTP Diagnostic Ping] Testing credentials for user: ${smtpUser} (password length: ${cleanPass.length}, had spaces originally: ${rawPass.includes(' ')})`);
        await transporter.verify();
        return res.status(200).json({
          success: true,
          verified: true,
          user: smtpUser,
          passLength: cleanPass.length,
          hadSpaces: rawPass.includes(' '),
          message: `Google SMTP connection & authentication successfully verified for ${smtpUser}!`
        });
      } catch (verifyErr) {
        console.error('SMTP Verify failed:', verifyErr);
        return res.status(200).json({
          success: false,
          verified: false,
          user: smtpUser,
          passLength: cleanPass.length,
          hadSpaces: rawPass.includes(' '),
          error: verifyErr.message,
          diagnostic: getDiagnosticHelp(verifyErr.message, smtpUser, cleanPass)
        });
      }
    }

    const [
      { supabase },
      {
        SUPPLIER_DIRECTORY_SETTINGS_KEY,
        TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
        CUSTOMER_DIRECTORY_SETTINGS_KEY,
        TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
        parseSupplierDirectoryValue,
        isSyntheticUnroutableEmail
      },
      {
        getExternalEmailConfigSettingsKey,
        parseExternalEmailConfig,
        classifyAndFilterExternalRecipients,
        injectSuppressedExternalBanner
      }
    ] = await Promise.all([
      import('./_lib/supabase.js'),
      import('../src/utils/supplierDirectoryHelpers.js'),
      import('../src/utils/externalEmailPolicy.js')
    ]);

    const {
      from,
      fromName,
      to = 'azgodev@gmail.com',
      cc = [],
      subject,
      html,
      text,
      isTestMode = false,
      isTestModeExplicitRecipients = false,
      emailType = '',
      excludedSupplierEmails = [],
      attachments = []
    } = payload || {};

    const senderEmail = from || smtpUser;
    const formattedFrom = fromName ? `"${fromName}" <${senderEmail}>` : senderEmail;

    // Preserves synthetic/unroutable test domains (.local, .test, .invalid, .example) for audit banner previews only
    const normalizeEmailArrayForPreview = (raw) => {
      if (!raw) return [];
      const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
      const seen = new Set();
      for (const entry of items) {
        const clean = String(entry || '').trim();
        if (clean && clean.includes('@') && clean.includes('.')) {
          const lower = clean.toLowerCase();
          if (!seen.has(lower)) seen.add(lower);
        }
      }
      return Array.from(seen);
    };

    // Strict SMTP-deliverable normalizer: NEVER passes synthetic/unroutable test domains to real Gmail SMTP
    const normalizeEmailArray = (raw) =>
      normalizeEmailArrayForPreview(raw).filter((e) => !isSyntheticUnroutableEmail(e));

    const rawPreviewToList = normalizeEmailArrayForPreview(to);
    const rawPreviewCcList = normalizeEmailArrayForPreview(cc).filter((e) => !rawPreviewToList.includes(e));
    const validToList = normalizeEmailArray(to);
    const normalizedTo = validToList.length > 0 ? validToList.join(', ') : 'azgodev@gmail.com';
    const validCc = normalizeEmailArray(cc).filter((e) => !validToList.includes(e));

    let finalTo = normalizedTo;
    let finalCc = validCc;
    let finalSubject = subject || 'New RMA Return Submission Notification';
    let finalHtml = html || text || '';
    let finalText = text || '';

    // Server-side defense-in-depth auto-escalation:
    // If ANY reference number in subject/payload/notes carries a Test Mode marker (-TEST- or [TEST_MODE]),
    // force Test Mode sandbox isolation even if caller omitted `isTestMode: true`.
    const hasTestRefInPayload =
      /\b(?:RMA|CM|RTV|BUF)-TEST-/i.test(String(finalSubject || '')) ||
      /\b(?:RMA|CM|RTV|BUF)-TEST-/i.test(String(payload?.rmaNumber || payload?.claimNumber || payload?.creditMemoNumber || payload?.refNumber || '')) ||
      String(payload?.notes || '').includes('[TEST_MODE]');
    const effectiveIsTestMode = Boolean(isTestMode || hasTestRefInPayload);

    // If Test Mode is active:
    // NEVER send to Live recipients, Live Supplier/Customer Directory contacts, or synthetic unroutable domains!
    if (effectiveIsTestMode) {
      let resolvedSandboxEmail = payload?.sandboxEmail
        ? normalizeSandboxEmail(payload.sandboxEmail)
        : DEFAULT_SANDBOX_EMAIL;
      let savedTestGlobal = null;
      let savedTestByType = null;
      let savedLiveGlobal = null;
      let savedLiveByType = null;
      const liveDirectoryEmailSet = new Set();

      try {
        const { data: testSettingRows } = await supabase
          .from('rma_settings')
          .select('key, value')
          .in('key', [
            'test_sandbox_email',
            'test_email_recipients',
            'test_email_recipients_by_type',
            'email_recipients',
            'email_recipients_by_type',
            SUPPLIER_DIRECTORY_SETTINGS_KEY,
            CUSTOMER_DIRECTORY_SETTINGS_KEY
          ]);
        const parseMaybeJson = (v) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
        for (const row of testSettingRows || []) {
          if (row.key === 'test_sandbox_email' && row.value && !payload?.sandboxEmail) {
            resolvedSandboxEmail = normalizeSandboxEmail(row.value);
          } else if (row.key === 'test_email_recipients') {
            savedTestGlobal = parseMaybeJson(row.value);
          } else if (row.key === 'test_email_recipients_by_type') {
            savedTestByType = parseMaybeJson(row.value);
          } else if (row.key === 'email_recipients') {
            savedLiveGlobal = parseMaybeJson(row.value);
          } else if (row.key === 'email_recipients_by_type') {
            savedLiveByType = parseMaybeJson(row.value);
          } else if (row.key === SUPPLIER_DIRECTORY_SETTINGS_KEY || row.key === CUSTOMER_DIRECTORY_SETTINGS_KEY) {
            parseSupplierDirectoryValue(row.value).forEach((entry) => {
              normalizeEmailArrayForPreview(entry?.email_to ?? entry?.emailTo).forEach((e) => liveDirectoryEmailSet.add(e));
              normalizeEmailArrayForPreview(entry?.email_cc ?? entry?.emailCc).forEach((e) => liveDirectoryEmailSet.add(e));
              normalizeEmailArrayForPreview(entry?.contact_email ?? entry?.contactEmail).forEach((e) => liveDirectoryEmailSet.add(e));
            });
          }
        }
      } catch {}

      const cleanTypeKey = String(emailType || '').trim();
      const typeProf = cleanTypeKey && savedTestByType && typeof savedTestByType === 'object'
        ? savedTestByType[cleanTypeKey]
        : null;
      const typeToList = normalizeEmailArrayForPreview(typeProf?.toList ?? typeProf?.toEmail ?? typeProf?.to);
      const typeCcList = normalizeEmailArrayForPreview(typeProf?.ccList ?? typeProf?.cc);
      const globalTestToList = normalizeEmailArrayForPreview(savedTestGlobal?.toList ?? savedTestGlobal?.toEmail);
      const globalTestCcList = normalizeEmailArrayForPreview(savedTestGlobal?.baseCcList ?? savedTestGlobal?.ccList);

      const allowPayloadTestRecipients = payload?.allowCustomTestRecipients !== false;
      const payloadTestToList = (allowPayloadTestRecipients && payload?.hasCustomTestRecipients)
        ? normalizeEmailArrayForPreview(payload?.testToList)
        : [];
      const payloadTestCcList = (allowPayloadTestRecipients && payload?.hasCustomTestRecipients)
        ? normalizeEmailArrayForPreview(payload?.testCcList)
        : [];

      let requestedTestToList = [];
      let requestedTestCcList = [];
      if (payloadTestToList.length > 0) {
        requestedTestToList = payloadTestToList;
        requestedTestCcList = payloadTestCcList.filter((e) => !requestedTestToList.includes(e));
      } else if (allowPayloadTestRecipients && isTestModeExplicitRecipients && rawPreviewToList.length > 0) {
        requestedTestToList = rawPreviewToList;
        requestedTestCcList = rawPreviewCcList.filter((e) => !requestedTestToList.includes(e));
      } else if (typeToList.length > 0) {
        requestedTestToList = typeToList;
        requestedTestCcList = typeCcList.filter((e) => !requestedTestToList.includes(e));
      } else if (globalTestToList.length > 0) {
        requestedTestToList = globalTestToList;
        requestedTestCcList = globalTestCcList.filter((e) => !requestedTestToList.includes(e));
      } else {
        requestedTestToList = [resolvedSandboxEmail];
        requestedTestCcList = [];
      }

      const blockedLiveDirEmails = [];
      const blockedSyntheticEmails = [];
      const isBlockedLiveDir = (e) => liveDirectoryEmailSet.has(e) && e !== resolvedSandboxEmail;
      const filterSafeTestRecipient = (e) => {
        if (isSyntheticUnroutableEmail(e)) {
          if (!blockedSyntheticEmails.includes(e)) blockedSyntheticEmails.push(e);
          return false;
        }
        if (isBlockedLiveDir(e)) {
          if (!blockedLiveDirEmails.includes(e)) blockedLiveDirEmails.push(e);
          return false;
        }
        return true;
      };

      let testToList = requestedTestToList.filter(filterSafeTestRecipient);
      let testCcList = requestedTestCcList.filter(filterSafeTestRecipient).filter((e) => !testToList.includes(e));
      if (testToList.length === 0) {
        testToList = [resolvedSandboxEmail];
        testCcList = testCcList.filter((e) => e !== resolvedSandboxEmail);
      }

      const previewInput = (payload?.liveRecipientsPreview && typeof payload.liveRecipientsPreview === 'object')
        ? payload.liveRecipientsPreview
        : null;
      const liveTypeProf = cleanTypeKey && savedLiveByType && typeof savedLiveByType === 'object'
        ? savedLiveByType[cleanTypeKey]
        : null;
      const liveTypeTo = normalizeEmailArrayForPreview(liveTypeProf?.toList ?? liveTypeProf?.toEmail ?? liveTypeProf?.to);
      const liveTypeCc = normalizeEmailArrayForPreview(liveTypeProf?.ccList ?? liveTypeProf?.cc);
      const liveGlobalTo = normalizeEmailArrayForPreview(savedLiveGlobal?.toList ?? savedLiveGlobal?.toEmail);
      const liveGlobalCc = normalizeEmailArrayForPreview(savedLiveGlobal?.baseCcList ?? savedLiveGlobal?.ccList);
      const defaultLiveTo = normalizeEmailArrayForPreview(DEFAULT_EMAIL_RECIPIENTS?.toList ?? DEFAULT_EMAIL_RECIPIENTS?.toEmail ?? DEFAULT_EMAIL_RECIPIENTS?.to);
      const defaultLiveCc = normalizeEmailArrayForPreview(DEFAULT_EMAIL_RECIPIENTS?.baseCcList ?? DEFAULT_EMAIL_RECIPIENTS?.cc);

      const fallbackLiveTo = liveTypeTo.length > 0
        ? liveTypeTo
        : (liveGlobalTo.length > 0 ? liveGlobalTo : (defaultLiveTo.length > 0 ? defaultLiveTo : ['azgodev@gmail.com']));
      const fallbackLiveCc = (liveTypeTo.length > 0 ? liveTypeCc : (liveGlobalTo.length > 0 ? liveGlobalCc : defaultLiveCc))
        .filter((e) => !fallbackLiveTo.includes(e));

      const previewLiveTo = previewInput && normalizeEmailArrayForPreview(previewInput.toList).length > 0
        ? normalizeEmailArrayForPreview(previewInput.toList)
        : (!isTestModeExplicitRecipients && rawPreviewToList.length > 0 ? rawPreviewToList : fallbackLiveTo);
      const previewLiveCc = previewInput
        ? normalizeEmailArrayForPreview(previewInput.ccList).filter((e) => !previewLiveTo.includes(e))
        : (!isTestModeExplicitRecipients && rawPreviewCcList.length > 0 ? rawPreviewCcList : fallbackLiveCc).filter((e) => !previewLiveTo.includes(e));
      const previewLiveSupTo = previewInput ? normalizeEmailArrayForPreview(previewInput.supplierToList) : [];
      const previewLiveSupCc = previewInput ? normalizeEmailArrayForPreview(previewInput.supplierCcList) : [];
      const previewLiveCustTo = previewInput ? normalizeEmailArrayForPreview(previewInput.customerToList) : [];
      const previewLiveCustCc = previewInput ? normalizeEmailArrayForPreview(previewInput.customerCcList) : [];
      const isScrapTypePreview =
        cleanTypeKey.toLowerCase() === 'rma_scrapped' ||
        /\[rma scrapped\b/i.test(String(finalSubject || ''));

      finalTo = testToList.join(', ');
      finalCc = testCcList;
      finalSubject = formatTestEmailSubject(finalSubject, true);

      const escBanner = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const testBanner = `
        <div style="background-color: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 14px 18px; border-radius: 12px; margin-bottom: 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px;">
          <div style="font-weight: 800; font-size: 14px; margin-bottom: 6px;">🧪 TEST MODE ACTIVE (Safe Sandbox Delivery)</div>
          <div>This test email was safely routed exclusively to Test Mode recipient(s) <strong>${escBanner(finalTo)}</strong>${finalCc.length ? ` (CC: <strong>${escBanner(finalCc.join(', '))}</strong>)` : ''} — Live production stakeholders remain completely isolated and were NOT emailed.</div>
          <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #fde68a; font-size: 11px; color: #78350f; line-height: 1.55;">
            <strong>Test Isolation Audit (Sandbox Fallback: ${escBanner(resolvedSandboxEmail)}):</strong><br/>
            • <strong>Actual Test Mode TO:</strong> <span style="font-family: monospace;">${escBanner(finalTo)}</span><br/>
            • <strong>Actual Test Mode CC:</strong> <span style="font-family: monospace;">${finalCc.length ? escBanner(finalCc.join(', ')) : 'None'}</span><br/>
            • <strong>Would Send in LIVE Production — TO:</strong> <span style="font-family: monospace;">${escBanner(previewLiveTo.join(', ') || 'None configured')}</span><br/>
            • <strong>Would Send in LIVE Production — CC:</strong> <span style="font-family: monospace;">${previewLiveCc.length ? escBanner(previewLiveCc.join(', ')) : 'None'}</span>
            ${previewLiveCustTo.length > 0 || previewLiveCustCc.length > 0
              ? `<br/>• <strong>Would Send to Customer / Store (LIVE):</strong> TO: <span style="font-family: monospace;">${escBanner(previewLiveCustTo.join(', ') || 'None')}</span>${previewLiveCustCc.length ? ` • CC: <span style="font-family: monospace;">${escBanner(previewLiveCustCc.join(', '))}</span>` : ''}`
              : ''}
            ${isScrapTypePreview
              ? '<br/>• <strong>External Suppliers (Live):</strong> Excluded (Strictly Internal Only)'
              : (previewLiveSupTo.length > 0 || previewLiveSupCc.length > 0
                  ? `<br/>• <strong>Additional / Supplier Email(s) (Live):</strong> <span style="font-family: monospace;">${escBanner(previewLiveSupTo.join(', ') || 'Pending Assignment')}</span>${previewLiveSupCc.length ? ` (CC: <span style="font-family: monospace;">${escBanner(previewLiveSupCc.join(', '))}</span>)` : ''}`
                  : '')}
            ${blockedLiveDirEmails.length > 0
              ? `<br/>• <strong>Blocked Live Directory Email(s) (Protected in Test Mode):</strong> <span style="font-family: monospace;">${escBanner(blockedLiveDirEmails.join(', '))}</span>`
              : ''}
            ${blockedSyntheticEmails.length > 0
              ? `<br/>• <strong>Simulated / Unroutable Test Email(s) (Audit Only, Skipped by SMTP):</strong> <span style="font-family: monospace;">${escBanner(blockedSyntheticEmails.join(', '))}</span>`
              : ''}
          </div>
        </div>
      `;

      finalHtml = testBanner + finalHtml;
      finalText = `[TEST MODE ACTIVE - Safe Sandbox Delivery -> TO: ${finalTo}${finalCc.length ? ` | CC: ${finalCc.join(', ')}` : ''} | Sandbox: ${resolvedSandboxEmail}]\n[IF LIVE PRODUCTION (Not emailed) -> TO: ${previewLiveTo.join(', ') || 'None'}${previewLiveCc.length ? ` | CC: ${previewLiveCc.join(', ')}` : ''}${previewLiveCustTo.length || previewLiveCustCc.length ? ` | Customer TO: ${previewLiveCustTo.join(', ') || 'None'}${previewLiveCustCc.length ? ` | Customer CC: ${previewLiveCustCc.join(', ')}` : ''}` : ''}]\n\n${finalText}`;
      console.log(`🧪 [TEST MODE] Dispatched safely via SMTP to ${finalTo} (CC: ${finalCc.join(', ') || 'none'})`);
    }

    // Strict defense-in-depth guard: Manual Scrap emails must NEVER go to external suppliers
    const isScrapDispatch =
      String(emailType || '').trim().toLowerCase() === 'rma_scrapped' ||
      /\[rma scrapped\b/i.test(String(finalSubject || ''));
    if (isScrapDispatch) {
      const blockedSupplierSet = new Set(normalizeEmailArray(excludedSupplierEmails));
      try {
        const { data: dirRows } = await supabase
          .from('rma_settings')
          .select('key, value')
          .in('key', [SUPPLIER_DIRECTORY_SETTINGS_KEY, TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY]);
        for (const row of dirRows || []) {
          parseSupplierDirectoryValue(row?.value).forEach((entry) => {
            normalizeEmailArray(entry?.email_to).forEach((e) => blockedSupplierSet.add(e));
            normalizeEmailArray(entry?.email_cc).forEach((e) => blockedSupplierSet.add(e));
          });
        }
      } catch {}

      if (blockedSupplierSet.size > 0) {
        const normalizedToSandboxFallback = normalizeSandboxEmail(payload?.sandboxEmail || DEFAULT_SANDBOX_EMAIL);
        const allowSafeTestSandbox = (e) => effectiveIsTestMode && e === normalizedToSandboxFallback;
        const currentToArr = normalizeEmailArray(finalTo);
        const strippedToArr = currentToArr.filter((e) => !blockedSupplierSet.has(e) || allowSafeTestSandbox(e));
        const strippedCcArr = (Array.isArray(finalCc) ? finalCc : []).filter(
          (e) => (!blockedSupplierSet.has(e) || allowSafeTestSandbox(e)) && !strippedToArr.includes(e)
        );
        if (strippedToArr.length > 0) {
          finalTo = strippedToArr.join(', ');
          finalCc = strippedCcArr;
        } else {
          const fallbackEmail = effectiveIsTestMode
            ? normalizedToSandboxFallback
            : (DEFAULT_EMAIL_RECIPIENTS?.to || 'azgodev@gmail.com');
          finalTo = fallbackEmail;
          finalCc = strippedCcArr.filter((e) => e !== fallbackEmail);
        }
      }
    }

    // Master Server-Side External Email Delivery Gate (Global + Per-Supplier & Per-Customer)
    let extPolicyResult = null;
    try {
      const extCfgKey = getExternalEmailConfigSettingsKey(effectiveIsTestMode);
      const supDirKey = effectiveIsTestMode ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_SETTINGS_KEY;
      const custDirKey = effectiveIsTestMode ? TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY : CUSTOMER_DIRECTORY_SETTINGS_KEY;
      const intGlobalKey = effectiveIsTestMode ? 'test_email_recipients' : 'email_recipients';
      const intByTypeKey = effectiveIsTestMode ? 'test_email_recipients_by_type' : 'email_recipients_by_type';

      const { data: extRows } = await supabase
        .from('rma_settings')
        .select('key, value')
        .in('key', [extCfgKey, supDirKey, custDirKey, intGlobalKey, intByTypeKey, 'test_sandbox_email']);

      const extMap = new Map((extRows || []).map((r) => [r.key, r.value]));
      const parseMaybeObj = (v) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
      const extGlobalCfg = parseExternalEmailConfig(extMap.get(extCfgKey));
      const activeSupDir = parseSupplierDirectoryValue(extMap.get(supDirKey));
      const activeCustDir = parseSupplierDirectoryValue(extMap.get(custDirKey));
      const savedIntGlobal = parseMaybeObj(extMap.get(intGlobalKey));
      const savedIntByType = parseMaybeObj(extMap.get(intByTypeKey));
      const resolvedSandbox = normalizeSandboxEmail(payload?.sandboxEmail || extMap.get('test_sandbox_email') || DEFAULT_SANDBOX_EMAIL);

      const cleanTypeKey = String(emailType || '').trim();
      const intTypeProf = cleanTypeKey && savedIntByType && typeof savedIntByType === 'object'
        ? savedIntByType[cleanTypeKey]
        : null;
      const intNewRmaProf = savedIntByType && typeof savedIntByType === 'object' ? savedIntByType.new_rma : null;

      const internalAllow = new Set([
        ...normalizeEmailArrayForPreview(DEFAULT_EMAIL_RECIPIENTS?.toEmail),
        ...normalizeEmailArrayForPreview(DEFAULT_EMAIL_RECIPIENTS?.baseCcList),
        ...normalizeEmailArrayForPreview(savedIntGlobal?.toList ?? savedIntGlobal?.toEmail),
        ...normalizeEmailArrayForPreview(savedIntGlobal?.baseCcList ?? savedIntGlobal?.ccList),
        ...normalizeEmailArrayForPreview(intNewRmaProf?.toList ?? intNewRmaProf?.toEmail ?? intNewRmaProf?.to),
        ...normalizeEmailArrayForPreview(intNewRmaProf?.ccList ?? intNewRmaProf?.cc),
        ...normalizeEmailArrayForPreview(intTypeProf?.toList ?? intTypeProf?.toEmail ?? intTypeProf?.to),
        ...normalizeEmailArrayForPreview(intTypeProf?.ccList ?? intTypeProf?.cc),
        ...(effectiveIsTestMode ? [resolvedSandbox] : [])
      ]);

      const fallbackInternalTo = effectiveIsTestMode
        ? (normalizeEmailArray(savedIntGlobal?.toList ?? savedIntGlobal?.toEmail).length > 0
            ? normalizeEmailArray(savedIntGlobal?.toList ?? savedIntGlobal?.toEmail)
            : [resolvedSandbox])
        : (normalizeEmailArray(intNewRmaProf?.toList ?? intNewRmaProf?.toEmail ?? intNewRmaProf?.to).length > 0
            ? normalizeEmailArray(intNewRmaProf?.toList ?? intNewRmaProf?.toEmail ?? intNewRmaProf?.to)
            : (normalizeEmailArray(savedIntGlobal?.toList ?? savedIntGlobal?.toEmail).length > 0
                ? normalizeEmailArray(savedIntGlobal?.toList ?? savedIntGlobal?.toEmail)
                : normalizeEmailArray(DEFAULT_EMAIL_RECIPIENTS?.toEmail)));
      const fallbackInternalCc = effectiveIsTestMode
        ? normalizeEmailArray(savedIntGlobal?.baseCcList ?? savedIntGlobal?.ccList)
        : (normalizeEmailArray(intNewRmaProf?.ccList ?? intNewRmaProf?.cc).length > 0
            ? normalizeEmailArray(intNewRmaProf?.ccList ?? intNewRmaProf?.cc)
            : normalizeEmailArray(DEFAULT_EMAIL_RECIPIENTS?.baseCcList));

      const extCtx = (payload?.externalRecipientContext && typeof payload.externalRecipientContext === 'object')
        ? payload.externalRecipientContext
        : {};

      extPolicyResult = classifyAndFilterExternalRecipients({
        toList: normalizeEmailArray(finalTo),
        ccList: Array.isArray(finalCc) ? finalCc : normalizeEmailArray(finalCc),
        emailType: cleanTypeKey,
        partyType: extCtx.partyType || '',
        partyName: extCtx.partyName || '',
        explicitExternalTo: extCtx.externalTo || [],
        explicitExternalCc: extCtx.externalCc || [],
        globalConfig: extGlobalCfg,
        supplierDirectory: activeSupDir,
        customerDirectory: activeCustDir,
        internalEmailAllowList: Array.from(internalAllow),
        internalFallbackTo: fallbackInternalTo,
        internalFallbackCc: fallbackInternalCc,
        sandboxEmail: effectiveIsTestMode ? resolvedSandbox : ''
      });

      if (extPolicyResult.hasSuppressedExternal) {
        finalTo = extPolicyResult.finalTo.join(', ');
        finalCc = extPolicyResult.finalCc;
        const injected = injectSuppressedExternalBanner(finalHtml, finalText, extPolicyResult);
        finalHtml = injected.html;
        finalText = injected.text;
        console.log(
          `🛡️ [External Email Policy] Suppressed external recipients (${extPolicyResult.suppressedExternalEmails.join(', ')}) — delivered internally to ${finalTo}`
        );
      }
    } catch (extErr) {
      console.warn('[External Email Policy Warning]:', extErr?.message || extErr);
    }

    let processedAttachments = Array.isArray(attachments) ? attachments.filter(Boolean) : [];
    const recipientListForEncCheck = [
      ...String(finalTo || '').split(/[,;]+/),
      ...(Array.isArray(finalCc) ? finalCc : String(finalCc || '').split(/[,;]+/))
    ].map((e) => e.trim().toLowerCase()).filter(Boolean);
    const hasExternalRecipient = recipientListForEncCheck.some((e) => !e.endsWith('@pingconmarketing.com'));
    const normalizedEmailType = String(payload?.emailType || payload?.type || '').toLowerCase().trim();
    const isSupplierFacingEmail = Boolean(
      payload?.skipXlsxEncryption === true ||
      payload?.isSupplierEmail === true ||
      ['pickup_debit_claim', 'pickup_replacement', 'supplier_followup', 'rma_status', 'rma_auto_disposed'].includes(normalizedEmailType) ||
      /\bRMASTATUS\b/i.test(String(finalSubject || '')) ||
      hasExternalRecipient
    );

    const hasEncryptableXlsx = processedAttachments.some((att) => {
      if (!att || typeof att !== 'object' || !att.content) return false;
      const isXlsx =
        /\.xlsx$/i.test(String(att.filename || '')) ||
        att.contentType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      return isXlsx && !/RMASTATUS/i.test(String(att.filename || ''));
    });

    // Lazily load officecrypto-tool ONLY when an internal `.xlsx` attachment actually needs encryption
    if (hasEncryptableXlsx && !isSupplierFacingEmail) {
      try {
        const { resolveXlsxProtectionConfig, encryptXlsxBuffer } = await import('./_lib/xlsxCrypto.js');
        const protCfg = await resolveXlsxProtectionConfig(supabase);
        if (protCfg?.enabled && protCfg?.password) {
          processedAttachments = await Promise.all(processedAttachments.map(async (att) => {
            if (!att || typeof att !== 'object') return att;
            const isXlsx =
              /\.xlsx$/i.test(String(att.filename || '')) ||
              att.contentType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            if (!isXlsx || !att.content) return att;
            if (/RMASTATUS/i.test(String(att.filename || ''))) return att;
            const rawBuf = Buffer.isBuffer(att.content)
              ? att.content
              : (att.content instanceof Uint8Array
                  ? Buffer.from(att.content)
                  : Buffer.from(String(att.content), att.encoding === 'base64' ? 'base64' : 'utf8'));
            const encBuf = await encryptXlsxBuffer(rawBuf, protCfg.password);
            return {
              ...att,
              content: encBuf.toString('base64'),
              encoding: 'base64'
            };
          }));
        }
      } catch (encErr) {
        console.warn('[Outbound XLSX Encryption Warning]:', encErr?.message || encErr);
      }
    }

    // Lazily load CID image inliner ONLY when HTML contains an <img> tag
    if (/<img\b/i.test(String(finalHtml || ''))) {
      try {
        const { inlineCidEmailImages } = await import('./_lib/emailCidImages.js');
        const cidResult = await inlineCidEmailImages({
          html: finalHtml,
          attachments: processedAttachments
        });
        finalHtml = cidResult.html;
        processedAttachments = cidResult.attachments;
      } catch (cidErr) {
        console.warn('[CID Image Inlining Warning]:', cidErr?.message || cidErr);
      }
    }

    const mailOptions = {
      from: formattedFrom,
      replyTo: payload?.replyTo || from || smtpUser,
      to: finalTo,
      cc: finalCc,
      subject: finalSubject,
      text: finalText,
      html: finalHtml,
      attachments: processedAttachments
    };

    let info;
    try {
      info = await transporter.sendMail(mailOptions);
    } catch (sendErr) {
      if (mailOptions.attachments && mailOptions.attachments.length > 0) {
        const inlineDocAttachments = mailOptions.attachments.filter(
          (a) =>
            a &&
            !a.path &&
            (a.contentType === 'application/pdf' ||
              a.contentType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
              /\.(pdf|xlsx)$/i.test(String(a.filename || '')))
        );
        if (inlineDocAttachments.length > 0 && inlineDocAttachments.length < mailOptions.attachments.length) {
          console.warn('sendMail with remote image attachments failed, retrying with PDF/XLSX attachments only:', sendErr.message);
          mailOptions.attachments = inlineDocAttachments;
          try {
            info = await transporter.sendMail(mailOptions);
          } catch (pdfRetryErr) {
            console.warn('sendMail with PDF attachment failed, retrying without attachments:', pdfRetryErr.message);
            mailOptions.attachments = [];
            info = await transporter.sendMail(mailOptions);
          }
        } else {
          console.warn('sendMail with attachments failed, retrying without attachments:', sendErr.message);
          mailOptions.attachments = [];
          info = await transporter.sendMail(mailOptions);
        }
      } else {
        throw sendErr;
      }
    }

    console.log('Email dispatched successfully via Gmail SMTP:', info.messageId, 'TestMode:', isTestMode);

    return res.status(200).json({
      success: true,
      messageId: info.messageId,
      testMode: isTestMode,
      deliveredTo: finalTo,
      deliveredCc: finalCc,
      externalSuppressionApplied: Boolean(extPolicyResult?.hasSuppressedExternal),
      suppressedExternalRecipients: extPolicyResult?.suppressedExternalEmails || [],
      suppressionReasons: extPolicyResult?.suppressionReasons || []
    });
  } catch (error) {
    console.error('Error in send-email API handler:', error);
    const smtpUser = String(process.env.SMTP_USER || process.env.GMAIL_USER || 'finance2@keysysincorporated.com').trim();
    const rawPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASSWORD || '';
    const cleanPass = String(rawPass).replace(/\s+/g, '').trim();
    let diagnostic = null;
    try {
      const { getDiagnosticHelp } = await import('./_lib/smtpMailer.js');
      diagnostic = getDiagnosticHelp(error.message, smtpUser, cleanPass);
    } catch {}

    return res.status(200).json({
      success: false,
      error: error.message,
      diagnostic,
      user: smtpUser,
      passLength: cleanPass.length
    });
  }
}
