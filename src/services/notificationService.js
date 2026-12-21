/**
 * AUTOMATED RMA RETURN NOTIFICATION SERVICE
 * 
 * Senders & Recipients Routing:
 * 1. Pingcon / Bonita Products:
 *    - Sender: finance@pingconmarketing.com
 *    - TO: azgodev@gmail.com
 *    - CC: [Customer AE Company Email, mgan@pingconmarketing.com, marketing@pingconmarketing.com, azgan@pingconmarketing.com, jaezelle.benito@pingconmarketing.com]
 * 
 * 2. A2Z2GO / Keysys Products:
 *    - Sender: finance2@a2z2go.net
 *    - TO: azgodev@gmail.com
 *    - CC: [Customer AE Company Email, mgan@pingconmarketing.com, marketing@a2z2go.net, azgan@a2z2go.net, jaezelle.benito@pingconmarketing.com]
 */
import { supabase } from '../supabaseClient';
import { authService } from './authService';
import { inviteService } from './inviteService';
import { supplierDirectoryService } from './supplierDirectoryService';
import {
  mergeAndDeduplicateRecipients,
  normalizeCustomerDirectoryKey
} from '../utils/customerDirectoryHelpers';
import {
  TEST_SANDBOX_PHONE_SETTINGS_KEY,
  TEST_SANDBOX_PHONE_STORAGE_KEY,
  normalizePhMobileNumber,
  buildRmaSmsTemplate
} from '../utils/smsHelpers';
import {
  DEFAULT_SANDBOX_EMAIL,
  DEFAULT_FOLLOWUP_CONFIG,
  DEFAULT_MATRIX_SEND_TIME_PHT,
  normalizeSandboxEmail,
  normalizeTestStepIntervalSeconds,
  normalizeTimeHhmm,
  computeFourStepWorkflow,
  renderWorkflowStepsHtml,
  renderIncidentEmailShell,
  renderIncidentWorkflowBulletsHtml,
  buildCaseClosedThankYouEmailContent,
  resolvePrimaryProductName,
  formatMonthDayYear,
  formatMonthDayYearHm,
  resolveReportPartyAndEmails
} from '../utils/followUpWorkflow';
import {
  isTestRecord,
  formatDateYmd,
  formatDateTimeYmdHm,
  formatTestEmailSubject,
  getRealPhotos,
  collectIntakePhotosFromReports,
  getConsolidatedPickupItems,
  formatPeso,
  cleanExplanationText,
  normalizePhotoUrlArray,
  getGpsAddressDisplay,
  getGpsMapUrl,
  isRealSupplierName
} from '../utils/rmaHelpers';
import {
  SUPPLIER_DIRECTORY_STORAGE_KEY,
  TEST_SUPPLIER_DIRECTORY_STORAGE_KEY,
  CUSTOMER_DIRECTORY_STORAGE_KEY,
  TEST_CUSTOMER_DIRECTORY_STORAGE_KEY,
  parseSupplierDirectoryValue,
  normalizeSupplierDirectoryKey
} from '../utils/supplierDirectoryHelpers';
import { generatePickupFormPdfAttachments } from '../utils/pickupFormPdf';
import { getSignatorySettings } from '../utils/signatorySettings';
import { buildRmaAlertXlsxAttachment } from '../utils/rmaAlertXlsx';
import {
  getReceivingDeliveredAt,
  getReceivingLookupMeta,
  formatReceivingDeliveredDateYmd
} from '../utils/receivingLookupHelpers';
import {
  EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
  TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
  getExternalEmailConfigSettingsKey,
  getExternalEmailConfigStorageKey,
  parseExternalEmailConfig,
  evaluateExternalSmsFallbackPolicy
} from '../utils/externalEmailPolicy';
import {
  WEEKLY_SUPPLIER_REPORT_CONFIG_KEY,
  TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY,
  getWeeklySupplierReportConfigSettingsKey,
  getWeeklySupplierReportConfigStorageKey,
  parseWeeklySupplierReportConfig
} from '../utils/weeklySupplierReport';
import {
  fetchWithTimeout,
  withTimeout,
  isTransientNetworkError,
  retryWithBackoff
} from '../utils/networkRetry';

const splitEmailList = (raw) => {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const seen = new Set();
  for (const entry of arr) {
    const clean = String(entry || '').trim().toLowerCase();
    if (clean && clean.includes('@') && clean.includes('.') && !clean.endsWith('.test')) {
      seen.add(clean);
    }
  }
  return Array.from(seen);
};

// Preserves synthetic/fake test emails (e.g. .local, .test, .example) for Test Mode audit previews;
// api/send-email.js strips unroutable domains before SMTP delivery while showing them in the Test Isolation Audit banner.
const splitEmailListPreserveSynthetic = (raw) => {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/);
  const seen = new Set();
  for (const entry of arr) {
    const clean = String(entry || '').trim().toLowerCase();
    if (clean && clean.includes('@') && clean.includes('.')) {
      seen.add(clean);
    }
  }
  return Array.from(seen);
};

export const EMAIL_PROFILE_TYPES = [
  { id: 'new_rma', label: 'New RMA Return Report Alert', badge: 'Intake', description: 'Dispatched immediately when any new Customer or Supplier RMA report is filed.' },
  { id: 'pickup_debit_claim', label: 'Driver Pickup — Debit Claim', badge: 'Pickup + PDF', description: 'Vendor pickup verification with signed Debit Claim PDF attachment & photos.' },
  { id: 'pickup_replacement', label: 'Driver Pickup — Replacement', badge: 'Pickup + PDF', description: 'Vendor exchange verification with signed Replacement Form PDF & photos.' },
  { id: 'rma_scrapped', label: 'RMA Scrapped / Disposed', badge: 'Lifecycle', description: 'Triggered when an item is marked Scrapped / Disposed (with Re-Order YES/NO).' },
  { id: 'rma_restocked', label: 'RMA Restocked to Good Stock', badge: 'Lifecycle', description: 'Triggered when an item is returned undamaged to Good Stock Shelf.' },
  { id: 'rma_auto_disposed', label: '10-Day SLA Auto-Disposed (>10 Days)', badge: '10-Day SLA', description: 'Dispatched when an unclaimed Supplier RTV expires after 10 days and is automatically disposed. Internal-only by default; external supplier delivery is controlled in External Email Delivery Controls.' },
  { id: 'daily_matrix_auto', label: 'Auto Daily PHT Overall Matrix', badge: 'Cron (.xlsx)', description: 'Scheduled daily Asia/Manila (.xlsx) report recipients, window & HH:mm time (default 1:00 PM PHT).' },
  { id: 'manual_matrix', label: 'Manual Overall Matrix Email', badge: 'Manual (.xlsx)', description: 'On-demand Overall/Hub Matrix (.xlsx) email dispatch recipients.' },
  { id: 'supplier_followup', label: 'Step 2 — 10-Day Pickup Window Extra CCs', badge: '10-Day SLA', description: 'Optional internal CCs added on the one-time Step 2 pickup window notice (sent once on Day 0 / same day submitted, default 1:00 PM PHT).' },
  { id: 'weekly_supplier_report', label: 'Weekly Consolidated Supplier RMA Report Extra CCs', badge: 'Weekly (.xlsx)', description: 'Internal TO/CC recipients copied on the scheduled Weekly Consolidated Supplier RMA Report (default Tuesday 1:00 PM PHT).' },
  { id: 'product_update', label: 'Catalog Product Update', badge: 'Catalog', description: 'Dispatched when verified catalog product details or pricing are updated.' },
  { id: 'invite_email', label: 'Portal / RMA Editor Invite Extra CCs', badge: 'Invites', description: 'Optional extra recipients CC’d automatically on generated portal/editor invites.' },
  { id: 'ledger_supplier_debit_claims', label: 'Supplier Debit Claims Report (.xlsx)', badge: 'Ledger (.xlsx)', description: 'Recipients for manual & scheduled Supplier Debit Claims Excel reports (defaults to New RMA Alert recipients).' },
  { id: 'ledger_supplier_replacements', label: 'Supplier Replacements Report (.xlsx)', badge: 'Ledger (.xlsx)', description: 'Recipients for manual & scheduled Supplier Replacements Excel reports (defaults to New RMA Alert recipients).' },
  { id: 'ledger_customer_credit_memos', label: 'Customer Credit Memos Report (.xlsx)', badge: 'Ledger (.xlsx)', description: 'Recipients for manual & scheduled Customer Credit Memos Excel reports (defaults to New RMA Alert recipients).' },
  { id: 'ledger_customer_replacements', label: 'Customer Replacements Report (.xlsx)', badge: 'Ledger (.xlsx)', description: 'Recipients for manual & scheduled Customer Replacements Excel reports (defaults to New RMA Alert recipients).' }
];

export const LEDGER_EMAIL_PROFILE_IDS = new Set([
  'ledger_supplier_debit_claims',
  'ledger_supplier_replacements',
  'ledger_customer_credit_memos',
  'ledger_customer_replacements'
]);

export const DEFAULT_LEDGER_REPORT_SCHEDULES = {
  supplier_debit_claims: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' },
  supplier_replacements: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' },
  customer_credit_memos: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' },
  customer_replacements: { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' }
};

const LEDGER_SCHEDULES_STORAGE_KEY = 'rma_portal_ledger_reports_schedule_config';

const EMAIL_PROFILES_STORAGE_KEY = 'rma_portal_email_recipients_by_type';
const TEST_EMAIL_PROFILES_STORAGE_KEY = 'rma_portal_test_email_recipients_by_type';
const MATRIX_CONFIG_STORAGE_KEY = 'rma_portal_daily_matrix_config';
const FOLLOWUP_CONFIG_STORAGE_KEY = 'rma_portal_daily_followup_config';
const SANDBOX_EMAIL_STORAGE_KEY = 'rma_portal_test_sandbox_email';
const XLSX_PROTECTION_STORAGE_KEY = 'rma_portal_xlsx_protection_config';
const SECOND_PARTY_COUNTS_STORAGE_KEY = 'rma_portal_second_party_audit_counts';
const DEFAULT_MATRIX_START_DATE = '2026-10-01';
const EMAIL_RECIPIENTS_STORAGE_KEY = 'rma_portal_email_recipients';
const TEST_EMAIL_RECIPIENTS_STORAGE_KEY = 'rma_portal_test_email_recipients';

const escapeEmailHtml = (val) => String(val ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const DEFAULT_RECIPIENTS = {
  toEmail: 'azgodev@gmail.com',
  toList: ['azgodev@gmail.com'],
  baseCcList: [
    'mgan@pingconmarketing.com',
    'marketing@pingconmarketing.com',
    'azgan@pingconmarketing.com',
    'jaezelle.benito@pingconmarketing.com'
  ]
};

function resolveEmailProfileKey(emailType) {
  const key = String(emailType || '').trim();
  if (key === 'scrapped') return 'rma_scrapped';
  if (key === 'restocked') return 'rma_restocked';
  if (key === 'auto_disposed' || key === 'auto_dispose') return 'rma_auto_disposed';
  return key || 'new_rma';
}

function getDefaultMatrixDates(rollingDays = 14) {
  const end = formatDateYmd(new Date()) || new Date().toISOString().slice(0, 10);
  if (!rollingDays) {
    return {
      startDate: DEFAULT_MATRIX_START_DATE,
      endDate: end
    };
  }
  const days = Math.max(1, Math.min(365, parseInt(rollingDays, 10) || 14));
  const [y, m, d] = end.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() - (days - 1));
  return {
    startDate: utc.toISOString().slice(0, 10),
    endDate: end
  };
}

export const SETTINGS_SYNC_EVENT = 'rma-settings-changed';

function broadcastSettingsSync(payload = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SETTINGS_SYNC_EVENT, { detail: payload }));
  window.dispatchEvent(new Event('storage'));
  try {
    if (window.BroadcastChannel) {
      const ch = new BroadcastChannel('rma_portal_sync_bus');
      ch.postMessage({ type: 'email-settings-updated', ...payload });
    }
  } catch {}
}

const MAX_REMOTE_IMAGE_ATTACHMENTS = 15;

const PICKUP_PHOTO_CATEGORY_SLOTS = [
  { keys: ['driver_license_front', 'id_license'], label: 'Driver Valid Gov’t / Legal ID — FRONT' },
  { keys: ['driver_license_back'], label: 'Driver Valid Gov’t / Legal ID — BACK' },
  { keys: ['truck_plate'], label: 'Delivery Truck Plate Number' },
  { keys: ['driver_handover', 'driver_face'], label: 'Driver / Co-Worker Photo' },
  { keys: ['pickup_items', 'loaded_items', 'signed_form'], label: 'Damaged Item(s) Picked Up' }
];

function collectUniqueExplanations(effectiveReports = [], itemsTable = []) {
  const seen = new Set();
  const pushClean = (raw) => {
    const cleaned = cleanExplanationText(raw);
    if (cleaned) seen.add(cleaned);
  };
  (effectiveReports || []).forEach((r) => {
    pushClean(r?.explanation);
    pushClean(r?.ai_document_metadata?.explanation);
  });
  (itemsTable || []).forEach((it) => {
    const cleaned = cleanExplanationText(it?.explanation);
    if (cleaned) {
      cleaned.split(/\s*\|\s*/).forEach(pushClean);
    }
  });
  return Array.from(seen).join(' | ') || 'No explanation provided';
}

function collectPickupPhotoGroupsFromReports(effectiveReports = []) {
  const groupMap = new Map();
  PICKUP_PHOTO_CATEGORY_SLOTS.forEach((slot) => {
    groupMap.set(slot.label, { key: slot.keys[0], label: slot.label, urls: [], urlSet: new Set() });
  });

  (effectiveReports || []).forEach((r) => {
    const pObj = r?.ai_document_metadata?.supplier_pickup?.photos;
    if (!pObj || typeof pObj !== 'object') return;
    PICKUP_PHOTO_CATEGORY_SLOTS.forEach((slot) => {
      const grp = groupMap.get(slot.label);
      slot.keys.forEach((k) => {
        normalizePhotoUrlArray(pObj[k]).forEach((url) => {
          if (!grp.urlSet.has(url)) {
            grp.urlSet.add(url);
            grp.urls.push(url);
          }
        });
      });
    });
  });

  return Array.from(groupMap.values())
    .filter((g) => g.urls.length > 0)
    .map(({ key, label, urls }) => ({ key, label, urls }));
}

function normalizePickupPhotoGroupsInput(pickupPhotoGroups = [], pickupPhotoEntries = []) {
  const map = new Map();
  const addUrl = (label, url) => {
    const cleanLabel = String(label || 'Pickup Verification Photo').trim();
    if (!map.has(cleanLabel)) {
      map.set(cleanLabel, { label: cleanLabel, urls: [], urlSet: new Set() });
    }
    const grp = map.get(cleanLabel);
    if (!grp.urlSet.has(url)) {
      grp.urlSet.add(url);
      grp.urls.push(url);
    }
  };

  if (Array.isArray(pickupPhotoGroups) && pickupPhotoGroups.length > 0) {
    pickupPhotoGroups.forEach((g) => {
      normalizePhotoUrlArray(g?.urls ?? g?.url).forEach((u) => addUrl(g?.label, u));
    });
  } else if (Array.isArray(pickupPhotoEntries) && pickupPhotoEntries.length > 0) {
    pickupPhotoEntries.forEach((e) => {
      normalizePhotoUrlArray(e?.urls ?? e?.url).forEach((u) => addUrl(e?.label, u));
    });
  }

  return Array.from(map.values()).map(({ label, urls }) => ({ label, urls }));
}

export const notificationService = {
  /**
   * Shared resilient POST helper for /api/send-email.
   * Guarantees timeout protection, transient retry, and strict `success === true` normalization
   * (never returns false-positive success on HTTP 200 `{ success: false }` or HTTP 4xx/5xx JSON errors).
   */
  async _postSendEmail(payloadObj, { label = 'Email dispatch', disableRetry = false } = {}) {
    const bodyJson = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj);
    const maxAttempts = disableRetry ? 1 : 3;
    try {
      return await retryWithBackoff(
        async () => {
          const res = await fetchWithTimeout(
            '/api/send-email',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: bodyJson
            },
            25000,
            label
          );

          if (!res.ok) {
            const errorText = await res.text().catch(() => '');
            const httpErr = new Error(errorText || `HTTP ${res.status}`);
            httpErr.status = res.status;
            if (isTransientNetworkError(httpErr, res.status)) {
              throw httpErr;
            }
            return {
              success: false,
              status: res.status,
              error: errorText || `HTTP ${res.status}`
            };
          }

          const result = await res.json().catch(() => null);
          const isOk = Boolean(result && result.success === true);
          if (!isOk && isTransientNetworkError({ message: result?.error || result?.message })) {
            const transientErr = new Error(result?.error || result?.message || 'Transient SMTP delivery error');
            transientErr.retryable = true;
            throw transientErr;
          }
          return {
            ...(result && typeof result === 'object' ? result : {}),
            success: isOk,
            error: isOk ? null : (result?.error || result?.message || 'Email delivery failed')
          };
        },
        {
          maxAttempts,
          baseDelayMs: 1000,
          maxDelayMs: 4000,
          shouldRetry: (err) => isTransientNetworkError(err)
        }
      );
    } catch (err) {
      return {
        success: false,
        error: err?.message || 'Email dispatch failed'
      };
    }
  },

  /**
   * Get configured RMA email recipients (strictly separated for Live vs Test Mode)
   */
  getEmailSettings(isTestMode = false) {
    if (isTestMode) {
      const sandboxFallback = this.getTestSandboxEmail();
      try {
        if (typeof window !== 'undefined') {
          const savedTest = localStorage.getItem(TEST_EMAIL_RECIPIENTS_STORAGE_KEY);
          if (savedTest) {
            const parsed = JSON.parse(savedTest);
            const toList = splitEmailList(parsed?.toList ?? parsed?.toEmail);
            if (toList.length > 0) {
              const ccSource = parsed?.baseCcList ?? parsed?.ccList ?? [];
              return {
                toEmail: toList.join(', '),
                toList,
                baseCcList: Array.isArray(ccSource) ? splitEmailList(ccSource) : []
              };
            }
          }
        }
      } catch {}
      return {
        toEmail: sandboxFallback,
        toList: [sandboxFallback],
        baseCcList: []
      };
    }

    try {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem(EMAIL_RECIPIENTS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          const toList = splitEmailList(parsed?.toList ?? parsed?.toEmail);
          if (toList.length > 0) {
            return {
              toEmail: toList.join(', '),
              toList,
              baseCcList: Array.isArray(parsed.baseCcList) ? splitEmailList(parsed.baseCcList) : [...DEFAULT_RECIPIENTS.baseCcList]
            };
          }
        }
      }
    } catch (e) {}
    return {
      toEmail: DEFAULT_RECIPIENTS.toEmail,
      toList: [...DEFAULT_RECIPIENTS.toList],
      baseCcList: [...DEFAULT_RECIPIENTS.baseCcList]
    };
  },

  /**
   * Load email recipients from Supabase rma_settings table (if table exists)
   */
  async loadEmailSettingsFromDb() {
    try {
      const { globalSettings } = await this.loadAllEmailProfilesFromDb();
      return globalSettings || this.getEmailSettings();
    } catch (e) {
      return this.getEmailSettings();
    }
  },

  /**
   * Super Admin action: Save updated Global Corporate or Global Test Mode TO & CC recipients
   */
  async saveEmailSettings({ toEmail, toList, baseCcList }, isTestMode = false) {
    const cleanToList = splitEmailList(toList ?? toEmail);
    if (cleanToList.length === 0) {
      throw new Error('At least one valid Primary TO recipient email is required.');
    }

    const cleanToSet = new Set(cleanToList);
    const cleanCcList = splitEmailList(baseCcList).filter((e) => !cleanToSet.has(e));
    const newSettings = {
      toEmail: cleanToList.join(', '),
      toList: cleanToList,
      baseCcList: cleanCcList
    };

    const storageKey = isTestMode ? TEST_EMAIL_RECIPIENTS_STORAGE_KEY : EMAIL_RECIPIENTS_STORAGE_KEY;
    const dbKey = isTestMode ? 'test_email_recipients' : 'email_recipients';

    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(newSettings));
      broadcastSettingsSync(isTestMode ? { testSettings: newSettings, isTestMode: true } : { settings: newSettings });
    }

    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: dbKey,
          value: newSettings,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn(`Notice: rma_settings (${dbKey}) sync deferred. Local storage active.`);
    }

    return { success: true, settings: newSettings };
  },

  /**
   * Read raw saved per-type profile overrides map from localStorage (isolated Live vs Test)
   */
  _readSavedProfilesMap(isTestMode = false) {
    try {
      if (typeof window !== 'undefined') {
        const storageKey = isTestMode ? TEST_EMAIL_PROFILES_STORAGE_KEY : EMAIL_PROFILES_STORAGE_KEY;
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
          }
        }
      }
    } catch {}
    return {};
  },

  /**
   * Get effective recipient profile for a specific emailType and mode, falling back strictly within that mode
   * (except invite_email / supplier_followup which default to empty optional extras).
   */
  getEmailProfile(emailType = 'new_rma', isTestMode = false) {
    const key = resolveEmailProfileKey(emailType);
    const global = this.getEmailSettings(Boolean(isTestMode));
    const map = this._readSavedProfilesMap(Boolean(isTestMode));
    const saved = map[key];

    const allowEmptyTo = key === 'invite_email' || key === 'supplier_followup';
    if (saved && typeof saved === 'object') {
      const savedToList = splitEmailList(saved.toList ?? saved.toEmail);
      const savedCcList = splitEmailList(saved.ccList);
      if (allowEmptyTo || savedToList.length > 0 || saved.allowCustom === true) {
        const finalToList = savedToList.length > 0
          ? savedToList
          : (allowEmptyTo ? [] : [...global.toList]);
        return {
          emailType: key,
          toList: finalToList,
          toEmail: finalToList.join(', '),
          ccList: savedCcList,
          isCustom: true
        };
      }
    }

    if (allowEmptyTo) {
      return {
        emailType: key,
        toList: [],
        toEmail: '',
        ccList: [],
        isCustom: false
      };
    }

    // Ledger report profiles default to the exact same recipients as 'new_rma' (within the same Live vs Test Mode)
    if (LEDGER_EMAIL_PROFILE_IDS.has(key)) {
      const newRmaProf = this.getEmailProfile('new_rma', Boolean(isTestMode));
      return {
        emailType: key,
        toList: [...(newRmaProf.toList || [])],
        toEmail: (newRmaProf.toList || []).join(', '),
        ccList: [...(newRmaProf.ccList || [])],
        isCustom: false
      };
    }

    const fallbackTo = isTestMode
      ? [...(global.toList || [this.getTestSandboxEmail()])]
      : [...(global.toList || [DEFAULT_RECIPIENTS.toEmail])];
    const fallbackCc = isTestMode
      ? [...(global.baseCcList || [])]
      : [...(global.baseCcList || DEFAULT_RECIPIENTS.baseCcList)];
    return {
      emailType: key,
      toList: fallbackTo,
      toEmail: fallbackTo.join(', '),
      ccList: fallbackCc,
      isCustom: false
    };
  },

  /**
   * Return map of all configured profiles keyed by emailType id
   */
  getAllEmailProfiles(isTestMode = false) {
    const result = {};
    EMAIL_PROFILE_TYPES.forEach(({ id }) => {
      result[id] = this.getEmailProfile(id, Boolean(isTestMode));
    });
    return result;
  },

  /**
   * Persist per-email-type recipient configuration under rma_settings (email_recipients_by_type or test_email_recipients_by_type)
   */
  async saveEmailProfile(emailType, { toList, toEmail, ccList } = {}, isTestMode = false) {
    const key = resolveEmailProfileKey(emailType);
    const cleanTo = splitEmailList(toList ?? toEmail);
    const allowEmptyTo = key === 'invite_email' || key === 'supplier_followup';
    if (!allowEmptyTo && cleanTo.length === 0) {
      throw new Error('At least one valid Primary TO recipient email is required.');
    }
    const cleanToSet = new Set(cleanTo);
    const cleanCc = splitEmailList(ccList).filter((e) => !cleanToSet.has(e));

    const currentMap = { ...this._readSavedProfilesMap(Boolean(isTestMode)) };
    currentMap[key] = {
      toList: cleanTo,
      toEmail: cleanTo.join(', '),
      ccList: cleanCc,
      allowCustom: true,
      updatedAt: new Date().toISOString()
    };

    const storageKey = isTestMode ? TEST_EMAIL_PROFILES_STORAGE_KEY : EMAIL_PROFILES_STORAGE_KEY;
    const dbKey = isTestMode ? 'test_email_recipients_by_type' : 'email_recipients_by_type';

    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(currentMap));
      broadcastSettingsSync({
        emailType: key,
        isTestMode: Boolean(isTestMode),
        ...(isTestMode ? { testProfilesByType: currentMap } : { profilesByType: currentMap })
      });
    }

    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: dbKey,
          value: currentMap,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn(`Notice saving ${dbKey}:`, e?.message || e);
    }

    // Keep Live daily_matrix_config recipients synced when Live auto matrix profile is explicitly saved
    if (!isTestMode && key === 'daily_matrix_auto') {
      const cfg = this.getDailyMatrixConfig();
      await this.saveDailyMatrixConfig({ ...cfg, toList: cleanTo, ccList: cleanCc }, { skipProfileSync: true }).catch(() => {});
    }

    return {
      emailType: key,
      toList: cleanTo,
      toEmail: cleanTo.join(', '),
      ccList: cleanCc,
      isCustom: true
    };
  },

  /**
   * Reset a single emailType back to its mode defaults
   */
  async resetEmailProfileToDefaults(emailType, isTestMode = false) {
    const key = resolveEmailProfileKey(emailType);
    const currentMap = { ...this._readSavedProfilesMap(Boolean(isTestMode)) };
    delete currentMap[key];

    const storageKey = isTestMode ? TEST_EMAIL_PROFILES_STORAGE_KEY : EMAIL_PROFILES_STORAGE_KEY;
    const dbKey = isTestMode ? 'test_email_recipients_by_type' : 'email_recipients_by_type';

    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(currentMap));
      broadcastSettingsSync({
        emailType: key,
        isTestMode: Boolean(isTestMode),
        ...(isTestMode ? { testProfilesByType: currentMap } : { profilesByType: currentMap })
      });
    }

    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: dbKey,
          value: currentMap,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn(`Notice resetting ${dbKey}:`, e?.message || e);
    }

    return this.getEmailProfile(key, Boolean(isTestMode));
  },

  getLedgerReportSchedulesConfig() {
    let saved = {};
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(LEDGER_SCHEDULES_STORAGE_KEY);
        if (raw) saved = JSON.parse(raw) || {};
      }
    } catch {}
    const out = {};
    for (const key of Object.keys(DEFAULT_LEDGER_REPORT_SCHEDULES)) {
      const def = DEFAULT_LEDGER_REPORT_SCHEDULES[key];
      const cur = saved?.[key] || {};
      out[key] = {
        enabled: cur.enabled === true,
        frequency: ['daily', 'weekly', 'once'].includes(cur.frequency) ? cur.frequency : def.frequency,
        sendTimePht: normalizeTimeHhmm(cur.sendTimePht, def.sendTimePht),
        scheduleDate: typeof cur.scheduleDate === 'string' ? cur.scheduleDate.trim() : ''
      };
    }
    return out;
  },

  async saveLedgerReportSchedulesConfig(nextConfig = {}) {
    const prev = this.getLedgerReportSchedulesConfig();
    const merged = {};
    for (const key of Object.keys(DEFAULT_LEDGER_REPORT_SCHEDULES)) {
      const def = DEFAULT_LEDGER_REPORT_SCHEDULES[key];
      const incoming = nextConfig?.[key] ?? prev[key] ?? def;
      merged[key] = {
        enabled: incoming.enabled === true,
        frequency: ['daily', 'weekly', 'once'].includes(incoming.frequency) ? incoming.frequency : def.frequency,
        sendTimePht: normalizeTimeHhmm(incoming.sendTimePht, def.sendTimePht),
        scheduleDate: typeof incoming.scheduleDate === 'string' ? incoming.scheduleDate.trim() : ''
      };
    }
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(LEDGER_SCHEDULES_STORAGE_KEY, JSON.stringify(merged));
      }
      broadcastSettingsSync({ ledgerReportSchedules: merged });
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'ledger_reports_schedule_config',
          value: merged,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving ledger_reports_schedule_config:', e?.message || e);
    }
    return merged;
  },

  async sendLedgerReportEmailNow({ ledgerType, isTestMode = false, triggeredBy = 'Admin' } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    try {
      const session = authService.getCurrentUser();
      if (session?.sessionToken) {
        headers['Authorization'] = `Bearer ${session.sessionToken}`;
      }
    } catch {}
    const res = await fetch('/api/send-email?action=ledger-report', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'ledger-report',
        ledgerType,
        isTestMode: Boolean(isTestMode),
        triggeredBy
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.error || `HTTP ${res.status}`, message: data?.message || `HTTP ${res.status}` };
    }
    return data;
  },

  /**
   * Read Overall Matrix cron schedule & default window config
   */
  getDailyMatrixConfig() {
    const defaultsWindow = getDefaultMatrixDates(0);
    const autoProfile = this.getEmailProfile('daily_matrix_auto');
    let saved = null;
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(MATRIX_CONFIG_STORAGE_KEY);
        if (raw) saved = JSON.parse(raw);
      }
    } catch {}

    const rollingDays = Math.max(1, Math.min(365, parseInt(saved?.rollingDays, 10) || 14));
    const toList = autoProfile.isCustom
      ? autoProfile.toList
      : (splitEmailList(saved?.toList ?? saved?.toEmail).length > 0
        ? splitEmailList(saved?.toList ?? saved?.toEmail)
        : autoProfile.toList);
    const ccList = autoProfile.isCustom
      ? autoProfile.ccList
      : (Array.isArray(saved?.ccList) ? splitEmailList(saved.ccList) : autoProfile.ccList);

    const validStream = ['overall', 'customer_inbound', 'supplier_outbound'].includes(saved?.stream)
      ? saved.stream
      : 'overall';

    const legacyAuto = saved?.autoEnabled !== false;
    const autoMatrixEnabled = saved?.autoMatrixEnabled !== undefined ? Boolean(saved.autoMatrixEnabled) : legacyAuto;
    const autoSummaryEnabled = saved?.autoSummaryEnabled !== undefined ? Boolean(saved.autoSummaryEnabled) : legacyAuto;
    const autoAuditMatrixEnabled = saved?.autoAuditMatrixEnabled !== undefined ? Boolean(saved.autoAuditMatrixEnabled) : legacyAuto;

    const summaryDateMode = ['today', 'yesterday', 'custom'].includes(saved?.summaryDateMode)
      ? saved.summaryDateMode
      : 'yesterday';
    const summaryCustomDate = /^\d{4}-\d{2}-\d{2}$/.test(String(saved?.summaryCustomDate || ''))
      ? saved.summaryCustomDate
      : '';

    return {
      toList,
      ccList,
      rangeMode: saved?.rangeMode === 'custom' ? 'custom' : 'rolling',
      rollingDays,
      startDate: saved?.rangeMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(String(saved?.startDate || ''))
        ? saved.startDate
        : DEFAULT_MATRIX_START_DATE,
      endDate: saved?.rangeMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(String(saved?.endDate || ''))
        ? saved.endDate
        : (defaultsWindow.endDate),
      summaryDateMode,
      summaryCustomDate,
      stream: validStream,
      includeAllRecords: Number(saved?.defaultPolicyVersion || 0) >= 2
        ? saved?.includeAllRecords !== false
        : true,
      includeZeroCatalogSkus: Boolean(saved?.includeZeroCatalogSkus),
      autoMatrixEnabled,
      autoSummaryEnabled,
      autoAuditMatrixEnabled,
      autoEnabled: Boolean(autoMatrixEnabled || autoSummaryEnabled || autoAuditMatrixEnabled),
      autoSendTimePht: normalizeTimeHhmm(saved?.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      matrixAutoSendTimePht: normalizeTimeHhmm(saved?.matrixAutoSendTimePht ?? saved?.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      summaryAutoSendTimePht: normalizeTimeHhmm(saved?.summaryAutoSendTimePht ?? saved?.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      auditMatrixAutoSendTimePht: normalizeTimeHhmm(saved?.auditMatrixAutoSendTimePht ?? saved?.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      supplierStatusReportsEnabled: Boolean(saved?.supplierStatusReportsEnabled)
    };
  },

  /**
   * Persist Overall Matrix cron schedule & default range under rma_settings.daily_matrix_config
   */
  async saveDailyMatrixConfig(cfg = {}, { skipProfileSync = false } = {}) {
    const prev = this.getDailyMatrixConfig();
    const rollingDays = Math.max(1, Math.min(365, parseInt(cfg.rollingDays ?? prev.rollingDays, 10) || 14));
    const defaultsWindow = getDefaultMatrixDates(0);
    const rangeMode = cfg.rangeMode === 'custom' ? 'custom' : 'rolling';
    const startDate = rangeMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.startDate || ''))
      ? cfg.startDate
      : (cfg.startDate && /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.startDate)) ? cfg.startDate : DEFAULT_MATRIX_START_DATE);
    const endDate = rangeMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.endDate || ''))
      ? cfg.endDate
      : (cfg.endDate && rangeMode === 'custom' ? cfg.endDate : defaultsWindow.endDate);
    const stream = ['overall', 'customer_inbound', 'supplier_outbound'].includes(cfg.stream)
      ? cfg.stream
      : prev.stream;
    const toList = splitEmailList(cfg.toList ?? cfg.toEmail ?? prev.toList);
    const finalTo = toList.length > 0 ? toList : [...DEFAULT_RECIPIENTS.toList];
    const finalToSet = new Set(finalTo);
    const ccList = splitEmailList(cfg.ccList !== undefined ? cfg.ccList : prev.ccList).filter((e) => !finalToSet.has(e));

    const nextMatrixEnabled = cfg.autoMatrixEnabled !== undefined
      ? Boolean(cfg.autoMatrixEnabled)
      : (cfg.autoEnabled !== undefined ? Boolean(cfg.autoEnabled) : prev.autoMatrixEnabled !== false);
    const nextSummaryEnabled = cfg.autoSummaryEnabled !== undefined
      ? Boolean(cfg.autoSummaryEnabled)
      : (cfg.autoEnabled !== undefined ? Boolean(cfg.autoEnabled) : prev.autoSummaryEnabled !== false);
    const nextAuditEnabled = cfg.autoAuditMatrixEnabled !== undefined
      ? Boolean(cfg.autoAuditMatrixEnabled)
      : (cfg.autoEnabled !== undefined ? Boolean(cfg.autoEnabled) : prev.autoAuditMatrixEnabled !== false);

    const summaryDateMode = ['today', 'yesterday', 'custom'].includes(cfg.summaryDateMode)
      ? cfg.summaryDateMode
      : (prev.summaryDateMode || 'yesterday');
    const summaryCustomDate = /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.summaryCustomDate ?? prev.summaryCustomDate ?? ''))
      ? String(cfg.summaryCustomDate ?? prev.summaryCustomDate)
      : '';

    const nextCfg = {
      defaultPolicyVersion: 2,
      toList: finalTo,
      ccList,
      rangeMode,
      rollingDays,
      startDate,
      endDate,
      summaryDateMode,
      summaryCustomDate,
      stream,
      includeAllRecords: cfg.includeAllRecords !== undefined
        ? Boolean(cfg.includeAllRecords)
        : prev.includeAllRecords !== false,
      includeZeroCatalogSkus: cfg.includeZeroCatalogSkus !== undefined
        ? Boolean(cfg.includeZeroCatalogSkus)
        : Boolean(prev.includeZeroCatalogSkus),
      autoMatrixEnabled: nextMatrixEnabled,
      autoSummaryEnabled: nextSummaryEnabled,
      autoAuditMatrixEnabled: nextAuditEnabled,
      autoEnabled: Boolean(nextMatrixEnabled || nextSummaryEnabled || nextAuditEnabled),
      autoSendTimePht: normalizeTimeHhmm(cfg.matrixAutoSendTimePht ?? cfg.autoSendTimePht ?? prev.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      matrixAutoSendTimePht: normalizeTimeHhmm(cfg.matrixAutoSendTimePht ?? cfg.autoSendTimePht ?? prev.matrixAutoSendTimePht ?? prev.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      summaryAutoSendTimePht: normalizeTimeHhmm(cfg.summaryAutoSendTimePht ?? cfg.autoSendTimePht ?? prev.summaryAutoSendTimePht ?? prev.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      auditMatrixAutoSendTimePht: normalizeTimeHhmm(cfg.auditMatrixAutoSendTimePht ?? cfg.autoSendTimePht ?? prev.auditMatrixAutoSendTimePht ?? prev.autoSendTimePht, DEFAULT_MATRIX_SEND_TIME_PHT),
      supplierStatusReportsEnabled: cfg.supplierStatusReportsEnabled !== undefined
        ? Boolean(cfg.supplierStatusReportsEnabled)
        : Boolean(prev.supplierStatusReportsEnabled),
      updatedAt: new Date().toISOString()
    };

    if (typeof window !== 'undefined') {
      localStorage.setItem(MATRIX_CONFIG_STORAGE_KEY, JSON.stringify(nextCfg));
      broadcastSettingsSync({ dailyMatrixConfig: nextCfg });
    }

    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'daily_matrix_config',
          value: nextCfg,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving daily_matrix_config:', e?.message || e);
    }

    if (!skipProfileSync) {
      const autoProfile = this.getEmailProfile('daily_matrix_auto');
      if (autoProfile.isCustom || cfg.toList || cfg.ccList) {
        const currentMap = { ...this._readSavedProfilesMap() };
        currentMap.daily_matrix_auto = {
          toList: finalTo,
          toEmail: finalTo.join(', '),
          ccList,
          allowCustom: true,
          updatedAt: new Date().toISOString()
        };
        if (typeof window !== 'undefined') {
          localStorage.setItem(EMAIL_PROFILES_STORAGE_KEY, JSON.stringify(currentMap));
        }
        try {
          await supabase
            .from('rma_settings')
            .upsert({
              key: 'email_recipients_by_type',
              value: currentMap,
              updated_at: new Date().toISOString()
            }, { onConflict: 'key' });
        } catch {}
      }
    }

    return nextCfg;
  },

  /**
   * Read configured Test Mode Sandbox Override email (default mgan@pingconmarketing.com)
   */
  getTestSandboxEmail() {
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(SANDBOX_EMAIL_STORAGE_KEY);
        if (raw) {
          const parsed = raw.startsWith('"') ? JSON.parse(raw) : raw;
          return normalizeSandboxEmail(parsed);
        }
      }
    } catch {}
    return DEFAULT_SANDBOX_EMAIL;
  },

  async saveTestSandboxEmail(rawEmail) {
    const clean = normalizeSandboxEmail(rawEmail);
    if (typeof window !== 'undefined') {
      localStorage.setItem(SANDBOX_EMAIL_STORAGE_KEY, clean);
      broadcastSettingsSync({ testSandboxEmail: clean });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'test_sandbox_email',
          value: clean,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving test_sandbox_email:', e?.message || e);
    }
    return clean;
  },

  /**
   * Read configured Test Mode Sandbox Phone Number (blank by default -> 0-credit dry-run in Test Mode)
   */
  getTestSandboxPhone() {
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(TEST_SANDBOX_PHONE_STORAGE_KEY);
        if (raw) {
          const parsed = raw.startsWith('"') ? JSON.parse(raw) : raw;
          return normalizePhMobileNumber(parsed);
        }
      }
    } catch {}
    return '';
  },

  async saveTestSandboxPhone(rawPhone) {
    const trimmed = String(rawPhone || '').trim();
    const clean = trimmed ? normalizePhMobileNumber(trimmed) : '';
    if (trimmed && !clean) {
      throw new Error('Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).');
    }
    if (typeof window !== 'undefined') {
      if (clean) {
        localStorage.setItem(TEST_SANDBOX_PHONE_STORAGE_KEY, clean);
      } else {
        localStorage.removeItem(TEST_SANDBOX_PHONE_STORAGE_KEY);
      }
      broadcastSettingsSync({ testSandboxPhone: clean });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: TEST_SANDBOX_PHONE_SETTINGS_KEY,
          value: clean,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving test_sandbox_phone:', e?.message || e);
    }
    return clean;
  },

  /**
   * Lightweight Semaphore SMS configuration check (never exposes API key, zero polling).
   */
  async checkSmsStatus() {
    try {
      const res = await fetch('/api/send-email?action=sms-status', { method: 'GET' });
      return await res.json();
    } catch (err) {
      return { success: false, configured: false, error: err?.message || 'SMS status check failed.' };
    }
  },

  /**
   * Reads cached active-mode Customer Directory from localStorage (zero network/egress).
   */
  _readCachedCustomerDirectory(isTestMode = false) {
    try {
      if (typeof window !== 'undefined') {
        const key = isTestMode ? TEST_CUSTOMER_DIRECTORY_STORAGE_KEY : CUSTOMER_DIRECTORY_STORAGE_KEY;
        const raw = localStorage.getItem(key);
        if (raw) return parseSupplierDirectoryValue(raw);
      }
    } catch {}
    return [];
  },

  /**
   * Resolves a party's fallback PH mobile number from explicit inputs, report metadata,
   * or the active-mode cached Supplier/Customer Directory.
   */
  _resolvePartyFallbackPhone({
    partyType = '',
    partyName = '',
    explicitPhone = '',
    reports = [],
    isTestMode = false
  } = {}) {
    const direct = normalizePhMobileNumber(explicitPhone);
    if (direct) return direct;

    const list = Array.isArray(reports) ? reports : (reports ? [reports] : []);
    for (const rep of list) {
      if (!rep || typeof rep !== 'object') continue;
      const meta = (rep.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
        ? rep.ai_document_metadata
        : {};
      const candidates = partyType === 'supplier'
        ? [
            meta?.supplier_pickup?.supplier_phone,
            meta?.follow_up?.supplier_phone,
            meta?.supplier_phone,
            rep?.supplier_phone
          ]
        : [
            meta?.customer_pickup?.destination_contact_phone,
            meta?.supplier_pickup?.customer_phone,
            meta?.follow_up?.customer_phone,
            meta?.contact_phone,
            rep?.reporter_contact
          ];
      for (const c of candidates) {
        const norm = normalizePhMobileNumber(c);
        if (norm) return norm;
      }
    }

    const nameKey = normalizeSupplierDirectoryKey(partyName);
    if (!nameKey) return '';
    const dir = partyType === 'supplier'
      ? this._readCachedSupplierDirectory(isTestMode)
      : this._readCachedCustomerDirectory(isTestMode);
    for (const entry of dir) {
      if (!entry || typeof entry !== 'object') continue;
      const entryKey = normalizeSupplierDirectoryKey(
        entry.supplier_name || entry.supplierName || entry.customer_name || entry.customerName || entry.store_branch || ''
      );
      if (entryKey === nameKey) {
        const p = normalizePhMobileNumber(entry.contact_phone ?? entry.contactPhone ?? entry.phone ?? entry.mobile ?? '');
        if (p) return p;
      }
    }
    return '';
  },

  /**
   * Evaluates External Delivery Controls + Email-Primary rule client-side (0 network calls when skipped/blocked)
   * and dispatches Semaphore SMS fallback ONLY when:
   * - Party has NO external email (TO or CC)
   * - Party has a valid PH mobile number
   * - Global party toggle, per-type toggle, AND per-contact directory toggle are all ON.
   */
  async _attemptExternalSmsFallback({
    partyType = '',
    partyName = '',
    emailType = '',
    externalTo = [],
    externalCc = [],
    phone = '',
    reports = [],
    eventType = '',
    templateData = {},
    rmaNumber = '',
    isTestMode = false
  } = {}) {
    const testActive = Boolean(this.resolveTestModeActive(Array.isArray(reports) ? reports[0] : reports, isTestMode));
    const externalEmails = Array.from(new Set([
      ...(Array.isArray(externalTo) ? externalTo : splitEmailListPreserveSynthetic(externalTo)),
      ...(Array.isArray(externalCc) ? externalCc : splitEmailListPreserveSynthetic(externalCc))
    ]));
    const resolvedPhone = this._resolvePartyFallbackPhone({
      partyType,
      partyName,
      explicitPhone: phone,
      reports,
      isTestMode: testActive
    });

    const policy = evaluateExternalSmsFallbackPolicy({
      partyType,
      partyName,
      emailType,
      externalEmails,
      phoneNumber: resolvedPhone,
      globalConfig: this.getExternalEmailConfig(testActive),
      supplierDirectory: this._readCachedSupplierDirectory(testActive),
      customerDirectory: this._readCachedCustomerDirectory(testActive)
    });

    if (!policy.allowed) {
      return {
        success: true,
        skipped: true,
        blockedByPolicy: policy.reasonCode !== 'EMAIL_PRESENT' && policy.reasonCode !== 'NO_VALID_MOBILE',
        reasonCode: policy.reasonCode,
        reason: policy.reason,
        creditsUsed: 0,
        intendedNumber: resolvedPhone || ''
      };
    }

    try {
      return await this.sendSmsNotification({
        to: policy.normalizedPhone,
        eventType: eventType || emailType || 'status_update',
        data: templateData,
        rmaNumber,
        isTestMode: testActive,
        partyType: policy.partyType,
        partyName,
        emailType: policy.canonicalType || emailType,
        externalEmails
      });
    } catch (smsErr) {
      return {
        success: false,
        creditsUsed: 0,
        intendedNumber: policy.normalizedPhone,
        error: smsErr?.message || 'SMS fallback failed.'
      };
    }
  },

  /**
   * Sends a <= 160-char GSM-7 SMS via Semaphore Standard endpoint (1 credit) multiplexed in /api/send-email.
   * In Test Mode, strictly routes ONLY to `test_sandbox_phone` (or runs as a 0-credit dry-run when blank).
   */
  async sendSmsNotification({
    to = '',
    message = '',
    eventType = 'status_update',
    data = {},
    rmaNumber = '',
    isTestMode = false,
    partyType = '',
    partyName = '',
    emailType = '',
    externalEmails = [],
    skipPolicyCheck = false
  } = {}) {
    const testActive = Boolean(this.resolveTestModeActive(null, isTestMode));
    const finalMessage = String(message || '').trim() || buildRmaSmsTemplate(eventType, { ...data, rmaNumber }, { isTestMode: testActive });
    const sandboxPhone = testActive ? this.getTestSandboxPhone() : '';
    try {
      const res = await fetch('/api/send-email?action=send-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send-sms',
          to: String(to || '').trim(),
          message: finalMessage,
          rmaNumber: String(rmaNumber || data?.rmaNumber || '').trim(),
          isTestMode: testActive,
          sandboxPhone,
          ...(partyType ? { partyType } : {}),
          ...(partyName ? { partyName } : {}),
          ...(emailType ? { emailType } : {}),
          ...(Array.isArray(externalEmails) && externalEmails.length > 0 ? { externalEmails } : {}),
          ...(skipPolicyCheck ? { skipPolicyCheck: true } : {})
        })
      });
      return await res.json().catch(() => ({ success: res.ok }));
    } catch (err) {
      return { success: false, error: err?.message || 'Failed sending SMS notification.' };
    }
  },

  /**
   * Read 10-Calendar-Day Pickup Follow-Up schedule, Customer Hub default toggle & isolated Test Mode SLA speed
   */
  getDailyFollowUpConfig() {
    let saved = null;
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(FOLLOWUP_CONFIG_STORAGE_KEY);
        if (raw) saved = JSON.parse(raw);
      }
    } catch {}
    return {
      autoEnabled: saved?.autoEnabled !== false,
      autoSendTimePht: normalizeTimeHhmm(saved?.autoSendTimePht, DEFAULT_FOLLOWUP_CONFIG.autoSendTimePht),
      customerFollowUpDefaultEnabled: Number(saved?.defaultPolicyVersion || 0) >= 2
        ? (saved?.customerFollowUpDefaultEnabled !== undefined ? Boolean(saved.customerFollowUpDefaultEnabled) : true)
        : true,
      testStepIntervalSeconds: normalizeTestStepIntervalSeconds(saved?.testStepIntervalSeconds ?? DEFAULT_FOLLOWUP_CONFIG.testStepIntervalSeconds),
      testAutoCronEnabled: saved?.testAutoCronEnabled === true
    };
  },

  async saveDailyFollowUpConfig(cfg = {}) {
    const prev = this.getDailyFollowUpConfig();
    const nextCfg = {
      defaultPolicyVersion: 2,
      autoEnabled: cfg.autoEnabled !== undefined ? Boolean(cfg.autoEnabled) : prev.autoEnabled !== false,
      autoSendTimePht: normalizeTimeHhmm(cfg.autoSendTimePht ?? prev.autoSendTimePht, DEFAULT_FOLLOWUP_CONFIG.autoSendTimePht),
      customerFollowUpDefaultEnabled: cfg.customerFollowUpDefaultEnabled !== undefined
        ? Boolean(cfg.customerFollowUpDefaultEnabled)
        : prev.customerFollowUpDefaultEnabled !== false,
      testStepIntervalSeconds: normalizeTestStepIntervalSeconds(
        cfg.testStepIntervalSeconds !== undefined ? cfg.testStepIntervalSeconds : prev.testStepIntervalSeconds
      ),
      testAutoCronEnabled: cfg.testAutoCronEnabled !== undefined
        ? cfg.testAutoCronEnabled === true
        : prev.testAutoCronEnabled === true,
      updatedAt: new Date().toISOString()
    };
    if (typeof window !== 'undefined') {
      localStorage.setItem(FOLLOWUP_CONFIG_STORAGE_KEY, JSON.stringify(nextCfg));
      broadcastSettingsSync({ dailyFollowUpConfig: nextCfg });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'daily_followup_config',
          value: nextCfg,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving daily_followup_config:', e?.message || e);
    }
    return nextCfg;
  },

  /**
   * Signals the 15-minute daily-followup cron to run a same-day catch-up sweep for newly submitted
   * or unblocked Live Supplier RTV RMAs (zero-egress: updates only the single `daily_followup_config` key).
   */
  async requestDailyFollowUpCatchUp({ isTestMode = false } = {}) {
    if (isTestMode) return { skipped: true, reason: 'TEST_MODE' };
    try {
      const nowIso = new Date().toISOString();
      const { data: row } = await supabase
        .from('rma_settings')
        .select('value')
        .eq('key', 'daily_followup_config')
        .maybeSingle();
      const existing = row?.value && typeof row.value === 'object' ? row.value : this.getDailyFollowUpConfig();
      if (existing.autoEnabled === false) return { skipped: true, reason: 'AUTO_DISABLED' };
      const nextCfg = {
        ...existing,
        catchUpRequestedAt: nowIso
      };
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'daily_followup_config',
          value: nextCfg,
          updated_at: nowIso
        }, { onConflict: 'key' });
      return { success: true, catchUpRequestedAt: nowIso };
    } catch (err) {
      console.warn('Non-blocking notice requesting daily follow-up catch-up:', err?.message || err);
      return { success: false, error: err?.message || 'Catch-up flag update failed' };
    }
  },

  getXlsxProtectionConfig() {
    let saved = null;
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(XLSX_PROTECTION_STORAGE_KEY);
        if (raw) saved = JSON.parse(raw);
      }
    } catch {}
    const password = String(saved?.password || '');
    const previousPasswords = Array.isArray(saved?.previousPasswords)
      ? saved.previousPasswords.map((p) => String(p || '')).filter(Boolean)
      : [];
    return {
      enabled: Boolean(saved?.enabled && password.length > 0),
      password,
      previousPasswords,
      updatedAt: saved?.updatedAt || null
    };
  },

  async saveXlsxProtectionConfig(cfg = {}) {
    const prev = this.getXlsxProtectionConfig();
    const password = cfg.password !== undefined ? String(cfg.password) : prev.password;
    const enabled = cfg.enabled !== undefined ? Boolean(cfg.enabled) : Boolean(password);
    const prevList = Array.isArray(prev.previousPasswords) ? prev.previousPasswords : [];
    const nextPrevious = (prev.password && prev.password !== password)
      ? Array.from(new Set([prev.password, ...prevList].filter(Boolean))).slice(0, 10)
      : prevList;
    const nextCfg = {
      enabled: Boolean(enabled && password.length > 0),
      password,
      previousPasswords: nextPrevious,
      updatedAt: new Date().toISOString()
    };
    if (typeof window !== 'undefined') {
      localStorage.setItem(XLSX_PROTECTION_STORAGE_KEY, JSON.stringify(nextCfg));
      broadcastSettingsSync({ xlsxProtectionConfig: nextCfg });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'xlsx_protection_config',
          value: nextCfg,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving xlsx_protection_config:', e?.message || e);
    }
    return nextCfg;
  },

  getSecondPartyAuditCounts() {
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(SECOND_PARTY_COUNTS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch {}
    return [];
  },

  async saveSecondPartyAuditCounts(entries = []) {
    const normalized = Array.isArray(entries) ? entries.filter((e) => e && typeof e === 'object') : [];
    if (typeof window !== 'undefined') {
      localStorage.setItem(SECOND_PARTY_COUNTS_STORAGE_KEY, JSON.stringify(normalized));
      broadcastSettingsSync({ secondPartyAuditCounts: normalized });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: 'second_party_audit_counts',
          value: normalized,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn('Notice saving second_party_audit_counts:', e?.message || e);
    }
    return normalized;
  },

  /**
   * Load Global recipients, per-email profiles, Daily Matrix, Follow-Up & Sandbox config from Supabase
   */
  async loadAllEmailProfilesFromDb() {
    try {
      const { data, error } = await supabase
        .from('rma_settings')
        .select('key, value')
        .in('key', [
          'email_recipients',
          'email_recipients_by_type',
          'test_email_recipients',
          'test_email_recipients_by_type',
          'daily_matrix_config',
          'daily_followup_config',
          'test_sandbox_email',
          TEST_SANDBOX_PHONE_SETTINGS_KEY,
          'xlsx_protection_config',
          'second_party_audit_counts',
          'ledger_reports_schedule_config',
          EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
          TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY,
          WEEKLY_SUPPLIER_REPORT_CONFIG_KEY,
          TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY
        ]);

      if (!error && Array.isArray(data)) {
        const map = new Map(data.map((r) => [r.key, r.value]));

        const globalRaw = map.get('email_recipients');
        if (globalRaw && (globalRaw.toEmail || Array.isArray(globalRaw.toList))) {
          const toList = splitEmailList(globalRaw.toList ?? globalRaw.toEmail);
          const normalizedGlobal = {
            toEmail: (toList.length > 0 ? toList : DEFAULT_RECIPIENTS.toList).join(', '),
            toList: toList.length > 0 ? toList : [...DEFAULT_RECIPIENTS.toList],
            baseCcList: Array.isArray(globalRaw.baseCcList)
              ? splitEmailList(globalRaw.baseCcList)
              : [...DEFAULT_RECIPIENTS.baseCcList]
          };
          if (typeof window !== 'undefined') {
            localStorage.setItem(EMAIL_RECIPIENTS_STORAGE_KEY, JSON.stringify(normalizedGlobal));
          }
        }

        const byTypeRaw = map.get('email_recipients_by_type');
        if (byTypeRaw && typeof byTypeRaw === 'object' && !Array.isArray(byTypeRaw)) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(EMAIL_PROFILES_STORAGE_KEY, JSON.stringify(byTypeRaw));
          }
        }

        const testGlobalRaw = map.get('test_email_recipients');
        if (testGlobalRaw && typeof testGlobalRaw === 'object' && (testGlobalRaw.toEmail || Array.isArray(testGlobalRaw.toList))) {
          const tToList = splitEmailList(testGlobalRaw.toList ?? testGlobalRaw.toEmail);
          if (tToList.length > 0 && typeof window !== 'undefined') {
            const ccSource = testGlobalRaw.baseCcList ?? testGlobalRaw.ccList ?? [];
            localStorage.setItem(TEST_EMAIL_RECIPIENTS_STORAGE_KEY, JSON.stringify({
              toEmail: tToList.join(', '),
              toList: tToList,
              baseCcList: Array.isArray(ccSource) ? splitEmailList(ccSource) : []
            }));
          }
        }

        const testByTypeRaw = map.get('test_email_recipients_by_type');
        if (testByTypeRaw && typeof testByTypeRaw === 'object' && !Array.isArray(testByTypeRaw)) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(TEST_EMAIL_PROFILES_STORAGE_KEY, JSON.stringify(testByTypeRaw));
          }
        }

        const matrixRaw = map.get('daily_matrix_config');
        if (matrixRaw && typeof matrixRaw === 'object') {
          if (typeof window !== 'undefined') {
            localStorage.setItem(MATRIX_CONFIG_STORAGE_KEY, JSON.stringify(matrixRaw));
          }
        }

        const followUpRaw = map.get('daily_followup_config');
        if (followUpRaw && typeof followUpRaw === 'object') {
          if (typeof window !== 'undefined') {
            localStorage.setItem(FOLLOWUP_CONFIG_STORAGE_KEY, JSON.stringify(followUpRaw));
          }
        }

        const sandboxRaw = map.get('test_sandbox_email');
        if (sandboxRaw) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(SANDBOX_EMAIL_STORAGE_KEY, normalizeSandboxEmail(sandboxRaw));
          }
        }

        const sandboxPhoneRaw = map.get(TEST_SANDBOX_PHONE_SETTINGS_KEY);
        if (sandboxPhoneRaw !== undefined && typeof window !== 'undefined') {
          const normPhone = normalizePhMobileNumber(
            typeof sandboxPhoneRaw === 'string'
              ? sandboxPhoneRaw.replace(/^"|"$/g, '')
              : (sandboxPhoneRaw?.phone || '')
          );
          if (normPhone) {
            localStorage.setItem(TEST_SANDBOX_PHONE_STORAGE_KEY, normPhone);
          } else {
            localStorage.removeItem(TEST_SANDBOX_PHONE_STORAGE_KEY);
          }
        }

        const xlsxProtRaw = map.get('xlsx_protection_config');
        if (xlsxProtRaw && typeof xlsxProtRaw === 'object') {
          if (typeof window !== 'undefined') {
            localStorage.setItem(XLSX_PROTECTION_STORAGE_KEY, JSON.stringify(xlsxProtRaw));
          }
        }

        const secondPartyRaw = map.get('second_party_audit_counts');
        if (Array.isArray(secondPartyRaw)) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(SECOND_PARTY_COUNTS_STORAGE_KEY, JSON.stringify(secondPartyRaw));
          }
        }

        const ledgerSchedulesRaw = map.get('ledger_reports_schedule_config');
        if (ledgerSchedulesRaw && typeof ledgerSchedulesRaw === 'object') {
          if (typeof window !== 'undefined') {
            localStorage.setItem(LEDGER_SCHEDULES_STORAGE_KEY, JSON.stringify(ledgerSchedulesRaw));
          }
        }

        const liveExtRaw = map.get(EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY);
        if (liveExtRaw !== undefined && typeof window !== 'undefined') {
          localStorage.setItem(
            getExternalEmailConfigStorageKey(false),
            JSON.stringify(parseExternalEmailConfig(liveExtRaw))
          );
        }
        const testExtRaw = map.get(TEST_EXTERNAL_EMAIL_CONFIG_SETTINGS_KEY);
        if (testExtRaw !== undefined && typeof window !== 'undefined') {
          localStorage.setItem(
            getExternalEmailConfigStorageKey(true),
            JSON.stringify(parseExternalEmailConfig(testExtRaw))
          );
        }

        const liveWeeklyRaw = map.get(WEEKLY_SUPPLIER_REPORT_CONFIG_KEY);
        if (liveWeeklyRaw !== undefined && typeof window !== 'undefined') {
          localStorage.setItem(
            getWeeklySupplierReportConfigStorageKey(false),
            JSON.stringify(parseWeeklySupplierReportConfig(liveWeeklyRaw))
          );
        }
        const testWeeklyRaw = map.get(TEST_WEEKLY_SUPPLIER_REPORT_CONFIG_KEY);
        if (testWeeklyRaw !== undefined && typeof window !== 'undefined') {
          localStorage.setItem(
            getWeeklySupplierReportConfigStorageKey(true),
            JSON.stringify(parseWeeklySupplierReportConfig(testWeeklyRaw))
          );
        }

        if (typeof window !== 'undefined') {
          broadcastSettingsSync({ loadedFromDb: true });
        }
      }
    } catch (e) {
      // rma_settings may be temporarily unavailable; fallback cleanly to localStorage
    }

    return {
      globalSettings: this.getEmailSettings(false),
      profilesByType: this.getAllEmailProfiles(false),
      testSettings: this.getEmailSettings(true),
      testProfilesByType: this.getAllEmailProfiles(true),
      dailyMatrixConfig: this.getDailyMatrixConfig(),
      dailyFollowUpConfig: this.getDailyFollowUpConfig(),
      testSandboxEmail: this.getTestSandboxEmail(),
      testSandboxPhone: this.getTestSandboxPhone(),
      liveExternalEmailConfig: this.getExternalEmailConfig(false),
      testExternalEmailConfig: this.getExternalEmailConfig(true),
      liveWeeklySupplierReportConfig: this.getWeeklySupplierReportConfig(false),
      testWeeklySupplierReportConfig: this.getWeeklySupplierReportConfig(true)
    };
  },

  getExternalEmailConfig(isTestMode = false) {
    const key = getExternalEmailConfigStorageKey(Boolean(isTestMode));
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(key);
        if (raw) return parseExternalEmailConfig(raw);
      }
    } catch {}
    return parseExternalEmailConfig(null);
  },

  async saveExternalEmailConfig(nextConfig = {}, isTestMode = false) {
    const modeFlag = Boolean(isTestMode);
    const normalized = {
      ...parseExternalEmailConfig(nextConfig),
      updatedAt: new Date().toISOString()
    };
    const storageKey = getExternalEmailConfigStorageKey(modeFlag);
    const dbKey = getExternalEmailConfigSettingsKey(modeFlag);
    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(normalized));
      broadcastSettingsSync({ externalEmailConfig: normalized, isTestMode: modeFlag });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: dbKey,
          value: normalized,
          updated_at: normalized.updatedAt
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn(`Notice saving ${dbKey}:`, e?.message || e);
    }
    return normalized;
  },

  getWeeklySupplierReportConfig(isTestMode = false) {
    const key = getWeeklySupplierReportConfigStorageKey(Boolean(isTestMode));
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem(key);
        if (raw) return parseWeeklySupplierReportConfig(raw);
      }
    } catch {}
    return parseWeeklySupplierReportConfig(null);
  },

  async saveWeeklySupplierReportConfig(nextConfig = {}, isTestMode = false) {
    const modeFlag = Boolean(isTestMode);
    const normalized = {
      ...parseWeeklySupplierReportConfig(nextConfig),
      updatedAt: new Date().toISOString()
    };
    const storageKey = getWeeklySupplierReportConfigStorageKey(modeFlag);
    const dbKey = getWeeklySupplierReportConfigSettingsKey(modeFlag);
    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(normalized));
      broadcastSettingsSync({ weeklySupplierReportConfig: normalized, isTestMode: modeFlag });
    }
    try {
      await supabase
        .from('rma_settings')
        .upsert({
          key: dbKey,
          value: normalized,
          updated_at: normalized.updatedAt
        }, { onConflict: 'key' });
    } catch (e) {
      console.warn(`Notice saving ${dbKey}:`, e?.message || e);
    }
    return normalized;
  },

  async runWeeklySupplierReportNow({
    isTestMode = false,
    dryRun = false,
    force = true,
    respectSchedule = false,
    supplierName = '',
    supplierNames = null,
    rangeMode = '',
    rollingDays = null,
    startDate = '',
    endDate = ''
  } = {}) {
    try {
      let authHeaders = { 'Content-Type': 'application/json' };
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) authHeaders.Authorization = `Bearer ${token}`;
      } catch {}

      const res = await fetch('/api/send-email?action=weekly-supplier-report', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          action: 'weekly-supplier-report',
          isTestMode: Boolean(isTestMode),
          dryRun: Boolean(dryRun),
          force: Boolean(force),
          respectSchedule: Boolean(respectSchedule),
          ...(supplierName ? { supplierName } : {}),
          ...(Array.isArray(supplierNames) && supplierNames.length > 0 ? { supplierNames } : {}),
          ...(rangeMode ? { rangeMode } : {}),
          ...(rollingDays ? { rollingDays } : {}),
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
          sandboxEmail: this.getTestSandboxEmail()
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { success: false, error: data?.message || data?.error || `HTTP ${res.status}` };
      }
      return data || { success: true };
    } catch (err) {
      return { success: false, error: err?.message || 'Weekly supplier report request failed.' };
    }
  },

  async fetchWeeklySupplierReportLogs(isTestMode = false) {
    try {
      let authHeaders = {};
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) authHeaders.Authorization = `Bearer ${token}`;
      } catch {}
      const res = await fetch(
        `/api/send-email?action=weekly-supplier-report-logs&isTestMode=${isTestMode ? 'true' : 'false'}`,
        {
          method: 'GET',
          headers: authHeaders
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) return { success: false, statusSummary: null, logs: [], error: data?.message || `HTTP ${res.status}` };
      return data || { success: true, statusSummary: null, logs: [] };
    } catch (err) {
      return { success: false, statusSummary: null, logs: [], error: err?.message || 'Failed loading logs.' };
    }
  },

  /**
   * Determine company configuration with user-configurable recipients (isolated Live vs Test)
   */
  resolveCompanyConfig(report, emailType = null, isTestMode = false) {
    const testActive = Boolean(isTestMode);
    const settings = emailType ? this.getEmailProfile(emailType, testActive) : this.getEmailSettings(testActive);
    const toList = splitEmailList(settings.toList ?? settings.toEmail);
    const finalToList = toList.length > 0
      ? toList
      : (testActive ? [this.getTestSandboxEmail()] : [...DEFAULT_RECIPIENTS.toList]);
    const rawCc = emailType ? settings.ccList : settings.baseCcList;
    const defaultCc = testActive ? [] : [...DEFAULT_RECIPIENTS.baseCcList];
    return {
      companyName: 'Pingcon RMA Returns',
      senderEmail: 'finance2@keysysincorporated.com',
      senderName: 'Pingcon RMA Finance Portal',
      toList: finalToList,
      toEmail: finalToList.join(', '),
      baseCcList: Array.isArray(rawCc) ? rawCc : defaultCc
    };
  },

  /**
   * Read cached Live or Test Supplier Directory entries from localStorage
   */
  _readCachedSupplierDirectory(isTestMode = false) {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(isTestMode ? TEST_SUPPLIER_DIRECTORY_STORAGE_KEY : SUPPLIER_DIRECTORY_STORAGE_KEY);
      return parseSupplierDirectoryValue(raw);
    } catch {
      return [];
    }
  },

  /**
   * Collect supplier/follow-up TO & CC emails across one or more reports using the same resolution as 10-Day Follow-Ups
   */
  _collectFollowUpSupplierEmails(effectiveReports = [], allReports = [], catalogProducts = [], { isTestMode = false } = {}) {
    const dirEntries = this._readCachedSupplierDirectory(Boolean(isTestMode));
    const toSet = new Set();
    const ccSet = new Set();
    const addTo = (raw) => splitEmailList(raw).forEach((e) => toSet.add(e));
    const addCc = (raw) => splitEmailList(raw).forEach((e) => ccSet.add(e));

    (effectiveReports || []).forEach((rep) => {
      if (!rep) return;
      // Strict Customer Hub vs. Supplier RTV separation: NEVER collect Supplier Directory emails for Customer Hub RMAs!
      if (rep.rma_type !== 'supplier_outbound') return;
      const meta = (rep.ai_document_metadata && typeof rep.ai_document_metadata === 'object') ? rep.ai_document_metadata : {};
      const pu = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};
      addTo(pu.supplier_email_to);
      addCc(pu.supplier_email_cc);

      const party = resolveReportPartyAndEmails(rep, catalogProducts, { directory: dirEntries });
      (party.toEmails || []).forEach((e) => toSet.add(e));
      (party.ccEmails || []).forEach((e) => ccSet.add(e));
    });

    const toList = Array.from(toSet);
    const ccList = Array.from(ccSet).filter((e) => !toSet.has(e));
    return { toList, ccList };
  },

  /**
   * Compute read-only preview of what Live Production recipients would receive (displayed in Test Mode banners only; never emailed)
   */
  resolveLiveRecipientsPreview({
    emailType = 'new_rma',
    report = null,
    reports = [],
    allReports = [],
    catalogProducts = [],
    includeFollowUpRecipients = false,
    excludeSuppliers = false,
    blockedSupplierEmails = null
  } = {}) {
    const effectiveReports = Array.isArray(reports) && reports.length > 0 ? reports : (report ? [report] : []);
    const primaryReport = report || effectiveReports[0] || {};
    const profileKey = resolveEmailProfileKey(emailType);
    const liveCfg = this.resolveCompanyConfig(primaryReport, profileKey, false);
    const blocked = blockedSupplierEmails instanceof Set ? blockedSupplierEmails : new Set();

    let liveInternalTo = [...(liveCfg.toList || [])];
    let liveInternalCc = [...(liveCfg.baseCcList || [])];

    if (includeFollowUpRecipients) {
      const liveNewRma = this.resolveCompanyConfig(primaryReport, 'new_rma', false);
      const liveFollowUp = this.getEmailProfile('supplier_followup', false);
      liveInternalTo = Array.from(new Set([
        ...liveInternalTo,
        ...(liveNewRma.toList || []),
        ...splitEmailList(liveFollowUp?.toList ?? liveFollowUp?.toEmail)
      ]));
      liveInternalCc = Array.from(new Set([
        ...liveInternalCc,
        ...(liveNewRma.baseCcList || []),
        ...splitEmailList(liveFollowUp?.ccList)
      ]));
    }

    const aeEmails = [];
    effectiveReports.forEach((r) => {
      const ae = String(r?.ae_email || r?.aeEmail || '').trim().toLowerCase();
      if (ae && ae.includes('@')) aeEmails.push(ae);
    });

    let supplierToList = [];
    let supplierCcList = [];
    const hasSupplierOutboundReport = effectiveReports.some((rep) => rep?.rma_type === 'supplier_outbound');
    if (includeFollowUpRecipients && !excludeSuppliers && hasSupplierOutboundReport) {
      // Look up Live Supplier Directory contacts ONLY for supplier_outbound reports (never Customer Hub, never Test Supplier emails)
      const liveDir = this._readCachedSupplierDirectory(false);
      const liveDirMap = new Map();
      liveDir.forEach((ent) => {
        const k = normalizeSupplierDirectoryKey(ent?.supplier_name || ent?.supplierName);
        if (k) {
          liveDirMap.set(k, {
            to: splitEmailList(ent.email_to),
            cc: splitEmailList(ent.email_cc)
          });
        }
      });
      const supNames = new Set();
      effectiveReports.forEach((rep) => {
        if (rep?.rma_type !== 'supplier_outbound') return;
        const puSup = rep?.ai_document_metadata?.supplier_pickup?.supplier_name;
        if (puSup && isRealSupplierName(puSup)) supNames.add(puSup);
        if (rep?.supplier_name && isRealSupplierName(rep.supplier_name)) {
          supNames.add(rep.supplier_name);
        }
      });
      const sTo = new Set();
      const sCc = new Set();
      supNames.forEach((name) => {
        const hit = liveDirMap.get(normalizeSupplierDirectoryKey(name));
        if (hit) {
          hit.to.forEach((e) => sTo.add(e));
          hit.cc.forEach((e) => sCc.add(e));
        }
      });
      supplierToList = Array.from(sTo);
      supplierCcList = Array.from(sCc).filter((e) => !sTo.has(e));
    }

    if (excludeSuppliers) {
      liveInternalTo = liveInternalTo.filter((e) => !blocked.has(e));
      if (liveInternalTo.length === 0) {
        liveInternalTo = DEFAULT_RECIPIENTS.toList.filter((e) => !blocked.has(e));
      }
      liveInternalCc = [...liveInternalCc, ...aeEmails].filter((e) => !blocked.has(e) && !liveInternalTo.includes(e));
      return {
        toList: Array.from(new Set(liveInternalTo)),
        ccList: Array.from(new Set(liveInternalCc)),
        supplierToList: [],
        supplierCcList: []
      };
    }

    const finalLiveTo = supplierToList.length > 0
      ? supplierToList
      : (liveInternalTo.length > 0 ? liveInternalTo : [...DEFAULT_RECIPIENTS.toList]);
    const liveToSet = new Set(finalLiveTo);
    const finalLiveCc = Array.from(new Set([
      ...(supplierToList.length > 0 ? [...supplierCcList, ...liveInternalTo] : []),
      ...liveInternalCc,
      ...aeEmails
    ])).filter((e) => !liveToSet.has(e));

    return {
      toList: finalLiveTo,
      ccList: finalLiveCc,
      supplierToList,
      supplierCcList
    };
  },

  /**
   * Determine if Test Mode Sandbox delivery must be enforced for a record or current session
   */
  resolveTestModeActive(record, explicitIsTestMode = false) {
    const currentUser = typeof window !== 'undefined' ? authService.getCurrentUser() : null;
    const isTestModeEligibleStaff = Boolean(
      currentUser && ['super_admin', 'admin', 'inventory_staff'].includes(currentUser.role)
    );
    let hasActiveTestInvite = false;
    try {
      const rawGate = typeof window !== 'undefined' ? localStorage.getItem('rma_portal_gate_session') : null;
      if (rawGate) {
        const parsedGate = JSON.parse(rawGate);
        if (parsedGate?.is_test === true && (!parsedGate.expires_at || new Date(parsedGate.expires_at) > new Date())) {
          hasActiveTestInvite = true;
        }
      }
    } catch {}

    return Boolean(
      isTestRecord(record) ||
      hasActiveTestInvite ||
      (isTestModeEligibleStaff && (
        explicitIsTestMode ||
        (typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true')
      ))
    );
  },

  /**
   * Safely extract real remote proof photo URLs from an RMA report (tolerates legacy/malformed string fields).
   * Strictly rejects raw `data:image/...` base64 strings so email JSON payloads never bloat past
   * Vercel's 4.5 MB limit and emails never show photos that failed to persist to the Admin database.
   */
  _extractSafeReportPhotos(report) {
    if (!report || typeof report !== 'object') return [];
    const isValidPhotoSrc = (s) => /^https?:\/\//i.test(String(s || '').trim());
    let raw = report.photos;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed);
          raw = Array.isArray(parsed) ? parsed : [];
        } catch {
          raw = [];
        }
      } else if (isValidPhotoSrc(trimmed)) {
        raw = [trimmed];
      } else {
        raw = [];
      }
    }
    if (!Array.isArray(raw) || raw.length === 0) {
      if (Array.isArray(report.photo_urls) && report.photo_urls.length > 0) {
        raw = report.photo_urls;
      } else if (typeof report.photo_url === 'string' && isValidPhotoSrc(report.photo_url)) {
        raw = [report.photo_url.trim()];
      } else {
        raw = [];
      }
    }
    return getRealPhotos(raw).filter(isValidPhotoSrc);
  },

  /**
   * Pure synchronous preview of the exact target recipients, mode, subject, and attachments
   * used by `sendRMANotification(report, isTestMode, options)`.
   */
  previewInitialRmaEmailRecipients(report, isTestMode = false, options = {}) {
    const safeReport = report && typeof report === 'object' ? report : {};
    const testActive = this.resolveTestModeActive(safeReport, isTestMode);
    const config = this.resolveCompanyConfig(safeReport, 'new_rma', testActive);
    const customRecipients = options?.customRecipients || safeReport?.customRecipients || null;
    const sandboxEmail = this.getTestSandboxEmail();

    const resolvedToList = customRecipients && (Array.isArray(customRecipients.toList) || customRecipients.toEmail)
      ? splitEmailList(customRecipients.toList ?? customRecipients.toEmail)
      : config.toList;
    const toList = resolvedToList.length > 0
      ? resolvedToList
      : (testActive ? [sandboxEmail] : [...DEFAULT_RECIPIENTS.toList]);
    const toEmail = toList.join(', ');

    const resolvedBaseCc = customRecipients && Array.isArray(customRecipients.ccList)
      ? splitEmailList(customRecipients.ccList)
      : config.baseCcList;

    // Assemble CC list: NEVER merge Live Customer AE email into Test Mode recipients!
    const toSet = new Set(toList);
    const ccSet = new Set(resolvedBaseCc.filter((e) => !toSet.has(e)));
    if (!testActive && safeReport.ae_email && String(safeReport.ae_email).includes('@')) {
      const cleanAe = String(safeReport.ae_email).trim().toLowerCase();
      if (!toSet.has(cleanAe)) ccSet.add(cleanAe);
    }
    const ccList = Array.from(ccSet);

    const rawSubject = `${safeReport.rma_number || 'RMA-PENDING'}`;
    const subject = formatTestEmailSubject(rawSubject, testActive);
    const photos = this._extractSafeReportPhotos(safeReport);

    return {
      testActive,
      config,
      sandboxEmail,
      toList,
      toEmail,
      ccList,
      subject,
      photos,
      photoCount: photos.length,
      hasXlsxMirror: true
    };
  },

  /**
   * Format single-item expiry date strictly as (YYYY-MM-DD) for email HTML and plain-text fallbacks
   */
  formatExpiryForEmail(report) {
    const rawExpiry =
      report?.expiry_date ||
      report?.ai_document_metadata?.expiry_date ||
      '';
    const formatted = formatDateYmd(rawExpiry) || 'Not specified';
    return {
      html: escapeEmailHtml(formatted),
      text: formatted
    };
  },

  /**
   * Build clean, modern HTML email notification body
   */
  generateEmailHtml(report, config, isTestMode = false, editorContext = null) {
    const rmaNumber = report.rma_number || 'RMA-PENDING';
    const itemName = report.name || `Unidentified Item (${report.barcode})`;
    const reporter = report.reporter_name || report.reported_by || 'Warehouse Staff';
    const contact = report.reporter_contact || 'N/A';
    const expiryInfo = this.formatExpiryForEmail(report);
    const photos = this._extractSafeReportPhotos(report);
    const followUpCfg = this.getDailyFollowUpConfig();
    const wf = computeFourStepWorkflow(report, [], {
      customerFollowUpDefaultEnabled: followUpCfg.customerFollowUpDefaultEnabled,
      testStepIntervalSeconds: (isTestMode || isTestRecord(report)) ? followUpCfg.testStepIntervalSeconds : 0,
      directory: this._readCachedSupplierDirectory(Boolean(isTestMode || isTestRecord(report)))
    });

    const gpsAddress = getGpsAddressDisplay(report);
    const mapUrl = getGpsMapUrl(report);
    const hasGps = Boolean(mapUrl || gpsAddress);
    const gpsAccNote = report.gps_accuracy ? ` (${Number(report.gps_accuracy).toFixed(0)}m accuracy)` : '';
    const editUrl = editorContext?.editUrl || '';
    const editorAuthorizedEmail = editorContext?.editorAuthorizedEmail || '';
    const editorAuthorizedEmails = Array.isArray(editorContext?.editorAuthorizedEmails) && editorContext.editorAuthorizedEmails.length > 0
      ? editorContext.editorAuthorizedEmails
      : (editorAuthorizedEmail ? [editorAuthorizedEmail] : [config.toEmail]);

    const testBannerHtml = isTestMode
      ? `
        <div style="background: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; font-weight: 700; font-size: 13px;">
          🧪 TEST MODE ACTIVE: Safe Sandbox Delivery. Live delivery to real staff and customers was safely bypassed.
        </div>`
      : '';

    const isSupplierReport = report?.rma_type === 'supplier_outbound';
    const statusDate = formatMonthDayYear(report.created_at || new Date());
    const receivingMeta = getReceivingLookupMeta(report);
    const receivingDeliveredYmd = isSupplierReport
      ? formatReceivingDeliveredDateYmd(getReceivingDeliveredAt(report))
      : '';
    const effectivePoNumber = String(report.po_number || (isSupplierReport && isRealSupplierName(report.supplier_name || report.supplierName) ? receivingMeta?.po_number : '') || '').trim();
    const greetingTarget = isSupplierReport
      ? (report.supplier_name && isRealSupplierName(report.supplier_name) ? report.supplier_name : (config.companyName || 'Team'))
      : (report.store_branch || config.companyName || 'Team');

    const introHtml = `A new RMA return report <strong>${escapeEmailHtml(rmaNumber)}</strong> has been filed (${escapeEmailHtml(formatDateTimeYmdHm(report.created_at || new Date()))}).`;

    const detailRows = [
      ['Status', `${escapeEmailHtml(statusDate)} - Step 1 RMA Filed`],
      ['RMA Number', `<span style="font-family: monospace; font-weight: 800; color: #1e3a8a;">${escapeEmailHtml(rmaNumber)}</span>`],
      ['Return Defect', `<span style="color: #be123c; font-weight: 700;">${escapeEmailHtml(report.reason || 'Damaged / Defective')}</span>${report.explanation ? ` — ${escapeEmailHtml(report.explanation)}` : ''}`],
      ['Product Name', escapeEmailHtml(itemName)],
      ['Barcode / QR', `<span style="font-family: monospace;">${escapeEmailHtml(report.barcode || 'N/A')}</span>`],
      ...(report.code ? [['SKU / Item Code', `<span style="font-family: monospace;">${escapeEmailHtml(report.code)}</span>`]] : []),
      ['Return Quantity', `<strong>${escapeEmailHtml(String(report.quantity || 1))} ${escapeEmailHtml(report.unit_name || report.unit || 'pc')}</strong>`],
      ['Expiry Date (YYYY-MM-DD)', expiryInfo.html],
      ...(isSupplierReport ? [['Supplier / Brand', escapeEmailHtml(report.supplier_name || report.supplierName || 'Pending Assignment')]] : []),
      ...(isSupplierReport && receivingDeliveredYmd
        ? [['Delivered Date (YYYY-MM-DD)', `<span style="font-family: monospace; font-weight: 700; color: #0f766e;">${escapeEmailHtml(receivingDeliveredYmd)}</span>`]]
        : []),
      ...(isSupplierReport && effectivePoNumber
        ? [['PO Number', `<span style="font-family: monospace; font-weight: 700; color: #92400e;">${escapeEmailHtml(effectivePoNumber)}</span>`]]
        : []),
      ...((report.si_number || report.dr_number || effectivePoNumber)
        ? [['Commercial Docs', `<span style="font-family: monospace; font-size: 12px;">${[
            report.si_number ? `SI: ${escapeEmailHtml(report.si_number)}` : '',
            report.dr_number ? `DR: ${escapeEmailHtml(report.dr_number)}` : '',
            effectivePoNumber ? `PO: ${escapeEmailHtml(effectivePoNumber)}` : ''
          ].filter(Boolean).join(' • ')}</span>`]]
        : []),
      ...(report.rma_type !== 'supplier_outbound' && report.store_branch
        ? [['Store / Branch', escapeEmailHtml(report.store_branch)]]
        : []),
      ...(report.warehouse_location
        ? [['Warehouse Location', escapeEmailHtml(report.warehouse_location)]]
        : []),
      ...(report.batch_lot_number
        ? [['Batch / Lot #', `<span style="font-family: monospace;">${escapeEmailHtml(report.batch_lot_number)}</span>`]]
        : []),
      ['Customer AE', (report.ae_name || report.ae_email)
        ? `<strong style="color: #1e40af;">${escapeEmailHtml(report.ae_name || 'Assigned AE')}</strong>${report.ae_email ? ` <span style="font-family: monospace; font-size: 11px; color: #475569;">(${escapeEmailHtml(report.ae_email)})</span>` : ''}`
        : '<span style="color: #94a3b8; font-style: italic;">Pending Admin Assignment (1st Intake)</span>'],
      ['Reported By', `${escapeEmailHtml(reporter)} (<span style="font-family: monospace;">${escapeEmailHtml(contact)}</span>)`],
      ['Submission Date (YYYY-MM-DD HH:mm)', escapeEmailHtml(formatDateTimeYmdHm(report.created_at || new Date()))],
      ...(hasGps
        ? [['GPS Location', mapUrl
            ? `<a href="${escapeEmailHtml(mapUrl)}" target="_blank" style="color: #2563eb; text-decoration: underline;">📍 ${escapeEmailHtml(gpsAddress || 'View on Google Maps')}${escapeEmailHtml(gpsAccNote)} ↗</a>`
            : `<span>📍 ${escapeEmailHtml(gpsAddress)}${escapeEmailHtml(gpsAccNote)}</span>`]]
        : [])
    ];

    const calloutHtml = `
      <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
        <tbody>
          ${detailRows.map(([lbl, valHtml]) => `
            <tr>
              <td style="padding: 4px 10px 4px 0; color: #64748b; font-weight: 600; width: 36%; vertical-align: top;">${lbl}:</td>
              <td style="padding: 4px 0; color: #0f172a;">${valHtml}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      ${isSupplierReport ? renderIncidentWorkflowBulletsHtml(wf) : ''}
    `;

    const itemsRows = [{
      name: itemName,
      code: report.code,
      barcode: report.barcode,
      quantity: report.quantity || 1,
      unit_name: report.unit_name || report.unit || 'pc',
      price: report.price,
      price_with_vat: report.price_with_vat,
      reason: report.reason || 'Damaged / Defective',
      explanation: report.explanation || '',
      expiry_date: report.expiry_date,
      supplier_name: report.supplier_name || report.supplierName || '',
      batch_lot_number: report.batch_lot_number,
      si_number: report.si_number,
      dr_number: report.dr_number,
      po_number: report.po_number
    }];

    const itemsHtml = `
      <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin: 16px 0 6px;">
        Item for Return
      </div>
      <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
        <thead>
          <tr>
            <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px;">RMA Serial / Ref #</th>
            <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px;">Item / SKU / Barcode</th>
            <th style="background: #0f172a; color: #ffffff; text-align: right; padding: 8px; font-size: 11px;">Qty</th>
            <th style="background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px;">Reason &amp; Docs</th>
          </tr>
        </thead>
        <tbody>
          ${itemsRows.map((it) => {
            const itSup = isSupplierReport ? (it.supplier_name || it.supplierName || it.supplier || '') : '';
            const supBadge = (isSupplierReport && isRealSupplierName(itSup)) ? ` • Supplier: ${escapeEmailHtml(itSup)}` : '';
            const itSku = it.code && it.code !== it.barcode ? `SKU: ${escapeEmailHtml(it.code)}` : '';
            const itBc = it.barcode ? `BC: ${escapeEmailHtml(it.barcode)}` : '';
            const itExp = formatDateYmd(it.expiry_date) || 'N/A';
            const itLot = it.batch_lot_number ? ` • Lot: ${escapeEmailHtml(it.batch_lot_number)}` : '';
            const itDocs = [
              it.si_number ? `SI: ${escapeEmailHtml(it.si_number)}` : '',
              it.dr_number ? `DR: ${escapeEmailHtml(it.dr_number)}` : '',
              it.po_number ? `PO: ${escapeEmailHtml(it.po_number)}` : ''
            ].filter(Boolean).join(' • ');
            const itVatPrice = Number(it.price_with_vat || it.price || 0);
            const itQty = Number(it.quantity) || 1;
            const priceBadge = itVatPrice > 0 ? `₱${(itVatPrice * itQty).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';
            return `
              <tr>
                <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-size: 11px; font-weight: 700; color: #334155; white-space: nowrap;">${escapeEmailHtml(rmaNumber)}</td>
                <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">
                  <div style="font-weight: 700; color: #0f172a;">${escapeEmailHtml(it.name || it.productName || it.barcode || 'Item')}</div>
                  <div style="font-size: 11px; color: #64748b; font-family: monospace;">
                    ${[itSku, itBc].filter(Boolean).join(' • ')}${supBadge} • Exp: ${escapeEmailHtml(itExp)}${itLot}
                  </div>
                </td>
                <td style="padding: 8px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 800; font-family: monospace; white-space: nowrap;">
                  <div>${itQty} ${escapeEmailHtml(it.unit_name || it.unit || 'pc')}</div>
                  ${priceBadge ? `<div style="font-size: 11px; color: #047857;">${escapeEmailHtml(priceBadge)}</div>` : ''}
                </td>
                <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">
                  <div style="font-weight: 700; color: #be123c;">${escapeEmailHtml(it.reason || report.reason || 'Damaged')}</div>
                  ${it.explanation ? `<div style="font-size: 11px; color: #475569; margin-top: 2px;">${escapeEmailHtml(it.explanation)}</div>` : ''}
                  ${itDocs ? `<div style="font-size: 11px; color: #4f46e5; font-family: monospace; margin-top: 2px;">${itDocs}</div>` : ''}
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
    `;

    const editBoxHtml = editUrl
      ? `
        <div style="text-align: center; margin: 20px 0 16px; padding: 16px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px;">
          <div style="font-size: 11px; font-weight: 800; color: #1e40af; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 10px;">
            Update Supplier, Pricing, Expiry Date, or Commercial Documents (SI / DR / PO)
          </div>
          <a href="${escapeEmailHtml(editUrl)}" target="_blank" style="display: inline-block; padding: 11px 22px; background: #2563eb; color: #ffffff !important; text-decoration: none; border-radius: 8px; font-size: 13px; font-weight: 800;">
            ✏️ Edit RMA Details &amp; Documents
          </a>
          <div style="font-size: 11px; color: #475569; margin-top: 10px; line-height: 1.4;">
            🔒 Protected by Pingcon Google Identity Lock for ${
              editorAuthorizedEmails.length > 1
                ? `all authorized To &amp; CC recipients (<strong style="font-family: monospace; color: #0f172a;">${escapeEmailHtml(editorAuthorizedEmails.join(', '))}</strong>)`
                : `<strong style="font-family: monospace; color: #0f172a;">${escapeEmailHtml(editorAuthorizedEmails[0] || config.toEmail)}</strong>`
            } • No expiry (revocable anytime by Admin)
          </div>
        </div>`
      : '';

    const photosSectionHtml = photos.length > 0
      ? `
        <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; margin: 18px 0 8px;">Proof Photos (${photos.length})</div>
        ${photos.map((p, idx) => `
          <div style="margin-bottom: 14px; text-align: center;">
            <img src="${escapeEmailHtml(p)}" alt="Proof Photo ${idx + 1}" style="max-width: 100%; max-height: 360px; width: auto; height: auto; border-radius: 10px; border: 1px solid #cbd5e1; display: inline-block;" />
            <div style="font-size: 11px; color: #64748b; margin-top: 4px; font-weight: 700;">Photo ${idx + 1} of ${photos.length}</div>
          </div>
        `).join('')}`
      : '';

    return renderIncidentEmailShell({
      testBannerHtml,
      greeting: `Hello ${escapeEmailHtml(greetingTarget)},`,
      introHtml,
      calloutHtml,
      itemsHtml,
      extraHtml: editBoxHtml + photosSectionHtml,
      closingHtml: '<p style="margin: 0;">Thank you for your cooperation.</p>',
      footerNote: `This is an official system-generated notice. Keep it for your records. • Sender: ${escapeEmailHtml(config.senderEmail)} • Intended Recipient: ${escapeEmailHtml(config.toEmail)}`
    });
  },

  /**
   * Dispatch email notification for a newly submitted RMA report (or manual admin resend)
   */
  async sendRMANotification(report, isTestMode = false, options = {}) {
    if (!report) return { success: false, error: 'No report data provided' };

    const preview = this.previewInitialRmaEmailRecipients(report, isTestMode, options);
    const {
      testActive,
      config,
      sandboxEmail,
      toList,
      toEmail,
      ccList: finalCcList,
      subject,
      photos
    } = preview;

    try {
      const editorAuthorizedEmails = Array.from(new Set(
        [...toList, ...finalCcList]
          .map((e) => String(e || '').trim().toLowerCase())
          .filter((e) => e.includes('@'))
      ));
      if (testActive && editorAuthorizedEmails.length === 0 && sandboxEmail) {
        editorAuthorizedEmails.push(sandboxEmail);
      }
      const editorAuthorizedEmail = editorAuthorizedEmails[0] || (testActive ? sandboxEmail : toList[0]);

      let editUrl = '';
      if (report.rma_number && editorAuthorizedEmails.length > 0) {
        try {
          const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://rma.pingconmarketing.com';
          const editorInvite = await withTimeout(
            inviteService.createInvite({
              streamType: 'rma_editor',
              authorizedEmail: editorAuthorizedEmail,
              authorizedEmails: editorAuthorizedEmails,
              rmaNumber: report.rma_number,
              entityName: report.rma_number,
              noExpiry: true,
              durationUnit: 'permanent',
              createdBy: options?.isManualResend ? (options?.actorName || 'Manual RMA Alert Resend') : 'Automated New RMA Alert',
              isTest: testActive
            }),
            4000,
            'Editor invite generation'
          );
          if (editorInvite?.token) {
            editUrl = `${baseUrl}/intake?token=${encodeURIComponent(editorInvite.token)}&editRma=${encodeURIComponent(report.rma_number)}${testActive ? '&mode=test' : ''}`;
          }
        } catch (invErr) {
          console.warn('Non-blocking notice generating RMA editor email link:', invErr?.message || invErr);
        }
      }

      const htmlBody = this.generateEmailHtml(report, config, testActive, { editUrl, editorAuthorizedEmail, editorAuthorizedEmails });

      // Attach mirror .xlsx worksheet + proof images so recipients can inspect or reply with edits
      const photoAttachments = photos.map((p, idx) => ({
        filename: `proof_photo_${idx + 1}.jpg`,
        path: p
      }));
      let xlsxMirrorAttachment = null;
      try {
        let activeSupplierDirectory = [];
        try {
          activeSupplierDirectory = await withTimeout(
            supplierDirectoryService.loadDirectory({ isTestMode: Boolean(testActive) }),
            3000,
            'Supplier directory load'
          );
        } catch {
          activeSupplierDirectory = supplierDirectoryService.getCachedDirectory({ isTestMode: Boolean(testActive) }) || [];
        }
        xlsxMirrorAttachment = buildRmaAlertXlsxAttachment(report, {
          subject,
          editUrl,
          resolvedRecipients: { toList, ccList: finalCcList },
          supplierDirectory: activeSupplierDirectory
        });
      } catch (xlsxErr) {
        console.warn('Notice generating RMA alert mirror .xlsx attachment:', xlsxErr?.message || xlsxErr);
      }
      const attachments = xlsxMirrorAttachment
        ? [xlsxMirrorAttachment, ...photoAttachments]
        : photoAttachments;

      console.log(`[RMA Email Dispatch] (TestMode: ${testActive}) Sending from "${config.senderEmail}" to "${toEmail}", CC: [${finalCcList.join(', ')}] with ${attachments.length} attachments`);

      const expiryInfo = this.formatExpiryForEmail(report);
      const isSupplierForText = report?.rma_type === 'supplier_outbound';
      const textSupplierName = isSupplierForText ? (report.supplier_name || report.supplierName || 'Pending Assignment') : '';
      const textDeliveredYmd = isSupplierForText ? formatReceivingDeliveredDateYmd(getReceivingDeliveredAt(report)) : '';
      const textPoNum = String(report.po_number || (isSupplierForText && isRealSupplierName(textSupplierName) ? getReceivingLookupMeta(report)?.po_number : '') || '').trim();
      const supplierTextSegment = isSupplierForText
        ? ` Supplier: ${textSupplierName}.${textDeliveredYmd ? ` Delivered Date: ${textDeliveredYmd}.` : ''}${textPoNum ? ` PO Number: ${textPoNum}.` : ''}`
        : '';

      const emailPayloadJson = JSON.stringify({
        from: config.senderEmail,
        replyTo: config.senderEmail,
        fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
        to: toEmail,
        cc: finalCcList,
        subject,
        html: htmlBody,
        isTestMode: testActive,
        isTestModeExplicitRecipients: testActive,
        ...(testActive ? {
          liveRecipientsPreview: this.resolveLiveRecipientsPreview({
            emailType: 'new_rma',
            report
          })
        } : {}),
        emailType: 'new_rma',
        sandboxEmail,
        attachments,
        text: `${testActive ? '[TEST] ' : ''}New RMA Return: ${report.rma_number || 'RMA-PENDING'} for ${report.name || report.barcode || 'Item'}.${supplierTextSegment} Reason: ${report.reason || 'Damaged / Defective'}. Expiry Date (YYYY-MM-DD): ${expiryInfo.text}. Reported by: ${report.reporter_name || report.reported_by || 'Warehouse Staff'}. Customer AE: ${report.ae_name || 'N/A'}${editUrl ? `\n\nEdit RMA Details & Documents (${editorAuthorizedEmails.join(', ')} • No Expiry): ${editUrl}` : ''}`
      });

      const baseMeta = {
        resolvedToList: toList,
        resolvedCcList: finalCcList,
        testMode: testActive,
        subject,
        photoCount: photoAttachments.length,
        hasXlsxMirror: Boolean(xlsxMirrorAttachment)
      };

      const maxEmailAttempts = options?.disableRetry ? 1 : 3;
      const sendResult = await retryWithBackoff(
        async () => {
          const res = await fetchWithTimeout(
            '/api/send-email',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: emailPayloadJson
            },
            25000,
            'RMA alert email dispatch'
          );

          if (!res.ok) {
            const errorText = await res.text().catch(() => '');
            const httpErr = new Error(errorText || `HTTP ${res.status}`);
            httpErr.status = res.status;
            if (isTransientNetworkError(httpErr, res.status)) {
              throw httpErr;
            }
            return {
              ...baseMeta,
              success: false,
              error: errorText || `HTTP ${res.status}`
            };
          }

          const result = await res.json();
          console.log('Email notification dispatch result:', result);
          const isOk = Boolean(result?.success);
          if (!isOk && isTransientNetworkError({ message: result?.error || result?.message })) {
            const transientErr = new Error(result?.error || result?.message || 'Transient SMTP delivery error');
            transientErr.retryable = true;
            throw transientErr;
          }
          return {
            ...baseMeta,
            ...result,
            success: isOk,
            error: isOk ? null : (result?.error || result?.message || 'Email delivery failed')
          };
        },
        {
          maxAttempts: maxEmailAttempts,
          baseDelayMs: 1000,
          maxDelayMs: 4000,
          shouldRetry: (err) => isTransientNetworkError(err)
        }
      );

      return sendResult;
    } catch (err) {
      console.warn('Non-blocking error dispatching RMA email notification:', err.message);
      return {
        resolvedToList: toList,
        resolvedCcList: finalCcList,
        testMode: testActive,
        subject,
        photoCount: photos.length,
        hasXlsxMirror: false,
        success: false,
        error: err?.message || 'Email dispatch failed'
      };
    }
  },

  /**
   * Build clean, modern HTML email notification for product catalog update
   */
  generateProductEmailHtml(product, config, isNew, editorName, isTestMode = false) {
    const title = isNew ? 'New Catalog Product Added' : 'Product Details Updated';
    const badgeText = isNew ? 'NEW PRODUCT' : 'CATALOG UPDATE';
    const hasPhoto = Boolean(product.imageUrl || product.image_url);
    const photoSrc = product.imageUrl || product.image_url;

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
          .container { max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
          .header { background: #0f172a; padding: 24px 28px; color: #ffffff; }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; background: #3b82f6; color: #ffffff; margin-bottom: 8px; }
          .title { margin: 0; font-size: 20px; font-weight: 800; line-height: 1.3; }
          .content { padding: 28px; }
          .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin-bottom: 20px; }
          .grid { display: table; width: 100%; border-collapse: collapse; }
          .row { display: table-row; }
          .col-label { display: table-cell; width: 35%; padding: 6px 0; font-size: 12px; color: #64748b; font-weight: 600; }
          .col-val { display: table-cell; padding: 6px 0; font-size: 13px; color: #0f172a; font-weight: 700; }
          .section-title { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; margin: 20px 0 10px; border-bottom: 2px solid #f1f5f9; padding-bottom: 6px; }
          .ae-box { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; border-radius: 10px; padding: 12px 16px; margin: 12px 0; font-size: 13px; }
          .photo-box { text-align: center; margin: 16px 0; }
          .photo-box img { max-width: 240px; max-height: 240px; object-fit: contain; border-radius: 12px; border: 1px solid #cbd5e1; }
          .btn { display: inline-block; padding: 10px 20px; background: #2563eb; color: #ffffff !important; text-decoration: none; border-radius: 10px; font-size: 13px; font-weight: 800; margin-top: 14px; }
          .footer { background: #f1f5f9; padding: 16px 28px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <span class="badge">${isTestMode ? `[TEST] ${badgeText}` : badgeText}</span>
            <h1 class="title">${isTestMode ? '[TEST] ' : ''}${title}: ${product.name}</h1>
            <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;">Verified Catalog Master Record Update</div>
          </div>
          
          <div class="content">
            ${isTestMode ? `
            <div style="background: #fef3c7; border: 2px dashed #f59e0b; color: #92400e; padding: 12px 16px; border-radius: 12px; margin-bottom: 20px; font-weight: 700; font-size: 13px;">
              🧪 TEST MODE ACTIVE: Safe Sandbox Delivery. Live delivery was safely bypassed.
            </div>
            ` : ''}

            <div class="section-title">Product Information</div>
            <div class="card">
              <div class="grid">
                <div class="row">
                  <div class="col-label">Product Name:</div>
                  <div class="col-val">${product.name}</div>
                </div>
                <div class="row">
                  <div class="col-label">Barcode / QR:</div>
                  <div class="col-val" style="font-family: monospace;">${product.barcode}</div>
                </div>
                ${product.code ? `
                <div class="row">
                  <div class="col-label">SKU / Item Code:</div>
                  <div class="col-val" style="font-family: monospace;">${product.code}</div>
                </div>` : ''}
                <div class="row">
                  <div class="col-label">Net Price:</div>
                  <div class="col-val">₱${Number(product.price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                </div>
                <div class="row">
                  <div class="col-label">Price w/ VAT:</div>
                  <div class="col-val" style="color: #059669;">₱${Number(product.priceWithVat || product.price_with_vat || product.price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                </div>
                <div class="row">
                  <div class="col-label">Supplier:</div>
                  <div class="col-val">${product.supplierName || product.supplier_name || 'Savemore'}</div>
                </div>
                <div class="row">
                  <div class="col-label">Unit:</div>
                  <div class="col-val">${product.unitName || product.unit_name || 'pc'}</div>
                </div>
              </div>
            </div>

            ${hasPhoto ? `
            <div class="section-title">Reference Product Photo</div>
            <div class="photo-box">
              <img src="${photoSrc}" alt="${product.name}" />
            </div>` : ''}

            <div style="font-size: 12px; color: #64748b; margin-top: 16px;">
              Modified by: <strong>${escapeEmailHtml(editorName || 'Admin')}</strong> on ${formatDateTimeYmdHm(new Date())} (YYYY-MM-DD HH:mm)
            </div>
          </div>

          <div class="footer">
            Sender: ${config.senderEmail} • Dispatched by Pingcon RMA Portal
          </div>
        </div>
      </body>
      </html>
    `;
  },

  /**
   * Dispatch email notification after a product is edited, created, or verified
   */
  async sendProductUpdateNotification({ product, isNew = false, editorName = 'Admin', customRecipients = null }, isTestMode = false) {
    if (!product) return { success: false, error: 'No product data' };

    const currentUser = typeof window !== 'undefined' ? authService.getCurrentUser() : null;
    const isSuperAdmin = currentUser?.role === 'super_admin';
    let hasActiveTestInvite = false;
    try {
      const rawGate = typeof window !== 'undefined' ? localStorage.getItem('rma_portal_gate_session') : null;
      if (rawGate) {
        const parsedGate = JSON.parse(rawGate);
        if (parsedGate?.is_test === true && (!parsedGate.expires_at || new Date(parsedGate.expires_at) > new Date())) {
          hasActiveTestInvite = true;
        }
      }
    } catch {}

    const testActive = Boolean(
      isTestRecord(product) ||
      hasActiveTestInvite ||
      (isSuperAdmin && (
        isTestMode ||
        (typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true')
      ))
    );

    try {
      const config = this.resolveCompanyConfig(product, 'product_update', testActive);
      const sandboxEmail = this.getTestSandboxEmail();
      const resolvedToList = customRecipients && (Array.isArray(customRecipients.toList) || customRecipients.toEmail)
        ? splitEmailList(customRecipients.toList ?? customRecipients.toEmail)
        : config.toList;
      const toList = resolvedToList.length > 0
        ? resolvedToList
        : (testActive ? [sandboxEmail] : [...DEFAULT_RECIPIENTS.toList]);
      const toEmail = toList.join(', ');

      const resolvedBaseCc = customRecipients && Array.isArray(customRecipients.ccList)
        ? splitEmailList(customRecipients.ccList)
        : config.baseCcList;

      // Assemble CC list: NEVER merge Live Customer AE email when Test Mode is active
      const toSet = new Set(toList);
      const ccSet = new Set(resolvedBaseCc.filter((e) => !toSet.has(e)));
      const aeEmail = product.aeEmail || product.ae_email;
      if (!testActive && aeEmail && aeEmail.includes('@')) {
        const cleanAe = aeEmail.trim().toLowerCase();
        if (!toSet.has(cleanAe)) ccSet.add(cleanAe);
      }
      const finalCcList = Array.from(ccSet);

      const rawSubject = `[Product Catalog] ${isNew ? 'New Product Added' : 'Product Details Updated'}: ${product.name} (${product.barcode})`;
      const subject = formatTestEmailSubject(rawSubject, testActive);

      const htmlBody = this.generateProductEmailHtml(product, config, isNew, editorName, testActive);

      console.log(`[Product Update Email] (TestMode: ${testActive}) Dispatching from "${config.senderEmail}" to "${toEmail}", CC: [${finalCcList.join(', ')}]`);

      const res = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: config.senderEmail,
          fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
          to: toEmail,
          cc: finalCcList,
          subject,
          html: htmlBody,
          isTestMode: testActive,
          isTestModeExplicitRecipients: testActive,
          ...(testActive ? {
            liveRecipientsPreview: this.resolveLiveRecipientsPreview({
              emailType: 'product_update',
              report: product
            })
          } : {}),
          emailType: 'product_update',
          sandboxEmail,
          text: `${testActive ? '[TEST] ' : ''}Product ${isNew ? 'Added' : 'Updated'}: ${product.name} (${product.barcode}). SKU: ${product.code || 'N/A'}. AE: ${product.aeName || product.ae_name || 'N/A'}`
        })
      });

      if (!res.ok) {
        const errorText = await res.text();
        console.warn('send-email response was not ok:', res.status, errorText);
        return { success: false, error: errorText };
      }

      const result = await res.json();
      return result;
    } catch (err) {
      console.warn('Non-blocking error dispatching product email notification:', err.message);
      return { success: false, error: err.message };
    }
  },

  /**
   * Build HTML body for the 4 lifecycle events:
   * - 'scrapped' | 'restocked' | 'pickup_debit_claim' | 'pickup_replacement'
   */
  generateLifecycleEmailHtml({
    eventType,
    report,
    reports = [],
    allReports = [],
    catalogProducts = [],
    config,
    actorName = '',
    isTestMode = false,
    pickupPhotoGroups = [],
    pickupPhotoEntries = [],
    intakePhotos = [],
    pdfAttachedFilename = null
  }) {
    const effectiveReports = Array.isArray(reports) && reports.length > 0 ? reports : (report ? [report] : []);
    const primaryReport = report || effectiveReports[0] || {};
    const isBatch = effectiveReports.length > 1;
    const isDebitClaimEvent = eventType === 'pickup_debit_claim';
    const isCustomerStream = primaryReport.rma_type !== 'supplier_outbound';
    const rmaNumbersList = Array.from(new Set(
      effectiveReports.map((r) => r.rma_number || r.rmaNumber || String(r.id || '')).filter(Boolean)
    ));
    const rmaNumber = primaryReport.rma_number || primaryReport.rmaNumber || primaryReport.id || 'RMA-PENDING';
    const meta = (primaryReport.ai_document_metadata && typeof primaryReport.ai_document_metadata === 'object')
      ? primaryReport.ai_document_metadata
      : {};
    const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
      ? meta.supplier_pickup
      : {};
    const effectiveActor = String(actorName || pickup.processed_by || meta.simple_rtv_updated_by || '').trim();
    const emailSignatories = getSignatorySettings({ isTestMode: Boolean(isTestMode) });
    const resolvedFinanceHead = String(emailSignatories.financeHead || pickup.finance_head || '').trim();
    const resolvedWarehouseHead = String(emailSignatories.warehouseHead || pickup.warehouse_head || '').trim();
    const claimNo = pickup.claim_number || (String(primaryReport.notes || '').match(/\[(?:RTV|BUF):\s*([^\]]+)\]/i)?.[1]?.trim()) || '';
    const refHeadline = isBatch
      ? `${effectiveReports.length} Consolidated RMAs (${claimNo || rmaNumber})`
      : rmaNumber;

    const eventMetaMap = {
      scrapped: {
        badge: isBatch ? `BATCH RMA SCRAPPED (${effectiveReports.length} RMAs)` : 'RMA SCRAPPED / DISPOSED',
        title: `RMA Scrapped / Disposed: ${refHeadline}`,
        headerBg: '#9f1239',
        subtitle: 'Warehouse Disposal & Scrap Confirmation'
      },
      restocked: {
        badge: isBatch ? `BATCH RMA RESTOCKED (${effectiveReports.length} RMAs)` : 'RMA RESTOCKED TO GOOD INVENTORY',
        title: `RMA Restocked: ${refHeadline}`,
        headerBg: '#0f766e',
        subtitle: 'Good Stock Restock & ERP Inventory Verification'
      },
      pickup_debit_claim: {
        badge: isCustomerStream
          ? (isBatch ? `CONSOLIDATED CUSTOMER RETURN — CREDIT MEMO / HANDOVER (${effectiveReports.length} RMAs)` : 'CUSTOMER RETURN — CREDIT MEMO / HANDOVER')
          : (isBatch ? `CONSOLIDATED DRIVER PICKUP — DEBIT CLAIM (${effectiveReports.length} RMAs)` : 'DRIVER PICKUP — DEBIT CLAIM'),
        title: isCustomerStream
          ? `Customer Return — Credit Memo / Handover: ${refHeadline}`
          : `Driver Picked Up for Debit Claim: ${refHeadline}`,
        headerBg: '#1e3a8a',
        subtitle: isCustomerStream
          ? 'Customer Return Handover • Credit Return Form PDF Attached'
          : 'Supplier Return Picked Up • Debit Claim Form PDF Attached'
      },
      pickup_replacement: {
        badge: isCustomerStream
          ? (isBatch ? `CONSOLIDATED CUSTOMER RETURN — REPLACEMENT (${effectiveReports.length} RMAs)` : 'CUSTOMER RETURN — REPLACEMENT')
          : (isBatch ? `CONSOLIDATED DRIVER PICKUP — REPLACEMENT (${effectiveReports.length} RMAs)` : 'DRIVER PICKUP — REPLACEMENT / EXCHANGE'),
        title: isCustomerStream
          ? `Customer Return — Replacement: ${refHeadline}`
          : `Driver Picked Up for Replacement: ${refHeadline}`,
        headerBg: '#4338ca',
        subtitle: isCustomerStream
          ? 'Customer Buffer Replacement Completed • Buffer Replacement Form PDF Attached'
          : 'Supplier Replacement / Exchange Picked Up • Replacement Form PDF Attached'
      }
    };
    const ev = eventMetaMap[eventType] || eventMetaMap.scrapped;
    const isPickupEvent = eventType === 'pickup_debit_claim' || eventType === 'pickup_replacement';

    const { items: itemsTable } = getConsolidatedPickupItems({
      report: primaryReport,
      reports: effectiveReports,
      allReports,
      catalogProducts,
      combineIdentical: isPickupEvent
    });

    const grandPieces = itemsTable.reduce((s, it) => s + it.totalPieces, 0);
    const grandValue = itemsTable.reduce((s, it) => s + it.lineTotal, 0);
    const explanationSummary = collectUniqueExplanations(effectiveReports, itemsTable);
    const normalizedPhotoGroups = normalizePickupPhotoGroupsInput(pickupPhotoGroups, pickupPhotoEntries);
    const totalPickupPhotosCount = normalizedPhotoGroups.reduce((sum, grp) => sum + grp.urls.length, 0);

    const partyDisplayName = isCustomerStream
      ? (pickup.customer_name || primaryReport.store_branch || primaryReport.reporter_name || 'Wholesale Customer')
      : (pickup.supplier_name || primaryReport.supplier_name || primaryReport.supplierName || 'Pending Assignment');
    const rawEventDateObj =
      (isPickupEvent && pickup.picked_up_at) ||
      meta.resolved_at ||
      meta.simple_rtv_updated_at ||
      new Date();
    const eventTimeStr = formatDateTimeYmdHm(rawEventDateObj);
    const eventTimeMdyHm = formatMonthDayYearHm(rawEventDateObj) || eventTimeStr;
    const eventDateIso = formatDateYmd(rawEventDateObj) || '';
    const followUpCfg = this.getDailyFollowUpConfig();
    const effectiveTestWorkflow = Boolean(isTestMode || isTestRecord(primaryReport));
    const lifecycleWf = computeFourStepWorkflow(primaryReport, catalogProducts, {
      customerFollowUpDefaultEnabled: followUpCfg.customerFollowUpDefaultEnabled,
      testStepIntervalSeconds: effectiveTestWorkflow ? followUpCfg.testStepIntervalSeconds : 0,
      directory: this._readCachedSupplierDirectory(effectiveTestWorkflow)
    });
    const driveUrl = primaryReport.google_drive_folder_url || pickup.drive_folder_url || '';
    const needsReorderFlag = primaryReport.needs_reorder === true || meta.needs_reorder === true || String(primaryReport.notes || '').includes('[REORDER: YES]');
    const hubLabel = primaryReport.rma_type === 'supplier_outbound' ? 'Supplier RTV' : 'Customer Hub';
    const branchSummary = Array.from(new Set(
      effectiveReports.map((r) => String(r.store_branch || '').trim()).filter(Boolean)
    )).join(', ') || 'Warehouse / N/A';
    const aeSummary = Array.from(new Set(
      effectiveReports
        .map((r) => r.ae_name ? `${r.ae_name}${r.ae_email ? ` (${r.ae_email})` : ''}` : (r.ae_email || ''))
        .filter(Boolean)
    )).join(', ');

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
          .container { max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
          .header { background: ${ev.headerBg}; padding: 24px 28px; color: #ffffff; }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; background: rgba(255,255,255,0.2); color: #ffffff; margin-bottom: 8px; }
          .title { margin: 0; font-size: 20px; font-weight: 800; line-height: 1.3; }
          .content { padding: 26px; }
          .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin-bottom: 18px; }
          .grid { display: table; width: 100%; border-collapse: collapse; }
          .row { display: table-row; }
          .col-label { display: table-cell; width: 38%; padding: 6px 8px 6px 0; font-size: 12px; color: #64748b; font-weight: 600; vertical-align: top; }
          .col-val { display: table-cell; padding: 6px 0; font-size: 13px; color: #0f172a; font-weight: 700; }
          .section-title { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; margin: 20px 0 10px; border-bottom: 2px solid #f1f5f9; padding-bottom: 6px; }
          table.items { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
          table.items th { background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase; }
          table.items td { border-bottom: 1px solid #e2e8f0; padding: 8px; vertical-align: top; }
          .footer { background: #f1f5f9; padding: 16px 28px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <span class="badge">${isTestMode ? `[TEST] ${ev.badge}` : ev.badge}</span>
            <h1 class="title">${isTestMode ? '[TEST] ' : ''}${escapeEmailHtml(ev.title)}</h1>
            <div style="font-size: 12px; opacity: 0.9; margin-top: 4px;">${escapeEmailHtml(ev.subtitle)}</div>
          </div>

          <div class="content">
            ${isPickupEvent ? `
            <div style="background: #ecfdf5; border: 1px solid #86efac; border-left: 4px solid #10b981; color: #065f46; padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; font-size: 13px; line-height: 1.5;">
              <strong>Status:</strong> Picked Up on <strong>${escapeEmailHtml(eventTimeMdyHm)} PHT</strong> (Format: MMM DD, YYYY HHMM) — Case Closed<br/>
              <strong>Thank you!</strong> Return pickup is complete and this RMA case is now closed. No further follow-up reminders will be sent.
            </div>` : ''}

            ${pdfAttachedFilename ? `
            <div style="background: #eef2ff; border: 1px solid #c7d2fe; color: #1e3a8a; padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; font-size: 13px; font-weight: 700;">
              📎 Attached Official PDF Form: <span style="font-family: monospace;">${escapeEmailHtml(pdfAttachedFilename)}</span>
            </div>` : ''}

            <div class="section-title">RMA &amp; Outcome Summary</div>
            <div class="card">
              <div class="grid">
                <div class="row">
                  <div class="col-label">${isBatch ? `Bundled RMA Numbers (${rmaNumbersList.length}):` : 'RMA Number:'}</div>
                  <div class="col-val" style="font-family: monospace; font-size: 13px; color: #1e3a8a;">${escapeEmailHtml(isBatch ? rmaNumbersList.join(', ') : rmaNumber)}</div>
                </div>
                <div class="row">
                  <div class="col-label">Stream / Hub:</div>
                  <div class="col-val">${escapeEmailHtml(hubLabel)}</div>
                </div>
                ${claimNo ? `
                <div class="row">
                  <div class="col-label">${eventType === 'pickup_replacement' ? (isCustomerStream ? 'Buffer Ref #:' : 'Replacement Ref #:') : (isCustomerStream ? 'Ref / CM #:' : 'Debit Claim #:')}</div>
                  <div class="col-val" style="font-family: monospace; color: #4338ca;">${escapeEmailHtml(claimNo)}</div>
                </div>` : ''}
                <div class="row">
                  <div class="col-label">${isCustomerStream ? 'Customer / Outlet:' : 'Supplier / Vendor:'}</div>
                  <div class="col-val">${escapeEmailHtml(partyDisplayName)}</div>
                </div>
                ${(() => {
                  if (isCustomerStream) return '';
                  const lcDelivered = formatReceivingDeliveredDateYmd(getReceivingDeliveredAt(primaryReport));
                  const lcPo = String(primaryReport.po_number || (isRealSupplierName(partyDisplayName) ? getReceivingLookupMeta(primaryReport)?.po_number : '') || '').trim();
                  return `${lcDelivered ? `
                <div class="row">
                  <div class="col-label">Delivered Date (YYYY-MM-DD):</div>
                  <div class="col-val" style="font-family: monospace; color: #0f766e;">${escapeEmailHtml(lcDelivered)}</div>
                </div>` : ''}${lcPo ? `
                <div class="row">
                  <div class="col-label">PO Number:</div>
                  <div class="col-val" style="font-family: monospace; color: #92400e;">${escapeEmailHtml(lcPo)}</div>
                </div>` : ''}`;
                })()}
                ${(!isDebitClaimEvent && primaryReport.rma_type !== 'supplier_outbound') ? `
                <div class="row">
                  <div class="col-label">Store / Branch:</div>
                  <div class="col-val">${escapeEmailHtml(branchSummary)}</div>
                </div>` : ''}
                <div class="row">
                  <div class="col-label">Defect / Return Reason:</div>
                  <div class="col-val">${escapeEmailHtml(primaryReport.reason || 'Damaged / Defective')}</div>
                </div>
                ${isDebitClaimEvent ? `
                <div class="row">
                  <div class="col-label">Explanation / Defect Notes:</div>
                  <div class="col-val">${escapeEmailHtml(explanationSummary)}</div>
                </div>` : `
                <div class="row">
                  <div class="col-label">Warehouse Location:</div>
                  <div class="col-val">${escapeEmailHtml(primaryReport.warehouse_location || 'Receiving / Warehouse')}</div>
                </div>`}
                ${eventType === 'scrapped' ? `
                <div class="row">
                  <div class="col-label">Distribution Scope:</div>
                  <div class="col-val" style="color: #9f1239; font-weight: 800;">Strictly Internal Employees Only (Never Sent to External Suppliers)</div>
                </div>
                <div class="row">
                  <div class="col-label">Re-Order Requested?:</div>
                  <div class="col-val">${needsReorderFlag ? 'YES — Purchase Re-Order Requested' : 'NO — Scrap Write-Off Only'}</div>
                </div>` : ''}
                <div class="row">
                  <div class="col-label">${isPickupEvent ? 'Pickup Date &amp; Time (MMM DD, YYYY HHMM):' : 'Action Date &amp; Time (MMM DD, YYYY HHMM):'}</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(eventTimeMdyHm)} PHT${eventDateIso ? ` <span style="color:#64748b;font-weight:600;">(ISO: ${escapeEmailHtml(eventDateIso)})</span>` : ''}</div>
                </div>
                <div class="row">
                  <div class="col-label">Processed By (Staff):</div>
                  <div class="col-val">${escapeEmailHtml(effectiveActor || 'Not specified')}</div>
                </div>
                ${(isCustomerStream && isPickupEvent) ? `
                <div class="row">
                  <div class="col-label">Warehouse Head:</div>
                  <div class="col-val">${escapeEmailHtml(resolvedWarehouseHead || 'Not set in Settings')}</div>
                </div>
                <div class="row">
                  <div class="col-label">Finance Head:</div>
                  <div class="col-val">${escapeEmailHtml(resolvedFinanceHead || 'Not set in Settings')}</div>
                </div>` : ''}
                ${aeSummary ? `
                <div class="row">
                  <div class="col-label">Customer AE:</div>
                  <div class="col-val">${escapeEmailHtml(aeSummary)}</div>
                </div>` : ''}
                ${driveUrl ? `
                <div class="row">
                  <div class="col-label">Google Drive Folder:</div>
                  <div class="col-val"><a href="${escapeEmailHtml(driveUrl)}" target="_blank" style="color: #2563eb; text-decoration: underline;">Open RMA Drive Folder</a></div>
                </div>` : ''}
              </div>
            </div>

            ${isPickupEvent ? `
            <div class="section-title">${isCustomerStream ? 'Customer / Receiving Driver &amp; Pickup Details' : 'Supplier Driver &amp; Pickup Details'}</div>
            <div class="card">
              <div class="grid">
                <div class="row">
                  <div class="col-label">Driver Name:</div>
                  <div class="col-val">${escapeEmailHtml(pickup.driver_name || 'Not specified')}</div>
                </div>
                <div class="row">
                  <div class="col-label">Driver Valid Gov’t / Legal ID${pickup.driver_id_type ? ` (${escapeEmailHtml(pickup.driver_id_type)})` : ''} #:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(pickup.driver_license_no || 'Not specified')}</div>
                </div>
                <div class="row">
                  <div class="col-label">Truck Plate #:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(pickup.truck_plate || 'Not specified')}</div>
                </div>
                ${(isCustomerStream ? (pickup.customer_email_to || meta?.customer_pickup?.customer_email_to) : pickup.supplier_email_to) ? `
                <div class="row">
                  <div class="col-label">${isCustomerStream ? 'Customer Email TO:' : 'Supplier Email TO:'}</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(isCustomerStream ? (pickup.customer_email_to || meta?.customer_pickup?.customer_email_to) : pickup.supplier_email_to)}</div>
                </div>` : ''}
                ${(isCustomerStream ? (pickup.customer_email_cc || meta?.customer_pickup?.customer_email_cc) : pickup.supplier_email_cc) ? `
                <div class="row">
                  <div class="col-label">${isCustomerStream ? 'Customer Email CC:' : 'Supplier Email CC:'}</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(isCustomerStream ? (pickup.customer_email_cc || meta?.customer_pickup?.customer_email_cc) : pickup.supplier_email_cc)}</div>
                </div>` : ''}
              </div>
            </div>` : ''}

            ${!isCustomerStream ? `
            <div class="section-title">Full 4-Step &amp; 10-Calendar-Day Pickup Timeline</div>
            <div class="card" style="padding: 12px 14px;">
              ${renderWorkflowStepsHtml(lifecycleWf)}
            </div>` : ''}

            <div class="section-title">Itemized Return Breakdown (${itemsTable.length} line${itemsTable.length > 1 ? 's' : ''})</div>
            <table class="items">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item Description / SKU</th>
                  <th>Expiry Date (YYYY-MM-DD)</th>
                  <th style="text-align:right;">Qty (Pcs)</th>
                  <th style="text-align:right;">Unit Price</th>
                  <th style="text-align:right;">Line Total</th>
                </tr>
              </thead>
              <tbody>
                ${itemsTable.map((it) => `
                <tr>
                  <td style="font-family: monospace;">${it.idx}</td>
                  <td>
                    <strong>${escapeEmailHtml(it.name)}</strong><br/>
                    <span style="font-size: 11px; color: #64748b; font-family: monospace;">SKU: ${escapeEmailHtml(it.sku)}</span>
                    ${isDebitClaimEvent && it.explanation ? `<br/><span style="font-size: 11px; color: #334155;">Explanation: ${escapeEmailHtml(it.explanation)}</span>` : ''}
                    ${(isBatch || (it.rmaNumbers && it.rmaNumbers.length > 1)) ? `<br/><span style="font-size: 10px; color: #1e3a8a; font-family: monospace; font-weight: 700;">RMAs: ${escapeEmailHtml(it.rmaNumbers.join(', '))}</span>` : ''}
                  </td>
                  <td style="font-family: monospace; white-space: nowrap;">${escapeEmailHtml(it.expiry)}</td>
                  <td style="text-align:right; font-family: monospace; font-weight: 700; white-space: nowrap;">
                    ${it.isCaseUnit && it.piecesPerCase > 1
                      ? `${it.totalPieces.toLocaleString()} pcs (${it.rawQty} ${escapeEmailHtml(it.unitName)} × ${it.piecesPerCase})`
                      : `${it.totalPieces.toLocaleString()} pcs`}
                  </td>
                  <td style="text-align:right; font-family: monospace; white-space: nowrap;">${escapeEmailHtml(formatPeso(it.isCaseUnit && it.piecesPerCase > 1 ? it.pricePerPiece : it.recordedUnitPrice))}</td>
                  <td style="text-align:right; font-family: monospace; font-weight: 700; white-space: nowrap;">${escapeEmailHtml(formatPeso(it.lineTotal))}</td>
                </tr>`).join('')}
                <tr style="background: #f8fafc; font-weight: 800;">
                  <td colspan="3" style="text-align:right;">TOTAL SUMMARY:</td>
                  <td style="text-align:right; font-family: monospace;">${grandPieces.toLocaleString()} pcs</td>
                  <td style="text-align:right;">Total Value:</td>
                  <td style="text-align:right; font-family: monospace; color: #0f172a;">${escapeEmailHtml(formatPeso(grandValue))}</td>
                </tr>
              </tbody>
            </table>

            ${normalizedPhotoGroups.length > 0 ? `
            <div class="section-title">Driver Pickup Verification Photos (${normalizedPhotoGroups.length}/5 categories • ${totalPickupPhotosCount} photo${totalPickupPhotosCount === 1 ? '' : 's'})</div>
            <div style="margin-top: 12px;">
              ${normalizedPhotoGroups.map((grp, grpIdx) => `
              <div style="margin-bottom: 16px; padding: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px;">
                <div style="font-size: 12px; font-weight: 800; color: #0f172a; margin-bottom: 8px;">
                  ${grpIdx + 1}. ${escapeEmailHtml(grp.label)} (${grp.urls.length} photo${grp.urls.length === 1 ? '' : 's'})
                </div>
                ${grp.urls.map((imgUrl, photoIdx) => `
                <div style="margin-bottom: 10px; text-align: center;">
                  ${grp.urls.length > 1 ? `<div style="font-size: 11px; font-weight: 700; color: #64748b; margin-bottom: 4px;">Photo ${photoIdx + 1} of ${grp.urls.length}</div>` : ''}
                  <img src="${escapeEmailHtml(imgUrl)}" alt="${escapeEmailHtml(grp.label)} #${photoIdx + 1}" style="max-width: 100%; max-height: 360px; width: auto; height: auto; border-radius: 10px; border: 1px solid #cbd5e1;" />
                </div>`).join('')}
              </div>`).join('')}
            </div>` : ''}

            ${intakePhotos.length > 0 ? `
            <div class="section-title">${eventType === 'restocked' ? `Damaged / Returned Item Photos (${intakePhotos.length})` : `Uploaded RMA Intake Photos (${intakePhotos.length})`}</div>
            <div style="margin-top: 12px;">
              ${intakePhotos.map((url, idx) => `
              <div style="margin-bottom: 16px; text-align: center;">
                <img src="${escapeEmailHtml(url)}" alt="${eventType === 'restocked' ? 'Damaged Item Photo' : 'RMA Intake Photo'} ${idx + 1}" style="max-width: 100%; max-height: 360px; width: auto; height: auto; border-radius: 10px; border: 1px solid #cbd5e1;" />
                <div style="font-size: 11px; color: #64748b; margin-top: 4px; font-weight: 700;">${eventType === 'restocked' ? 'Item Photo' : 'Intake Photo'} ${idx + 1} of ${intakePhotos.length}</div>
              </div>`).join('')}
            </div>` : ''}
          </div>

          <div class="footer">
            Automated RMA Lifecycle Notification — Pingcon Marketing Corp. RMA Portal${eventType === 'scrapped' ? ' • Internal Employees Only (Never Dispatched to Suppliers)' : ''}<br/>
            Sender: ${escapeEmailHtml(config.senderEmail)} • Event Time (YYYY-MM-DD HH:mm): ${escapeEmailHtml(eventTimeStr)}
          </div>
        </div>
      </body>
      </html>
    `;
  },

  /**
   * Dispatch lifecycle email for:
   * - 'scrapped' | 'restocked' | 'pickup_debit_claim' | 'pickup_replacement'
   */
  async sendRmaLifecycleNotification({
    eventType,
    report = null,
    reports = [],
    allReports = [],
    catalogProducts = [],
    actorName = '',
    isTestMode = false,
    customRecipients = null,
    customRecipientsIsTest = false,
    explicitExternalTo = undefined,
    explicitExternalCc = undefined,
    explicitContactPhone = '',
    hasExplicitExternalOverride = false
  }) {
    const effectiveReports = Array.isArray(reports) && reports.length > 0
      ? reports
      : (report ? [report] : []);
    const primaryReport = report || effectiveReports[0];
    if (!primaryReport || !eventType) return { success: false, error: 'Missing report or eventType' };

    const testActive = Boolean(
      this.resolveTestModeActive(primaryReport, isTestMode) ||
      effectiveReports.some((r) => isTestRecord(r))
    );

    try {
      const profileKey = resolveEmailProfileKey(eventType);
      const config = this.resolveCompanyConfig(primaryReport, profileKey, testActive);
      const sandboxEmail = this.getTestSandboxEmail();
      const isBatch = effectiveReports.length > 1;
      const isDebitClaimEvent = eventType === 'pickup_debit_claim';
      const isCustomerStream = primaryReport.rma_type !== 'supplier_outbound';
      const rmaNumber = primaryReport.rma_number || primaryReport.rmaNumber || primaryReport.id || 'RMA';
      const meta = (primaryReport.ai_document_metadata && typeof primaryReport.ai_document_metadata === 'object')
        ? primaryReport.ai_document_metadata
        : {};
      const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
        ? meta.supplier_pickup
        : {};
      const effectiveActor = String(actorName || pickup.processed_by || meta.simple_rtv_updated_by || '').trim();
      const claimNo = pickup.claim_number || (String(primaryReport.notes || '').match(/\[(?:RTV|BUF):\s*([^\]]+)\]/i)?.[1]?.trim()) || '';

      const isLiveRecordInGlobalTest = testActive && !effectiveReports.some((r) => isTestRecord(r));
      const isScrapEvent = eventType === 'scrapped' || profileKey === 'rma_scrapped';
      const isPickupEvent = !isScrapEvent && (isDebitClaimEvent || eventType === 'pickup_replacement');
      const followUpCollected = (isPickupEvent && !isCustomerStream && !isLiveRecordInGlobalTest && !hasExplicitExternalOverride)
        ? this._collectFollowUpSupplierEmails(effectiveReports, allReports, catalogProducts, { isTestMode: testActive })
        : { toList: [], ccList: [] };
      const customerHandoverTo = (isPickupEvent && isCustomerStream && !isLiveRecordInGlobalTest)
        ? (hasExplicitExternalOverride
            ? splitEmailListPreserveSynthetic(explicitExternalTo || '')
            : splitEmailListPreserveSynthetic(pickup.customer_email_to || meta?.customer_pickup?.customer_email_to || ''))
        : [];
      const customerHandoverCc = (isPickupEvent && isCustomerStream && !isLiveRecordInGlobalTest)
        ? (hasExplicitExternalOverride
            ? splitEmailListPreserveSynthetic(explicitExternalCc || '')
            : splitEmailListPreserveSynthetic(pickup.customer_email_cc || meta?.customer_pickup?.customer_email_cc || ''))
        : [];
      const supplierToList = isCustomerStream
        ? customerHandoverTo
        : ((isPickupEvent && !isLiveRecordInGlobalTest)
            ? (hasExplicitExternalOverride
                ? splitEmailListPreserveSynthetic(explicitExternalTo || '')
                : Array.from(new Set([...splitEmailList(pickup.supplier_email_to), ...followUpCollected.toList])))
            : []);
      const supplierCcList = isCustomerStream
        ? customerHandoverCc.filter((e) => !supplierToList.includes(e))
        : ((isPickupEvent && !isLiveRecordInGlobalTest)
            ? (hasExplicitExternalOverride
                ? splitEmailListPreserveSynthetic(explicitExternalCc || '').filter((e) => !supplierToList.includes(e))
                : Array.from(new Set([...splitEmailList(pickup.supplier_email_cc), ...followUpCollected.ccList])).filter((e) => !supplierToList.includes(e)))
            : []);

      const blockedSupplierEmails = new Set();
      if (isScrapEvent) {
        const collectSupEmail = (raw) => splitEmailList(raw).forEach((e) => blockedSupplierEmails.add(e));
        const supNamesOnReport = new Set();
        effectiveReports.forEach((rep) => {
          collectSupEmail(rep?.supplier_email_to);
          collectSupEmail(rep?.supplier_email_cc);
          const repMeta = rep?.ai_document_metadata || {};
          collectSupEmail(repMeta?.supplier_pickup?.supplier_email_to);
          collectSupEmail(repMeta?.supplier_pickup?.supplier_email_cc);
          collectSupEmail(repMeta?.follow_up?.supplier_email_to);
          collectSupEmail(repMeta?.follow_up?.supplier_email_cc);
          if (rep?.supplier_name && isRealSupplierName(rep.supplier_name)) {
            supNamesOnReport.add(String(rep.supplier_name).trim());
          }
        });
        if (typeof window !== 'undefined') {
          [false, true].forEach((modeFlag) => {
            try {
              const rawDir = localStorage.getItem(modeFlag ? TEST_SUPPLIER_DIRECTORY_STORAGE_KEY : SUPPLIER_DIRECTORY_STORAGE_KEY);
              const entries = parseSupplierDirectoryValue(rawDir);
              entries.forEach((ent) => {
                const k = normalizeSupplierDirectoryKey(ent?.supplier_name || ent?.supplierName);
                const matchesNamed = Array.from(supNamesOnReport).some((s) => normalizeSupplierDirectoryKey(s) === k);
                if (matchesNamed || !modeFlag) {
                  collectSupEmail(ent?.email_to);
                  collectSupEmail(ent?.email_cc);
                }
              });
            } catch {}
          });
        }
      }

      // For Driver Pickup events, also include the same internal recipients used by the 10-Day Follow-Up emails
      // (new_rma + supplier_followup Extra Internal CCs) so supplier & internal stakeholders stay 100% aligned!
      const followUpNewRmaCfg = isPickupEvent ? this.resolveCompanyConfig(primaryReport, 'new_rma', testActive) : null;
      const followUpExtraProf = isPickupEvent ? this.getEmailProfile('supplier_followup', testActive) : null;
      const followUpExtraTo = isPickupEvent ? splitEmailList(followUpExtraProf?.toList ?? followUpExtraProf?.toEmail) : [];
      const followUpExtraCc = isPickupEvent ? splitEmailList(followUpExtraProf?.ccList) : [];

      // Defense-in-depth: when testActive === true, never let Live-mode customRecipients override Test Mode recipients.
      const allowCustomRecipients = Boolean(
        customRecipients &&
        (!testActive || Boolean(isTestMode) || customRecipients?.isTestMode === true || Boolean(customRecipientsIsTest))
      );
      const rawBaseToList = allowCustomRecipients && (Array.isArray(customRecipients.toList) || customRecipients.toEmail)
        ? splitEmailList(customRecipients.toList ?? customRecipients.toEmail)
        : Array.from(new Set([
            ...config.toList,
            ...(isPickupEvent ? [...(followUpNewRmaCfg?.toList || []), ...followUpExtraTo] : [])
          ]));
      const rawBaseCcList = allowCustomRecipients && Array.isArray(customRecipients.ccList)
        ? splitEmailList(customRecipients.ccList)
        : Array.from(new Set([
            ...config.baseCcList,
            ...(isPickupEvent ? [...(followUpNewRmaCfg?.baseCcList || []), ...followUpExtraCc] : [])
          ]));

      const baseToList = isScrapEvent
        ? rawBaseToList.filter((e) => !blockedSupplierEmails.has(e) || (testActive && e === sandboxEmail))
        : rawBaseToList;
      const baseCcList = isScrapEvent
        ? rawBaseCcList.filter((e) => !blockedSupplierEmails.has(e))
        : rawBaseCcList;

      // For Driver Pickup: when supplier emails exist, put supplier emails in TO and internal recipients in CC (matching 10-Day Follow-Ups!)
      const mergedTo = isPickupEvent && supplierToList.length > 0
        ? supplierToList
        : Array.from(new Set([
            ...baseToList,
            ...supplierToList
          ]));
      const fallbackInternalTo = testActive
        ? [sandboxEmail]
        : (config.toList.filter((e) => !isScrapEvent || !blockedSupplierEmails.has(e)).length > 0
            ? config.toList.filter((e) => !isScrapEvent || !blockedSupplierEmails.has(e))
            : [...DEFAULT_RECIPIENTS.toList]);
      const toList = mergedTo.length > 0 ? mergedTo : fallbackInternalTo;
      const toEmail = toList.join(', ') || config.toEmail;

      const toSet = new Set(toList);
      const ccSet = new Set([
        ...(isPickupEvent && supplierToList.length > 0 ? baseToList : []),
        ...baseCcList,
        ...supplierCcList
      ].filter((e) => !toSet.has(e) && (!isScrapEvent || !blockedSupplierEmails.has(e))));
      if (!testActive) {
        effectiveReports.forEach((r) => {
          if (r?.ae_email && String(r.ae_email).includes('@')) {
            const cleanAe = String(r.ae_email).trim().toLowerCase();
            if (!toSet.has(cleanAe) && (!isScrapEvent || !blockedSupplierEmails.has(cleanAe))) {
              ccSet.add(cleanAe);
            }
          }
        });
      }
      const finalCcList = Array.from(ccSet);

      const savedTestMap = testActive ? this._readSavedProfilesMap(true) : {};
      const hasCustomTestProfileOrGlobal = testActive && Boolean(
        savedTestMap[profileKey] ||
        (typeof window !== 'undefined' && localStorage.getItem(TEST_EMAIL_RECIPIENTS_STORAGE_KEY)) ||
        (customRecipients && (
          splitEmailList(customRecipients.toList ?? customRecipients.toEmail).join(',') !== sandboxEmail ||
          splitEmailList(customRecipients.ccList).length > 0
        ))
      );

      const batchTag = isBatch ? `Consolidated (${effectiveReports.length} RMAs) — ` : '';
      const customerPartySubject = pickup.customer_name || primaryReport.store_branch || primaryReport.reporter_name || 'Customer';
      const supplierPartySubject = pickup.supplier_name || primaryReport.supplier_name || 'Supplier';
      const subjectLabelMap = {
        scrapped: `[RMA Scrapped] ${batchTag}${claimNo || rmaNumber}: ${primaryReport.name || primaryReport.barcode || 'Items'}`,
        restocked: `[RMA Restocked] ${batchTag}${claimNo || rmaNumber}: ${primaryReport.name || primaryReport.barcode || 'Items'}`,
        pickup_debit_claim: isCustomerStream
          ? `[Customer Return - Credit Memo / Handover] ${batchTag}${claimNo || rmaNumber}: ${customerPartySubject}`
          : `[Driver Picked Up - Debit Claim] ${batchTag}${claimNo || rmaNumber}: ${supplierPartySubject}`,
        pickup_replacement: isCustomerStream
          ? `[Customer Return - Replacement] ${batchTag}${claimNo || rmaNumber}: ${customerPartySubject}`
          : `[Driver Picked Up - Replacement] ${batchTag}${claimNo || rmaNumber}: ${supplierPartySubject}`
      };
      const baseSubject = subjectLabelMap[eventType] || `[RMA Update] ${batchTag}${rmaNumber}`;
      const subject = formatTestEmailSubject(baseSubject, testActive);

      // Collect pickup verification photos (normalizing string | string[]) + RMA intake photos across all bundled RMAs
      const pickupPhotoGroups = collectPickupPhotoGroupsFromReports(effectiveReports);
      const pickupPhotoEntries = pickupPhotoGroups.flatMap((grp) =>
        grp.urls.map((url) => ({ label: grp.label, url }))
      );

      const pickupUrlSet = new Set(pickupPhotoEntries.map((e) => e.url));
      const allIntakePhotos = collectIntakePhotosFromReports(effectiveReports, allReports, pickupUrlSet);

      const attachments = [];
      let pdfAttachedFilename = null;
      const emailSignatories = getSignatorySettings({ isTestMode: testActive });
      const resolvedFinanceHead = String(emailSignatories.financeHead || pickup.finance_head || '').trim();
      const resolvedWarehouseHead = String(emailSignatories.warehouseHead || pickup.warehouse_head || '').trim();
      if (isPickupEvent) {
        const pdfAttachments = generatePickupFormPdfAttachments({
          report: primaryReport,
          reports: effectiveReports,
          allReports,
          catalogProducts,
          preparedByOverride: pickup.processed_by || effectiveActor || '',
          financeHeadOverride: resolvedFinanceHead,
          warehouseHeadOverride: resolvedWarehouseHead,
          isTestMode: testActive,
          combineIdentical: true
        });
        if (Array.isArray(pdfAttachments) && pdfAttachments.length > 0) {
          pdfAttachments.forEach((pdfAttachment) => {
            attachments.push({
              filename: pdfAttachment.filename,
              content: pdfAttachment.content,
              encoding: 'base64',
              contentType: 'application/pdf'
            });
          });
          pdfAttachedFilename = pdfAttachments.map((a) => a.filename).join(', ');
        }
      }

      // Attach remote HTTPS image links up to safe Gmail/Vercel cap (first cover at least 1 photo per pickup category,
      // then remaining pickup photos, then intake photos; all photos remain embedded in HTML).
      const attachedUrls = new Set();
      let remoteImgCount = 0;
      const tryPushRemoteImage = (url, filename) => {
        if (remoteImgCount >= MAX_REMOTE_IMAGE_ATTACHMENTS) return;
        const cleanUrl = String(url || '').trim();
        if (!/^https?:\/\//i.test(cleanUrl) || attachedUrls.has(cleanUrl)) return;
        attachedUrls.add(cleanUrl);
        remoteImgCount += 1;
        attachments.push({ filename, path: cleanUrl });
      };

      if (isPickupEvent) {
        // Pass 1: 1 representative photo per category
        pickupPhotoGroups.forEach((grp) => {
          if (grp.urls[0]) {
            tryPushRemoteImage(grp.urls[0], `${grp.key || 'pickup'}_1.jpg`);
          }
        });
        // Pass 2: remaining multi-photo uploads per category up to cap
        pickupPhotoGroups.forEach((grp) => {
          grp.urls.slice(1).forEach((url, idx) => {
            tryPushRemoteImage(url, `${grp.key || 'pickup'}_${idx + 2}.jpg`);
          });
        });
      }
      // Attach RMA intake / damaged item photos across all lifecycle events (including restocked & scrapped) up to cap
      allIntakePhotos.forEach((url, idx) => {
        tryPushRemoteImage(url, `rma_intake_photo_${idx + 1}.jpg`);
      });

      const { items: itemsTable } = getConsolidatedPickupItems({
        report: primaryReport,
        reports: effectiveReports,
        allReports,
        catalogProducts,
        combineIdentical: isPickupEvent
      });
      const explanationSummary = collectUniqueExplanations(effectiveReports, itemsTable);

      const htmlBody = this.generateLifecycleEmailHtml({
        eventType,
        report: primaryReport,
        reports: effectiveReports,
        allReports,
        catalogProducts,
        config,
        actorName: effectiveActor,
        isTestMode: testActive,
        pickupPhotoGroups: isPickupEvent ? pickupPhotoGroups : [],
        pickupPhotoEntries: isPickupEvent ? pickupPhotoEntries : [],
        intakePhotos: allIntakePhotos,
        pdfAttachedFilename
      });

      const eventTimeStr = formatDateTimeYmdHm(new Date());
      const partyDisplay = isCustomerStream
        ? (pickup.customer_name || primaryReport.store_branch || primaryReport.reporter_name || 'Wholesale Customer')
        : (pickup.supplier_name || primaryReport.supplier_name || primaryReport.supplierName || 'Pending Assignment');
      const branchSummaryText = Array.from(new Set(
        effectiveReports.map((r) => String(r.store_branch || '').trim()).filter(Boolean)
      )).join(', ') || 'Warehouse / N/A';

      const followUpCfgForText = this.getDailyFollowUpConfig();
      const wfForText = computeFourStepWorkflow(primaryReport, catalogProducts, {
        customerFollowUpDefaultEnabled: followUpCfgForText.customerFollowUpDefaultEnabled,
        testStepIntervalSeconds: testActive ? followUpCfgForText.testStepIntervalSeconds : 0,
        directory: isCustomerStream ? [] : this._readCachedSupplierDirectory(testActive)
      });
      const pickupDateTextMdy = formatMonthDayYearHm(pickup.picked_up_at || meta.resolved_at || new Date());
      const plainTextLines = [
        `${testActive ? '[TEST] ' : ''}${baseSubject}`,
        ...(isPickupEvent ? [
          `Status: Picked Up on ${pickupDateTextMdy} PHT (Format: MMM DD, YYYY HHMM) — Case Closed`,
          'Thank you! Return pickup is complete and this RMA case is now closed.'
        ] : []),
        `${isCustomerStream ? 'Customer / Outlet' : 'Supplier / Vendor'}: ${partyDisplay}`,
        ...(isDebitClaimEvent
          ? [
              `Defect / Return Reason: ${primaryReport.reason || 'Damaged / Defective'}`,
              `Explanation / Defect Notes: ${explanationSummary}`
            ]
          : [
              ...(primaryReport.rma_type !== 'supplier_outbound' ? [`Store / Branch: ${branchSummaryText}`] : []),
              `Defect / Return Reason: ${primaryReport.reason || 'Damaged / Defective'}`,
              `Warehouse Location: ${primaryReport.warehouse_location || 'Receiving / Warehouse'}`
            ]),
        ...(!isCustomerStream ? [
          `Workflow Timeline: Step 1 Report=${wfForText.step1.dateDisplay} | Step 2=${wfForText.step2.text} | Step 3 Picked Up=${wfForText.step3.dateDisplay} | Step 4=${wfForText.step4.dateDisplay}`,
          ...(Array.isArray(wfForText.timelineDays)
            ? wfForText.timelineDays.map((d) => (
                d.day === 0
                  ? `  - Day 0 (Report Date): ${d.dateLabel} => ${d.statusText}`
                  : `  - Day ${d.day}: ${d.dateLabel} => ${d.statusText}`
              ))
            : [])
        ] : []),
        ...(itemsTable.length > 0
          ? [
              `Items (${itemsTable.length} line${itemsTable.length > 1 ? 's' : ''}):`,
              ...itemsTable.map((it) => {
                const expSuffix = isDebitClaimEvent && it.explanation ? ` | Explanation: ${it.explanation}` : '';
                return `- ${it.name} (SKU: ${it.sku}) • Qty: ${it.totalPieces} pcs${expSuffix}`;
              })
            ]
          : []),
        ...(allIntakePhotos.length > 0 ? [`Damaged / Intake Photos: ${allIntakePhotos.length} photo(s) included`] : []),
        `Processed By (Staff): ${effectiveActor || 'Not specified'}`,
        ...(isCustomerStream && isPickupEvent
          ? [
              `Warehouse Head: ${resolvedWarehouseHead || 'Not set in Settings'}`,
              `Finance Head: ${resolvedFinanceHead || 'Not set in Settings'}`
            ]
          : []),
        `Event Time (YYYY-MM-DD HH:mm): ${eventTimeStr}`
      ];

      const emailResult = await this._postSendEmail(
        {
          from: config.senderEmail,
          fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
          to: toEmail,
          cc: finalCcList,
          subject,
          html: htmlBody,
          isTestMode: testActive,
          isTestModeExplicitRecipients: testActive,
          ...(testActive && isPickupEvent ? {
            hasCustomTestRecipients: Boolean(hasCustomTestProfileOrGlobal || supplierToList.length > 0 || supplierCcList.length > 0),
            testToList: toList,
            testCcList: finalCcList
          } : {}),
          ...(testActive ? {
            liveRecipientsPreview: this.resolveLiveRecipientsPreview({
              emailType: profileKey,
              report: primaryReport,
              reports: effectiveReports,
              allReports,
              catalogProducts,
              includeFollowUpRecipients: isPickupEvent,
              excludeSuppliers: isScrapEvent,
              blockedSupplierEmails
            })
          } : {}),
          emailType: profileKey,
          sandboxEmail,
          externalRecipientContext: {
            partyType: isScrapEvent ? 'internal' : (isCustomerStream ? 'customer' : 'supplier'),
            partyName: partyDisplay,
            externalTo: isScrapEvent ? [] : supplierToList,
            externalCc: isScrapEvent ? [] : supplierCcList
          },
          ...(isScrapEvent && blockedSupplierEmails.size > 0
            ? { excludedSupplierEmails: Array.from(blockedSupplierEmails) }
            : {}),
          attachments,
          text: plainTextLines.join('\n')
        },
        { label: `Lifecycle email (${eventType})` }
      );
      if (!emailResult.success) {
        console.warn(`Lifecycle email (${eventType}) delivery failed:`, emailResult.error);
      }

      // Semaphore SMS fallback for external Supplier/Customer resolution & pickup events ONLY
      // (Never for internal-only scrap/restock; strictly obeys email-primary + External Delivery Controls).
      // Runs even if SMTP returned an error so a transient email hiccup never drops SMS fallback.
      let smsResult = null;
      if (isPickupEvent && !isScrapEvent && !isLiveRecordInGlobalTest) {
        const canonicalSmsType = isCustomerStream
          ? (isDebitClaimEvent ? 'customer_credit_memo' : 'customer_replacement')
          : (isDebitClaimEvent ? 'pickup_debit_claim' : 'pickup_replacement');
        const totalPcs = itemsTable.reduce((sum, it) => sum + (Number(it.totalPieces) || 0), 0);
        const totalAmt = itemsTable.reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0);
        const qtySummary = totalPcs > 0
          ? `${totalPcs} pcs`
          : `${effectiveReports.length} item${effectiveReports.length > 1 ? 's' : ''}`;
        smsResult = await this._attemptExternalSmsFallback({
          partyType: isCustomerStream ? 'customer' : 'supplier',
          partyName: partyDisplay,
          emailType: canonicalSmsType,
          externalTo: supplierToList,
          externalCc: supplierCcList,
          phone: explicitContactPhone || (isCustomerStream
            ? (pickup.customer_phone || meta?.customer_pickup?.destination_contact_phone || '')
            : (pickup.supplier_phone || meta?.follow_up?.supplier_phone || '')),
          reports: effectiveReports,
          eventType: canonicalSmsType,
          templateData: {
            rmaNumber,
            itemCount: effectiveReports.length,
            claimNumber: claimNo,
            partyName: partyDisplay,
            qtySummary,
            totalAmount: totalAmt,
            driverName: pickup.driver_name || '',
            truckPlate: pickup.truck_plate || '',
            productName: primaryReport?.name || ''
          },
          rmaNumber,
          isTestMode: testActive
        });
      }

      return smsResult ? { ...emailResult, smsResult } : emailResult;
    } catch (err) {
      console.warn(`Non-blocking error sending lifecycle email (${eventType}):`, err.message);
      return { success: false, error: err.message };
    }
  },

  /**
   * Manually trigger the Overall RMA Matrix (.xlsx) email dispatch
   */
  async sendDailyMatrixEmailNow({
    startDate,
    endDate,
    rangeMode,
    rollingDays,
    includeAllRecords,
    stream,
    includeZeroCatalogSkus,
    sendSupplierStatusReports,
    includeCompanionReports,
    to,
    toList,
    cc,
    ccList,
    isTestMode = false,
    force = true,
    dryRun = false,
    respectSchedule = false
  } = {}) {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}

      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const payload = {
        action: 'daily-matrix',
        isTestMode: Boolean(isTestMode),
        sandboxEmail: this.getTestSandboxEmail(),
        force: Boolean(force),
        dryRun: Boolean(dryRun),
        ...(respectSchedule ? { respectSchedule: true } : {})
      };
      if (startDate) payload.startDate = startDate;
      if (endDate) payload.endDate = endDate;
      if (rangeMode) payload.rangeMode = rangeMode;
      if (rollingDays !== undefined && rollingDays !== null) {
        payload.rollingDays = Number(rollingDays);
      }
      if (includeAllRecords !== undefined) {
        payload.includeAllRecords = Boolean(includeAllRecords);
      }
      if (stream) payload.stream = stream;
      if (includeZeroCatalogSkus !== undefined) {
        payload.includeZeroCatalogSkus = Boolean(includeZeroCatalogSkus);
      }
      if (sendSupplierStatusReports !== undefined) {
        payload.sendSupplierStatusReports = Boolean(sendSupplierStatusReports);
      }
      if (includeCompanionReports !== undefined) {
        payload.includeCompanionReports = Boolean(includeCompanionReports);
      }
      if (toList !== undefined || to !== undefined) {
        payload.to = to ?? toList;
        payload.toList = Array.isArray(toList) ? toList : splitEmailList(to);
        if (isTestMode && payload.toList.length > 0) {
          payload.isTestModeExplicitRecipients = true;
        }
      }
      if (ccList !== undefined || cc !== undefined) {
        payload.cc = ccList ?? cc;
        payload.ccList = Array.isArray(ccList) ? ccList : splitEmailList(cc);
        if (isTestMode) {
          payload.isTestModeExplicitRecipients = true;
        }
      }

      const res = await fetch('/api/send-email?action=daily-matrix', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          status: res.status,
          error: data?.message || data?.error || `HTTP ${res.status}`
        };
      }
      return data || { success: false, error: 'Empty response from server.' };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Manually trigger or schedule Daily Summary (00:00–23:59) (.xlsx) dispatch
   */
  async sendDailySummaryEmailNow({
    dateYmd,
    summaryDateMode,
    stream,
    to,
    toList,
    cc,
    ccList,
    isTestMode = false,
    force = true,
    dryRun = false,
    respectSchedule = false,
    sendSupplierStatusReports
  } = {}) {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const payload = {
        action: 'daily-summary',
        isTestMode: Boolean(isTestMode),
        sandboxEmail: this.getTestSandboxEmail(),
        force: Boolean(force),
        dryRun: Boolean(dryRun),
        ...(respectSchedule ? { respectSchedule: true } : {}),
        ...(sendSupplierStatusReports !== undefined ? { sendSupplierStatusReports: Boolean(sendSupplierStatusReports) } : {})
      };
      if (dateYmd) payload.dateYmd = dateYmd;
      if (summaryDateMode) payload.summaryDateMode = summaryDateMode;
      if (stream) payload.stream = stream;
      if (toList !== undefined || to !== undefined) {
        payload.to = to ?? toList;
        payload.toList = Array.isArray(toList) ? toList : splitEmailList(to);
        if (isTestMode && payload.toList.length > 0) payload.isTestModeExplicitRecipients = true;
      }
      if (ccList !== undefined || cc !== undefined) {
        payload.cc = ccList ?? cc;
        payload.ccList = Array.isArray(ccList) ? ccList : splitEmailList(cc);
        if (isTestMode) payload.isTestModeExplicitRecipients = true;
      }

      const res = await fetch('/api/send-email?action=daily-summary', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { success: false, status: res.status, error: data?.message || data?.error || `HTTP ${res.status}` };
      }
      return data || { success: false, error: 'Empty response from server.' };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Manually trigger or schedule 3-Tab Audit Matrix (Result = Self - Second Party) (.xlsx) dispatch
   */
  async sendDailyAuditMatrixEmailNow({
    startDate,
    endDate,
    rangeMode,
    rollingDays,
    includeAllRecords,
    stream,
    to,
    toList,
    cc,
    ccList,
    isTestMode = false,
    force = true,
    dryRun = false,
    respectSchedule = false,
    sendSupplierStatusReports
  } = {}) {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const payload = {
        action: 'daily-audit-matrix',
        isTestMode: Boolean(isTestMode),
        sandboxEmail: this.getTestSandboxEmail(),
        force: Boolean(force),
        dryRun: Boolean(dryRun),
        ...(respectSchedule ? { respectSchedule: true } : {}),
        ...(sendSupplierStatusReports !== undefined ? { sendSupplierStatusReports: Boolean(sendSupplierStatusReports) } : {})
      };
      if (startDate) payload.startDate = startDate;
      if (endDate) payload.endDate = endDate;
      if (rangeMode) payload.rangeMode = rangeMode;
      if (rollingDays !== undefined && rollingDays !== null) {
        payload.rollingDays = Number(rollingDays);
      }
      if (includeAllRecords !== undefined) payload.includeAllRecords = Boolean(includeAllRecords);
      if (stream) payload.stream = stream;
      if (toList !== undefined || to !== undefined) {
        payload.to = to ?? toList;
        payload.toList = Array.isArray(toList) ? toList : splitEmailList(to);
        if (isTestMode && payload.toList.length > 0) payload.isTestModeExplicitRecipients = true;
      }
      if (ccList !== undefined || cc !== undefined) {
        payload.cc = ccList ?? cc;
        payload.ccList = Array.isArray(ccList) ? ccList : splitEmailList(cc);
        if (isTestMode) payload.isTestModeExplicitRecipients = true;
      }

      const res = await fetch('/api/send-email?action=daily-audit-matrix', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { success: false, status: res.status, error: data?.message || data?.error || `HTTP ${res.status}` };
      }
      return data || { success: false, error: 'Empty response from server.' };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Dispatch explicit Thank You & Case Closed confirmation email (no .xlsx attached)
   */
  async sendCaseClosedThankYouEmail({
    report,
    allReports = [],
    catalogProducts = [],
    actorName = '',
    pickedUpBy = '',
    closeReason = '',
    isTestMode = false,
    skipSmsFallback = false,
    explicitExternalTo = undefined,
    explicitExternalCc = undefined,
    explicitContactPhone = '',
    hasExplicitExternalOverride = false
  } = {}) {
    if (!report) return { success: false, error: 'Missing report' };
    try {
      const testActive = Boolean(this.resolveTestModeActive(report, isTestMode));
      const newRmaCfg = this.resolveCompanyConfig(report, 'new_rma', testActive);
      const followUpExtraProf = this.getEmailProfile('supplier_followup', testActive);
      const internalToList = Array.from(new Set([
        ...(newRmaCfg.toList || []),
        ...splitEmailList(followUpExtraProf?.toList ?? followUpExtraProf?.toEmail)
      ]));
      const internalCcList = Array.from(new Set([
        ...(newRmaCfg.baseCcList || []),
        ...splitEmailList(followUpExtraProf?.ccList)
      ]));
      const sandboxEmail = this.getTestSandboxEmail();
      const followUpCfg = this.getDailyFollowUpConfig();
      const wf = computeFourStepWorkflow(report, catalogProducts, {
        customerFollowUpDefaultEnabled: followUpCfg.customerFollowUpDefaultEnabled,
        testStepIntervalSeconds: testActive ? followUpCfg.testStepIntervalSeconds : 0,
        directory: this._readCachedSupplierDirectory(testActive)
      });
      const isLiveRecordInGlobalTest = testActive && !isTestRecord(report);
      const partyTo = isLiveRecordInGlobalTest
        ? []
        : (hasExplicitExternalOverride
            ? splitEmailListPreserveSynthetic(explicitExternalTo || '')
            : (Array.isArray(wf?.party?.toEmails) ? wf.party.toEmails : []));
      const partyCc = isLiveRecordInGlobalTest
        ? []
        : (hasExplicitExternalOverride
            ? splitEmailListPreserveSynthetic(explicitExternalCc || '').filter((e) => !partyTo.includes(e))
            : (Array.isArray(wf?.party?.ccEmails) ? wf.party.ccEmails : []));
      const fallbackInternalTo = internalToList.length > 0
        ? internalToList
        : (testActive ? [sandboxEmail] : [...DEFAULT_RECIPIENTS.toList]);
      const finalToList = partyTo.length > 0 ? partyTo : fallbackInternalTo;
      const toSet = new Set(finalToList);
      const aeEmail = !testActive && report?.ae_email && String(report.ae_email).includes('@')
        ? String(report.ae_email).trim().toLowerCase()
        : '';
      const ccList = Array.from(new Set([
        ...(partyTo.length > 0 ? internalToList : []),
        ...internalCcList,
        ...partyCc,
        ...(aeEmail ? [aeEmail] : [])
      ].filter((e) => e && !toSet.has(e))));
      const config = newRmaCfg;
      const liveClosedPreview = testActive
        ? this.resolveLiveRecipientsPreview({
            emailType: 'supplier_followup',
            report,
            allReports,
            catalogProducts,
            includeFollowUpRecipients: true
          })
        : null;

      const content = buildCaseClosedThankYouEmailContent({
        report,
        allReports,
        catalogProducts,
        workflow: wf,
        actualRecipients: { toList: finalToList, ccList },
        liveRecipientsPreview: liveClosedPreview,
        prefix: report?.rma_type === 'supplier_outbound' ? 'RMASTATUS' : 'RMA',
        isTestMode: testActive,
        sandboxEmail,
        pickedUpBy: pickedUpBy || actorName,
        closeReason
      });

      const closedIntakePhotos = collectIntakePhotosFromReports([report], allReports || [report]);
      const closedPhotoAttachments = closedIntakePhotos.slice(0, MAX_REMOTE_IMAGE_ATTACHMENTS).map((url, idx) => ({
        filename: `damaged_item_photo_${idx + 1}.jpg`,
        path: url
      }));

      const baseRes = await this._postSendEmail(
        {
          from: config.senderEmail,
          fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
          to: finalToList.join(', '),
          cc: ccList,
          subject: content.subject,
          html: content.html,
          text: content.text,
          isTestMode: testActive,
          isTestModeExplicitRecipients: testActive,
          ...(liveClosedPreview ? { liveRecipientsPreview: liveClosedPreview } : {}),
          emailType: 'followup_closed',
          sandboxEmail,
          externalRecipientContext: {
            partyType: report?.rma_type === 'supplier_outbound' ? 'supplier' : 'customer',
            partyName: report?.rma_type === 'supplier_outbound'
              ? (wf?.party?.supplierName || report?.supplier_name || '')
              : (report?.store_branch || report?.reporter_name || ''),
            externalTo: partyTo,
            externalCc: partyCc
          },
          attachments: closedPhotoAttachments
        },
        { label: 'Case closed Thank You email' }
      );

      let smsResult = null;
      if (!skipSmsFallback && !isLiveRecordInGlobalTest) {
        const closedPartyType = report?.rma_type === 'supplier_outbound' ? 'supplier' : 'customer';
        const closedPartyName = closedPartyType === 'supplier'
          ? (wf?.party?.supplierName || report?.supplier_name || '')
          : (report?.store_branch || report?.reporter_name || '');
        const qtySummary = `${report?.quantity || report?.total_quantity || 1} ${report?.unit_name || 'pc'}`;
        smsResult = await this._attemptExternalSmsFallback({
          partyType: closedPartyType,
          partyName: closedPartyName,
          emailType: 'followup_closed',
          externalTo: partyTo,
          externalCc: partyCc,
          phone: explicitContactPhone || wf?.party?.contactPhone || '',
          reports: [report],
          eventType: 'followup_closed',
          templateData: {
            rmaNumber: report?.rma_number || report?.id || 'RMA',
            closeReason: closeReason || 'Completed',
            qtySummary,
            driverName: pickedUpBy || actorName || ''
          },
          rmaNumber: report?.rma_number || '',
          isTestMode: testActive
        });
      }

      return smsResult ? { ...baseRes, smsResult } : baseRes;
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Manually trigger or dry-run the 10-Calendar-Day Pickup Follow-Up & Auto-Dispose Check
   */
  async runDailyFollowUpNow({
    isTestMode = false,
    force = false,
    dryRun = false,
    rmaNumber = '',
    operation = 'run_all',
    respectSchedule = false,
    overrideToEmail = ''
  } = {}) {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}

      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const payload = {
        action: 'daily-followup',
        operation,
        isTestMode: Boolean(isTestMode),
        sandboxEmail: this.getTestSandboxEmail(),
        force: Boolean(force),
        dryRun: Boolean(dryRun),
        respectSchedule: Boolean(respectSchedule),
        ...(rmaNumber ? { rmaNumber } : {}),
        ...(overrideToEmail ? { overrideToEmail } : {})
      };

      const res = await fetch('/api/send-email?action=daily-followup', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          status: res.status,
          error: data?.message || data?.error || `HTTP ${res.status}`
        };
      }
      return data || { success: false, error: 'Empty response from server.' };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Poll Gmail IMAP replies with edited `.xlsx` attachments and apply RMA updates
   */
  async syncEmailRepliesNow({ source = 'admin_auto_poll', includeIdleLogs = false, strict = false } = {}) {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}

      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const qs = new URLSearchParams({ action: 'sync-email-replies', source });
      if (includeIdleLogs) qs.set('includeIdleLogs', '1');
      if (strict) qs.set('strict', '1');

      const res = await fetch(`/api/send-email?${qs.toString()}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'sync-email-replies', source, includeIdleLogs })
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ...(data && typeof data === 'object' ? data : {}),
          success: false,
          status: res.status,
          error: data?.message || data?.error || `HTTP ${res.status}`
        };
      }
      return data || { success: false, error: 'Empty response from server.' };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Fetch persisted 2-way email reply sync health status & recent execution/error logs
   */
  async getEmailReplySyncLogs() {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}

      const headers = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/send-email?action=reply-sync-logs', {
        method: 'GET',
        headers
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          status: res.status,
          error: data?.message || data?.error || `HTTP ${res.status}`,
          statusSummary: null,
          logs: []
        };
      }
      return data || { success: false, error: 'Empty response from server.', statusSummary: null, logs: [] };
    } catch (err) {
      return { success: false, error: err.message, statusSummary: null, logs: [] };
    }
  },

  /**
   * Fetch persisted Outbound 10-Day Daily Follow-Up & Auto-Dispose scheduler health & run logs
   */
  async getDailyFollowUpLogs() {
    try {
      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}

      const headers = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/send-email?action=followup-logs', {
        method: 'GET',
        headers
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          status: res.status,
          error: data?.message || data?.error || `HTTP ${res.status}`,
          statusSummary: null,
          logs: []
        };
      }
      return data || { success: false, error: 'Empty response from server.', statusSummary: null, logs: [] };
    } catch (err) {
      return { success: false, error: err.message, statusSummary: null, logs: [] };
    }
  },

  /**
   * Manually upload an edited New RMA Alert `.xlsx` workbook to update its matching RMA ticket
   */
  async ingestEditedRmaXlsx({ file, rmaNumber = '', actorName = 'Admin' } = {}) {
    if (!file) return { success: false, error: 'Please select a .xlsx file.' };
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const fileBase64 = btoa(binary);

      let accessToken = '';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token || '';
      } catch {}

      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/send-email?action=ingest-xlsx-reply', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'ingest-xlsx-reply',
          fileBase64,
          filename: file.name || 'edited-rma.xlsx',
          rmaNumber,
          actorName
        })
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          status: res.status,
          error: data?.message || data?.error || `HTTP ${res.status}`
        };
      }
      return data || { success: false, error: 'Empty response from server.' };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Customer Hub Stage B Email: [Pickup Team Dispatched]
   * Polished enterprise notification matching Supplier RTV Driver Pickup aesthetics,
   * tailored strictly for Customer Hub (NO 10-day countdown, NO RTV/AP Debit Claim wording, NO PDF attachment).
   */
  generateCustomerPickupDispatchEmailHtml({
    reports = [],
    dispatchInfo = {},
    isTestMode = false,
    senderEmail = ''
  } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    const first = list[0] || {};
    const isBatch = list.length > 1;
    const batchId = String(dispatchInfo.pickup_batch_id || first?.ai_document_metadata?.customer_pickup?.pickup_batch_id || 'PICKUP-BATCH').trim();
    const rmaNumbersList = Array.from(
      new Set(list.map((r) => r.rma_number || r.rmaNumber || String(r.id || '')).filter(Boolean))
    );

    const destName = String(
      dispatchInfo.destination_name ||
      first?.ai_document_metadata?.customer_pickup?.destination_name ||
      first.store_branch ||
      first.reporter_name ||
      'Customer'
    ).trim();
    const destAddress = String(
      dispatchInfo.destination_address ||
      first?.ai_document_metadata?.customer_pickup?.destination_address ||
      ''
    ).trim();
    const destContactPerson = String(
      dispatchInfo.destination_contact_person ||
      first?.ai_document_metadata?.customer_pickup?.destination_contact_person ||
      ''
    ).trim();
    const destContactEmail = String(
      dispatchInfo.destination_contact_email ||
      first?.ai_document_metadata?.customer_pickup?.destination_contact_email ||
      ''
    ).trim();
    const destContactPhone = String(
      dispatchInfo.destination_contact_phone ||
      first?.ai_document_metadata?.customer_pickup?.destination_contact_phone ||
      ''
    ).trim();
    const destContactDisplay = [destContactPerson, destContactEmail || destContactPhone].filter(Boolean).join(' • ');

    const dispatchedAtRaw = dispatchInfo.dispatched_at || first?.ai_document_metadata?.customer_pickup?.dispatched_at || new Date();
    const eventTimeStr = formatDateTimeYmdHm(dispatchedAtRaw);
    const eventTimeMdyHm = formatMonthDayYearHm(dispatchedAtRaw) || eventTimeStr;
    const eventDateIso = formatDateYmd(dispatchedAtRaw) || '';

    const aeSummary = Array.from(
      new Set(
        list
          .map((r) => (r.ae_name ? `${r.ae_name}${r.ae_email ? ` (${r.ae_email})` : ''}` : r.ae_email || ''))
          .filter(Boolean)
      )
    ).join(', ');

    const totalExpectedQty = list.reduce((sum, r) => sum + Number(r.quantity || r.total_quantity || 1), 0);

    const rowsHtml = list
      .map((r, idx) => {
        const skuText = String(r.code || r.sku || r.barcode || 'N/A').trim();
        const qty = Number(r.quantity || r.total_quantity || 1);
        const unit = String(r.unit_name || 'pc').trim();
        const branch = String(r.store_branch || r.reporter_name || '—').trim();
        return `
        <tr>
          <td style="font-family: monospace;">${idx + 1}</td>
          <td style="font-family: monospace; font-weight: 700; color: #1e3a8a; white-space: nowrap;">${escapeEmailHtml(r.rma_number || '')}</td>
          <td>
            <strong>${escapeEmailHtml(r.name || 'Unnamed Item')}</strong><br/>
            <span style="font-size: 11px; color: #64748b; font-family: monospace;">SKU: ${escapeEmailHtml(skuText)}</span>
          </td>
          <td style="font-size: 12px;">${escapeEmailHtml(branch)}</td>
          <td style="font-size: 12px;">${escapeEmailHtml(r.reason || 'Damaged / Defective')}</td>
          <td style="text-align: right; font-family: monospace; font-weight: 700; white-space: nowrap;">${qty.toLocaleString()} ${escapeEmailHtml(unit)}</td>
        </tr>`;
      })
      .join('');

    const rawPhotoMap = dispatchInfo.photos || first?.ai_document_metadata?.customer_pickup?.dispatch_photos || {};
    const DISPATCH_SLOT_DEFS = [
      { key: 'driver_license_front', label: 'Driver / Worker Valid ID — Front' },
      { key: 'driver_license_back', label: 'Driver / Worker Valid ID — Back' },
      { key: 'driver_handover', label: 'Dispatched Pickup Team / Driver Photo' },
      { key: 'truck_plate', label: 'Transport Vehicle Plate Number' }
    ];
    const dispatchPhotoGroups = DISPATCH_SLOT_DEFS.map((slot) => {
      const rawUrls = rawPhotoMap?.[slot.key];
      const urls = (Array.isArray(rawUrls) ? rawUrls : (rawUrls ? [rawUrls] : []))
        .map((u) => String(u || '').trim())
        .filter(Boolean);
      return { key: slot.key, label: slot.label, urls };
    }).filter((g) => g.urls.length > 0);
    const totalDispatchPhotos = dispatchPhotoGroups.reduce((s, g) => s + g.urls.length, 0);

    const intakePhotoUrls = Array.from(
      new Set(list.flatMap((r) => getRealPhotos(r.photos)).map((u) => String(u || '').trim()).filter(Boolean))
    );

    const badgeText = isBatch
      ? `BATCH PICKUP TEAM DISPATCHED (${list.length} RMAs)`
      : 'PICKUP TEAM DISPATCHED';
    const headline = `Pickup Team Dispatched: ${batchId}`;
    const validIdDisplay = [
      dispatchInfo.driver_id_type || '',
      dispatchInfo.driver_license_no ? `(${dispatchInfo.driver_license_no})` : ''
    ].filter(Boolean).join(' ') || 'Not specified';

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
          .container { max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
          .header { background: #1e3a8a; padding: 24px 28px; color: #ffffff; }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; background: rgba(255,255,255,0.2); color: #ffffff; margin-bottom: 8px; }
          .title { margin: 0; font-size: 20px; font-weight: 800; line-height: 1.3; }
          .content { padding: 26px; }
          .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin-bottom: 18px; }
          .grid { display: table; width: 100%; border-collapse: collapse; }
          .row { display: table-row; }
          .col-label { display: table-cell; width: 38%; padding: 6px 8px 6px 0; font-size: 12px; color: #64748b; font-weight: 600; vertical-align: top; }
          .col-val { display: table-cell; padding: 6px 0; font-size: 13px; color: #0f172a; font-weight: 700; }
          .section-title { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; margin: 20px 0 10px; border-bottom: 2px solid #f1f5f9; padding-bottom: 6px; }
          table.items { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
          table.items th { background: #0f172a; color: #ffffff; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase; }
          table.items td { border-bottom: 1px solid #e2e8f0; padding: 8px; vertical-align: top; }
          .footer { background: #f1f5f9; padding: 16px 28px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <span class="badge">${isTestMode ? `[TEST] ${badgeText}` : badgeText}</span>
            <h1 class="title">${isTestMode ? '[TEST] ' : ''}${escapeEmailHtml(headline)}</h1>
            <div style="font-size: 12px; opacity: 0.9; margin-top: 4px;">Customer Return Pickup Dispatch Notification • Status: Being Picked Up</div>
          </div>

          <div class="content">
            <div style="background: #eff6ff; border: 1px solid #93c5fd; border-left: 4px solid #2563eb; color: #1e3a8a; padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; font-size: 13px; line-height: 1.5;">
              <strong>Status:</strong> Being Picked Up — Dispatched on <strong>${escapeEmailHtml(eventTimeMdyHm)} PHT</strong> (Format: MMM DD, YYYY HHMM)<br/>
              Our company has dispatched a pickup team to collect the reported return item(s) listed below at <strong>${escapeEmailHtml(destName)}</strong>.
            </div>

            <div class="section-title">RMA &amp; Dispatch Summary</div>
            <div class="card">
              <div class="grid">
                <div class="row">
                  <div class="col-label">Pickup Batch ID:</div>
                  <div class="col-val" style="font-family: monospace; color: #1e3a8a;">${escapeEmailHtml(batchId)}</div>
                </div>
                <div class="row">
                  <div class="col-label">${isBatch ? `Included RMA Numbers (${rmaNumbersList.length}):` : 'RMA Number:'}</div>
                  <div class="col-val" style="font-family: monospace; color: #1e3a8a;">${escapeEmailHtml(rmaNumbersList.join(', '))}</div>
                </div>
                <div class="row">
                  <div class="col-label">Stream / Hub:</div>
                  <div class="col-val">Customer Hub</div>
                </div>
                <div class="row">
                  <div class="col-label">Pickup Destination (Company / Store):</div>
                  <div class="col-val">${escapeEmailHtml(destName)}</div>
                </div>
                <div class="row">
                  <div class="col-label">Pickup Address / Location:</div>
                  <div class="col-val">${escapeEmailHtml(destAddress || 'Not specified')}</div>
                </div>
                ${destContactDisplay ? `
                <div class="row">
                  <div class="col-label">Site Contact Person / Email:</div>
                  <div class="col-val">${escapeEmailHtml(destContactDisplay)}</div>
                </div>` : ''}
                <div class="row">
                  <div class="col-label">Dispatch Date &amp; Time:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(eventTimeMdyHm)} PHT${eventDateIso ? ` <span style="color:#64748b;font-weight:600;">(ISO: ${escapeEmailHtml(eventDateIso)})</span>` : ''}</div>
                </div>
                <div class="row">
                  <div class="col-label">Dispatched By:</div>
                  <div class="col-val">${escapeEmailHtml(dispatchInfo.dispatched_by || 'Admin')}</div>
                </div>
                ${aeSummary ? `
                <div class="row">
                  <div class="col-label">Customer AE:</div>
                  <div class="col-val">${escapeEmailHtml(aeSummary)}</div>
                </div>` : ''}
              </div>
            </div>

            <div class="section-title">Dispatched Driver &amp; Vehicle Details</div>
            <div class="card">
              <div class="grid">
                <div class="row">
                  <div class="col-label">Driver / Dispatched Staff:</div>
                  <div class="col-val">${escapeEmailHtml(dispatchInfo.driver_name || 'Assigned Team')}</div>
                </div>
                <div class="row">
                  <div class="col-label">Valid Gov’t / Legal ID:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(validIdDisplay)}</div>
                </div>
                <div class="row">
                  <div class="col-label">Transport Vehicle Plate #:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(dispatchInfo.truck_plate || 'Not specified')}</div>
                </div>
                ${dispatchInfo.customer_email_to ? `
                <div class="row">
                  <div class="col-label">Customer Email TO:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(dispatchInfo.customer_email_to)}</div>
                </div>` : ''}
                ${dispatchInfo.customer_email_cc ? `
                <div class="row">
                  <div class="col-label">Customer Email CC:</div>
                  <div class="col-val" style="font-family: monospace;">${escapeEmailHtml(dispatchInfo.customer_email_cc)}</div>
                </div>` : ''}
                ${dispatchInfo.notes ? `
                <div class="row">
                  <div class="col-label">Dispatch Notes:</div>
                  <div class="col-val" style="font-weight: 600;">${escapeEmailHtml(dispatchInfo.notes)}</div>
                </div>` : ''}
              </div>
            </div>

            <div class="section-title">Itemized Return Breakdown (${list.length} item${list.length === 1 ? '' : 's'})</div>
            <table class="items">
              <thead>
                <tr>
                  <th>#</th>
                  <th>RMA #</th>
                  <th>Item Description / SKU</th>
                  <th>Store / Branch</th>
                  <th>Return Reason</th>
                  <th style="text-align: right;">Expected Qty</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
                <tr style="background: #f8fafc; font-weight: 800;">
                  <td colspan="5" style="text-align: right;">TOTAL SUMMARY (${list.length} RMA${list.length === 1 ? '' : 's'}):</td>
                  <td style="text-align: right; font-family: monospace; color: #0f172a;">${totalExpectedQty.toLocaleString()}</td>
                </tr>
              </tbody>
            </table>

            ${dispatchPhotoGroups.length > 0 ? `
            <div class="section-title">Timestamped Dispatch Verification Photos (${dispatchPhotoGroups.length}/4 categories • ${totalDispatchPhotos} photo${totalDispatchPhotos === 1 ? '' : 's'})</div>
            <div style="margin-top: 12px;">
              ${dispatchPhotoGroups.map((grp, grpIdx) => `
              <div style="margin-bottom: 16px; padding: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px;">
                <div style="font-size: 12px; font-weight: 800; color: #0f172a; margin-bottom: 8px;">
                  ${grpIdx + 1}. ${escapeEmailHtml(grp.label)} (${grp.urls.length} photo${grp.urls.length === 1 ? '' : 's'})
                </div>
                ${grp.urls.map((imgUrl, photoIdx) => `
                <div style="margin-bottom: 10px; text-align: center;">
                  ${grp.urls.length > 1 ? `<div style="font-size: 11px; font-weight: 700; color: #64748b; margin-bottom: 4px;">Photo ${photoIdx + 1} of ${grp.urls.length}</div>` : ''}
                  <a href="${escapeEmailHtml(imgUrl)}" target="_blank" style="display: inline-block; text-decoration: none;">
                    <img src="${escapeEmailHtml(imgUrl)}" alt="${escapeEmailHtml(grp.label)} #${photoIdx + 1}" style="max-width: 100%; max-height: 360px; width: auto; height: auto; border-radius: 10px; border: 1px solid #cbd5e1;" />
                  </a>
                </div>`).join('')}
              </div>`).join('')}
            </div>` : ''}

            ${intakePhotoUrls.length > 0 ? `
            <div class="section-title">Initial Reported Customer Damage Photos (${intakePhotoUrls.length})</div>
            <div style="margin-top: 12px;">
              ${intakePhotoUrls.map((url, idx) => `
              <div style="margin-bottom: 16px; text-align: center;">
                <a href="${escapeEmailHtml(url)}" target="_blank" style="display: inline-block; text-decoration: none;">
                  <img src="${escapeEmailHtml(url)}" alt="Customer Damage Photo ${idx + 1}" style="max-width: 100%; max-height: 360px; width: auto; height: auto; border-radius: 10px; border: 1px solid #cbd5e1;" />
                </a>
                <div style="font-size: 11px; color: #64748b; margin-top: 4px; font-weight: 700;">Customer Damage Photo ${idx + 1} of ${intakePhotoUrls.length}</div>
              </div>`).join('')}
            </div>` : ''}
          </div>

          <div class="footer">
            Automated Customer Pickup Dispatch Notification — Pingcon Marketing Corp. RMA Portal<br/>
            ${senderEmail ? `Sender: ${escapeEmailHtml(senderEmail)} • ` : ''}Event Time (YYYY-MM-DD HH:mm): ${escapeEmailHtml(eventTimeStr)}
          </div>
        </div>
      </body>
      </html>
    `;
  },

  async sendCustomerPickupDispatchEmail({
    reports = [],
    dispatchInfo = {},
    isTestMode = false,
    customRecipients = null,
    customerEmailTo = undefined,
    customerEmailCc = undefined,
    hasExplicitExternalOverride = false
  } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) return { success: false, error: 'No RMAs provided.' };

    const testActive = Boolean(
      this.resolveTestModeActive(list[0], isTestMode) ||
      list.some((r) => isTestRecord(r))
    );
    const isLiveRecordInGlobalTest = testActive && !list.some((r) => isTestRecord(r));
    const first = list[0];
    const resolvedCustomerTo = isLiveRecordInGlobalTest
      ? ''
      : (hasExplicitExternalOverride
          ? String(customerEmailTo || '').trim()
          : (customerEmailTo ||
              dispatchInfo.customer_email_to ||
              first?.ai_document_metadata?.customer_pickup?.customer_email_to ||
              first?.ai_document_metadata?.customer_pickup?.destination_contact_email ||
              ''));
    const resolvedCustomerCc = isLiveRecordInGlobalTest
      ? ''
      : (hasExplicitExternalOverride
          ? String(customerEmailCc || '').trim()
          : (customerEmailCc ||
              dispatchInfo.customer_email_cc ||
              first?.ai_document_metadata?.customer_pickup?.customer_email_cc ||
              ''));
    const resolvedContactPhone = normalizePhMobileNumber(
      dispatchInfo.destination_contact_phone ||
      first?.ai_document_metadata?.customer_pickup?.destination_contact_phone ||
      ''
    );
    // Backward-compatible read fallback: only use legacy destination_contact_email when customer_email_to is blank
    const legacySiteContactEmail = (!isLiveRecordInGlobalTest && !hasExplicitExternalOverride && !String(resolvedCustomerTo || '').trim())
      ? String(
          dispatchInfo.destination_contact_email ||
          first?.ai_document_metadata?.customer_pickup?.destination_contact_email ||
          ''
        ).trim()
      : '';
    const config = this.resolveCompanyConfig(first, 'pickup_debit_claim', testActive);
    const sandboxEmail = this.getTestSandboxEmail();
    const baseProfile = customRecipients || this.getEmailProfile('pickup_debit_claim', testActive);
    const dedupCustomer = mergeAndDeduplicateRecipients({
      to: resolvedCustomerTo,
      extraTo: legacySiteContactEmail,
      cc: resolvedCustomerCc
    });
    const extraTo = dedupCustomer.toList;
    const extraCc = dedupCustomer.ccList;
    const aeCcList = !testActive
      ? Array.from(new Set(list.map((r) => String(r?.ae_email || '').trim().toLowerCase()).filter((e) => e.includes('@'))))
      : [];
    const mergedAll = mergeAndDeduplicateRecipients({
      to: baseProfile.toList || [],
      extraTo,
      cc: [...(baseProfile.ccList || []), ...aeCcList],
      extraCc
    });
    const toList = mergedAll.toList;
    const ccList = mergedAll.ccList;

    const liveBaseProfile = testActive ? this.getEmailProfile('pickup_debit_claim', false) : null;
    const mergedLivePreview = testActive
      ? mergeAndDeduplicateRecipients({
          to: liveBaseProfile?.toList || [],
          extraTo,
          cc: liveBaseProfile?.ccList || [],
          extraCc
        })
      : { toList: [], ccList: [] };
    const livePreviewTo = mergedLivePreview.toList;
    const livePreviewCc = mergedLivePreview.ccList;

    const batchId = dispatchInfo.pickup_batch_id || 'PICKUP-BATCH';
    const customerLabel =
      dispatchInfo.destination_name ||
      first?.ai_document_metadata?.customer_pickup?.destination_name ||
      first.store_branch ||
      first.reporter_name ||
      'Customer';
    const subjectPrefix = testActive ? '[TEST] ' : '';
    const subject = `${subjectPrefix}[Pickup Team Dispatched] ${batchId}: ${customerLabel} (${list.length} RMA${list.length > 1 ? 's' : ''})`;

    const html = this.generateCustomerPickupDispatchEmailHtml({
      reports: list,
      dispatchInfo: {
        ...dispatchInfo,
        destination_contact_email: legacySiteContactEmail,
        destination_contact_phone: resolvedContactPhone || dispatchInfo.destination_contact_phone || '',
        customer_email_to: extraTo.join(', '),
        customer_email_cc: extraCc.join(', ')
      },
      isTestMode: testActive,
      senderEmail: config?.senderEmail || ''
    });

    const plainTextLines = [
      subject,
      `Status: Being Picked Up`,
      `Pickup Batch ID: ${batchId}`,
      `Pickup Destination: ${customerLabel}`,
      ...(dispatchInfo.destination_address ? [`Pickup Address: ${dispatchInfo.destination_address}`] : []),
      `Driver / Staff: ${dispatchInfo.driver_name || 'Assigned Team'}`,
      `Vehicle Plate #: ${dispatchInfo.truck_plate || 'Not specified'}`,
      `Dispatched By: ${dispatchInfo.dispatched_by || 'Admin'}`,
      ...(dispatchInfo.notes ? [`Notes: ${dispatchInfo.notes}`] : []),
      `Items (${list.length}):`,
      ...list.map(
        (r, i) =>
          `  ${i + 1}. ${r.rma_number || ''} — ${r.name || 'Item'} (SKU: ${r.code || r.sku || 'N/A'}) | Qty: ${r.quantity || r.total_quantity || 1} ${r.unit_name || 'pc'} | Reason: ${r.reason || 'Damaged'}`
      )
    ];

    const emailResult = await this._postSendEmail(
      {
        from: config.senderEmail,
        fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
        to: toList.join(', '),
        cc: ccList,
        subject,
        html,
        text: plainTextLines.join('\n'),
        emailType: 'customer_pickup_dispatch',
        sandboxEmail,
        externalRecipientContext: {
          partyType: 'customer',
          partyName: customerLabel,
          externalTo: extraTo,
          externalCc: extraCc
        },
        isTestMode: testActive,
        isTestModeExplicitRecipients: testActive,
        ...(testActive ? {
          hasCustomTestRecipients: Boolean(extraTo.length > 0 || extraCc.length > 0 || customRecipients),
          testToList: toList,
          testCcList: ccList,
          liveRecipientsPreview: {
            toList: livePreviewTo,
            ccList: livePreviewCc,
            customerToList: extraTo,
            customerCcList: extraCc,
            supplierToList: [],
            supplierCcList: []
          }
        } : {})
      },
      { label: 'Customer pickup dispatch email' }
    );

    // Semaphore SMS fallback ONLY when customer has NO email (TO or CC), valid PH mobile, AND External Delivery Controls ON
    const totalDispatchQty = list.reduce((sum, r) => sum + (Number(r?.quantity || r?.total_quantity) || 1), 0);
    const smsResult = !isLiveRecordInGlobalTest
      ? await this._attemptExternalSmsFallback({
          partyType: 'customer',
          partyName: customerLabel,
          emailType: 'customer_pickup_dispatch',
          externalTo: extraTo,
          externalCc: extraCc,
          phone: resolvedContactPhone,
          reports: list,
          eventType: 'customer_pickup_dispatch',
          templateData: {
            rmaNumber: first?.rma_number || batchId,
            batchId,
            itemCount: list.length,
            qtySummary: `${totalDispatchQty} pcs`,
            partyName: customerLabel,
            driverName: dispatchInfo.driver_name || 'Pickup Team',
            truckPlate: dispatchInfo.truck_plate || ''
          },
          rmaNumber: first?.rma_number || batchId,
          isTestMode: testActive
        })
      : null;

    return smsResult ? { ...emailResult, smsResult } : emailResult;
  },

  /**
   * Sends separate, strictly scoped [Pickup Team Dispatched] emails per customer stop.
   * Guarantees zero cross-customer data, photo, or recipient leakage in multi-customer driver trips.
   */
  async sendCustomerPickupDispatchEmailsByStop({
    reports = [],
    stops = [],
    dispatchInfo = {},
    isTestMode = false
  } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) return { success: false, results: [], error: 'No RMAs provided.' };

    const groups = [];
    if (Array.isArray(stops) && stops.length > 0) {
      const assignedIds = new Set();
      stops.forEach((stop, idx) => {
        const idSet = new Set((stop.reportIds || []).map((x) => String(x)));
        const rmaSet = new Set((stop.rmaNumbers || []).map((x) => String(x).trim().toUpperCase()));
        const stopReports = list.filter((r) => {
          const byId = r?.id != null && idSet.has(String(r.id));
          const byNum = r?.rma_number && rmaSet.has(String(r.rma_number).trim().toUpperCase());
          return byId || byNum;
        });
        if (stopReports.length > 0) {
          stopReports.forEach((r) => assignedIds.add(String(r.id ?? r.rma_number)));
          groups.push({
            reports: stopReports,
            dispatchInfo: {
              ...dispatchInfo,
              stops: undefined,
              destination_name: stop.destination_name || stopReports[0]?.ai_document_metadata?.customer_pickup?.destination_name || stopReports[0]?.store_branch || '',
              destination_address: stop.destination_address || stopReports[0]?.ai_document_metadata?.customer_pickup?.destination_address || '',
              destination_contact_person: stop.destination_contact_person || '',
              destination_contact_email: stop.destination_contact_email || '',
              destination_contact_phone: stop.destination_contact_phone || '',
              customer_email_to: stop.customer_email_to || '',
              customer_email_cc: stop.customer_email_cc || '',
              pickup_batch_id: dispatchInfo.pickup_batch_id || stopReports[0]?.ai_document_metadata?.customer_pickup?.pickup_batch_id || '',
              stop_index: idx + 1,
              stop_count: stops.length
            },
            customerEmailTo: stop.customer_email_to || '',
            customerEmailCc: stop.customer_email_cc || ''
          });
        }
      });
      const leftovers = list.filter((r) => !assignedIds.has(String(r.id ?? r.rma_number)));
      if (leftovers.length > 0) {
        groups.push({
          reports: leftovers,
          dispatchInfo: { ...dispatchInfo, stops: undefined },
          customerEmailTo: dispatchInfo.customer_email_to || '',
          customerEmailCc: dispatchInfo.customer_email_cc || ''
        });
      }
    } else {
      groups.push({
        reports: list,
        dispatchInfo,
        customerEmailTo: dispatchInfo.customer_email_to || '',
        customerEmailCc: dispatchInfo.customer_email_cc || ''
      });
    }

    const results = [];
    for (const grp of groups) {
      const r = await this.sendCustomerPickupDispatchEmail({
        reports: grp.reports,
        dispatchInfo: grp.dispatchInfo,
        isTestMode,
        customerEmailTo: grp.customerEmailTo,
        customerEmailCc: grp.customerEmailCc,
        hasExplicitExternalOverride: true
      });
      results.push(r);
    }
    return {
      success: results.length > 0 && results.every((r) => r?.success === true),
      sentCount: results.filter((r) => r?.success === true).length,
      failedCount: results.filter((r) => r?.success !== true).length,
      error: results.find((r) => r?.success !== true)?.error || null,
      results
    };
  },

  /**
   * Stage C safety helper: if a warehouse arrival batch spans multiple distinct customer stops
   * (e.g. from a multi-customer driver trip), sends a separate arrival email per customer stop
   * so Customer A and Customer B never receive each other's RMAs or emails.
   */
  async sendCustomerWarehouseArrivalEmailsByStop({
    reports = [],
    receiptSummary = [],
    dispatchInfo = {},
    warehousePhotos = [],
    isTestMode = false,
    customerEmailTo = undefined,
    customerEmailCc = undefined
  } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) return { success: false, results: [] };

    const groupMap = new Map();
    for (const rep of list) {
      const cp = rep?.ai_document_metadata?.customer_pickup || {};
      const stopKey =
        String(cp.pickup_stop_id || '').trim() ||
        normalizeCustomerDirectoryKey(cp.destination_name || rep.store_branch || rep.reporter_name || '') ||
        'default';
      if (!groupMap.has(stopKey)) groupMap.set(stopKey, []);
      groupMap.get(stopKey).push(rep);
    }

    const groups = Array.from(groupMap.values());
    if (groups.length <= 1) {
      const singleRes = await this.sendCustomerWarehouseArrivalEmail({
        reports: list,
        receiptSummary,
        dispatchInfo,
        warehousePhotos,
        isTestMode,
        customerEmailTo,
        customerEmailCc,
        hasExplicitExternalOverride: customerEmailTo !== undefined || customerEmailCc !== undefined
      });
      return {
        success: singleRes?.success === true,
        sentCount: singleRes?.success === true ? 1 : 0,
        failedCount: singleRes?.success === true ? 0 : 1,
        error: singleRes?.success === true ? null : (singleRes?.error || 'Warehouse arrival email failed'),
        results: [singleRes]
      };
    }

    const summaryArr = Array.isArray(receiptSummary) ? receiptSummary : [];
    const results = [];
    for (const grpReports of groups) {
      const firstRep = grpReports[0] || {};
      const cp = firstRep?.ai_document_metadata?.customer_pickup || {};
      const grpIds = new Set(grpReports.map((r) => String(r.id ?? r.rma_number)));
      const grpRmaNums = new Set(grpReports.map((r) => String(r.rma_number || '').trim().toUpperCase()));
      const grpSummary = summaryArr.filter(
        (s) =>
          (s?.id != null && grpIds.has(String(s.id))) ||
          (s?.rma_number && grpRmaNums.has(String(s.rma_number).trim().toUpperCase()))
      );
      const primaryEmail = cp.customer_email_to || firstRep.ae_email || '';
      const dedupRecip = mergeAndDeduplicateRecipients({
        to: primaryEmail,
        extraTo: !primaryEmail ? (cp.destination_contact_email || '') : '',
        cc: cp.customer_email_cc || ''
      });
      const r = await this.sendCustomerWarehouseArrivalEmail({
        reports: grpReports,
        receiptSummary: grpSummary,
        dispatchInfo: {
          ...dispatchInfo,
          ...cp,
          destination_name: cp.destination_name || firstRep.store_branch || firstRep.reporter_name || '',
          destination_contact_phone: cp.destination_contact_phone || '',
          customer_email_to: dedupRecip.toList.join(', '),
          customer_email_cc: dedupRecip.ccList.join(', ')
        },
        warehousePhotos,
        isTestMode,
        customerEmailTo: dedupRecip.toList.join(', '),
        customerEmailCc: dedupRecip.ccList.join(', ')
      });
      results.push(r);
    }
    return {
      success: results.length > 0 && results.every((r) => r?.success === true),
      sentCount: results.filter((r) => r?.success === true).length,
      failedCount: results.filter((r) => r?.success !== true).length,
      error: results.find((r) => r?.success !== true)?.error || null,
      results
    };
  },

  /**
   * Customer Hub Stage C Email: [Items Arrived at Warehouse]
   * Includes Expected vs Received Qty completeness table, pickup team info/photos,
   * and NEW warehouse photos of brought-back damaged items (replacing initial customer photos).
   */
  async sendCustomerWarehouseArrivalEmail({
    reports = [],
    receiptSummary = [],
    dispatchInfo = {},
    warehousePhotos = [],
    isTestMode = false,
    customRecipients = null,
    customerEmailTo = undefined,
    customerEmailCc = undefined,
    hasExplicitExternalOverride = false
  } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) return { success: false, error: 'No RMAs provided.' };

    const testActive = Boolean(
      this.resolveTestModeActive(list[0], isTestMode) ||
      list.some((r) => isTestRecord(r))
    );
    const isLiveRecordInGlobalTest = testActive && !list.some((r) => isTestRecord(r));
    const first = list[0];
    const resolvedCustomerTo = isLiveRecordInGlobalTest
      ? ''
      : (hasExplicitExternalOverride
          ? String(customerEmailTo || '').trim()
          : (customerEmailTo ||
              dispatchInfo.customer_email_to ||
              first?.ai_document_metadata?.customer_pickup?.customer_email_to ||
              first?.ai_document_metadata?.customer_pickup?.destination_contact_email ||
              ''));
    const resolvedCustomerCc = isLiveRecordInGlobalTest
      ? ''
      : (hasExplicitExternalOverride
          ? String(customerEmailCc || '').trim()
          : (customerEmailCc ||
              dispatchInfo.customer_email_cc ||
              first?.ai_document_metadata?.customer_pickup?.customer_email_cc ||
              ''));
    const resolvedContactPhone = normalizePhMobileNumber(
      dispatchInfo.destination_contact_phone ||
      first?.ai_document_metadata?.customer_pickup?.destination_contact_phone ||
      ''
    );
    const config = this.resolveCompanyConfig(first, 'pickup_debit_claim', testActive);
    const sandboxEmail = this.getTestSandboxEmail();
    const baseProfile = customRecipients || this.getEmailProfile('pickup_debit_claim', testActive);
    const extraTo = splitEmailListPreserveSynthetic(resolvedCustomerTo);
    const extraCc = splitEmailListPreserveSynthetic(resolvedCustomerCc);
    const aeCcList = !testActive
      ? Array.from(new Set(list.map((r) => String(r?.ae_email || '').trim().toLowerCase()).filter((e) => e.includes('@'))))
      : [];
    const toList = Array.from(new Set([...(baseProfile.toList || []), ...extraTo]));
    const ccList = Array.from(new Set([...(baseProfile.ccList || []), ...aeCcList, ...extraCc])).filter((e) => !toList.includes(e));

    const liveBaseProfile = testActive ? this.getEmailProfile('pickup_debit_claim', false) : null;
    const livePreviewTo = testActive
      ? Array.from(new Set([...(liveBaseProfile?.toList || []), ...extraTo]))
      : [];
    const livePreviewCc = testActive
      ? Array.from(new Set([...(liveBaseProfile?.ccList || []), ...extraCc])).filter((e) => !livePreviewTo.includes(e))
      : [];

    const batchId = dispatchInfo.pickup_batch_id || first?.ai_document_metadata?.customer_pickup?.pickup_batch_id || 'WAREHOUSE-RECEIPT';
    const customerLabel =
      dispatchInfo.destination_name ||
      first?.ai_document_metadata?.customer_pickup?.destination_name ||
      first.store_branch ||
      first.reporter_name ||
      'Customer';
    const allComplete = receiptSummary.length > 0 && receiptSummary.every((s) => s.isComplete);
    const completenessLabel = allComplete ? 'COMPLETE' : 'INCOMPLETE / SHORT';
    const subjectPrefix = testActive ? '[TEST] ' : '';
    const subject = `${subjectPrefix}[Items Arrived at Warehouse - ${completenessLabel}] ${batchId}: ${customerLabel}`;

    const rowsHtml = receiptSummary.map((s, idx) => `
      <tr style="border-bottom:1px solid #e2e8f0;">
        <td style="padding:8px;font-family:monospace;font-weight:700;">${idx + 1}. ${s.rma_number}</td>
        <td style="padding:8px;">${s.name || 'Item'}<br/><span style="color:#64748b;font-size:11px;">${s.sku || ''}</span></td>
        <td style="padding:8px;text-align:right;">${s.expectedQty}</td>
        <td style="padding:8px;text-align:right;font-weight:700;">${s.receivedQty}</td>
        <td style="padding:8px;font-weight:700;color:${s.isComplete ? '#047857' : '#b91c1c'};">
          ${s.isComplete ? '✅ Complete' : `⚠️ Short by ${s.shortageQty}`}
        </td>
      </tr>
    `).join('');

    const dispatchPhotoGroups = dispatchInfo.dispatch_photos || dispatchInfo.photos || {};
    const teamPhotoUrls = [
      ...(dispatchPhotoGroups.driver_license_front || []),
      ...(dispatchPhotoGroups.driver_license_back || []),
      ...(dispatchPhotoGroups.driver_handover || []),
      ...(dispatchPhotoGroups.truck_plate || [])
    ].filter(Boolean);

    const renderPhotoGrid = (title, urls) => {
      if (!urls.length) return '';
      return `
        <div style="margin-top:16px;">
          <h4 style="margin:0 0 8px 0;font-size:13px;color:#0f172a;">${title} (${urls.length})</h4>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${urls.slice(0, 12).map((u, i) => `
              <a href="${u}" target="_blank" style="display:inline-block;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;text-decoration:none;">
                <img src="${u}" alt="${title} ${i + 1}" style="width:120px;height:90px;object-fit:cover;display:block;" />
              </a>
            `).join('')}
          </div>
        </div>
      `;
    };

    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:0 auto;color:#0f172a;">
        <div style="background:${allComplete ? '#065f46' : '#9a3412'};color:#ffffff;padding:16px 20px;border-radius:12px 12px 0 0;">
          <h2 style="margin:0;font-size:18px;">📦 Customer Return Items Arrived at Warehouse (${completenessLabel})</h2>
          <p style="margin:4px 0 0 0;font-size:12px;opacity:0.9;">Batch ID: <strong>${batchId}</strong> • Customer / Store: <strong>${customerLabel}</strong></p>
        </div>
        <div style="padding:18px 20px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;background:#ffffff;">
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:14px;font-size:12px;">
            <strong>Pickup Team &amp; Receiving Details:</strong><br/>
            Driver / Staff: <strong>${dispatchInfo.driver_name || 'N/A'}</strong> • Vehicle Plate: <strong>${dispatchInfo.truck_plate || 'N/A'}</strong><br/>
            Received &amp; Verified By (Staff): <strong>${dispatchInfo.received_by || 'Warehouse Staff'}</strong>
            ${dispatchInfo.receipt_notes ? `<br/>Notes: ${dispatchInfo.receipt_notes}` : ''}
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="background:#f1f5f9;text-align:left;">
                <th style="padding:8px;">RMA #</th>
                <th style="padding:8px;">Product</th>
                <th style="padding:8px;text-align:right;">Expected</th>
                <th style="padding:8px;text-align:right;">Received</th>
                <th style="padding:8px;">Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          ${renderPhotoGrid('Warehouse Arrival Photos — Brought-Back Damaged Items', warehousePhotos)}
          ${renderPhotoGrid('Pickup Team, Valid ID & Vehicle Plate Photos', teamPhotoUrls)}
        </div>
      </div>
    `;

    const arrivalPlainText = [
      subject,
      `Batch ID: ${batchId}`,
      `Customer / Store: ${customerLabel}`,
      `Driver / Staff: ${dispatchInfo.driver_name || 'N/A'} | Vehicle Plate: ${dispatchInfo.truck_plate || 'N/A'}`,
      `Received & Verified By: ${dispatchInfo.received_by || 'Warehouse Staff'}`,
      ...(dispatchInfo.receipt_notes ? [`Notes: ${dispatchInfo.receipt_notes}`] : []),
      ...receiptSummary.map(
        (s, idx) =>
          `${idx + 1}. ${s.rma_number} — ${s.name || 'Item'} | Expected: ${s.expectedQty} | Received: ${s.receivedQty} (${s.isComplete ? 'Complete' : `Short by ${s.shortageQty}`})`
      )
    ].join('\n');

    const emailResult = await this._postSendEmail(
      {
        from: config.senderEmail,
        fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
        to: toList.join(', '),
        cc: ccList,
        subject,
        html,
        text: arrivalPlainText,
        emailType: 'customer_warehouse_arrival',
        sandboxEmail,
        externalRecipientContext: {
          partyType: 'customer',
          partyName: customerLabel,
          externalTo: extraTo,
          externalCc: extraCc
        },
        isTestMode: testActive,
        isTestModeExplicitRecipients: testActive,
        ...(testActive ? {
          hasCustomTestRecipients: Boolean(extraTo.length > 0 || extraCc.length > 0 || customRecipients),
          testToList: toList,
          testCcList: ccList,
          liveRecipientsPreview: {
            toList: livePreviewTo,
            ccList: livePreviewCc,
            customerToList: extraTo,
            customerCcList: extraCc,
            supplierToList: [],
            supplierCcList: []
          }
        } : {})
      },
      { label: 'Customer warehouse arrival email' }
    );

    // Semaphore SMS fallback ONLY when customer has NO email (TO or CC), valid PH mobile, AND External Delivery Controls ON
    const totalRec = receiptSummary.reduce((sum, s) => sum + (Number(s.receivedQty) || 0), 0);
    const totalExp = receiptSummary.reduce((sum, s) => sum + (Number(s.expectedQty) || 0), 0);
    const qtySummary = totalExp > 0 ? `${totalRec}/${totalExp} pcs` : `${list.length} item(s)`;
    const smsResult = !isLiveRecordInGlobalTest
      ? await this._attemptExternalSmsFallback({
          partyType: 'customer',
          partyName: customerLabel,
          emailType: 'customer_warehouse_arrival',
          externalTo: extraTo,
          externalCc: extraCc,
          phone: resolvedContactPhone,
          reports: list,
          eventType: 'customer_warehouse_arrival',
          templateData: {
            rmaNumber: first?.rma_number || batchId,
            batchId,
            itemCount: list.length,
            qtySummary,
            completeness: allComplete ? 'Complete' : 'Incomplete/Short'
          },
          rmaNumber: first?.rma_number || batchId,
          isTestMode: testActive
        })
      : null;

    return smsResult ? { ...emailResult, smsResult } : emailResult;
  },

  /**
   * Customer Hub Stage D5 Email: [Claim Rejected]
   */
  async sendCustomerClaimRejectedEmail({
    reports = [],
    rejectionReason = '',
    notes = '',
    proofPhotos = [],
    isTestMode = false,
    customRecipients = null,
    customerEmailTo = '',
    customerEmailCc = '',
    customerContactPhone = ''
  } = {}) {
    const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
    if (list.length === 0) return { success: false, error: 'No RMAs provided.' };

    const testActive = Boolean(
      this.resolveTestModeActive(list[0], isTestMode) ||
      list.some((r) => isTestRecord(r))
    );
    const isLiveRecordInGlobalTest = testActive && !list.some((r) => isTestRecord(r));
    const config = this.resolveCompanyConfig(list[0], 'pickup_debit_claim', testActive);
    const sandboxEmail = this.getTestSandboxEmail();
    const baseProfile = customRecipients || this.getEmailProfile('pickup_debit_claim', testActive);
    const extraTo = isLiveRecordInGlobalTest ? [] : splitEmailListPreserveSynthetic(customerEmailTo);
    const extraCc = isLiveRecordInGlobalTest ? [] : splitEmailListPreserveSynthetic(customerEmailCc);
    const aeCcList = !testActive
      ? Array.from(new Set(list.map((r) => String(r?.ae_email || '').trim().toLowerCase()).filter((e) => e.includes('@'))))
      : [];
    const toList = Array.from(new Set([...(baseProfile.toList || []), ...extraTo]));
    const ccList = Array.from(new Set([...(baseProfile.ccList || []), ...aeCcList, ...extraCc])).filter((e) => !toList.includes(e));

    const liveBaseProfile = testActive ? this.getEmailProfile('pickup_debit_claim', false) : null;
    const livePreviewTo = testActive
      ? Array.from(new Set([...(liveBaseProfile?.toList || []), ...extraTo]))
      : [];
    const livePreviewCc = testActive
      ? Array.from(new Set([...(liveBaseProfile?.ccList || []), ...extraCc])).filter((e) => !livePreviewTo.includes(e))
      : [];

    const first = list[0];
    const customerLabel = first.store_branch || first.reporter_name || 'Customer';
    const subjectPrefix = testActive ? '[TEST] ' : '';
    const subject = `${subjectPrefix}[Claim Rejected] ${customerLabel} (${list.length} RMA${list.length > 1 ? 's' : ''})`;

    const rowsHtml = list.map((r, idx) => `
      <tr style="border-bottom:1px solid #e2e8f0;">
        <td style="padding:8px;font-family:monospace;font-weight:700;">${idx + 1}. ${r.rma_number || ''}</td>
        <td style="padding:8px;">${r.name || 'Item'}</td>
        <td style="padding:8px;text-align:right;font-weight:700;">${r.quantity || r.total_quantity || 1} ${r.unit_name || 'pc'}</td>
      </tr>
    `).join('');

    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:0 auto;color:#0f172a;">
        <div style="background:#9f1239;color:#ffffff;padding:16px 20px;border-radius:12px 12px 0 0;">
          <h2 style="margin:0;font-size:18px;">❌ Customer Return Claim Rejected</h2>
          <p style="margin:4px 0 0 0;font-size:12px;opacity:0.9;">Customer / Store: <strong>${customerLabel}</strong></p>
        </div>
        <div style="padding:18px 20px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;background:#ffffff;">
          <div style="background:#fff1f2;border:1px solid #fecdd3;border-radius:10px;padding:12px;margin-bottom:14px;font-size:13px;">
            <strong>Rejection Reason:</strong> ${rejectionReason}
            ${notes ? `<br/><span style="font-size:12px;color:#475569;">Details: ${notes}</span>` : ''}
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="background:#f1f5f9;text-align:left;">
                <th style="padding:8px;">RMA #</th>
                <th style="padding:8px;">Product</th>
                <th style="padding:8px;text-align:right;">Qty</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          ${proofPhotos.length > 0 ? `
            <div style="margin-top:16px;">
              <h4 style="margin:0 0 8px 0;font-size:13px;">Inspection Proof Photos (${proofPhotos.length})</h4>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                ${proofPhotos.slice(0, 10).map((u, i) => `
                  <a href="${u}" target="_blank" style="display:inline-block;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;">
                    <img src="${u}" alt="Proof ${i + 1}" style="width:120px;height:90px;object-fit:cover;display:block;" />
                  </a>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    const rejectPlainText = [
      subject,
      `Customer / Store: ${customerLabel}`,
      `Rejection Reason: ${rejectionReason}`,
      ...(notes ? [`Details: ${notes}`] : []),
      ...list.map((r, idx) => `${idx + 1}. ${r.rma_number || ''} — ${r.name || 'Item'} (${r.quantity || r.total_quantity || 1} ${r.unit_name || 'pc'})`)
    ].join('\n');

    const emailResult = await this._postSendEmail(
      {
        from: config.senderEmail,
        fromName: testActive ? `[TEST] ${config.senderName}` : config.senderName,
        to: toList.join(', '),
        cc: ccList,
        subject,
        html,
        text: rejectPlainText,
        emailType: 'customer_claim_rejected',
        sandboxEmail,
        externalRecipientContext: {
          partyType: 'customer',
          partyName: customerLabel,
          externalTo: extraTo,
          externalCc: extraCc
        },
        isTestMode: testActive,
        isTestModeExplicitRecipients: testActive,
        ...(testActive ? {
          hasCustomTestRecipients: Boolean(extraTo.length > 0 || extraCc.length > 0 || customRecipients),
          testToList: toList,
          testCcList: ccList,
          liveRecipientsPreview: {
            toList: livePreviewTo,
            ccList: livePreviewCc,
            customerToList: extraTo,
            customerCcList: extraCc,
            supplierToList: [],
            supplierCcList: []
          }
        } : {})
      },
      { label: 'Customer claim rejected email' }
    );

    const totalRejectQty = list.reduce((sum, r) => sum + (Number(r?.quantity || r?.total_quantity) || 1), 0);
    const smsResult = !isLiveRecordInGlobalTest
      ? await this._attemptExternalSmsFallback({
          partyType: 'customer',
          partyName: customerLabel,
          emailType: 'customer_claim_rejected',
          externalTo: extraTo,
          externalCc: extraCc,
          phone: customerContactPhone,
          reports: list,
          eventType: 'customer_claim_rejected',
          templateData: {
            rmaNumber: first?.rma_number || 'RMA',
            itemCount: list.length,
            qtySummary: `${totalRejectQty} pcs`,
            rejectionReason
          },
          rmaNumber: first?.rma_number || '',
          isTestMode: testActive
        })
      : null;

    return smsResult ? { ...emailResult, smsResult } : emailResult;
  },

  /**
   * Diagnostic: Test Google SMTP connection and authentication credentials
   */
  async testSmtpConnection() {
    try {
      const res = await fetch('/api/send-email?action=test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test-connection' })
      });
      if (!res.ok) {
        return { success: false, error: `HTTP ${res.status}: ${await res.text()}` };
      }
      return await res.json();
    } catch (err) {
      return { success: false, error: err.message };
    }
  }
};

