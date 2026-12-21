import { supabase } from './supabase.js';

let _officeCryptoPromise = null;
async function getOfficeCrypto() {
  if (!_officeCryptoPromise) {
    _officeCryptoPromise = import('officecrypto-tool').then((m) => m.default || m);
  }
  return _officeCryptoPromise;
}

export const XLSX_PROTECTION_SETTINGS_KEY = 'xlsx_protection_config';

function parseConfigValue(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

export function parseXlsxProtectionValue(rawValue) {
  const cfg = parseConfigValue(rawValue);
  const password = String(cfg.password ?? '');
  const enabled = Boolean(cfg.enabled !== false && password.length > 0);
  const previousPasswords = Array.isArray(cfg.previousPasswords)
    ? cfg.previousPasswords.map((p) => String(p ?? '')).filter((p) => p.length > 0)
    : [];
  const allPasswords = Array.from(new Set([password, ...previousPasswords].filter((p) => p.length > 0)));
  return {
    enabled,
    password: enabled ? password : '',
    rawPassword: password,
    previousPasswords,
    allPasswords
  };
}

/**
 * Loads the system-wide `.xlsx` password-protection configuration strictly from Supabase `rma_settings`.
 * Applies to all generated `.xlsx` files (alerts, follow-ups, matrices, summaries, and downloads).
 * Never reads hardcoded passwords or environment variables.
 */
export async function resolveXlsxProtectionConfig(dbClient = supabase) {
  try {
    const { data, error } = await dbClient
      .from('rma_settings')
      .select('value')
      .eq('key', XLSX_PROTECTION_SETTINGS_KEY)
      .maybeSingle();

    if (error || !data?.value) {
      return { enabled: false, password: '', rawPassword: '', previousPasswords: [], allPasswords: [] };
    }

    return parseXlsxProtectionValue(data.value);
  } catch {
    return { enabled: false, password: '', rawPassword: '', previousPasswords: [], allPasswords: [] };
  }
}

function hasOle2Header(buf) {
  return Boolean(
    buf &&
    buf.length >= 4 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0
  );
}

async function isBufferEncrypted(buf) {
  if (!hasOle2Header(buf)) {
    return false;
  }
  try {
    const officeCrypto = await getOfficeCrypto();
    return Boolean(officeCrypto.isEncrypted(buf));
  } catch {
    return false;
  }
}

/**
 * Encrypts a `.xlsx` Buffer with ECMA-376 password protection when a password is provided.
 * Skips encryption cleanly if password is empty or the buffer is already OLE2-encrypted.
 */
export async function encryptXlsxBuffer(buffer, password) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const pwd = String(password ?? '');
  if (!pwd || (await isBufferEncrypted(buf))) return buf;
  const officeCrypto = await getOfficeCrypto();
  const encrypted = await officeCrypto.encrypt(buf, { password: pwd });
  return Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
}

/**
 * Serverless endpoint handler (`POST /api/send-email?action=encrypt-xlsx`) that encrypts
 * client-generated `.xlsx` bytes with the Admin-configured password from `rma_settings.xlsx_protection_config`.
 */
export async function handleEncryptXlsx(req, res, payload = {}, dbClient = supabase) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'METHOD_NOT_ALLOWED',
      message: 'Use POST with { fileBase64 }.'
    });
  }

  const rawB64 = typeof payload?.fileBase64 === 'string' ? payload.fileBase64.trim() : '';
  if (!rawB64) {
    return res.status(400).json({
      success: false,
      error: 'MISSING_FILE_BASE64',
      message: 'Provide base64-encoded .xlsx bytes under fileBase64.'
    });
  }

  const rawBuf = Buffer.from(rawB64, 'base64');
  const maxBytes = 15 * 1024 * 1024;
  if (rawBuf.length < 4 || rawBuf.length > maxBytes) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_XLSX_SIZE',
      message: 'Invalid or oversized .xlsx payload.'
    });
  }

  const isZip = rawBuf[0] === 0x50 && rawBuf[1] === 0x4b;
  const isOle2 = await isBufferEncrypted(rawBuf);
  if (!isZip && !isOle2) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_XLSX_FORMAT',
      message: 'Payload must be a valid .xlsx workbook.'
    });
  }

  const protCfg = await resolveXlsxProtectionConfig(dbClient);
  if (!protCfg?.enabled || !protCfg?.password) {
    return res.status(200).json({
      success: true,
      encrypted: false
    });
  }

  const encBuf = isOle2 ? rawBuf : await encryptXlsxBuffer(rawBuf, protCfg.password);
  return res.status(200).json({
    success: true,
    encrypted: true,
    fileBase64: encBuf.toString('base64')
  });
}

/**
 * Wraps an outbound `.xlsx` attachment object (or raw bytes) with ECMA-376 password protection
 * whenever `protCfg.enabled` and `protCfg.password` are set.
 */
export async function protectXlsxAttachment(attachment, protCfg = null) {
  if (!attachment || typeof attachment !== 'object') return attachment;
  const rawBuf = Buffer.isBuffer(attachment.content)
    ? attachment.content
    : (attachment.content instanceof Uint8Array
        ? Buffer.from(attachment.content)
        : Buffer.from(String(attachment.content || ''), attachment.encoding === 'base64' ? 'base64' : 'utf8'));

  let finalBuf = rawBuf;
  if (protCfg?.enabled && protCfg?.password) {
    finalBuf = await encryptXlsxBuffer(rawBuf, protCfg.password);
  }

  return {
    ...attachment,
    content: attachment.encoding === 'base64' ? finalBuf.toString('base64') : finalBuf,
    ...(attachment.encoding === 'base64' ? { encoding: 'base64' } : {}),
    contentType: attachment.contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    byteLength: finalBuf.length
  };
}

/**
 * Checks if a `.xlsx` Buffer is password-encrypted (OLE2/CFB container) and decrypts it
 * using candidate passwords from Admin Settings (`xlsx_protection_config`).
 * Unencrypted `.xlsx` Buffers pass through unchanged as fallback.
 */
export async function decryptXlsxBufferIfNeeded(buffer, candidatePasswords = []) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  // Fast zero-import check: unencrypted ZIP `.xlsx` files never start with the OLE2 magic header
  if (!hasOle2Header(buf)) {
    return { buffer: buf, wasEncrypted: false };
  }
  const officeCrypto = await getOfficeCrypto();
  if (!officeCrypto.isEncrypted(buf)) {
    return { buffer: buf, wasEncrypted: false };
  }

  const list = Array.isArray(candidatePasswords)
    ? candidatePasswords.map((p) => String(p ?? '')).filter((p) => p.length > 0)
    : (candidatePasswords ? [String(candidatePasswords)] : []);

  const uniquePasswords = Array.from(new Set(list));
  if (uniquePasswords.length === 0) {
    throw new Error(
      'XLSX_PASSWORD_REQUIRED: Received a password-protected .xlsx reply, but no password is configured in Admin Settings.'
    );
  }

  let lastErr = null;
  for (const pwd of uniquePasswords) {
    try {
      const decrypted = await officeCrypto.decrypt(buf, { password: pwd });
      const decBuf = Buffer.isBuffer(decrypted) ? decrypted : Buffer.from(decrypted);
      if (decBuf.length >= 2 && decBuf[0] === 0x50 && decBuf[1] === 0x4b) {
        return { buffer: decBuf, wasEncrypted: true };
      }
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `XLSX_DECRYPT_FAILED: Password-protected .xlsx reply could not be decrypted with the current Admin Settings password.${lastErr?.message ? ` (${lastErr.message})` : ''}`
  );
}
