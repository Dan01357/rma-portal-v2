import officeCrypto from 'officecrypto-tool';
import { supabase } from './supabase.js';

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
  return {
    enabled,
    password: enabled ? password : '',
    rawPassword: password
  };
}

/**
 * Loads the New RMA Alert `.xlsx` password-protection configuration strictly from Supabase `rma_settings`.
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
      return { enabled: false, password: '' };
    }

    return parseXlsxProtectionValue(data.value);
  } catch {
    return { enabled: false, password: '' };
  }
}

/**
 * Encrypts a `.xlsx` Buffer with ECMA-376 password protection when a password is provided.
 * Skips encryption cleanly if password is empty.
 */
export async function encryptXlsxBuffer(buffer, password) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const pwd = String(password ?? '');
  if (!pwd) return buf;
  const encrypted = await officeCrypto.encrypt(buf, { password: pwd });
  return Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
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
