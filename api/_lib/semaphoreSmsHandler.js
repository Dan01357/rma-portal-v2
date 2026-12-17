import { supabase } from './supabase.js';
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY,
  parseSupplierDirectoryValue
} from '../../src/utils/supplierDirectoryHelpers.js';
import {
  getExternalEmailConfigSettingsKey,
  parseExternalEmailConfig,
  evaluateExternalSmsFallbackPolicy
} from '../../src/utils/externalEmailPolicy.js';
import {
  SEMAPHORE_STANDARD_ENDPOINT,
  DEFAULT_SMS_SENDER_NAME,
  MAX_SINGLE_SMS_CHARS,
  TEST_SANDBOX_PHONE_SETTINGS_KEY,
  normalizePhMobileNumber,
  sanitizeGsm7SmsText
} from '../../src/utils/smsHelpers.js';

function getSemaphoreConfig() {
  const apiKey = String(process.env.SEMAPHORE_API_KEY || '').trim();
  const senderName = String(process.env.SEMAPHORE_SENDER_NAME || DEFAULT_SMS_SENDER_NAME).trim() || DEFAULT_SMS_SENDER_NAME;
  return {
    configured: Boolean(apiKey),
    apiKey,
    senderName,
    endpoint: SEMAPHORE_STANDARD_ENDPOINT,
    tier: 'standard'
  };
}

function hasTestMarkerInSmsPayload(payload = {}) {
  const refs = [
    payload?.rmaNumber,
    payload?.batchId,
    payload?.refNumber,
    payload?.message
  ]
    .map((v) => String(v || ''))
    .join(' ');
  return /\b(?:RMA|CM|RTV|BUF)-TEST-/i.test(refs) || refs.includes('[TEST_MODE]');
}

function extractSandboxPhoneSetting(rawVal) {
  if (!rawVal) return '';
  const val = typeof rawVal === 'string'
    ? rawVal.replace(/^"|"$/g, '')
    : (rawVal?.phone || '');
  return normalizePhMobileNumber(val);
}

/**
 * GET /api/send-email?action=sms-status
 * Lightweight configuration check (never exposes SEMAPHORE_API_KEY).
 */
export async function handleSmsStatus(_req, res) {
  const cfg = getSemaphoreConfig();
  return res.status(200).json({
    success: true,
    configured: cfg.configured,
    senderName: cfg.senderName,
    endpoint: cfg.endpoint,
    tier: cfg.tier,
    maxCharsPerCredit: MAX_SINGLE_SMS_CHARS
  });
}

/**
 * Reusable internal Semaphore Standard-Tier SMS dispatcher shared by:
 * - POST /api/send-email?action=send-sms (HTTP endpoint)
 * - api/_lib/dailyFollowUpHandler.js (Step 2 & Auto-Dispose cron/manual)
 * - api/_lib/weeklySupplierReportHandler.js (Weekly consolidated report cron/manual)
 *
 * Enforces:
 * 1. Email-Primary & External Delivery Controls (`evaluateExternalSmsFallbackPolicy`)
 *    whenever `partyType` is 'supplier' or 'customer' (unless `skipPolicyCheck: true` for Settings test ping).
 * 2. Strict Test Mode Isolation (never texts live contacts; routes strictly to `test_sandbox_phone`
 *    with `[TEST] ` prefix, or 0-credit dry-run when blank).
 * 3. Strictly <= 160-char GSM-7 ASCII (1 Semaphore Standard credit max).
 * 4. Zero extra Supabase queries when caller passes `deps.preloadedSettings`.
 */
export async function sendSemaphoreSmsInternal(payload = {}, deps = {}) {
  const db = deps.supabaseClient || supabase;
  const fetchFn = deps.fetchFn || fetch;
  const cfg = deps.semaphoreConfig || getSemaphoreConfig();

  const intendedRaw = String(payload?.to || payload?.number || '').trim();
  const intendedNumber = normalizePhMobileNumber(intendedRaw);
  const rawMessage = String(payload?.message || '').trim();
  const effectiveIsTestMode = Boolean(payload?.isTestMode || hasTestMarkerInSmsPayload(payload));

  if (!rawMessage) {
    return { statusCode: 400, success: false, error: 'SMS message text is required.', creditsUsed: 0 };
  }

  // Ensure Test Mode messages always carry `[TEST] ` prefix and stay strictly <= 160 GSM-7 chars
  const prefixedMsg = effectiveIsTestMode && !rawMessage.startsWith('[TEST]')
    ? `[TEST] ${rawMessage}`
    : rawMessage;
  const finalMessage = sanitizeGsm7SmsText(prefixedMsg, MAX_SINGLE_SMS_CHARS);

  const partyType = String(payload?.partyType || '').trim().toLowerCase();
  const shouldCheckPolicy = Boolean(
    payload?.skipPolicyCheck !== true &&
    (partyType === 'supplier' || partyType === 'customer')
  );

  // Load required settings in a single batched query ONLY when not pre-loaded by caller
  const extCfgKey = getExternalEmailConfigSettingsKey(effectiveIsTestMode);
  const activeSupDirKey = effectiveIsTestMode ? TEST_SUPPLIER_DIRECTORY_SETTINGS_KEY : SUPPLIER_DIRECTORY_SETTINGS_KEY;
  const activeCustDirKey = effectiveIsTestMode ? TEST_CUSTOMER_DIRECTORY_SETTINGS_KEY : CUSTOMER_DIRECTORY_SETTINGS_KEY;

  let settingsMap = null;
  if (deps.preloadedSettings instanceof Map) {
    settingsMap = deps.preloadedSettings;
  } else if (deps.preloadedSettings && typeof deps.preloadedSettings === 'object') {
    settingsMap = new Map(Object.entries(deps.preloadedSettings));
  } else if (shouldCheckPolicy || effectiveIsTestMode) {
    settingsMap = new Map();
    const keysToFetch = new Set();
    if (effectiveIsTestMode) {
      keysToFetch.add(TEST_SANDBOX_PHONE_SETTINGS_KEY);
      keysToFetch.add(SUPPLIER_DIRECTORY_SETTINGS_KEY);
      keysToFetch.add(CUSTOMER_DIRECTORY_SETTINGS_KEY);
    }
    if (shouldCheckPolicy) {
      keysToFetch.add(extCfgKey);
      keysToFetch.add(activeSupDirKey);
      keysToFetch.add(activeCustDirKey);
    }
    try {
      const { data: settingRows } = await db
        .from('rma_settings')
        .select('key, value')
        .in('key', Array.from(keysToFetch));
      for (const row of settingRows || []) {
        if (row?.key) settingsMap.set(row.key, row.value);
      }
    } catch {
      // Fail-safe below
    }
  }

  // 1. Server-side External Delivery Policy & Email-Primary Guard
  if (shouldCheckPolicy) {
    const extCfg = parseExternalEmailConfig(settingsMap?.get(extCfgKey));
    const activeSupDir = parseSupplierDirectoryValue(settingsMap?.get(activeSupDirKey));
    const activeCustDir = parseSupplierDirectoryValue(settingsMap?.get(activeCustDirKey));
    const policy = evaluateExternalSmsFallbackPolicy({
      partyType,
      partyName: String(payload?.partyName || '').trim(),
      emailType: String(payload?.emailType || '').trim(),
      externalEmails: payload?.externalEmails || [],
      phoneNumber: intendedRaw,
      globalConfig: extCfg,
      supplierDirectory: activeSupDir,
      customerDirectory: activeCustDir
    });
    if (!policy.allowed) {
      return {
        statusCode: 200,
        success: true,
        skipped: true,
        blockedByPolicy: policy.reasonCode !== 'EMAIL_PRESENT' && policy.reasonCode !== 'NO_VALID_MOBILE',
        reasonCode: policy.reasonCode,
        reason: policy.reason,
        isTestMode: effectiveIsTestMode,
        dryRun: false,
        sentTo: '',
        intendedNumber: intendedNumber || intendedRaw,
        message: finalMessage,
        charCount: finalMessage.length,
        creditsUsed: 0,
        senderName: cfg.senderName
      };
    }
  }

  // 2. Strict Test Mode Sandbox Isolation
  let targetNumber = intendedNumber;
  if (effectiveIsTestMode) {
    let savedSandboxPhone = normalizePhMobileNumber(payload?.sandboxPhone || '');
    const dbSandboxPhone = extractSandboxPhoneSetting(settingsMap?.get(TEST_SANDBOX_PHONE_SETTINGS_KEY));
    if (dbSandboxPhone) savedSandboxPhone = dbSandboxPhone;

    const liveDirectoryPhoneSet = new Set();
    [
      ...parseSupplierDirectoryValue(settingsMap?.get(SUPPLIER_DIRECTORY_SETTINGS_KEY)),
      ...parseSupplierDirectoryValue(settingsMap?.get(CUSTOMER_DIRECTORY_SETTINGS_KEY))
    ].forEach((entry) => {
      const p = normalizePhMobileNumber(
        entry?.contact_phone ?? entry?.contactPhone ?? entry?.phone ?? ''
      );
      if (p) liveDirectoryPhoneSet.add(p);
    });

    if (!savedSandboxPhone) {
      return {
        statusCode: 200,
        success: true,
        dryRun: true,
        isTestMode: true,
        sentTo: '',
        intendedNumber: intendedNumber || intendedRaw,
        message: finalMessage,
        charCount: finalMessage.length,
        creditsUsed: 0,
        senderName: cfg.senderName,
        reason: 'Test Mode Sandbox Phone Number is blank — SMS ran as a 0-credit dry-run (real contacts are never texted in Test Mode).'
      };
    }

    // Override target strictly to the configured Test Mode Sandbox Phone
    targetNumber = savedSandboxPhone;
    if (!targetNumber || (liveDirectoryPhoneSet.has(targetNumber) && targetNumber !== savedSandboxPhone)) {
      return {
        statusCode: 200,
        success: true,
        dryRun: true,
        isTestMode: true,
        sentTo: '',
        intendedNumber: intendedNumber || intendedRaw,
        message: finalMessage,
        charCount: finalMessage.length,
        creditsUsed: 0,
        senderName: cfg.senderName,
        reason: 'Blocked by Test Mode live-directory phone isolation guard.'
      };
    }
  } else {
    if (!targetNumber) {
      return {
        statusCode: 400,
        success: false,
        error: 'Invalid Philippine mobile number. Expected 09XXXXXXXXX or +639XXXXXXXXX.',
        creditsUsed: 0
      };
    }
  }

  if (payload?.dryRun === true) {
    return {
      statusCode: 200,
      success: true,
      dryRun: true,
      isTestMode: effectiveIsTestMode,
      sentTo: targetNumber,
      intendedNumber: intendedNumber || intendedRaw,
      message: finalMessage,
      charCount: finalMessage.length,
      creditsUsed: 0,
      senderName: cfg.senderName,
      reason: 'Dry-run preview — Semaphore API not called.'
    };
  }

  if (!cfg.configured) {
    return {
      statusCode: 200,
      success: false,
      notConfigured: true,
      isTestMode: effectiveIsTestMode,
      sentTo: targetNumber,
      intendedNumber: intendedNumber || intendedRaw,
      message: finalMessage,
      charCount: finalMessage.length,
      creditsUsed: 0,
      senderName: cfg.senderName,
      error: 'SEMAPHORE_API_KEY is not configured in server environment variables.'
    };
  }

  try {
    const formParams = new URLSearchParams();
    formParams.set('apikey', cfg.apiKey);
    formParams.set('number', targetNumber);
    formParams.set('message', finalMessage);
    if (cfg.senderName) {
      formParams.set('sendername', cfg.senderName);
    }

    const response = await fetchFn(SEMAPHORE_STANDARD_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: formParams.toString()
    });

    const rawBody = await response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      parsed = rawBody;
    }

    if (!response.ok) {
      return {
        statusCode: 200,
        success: false,
        isTestMode: effectiveIsTestMode,
        dryRun: false,
        sentTo: targetNumber,
        intendedNumber: intendedNumber || intendedRaw,
        message: finalMessage,
        charCount: finalMessage.length,
        creditsUsed: 0,
        senderName: cfg.senderName,
        providerStatusCode: response.status,
        error: typeof parsed === 'string'
          ? parsed.slice(0, 200)
          : (parsed?.message || parsed?.error || JSON.stringify(parsed).slice(0, 200))
      };
    }

    const firstMsg = Array.isArray(parsed) ? parsed[0] : parsed;
    return {
      statusCode: 200,
      success: true,
      isTestMode: effectiveIsTestMode,
      dryRun: false,
      sentTo: targetNumber,
      intendedNumber: intendedNumber || intendedRaw,
      message: finalMessage,
      charCount: finalMessage.length,
      creditsUsed: 1,
      senderName: firstMsg?.sender_name || cfg.senderName,
      providerMessageId: firstMsg?.message_id ? String(firstMsg.message_id) : '',
      providerStatus: firstMsg?.status || 'Queued'
    };
  } catch (err) {
    return {
      statusCode: 200,
      success: false,
      isTestMode: effectiveIsTestMode,
      dryRun: false,
      sentTo: targetNumber,
      intendedNumber: intendedNumber || intendedRaw,
      message: finalMessage,
      charCount: finalMessage.length,
      creditsUsed: 0,
      senderName: cfg.senderName,
      error: err?.message || 'Failed contacting Semaphore SMS API.'
    };
  }
}

/**
 * POST /api/send-email?action=send-sms
 * HTTP wrapper around `sendSemaphoreSmsInternal`.
 */
export async function handleSendSms(req, res, payload = {}, deps = {}) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed. Use POST for send-sms.' });
  }
  const result = await sendSemaphoreSmsInternal(payload, deps);
  const httpStatus = result?.statusCode || 200;
  const { statusCode: _omitStatus, ...body } = result || {};
  return res.status(httpStatus).json(body);
}
