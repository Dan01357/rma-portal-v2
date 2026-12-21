import { supabase } from '../supabaseClient';
import { formatDateTimeYmdHm, formatTestEmailSubject } from '../utils/rmaHelpers';
import {
  getExternalEmailConfigStorageKey,
  parseExternalEmailConfig,
  evaluateExternalSmsFallbackPolicy
} from '../utils/externalEmailPolicy';
import {
  SUPPLIER_DIRECTORY_STORAGE_KEY,
  TEST_SUPPLIER_DIRECTORY_STORAGE_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY,
  parseSupplierDirectoryValue
} from '../utils/supplierDirectoryHelpers';
import {
  TEST_SANDBOX_PHONE_STORAGE_KEY,
  normalizePhMobileNumber,
  buildRmaSmsTemplate
} from '../utils/smsHelpers';

const SETTINGS_KEY = 'customer_rma_invites_store';
const LOCAL_STORAGE_KEY = 'rma_customer_invites_v1';
export const NO_EXPIRY_DB_SENTINEL = '9999-12-31T23:59:59.000Z';

// Session tombstones prevent lagging rma_settings JSON mirror writes from resurrecting
// recently deleted invites or reverting recently revoked invites during concurrent reloads.
const sessionDeletedInviteKeys = new Set();
const sessionRevokedInviteKeys = new Set();

function getLocalInvites() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalInvites(invites) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(invites));
  } catch (e) {
    console.warn('Failed to save invites to localStorage:', e);
  }
}

export function generateInviteToken(isTest = false, streamType = 'customer_inbound') {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let rand = '';
  for (let i = 0; i < 16; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  if (streamType === 'rma_editor') {
    const editPrefix = isTest ? 'inv_test_edit' : 'inv_edit';
    return `${editPrefix}_${Date.now().toString(36)}_${rand}`;
  }
  const prefix = isTest ? 'inv_test' : 'inv';
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isTestInviteToken(inviteOrToken) {
  if (!inviteOrToken) return false;
  if (typeof inviteOrToken === 'string') {
    return inviteOrToken.startsWith('inv_test_');
  }
  return Boolean(inviteOrToken.is_test || String(inviteOrToken.token || '').startsWith('inv_test_'));
}

export function isRmaEditorInvite(inviteOrToken) {
  if (!inviteOrToken) return false;
  if (typeof inviteOrToken === 'string') {
    return /^inv_(?:test_)?edit_/i.test(inviteOrToken);
  }
  const tok = String(inviteOrToken.token || '');
  const ent = String(inviteOrToken.entity_name || '');
  return Boolean(
    inviteOrToken.stream_type === 'rma_editor' ||
    /^inv_(?:test_)?edit_/i.test(tok) ||
    ent.startsWith('[RMA_EDITOR')
  );
}

export function extractRmaNumberFromInvite(inv) {
  if (!inv) return '';
  if (inv.rma_number && String(inv.rma_number).trim()) {
    return String(inv.rma_number).trim();
  }
  const ent = String(inv.entity_name || '');
  const m = ent.match(/^\[RMA_EDITOR:([^|\]]+)(?:\|([^\]]*))?\]/);
  if (m && m[1] && m[1] !== 'ANY') return m[1].trim();
  const br = String(inv.store_branch || '').trim();
  if (/^RMA-(?:TEST-)?\d{4}-/i.test(br)) return br;
  return '';
}

export function getInviteAllowedEmails(inv) {
  if (!inv) return [];
  const emailSet = new Set();
  const pushEmail = (val) => {
    if (!val) return;
    String(val)
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'))
      .forEach((e) => emailSet.add(e));
  };
  pushEmail(inv.authorized_email);
  if (Array.isArray(inv.authorized_emails)) inv.authorized_emails.forEach(pushEmail);
  if (Array.isArray(inv.allowed_emails)) inv.allowed_emails.forEach(pushEmail);
  const ent = String(inv.entity_name || '');
  const m = ent.match(/^\[RMA_EDITOR:[^|\]]*\|([^\]]*)\]/);
  if (m && m[1]) pushEmail(m[1]);
  return Array.from(emailSet);
}

export function isPermanentInvite(inv) {
  if (!inv) return false;
  const exp = inv.expires_at;
  return Boolean(
    inv.no_expiry === true ||
    inv.never_expires === true ||
    String(inv.duration_unit || '').toLowerCase() === 'permanent' ||
    String(exp || '').startsWith('9999-') ||
    (typeof exp === 'string' && new Date(exp).getUTCFullYear() >= 9999)
  );
}

export function maskEmail(email) {
  if (!email || !email.includes('@')) return email || '';
  const [local, domain] = email.split('@');
  if (local.length <= 3) {
    return `${local[0]}***@${domain}`;
  }
  const prefix = local.substring(0, 3);
  const suffix = local.substring(local.length - 2);
  return `${prefix}***${suffix}@${domain}`;
}

export function formatRemainingCountdown(expiresAt, status = 'active', invite = null) {
  if (status === 'revoked') {
    return { text: 'Revoked', isExpired: true, isRevoked: true, isPermanent: false, totalSeconds: 0 };
  }
  if (
    isPermanentInvite(invite) ||
    String(expiresAt || '').startsWith('9999-') ||
    (typeof expiresAt === 'string' && new Date(expiresAt).getUTCFullYear() >= 9999)
  ) {
    return {
      text: 'No Expiry • Revocable by Admin',
      isExpired: false,
      isRevoked: false,
      isPermanent: true,
      totalSeconds: Infinity
    };
  }
  if (!expiresAt) return { text: 'Expired', isExpired: true, isRevoked: false, isPermanent: false, totalSeconds: 0 };
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return { text: 'Expired', isExpired: true, isRevoked: false, isPermanent: false, totalSeconds: 0 };

  const totalSecs = Math.floor(diff / 1000);
  const totalMins = Math.floor(diff / (1000 * 60));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const secs = totalSecs % 60;

  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return { text: `${days}d ${remHours}h ${mins}m remaining`, isExpired: false, isRevoked: false, isPermanent: false, totalSeconds: totalSecs };
  }
  if (hours > 0) {
    return { text: `${hours}h ${mins}m ${secs}s remaining`, isExpired: false, isRevoked: false, isPermanent: false, totalSeconds: totalSecs };
  }
  if (mins > 0) {
    return { text: `${mins}m ${secs}s remaining`, isExpired: false, isRevoked: false, isPermanent: false, totalSeconds: totalSecs };
  }
  return { text: `${secs}s remaining`, isExpired: false, isRevoked: false, isPermanent: false, totalSeconds: totalSecs };
}

/**
 * Cryptographic Google OAuth Identity Verification
 * Validates whether the authenticated Google account matches ANY authorized email on the invite.
 */
export function verifyGoogleIdentity(user, invite) {
  if (!user || !user.email) {
    return { verified: false, error: 'NO_AUTHENTICATED_USER' };
  }
  const allowedEmails = getInviteAllowedEmails(invite);
  if (!invite || allowedEmails.length === 0) {
    return { verified: false, error: 'NO_INVITE_EMAIL' };
  }
  const userEmail = user.email.toLowerCase().trim();

  if (!allowedEmails.includes(userEmail)) {
    return {
      verified: false,
      userEmail: user.email,
      authorizedEmail: allowedEmails.join(', '),
      authorizedEmails: allowedEmails,
      error: 'IDENTITY_MISMATCH'
    };
  }

  return {
    verified: true,
    userEmail: user.email,
    authorizedEmail: userEmail,
    authorizedEmails: allowedEmails
  };
}

export function normalizeEntityName(val) {
  if (!val) return '';
  const clean = String(val).trim();
  const lower = clean.toLowerCase();
  if (
    !clean ||
    clean.startsWith('[RMA_EDITOR') ||
    lower === 'pingcon wholesale client' ||
    lower === 'master supplier partner' ||
    lower === 'unassigned' ||
    lower === 'optional'
  ) {
    return '';
  }
  return clean;
}

export function hydrateInviteRecord(raw) {
  if (!raw) return raw;
  const isEditor = isRmaEditorInvite(raw);
  const rmaNum = extractRmaNumberFromInvite(raw);
  const ent = isEditor ? '' : (normalizeEntityName(raw.store_branch) || normalizeEntityName(raw.entity_name));
  const allowedEmails = getInviteAllowedEmails(raw);
  const permanent = isPermanentInvite(raw);
  return {
    ...raw,
    stream_type: isEditor ? 'rma_editor' : (raw.stream_type || 'customer_inbound'),
    rma_number: rmaNum || raw.rma_number || null,
    authorized_email: allowedEmails[0] || String(raw.authorized_email || '').trim().toLowerCase(),
    authorized_emails: allowedEmails,
    allowed_emails: allowedEmails,
    no_expiry: permanent,
    expires_at: permanent ? null : (raw.expires_at || null),
    duration_display: permanent ? 'No Expiry' : (raw.duration_display || '24 hour(s)'),
    is_test: isTestInviteToken(raw),
    entity_name: isEditor ? (rmaNum ? `RMA ${rmaNum}` : 'RMA Details Editor') : ent,
    store_branch: isEditor ? (rmaNum || '') : ent
  };
}

export const inviteService = {
  verifyGoogleIdentity,
  normalizeEntityName,
  isRmaEditorInvite,
  extractRmaNumberFromInvite,
  getInviteAllowedEmails,
  isPermanentInvite,
  /**
   * Fetch all invites from Supabase (table or fallback settings)
   */
  async getInvites() {
    const mergedMap = new Map();
    const isTombstonedDeleted = (item) =>
      sessionDeletedInviteKeys.has(item?.token) || sessionDeletedInviteKeys.has(item?.id);
    const isMarkedRevoked = (item) =>
      sessionRevokedInviteKeys.has(item?.token) || sessionRevokedInviteKeys.has(item?.id);
    const absorbList = (list) => {
      if (!Array.isArray(list)) return;
      list.forEach((i) => {
        if (!i || !i.token || isTombstonedDeleted(i)) return;
        const hydrated = hydrateInviteRecord(i);
        if (isMarkedRevoked(hydrated)) {
          hydrated.status = 'revoked';
        }
        const prev = mergedMap.get(hydrated.token);
        if (!prev) {
          mergedMap.set(hydrated.token, hydrated);
        } else {
          const unionEmails = Array.from(new Set([...(prev.authorized_emails || []), ...(hydrated.authorized_emails || [])]));
          const permanent = Boolean(prev.no_expiry || hydrated.no_expiry);
          mergedMap.set(hydrated.token, {
            ...prev,
            ...hydrated,
            authorized_email: hydrated.authorized_email || prev.authorized_email,
            authorized_emails: unionEmails,
            allowed_emails: unionEmails,
            no_expiry: permanent,
            expires_at: permanent ? null : (hydrated.expires_at ?? prev.expires_at),
            duration_display: permanent ? 'No Expiry' : (hydrated.duration_display || prev.duration_display),
            status: (hydrated.status === 'revoked' || prev.status === 'revoked' || isMarkedRevoked(hydrated)) ? 'revoked' : hydrated.status
          });
        }
      });
    };

    // Fetch public.rma_invites and bounded universal rma_settings store in parallel to halve latency
    const [tblResult, settingsResult] = await Promise.allSettled([
      supabase.from('rma_invites').select('*').order('created_at', { ascending: false }),
      Promise.race([
        supabase.from('rma_settings').select('value').eq('key', SETTINGS_KEY).maybeSingle(),
        new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 4500))
      ])
    ]);

    if (tblResult.status === 'fulfilled') {
      const { data, error } = tblResult.value || {};
      if (!error && Array.isArray(data)) {
        absorbList(data);
      }
    }

    if (settingsResult.status === 'fulfilled' && !settingsResult.value?.timedOut) {
      const { data, error } = settingsResult.value || {};
      if (!error && data?.value && Array.isArray(data.value)) {
        absorbList(data.value);
      }
    } else if (settingsResult.status === 'rejected') {
      console.warn('Failed to fetch invites from rma_settings:', settingsResult.reason);
    }

    if (mergedMap.size > 0) {
      const combined = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );
      saveLocalInvites(combined);
      return combined;
    }

    return getLocalInvites().filter((i) => !isTombstonedDeleted(i)).map(hydrateInviteRecord);
  },

  /**
   * Create a new Customer, Supplier RTV, or RMA Details Editor Invite with customizable duration
   */
  async createInvite({
    streamType = 'customer_inbound',
    authorizedEmail,
    authorizedEmails = [],
    entityName = '',
    storeBranch = '',
    rmaNumber = '',
    durationValue = 24,
    durationUnit = 'hours',
    durationHours = null,
    noExpiry = false,
    createdBy = 'Staff',
    isTest = false
  }) {
    const emailSet = new Set();
    const absorbEmailInput = (raw) => {
      if (!raw) return;
      String(raw)
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'))
        .forEach((e) => emailSet.add(e));
    };
    absorbEmailInput(authorizedEmail);
    if (Array.isArray(authorizedEmails)) authorizedEmails.forEach(absorbEmailInput);
    const cleanAllowedEmails = Array.from(emailSet);

    if (cleanAllowedEmails.length === 0) {
      throw new Error('Authorized Google Email is required.');
    }

    const cleanStream = streamType === 'rma_editor'
      ? 'rma_editor'
      : (streamType === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound');
    const cleanEmail = cleanAllowedEmails[0];
    const cleanRmaNum = cleanStream === 'rma_editor'
      ? String(rmaNumber || entityName || storeBranch || '').trim()
      : '';
    const cleanEntity = cleanStream === 'rma_editor'
      ? (cleanRmaNum ? `RMA ${cleanRmaNum}` : 'RMA Details Editor')
      : normalizeEntityName(entityName || storeBranch || '');

    // Postgres table public.rma_invites checks stream_type IN ('customer_inbound', 'supplier_outbound')
    // Encode rma_editor metadata & multi-recipient allowlist cleanly inside entity_name without breaking schema constraints.
    const dbStream = cleanStream === 'rma_editor' ? 'customer_inbound' : cleanStream;
    const dbEntityFallback = cleanStream === 'supplier_outbound' ? 'Master Supplier Partner' : 'Pingcon Wholesale Client';
    const editorEmailTag = cleanAllowedEmails.length > 1 ? `|${cleanAllowedEmails.join(',')}` : '';
    const dbEntityValue = cleanStream === 'rma_editor'
      ? (cleanRmaNum ? `[RMA_EDITOR:${cleanRmaNum}${editorEmailTag}]` : `[RMA_EDITOR:ANY${editorEmailTag}]`)
      : (cleanEntity || dbEntityFallback);
    const dbStoreBranch = cleanStream === 'rma_editor' ? (cleanRmaNum || 'RMA Editor') : cleanEntity;

    // Calculate expiration (permanent links use DB sentinel 9999-12-31T23:59:59.000Z in NOT NULL column, hydrated as expires_at: null)
    const unitRaw = String(durationUnit || 'hours').toLowerCase();
    const isPermanent = Boolean(noExpiry || unitRaw === 'permanent');

    let num = Math.max(1, parseInt(durationValue, 10) || 1);
    let unit = unitRaw;
    let dbExpiresAt = '';
    let durationDisplay = '';

    const now = new Date();
    if (isPermanent) {
      num = 0;
      unit = 'permanent';
      dbExpiresAt = NO_EXPIRY_DB_SENTINEL;
      durationDisplay = 'No Expiry';
    } else {
      let durationMs = 24 * 3600 * 1000;
      if (durationHours !== null && durationHours !== undefined) {
        durationMs = Number(durationHours) * 3600 * 1000;
      } else if (unit.startsWith('min')) {
        durationMs = num * 60 * 1000;
      } else if (unit.startsWith('day')) {
        durationMs = num * 24 * 3600 * 1000;
      } else {
        durationMs = num * 3600 * 1000;
      }
      dbExpiresAt = new Date(now.getTime() + durationMs).toISOString();
      const displayUnit = unit.startsWith('min') ? 'min(s)' : unit.startsWith('day') ? 'day(s)' : 'hour(s)';
      durationDisplay = `${num} ${displayUnit}`;
    }

    const cleanIsTest = Boolean(isTest);
    const token = generateInviteToken(cleanIsTest, cleanStream);

    const dbInsertPayload = {
      token,
      stream_type: dbStream,
      authorized_email: cleanEmail,
      entity_name: dbEntityValue,
      store_branch: dbStoreBranch,
      duration_value: num,
      duration_unit: unit,
      duration_display: durationDisplay,
      expires_at: dbExpiresAt,
      created_by: createdBy,
      status: 'active',
      created_at: now.toISOString(),
      updated_at: now.toISOString()
    };

    // 1. Run primary rma_invites insert and bounded rma_settings read in parallel
    let createdRecord = null;
    let existingSettingsList = null;
    try {
      const settingsSelectWithTimeout = Promise.race([
        supabase.from('rma_settings').select('value').eq('key', SETTINGS_KEY).maybeSingle(),
        new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 4000))
      ]);
      const [tblRes, settingsRes] = await Promise.allSettled([
        supabase.from('rma_invites').insert([dbInsertPayload]).select().maybeSingle(),
        settingsSelectWithTimeout
      ]);

      if (tblRes.status === 'fulfilled') {
        const { data, error } = tblRes.value || {};
        if (!error && data) {
          createdRecord = hydrateInviteRecord({
            ...data,
            stream_type: cleanStream,
            rma_number: cleanRmaNum || null,
            authorized_emails: cleanAllowedEmails,
            allowed_emails: cleanAllowedEmails,
            no_expiry: isPermanent,
            is_test: cleanIsTest || isTestInviteToken(data)
          });
        }
      }
      if (settingsRes.status === 'fulfilled' && !settingsRes.value?.timedOut && !settingsRes.value?.error && Array.isArray(settingsRes.value?.data?.value)) {
        existingSettingsList = settingsRes.value.data.value.map(hydrateInviteRecord);
      }
    } catch {
      // Ignore if table does not exist yet
    }

    const newInvite = createdRecord || {
      id: `inv_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      ...dbInsertPayload,
      expires_at: isPermanent ? null : dbExpiresAt,
      no_expiry: isPermanent,
      authorized_emails: cleanAllowedEmails,
      allowed_emails: cleanAllowedEmails,
      stream_type: cleanStream,
      rma_number: cleanRmaNum || null,
      is_test: cleanIsTest,
      entity_name: cleanEntity,
      store_branch: cleanStream === 'rma_editor' ? (cleanRmaNum || '') : cleanEntity
    };

    // 2. Always persist locally & mirror to rma_settings with bounded wait so slow large blobs never stall the UI
    try {
      const baseList = Array.isArray(existingSettingsList) ? existingSettingsList : getLocalInvites();
      const updated = [newInvite, ...baseList.filter(i => i.token !== token)];
      saveLocalInvites(updated);

      if (Array.isArray(existingSettingsList) || !createdRecord) {
        const settingsMirrorWrite = supabase
          .from('rma_settings')
          .upsert({
            key: SETTINGS_KEY,
            value: updated,
            updated_at: new Date().toISOString()
          })
          .then(
            () => { },
            (err) => console.warn('Failed to persist invite to rma_settings:', err?.message || err)
          );

        await Promise.race([
          settingsMirrorWrite,
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
      }
    } catch (e) {
      console.warn('Failed to persist invite to rma_settings:', e);
      const local = [newInvite, ...getLocalInvites().filter(i => i.token !== token)];
      saveLocalInvites(local);
    }

    return newInvite;
  },

  /**
   * Validate token from URL parameter
   */
  async validateInviteToken(token) {
    if (!token) return { valid: false, error: 'NO_TOKEN' };

    const cleanToken = String(token).trim();
    let invite = null;
    let tableQuerySucceeded = false;
    let settingsQuerySucceeded = false;
    let networkErrorDetected = false;

    const isNetworkError = (err) => {
      if (!err) return false;
      const msg = String(err.message || err.details || err || '').toLowerCase();
      return (
        msg.includes('fetch') ||
        msg.includes('network') ||
        msg.includes('connection') ||
        msg.includes('resolved') ||
        msg.includes('load failed') ||
        msg.includes('abort') ||
        !err.code
      );
    };

    // 1. Primary check against canonical public.rma_invites table first (narrow column projection).
    //    Only fall back to reading the full rma_settings JSONB array if the table query fails or
    //    returns no row — prevents reading a large TOASTed JSONB blob on every poll tick.
    const withTimeout = (promise, ms) => Promise.race([
      promise,
      new Promise((resolve) => setTimeout(() => resolve({ data: null, error: { message: 'timeout' } }), ms))
    ]);

    const INVITE_SELECT_COLS = 'id, token, status, expires_at, stream_type, entity_name, store_branch, authorized_email, duration_value, duration_unit, duration_display, created_by, created_at';
    const tblResult = await withTimeout(
      supabase.from('rma_invites').select(INVITE_SELECT_COLS).eq('token', cleanToken).maybeSingle(),
      15000
    ).catch((err) => ({ data: null, error: err }));

    let tblInvite = null;
    if (tblResult && !tblResult.error) {
      tableQuerySucceeded = true;
      if (tblResult.data) {
        tblInvite = hydrateInviteRecord(tblResult.data);
      }
    } else if (isNetworkError(tblResult?.error)) {
      networkErrorDetected = true;
    }

    let settingsInvite = null;
    if (!tblInvite) {
      const settingsResult = await withTimeout(
        supabase.from('rma_settings').select('value').eq('key', SETTINGS_KEY).maybeSingle(),
        12000
      ).catch((err) => ({ data: null, error: err }));

      if (settingsResult && !settingsResult.error) {
        settingsQuerySucceeded = true;
        if (Array.isArray(settingsResult.data?.value)) {
          const found = settingsResult.data.value.find(i => i.token === cleanToken);
          if (found) {
            settingsInvite = hydrateInviteRecord(found);
          }
        }
      } else if (isNetworkError(settingsResult?.error)) {
        networkErrorDetected = true;
      }
    }

    if (tblInvite || settingsInvite) {
      invite = {
        ...(tblInvite || {}),
        ...(settingsInvite || {}),
        token: cleanToken
      };
      if (tblInvite?.status === 'revoked' || settingsInvite?.status === 'revoked') {
        invite.status = 'revoked';
      }
      invite = hydrateInviteRecord(invite);
    }

    // Cache validated invite locally so transient network blips do not kick active users out
    if (invite) {
      try {
        const local = getLocalInvites();
        const updated = [invite, ...local.filter(i => i.token !== cleanToken)];
        saveLocalInvites(updated.slice(0, 100));
      } catch { }
    }

    // 3. If neither database check found the invite, check if it was a transient network failure
    if (!invite) {
      // If the canonical rma_invites SQL table query succeeded cleanly with no record, treat mirror timeout as confirmed missing
      const dbConfirmedMissing = tableQuerySucceeded || settingsQuerySucceeded;
      if (!dbConfirmedMissing && networkErrorDetected) {
        const cached = getLocalInvites().find(i => i.token === cleanToken);
        if (cached) {
          if (cached.status === 'revoked') {
            return { valid: false, invite: cached, error: 'REVOKED' };
          }
          if (!isPermanentInvite(cached) && Date.now() > new Date(cached.expires_at).getTime()) {
            return { valid: false, invite: cached, error: 'EXPIRED' };
          }
          return { valid: true, invite: cached, transient: true };
        }
        return { valid: false, error: 'NETWORK_ERROR', transient: true };
      }

      return { valid: false, error: 'NOT_FOUND' };
    }

    if (invite.status === 'revoked') {
      return { valid: false, invite, error: 'REVOKED' };
    }

    if (!isPermanentInvite(invite)) {
      const expTime = new Date(invite.expires_at).getTime();
      if (!Number.isFinite(expTime) || Date.now() > expTime) {
        return { valid: false, invite, error: 'EXPIRED' };
      }
    }

    return { valid: true, invite };
  },

  /**
   * Revoke an invite link
   */
  async revokeInvite(tokenOrId) {
    if (!tokenOrId) return false;
    sessionRevokedInviteKeys.add(tokenOrId);

    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(tokenOrId).trim());
    let updateQuery = supabase.from('rma_invites').update({ status: 'revoked', updated_at: new Date().toISOString() });
    updateQuery = isUUID ? updateQuery.eq('id', tokenOrId) : updateQuery.eq('token', tokenOrId);

    // 1. Update table and fetch bounded settings mirror in parallel
    let existingSettingsList = null;
    const [tblUpdate, settingsRes] = await Promise.allSettled([
      updateQuery,
      Promise.race([
        supabase.from('rma_settings').select('value').eq('key', SETTINGS_KEY).maybeSingle(),
        new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 4000))
      ])
    ]);
    if (tblUpdate.status === 'rejected') {
      console.warn('Failed to update revoked invite in rma_invites:', tblUpdate.reason);
    }
    if (settingsRes.status === 'fulfilled' && !settingsRes.value?.timedOut && !settingsRes.value?.error && Array.isArray(settingsRes.value?.data?.value)) {
      existingSettingsList = settingsRes.value.data.value.map(hydrateInviteRecord);
    }

    // 2. Persist updated status locally & mirror to rma_settings with bounded wait
    try {
      const baseList = Array.isArray(existingSettingsList) ? existingSettingsList : getLocalInvites();
      const updated = baseList.map(inv => {
        if (inv.token === tokenOrId || inv.id === tokenOrId) {
          return { ...inv, status: 'revoked' };
        }
        return inv;
      });
      saveLocalInvites(updated);

      if (Array.isArray(existingSettingsList) || tblUpdate.status === 'rejected') {
        const mirrorUpsert = supabase
          .from('rma_settings')
          .upsert({
            key: SETTINGS_KEY,
            value: updated,
            updated_at: new Date().toISOString()
          })
          .then(() => { }, (err) => console.warn('Failed to update revoked invite in rma_settings:', err?.message || err));
        await Promise.race([
          mirrorUpsert,
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
      }
    } catch (e) {
      console.warn('Failed to update revoked invite in rma_settings:', e);
    }

    // 3. Clear local storage gate session if it matches revoked invite
    try {
      const rawSession = localStorage.getItem('rma_portal_gate_session');
      if (rawSession) {
        const sess = JSON.parse(rawSession);
        if (sess?.token === tokenOrId || sess?.id === tokenOrId) {
          localStorage.removeItem('rma_portal_gate_session');
        }
      }
    } catch { }

    return true;
  },

  /**
   * Delete an invite record directly
   */
  async deleteInvite(tokenOrId) {
    if (!tokenOrId) return false;
    sessionDeletedInviteKeys.add(tokenOrId);

    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(tokenOrId).trim());
    let tblDeleteQuery = supabase.from('rma_invites').delete();
    tblDeleteQuery = isUUID ? tblDeleteQuery.eq('id', tokenOrId) : tblDeleteQuery.eq('token', tokenOrId);

    let tableDeleted = false;
    let existingSettingsList = null;

    // 1. Delete from rma_invites table and read bounded rma_settings mirror in parallel
    try {
      const [tblDelRes, settingsRes] = await Promise.allSettled([
        tblDeleteQuery,
        Promise.race([
          supabase.from('rma_settings').select('value').eq('key', SETTINGS_KEY).maybeSingle(),
          new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 4000))
        ])
      ]);
      if (tblDelRes.status === 'fulfilled' && !tblDelRes.value?.error) {
        tableDeleted = true;
      }
      if (settingsRes.status === 'fulfilled' && !settingsRes.value?.timedOut && !settingsRes.value?.error && Array.isArray(settingsRes.value?.data?.value)) {
        existingSettingsList = settingsRes.value.data.value;
      }
    } catch (e) {
      console.warn('Failed to delete from rma_invites table:', e);
    }

    // 2. Delete from localStorage & bounded rma_settings mirror
    try {
      const baseList = Array.isArray(existingSettingsList) ? existingSettingsList : getLocalInvites();
      const updated = baseList.filter(inv => inv.token !== tokenOrId && inv.id !== tokenOrId && !sessionDeletedInviteKeys.has(inv.token) && !sessionDeletedInviteKeys.has(inv.id));
      saveLocalInvites(updated);

      if (Array.isArray(existingSettingsList) || !tableDeleted) {
        const settingsMirrorWrite = supabase
          .from('rma_settings')
          .upsert({
            key: SETTINGS_KEY,
            value: updated,
            updated_at: new Date().toISOString()
          })
          .then(
            () => { },
            (err) => console.warn('Failed to delete invite from rma_settings:', err?.message || err)
          );

        await Promise.race([
          settingsMirrorWrite,
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
      }
    } catch (e) {
      console.warn('Failed to delete invite from rma_settings:', e);
      const local = getLocalInvites().filter(inv => inv.token !== tokenOrId && inv.id !== tokenOrId);
      saveLocalInvites(local);
    }

    // 3. Clear local storage gate session if it matches deleted invite
    try {
      const rawSession = localStorage.getItem('rma_portal_gate_session');
      if (rawSession) {
        const sess = JSON.parse(rawSession);
        if (sess?.token === tokenOrId || sess?.id === tokenOrId) {
          localStorage.removeItem('rma_portal_gate_session');
        }
      }
    } catch { }

    return true;
  },

  /**
   * Send invite email via /api/send-email
   */
  async sendInviteEmail(invite, extraRecipients = null) {
    if (!invite?.authorized_email || !invite?.token) {
      throw new Error('Valid invite with customer email and token is required.');
    }

    const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://rma.pingconmarketing.com';
    const isTestInv = isTestInviteToken(invite);
    const isEditor = isRmaEditorInvite(invite);
    const rmaTarget = extractRmaNumberFromInvite(invite);
    const inviteUrl = `${baseUrl}/intake?token=${encodeURIComponent(invite.token)}${isEditor && rmaTarget ? `&editRma=${encodeURIComponent(rmaTarget)}` : ''}${isTestInv ? '&mode=test' : ''}`;
    const isSupplierRtv = invite.stream_type === 'supplier_outbound';
    const entityLabel = isEditor
      ? (rmaTarget ? `RMA ${rmaTarget}` : 'Scoped RMA Record')
      : (invite.entity_name || invite.store_branch || (isSupplierRtv ? 'Vendor Partner' : 'Store Partner'));
    const allowedList = getInviteAllowedEmails(invite);
    const primaryEmail = allowedList[0] || invite.authorized_email;

    // Optional extra TO/CC configured under "invite_email" profile (strictly isolated by Live vs Test Mode)
    let profileExtras = [];
    let hasExplicitTestProfile = false;
    try {
      let profile = extraRecipients;
      if (!profile && typeof window !== 'undefined') {
        const storageKey = isTestInv ? 'rma_portal_test_email_recipients_by_type' : 'rma_portal_email_recipients_by_type';
        const rawMap = localStorage.getItem(storageKey);
        if (rawMap) {
          const parsedMap = JSON.parse(rawMap);
          profile = parsedMap?.invite_email || null;
        }
      }
      if (profile && typeof profile === 'object') {
        const rawList = [
          ...(Array.isArray(profile.toList) ? profile.toList : []),
          ...(Array.isArray(profile.ccList) ? profile.ccList : [])
        ];
        profileExtras = rawList
          .map((e) => String(e || '').trim().toLowerCase())
          .filter((e) => e.includes('@') && !e.endsWith('.test'));
        if (profileExtras.length > 0) hasExplicitTestProfile = true;
      }
    } catch { }

    const ccEmails = Array.from(new Set([
      ...allowedList.slice(1),
      ...profileExtras
    ])).filter((e) => e.toLowerCase() !== String(primaryEmail || '').trim().toLowerCase());
    const recipientsText = allowedList.join(', ');
    const permanent = isPermanentInvite(invite);
    const expDateStr = permanent
      ? 'No Expiry (Revocable anytime by Admin)'
      : `${formatDateTimeYmdHm(invite.expires_at)} (YYYY-MM-DD HH:mm)`;

    const rawSubject = isEditor
      ? `[Authorized RMA Editor Access] Edit RMA Details & Documents (${entityLabel})`
      : isSupplierRtv
        ? `[Authorized Supplier RTV Access] Pingcon Return to Vendor Portal Link (${entityLabel})`
        : `[Authorized Access] Your Pingcon RMA Return Portal Link (${entityLabel})`;
    const subject = formatTestEmailSubject(rawSubject, isTestInv);

    const headerGrad = isEditor
      ? 'linear-gradient(135deg, #312e81, #4f46e5)'
      : isSupplierRtv
        ? 'linear-gradient(135deg, #581c87, #7e22ce)'
        : 'linear-gradient(135deg, #1e3a8a, #2563eb)';
    const accentHex = isEditor ? '#4f46e5' : isSupplierRtv ? '#7e22ce' : '#2563eb';
    const ctaShadow = isEditor ? 'rgba(79,70,229,0.3)' : isSupplierRtv ? 'rgba(126,34,206,0.3)' : 'rgba(37,99,235,0.3)';

    const html = `
      <!DOCTYPE html>
      <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px; margin: 0; color: #1e293b;">
        <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
          <div style="background: ${headerGrad}; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">
              ${isEditor ? 'Pingcon RMA Details & Documents Editor' : isSupplierRtv ? 'Pingcon Supplier RTV Operations' : 'Pingcon RMA Operations'}
            </h1>
            <p style="margin: 4px 0 0 0; font-size: 12px; opacity: 0.9;">
              ${isEditor ? 'Scoped RMA Record Correction & Document Link' : isSupplierRtv ? 'Secure Return to Vendor Authorization Portal' : 'Secure Return Merchandise Authorization Portal'}
            </p>
          </div>
          <div style="padding: 24px;">
            <p style="font-size: 14px; margin-top: 0;">Hello <strong>${recipientsText}</strong>,</p>
            <p style="font-size: 13px; line-height: 1.6; color: #475569;">
              You have been granted official authorization to ${isEditor
        ? `edit product details, pricing, expiry dates, and commercial documents (SI / DR / PO) for <strong>${entityLabel}</strong>`
        : isSupplierRtv
          ? `process return claims / RTV for <strong>${entityLabel}</strong>`
          : `submit returns for <strong>${entityLabel}</strong>`
      }.
            </p>
            <div style="background: #f1f5f9; border-radius: 12px; padding: 16px; margin: 20px 0; border: 1px solid #cbd5e1;">
              <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Security Notice</div>
              <div style="font-size: 12px; margin-top: 4px; color: #1e293b; line-height: 1.5;">
                🔒 This link is cryptographically locked to ${allowedList.length > 1 ? 'these authorized Google Accounts' : 'your Google Account'} (<strong>${recipientsText}</strong>). Forwarding to unauthorized users is strictly prohibited.
              </div>
              <div style="font-size: 11px; color: #64748b; margin-top: 8px;">
                ⏱️ Link Validity: <strong>${permanent ? 'No Expiry • Revocable by Admin' : (invite.duration_display || '24 hours')}</strong> (${permanent ? 'Permanent until revoked' : `Expires: ${expDateStr}`})
              </div>
            </div>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${inviteUrl}" style="background: ${accentHex}; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-weight: 800; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px ${ctaShadow};">
                ${isEditor ? '✏️ Edit RMA Details &amp; Documents' : `Access ${isSupplierRtv ? 'Supplier RTV Portal' : 'Return Portal'}`} &rarr;
              </a>
            </div>
            <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-bottom: 0;">
              Or copy this direct link into your browser:<br>
              <a href="${inviteUrl}" style="color: ${accentHex}; word-break: break-all;">${inviteUrl}</a>
            </p>
          </div>
          <div style="background: #f8fafc; padding: 16px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #94a3b8;">
            Pingcon Marketing Operations • Automated Identity Gatekeeper
          </div>
        </div>
      </body>
      </html>
    `;

    let dispatchTo = primaryEmail;
    let dispatchCc = ccEmails;
    let explicitTestRecipients = false;
    if (isTestInv) {
      let testGlobal = null;
      try {
        if (typeof window !== 'undefined') {
          const rawGlobal = localStorage.getItem('rma_portal_test_email_recipients');
          if (rawGlobal) testGlobal = JSON.parse(rawGlobal);
        }
      } catch {}
      const testToList = [
        ...(Array.isArray(extraRecipients?.toList) ? extraRecipients.toList : []),
        ...(Array.isArray(testGlobal?.toList) ? testGlobal.toList : [])
      ]
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => e.includes('@') && !e.endsWith('.test'));
      const testGlobalCc = (Array.isArray(testGlobal?.baseCcList) ? testGlobal.baseCcList : [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => e.includes('@') && !e.endsWith('.test'));
      if (testToList.length > 0 || hasExplicitTestProfile) {
        explicitTestRecipients = testToList.length > 0;
        if (testToList.length > 0) {
          dispatchTo = Array.from(new Set(testToList)).join(', ');
        }
        const toSet = new Set(testToList);
        dispatchCc = Array.from(new Set([...testGlobalCc, ...profileExtras])).filter((e) => !toSet.has(e));
      } else {
        dispatchCc = [];
      }
    }

    const res = await fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: dispatchTo,
        ...(dispatchCc.length > 0 ? { cc: dispatchCc } : {}),
        subject,
        html,
        isTestMode: isTestInv,
        isTestModeExplicitRecipients: explicitTestRecipients,
        ...(isTestInv ? {
          liveRecipientsPreview: {
            toList: [primaryEmail].filter(Boolean),
            ccList: ccEmails
          }
        } : {}),
        emailType: 'invite_email',
        externalRecipientContext: {
          partyType: isEditor ? 'internal' : (isSupplierRtv ? 'supplier' : 'customer'),
          partyName: entityLabel,
          externalTo: isEditor ? [] : [primaryEmail].filter(Boolean),
          externalCc: isEditor ? [] : ccEmails
        },
        text: `Pingcon RMA Portal Link: ${inviteUrl}\n\nAuthorized for: ${recipientsText}\nValidity: ${expDateStr}\n\nThis link is locked to authorized Google account(s). Forwarding to unauthorized users is prohibited.`
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed to send invite email (${res.status}): ${errText}`);
    }
    const emailResData = await res.json().catch(() => null);
    if (emailResData && emailResData.success === false) {
      throw new Error(emailResData.error || emailResData.message || 'Invite email delivery failed.');
    }

    // Unified SMS fallback evaluation for supplier_invite / customer_invite (non-editor).
    // Standard Google OAuth invites always carry authorized_email -> Rule 1 skips SMS (0 credits).
    if (!isEditor && typeof window !== 'undefined') {
      try {
        const partyType = isSupplierRtv ? 'supplier' : 'customer';
        const inviteTypeKey = isSupplierRtv ? 'supplier_invite' : 'customer_invite';
        const extCfg = parseExternalEmailConfig(localStorage.getItem(getExternalEmailConfigStorageKey(isTestInv)));
        const supDir = parseSupplierDirectoryValue(
          localStorage.getItem(isTestInv ? TEST_SUPPLIER_DIRECTORY_STORAGE_KEY : SUPPLIER_DIRECTORY_STORAGE_KEY)
        );
        const custDir = parseSupplierDirectoryValue(
          localStorage.getItem(isTestInv ? TEST_CUSTOMER_DIRECTORY_STORAGE_KEY : CUSTOMER_DIRECTORY_STORAGE_KEY)
        );
        const invitePhone = normalizePhMobileNumber(invite?.contact_phone || invite?.contactPhone || '');
        const policy = evaluateExternalSmsFallbackPolicy({
          partyType,
          partyName: entityLabel,
          emailType: inviteTypeKey,
          externalEmails: [primaryEmail, ...ccEmails].filter(Boolean),
          phoneNumber: invitePhone,
          globalConfig: extCfg,
          supplierDirectory: supDir,
          customerDirectory: custDir
        });
        if (policy.allowed) {
          const sandboxPhone = isTestInv
            ? normalizePhMobileNumber(localStorage.getItem(TEST_SANDBOX_PHONE_STORAGE_KEY) || '')
            : '';
          const smsMsg = buildRmaSmsTemplate(
            inviteTypeKey,
            { partyName: entityLabel, inviteUrl },
            { isTestMode: isTestInv }
          );
          await fetch('/api/send-email?action=send-sms', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'send-sms',
              to: policy.normalizedPhone,
              message: smsMsg,
              isTestMode: isTestInv,
              sandboxPhone,
              partyType,
              partyName: entityLabel,
              emailType: inviteTypeKey,
              externalEmails: []
            })
          }).catch(() => {});
        }
      } catch {}
    }

    return true;
  }
};

