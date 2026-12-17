import { supabase } from './supabase.js';
import {
  SUPPLIER_DIRECTORY_SETTINGS_KEY,
  CUSTOMER_DIRECTORY_SETTINGS_KEY,
  parseSupplierDirectoryValue
} from '../../src/utils/supplierDirectoryHelpers.js';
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
 * POST /api/send-email?action=send-sms
 * Sends a single 1-credit SMS via Semaphore's Standard endpoint (POST https://api.semaphore.co/api/v4/messages).
 *
 * Strict Test Mode Isolation:
 * - Auto-escalates to Test Mode if `isTestMode` is true OR payload contains `-TEST-` / `[TEST_MODE]`.
 * - In Test Mode, NEVER texts real customers/suppliers:
 *   - If `test_sandbox_phone` in `rma_settings` is blank -> 0-credit Dry-Run (Semaphore API is NOT called).
 *   - If `test_sandbox_phone` is set -> routes EXCLUSIVELY to `test_sandbox_phone` with `[TEST] ` prefix.
 */
export async function handleSendSms(req, res, payload = {}) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed. Use POST for send-sms.' });
  }

  const cfg = getSemaphoreConfig();
  const intendedRaw = String(payload?.to || payload?.number || '').trim();
  const intendedNumber = normalizePhMobileNumber(intendedRaw);
  const rawMessage = String(payload?.message || '').trim();
  const effectiveIsTestMode = Boolean(payload?.isTestMode || hasTestMarkerInSmsPayload(payload));

  if (!rawMessage) {
    return res.status(400).json({ success: false, error: 'SMS message text is required.' });
  }

  // Ensure Test Mode messages always carry `[TEST] ` prefix and stay strictly <= 160 GSM-7 chars
  const prefixedMsg = effectiveIsTestMode && !rawMessage.startsWith('[TEST]')
    ? `[TEST] ${rawMessage}`
    : rawMessage;
  const finalMessage = sanitizeGsm7SmsText(prefixedMsg, MAX_SINGLE_SMS_CHARS);

  // Strict Test Mode Sandbox Isolation
  let targetNumber = intendedNumber;
  if (effectiveIsTestMode) {
    let savedSandboxPhone = normalizePhMobileNumber(payload?.sandboxPhone || '');
    const liveDirectoryPhoneSet = new Set();

    try {
      const { data: settingRows } = await supabase
        .from('rma_settings')
        .select('key, value')
        .in('key', [
          TEST_SANDBOX_PHONE_SETTINGS_KEY,
          SUPPLIER_DIRECTORY_SETTINGS_KEY,
          CUSTOMER_DIRECTORY_SETTINGS_KEY
        ]);

      for (const row of settingRows || []) {
        if (row.key === TEST_SANDBOX_PHONE_SETTINGS_KEY && row.value) {
          const val = typeof row.value === 'string'
            ? row.value.replace(/^"|"$/g, '')
            : (row.value?.phone || '');
          const normDb = normalizePhMobileNumber(val);
          if (normDb) savedSandboxPhone = normDb;
        } else if (
          row.key === SUPPLIER_DIRECTORY_SETTINGS_KEY ||
          row.key === CUSTOMER_DIRECTORY_SETTINGS_KEY
        ) {
          parseSupplierDirectoryValue(row.value).forEach((entry) => {
            const p = normalizePhMobileNumber(
              entry?.contact_phone ?? entry?.contactPhone ?? entry?.phone ?? ''
            );
            if (p) liveDirectoryPhoneSet.add(p);
          });
        }
      }
    } catch {
      // Fallback safely to payload sandboxPhone (if any)
    }

    if (!savedSandboxPhone) {
      return res.status(200).json({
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
      });
    }

    // Override target strictly to the configured Test Mode Sandbox Phone
    targetNumber = savedSandboxPhone;
    if (!targetNumber || (liveDirectoryPhoneSet.has(targetNumber) && targetNumber !== savedSandboxPhone)) {
      return res.status(200).json({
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
      });
    }
  } else {
    if (!targetNumber) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Philippine mobile number. Expected 09XXXXXXXXX or +639XXXXXXXXX.'
      });
    }
  }

  if (!cfg.configured) {
    return res.status(200).json({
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
    });
  }

  try {
    const formParams = new URLSearchParams();
    formParams.set('apikey', cfg.apiKey);
    formParams.set('number', targetNumber);
    formParams.set('message', finalMessage);
    if (cfg.senderName) {
      formParams.set('sendername', cfg.senderName);
    }

    const response = await fetch(SEMAPHORE_STANDARD_ENDPOINT, {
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
      return res.status(200).json({
        success: false,
        isTestMode: effectiveIsTestMode,
        dryRun: false,
        sentTo: targetNumber,
        intendedNumber: intendedNumber || intendedRaw,
        message: finalMessage,
        charCount: finalMessage.length,
        creditsUsed: 0,
        senderName: cfg.senderName,
        statusCode: response.status,
        error: typeof parsed === 'string'
          ? parsed.slice(0, 200)
          : (parsed?.message || parsed?.error || JSON.stringify(parsed).slice(0, 200))
      });
    }

    const firstMsg = Array.isArray(parsed) ? parsed[0] : parsed;
    return res.status(200).json({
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
    });
  } catch (err) {
    return res.status(200).json({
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
    });
  }
}
