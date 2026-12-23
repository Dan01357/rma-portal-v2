import React, { useState, useEffect } from 'react';
import { 
  Settings, 
  ToggleLeft, 
  ToggleRight, 
  Database, 
  Mail, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle,
  QrCode,
  Users,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  Check,
  AtSign,
  Shield,
  KeyRound,
  ExternalLink,
  MapPin,
  FileSpreadsheet,
  Send,
  Clock,
  FlaskConical,
  BookOpen,
  X,
  Zap,
  Timer,
  Eye,
  EyeOff,
  Building2,
  Smartphone
} from 'lucide-react';
import { rmaApi, supabase } from '../supabaseClient';
import {
  normalizePhMobileNumber,
  formatPhMobileDisplay,
  TEST_SANDBOX_PHONE_STORAGE_KEY
} from '../utils/smsHelpers';
import {
  applyEmailTestMode,
  getWarehouseLocations,
  DEFAULT_KNOWN_GPS_LOCATIONS,
  formatGpsAddressParts,
  getGpsMapUrl,
  formatDateTimeYmdHm
} from '../utils/rmaHelpers';
import {
  formatTime12hFromHhmm,
  formatDurationCompact,
  normalizeTestStepIntervalSeconds
} from '../utils/followUpWorkflow';
import { DEFAULT_MATRIX_START_DATE } from '../utils/exportMatrixXlsx';
import { notificationService, EMAIL_PROFILE_TYPES } from '../services/notificationService';
import {
  getCompanyProfiles,
  loadCompanyProfiles,
  saveCompanyProfiles,
  resetCompanyProfiles
} from '../utils/companyProfiles';
import {
  getSignatorySettings,
  loadSignatorySettings,
  saveSignatorySettings,
  resetSignatorySettings
} from '../utils/signatorySettings';
import EmailChipInput from './EmailChipInput';
import { purchaseOrdersApi } from '../services/purchaseOrdersApi';
import ApiKeysManagementSection from './ApiKeysManagementSection';
import WarehouseLocationsModal from './WarehouseLocationsModal';
import EmailRecipientsEditor from './EmailRecipientsEditor';
import SupplierDirectoryModal from './SupplierDirectoryModal';
import ExternalEmailDeliveryCard from './ExternalEmailDeliveryCard';
import WeeklySupplierReportCard from './WeeklySupplierReportCard';
import AutopilotPlaylistsPanel from './AutopilotPlaylistsPanel';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import {
  useExternalEmailDeliveryStatus,
  getEffectiveDeliveryState
} from '../utils/emailDeliveryTransparency';

export default function SettingsTab({ 
  isTestMode, 
  onToggleTestMode,
  onOpenPortalQr,
  currentUser,
  viewMode = 'settings',
  initialSubTab = 'emails',
  onNavigateTab = null,
  autopilotState = null,
  onStartAutopilot = null,
  onStopAutopilot = null
}) {
  const isDesktopMd = useIsDesktopMd();
  const [activeSettingsSubTab, setActiveSettingsSubTab] = useState(initialSubTab || 'emails');
  useEffect(() => {
    if (initialSubTab) setActiveSettingsSubTab(initialSubTab);
  }, [initialSubTab]);
  const [connectionStatus, setConnectionStatus] = useState({
    loading: false,
    checked: false,
    connected: false,
    message: ''
  });

  const [smtpStatus, setSmtpStatus] = useState({
    loading: false,
    checked: false,
    success: false,
    message: '',
    diagnostic: '',
    passLength: null,
    hadSpaces: false
  });

  const [replySyncDiagnostics, setReplySyncDiagnostics] = useState({
    loading: false,
    runningSync: false,
    statusSummary: null,
    logs: [],
    processedMessageIdCount: 0,
    error: ''
  });

  const [dailyMatrixStatus, setDailyMatrixStatus] = useState({
    loading: false,
    done: false,
    success: false,
    message: '',
    detail: ''
  });

  // Per-Email Recipient Manager Active Type & Scope (Live vs Test) + Matrix Config State
  const [activeEmailProfileType, setActiveEmailProfileType] = useState('new_rma');
  const [recipientScopeIsTest, setRecipientScopeIsTest] = useState(() => Boolean(isTestMode));
  const [syncMatrixFeedback, setSyncMatrixFeedback] = useState('');
  const [testGlobalRecipients, setTestGlobalRecipients] = useState(() => notificationService.getEmailSettings(true));
  const [newTestToInput, setNewTestToInput] = useState('');
  const [newTestCcInput, setNewTestCcInput] = useState('');
  const [isSavingTestGlobal, setIsSavingTestGlobal] = useState(false);
  const [testGlobalFeedback, setTestGlobalFeedback] = useState(null);
  const [matrixConfig, setMatrixConfig] = useState(() => notificationService.getDailyMatrixConfig());
  const [isSavingMatrixConfig, setIsSavingMatrixConfig] = useState(false);
  const [matrixConfigFeedback, setMatrixConfigFeedback] = useState(null);
  const [ledgerSchedules, setLedgerSchedules] = useState(() => notificationService.getLedgerReportSchedulesConfig());
  const [isSavingLedgerSchedules, setIsSavingLedgerSchedules] = useState(false);
  const [ledgerScheduleFeedback, setLedgerScheduleFeedback] = useState(null);
  const [sendingLedgerType, setSendingLedgerType] = useState(null);

  // Editable Operating Company Profiles & Addresses (Pingcon, Keysys, Bonita, A2Z2GO)
  const [companyProfiles, setCompanyProfiles] = useState(() => getCompanyProfiles());
  const [isSavingCompanyProfiles, setIsSavingCompanyProfiles] = useState(false);
  const [companyProfilesFeedback, setCompanyProfilesFeedback] = useState(null);

  // Editable Official Form Signatories (Finance Head & Warehouse Head) — Strictly Separated Live vs Test
  const [signatories, setSignatories] = useState(() => getSignatorySettings({ isTestMode: Boolean(isTestMode) }));
  const [isSavingSignatories, setIsSavingSignatories] = useState(false);
  const [signatoriesFeedback, setSignatoriesFeedback] = useState(null);

  useEffect(() => {
    let active = true;
    const scopeTest = Boolean(isTestMode);
    setSignatories(getSignatorySettings({ isTestMode: scopeTest }));
    setSignatoriesFeedback(null);
    loadSignatorySettings({ isTestMode: scopeTest }).then((loaded) => {
      if (active && loaded) {
        setSignatories(loaded);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [isTestMode]);

  const handleSaveSignatories = async () => {
    setIsSavingSignatories(true);
    setSignatoriesFeedback(null);
    try {
      const saved = await saveSignatorySettings(signatories, { isTestMode: Boolean(isTestMode) });
      setSignatories(saved);
      setSignatoriesFeedback({
        type: 'success',
        message: `${isTestMode ? '[Test Mode] ' : '[Live] '}Official form signatories saved and synced (read-only across operational modals, forms, PDFs & emails).`
      });
    } catch (err) {
      setSignatoriesFeedback({ type: 'error', message: err?.message || 'Failed to save signatory settings.' });
    } finally {
      setIsSavingSignatories(false);
    }
  };

  const handleResetSignatories = async () => {
    setIsSavingSignatories(true);
    setSignatoriesFeedback(null);
    try {
      const defaults = await resetSignatorySettings({ isTestMode: Boolean(isTestMode) });
      setSignatories(defaults);
      setSignatoriesFeedback({
        type: 'success',
        message: `${isTestMode ? '[Test Mode] ' : '[Live] '}Signatories restored to defaults (Finance Head: Analiza B. Benoza, Warehouse Head: blank).`
      });
    } catch (err) {
      setSignatoriesFeedback({ type: 'error', message: err?.message || 'Failed to reset signatories.' });
    } finally {
      setIsSavingSignatories(false);
    }
  };

  useEffect(() => {
    let active = true;
    loadCompanyProfiles().then((loaded) => {
      if (active && Array.isArray(loaded)) {
        setCompanyProfiles(loaded);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const handleUpdateCompanyAddress = (shortLabel, nextAddress) => {
    setCompanyProfiles((prev) =>
      prev.map((c) => (c.shortLabel === shortLabel ? { ...c, address: nextAddress } : c))
    );
  };

  const handleSaveCompanyProfiles = async () => {
    setIsSavingCompanyProfiles(true);
    setCompanyProfilesFeedback(null);
    try {
      const saved = await saveCompanyProfiles(companyProfiles);
      setCompanyProfiles(saved);
      setCompanyProfilesFeedback({ type: 'success', message: 'Company addresses saved and synced to all printable forms & PDFs.' });
    } catch (err) {
      setCompanyProfilesFeedback({ type: 'error', message: err?.message || 'Failed to save company addresses.' });
    } finally {
      setIsSavingCompanyProfiles(false);
    }
  };

  const handleResetCompanyProfiles = async () => {
    setIsSavingCompanyProfiles(true);
    setCompanyProfilesFeedback(null);
    try {
      const defaults = await resetCompanyProfiles();
      setCompanyProfiles(defaults);
      setCompanyProfilesFeedback({ type: 'success', message: 'Company addresses restored to factory defaults.' });
    } catch (err) {
      setCompanyProfilesFeedback({ type: 'error', message: err?.message || 'Failed to reset company addresses.' });
    } finally {
      setIsSavingCompanyProfiles(false);
    }
  };

  // Known Warehouse / Dock GPS Anchors State
  const [knownGpsAnchors, setKnownGpsAnchors] = useState(() => {
    try {
      const raw = localStorage.getItem('rma_portal_known_gps_locations');
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {}
    return DEFAULT_KNOWN_GPS_LOCATIONS;
  });
  const [isSavingGpsAnchors, setIsSavingGpsAnchors] = useState(false);
  const [gpsAnchorsFeedback, setGpsAnchorsFeedback] = useState(null);

  const [testSandboxEmail, setTestSandboxEmail] = useState(() => notificationService.getTestSandboxEmail());
  const [sandboxEmailInput, setSandboxEmailInput] = useState(() => notificationService.getTestSandboxEmail());
  const [isSavingSandboxEmail, setIsSavingSandboxEmail] = useState(false);
  const [sandboxEmailFeedback, setSandboxEmailFeedback] = useState(null);
  const [testSandboxPhone, setTestSandboxPhone] = useState(() => notificationService.getTestSandboxPhone());
  const [sandboxPhoneInput, setSandboxPhoneInput] = useState(() => notificationService.getTestSandboxPhone());
  const [isSavingSandboxPhone, setIsSavingSandboxPhone] = useState(false);
  const [sandboxPhoneFeedback, setSandboxPhoneFeedback] = useState(null);
  const [smsStatus, setSmsStatus] = useState(null);
  const [isTestingSms, setIsTestingSms] = useState(false);

  const [followUpConfig, setFollowUpConfig] = useState(() => notificationService.getDailyFollowUpConfig());
  const { extConfig: liveExtEmailConfig } = useExternalEmailDeliveryStatus(isTestMode);
  const step2ExtState = getEffectiveDeliveryState(liveExtEmailConfig, 'supplier', 'supplier_followup');
  const autoDisposeExtState = getEffectiveDeliveryState(liveExtEmailConfig, 'supplier', 'rma_auto_disposed');
  const followUpDirtyRef = React.useRef(false);
  const [isSavingFollowUpConfig, setIsSavingFollowUpConfig] = useState(false);
  const [followUpConfigFeedback, setFollowUpConfigFeedback] = useState(null);
  const [isDirectoryOpen, setIsDirectoryOpen] = useState(false);

  const [followUpLogsState, setFollowUpLogsState] = useState({
    loading: false,
    statusSummary: null,
    logs: [],
    error: ''
  });

  const [xlsxProtection, setXlsxProtection] = useState(() => notificationService.getXlsxProtectionConfig());
  const [showXlsxPassword, setShowXlsxPassword] = useState(false);
  const [isSavingXlsxProt, setIsSavingXlsxProt] = useState(false);
  const [xlsxProtFeedback, setXlsxProtFeedback] = useState(null);

  const [summaryEmailStatus, setSummaryEmailStatus] = useState({ loading: false, done: false, success: false, message: '' });
  const [auditMatrixStatus, setAuditMatrixStatus] = useState({ loading: false, done: false, success: false, message: '' });
  const [isSecondPartyModalOpen, setIsSecondPartyModalOpen] = useState(false);
  const [secondPartyCounts, setSecondPartyCounts] = useState(() => notificationService.getSecondPartyAuditCounts());
  const [isSavingSecondParty, setIsSavingSecondParty] = useState(false);
  const [secondPartyFeedback, setSecondPartyFeedback] = useState(null);

  // Super Admin Configurable RMA Email Recipients State
  const [mainRecipient, setMainRecipient] = useState('azgodev@gmail.com');
  const [ccRecipients, setCcRecipients] = useState([
    'mgan@pingconmarketing.com',
    'marketing@pingconmarketing.com',
    'azgan@pingconmarketing.com',
    'jaezelle.benito@pingconmarketing.com'
  ]);
  const [newCcInput, setNewCcInput] = useState('');
  const [isSavingRecipients, setIsSavingRecipients] = useState(false);
  const [recipientFeedback, setRecipientFeedback] = useState(null);

  // Live Product Catalog API State
  const [poApiKey, setPoApiKey] = useState(() => purchaseOrdersApi.getApiKey() || '');
  const [showPoApiKey, setShowPoApiKey] = useState(false);
  const [poApiStatus, setPoApiStatus] = useState({
    loading: false,
    checked: false,
    connected: false,
    message: ''
  });
  const [isSavingPoKey, setIsSavingPoKey] = useState(false);
  const [poKeyFeedback, setPoKeyFeedback] = useState(null);

  // Warehouse Locations Management State
  const [isLocationsModalOpen, setIsLocationsModalOpen] = useState(false);
  const [locationsList, setLocationsList] = useState(() => getWarehouseLocations());

  const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
  const supabaseKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

  useEffect(() => {
    const handleLocs = () => setLocationsList(getWarehouseLocations());
    window.addEventListener('rma-locations-changed', handleLocs);
    return () => window.removeEventListener('rma-locations-changed', handleLocs);
  }, []);

  useEffect(() => {
    handleCheckConnection();
    handleCheckPoApi();

    // Auto-sync Catalog API key from/to Supabase cloud for seamless mobile/desktop sharing
    purchaseOrdersApi.loadApiKeyFromCloud().then(cloudKey => {
      if (cloudKey) {
        setPoApiKey(cloudKey);
        handleCheckPoApi();
      } else {
        const localKey = purchaseOrdersApi.getApiKey();
        if (localKey && localKey !== 'pk_live_po_cloud_db_2026_dev_key') {
          purchaseOrdersApi.setApiKey(localKey);
        }
      }
    });

    // 1. Load active email recipient settings & matrix config
    const active = notificationService.getEmailSettings();
    if (active?.toEmail) setMainRecipient(active.toEmail);
    if (Array.isArray(active?.baseCcList)) setCcRecipients(active.baseCcList);
    setMatrixConfig(notificationService.getDailyMatrixConfig());
    setFollowUpConfig(notificationService.getDailyFollowUpConfig());
    const initialSandbox = notificationService.getTestSandboxEmail();
    setTestSandboxEmail(initialSandbox);
    setSandboxEmailInput(initialSandbox);
    const initialSandboxPhone = notificationService.getTestSandboxPhone();
    setTestSandboxPhone(initialSandboxPhone);
    setSandboxPhoneInput(initialSandboxPhone);
    setTestGlobalRecipients(notificationService.getEmailSettings(true));

    // One-time lightweight Semaphore SMS status check (zero polling)
    notificationService.checkSmsStatus().then((st) => {
      if (st && typeof st === 'object') setSmsStatus(st);
    }).catch(() => {});

    // 2. Load global + per-type profiles + matrix config from Supabase rma_settings
    notificationService.loadAllEmailProfilesFromDb().then(({ globalSettings, testSettings, dailyMatrixConfig, dailyFollowUpConfig, testSandboxEmail: dbSandbox, testSandboxPhone: dbSandboxPhone }) => {
      if (globalSettings?.toEmail) setMainRecipient(globalSettings.toEmail);
      if (Array.isArray(globalSettings?.baseCcList)) setCcRecipients(globalSettings.baseCcList);
      if (testSettings) setTestGlobalRecipients(testSettings);
      if (dailyMatrixConfig) setMatrixConfig(dailyMatrixConfig);
      setLedgerSchedules(notificationService.getLedgerReportSchedulesConfig());
      if (dailyFollowUpConfig && !followUpDirtyRef.current) setFollowUpConfig(dailyFollowUpConfig);
      if (dbSandbox) {
        setTestSandboxEmail(dbSandbox);
        setSandboxEmailInput(dbSandbox);
      }
      if (dbSandboxPhone !== undefined) {
        setTestSandboxPhone(dbSandboxPhone);
        setSandboxPhoneInput(dbSandboxPhone);
      }
    });

    // 2b. Load Known Warehouse / Dock GPS Anchors from Supabase rma_settings
    (async () => {
      try {
        const { data, error } = await supabase
          .from('rma_settings')
          .select('value')
          .eq('key', 'known_gps_locations')
          .maybeSingle();
        if (!error && data && data.value != null) {
          let parsed = data.value;
          if (typeof parsed === 'string') {
            try { parsed = JSON.parse(parsed); } catch { parsed = null; }
          }
          if (Array.isArray(parsed) && parsed.length > 0) {
            setKnownGpsAnchors(parsed);
            try { localStorage.setItem('rma_portal_known_gps_locations', JSON.stringify(parsed)); } catch {}
          }
        }
      } catch {}
    })();

    const handleSyncRecipients = (evt) => {
      if (evt?.type === 'storage') {
        const storageKey = String(evt?.key || '');
        if (!storageKey) return; // Ignore synthetic new Event('storage'); handled via granular rma-settings-changed
        if (storageKey === 'rma_portal_email_recipients') {
          const updated = notificationService.getEmailSettings(false);
          if (updated?.toEmail) setMainRecipient(updated.toEmail);
          if (Array.isArray(updated?.baseCcList)) setCcRecipients(updated.baseCcList);
        } else if (storageKey === 'rma_portal_test_email_recipients' || storageKey === 'rma_portal_test_sandbox_email' || storageKey === TEST_SANDBOX_PHONE_STORAGE_KEY) {
          setTestGlobalRecipients(notificationService.getEmailSettings(true));
          if (storageKey === 'rma_portal_test_sandbox_email') {
            const curSandbox = notificationService.getTestSandboxEmail();
            setTestSandboxEmail(curSandbox);
            setSandboxEmailInput(curSandbox);
          }
          if (storageKey === TEST_SANDBOX_PHONE_STORAGE_KEY) {
            const curPhone = notificationService.getTestSandboxPhone();
            setTestSandboxPhone(curPhone);
            setSandboxPhoneInput(curPhone);
          }
        } else if (storageKey === 'rma_portal_daily_matrix_config') {
          setMatrixConfig(notificationService.getDailyMatrixConfig());
        } else if (storageKey === 'rma_portal_daily_followup_config') {
          setFollowUpConfig(notificationService.getDailyFollowUpConfig());
        }
        return;
      }
      const detail = evt?.detail && typeof evt.detail === 'object' ? evt.detail : null;
      const syncAll = !detail || Boolean(detail.loadedFromDb);
      if (syncAll || detail.toEmail || detail.baseCcList || detail.settings) {
        const updated = notificationService.getEmailSettings(false);
        if (updated?.toEmail) setMainRecipient(updated.toEmail);
        if (Array.isArray(updated?.baseCcList)) setCcRecipients(updated.baseCcList);
      }
      if (syncAll || detail.testSettings || detail.testSandboxEmail) {
        setTestGlobalRecipients(notificationService.getEmailSettings(true));
      }
      if (syncAll || detail.dailyMatrixConfig) {
        setMatrixConfig(notificationService.getDailyMatrixConfig());
      }
      if (syncAll || detail.ledgerReportSchedules) {
        setLedgerSchedules(notificationService.getLedgerReportSchedulesConfig());
      }
      if ((syncAll || detail.dailyFollowUpConfig) && !followUpDirtyRef.current) {
        setFollowUpConfig(notificationService.getDailyFollowUpConfig());
      }
      if (syncAll || detail.xlsxProtectionConfig) {
        setXlsxProtection(notificationService.getXlsxProtectionConfig());
      }
      if (syncAll || detail.secondPartyAuditCounts) {
        setSecondPartyCounts(notificationService.getSecondPartyAuditCounts());
      }
      if (syncAll || detail.testSandboxEmail) {
        const curSandbox = notificationService.getTestSandboxEmail();
        setTestSandboxEmail(curSandbox);
        setSandboxEmailInput(curSandbox);
      }
      if (syncAll || detail.testSandboxPhone !== undefined) {
        const curPhone = notificationService.getTestSandboxPhone();
        setTestSandboxPhone(curPhone);
        setSandboxPhoneInput(curPhone);
      }
    };

    window.addEventListener('rma-settings-changed', handleSyncRecipients);
    window.addEventListener('storage', handleSyncRecipients);
    const handleReplySyncUpdated = () => {
      loadReplySyncLogs(false);
    };
    window.addEventListener('rma-reply-sync-updated', handleReplySyncUpdated);
    loadReplySyncLogs(true);
    loadFollowUpLogs(true);
    return () => {
      window.removeEventListener('rma-settings-changed', handleSyncRecipients);
      window.removeEventListener('rma-reply-sync-updated', handleReplySyncUpdated);
      window.removeEventListener('storage', handleSyncRecipients);
    };
  }, []);

  useEffect(() => {
    setRecipientScopeIsTest(Boolean(isTestMode));
  }, [isTestMode]);

  const handleAddGpsAnchor = () => {
    setGpsAnchorsFeedback(null);
    setKnownGpsAnchors((prev) => [
      ...prev,
      {
        name: '',
        street: '',
        barangay: '',
        city: '',
        region: 'Metro Manila',
        zip: '',
        formatted: '',
        lat: '',
        lon: '',
        radiusMeters: 250
      }
    ]);
  };

  const handleUpdateGpsAnchor = (idx, field, val) => {
    setGpsAnchorsFeedback(null);
    setKnownGpsAnchors((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, [field]: val };
        if (['street', 'barangay', 'city', 'region', 'zip'].includes(field)) {
          next.formatted = formatGpsAddressParts({
            street: next.street,
            barangay: next.barangay,
            city: next.city,
            region: next.region,
            zip: next.zip
          });
        }
        return next;
      })
    );
  };

  const handleRemoveGpsAnchor = (idx) => {
    setGpsAnchorsFeedback(null);
    setKnownGpsAnchors((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleResetDefaultGpsAnchors = () => {
    setGpsAnchorsFeedback(null);
    setKnownGpsAnchors(DEFAULT_KNOWN_GPS_LOCATIONS.map((a) => ({ ...a })));
  };

  const handleCaptureCurrentGpsForAnchor = (idx) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsAnchorsFeedback({ type: 'error', message: 'Geolocation is not available in this browser.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setKnownGpsAnchors((prev) =>
          prev.map((item, i) => (i === idx ? { ...item, lat, lon } : item))
        );
        setGpsAnchorsFeedback({
          type: 'success',
          message: `Captured current GPS coordinates (${lat}, ${lon}, ±${Math.round(pos.coords.accuracy)}m) into anchor #${idx + 1}.`
        });
      },
      (err) => {
        setGpsAnchorsFeedback({
          type: 'error',
          message: err?.message || 'Could not capture GPS coordinates.'
        });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSaveGpsAnchors = async () => {
    const normalized = [];
    for (let i = 0; i < knownGpsAnchors.length; i += 1) {
      const a = knownGpsAnchors[i];
      const latNum = Number(a.lat);
      const lonNum = Number(a.lon ?? a.lng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90 || !Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180) {
        setGpsAnchorsFeedback({
          type: 'error',
          message: `Anchor #${i + 1} (${a.name || 'Unnamed'}) requires valid numeric latitude and longitude.`
        });
        return;
      }
      const street = String(a.street || '').trim();
      const barangay = String(a.barangay || '').trim();
      const city = String(a.city || '').trim();
      const region = String(a.region || '').trim();
      const zip = String(a.zip || '').trim();
      const autoFormatted = formatGpsAddressParts({ street, barangay, city, region, zip });
      const formatted = String(a.formatted || '').trim() || autoFormatted;
      if (!formatted) {
        setGpsAnchorsFeedback({
          type: 'error',
          message: `Anchor #${i + 1} requires at least a street, city, or formatted address.`
        });
        return;
      }
      normalized.push({
        name: String(a.name || '').trim() || `Warehouse / Dock #${i + 1}`,
        street,
        barangay,
        city,
        region,
        zip,
        formatted,
        lat: latNum,
        lon: lonNum,
        radiusMeters: Math.max(25, Math.min(5000, Number(a.radiusMeters) || 250))
      });
    }

    const payload = normalized.length > 0 ? normalized : DEFAULT_KNOWN_GPS_LOCATIONS;
    setIsSavingGpsAnchors(true);
    setGpsAnchorsFeedback(null);
    try {
      try {
        localStorage.setItem('rma_portal_known_gps_locations', JSON.stringify(payload));
      } catch {}
      const { error } = await supabase
        .from('rma_settings')
        .upsert(
          {
            key: 'known_gps_locations',
            value: payload,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'key' }
        );
      if (error) throw error;
      setKnownGpsAnchors(payload);
      setGpsAnchorsFeedback({
        type: 'success',
        message: `Saved ${payload.length} Known Warehouse / Dock GPS anchor(s) to cloud database.`
      });
    } catch (err) {
      setGpsAnchorsFeedback({
        type: 'error',
        message: err?.message || 'Could not save Known GPS Anchors to Supabase.'
      });
    } finally {
      setIsSavingGpsAnchors(false);
    }
  };

  const handleCheckConnection = async () => {
    setConnectionStatus({ loading: true, checked: false, connected: false, message: 'Pinging Supabase...' });
    const result = await rmaApi.testConnection();
    setConnectionStatus({
      loading: false,
      checked: true,
      connected: result.connected,
      message: result.message
    });
  };

  const handleCheckPoApi = async () => {
    setPoApiStatus({ loading: true, checked: false, connected: false, message: 'Testing Product Catalog API...' });
    const result = await purchaseOrdersApi.testConnection(true);
    setPoApiStatus({
      loading: false,
      checked: true,
      connected: result.connected,
      message: result.connected 
        ? `Connected! Access verified to 5,793+ live SKUs in erply_products.` 
        : (result.error || 'Connection failed.')
    });
  };

  const handleSavePoKey = async () => {
    setIsSavingPoKey(true);
    setPoKeyFeedback(null);
    try {
      await purchaseOrdersApi.setApiKey(poApiKey);
      setPoKeyFeedback({ type: 'success', message: 'Catalog API Key saved and synced across all devices!' });
      handleCheckPoApi();
    } catch (err) {
      setPoKeyFeedback({ type: 'error', message: err.message });
    } finally {
      setIsSavingPoKey(false);
      setTimeout(() => setPoKeyFeedback(null), 4000);
    }
  };

  const formatImapTriggerLabel = (raw) => {
    const k = String(raw || '').trim().toLowerCase();
    if (!k) return '—';
    if (k === 'cron_job_org' || k === 'external_cron') return 'External Cron';
    if (k === 'admin_auto_poll') return 'Admin Auto-Poll';
    if (k === 'admin_settings_diagnostic' || k === 'admin_manual_or_poll') return 'Manual Sync';
    if (k === 'cron_followup_sweep') return 'Cron Follow-Up Sweep';
    if (k === 'admin_followup') return 'Admin Follow-Up Sync';
    return raw;
  };

  const formatFollowUpTriggerLabel = (raw) => {
    const k = String(raw || '').trim().toLowerCase();
    if (!k) return '—';
    if (k === 'cron_auto_sweep') return 'Scheduled Cron';
    if (k === 'admin_manual_sweep') return 'Admin Manual Sweep';
    if (k === 'admin_single_rma') return 'Single-RMA Send';
    return raw;
  };

  const loadFollowUpLogs = async (showSpinner = true) => {
    if (showSpinner) {
      setFollowUpLogsState((prev) => ({ ...prev, loading: true, error: '' }));
    }
    const res = await notificationService.getDailyFollowUpLogs();
    setFollowUpLogsState((prev) => ({
      ...prev,
      loading: false,
      statusSummary: res?.statusSummary || null,
      logs: Array.isArray(res?.logs) ? res.logs : [],
      error: res?.success ? '' : (res?.error || 'Unable to load 10-day follow-up scheduler logs.')
    }));
  };

  const loadReplySyncLogs = async (showSpinner = true) => {
    if (showSpinner) {
      setReplySyncDiagnostics((prev) => ({ ...prev, loading: true, error: '' }));
    }
    const res = await notificationService.getEmailReplySyncLogs();
    setReplySyncDiagnostics((prev) => ({
      ...prev,
      loading: false,
      statusSummary: res?.statusSummary || null,
      logs: Array.isArray(res?.logs) ? res.logs : [],
      processedMessageIdCount: Number(res?.processedMessageIdCount || 0),
      error: res?.success ? '' : (res?.error || 'Unable to load IMAP reply sync logs.')
    }));
  };

  const handleRunDiagnosticReplySync = async () => {
    setReplySyncDiagnostics((prev) => ({ ...prev, runningSync: true, error: '' }));
    const res = await notificationService.syncEmailRepliesNow({
      source: 'admin_settings_diagnostic',
      includeIdleLogs: true
    });
    await loadReplySyncLogs(false);
    setReplySyncDiagnostics((prev) => ({
      ...prev,
      runningSync: false,
      error: res?.success === false && res?.error ? res.error : ''
    }));
  };

  const handleTestSmtp = async () => {
    setSmtpStatus({ loading: true, checked: false, success: false, message: 'Authenticating with Google SMTP...', diagnostic: '', passLength: null, hadSpaces: false });
    const res = await notificationService.testSmtpConnection();
    setSmtpStatus({
      loading: false,
      checked: true,
      success: Boolean(res.success || res.verified),
      message: res.message || res.error || 'Connection failed',
      diagnostic: res.diagnostic || '',
      passLength: res.passLength || null,
      hadSpaces: Boolean(res.hadSpaces)
    });
  };

  const handleSaveSandboxEmail = async () => {
    const raw = String(sandboxEmailInput || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      setSandboxEmailFeedback({ type: 'error', message: 'Please enter a valid Test Mode sandbox email address.' });
      return;
    }
    setIsSavingSandboxEmail(true);
    setSandboxEmailFeedback(null);
    try {
      const saved = await notificationService.saveTestSandboxEmail(raw);
      setTestSandboxEmail(saved);
      setSandboxEmailInput(saved);
      setTestGlobalRecipients(notificationService.getEmailSettings(true));
      setSandboxEmailFeedback({ type: 'success', message: `Test Mode sandbox override updated to ${saved}!` });
      setTimeout(() => setSandboxEmailFeedback(null), 4000);
    } catch (err) {
      setSandboxEmailFeedback({ type: 'error', message: err?.message || 'Failed to save sandbox email.' });
    } finally {
      setIsSavingSandboxEmail(false);
    }
  };

  const handleSaveSandboxPhone = async () => {
    const raw = String(sandboxPhoneInput || '').trim();
    const norm = raw ? normalizePhMobileNumber(raw) : '';
    if (raw && !norm) {
      setSandboxPhoneFeedback({
        type: 'error',
        message: 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX), or leave blank for 0-credit dry-run.'
      });
      return;
    }
    setIsSavingSandboxPhone(true);
    setSandboxPhoneFeedback(null);
    try {
      const saved = await notificationService.saveTestSandboxPhone(norm);
      setTestSandboxPhone(saved);
      setSandboxPhoneInput(saved);
      setSandboxPhoneFeedback({
        type: 'success',
        message: saved
          ? `Test Mode Sandbox Phone saved (${formatPhMobileDisplay(saved)}). Test Mode SMS will route ONLY to this number.`
          : 'Test Mode Sandbox Phone cleared. Test Mode SMS will run as a 0-credit dry-run.'
      });
      setTimeout(() => setSandboxPhoneFeedback(null), 5000);
    } catch (err) {
      setSandboxPhoneFeedback({ type: 'error', message: err?.message || 'Failed to save sandbox phone.' });
    } finally {
      setIsSavingSandboxPhone(false);
    }
  };

  const handleSendTestSms = async () => {
    setIsTestingSms(true);
    setSandboxPhoneFeedback(null);
    try {
      const target = normalizePhMobileNumber(sandboxPhoneInput || testSandboxPhone);
      const res = await notificationService.sendSmsNotification({
        to: target || '09170000000',
        eventType: 'test_ping',
        rmaNumber: 'RMA-TEST-SMS',
        isTestMode: true,
        skipPolicyCheck: true
      });
      if (res?.dryRun) {
        setSandboxPhoneFeedback({
          type: 'success',
          message: `Dry-Run OK (0 credits): ${res.reason || 'Sandbox phone is blank.'}`
        });
      } else if (res?.success) {
        setSandboxPhoneFeedback({
          type: 'success',
          message: `Test SMS sent to ${formatPhMobileDisplay(res.sentTo || target)} (1 credit, Sender: ${res.senderName || 'Pingcon'}).`
        });
      } else {
        setSandboxPhoneFeedback({
          type: 'error',
          message: res?.error || 'Failed sending test SMS.'
        });
      }
    } catch (err) {
      setSandboxPhoneFeedback({ type: 'error', message: err?.message || 'Test SMS failed.' });
    } finally {
      setIsTestingSms(false);
    }
  };

  const handleSaveTestGlobalRecipients = async () => {
    setIsSavingTestGlobal(true);
    setTestGlobalFeedback(null);
    try {
      const toList = Array.isArray(testGlobalRecipients?.toList) ? testGlobalRecipients.toList : [];
      const baseCcList = Array.isArray(testGlobalRecipients?.baseCcList) ? testGlobalRecipients.baseCcList : [];
      const res = await notificationService.saveEmailSettings({ toList, baseCcList }, true);
      if (res?.settings) setTestGlobalRecipients(res.settings);
      setTestGlobalFeedback({ type: 'success', message: 'Test Mode Global Fallback TO & CC saved & synced to cloud!' });
      setTimeout(() => setTestGlobalFeedback(null), 4000);
    } catch (err) {
      setTestGlobalFeedback({ type: 'error', message: err?.message || 'Failed to save Test Mode fallback recipients.' });
    } finally {
      setIsSavingTestGlobal(false);
    }
  };

  const handleResetTestGlobalFallback = async () => {
    const sandbox = notificationService.getTestSandboxEmail();
    setIsSavingTestGlobal(true);
    setTestGlobalFeedback(null);
    try {
      const res = await notificationService.saveEmailSettings({ toList: [sandbox], baseCcList: [] }, true);
      if (res?.settings) setTestGlobalRecipients(res.settings);
      setTestGlobalFeedback({ type: 'success', message: `Reset Global Test Mode recipients to Sandbox (${sandbox})!` });
      setTimeout(() => setTestGlobalFeedback(null), 3500);
    } catch (err) {
      setTestGlobalFeedback({ type: 'error', message: err?.message || 'Failed to reset Test Mode fallback.' });
    } finally {
      setIsSavingTestGlobal(false);
    }
  };

  const handleSaveFollowUpConfig = async () => {
    setIsSavingFollowUpConfig(true);
    setFollowUpConfigFeedback(null);
    try {
      const saved = await notificationService.saveDailyFollowUpConfig(followUpConfig);
      followUpDirtyRef.current = false;
      setFollowUpConfig(saved);
      const testSpeedMsg = saved.testStepIntervalSeconds > 0
        ? ` • Sandbox speed: ${formatDurationCompact(saved.testStepIntervalSeconds)}/day${saved.testAutoCronEnabled ? ' (Auto-Cron ON)' : ''}`
        : '';
      setFollowUpConfigFeedback({ type: 'success', message: `10-Day Pickup Follow-Up schedule (${formatTime12hFromHhmm(saved.autoSendTimePht)} PHT${testSpeedMsg}) saved to cloud!` });
      setTimeout(() => setFollowUpConfigFeedback(null), 4000);
    } catch (err) {
      setFollowUpConfigFeedback({ type: 'error', message: err?.message || 'Failed to save follow-up schedule.' });
    } finally {
      setIsSavingFollowUpConfig(false);
    }
  };

  const handleSaveMatrixConfig = async () => {
    setIsSavingMatrixConfig(true);
    setMatrixConfigFeedback(null);
    try {
      const autoProf = notificationService.getEmailProfile('daily_matrix_auto');
      const saved = await notificationService.saveDailyMatrixConfig({
        ...matrixConfig,
        toList: autoProf.toList,
        ccList: autoProf.ccList
      });
      setMatrixConfig(saved);
      setMatrixConfigFeedback({ type: 'success', message: 'Overall Matrix schedule, date range & scope saved to cloud!' });
      setTimeout(() => setMatrixConfigFeedback(null), 4000);
    } catch (err) {
      setMatrixConfigFeedback({ type: 'error', message: err?.message || 'Failed to save Matrix config.' });
    } finally {
      setIsSavingMatrixConfig(false);
    }
  };

  const handleSyncAutoAndManualMatrixRecipients = async () => {
    const scopeIsTest = Boolean(recipientScopeIsTest);
    const sourceKey = activeEmailProfileType === 'manual_matrix' ? 'manual_matrix' : 'daily_matrix_auto';
    const srcProfile = notificationService.getEmailProfile(sourceKey, scopeIsTest);
    await notificationService.saveEmailProfile('daily_matrix_auto', srcProfile, scopeIsTest);
    await notificationService.saveEmailProfile('manual_matrix', srcProfile, scopeIsTest);
    setSyncMatrixFeedback(
      scopeIsTest
        ? 'Synced Test Mode TO & CC recipients between Auto Daily Matrix and Manual Matrix!'
        : 'Synced TO & CC recipients between Auto Daily 8:00 AM Matrix and Manual Matrix!'
    );
    setTimeout(() => setSyncMatrixFeedback(''), 4000);
  };

  const handleSendDailyMatrixNow = async () => {
    setDailyMatrixStatus({
      loading: true,
      done: false,
      success: false,
      message: 'Generating & emailing Overall RMA Matrix (.xlsx)...',
      detail: ''
    });
    const manualProf = notificationService.getEmailProfile('manual_matrix', Boolean(isTestMode));
    const autoProf = notificationService.getEmailProfile('daily_matrix_auto', Boolean(isTestMode));
    const chosenProf = manualProf.isCustom ? manualProf : autoProf;

    const useAll = matrixConfig.includeAllRecords !== false;
    const payloadDates = !useAll && matrixConfig.rangeMode === 'custom' && matrixConfig.startDate && matrixConfig.endDate
      ? { startDate: matrixConfig.startDate, endDate: matrixConfig.endDate }
      : {};

    const res = await notificationService.sendDailyMatrixEmailNow({
      ...payloadDates,
      includeAllRecords: useAll,
      rangeMode: matrixConfig.rangeMode || 'rolling',
      rollingDays: matrixConfig.rollingDays,
      stream: matrixConfig.stream || 'overall',
      includeZeroCatalogSkus: Boolean(matrixConfig.includeZeroCatalogSkus),
      sendSupplierStatusReports: Boolean(matrixConfig.supplierStatusReportsEnabled),
      includeCompanionReports: true,
      toList: chosenProf.toList,
      ccList: chosenProf.ccList,
      isTestMode: Boolean(isTestMode),
      force: true
    });
    if (res?.success) {
      const ccTxt = Array.isArray(res.cc) && res.cc.length > 0 ? ` (CC: ${res.cc.join(', ')})` : '';
      const refTag = res.reportRefNumber ? ` [${res.reportRefNumber}]` : '';
      const supCount = Array.isArray(res.supplierDispatches) ? res.supplierDispatches.length : 0;
      const supNote = supCount > 0 ? ` • +${supCount} supplier RMASTATUS email(s)` : '';
      setDailyMatrixStatus({
        loading: false,
        done: true,
        success: true,
        message: `${isTestMode ? '[TEST] ' : ''}Daily Reports dispatched${refTag} to ${res.to || chosenProf.toEmail || mainRecipient}${ccTxt}`,
        detail: `${res.filename || 'RMA-MATRIX.xlsx'} • ${res.dataset?.lineCount ?? 0} lines • ${res.dataset?.grandTotalPcs ?? 0} pcs${supNote}`
      });
    } else {
      setDailyMatrixStatus({
        loading: false,
        done: true,
        success: false,
        message: res?.message || res?.error || 'Failed to dispatch Daily Matrix email.',
        detail: res?.diagnostic || ''
      });
    }
  };

  const handleSaveXlsxProtection = async () => {
    setIsSavingXlsxProt(true);
    setXlsxProtFeedback(null);
    try {
      const saved = await notificationService.saveXlsxProtectionConfig(xlsxProtection);
      setXlsxProtection(saved);
      setXlsxProtFeedback({
        type: 'success',
        message: saved.enabled && saved.password
          ? 'System-wide Excel (.xlsx) password protection enabled and saved to Admin Settings.'
          : 'System-wide Excel (.xlsx) password protection disabled (generated .xlsx files will remain unencrypted).'
      });
      setTimeout(() => setXlsxProtFeedback(null), 4000);
    } catch (err) {
      setXlsxProtFeedback({ type: 'error', message: err?.message || 'Failed to save .xlsx password setting.' });
    } finally {
      setIsSavingXlsxProt(false);
    }
  };

  const handleSendDailySummaryNow = async () => {
    setSummaryEmailStatus({ loading: true, done: false, success: false, message: 'Generating & emailing Daily Summary (00:00–23:59)...' });
    const prof = notificationService.getEmailProfile('manual_matrix', Boolean(isTestMode));
    const autoProf = notificationService.getEmailProfile('daily_matrix_auto', Boolean(isTestMode));
    const chosenProf = prof.isCustom ? prof : autoProf;
    const summaryMode = matrixConfig.summaryDateMode || 'yesterday';
    const customDateYmd = summaryMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(String(matrixConfig.summaryCustomDate || ''))
      ? matrixConfig.summaryCustomDate
      : undefined;
    const res = await notificationService.sendDailySummaryEmailNow({
      dateYmd: customDateYmd,
      summaryDateMode: summaryMode,
      stream: matrixConfig.stream || 'overall',
      toList: chosenProf.toList,
      ccList: chosenProf.ccList,
      isTestMode: Boolean(isTestMode),
      force: true
    });
    setSummaryEmailStatus({
      loading: false,
      done: true,
      success: Boolean(res?.success),
      message: res?.success
        ? `RMA-SUMMARY (${res.dateYmd || summaryMode}) dispatched to ${res.to} (${res.dataset?.lineCount ?? 0} lines, ${res.dataset?.totalReturnedPcs ?? 0} pcs)`
        : (res?.message || res?.error || 'Failed to send Daily Summary.')
    });
  };

  const handleSendDailyAuditMatrixNow = async () => {
    setAuditMatrixStatus({ loading: true, done: false, success: false, message: 'Generating & emailing 3-Tab Audit Matrix (.xlsx)...' });
    const prof = notificationService.getEmailProfile('manual_matrix', Boolean(isTestMode));
    const autoProf = notificationService.getEmailProfile('daily_matrix_auto', Boolean(isTestMode));
    const chosenProf = prof.isCustom ? prof : autoProf;
    const useAll = matrixConfig.includeAllRecords !== false;
    const payloadDates = !useAll && matrixConfig.rangeMode === 'custom' && matrixConfig.startDate && matrixConfig.endDate
      ? { startDate: matrixConfig.startDate, endDate: matrixConfig.endDate }
      : {};
    const res = await notificationService.sendDailyAuditMatrixEmailNow({
      ...payloadDates,
      includeAllRecords: useAll,
      rangeMode: matrixConfig.rangeMode || 'rolling',
      rollingDays: matrixConfig.rollingDays,
      stream: matrixConfig.stream || 'overall',
      toList: chosenProf.toList,
      ccList: chosenProf.ccList,
      isTestMode: Boolean(isTestMode),
      force: true
    });
    setAuditMatrixStatus({
      loading: false,
      done: true,
      success: Boolean(res?.success),
      message: res?.success
        ? `RMA-AUDITMATRIX dispatched to ${res.to} (${res.dataset?.lineCount ?? 0} lines, Variance: ${res.dataset?.resultTotals?.returned ?? 0} pcs)`
        : (res?.message || res?.error || 'Failed to send 3-Tab Audit Matrix.')
    });
  };

  const handleSaveSecondPartyCounts = async () => {
    setIsSavingSecondParty(true);
    setSecondPartyFeedback(null);
    try {
      const saved = await notificationService.saveSecondPartyAuditCounts(secondPartyCounts);
      setSecondPartyCounts(saved);
      setSecondPartyFeedback({ type: 'success', message: `Saved ${saved.length} Second Party audit entry(ies) for 3-Tab Audit Matrix.` });
      setTimeout(() => setSecondPartyFeedback(null), 3500);
    } catch (err) {
      setSecondPartyFeedback({ type: 'error', message: err?.message || 'Failed to save Second Party counts.' });
    } finally {
      setIsSavingSecondParty(false);
    }
  };

  // Add CC email to list
  const handleAddCcEmail = (e) => {
    if (e) e.preventDefault();
    const clean = newCcInput.trim().toLowerCase();
    if (!clean) return;

    if (!clean.includes('@') || !clean.includes('.')) {
      setRecipientFeedback({ type: 'error', message: 'Please enter a valid email address.' });
      return;
    }

    if (ccRecipients.map(c => c.toLowerCase()).includes(clean)) {
      setRecipientFeedback({ type: 'error', message: 'This email is already in the CC list.' });
      return;
    }

    setCcRecipients(prev => [...prev, clean]);
    setNewCcInput('');
    setRecipientFeedback(null);
  };

  // Remove CC email from list
  const handleRemoveCcEmail = (emailToRemove) => {
    setCcRecipients(prev => prev.filter(email => email.toLowerCase() !== emailToRemove.toLowerCase()));
    setRecipientFeedback(null);
  };

  // Restore Default Corporate Recipients
  const handleResetDefaults = () => {
    const defaults = {
      toEmail: 'azgodev@gmail.com',
      baseCcList: [
        'mgan@pingconmarketing.com',
        'marketing@pingconmarketing.com',
        'azgan@pingconmarketing.com',
        'jaezelle.benito@pingconmarketing.com'
      ]
    };
    setMainRecipient(defaults.toEmail);
    setCcRecipients(defaults.baseCcList);
    setRecipientFeedback({ type: 'success', message: 'Corporate defaults restored! Click "Save Changes" to apply.' });
  };

  // Save Recipient Settings
  const handleSaveRecipients = async () => {
    const cleanTo = mainRecipient.trim().toLowerCase();
    if (!cleanTo || !cleanTo.includes('@') || !cleanTo.includes('.')) {
      setRecipientFeedback({ type: 'error', message: 'Please enter a valid Primary TO recipient email address.' });
      return;
    }

    setIsSavingRecipients(true);
    setRecipientFeedback(null);

    try {
      await notificationService.saveEmailSettings({
        toEmail: cleanTo,
        baseCcList: ccRecipients
      });
      setRecipientFeedback({ 
        type: 'success', 
        message: 'RMA email recipients successfully updated and active for all notifications!' 
      });
      setTimeout(() => setRecipientFeedback(null), 4000);
    } catch (err) {
      setRecipientFeedback({ type: 'error', message: err.message || 'Failed to save recipients.' });
    } finally {
      setIsSavingRecipients(false);
    }
  };

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const showAllSections = false;
  const showEmailsTab = viewMode === 'settings' && (showAllSections || activeSettingsSubTab === 'emails');
  const showSchedulesTab = viewMode === 'settings' && (showAllSections || activeSettingsSubTab === 'schedules');
  const showConnectionsTab = viewMode === 'settings' && (showAllSections || activeSettingsSubTab === 'connections');
  const showWarehouseLocationsView = viewMode === 'warehouse_locations';
  const showApiKeysView = viewMode === 'api_keys';

  return (
    <div className="w-full max-w-6xl mx-auto space-y-5">

      {viewMode === 'settings' && (
        <>
          {/* Header Banner + Clean 3-Subtab Navigation */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center space-x-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-brand-50 dark:bg-brand-500/20 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-500/40">
                    System Administration
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight mt-1 flex items-center gap-2">
                  <Settings className="w-6 h-6 text-brand-600 dark:text-brand-400" />
                  <span>Settings &amp; Environment Control</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Manage email distribution routing, 10-day pickup SLA schedules, Test Mode simulation controls, and diagnostics.
                </p>
              </div>
              {onNavigateTab && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('warehouse_locations')}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-blue-600" />
                    <span>Warehouse Locations &amp; GPS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('api_keys')}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                    <span>API Keys &amp; Webhooks</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:inline-flex items-stretch sm:items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-2xl border border-slate-200 dark:border-slate-700 w-full sm:w-auto" role="tablist" aria-label="Settings Sections">
              <button
                type="button"
                role="tab"
                aria-selected={activeSettingsSubTab === 'emails'}
                onClick={() => setActiveSettingsSubTab('emails')}
                className={`touch-target px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center sm:justify-start gap-2 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                  activeSettingsSubTab === 'emails'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Mail className="w-4 h-4 shrink-0" />
                <span>Email &amp; Recipients</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeSettingsSubTab === 'schedules'}
                onClick={() => setActiveSettingsSubTab('schedules')}
                className={`touch-target px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center sm:justify-start gap-2 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                  activeSettingsSubTab === 'schedules'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>Schedules &amp; 10-Day SLA</span>
                {isTestMode && Number(followUpConfig?.testStepIntervalSeconds || 0) > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0">
                    Sandbox {formatDurationCompact(followUpConfig.testStepIntervalSeconds)}/d
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeSettingsSubTab === 'connections'}
                onClick={() => setActiveSettingsSubTab('connections')}
                className={`touch-target px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center sm:justify-start gap-2 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                  activeSettingsSubTab === 'connections'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Database className="w-4 h-4 shrink-0" />
                <span>Test Mode, Diagnostics &amp; Portal</span>
              </button>
            </div>
          </div>
        </>
      )}

      {showEmailsTab && (
      <>
      {/* CARD 0: EXTERNAL EMAIL DELIVERY CONTROLS (GLOBAL SUPPLIER & CUSTOMER SWITCHES) */}
      <ExternalEmailDeliveryCard
        isTestMode={isTestMode}
        onNavigateTab={onNavigateTab}
      />

      {/* CARD 1: SUPER ADMIN RMA EMAIL RECIPIENTS CONFIGURATION */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-7 shadow-sm space-y-6 w-full min-w-0 box-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4 w-full min-w-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  RMA Email Notification Recipients
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                  Super Admin
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Configure Main TO recipient and Corporate CC distribution list for all official RMA return reports.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              title="Reset to corporate standard recipients"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>

            <button
              type="button"
              onClick={handleSaveRecipients}
              disabled={isSavingRecipients}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingRecipients ? 'Saving...' : 'Save Recipients'}</span>
            </button>
          </div>
        </div>

        {/* Feedback message */}
        {recipientFeedback && (
          <div className={`p-3.5 rounded-2xl text-xs font-bold border flex items-center gap-2 animate-in fade-in ${
            recipientFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}>
            {recipientFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{recipientFeedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6">
          {/* Main Primary Recipient (TO) */}
          <div className="space-y-2">
            <EmailChipInput
              label="Primary Main Recipient(s) (TO Address)"
              value={mainRecipient}
              onChange={(nextVal) => setMainRecipient(nextVal)}
              placeholder="e.g. azgodev@gmail.com or finance@company.com"
              hint="The primary destination mailbox(es) for automated Live Mode RMA alerts. Use the Add button to add recipients."
              emptyText="No primary recipient configured. Add one below."
              accent="blue"
              testId="settings-live-main-to"
            />
          </div>

          {/* CC Distribution List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Carbon Copy Distribution List (CC Addresses)
              </label>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {ccRecipients.length} Recipient{ccRecipients.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* CC Chips / Badges Container */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl min-h-[58px] flex flex-wrap gap-2 items-center">
              {ccRecipients.length === 0 ? (
                <span className="text-xs text-slate-400 italic">No CC recipients configured. Add one below.</span>
              ) : (
                ccRecipients.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono shadow-2xs group max-w-full"
                  >
                    <span className="break-all sm:break-normal">{email}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCcEmail(email)}
                      className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer p-0.5 rounded-md shrink-0"
                      title={`Remove ${email}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))
              )}
            </div>

            {/* Add new CC form */}
            <form onSubmit={handleAddCcEmail} className="flex flex-col sm:flex-row gap-2 w-full min-w-0">
              <div className="relative flex-1 min-w-0">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={newCcInput}
                  onChange={(e) => setNewCcInput(e.target.value)}
                  placeholder="Enter email to add to CC (e.g. manager@pingconmarketing.com)"
                  className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 box-border"
                />
              </div>
              <button
                type="submit"
                className="w-full sm:w-auto px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 box-border"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add CC</span>
              </button>
            </form>

            <div className="p-3 bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/40 rounded-xl text-[11px] text-blue-900 dark:text-blue-200 leading-relaxed flex items-start gap-2">
              <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong>Smart Dynamic AE Addition:</strong> The Customer Account Executive (AE) assigned to the product (e.g. <code>alleli.almaida@ph.keysys.com</code>) is <strong>automatically appended</strong> to this CC list upon report dispatch.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* CARD 1B: PER-EMAIL RECIPIENT MANAGER (ALL SYSTEM EMAIL TYPES) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-7 shadow-sm space-y-5 w-full min-w-0 box-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Per-Email Recipient Manager
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  {EMAIL_PROFILE_TYPES.length} Email Profiles
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Customize Primary TO and CC recipients independently for each email workflow (synced to Supabase).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Live vs Test Scope Switcher for Per-Email Recipient Manager */}
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700" role="group" aria-label="Email Recipient Mode Scope">
              <button
                type="button"
                onClick={() => setRecipientScopeIsTest(false)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  !recipientScopeIsTest
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                🟢 Live Mode
              </button>
              <button
                type="button"
                onClick={() => setRecipientScopeIsTest(true)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  recipientScopeIsTest
                    ? 'bg-amber-500 text-slate-950 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                🧪 Test Mode
              </button>
            </div>

            {(currentUser?.role === 'admin' || currentUser?.role === 'super_admin') && (
              <button
                type="button"
                onClick={() => setIsDirectoryOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-black flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
                title="Open Persistent Supplier Emails Directory (Add, Edit, Search, Delete contacts)"
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                <span>Supplier Emails Directory</span>
              </button>
            )}

            {(activeEmailProfileType === 'daily_matrix_auto' || activeEmailProfileType === 'manual_matrix') && (
              <button
                type="button"
                onClick={handleSyncAutoAndManualMatrixRecipients}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Recipients Between Auto &amp; Manual</span>
              </button>
            )}
          </div>
        </div>

        {/* Profile Selector Pills */}
        <div className="flex flex-wrap gap-1.5">
          {EMAIL_PROFILE_TYPES.map((t) => {
            const isActive = activeEmailProfileType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveEmailProfileType(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-500 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                }`}
              >
                <span>{t.label}</span>
                <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-black uppercase ${
                  isActive ? 'bg-white/20 text-white' : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {t.badge}
                </span>
              </button>
            );
          })}
        </div>

        {syncMatrixFeedback && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{syncMatrixFeedback}</span>
          </div>
        )}

        <EmailRecipientsEditor
          emailType={activeEmailProfileType}
          isTestMode={recipientScopeIsTest}
          allowEmptyTo={activeEmailProfileType === 'invite_email' || activeEmailProfileType === 'supplier_followup'}
          extraHint={
            recipientScopeIsTest
              ? 'Test Mode profile is stored separately under test_email_recipients_by_type and falls back to Global Test Mode recipients / Sandbox email.'
              : activeEmailProfileType === 'invite_email'
                ? 'Addresses added here are included as extra CCs on generated Portal/Editor Invite emails.'
                : activeEmailProfileType === 'supplier_followup'
                  ? 'Extra internal CCs copied on automated 10-Calendar-Day pickup follow-up emails (Primary TO comes from each RMA’s Supplier Email).'
                  : activeEmailProfileType === 'rma_auto_disposed'
                    ? 'Strictly internal employees only (external supplier emails are automatically blocked). Dispatched when unclaimed RMAs expire after 10 days.'
                    : activeEmailProfileType === 'pickup_debit_claim' || activeEmailProfileType === 'pickup_replacement'
                      ? 'Supplier To/CC fields entered in Driver Pickup Verification merge automatically with these base recipients.'
                      : 'Product Account Executive (AE) email is also CC’d automatically when applicable.'
          }
        />
      </div>

      {/* CARD 2: OFFICIAL FORM SIGNATORIES (FINANCE HEAD & WAREHOUSE HEAD — STRICTLY SEPARATED LIVE VS TEST) */}
      <div
        data-testid="form-signatories-settings-card"
        className={`bg-white dark:bg-slate-900 border rounded-3xl p-4 sm:p-7 shadow-sm space-y-5 w-full min-w-0 box-border ${
          isTestMode
            ? 'border-amber-300 dark:border-amber-700/80'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center space-x-3 min-w-0">
            <div className={`p-2.5 rounded-2xl border shrink-0 ${
              isTestMode
                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
            }`}>
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Official Form Signatories (Finance Head &amp; Warehouse Head)
                </h2>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border shrink-0 ${
                  isTestMode
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                }`}>
                  {isTestMode ? 'Test Mode Sandbox' : 'Live Production'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Displayed as <strong>read-only</strong> signatories on Customer Credit Memo / Replacement forms, attached PDFs, and notification emails. Separate from each RMA&apos;s <strong>Processed By (Staff)</strong>. Live and Test Mode signatories are stored separately.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetSignatories}
              disabled={isSavingSignatories}
              data-testid="reset-signatories-btn"
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleSaveSignatories}
              disabled={isSavingSignatories}
              data-testid="save-signatories-btn"
              className={`px-4 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 ${
                isTestMode
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingSignatories ? 'Saving...' : 'Save Signatories'}</span>
            </button>
          </div>
        </div>

        {signatoriesFeedback && (
          <div
            data-testid="signatories-feedback"
            className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
              signatoriesFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
            }`}
          >
            {signatoriesFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{signatoriesFeedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
            <label
              htmlFor="settings-finance-head-input"
              className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200"
            >
              Finance Head
            </label>
            <input
              id="settings-finance-head-input"
              data-testid="settings-finance-head-input"
              type="text"
              value={signatories.financeHead}
              onChange={(e) => setSignatories((prev) => ({ ...prev, financeHead: e.target.value }))}
              placeholder="e.g. Analiza B. Benoza"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Appears on the <strong>FINANCE HEAD</strong> approval signature block on Customer Credit Memo &amp; Replacement forms and PDFs.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
            <label
              htmlFor="settings-warehouse-head-input"
              className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200"
            >
              Warehouse Head
            </label>
            <input
              id="settings-warehouse-head-input"
              data-testid="settings-warehouse-head-input"
              type="text"
              value={signatories.warehouseHead}
              onChange={(e) => setSignatories((prev) => ({ ...prev, warehouseHead: e.target.value }))}
              placeholder="Leave blank until assigned (e.g. Juan Dela Cruz)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Appears on the <strong>WAREHOUSE HEAD</strong> approval signature block (blank until configured here). Distinct from <strong>Processed By (Staff)</strong>.
            </p>
          </div>
        </div>
      </div>
      </>
      )}

      {showConnectionsTab && (
      <>
      {/* CARD 2: TEST MODE SWITCH CARD */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Simulation / Test Mode Toggle</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                👑 Super Admin Exclusive
              </span>
              {isTestMode ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40">
                  ACTIVE
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                  OFF
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
              When ON, test emails are safely sent exclusively to <code className="text-amber-600 dark:text-amber-300 font-mono font-bold">{testSandboxEmail}</code> with <code className="text-amber-600 dark:text-amber-300 font-mono font-bold">[TEST] </code> at the very beginning of the subject. <strong>This setting is strictly restricted to Super Admin; all other staff roles and public intake users operate permanently in Live Mode.</strong>
            </p>
          </div>

          <button
            type="button"
            onClick={onToggleTestMode}
            className={`flex items-center space-x-2 px-5 py-2.5 rounded-xl font-bold text-xs transition-all shadow-sm ${
              isTestMode 
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/20' 
                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {isTestMode ? (
              <>
                <ToggleRight className="w-5 h-5 text-slate-950" />
                <span>Test Mode: ON</span>
              </>
            ) : (
              <>
                <ToggleLeft className="w-5 h-5 text-slate-400" />
                <span>Test Mode: OFF</span>
              </>
            )}
          </button>
        </div>

        {/* Live email preview example */}
        <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs font-mono space-y-1.5">
          <span className="text-[11px] font-sans font-semibold text-slate-500 dark:text-slate-400 block mb-1">
            Live Recipient Output with Current Configuration:
          </span>
          <div className="text-slate-700 dark:text-slate-300">
            <strong>Target TO:</strong> <span className={isTestMode ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>
              {isTestMode ? `${testGlobalRecipients?.toEmail || testSandboxEmail} (Live target "${mainRecipient}" safely bypassed)` : mainRecipient}
            </span>
          </div>
          <div className="text-slate-700 dark:text-slate-300">
            <strong>Target CC:</strong> <span className={isTestMode ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-700 dark:text-slate-300'}>
              {isTestMode 
                ? `${(testGlobalRecipients?.baseCcList || []).join(', ') || '[] (No Test Mode CC — Live CCs bypassed)'}` 
                : `${ccRecipients.join(', ') || 'None'} + [Customer AE email]`}
            </span>
          </div>
        </div>

        {/* Configurable Test Mode Sandbox Email Override */}
        <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-amber-600" />
              <span>Test Mode Sandbox Email Override (Default: mgan@pingconmarketing.com)</span>
            </div>
            <button
              type="button"
              onClick={handleSaveSandboxEmail}
              disabled={isSavingSandboxEmail}
              className="px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3 h-3" />
              <span>{isSavingSandboxEmail ? 'Saving...' : 'Save Sandbox Email'}</span>
            </button>
          </div>
          <input
            type="email"
            aria-label="Test Mode Sandbox Email Override"
            value={sandboxEmailInput}
            onChange={(e) => setSandboxEmailInput(e.target.value)}
            placeholder="mgan@pingconmarketing.com"
            className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs text-slate-900 dark:text-white"
          />
          {sandboxEmailFeedback && (
            <div className={`text-[11px] font-bold ${sandboxEmailFeedback.type === 'success' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
              {sandboxEmailFeedback.message}
            </div>
          )}
        </div>

        {/* Configurable Test Mode Sandbox Phone Number Override (Semaphore SMS Isolation) */}
        <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5 flex-wrap">
              <Smartphone className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Test Mode Sandbox Phone Number (Optional — Semaphore SMS)</span>
              {smsStatus && (
                <span
                  data-testid="settings-sms-status-badge"
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                    smsStatus.configured
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {smsStatus.configured
                    ? `Ready • Sender: ${smsStatus.senderName || 'Pingcon'} • 1-credit Standard`
                    : 'Not Configured (Set SEMAPHORE_API_KEY)'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="settings-send-test-sms-btn"
                onClick={handleSendTestSms}
                disabled={isTestingSms || isSavingSandboxPhone}
                className="px-2.5 py-1 rounded-xl bg-white hover:bg-amber-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3 h-3" />
                <span>{isTestingSms ? 'Testing...' : (testSandboxPhone ? 'Send Test SMS' : 'Test Dry-Run')}</span>
              </button>
              <button
                type="button"
                data-testid="settings-save-sandbox-phone-btn"
                onClick={handleSaveSandboxPhone}
                disabled={isSavingSandboxPhone}
                className="px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{isSavingSandboxPhone ? 'Saving...' : 'Save Sandbox Phone'}</span>
              </button>
            </div>
          </div>
          <input
            type="tel"
            aria-label="Test Mode Sandbox Phone Number"
            data-testid="settings-test-sandbox-phone-input"
            value={sandboxPhoneInput}
            onChange={(e) => setSandboxPhoneInput(e.target.value)}
            placeholder="09171234567 or +639171234567 (leave blank for 0-credit dry-run)"
            className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs text-slate-900 dark:text-white"
          />
          <p className="text-[10.5px] text-amber-900/80 dark:text-amber-300/80">
            When blank, Test Mode SMS runs as a <strong>0-credit dry-run</strong>. When set, Test Mode SMS routes <strong>exclusively</strong> to this number with a <code>[TEST]</code> prefix — real customers and suppliers are NEVER texted.
          </p>
          {sandboxPhoneFeedback && (
            <div
              data-testid="settings-sandbox-phone-feedback"
              className={`text-[11px] font-bold ${sandboxPhoneFeedback.type === 'success' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}
            >
              {sandboxPhoneFeedback.message}
            </div>
          )}
        </div>

        {/* Configurable Global Test Mode TO & CC Distribution (isolated key: test_email_recipients) */}
        <div className="p-3.5 rounded-2xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/70 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-amber-600" />
                <span>Test Mode Global Fallback Recipients (TO &amp; CC)</span>
              </div>
              <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 mt-0.5">
                Used across all Test Mode emails unless overridden in the per-email workflow profiles above (isolated from Live recipients).
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetTestGlobalFallback}
                disabled={isSavingTestGlobal}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-amber-300 dark:border-amber-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Test Fallback</span>
              </button>
              <button
                type="button"
                onClick={handleSaveTestGlobalRecipients}
                disabled={isSavingTestGlobal}
                className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{isSavingTestGlobal ? 'Saving...' : 'Save Test Fallback'}</span>
              </button>
            </div>
          </div>

          {testGlobalFeedback && (
            <div className={`px-3 py-2 rounded-xl border text-[11px] font-bold ${
              testGlobalFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}>
              {testGlobalFeedback.message}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Test Mode TO List */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">
                Test Mode Global TO ({(testGlobalRecipients?.toList || []).length})
              </span>
              <div className="p-2 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-xl flex flex-wrap gap-1.5 min-h-[36px]">
                {(testGlobalRecipients?.toList || []).map((em) => (
                  <span key={em} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-950 dark:text-amber-100 font-mono text-[11px] font-bold">
                    <span>{em}</span>
                    <button
                      type="button"
                      onClick={() => setTestGlobalRecipients((prev) => ({
                        ...prev,
                        toList: (prev?.toList || []).filter((x) => x.toLowerCase() !== em.toLowerCase())
                      }))}
                      className="text-amber-700 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove Test TO ${em}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="email"
                  value={newTestToInput}
                  onChange={(e) => setNewTestToInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = newTestToInput.trim().toLowerCase();
                      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return;
                      setTestGlobalRecipients((prev) => ({
                        ...prev,
                        toList: Array.from(new Set([...(prev?.toList || []), clean]))
                      }));
                      setNewTestToInput('');
                    }
                  }}
                  placeholder="Add Test Mode Global TO email..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-[11px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newTestToInput.trim().toLowerCase();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return;
                    setTestGlobalRecipients((prev) => ({
                      ...prev,
                      toList: Array.from(new Set([...(prev?.toList || []), clean]))
                    }));
                    setNewTestToInput('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Add Test TO
                </button>
              </div>
            </div>

            {/* Test Mode CC List */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">
                Test Mode Global CC ({(testGlobalRecipients?.baseCcList || []).length})
              </span>
              <div className="p-2 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-xl flex flex-wrap gap-1.5 min-h-[36px]">
                {(testGlobalRecipients?.baseCcList || []).length === 0 ? (
                  <span className="text-[11px] text-slate-400 italic">No Test Mode CC added.</span>
                ) : (testGlobalRecipients?.baseCcList || []).map((em) => (
                  <span key={em} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono text-[11px] font-bold">
                    <span>{em}</span>
                    <button
                      type="button"
                      onClick={() => setTestGlobalRecipients((prev) => ({
                        ...prev,
                        baseCcList: (prev?.baseCcList || []).filter((x) => x.toLowerCase() !== em.toLowerCase())
                      }))}
                      className="text-slate-500 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove Test CC ${em}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="email"
                  value={newTestCcInput}
                  onChange={(e) => setNewTestCcInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = newTestCcInput.trim().toLowerCase();
                      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return;
                      setTestGlobalRecipients((prev) => ({
                        ...prev,
                        baseCcList: Array.from(new Set([...(prev?.baseCcList || []), clean]))
                      }));
                      setNewTestCcInput('');
                    }
                  }}
                  placeholder="Add Test Mode Global CC email..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-[11px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newTestCcInput.trim().toLowerCase();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return;
                    setTestGlobalRecipients((prev) => ({
                      ...prev,
                      baseCcList: Array.from(new Set([...(prev?.baseCcList || []), clean]))
                    }));
                    setNewTestCcInput('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Add Test CC
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Supabase Connection Status Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center space-x-2.5">
            <Database className="w-5 h-5 text-brand-600 dark:text-brand-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Supabase Backend Connection</h2>
          </div>

          <button
            onClick={handleCheckConnection}
            disabled={connectionStatus.loading}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 flex items-center space-x-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${connectionStatus.loading ? 'animate-spin' : ''}`} />
            <span>{connectionStatus.loading ? 'Testing...' : 'Test Connection'}</span>
          </button>
        </div>

        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70">
          <summary className="px-3.5 py-2.5 text-[11px] font-bold text-slate-600 dark:text-slate-400 cursor-pointer select-none">
            Advanced / Connection Diagnostics (Endpoint &amp; Public Anon Key)
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 pt-1 text-xs font-mono">
            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-slate-400 text-[10px] block font-sans">ENDPOINT (VITE_SUPABASE_URL)</span>
              <span className="text-slate-800 dark:text-slate-200 break-all block mt-0.5">{supabaseUrl || 'Not configured (VITE_SUPABASE_URL missing)'}</span>
            </div>

            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-slate-400 text-[10px] block font-sans">ANON KEY (VITE_SUPABASE_ANON_KEY)</span>
              <span className="text-slate-800 dark:text-slate-200 truncate block mt-0.5">
                {supabaseKey ? `${supabaseKey.slice(0, 14)}...${supabaseKey.slice(-6)}` : 'Not configured (VITE_SUPABASE_ANON_KEY missing)'}
              </span>
            </div>
          </div>
        </details>

        {/* Connection Result Badge */}
        <div className={`p-4 rounded-2xl border flex items-center space-x-3 text-xs ${
          connectionStatus.connected 
            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300' 
            : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-500/40 text-amber-800 dark:text-amber-300'
        }`}>
          {connectionStatus.connected ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
          )}
          <div>
            <div className="font-bold text-sm">
              {connectionStatus.connected ? 'Supabase Backend Connected' : 'Offline / Mock Redundancy Mode'}
            </div>
            <div className="text-[11px] opacity-90 mt-0.5">
              {connectionStatus.message || 'Ready'}
            </div>
          </div>
        </div>
      </div>

      {/* Google SMTP Email Dispatch Service Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center space-x-2.5">
            <Mail className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Google SMTP Notification Service</h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Automated intake alerts &amp; Daily {formatTime12hFromHhmm(matrixConfig.autoSendTimePht || '13:00')} PHT Overall RMA Matrix (.xlsx) dispatcher
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSendDailyMatrixNow}
              disabled={dailyMatrixStatus.loading}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5 transition-colors cursor-pointer shadow-2xs disabled:opacity-60"
            >
              {dailyMatrixStatus.loading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              <span>{dailyMatrixStatus.loading ? 'Dispatching Matrix...' : 'Send Manual Matrix Email Now'}</span>
            </button>

            <button
              type="button"
              onClick={handleSendDailySummaryNow}
              disabled={summaryEmailStatus.loading}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5 transition-colors cursor-pointer shadow-2xs disabled:opacity-60"
            >
              {summaryEmailStatus.loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{summaryEmailStatus.loading ? 'Sending...' : 'Send Daily Summary (RMA-SUMMARY)'}</span>
            </button>

            <button
              type="button"
              onClick={handleSendDailyAuditMatrixNow}
              disabled={auditMatrixStatus.loading}
              className="px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5 transition-colors cursor-pointer shadow-2xs disabled:opacity-60"
            >
              {auditMatrixStatus.loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
              <span>{auditMatrixStatus.loading ? 'Sending...' : 'Send 3-Tab Audit Matrix'}</span>
            </button>

            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={smtpStatus.loading}
              className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 text-xs font-bold rounded-xl border border-indigo-200 dark:border-indigo-800 flex items-center space-x-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${smtpStatus.loading ? 'animate-spin' : ''}`} />
              <span>{smtpStatus.loading ? 'Authenticating...' : 'Test SMTP Credentials'}</span>
            </button>
          </div>
        </div>

        {(summaryEmailStatus.done || auditMatrixStatus.done) && (
          <div className="space-y-1.5 text-xs">
            {summaryEmailStatus.done && (
              <div className={`p-3 rounded-xl border font-semibold ${summaryEmailStatus.success ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 text-emerald-900 dark:text-emerald-200' : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 text-rose-900 dark:text-rose-200'}`}>
                {summaryEmailStatus.message}
              </div>
            )}
            {auditMatrixStatus.done && (
              <div className={`p-3 rounded-xl border font-semibold ${auditMatrixStatus.success ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 text-emerald-900 dark:text-emerald-200' : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 text-rose-900 dark:text-rose-200'}`}>
                {auditMatrixStatus.message}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs">
          <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200 font-semibold">
            <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              <strong>Daily Auto-Email Schedule:</strong> {formatTime12hFromHhmm(matrixConfig.autoSendTimePht || '13:00')} PHT (<code className="font-mono">Asia/Manila</code>) {matrixConfig.autoEnabled !== false ? '— Enabled' : '— Paused'} — Sends Overall RMA Matrix (<code className="font-mono">.xlsx</code>) using configured schedules &amp; recipients.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
          <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400 text-[10px] block font-sans font-semibold">SENDER ACCOUNT (GMAIL_USER)</span>
            <span className="text-slate-800 dark:text-slate-200 truncate block mt-0.5 font-bold">finance2@keysysincorporated.com</span>
          </div>

          <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400 text-[10px] block font-sans font-semibold">GMAIL APP PASSWORD STATUS</span>
            <span className="text-slate-800 dark:text-slate-200 truncate block mt-0.5 font-bold">
              {smtpStatus.checked ? (smtpStatus.success ? '✓ 16-character key authenticated' : `Detected: ${smtpStatus.passLength || 0} chars`) : 'Configured in Vercel'}
            </span>
          </div>
        </div>

        {dailyMatrixStatus.done && (
          <div className={`p-3.5 rounded-2xl border text-xs space-y-1 animate-in fade-in ${
            dailyMatrixStatus.success
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-700 text-rose-900 dark:text-rose-200'
          }`}>
            <div className="font-bold flex items-center gap-2">
              {dailyMatrixStatus.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <span>{dailyMatrixStatus.message}</span>
            </div>
            {dailyMatrixStatus.detail && (
              <div className="text-[11px] font-mono opacity-85 pl-6">{dailyMatrixStatus.detail}</div>
            )}
          </div>
        )}

        {smtpStatus.checked && (
          <div className={`p-4 rounded-2xl border space-y-2 text-xs animate-in fade-in ${
            smtpStatus.success
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-500/40 text-rose-800 dark:text-rose-300'
          }`}>
            <div className="flex items-center space-x-2.5">
              {smtpStatus.success ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <div className="font-bold text-sm">
                {smtpStatus.success ? 'Google SMTP Verified & Operational' : 'SMTP Authentication Error (Bad Credentials)'}
              </div>
            </div>
            <div className="text-[11px] leading-relaxed font-mono">
              {smtpStatus.message}
            </div>
            {smtpStatus.diagnostic && (
              <div className="mt-2 p-2.5 bg-rose-100/80 dark:bg-rose-900/40 rounded-xl text-[11px] font-sans text-rose-900 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60">
                <strong>💡 Troubleshooting Guide:</strong> {smtpStatus.diagnostic}
              </div>
            )}
            {smtpStatus.hadSpaces && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 font-sans font-semibold">
                ℹ️ Note: Your App Password in Vercel contained spaces. The system has automatically stripped them for pure 16-character authentication.
              </div>
            )}
          </div>
        )}
      </div>
      </>
      )}

      {showSchedulesTab && (
      <div className="space-y-5">
        {/* Scheduled Weekly Consolidated Supplier RMA Report Summary */}
        <WeeklySupplierReportCard
          isTestMode={isTestMode}
          onOpenSupplierReports={onNavigateTab ? () => onNavigateTab('supplier_reports') : null}
        />

        {/* Configurable Auto Daily Matrix & Manual Matrix Schedule Controls */}
        <div className={`p-5 sm:p-6 rounded-3xl shadow-sm space-y-3.5 text-xs border ${
          isTestMode
            ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/80'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Auto Daily ({formatTime12hFromHhmm(matrixConfig.autoSendTimePht || '08:00')} PHT) Excel Reports &amp; Manual Matrix Settings
              </span>
              {isTestMode && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-white">
                  Test Mode Active
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isTestMode && (
                <button
                  type="button"
                  onClick={handleSendDailyMatrixNow}
                  disabled={dailyMatrixStatus.loading}
                  className="px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Safely test the current Daily Excel Reports & checkbox settings in Sandbox (routes exclusively to Test Mode recipients)"
                >
                  <Send className="w-3 h-3" />
                  <span>{dailyMatrixStatus.loading ? 'Sending Test...' : 'Send Test Daily Reports Now'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSyncAutoAndManualMatrixRecipients}
                className="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold cursor-pointer"
              >
                Sync Recipients Between Auto &amp; Manual
              </button>
              <button
                type="button"
                onClick={handleSaveMatrixConfig}
                disabled={isSavingMatrixConfig}
                className="px-3 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{isSavingMatrixConfig ? 'Saving...' : 'Save Matrix Config'}</span>
              </button>
            </div>
          </div>

          {isTestMode && dailyMatrixStatus.done && (
            <div className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-start gap-2 ${
              dailyMatrixStatus.success
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}>
              {dailyMatrixStatus.success ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
              <div className="min-w-0">
                <div>{dailyMatrixStatus.message}</div>
                {dailyMatrixStatus.detail && (
                  <div className="text-[10.5px] font-medium opacity-85 mt-0.5">{dailyMatrixStatus.detail}</div>
                )}
              </div>
            </div>
          )}

          {matrixConfigFeedback && (
            <div className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 ${
              matrixConfigFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}>
              {matrixConfigFeedback.type === 'success' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
              <span>{matrixConfigFeedback.message}</span>
            </div>
          )}

          {/* Unified Date Window Mode (Applies to 1. Overall RMA Matrix & 3. 3-Tab Audit Matrix) + Scope */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                Date Window — Overall Matrix &amp; 3-Tab Audit Matrix
              </span>
              <div className="flex flex-wrap items-center gap-1.5" data-testid="matrix-date-window-mode">
                <button
                  type="button"
                  onClick={() => setMatrixConfig((p) => ({ ...p, includeAllRecords: true }))}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition-colors ${
                    matrixConfig.includeAllRecords !== false
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  All Time (Start to Finish)
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixConfig((p) => ({ ...p, includeAllRecords: false, rangeMode: 'rolling' }))}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition-colors ${
                    matrixConfig.includeAllRecords === false && matrixConfig.rangeMode !== 'custom'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  Rolling Days
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixConfig((p) => ({ ...p, includeAllRecords: false, rangeMode: 'custom' }))}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition-colors ${
                    matrixConfig.includeAllRecords === false && matrixConfig.rangeMode === 'custom'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  Custom Date Range
                </button>
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {matrixConfig.includeAllRecords !== false
                  ? 'Includes every record from start to finish through today for both RMA-MATRIX.xlsx and RMA-AUDITMATRIX.xlsx.'
                  : matrixConfig.rangeMode === 'custom'
                    ? 'Uses the fixed Start Date and End Date below for both RMA-MATRIX.xlsx and RMA-AUDITMATRIX.xlsx.'
                    : `Uses the last ${matrixConfig.rollingDays || 14} calendar days through today (PHT) for both RMA-MATRIX.xlsx and RMA-AUDITMATRIX.xlsx.`}
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">Report Scope</span>
              <select
                aria-label="Matrix Scope"
                value={matrixConfig.stream}
                onChange={(e) => setMatrixConfig((p) => ({ ...p, stream: e.target.value }))}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="overall">Overall RMA (Customer Hub + Supplier RTV)</option>
                <option value="customer_inbound">Customer Hub Only</option>
                <option value="supplier_outbound">Supplier RTV Only</option>
              </select>
            </div>
          </div>

          {matrixConfig.includeAllRecords === false && matrixConfig.rangeMode !== 'custom' && (
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Rolling Window:</span>
              {[7, 14, 30, 60, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setMatrixConfig((p) => ({ ...p, rollingDays: d }))}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    Number(matrixConfig.rollingDays) === d
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-500'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {d} Days
                </button>
              ))}
              <label className="flex items-center gap-1 text-[11px] font-mono">
                <span>Custom Days:</span>
                <input
                  type="number"
                  aria-label="Rolling Days Custom Count"
                  min={1}
                  max={365}
                  value={matrixConfig.rollingDays}
                  onChange={(e) => setMatrixConfig((p) => ({ ...p, rollingDays: Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 14)) }))}
                  className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                />
              </label>
            </div>
          )}

          {matrixConfig.includeAllRecords === false && matrixConfig.rangeMode === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">Start Date</span>
                <input
                  type="date"
                  aria-label="Matrix Start Date"
                  value={matrixConfig.startDate || ''}
                  max={matrixConfig.endDate || undefined}
                  onChange={(e) => setMatrixConfig((p) => ({ ...p, startDate: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">End Date</span>
                <input
                  type="date"
                  aria-label="Matrix End Date"
                  value={matrixConfig.endDate || ''}
                  min={matrixConfig.startDate || undefined}
                  onChange={(e) => setMatrixConfig((p) => ({ ...p, endDate: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold"
                />
              </label>
            </div>
          )}

          {(() => {
            const mOn = matrixConfig.autoMatrixEnabled !== undefined ? Boolean(matrixConfig.autoMatrixEnabled) : matrixConfig.autoEnabled !== false;
            const sOn = matrixConfig.autoSummaryEnabled !== undefined ? Boolean(matrixConfig.autoSummaryEnabled) : matrixConfig.autoEnabled !== false;
            const aOn = matrixConfig.autoAuditMatrixEnabled !== undefined ? Boolean(matrixConfig.autoAuditMatrixEnabled) : matrixConfig.autoEnabled !== false;
            const activeCount = [mOn, sOn, aOn].filter(Boolean).length;
            const updateReportToggle = (field, checked) => {
              setMatrixConfig((p) => {
                const next = {
                  ...p,
                  autoMatrixEnabled: p.autoMatrixEnabled !== undefined ? Boolean(p.autoMatrixEnabled) : p.autoEnabled !== false,
                  autoSummaryEnabled: p.autoSummaryEnabled !== undefined ? Boolean(p.autoSummaryEnabled) : p.autoEnabled !== false,
                  autoAuditMatrixEnabled: p.autoAuditMatrixEnabled !== undefined ? Boolean(p.autoAuditMatrixEnabled) : p.autoEnabled !== false,
                  [field]: checked
                };
                next.autoEnabled = Boolean(next.autoMatrixEnabled || next.autoSummaryEnabled || next.autoAuditMatrixEnabled);
                return next;
              });
            };
            return (
              <div
                data-testid="daily-excel-reports-toggles"
                className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                      Auto-Email Daily Excel Workbooks (3 Independent Schedules)
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      activeCount > 0
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}>
                      {activeCount}/3 Scheduled
                    </span>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-emerald-600" />
                    All times use Asia/Manila (PHT)
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:border-emerald-300 dark:hover:border-emerald-700 space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label="Auto-Email 1: Overall RMA Matrix (RMA-MATRIX)"
                        data-testid="toggle-auto-matrix"
                        checked={mOn}
                        onChange={(e) => updateReportToggle('autoMatrixEnabled', e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-black text-slate-900 dark:text-white leading-tight">
                          1. Overall RMA Matrix
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          <code>RMA-MATRIX.xlsx</code> — Cumulative SKU matrix &amp; totals
                        </div>
                      </div>
                    </label>
                    <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Send Time (PHT):</span>
                      <input
                        type="time"
                        aria-label="Overall RMA Matrix Auto-Send Time (PHT)"
                        data-testid="schedule-auto-matrix"
                        disabled={!mOn}
                        value={matrixConfig.matrixAutoSendTimePht || matrixConfig.autoSendTimePht || '08:00'}
                        onChange={(e) => setMatrixConfig((p) => ({ ...p, matrixAutoSendTimePht: e.target.value || '08:00', autoSendTimePht: e.target.value || '08:00' }))}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs text-slate-900 dark:text-white disabled:opacity-50"
                      />
                    </label>
                  </div>

                  <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:border-emerald-300 dark:hover:border-emerald-700 space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label="Auto-Email 2: Daily RMA Summary (RMA-SUMMARY)"
                        data-testid="toggle-auto-summary"
                        checked={sOn}
                        onChange={(e) => updateReportToggle('autoSummaryEnabled', e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-black text-slate-900 dark:text-white leading-tight">
                          2. Daily RMA Summary
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          <code>RMA-SUMMARY.xlsx</code> — 00:00–23:59 daily snapshot
                        </div>
                      </div>
                    </label>
                    <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Send Time (PHT):</span>
                      <input
                        type="time"
                        aria-label="Daily RMA Summary Auto-Send Time (PHT)"
                        data-testid="schedule-auto-summary"
                        disabled={!sOn}
                        value={matrixConfig.summaryAutoSendTimePht || matrixConfig.autoSendTimePht || '08:00'}
                        onChange={(e) => setMatrixConfig((p) => ({ ...p, summaryAutoSendTimePht: e.target.value || '08:00' }))}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs text-slate-900 dark:text-white disabled:opacity-50"
                      />
                    </label>
                    <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block">
                        Summary Target Day (PHT 00:00–23:59):
                      </span>
                      <div className="flex flex-wrap items-center gap-1" data-testid="summary-target-day-selector">
                        {[
                          { id: 'yesterday', label: 'Yesterday' },
                          { id: 'today', label: 'Today' },
                          { id: 'custom', label: 'Custom' }
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!sOn}
                            onClick={() => setMatrixConfig((p) => ({ ...p, summaryDateMode: opt.id }))}
                            className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer disabled:opacity-50 transition-colors ${
                              (matrixConfig.summaryDateMode || 'yesterday') === opt.id
                                ? 'bg-sky-600 text-white border-sky-600'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {(matrixConfig.summaryDateMode || 'yesterday') === 'custom' && (
                        <input
                          type="date"
                          aria-label="Daily RMA Summary Custom Target Date"
                          data-testid="summary-custom-date-input"
                          disabled={!sOn}
                          value={matrixConfig.summaryCustomDate || ''}
                          onChange={(e) => setMatrixConfig((p) => ({ ...p, summaryCustomDate: e.target.value }))}
                          className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-[11px] text-slate-900 dark:text-white disabled:opacity-50"
                        />
                      )}
                      <p className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-snug">
                        {(matrixConfig.summaryDateMode || 'yesterday') === 'yesterday'
                          ? 'Recommended for 8:00 AM PHT runs — captures the full completed prior day.'
                          : (matrixConfig.summaryDateMode === 'today'
                              ? 'Captures same-day returns logged up to the send time.'
                              : 'Uses the fixed date above until switched back to Yesterday or Today.')}
                      </p>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:border-emerald-300 dark:hover:border-emerald-700 space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label="Auto-Email 3: 3-Tab Audit Matrix (RMA-AUDITMATRIX)"
                        data-testid="toggle-auto-audit-matrix"
                        checked={aOn}
                        onChange={(e) => updateReportToggle('autoAuditMatrixEnabled', e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-black text-slate-900 dark:text-white leading-tight">
                          3. 3-Tab Audit Matrix
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          <code>RMA-AUDITMATRIX.xlsx</code> — Result (= Self − 2nd Party)
                        </div>
                      </div>
                    </label>
                    <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Send Time (PHT):</span>
                      <input
                        type="time"
                        aria-label="3-Tab Audit Matrix Auto-Send Time (PHT)"
                        data-testid="schedule-auto-audit-matrix"
                        disabled={!aOn}
                        value={matrixConfig.auditMatrixAutoSendTimePht || matrixConfig.autoSendTimePht || '08:00'}
                        onChange={(e) => setMatrixConfig((p) => ({ ...p, auditMatrixAutoSendTimePht: e.target.value || '08:00' }))}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs text-slate-900 dark:text-white disabled:opacity-50"
                      />
                    </label>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="space-y-1">
            <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(matrixConfig.includeZeroCatalogSkus)}
                onChange={(e) => setMatrixConfig((p) => ({ ...p, includeZeroCatalogSkus: e.target.checked }))}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Include 0-return catalog SKUs inside scheduled / manual Matrix exports</span>
            </label>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 pl-6 leading-snug">
              Checked: lists all Saved Products even with 0 returns. Unchecked (default): includes only SKUs with at least 1 return. (Always OFF for supplier RMASTATUS emails.)
            </p>
          </div>

          <div className="p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[11px] font-bold text-slate-900 dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Enable Automated Supplier Status Reports (RMASTATUS)"
                  checked={Boolean(matrixConfig.supplierStatusReportsEnabled)}
                  onChange={(e) => setMatrixConfig((p) => ({ ...p, supplierStatusReportsEnabled: e.target.checked }))}
                  className="rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Enable Automated Supplier Status Reports (RMASTATUS-SUMMARY / MATRIX / AUDITMATRIX — default OFF until tested)</span>
              </label>
              <button
                type="button"
                onClick={() => setIsSecondPartyModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-black cursor-pointer shrink-0"
              >
                2nd Party Audit Counts ({secondPartyCounts.length})
              </button>
            </div>
            <p className="text-[10.5px] text-slate-600 dark:text-slate-400 pl-6 leading-snug">
              Checked: also emails each supplier their own scoped RMASTATUS reports (in Test Mode, safely routed to your Test Sandbox email instead of real suppliers). Unchecked (default): sends internal reports only.
            </p>
          </div>
        </div>

        {/* 4 Dedicated Ledger Excel Reports Auto-Send Schedule (Disabled by Default) */}
        <div
          data-testid="ledger-reports-schedule-card"
          className={`p-5 sm:p-6 rounded-3xl shadow-sm space-y-3.5 text-xs border ${
            isTestMode
              ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/80'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Dedicated Ledger Excel (.xlsx) Reports — Auto-Send Schedule
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  Disabled by Default
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Configure optional automated emailing for each of the 4 separated ledgers. Recipients default to <strong>New RMA Return Report Alert</strong> (customizable under <em>Email Recipients</em>) with strict Live vs. Test Mode isolation.
              </p>
            </div>
            <button
              type="button"
              disabled={isSavingLedgerSchedules}
              onClick={async () => {
                setIsSavingLedgerSchedules(true);
                setLedgerScheduleFeedback(null);
                try {
                  const saved = await notificationService.saveLedgerReportSchedulesConfig(ledgerSchedules);
                  setLedgerSchedules(saved);
                  setLedgerScheduleFeedback({ type: 'success', message: 'Ledger auto-send schedules saved and synced.' });
                } catch (err) {
                  setLedgerScheduleFeedback({ type: 'error', message: err?.message || 'Failed saving ledger schedules.' });
                } finally {
                  setIsSavingLedgerSchedules(false);
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingLedgerSchedules ? 'Saving...' : 'Save Ledger Schedules'}</span>
            </button>
          </div>

          {ledgerScheduleFeedback && (
            <div className={`p-2.5 rounded-xl border text-[11px] font-bold ${
              ledgerScheduleFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}>
              {ledgerScheduleFeedback.message}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              { id: 'supplier_debit_claims', label: '1. Supplier Debit Claims (.xlsx)', subtitle: 'RTV Debit Claims, Deduction SI #(s) & Amounts' },
              { id: 'supplier_replacements', label: '2. Supplier Replacements (.xlsx)', subtitle: 'RTV Replacement / Exchange Pickups & DR/SI #(s)' },
              { id: 'customer_credit_memos', label: '3. Customer Credit Memos (.xlsx)', subtitle: 'Customer Credit Memos, Status & Deduction SI #(s)' },
              { id: 'customer_replacements', label: '4. Customer Replacements (.xlsx)', subtitle: 'Buffer / Good-Stock Replacement Handovers' }
            ].map((item) => {
              const cfg = ledgerSchedules?.[item.id] || { enabled: false, frequency: 'daily', sendTimePht: '13:00', scheduleDate: '' };
              const updateItem = (patch) => {
                setLedgerSchedules((prev) => ({
                  ...prev,
                  [item.id]: { ...cfg, ...patch }
                }));
              };
              const isSending = sendingLedgerType === item.id;
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        aria-label={`Enable auto-send for ${item.label}`}
                        checked={cfg.enabled === true}
                        onChange={(e) => updateItem({ enabled: e.target.checked })}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-white leading-tight">{item.label}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{item.subtitle}</div>
                      </div>
                    </label>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={async () => {
                        setSendingLedgerType(item.id);
                        setLedgerScheduleFeedback(null);
                        try {
                          const res = await notificationService.sendLedgerReportEmailNow({
                            ledgerType: item.id,
                            isTestMode: Boolean(isTestMode),
                            triggeredBy: currentUser?.name || currentUser?.email || 'Settings Scheduler'
                          });
                          setLedgerScheduleFeedback({
                            type: res?.success ? 'success' : 'error',
                            message: res?.message || res?.error || 'Dispatch complete.'
                          });
                        } catch (err) {
                          setLedgerScheduleFeedback({ type: 'error', message: err?.message || 'Failed sending report.' });
                        } finally {
                          setSendingLedgerType(null);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 ${
                        isTestMode
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : 'bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <Send className="w-3 h-3" />
                      <span>{isSending ? 'Sending...' : (isTestMode ? 'Send Test' : 'Send Now')}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 space-y-1">
                      <span>Frequency</span>
                      <select
                        value={cfg.frequency || 'daily'}
                        disabled={!cfg.enabled}
                        onChange={(e) => updateItem({ frequency: e.target.value })}
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-900 dark:text-white disabled:opacity-50"
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="once">Specific Date</option>
                      </select>
                    </label>
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 space-y-1">
                      <span>Date (Optional)</span>
                      <input
                        type="date"
                        value={cfg.scheduleDate || ''}
                        disabled={!cfg.enabled}
                        onChange={(e) => updateItem({ scheduleDate: e.target.value })}
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px] font-bold text-slate-900 dark:text-white disabled:opacity-50"
                      />
                    </label>
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 space-y-1">
                      <span>Time (PHT)</span>
                      <input
                        type="time"
                        value={cfg.sendTimePht || '13:00'}
                        disabled={!cfg.enabled}
                        onChange={(e) => updateItem({ sendTimePht: e.target.value || '13:00' })}
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px] font-bold text-slate-900 dark:text-white disabled:opacity-50"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <EmailRecipientsEditor
            emailType="daily_matrix_auto"
            compact={true}
            defaultExpanded={false}
            isTestMode={isTestMode}
            title={`Auto Daily ${formatTime12hFromHhmm(matrixConfig.autoSendTimePht || '08:00')} PHT Matrix Recipients`}
            description={`Triggered daily at ${formatTime12hFromHhmm(matrixConfig.autoSendTimePht || '08:00')} PHT with the checked Excel workbooks. Primary TO receives the report; CCs receive copies.`}
          />
        </div>

        {/* System-Wide Excel (.xlsx) Password Protection (Admin-Managed) */}
        <div
          data-testid="xlsx-password-protection-card"
          className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>System-Wide Excel (.xlsx) Password Protection</span>
                <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                  xlsxProtection.enabled && xlsxProtection.password
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}>
                  {xlsxProtection.enabled && xlsxProtection.password ? 'Protected' : 'Unencrypted'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Encrypts all generated .xlsx files across the RMA system (New RMA Alerts, 10-Day Follow-Ups, Daily Matrix / Summary / Audit Matrix emails, and all portal Excel downloads). IMAP sync automatically decrypts replies with this password.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveXlsxProtection}
              disabled={isSavingXlsxProt}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3 h-3" />
              <span>{isSavingXlsxProt ? 'Saving...' : 'Save .xlsx Password'}</span>
            </button>
          </div>

          {xlsxProtFeedback && (
            <div className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 ${
              xlsxProtFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{xlsxProtFeedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                aria-label="Enable System-Wide Excel Password Protection"
                checked={Boolean(xlsxProtection.enabled)}
                onChange={(e) => setXlsxProtection((p) => ({ ...p, enabled: e.target.checked }))}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Require Password to Open All Generated .xlsx Files</span>
            </label>
            <div className="flex items-center gap-1.5 min-w-0">
              <input
                type={showXlsxPassword ? 'text' : 'password'}
                aria-label="New RMA Excel Attachment Password"
                value={xlsxProtection.password || ''}
                onChange={(e) => setXlsxProtection((p) => ({
                  ...p,
                  password: e.target.value,
                  enabled: e.target.value.length > 0 ? p.enabled : false
                }))}
                placeholder="Enter Admin-configured .xlsx password..."
                className="w-full min-w-[180px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs font-bold text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowXlsxPassword((v) => !v)}
                aria-label={showXlsxPassword ? 'Hide .xlsx Password' : 'Show .xlsx Password'}
                className="p-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              >
                {showXlsxPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* 10-Calendar-Day Pickup Follow-Up Schedule (Automated Backend Scheduler — Live Production Styling) */}
        <div className={`p-4 sm:p-5 rounded-3xl border shadow-sm space-y-3.5 text-xs ${
          isTestMode
            ? 'bg-amber-50/40 dark:bg-amber-950/20 border-2 border-amber-300 dark:border-amber-700'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                <Clock className={`w-4 h-4 shrink-0 ${isTestMode ? 'text-amber-600' : 'text-blue-600 dark:text-blue-400'}`} />
                <span>10-Calendar-Day Pickup Follow-Up Schedule ({formatTime12hFromHhmm(followUpConfig.autoSendTimePht || '08:00')} PHT)</span>
                <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                  isTestMode
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                }`}>
                  {isTestMode ? 'Test Mode Active' : 'Live Production'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Automated backend scheduler sends a one-time Step 2 pickup window notice at Day 1 (not repeated daily), stops on pickup/case close, and auto-disposes overdue unclaimed items after Day 10.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsDirectoryOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3 h-3 text-blue-400" />
                <span>Supplier Emails Directory</span>
              </button>
              <button
                type="button"
                onClick={handleSaveFollowUpConfig}
                disabled={isSavingFollowUpConfig}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{isSavingFollowUpConfig ? 'Saving...' : 'Save Follow-Up SLA'}</span>
              </button>
            </div>
          </div>

          {followUpConfigFeedback && (
            <div className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 ${
              followUpConfigFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{followUpConfigFeedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                aria-label="Auto Step 2 & Auto-Dispose Enabled"
                checked={followUpConfig.autoEnabled !== false}
                onChange={(e) => {
                  followUpDirtyRef.current = true;
                  setFollowUpConfig((p) => ({ ...p, autoEnabled: e.target.checked }));
                }}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Auto-Send Step 2 Window Notice &amp; Auto-Dispose (Supplier RTV 10-Day SLA)</span>
            </label>
            <label className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <span>Auto-Send Time (Asia/Manila):</span>
              <input
                type="time"
                aria-label="Follow-Up Auto-Send Time (Asia/Manila HH:mm)"
                value={followUpConfig.autoSendTimePht || '13:00'}
                onChange={(e) => {
                  followUpDirtyRef.current = true;
                  setFollowUpConfig((p) => ({ ...p, autoSendTimePht: e.target.value || '13:00' }));
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs text-slate-900 dark:text-white"
              />
            </label>
          </div>

          <div
            data-testid="sla-external-delivery-crosslink"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-600 dark:text-slate-300">
                Applies to Supplier RTV claims only (Customer Hub uses Stage B/C/D milestones).
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                <span>Step 2:</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black uppercase border ${
                  step2ExtState.effectiveExternalOn
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-700'
                    : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700'
                }`}>
                  {step2ExtState.shortLabel}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                <span>Auto-Dispose:</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black uppercase border ${
                  autoDisposeExtState.effectiveExternalOn
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-700'
                    : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700'
                }`}>
                  {autoDisposeExtState.shortLabel}
                </span>
              </span>
            </div>
            {!isTestMode && (
              <button
                type="button"
                onClick={() => setActiveSettingsSubTab('emails')}
                className="text-[10.5px] font-black text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                Manage in Email &amp; Recipients →
              </button>
            )}
          </div>

          <EmailRecipientsEditor
            emailType="supplier_followup"
            allowEmptyTo={true}
            compact={true}
            defaultExpanded={false}
            isTestMode={isTestMode}
            title="Step 2 (10-Day Pickup Window) — Extra Internal CCs"
            description="Sent once at Day 1 (start of the 10-day pickup window; not repeated daily). Primary TO is automatically the assigned Supplier email (from Supplier Directory); addresses here are added as extra internal CCs (or fallback TO when no supplier email is set)."
          />

          <EmailRecipientsEditor
            emailType="rma_auto_disposed"
            compact={true}
            defaultExpanded={false}
            isTestMode={isTestMode}
            title="10-Day Auto-Dispose Alerts (Internal Default)"
            description="Triggered automatically after Day 10 when an unclaimed Supplier RTV is auto-disposed. Sent to internal staff only by default; external supplier delivery is OFF unless explicitly enabled in External Email Delivery Controls."
          />
        </div>

        {/* SEPARATE SANDBOX-ONLY CARD: TEST MODE SLA SPEED / STEP INTERVAL (STRICTLY AMBER) */}
        <div
          data-testid="test-sla-acceleration-card"
          className="p-4 sm:p-5 rounded-3xl bg-amber-50/70 dark:bg-amber-950/35 border-2 border-amber-300 dark:border-amber-700 shadow-sm space-y-3 text-xs"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-black uppercase tracking-wider text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Test Mode SLA Speed / Step Interval (Sandbox Only)</span>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-amber-500 text-slate-950 uppercase">
                    {Number(followUpConfig.testStepIntervalSeconds || 0) > 0
                      ? `1 Day = ${formatDurationCompact(followUpConfig.testStepIntervalSeconds)}`
                      : 'Normal (1 Day)'}
                  </span>
                </div>
                <p className="text-[11px] text-amber-900/90 dark:text-amber-300/90 mt-0.5">
                  Accelerate simulated &ldquo;days&rdquo; into seconds/minutes so you can test the one-time Step 2 notice (Day 1), Pickup → Step 4 Closed, and Day 10 Auto-Dispose end-to-end in minutes. <strong>Strictly isolated to Test Mode Sandbox RMAs only — Live Production RMAs NEVER accelerate.</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveFollowUpConfig}
                disabled={isSavingFollowUpConfig}
                className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingFollowUpConfig ? 'Saving...' : 'Save Test Speed'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-amber-950 dark:text-amber-200 mr-1">Speed Presets:</span>
              {[
                { label: 'Normal (1 Manila Day)', sec: 0 },
                { label: '2 min / day', sec: 120 },
                { label: '1 min / day', sec: 60 },
                { label: '30 sec / day', sec: 30 }
              ].map((preset) => {
                const isSelected = Number(followUpConfig.testStepIntervalSeconds || 0) === preset.sec;
                return (
                  <button
                    key={preset.sec}
                    type="button"
                    onClick={() => {
                      followUpDirtyRef.current = true;
                      setFollowUpConfig((p) => ({ ...p, testStepIntervalSeconds: preset.sec }));
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-400 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}

              <label className="flex items-center gap-1.5 text-[11px] font-bold text-amber-950 dark:text-amber-200 ml-1">
                <Timer className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                <span>Custom (sec):</span>
                <input
                  type="number"
                  min={0}
                  max={86400}
                  aria-label="Test Mode Simulated Day Interval Seconds"
                  value={Number(followUpConfig.testStepIntervalSeconds || 0)}
                  onChange={(e) => {
                    followUpDirtyRef.current = true;
                    const rawVal = parseInt(e.target.value, 10);
                    setFollowUpConfig((p) => ({
                      ...p,
                      testStepIntervalSeconds: !rawVal || rawVal <= 0 ? 0 : normalizeTestStepIntervalSeconds(rawVal)
                    }));
                  }}
                  className="w-20 px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 font-mono font-bold text-center text-slate-900 dark:text-white"
                  placeholder="0"
                />
              </label>
            </div>

            <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[11px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Test Mode Automated Cron Sweep Enabled"
                  checked={Boolean(followUpConfig.testAutoCronEnabled)}
                  onChange={(e) => {
                    followUpDirtyRef.current = true;
                    setFollowUpConfig((p) => ({ ...p, testAutoCronEnabled: e.target.checked }));
                  }}
                  className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                />
                <span>Allow Automated 1-Minute Cron to Advance Test Mode Sandbox RMAs (bypasses the daily {formatTime12hFromHhmm(followUpConfig.autoSendTimePht || '08:00')} PHT schedule gate for Sandbox only)</span>
              </label>
            </div>
        </div>

        {/* PANEL 1: Inbound Edited Excel Reply Sync (IMAP) Health & Persistent Logs */}
        <div
          data-testid="reply-sync-diagnostics-panel"
          className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${replySyncDiagnostics.runningSync ? 'animate-spin' : ''}`} />
                <span>Inbound Edited Excel Reply Sync (IMAP) — Health &amp; Logs</span>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 uppercase">
                  Incoming .xlsx DB Updates
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Monitors incoming Gmail replies containing edited <code>.xlsx</code> attachments that automatically update RMA database records (unauthorized or failed replies are never burned).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => loadReplySyncLogs(true)}
                disabled={replySyncDiagnostics.loading}
                className="px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${replySyncDiagnostics.loading ? 'animate-spin' : ''}`} />
                <span>Refresh Logs</span>
              </button>
              <button
                type="button"
                onClick={handleRunDiagnosticReplySync}
                disabled={replySyncDiagnostics.runningSync}
                className="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${replySyncDiagnostics.runningSync ? 'animate-spin' : ''}`} />
                <span>{replySyncDiagnostics.runningSync ? 'Syncing IMAP...' : 'Test IMAP Sync Now'}</span>
              </button>
            </div>
          </div>

          {replySyncDiagnostics.error && (
            <div className="p-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 text-[11px] font-semibold">
              {replySyncDiagnostics.error}
            </div>
          )}

          {replySyncDiagnostics.statusSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Last Sync Run</div>
                <div className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                  {replySyncDiagnostics.statusSummary.lastRunAt
                    ? formatDateTimeYmdHm(replySyncDiagnostics.statusSummary.lastRunAt)
                    : 'Never'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                  Source: {formatImapTriggerLabel(replySyncDiagnostics.statusSummary.lastTriggerSource)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Latest Status</div>
                <div className="mt-0.5">
                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    replySyncDiagnostics.statusSummary.lastStatus === 'error'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                      : replySyncDiagnostics.statusSummary.lastStatus === 'unauthorized' || replySyncDiagnostics.statusSummary.lastStatus === 'partial'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : replySyncDiagnostics.statusSummary.lastStatus === 'skipped_non_rma' || replySyncDiagnostics.statusSummary.lastStatus === 'idle'
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}>
                    {replySyncDiagnostics.statusSummary.lastStatus || 'idle'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Processed IDs: {replySyncDiagnostics.processedMessageIdCount}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Last Success</div>
                <div className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                  {replySyncDiagnostics.statusSummary.lastSuccessAt
                    ? formatDateTimeYmdHm(replySyncDiagnostics.statusSummary.lastSuccessAt)
                    : 'None yet'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Duration: {replySyncDiagnostics.statusSummary.durationMs || 0} ms
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Last Scan Stats</div>
                <div className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                  {replySyncDiagnostics.statusSummary.lastStats?.scannedRecentMessages ?? 0} msgs / {replySyncDiagnostics.statusSummary.lastStats?.updatedCount ?? 0} updated
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Unauth: {replySyncDiagnostics.statusSummary.lastStats?.unauthorizedCount ?? 0} • Err: {replySyncDiagnostics.statusSummary.lastStats?.errorCount ?? 0}
                </div>
              </div>
            </div>
          )}

          {replySyncDiagnostics.statusSummary?.lastErrorMessage && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 text-[11px] space-y-1">
              <div className="font-bold">
                Latest IMAP Error ({replySyncDiagnostics.statusSummary.lastErrorCode || 'ERROR'}): {replySyncDiagnostics.statusSummary.lastErrorMessage}
              </div>
              {replySyncDiagnostics.statusSummary.lastDiagnosticHint && (
                <div>💡 {replySyncDiagnostics.statusSummary.lastDiagnosticHint}</div>
              )}
            </div>
          )}

          <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {replySyncDiagnostics.logs.length === 0 ? (
              <div className="p-3 text-[11px] text-slate-500 italic text-center">
                No notable sync events recorded yet (updated replies, unauthorized skips, and errors are logged here automatically).
              </div>
            ) : (
              isDesktopMd ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800/70 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-2.5 py-1.5">Time (PHT)</th>
                      <th className="px-2.5 py-1.5">Trigger</th>
                      <th className="px-2.5 py-1.5">Status</th>
                      <th className="px-2.5 py-1.5">Details / Errors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {replySyncDiagnostics.logs.slice(0, 25).map((entry) => {
                      const detailSummary = Array.isArray(entry.details) && entry.details.length > 0
                        ? entry.details.map((d) => `${d.rmaNumber || d.filename || 'item'} (${d.from || 'unknown'}: ${d.status}${d.changedFields?.length ? ` [${d.changedFields.join(', ')}]` : ''}${d.reason ? ` - ${d.reason}` : ''}${d.error ? ` - ${d.error}` : ''})`).join('; ')
                        : (entry.error || `${entry.scannedRecentMessages || 0} recent messages scanned`);
                      return (
                        <tr key={entry.id || entry.timestamp} className="align-top">
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {formatDateTimeYmdHm(entry.lastSeenAt || entry.timestamp)}
                            {Number(entry.attemptCount) > 1 ? ` (×${entry.attemptCount})` : ''}
                          </td>
                          <td className="px-2.5 py-1.5 font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {formatImapTriggerLabel(entry.triggerSource)}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded font-black text-[10px] uppercase ${
                              entry.status === 'error'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                : entry.status === 'unauthorized' || entry.status === 'partial'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : entry.status === 'updated'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}>
                              {entry.status}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-200 break-words">
                            {detailSummary}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {replySyncDiagnostics.logs.slice(0, 25).map((entry) => {
                  const detailSummary = Array.isArray(entry.details) && entry.details.length > 0
                    ? entry.details.map((d) => `${d.rmaNumber || d.filename || 'item'} (${d.from || 'unknown'}: ${d.status}${d.changedFields?.length ? ` [${d.changedFields.join(', ')}]` : ''}${d.reason ? ` - ${d.reason}` : ''}${d.error ? ` - ${d.error}` : ''})`).join('; ')
                    : (entry.error || `${entry.scannedRecentMessages || 0} recent messages scanned`);
                  return (
                    <div key={`mob-${entry.id || entry.timestamp}`} className="p-2.5 space-y-1 text-[11px]">
                      <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {formatDateTimeYmdHm(entry.lastSeenAt || entry.timestamp)}
                          {Number(entry.attemptCount) > 1 ? ` (×${entry.attemptCount})` : ''}
                          {entry.triggerSource ? ` • ${formatImapTriggerLabel(entry.triggerSource)}` : ''}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded font-black text-[9.5px] uppercase ${
                          entry.status === 'error'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            : entry.status === 'unauthorized' || entry.status === 'partial'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : entry.status === 'updated'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                          {entry.status}
                        </span>
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 break-words leading-snug">
                        {detailSummary}
                      </div>
                    </div>
                  );
                })}
              </div>
              )
            )}
          </div>
        </div>

        {/* PANEL 2: Outbound 10-Day Milestone SLA & Auto-Dispose Scheduler Health & Logs */}
        <div
          data-testid="followup-scheduler-logs-panel"
          className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Outbound 10-Day Milestone SLA &amp; Auto-Dispose — Health &amp; Logs</span>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 uppercase">
                  Step 2 &amp; Auto-Dispose
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Monitors scheduled and manual outbound one-time Step 2 pickup window notices (Day 1) and &gt;10-day Auto-Dispose closures (completely separate from incoming IMAP Excel reply updates above).
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadFollowUpLogs(true)}
              disabled={followUpLogsState.loading}
              className="px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${followUpLogsState.loading ? 'animate-spin' : ''}`} />
              <span>Refresh Follow-Up Logs</span>
            </button>
          </div>

          {followUpLogsState.error && (
            <div className="p-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 text-[11px] font-semibold">
              {followUpLogsState.error}
            </div>
          )}

          {followUpLogsState.statusSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Last Sweep Run</div>
                <div className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                  {followUpLogsState.statusSummary.lastRunAt
                    ? formatDateTimeYmdHm(followUpLogsState.statusSummary.lastRunAt)
                    : 'Never'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                  Trigger: {formatFollowUpTriggerLabel(followUpLogsState.statusSummary.lastTriggerSource)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Latest Status</div>
                <div className="mt-0.5">
                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    followUpLogsState.statusSummary.lastStatus === 'error'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                      : followUpLogsState.statusSummary.lastStatus === 'auto_disposed' || followUpLogsState.statusSummary.lastStatus === 'partial'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : followUpLogsState.statusSummary.lastStatus === 'dispatched'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}>
                    {followUpLogsState.statusSummary.lastStatus || 'idle'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                  Mode: {followUpLogsState.statusSummary.lastMode || '—'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Last Email Sent</div>
                <div className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                  {followUpLogsState.statusSummary.lastDispatchAt
                    ? formatDateTimeYmdHm(followUpLogsState.statusSummary.lastDispatchAt)
                    : 'None yet'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Duration: {followUpLogsState.statusSummary.durationMs || 0} ms
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-400">Last Run Counts</div>
                <div className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                  {followUpLogsState.statusSummary.lastStats?.followUpsSent ?? 0} sent / {followUpLogsState.statusSummary.lastStats?.autoDisposed ?? 0} disposed
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Scanned: {followUpLogsState.statusSummary.lastStats?.scanned ?? 0} • Err: {followUpLogsState.statusSummary.lastStats?.errorCount ?? 0}
                </div>
              </div>
            </div>
          )}

          <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {followUpLogsState.logs.length === 0 ? (
              <div className="p-3 text-[11px] text-slate-500 italic text-center">
                No outbound 10-day follow-up sweeps recorded yet (sent reminders, auto-disposals, and errors will appear here automatically).
              </div>
            ) : (
              isDesktopMd ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-2.5 py-1.5">Time (PHT)</th>
                      <th className="px-2.5 py-1.5">Trigger / Mode</th>
                      <th className="px-2.5 py-1.5">Status</th>
                      <th className="px-2.5 py-1.5">Dispatched RMAs / Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {followUpLogsState.logs.slice(0, 25).map((entry) => {
                      const summaryText = Array.isArray(entry.details) && entry.details.length > 0
                        ? entry.details.map((d) => {
                            if (d.type === 'auto_dispose') return `${d.rmaNumber} (Auto-Disposed >10 Days → ${d.to || 'Internal'})`;
                            if (d.type === 'error') return `${d.rmaNumber || 'RMA'} (Error: ${d.error || 'Failed'})`;
                            return `${d.rmaNumber} (Day ${d.calendarDay} → ${d.to || 'Internal'})`;
                          }).join('; ')
                        : (entry.error || (entry.skipReason ? `Skipped: ${entry.skipReason}` : `${entry.scanned || 0} RMAs scanned — 0 due`));
                      return (
                        <tr key={entry.id || entry.timestamp} className="align-top">
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {formatDateTimeYmdHm(entry.timestamp)}
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            <span className="font-semibold">{formatFollowUpTriggerLabel(entry.triggerSource)}</span>
                            {entry.mode ? <span className="text-[10px] text-slate-400 block">{entry.mode}</span> : null}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded font-black text-[10px] uppercase ${
                              entry.status === 'error'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                : entry.status === 'auto_disposed' || entry.status === 'partial'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : entry.status === 'dispatched'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}>
                              {entry.status}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-200 break-words">
                            {summaryText}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {followUpLogsState.logs.slice(0, 25).map((entry) => {
                  const summaryText = Array.isArray(entry.details) && entry.details.length > 0
                    ? entry.details.map((d) => {
                        if (d.type === 'auto_dispose') return `${d.rmaNumber} (Auto-Disposed >10 Days → ${d.to || 'Internal'})`;
                        if (d.type === 'error') return `${d.rmaNumber || 'RMA'} (Error: ${d.error || 'Failed'})`;
                        return `${d.rmaNumber} (Day ${d.calendarDay} → ${d.to || 'Internal'})`;
                      }).join('; ')
                    : (entry.error || (entry.skipReason ? `Skipped: ${entry.skipReason}` : `${entry.scanned || 0} RMAs scanned — 0 due`));
                  return (
                    <div key={`fu-mob-${entry.id || entry.timestamp}`} className="p-2.5 space-y-1 text-[11px]">
                      <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {formatDateTimeYmdHm(entry.timestamp)} • {formatFollowUpTriggerLabel(entry.triggerSource)}{entry.mode ? ` (${entry.mode})` : ''}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded font-black text-[9.5px] uppercase ${
                          entry.status === 'error'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            : entry.status === 'auto_disposed' || entry.status === 'partial'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : entry.status === 'dispatched'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                          {entry.status}
                        </span>
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 break-words leading-snug">
                        {summaryText}
                      </div>
                    </div>
                  );
                })}
              </div>
              )
            )}
          </div>
        </div>
      </div>
      )}

      {showConnectionsTab && (
      <>
      {/* 3. Public Reporting Portal Access QR & Dock Posters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-7 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-500/20">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-slate-900 dark:text-white text-base">Public Reporting Portal Access QR</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Generate high-res QR codes and printable posters for receiving docks & store repackers</p>
            </div>
          </div>

          {onOpenPortalQr && (
            <button
              type="button"
              onClick={onOpenPortalQr}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer self-start sm:self-auto"
            >
              <QrCode className="w-4 h-4" />
              <span>View & Download Poster</span>
            </button>
          )}
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Users who report products do not need login credentials. They simply scan the QR code posted at your receiving docks or return desks to launch the portal, scan the retail barcode, attach photos of damaged items, and print box verification stickers.
        </p>
      </div>
      </>
      )}

      {showApiKeysView && (
      <>
      {/* Standalone Enterprise Page Header: API Keys & Webhooks */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40">
            Access &amp; Integrations
          </span>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight mt-1 flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            <span>API Keys &amp; Webhooks</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage SHA-256 external system API keys, ERP/WMS integrations, Live Catalog API key, and OpenAPI Swagger documentation.
          </p>
        </div>
      </div>

      {/* 4. Live Product Catalog API Integration (EXTERNAL_API_KEY_DANILO) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-7 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/20">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-slate-900 dark:text-white text-base flex items-center gap-2">
                <span>Live Product Catalog API (SKU Auto-Suggestions)</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 font-mono font-bold">
                  EXTERNAL_API_KEY_DANILO
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direct integration with Enterprise Laravel Cloud product catalog (5,793+ SKUs in erply_products)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCheckPoApi}
              disabled={poApiStatus.loading}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${poApiStatus.loading ? 'animate-spin text-blue-600' : ''}`} />
              <span>{poApiStatus.loading ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>
        </div>

        {/* Status result strip */}
        {poApiStatus.checked && (
          <div className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2.5 ${
            poApiStatus.connected
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
          }`}>
            {poApiStatus.connected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="font-semibold">{poApiStatus.message}</span>
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              API Base URL
            </label>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 rounded-xl font-mono text-xs text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
              https://purchase-order-db-production-ff1oho.laravel.cloud/api/v1
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Danilo's Private API Key (Header: <code className="font-mono">X-API-Key</code>)
              </label>
              {poKeyFeedback && (
                <span className={`text-[11px] font-bold ${poKeyFeedback.type === 'success' ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {poKeyFeedback.message}
                </span>
              )}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <input
                  type={showPoApiKey ? 'text' : 'password'}
                  value={poApiKey}
                  onChange={(e) => setPoApiKey(e.target.value)}
                  placeholder="Paste EXTERNAL_API_KEY_DANILO private key here..."
                  className="w-full pl-3 pr-9 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPoApiKey(v => !v)}
                  aria-label={showPoApiKey ? 'Hide API Key' : 'Reveal API Key'}
                  title={showPoApiKey ? 'Hide API Key' : 'Reveal API Key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-0.5"
                >
                  {showPoApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={handleSavePoKey}
                disabled={isSavingPoKey}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingPoKey ? 'Saving...' : 'Save Key'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              When assigning SKUs in Admin or Quick Process, typing into SKU or Product Name automatically suggests and auto-populates product details.
            </p>
          </div>
        </div>
      </div>

      {/* 5B. EDITABLE OPERATING COMPANY ADDRESSES (PINGCON, KEYSYS, BONITA, A2Z2GO) */}
      <div
        data-testid="company-profiles-settings-card"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-2xl">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Operating Company Addresses
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Editable company addresses printed on Debit Claim forms, Credit Memo vouchers, Replacement forms, and PDFs (Pingcon, Keysys, A2Z2GO, Bonita).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetCompanyProfiles}
              disabled={isSavingCompanyProfiles}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleSaveCompanyProfiles}
              disabled={isSavingCompanyProfiles}
              data-testid="save-company-addresses-btn"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingCompanyProfiles ? 'Saving...' : 'Save Addresses'}</span>
            </button>
          </div>
        </div>

        {companyProfilesFeedback && (
          <div
            className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
              companyProfilesFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
            }`}
          >
            {companyProfilesFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{companyProfilesFeedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {companyProfiles.map((company) => (
            <div
              key={company.shortLabel}
              className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-white">
                  {company.name}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300">
                  {company.shortLabel}
                </span>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Company Address
                </label>
                <input
                  type="text"
                  data-testid={`company-address-${company.shortLabel.toLowerCase()}`}
                  value={company.address}
                  onChange={(e) => handleUpdateCompanyAddress(company.shortLabel, e.target.value)}
                  placeholder="Enter full street, barangay, city, and ZIP address"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 6. MULTI-SYSTEM REST API KEYS & INTEGRATION (SHA-256 HASHED) */}
      <ApiKeysManagementSection />
      </>
      )}

      {showWarehouseLocationsView && (
      <>
      {/* Standalone Enterprise Page Header: Warehouse Locations & GPS */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm">
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/40">
          Directory &amp; Locations
        </span>
        <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight mt-1 flex items-center gap-2">
          <MapPin className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <span>Warehouse Locations &amp; GPS Anchors</span>
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Configure standard rack/bin staging locations and verified warehouse GPS geofence anchors for accurate watermark pins.
        </p>
      </div>

      {/* 5. WAREHOUSE LOCATIONS MANAGEMENT (CUSTOMIZABLE DROPDOWN) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-3 bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 rounded-2xl shadow-inner shrink-0">
              <MapPin className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Standard Warehouse Locations
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Customizable rack, bin, and staging areas used across triage, coworker queues, and label printing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsLocationsModalOpen(true)}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm transition-all cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>⚙️ Manage Locations</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {locationsList.map((loc, idx) => (
            <div
              key={loc}
              className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-2.5"
            >
              <span className="w-6 h-6 rounded-lg bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                #{idx + 1}
              </span>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 break-words font-mono">
                {loc}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 5b. KNOWN WAREHOUSE / DOCK GPS ANCHORS (GEOFENCED ADDRESS + MAPS PIN OVERRIDE) */}
      <div
        data-testid="known-gps-anchors-card"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 rounded-2xl shadow-inner">
              <MapPin className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Known Warehouse / Dock GPS Anchors
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Priority-1 geofence override for reverse geocoding &amp; Google Maps pins (default: Pingcon Warehouse, 64 Mendez Rd, Baesa, Quezon City 1106).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaultGpsAnchors}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              onClick={handleAddGpsAnchor}
              className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Anchor</span>
            </button>
            <button
              type="button"
              onClick={handleSaveGpsAnchors}
              disabled={isSavingGpsAnchors}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingGpsAnchors ? 'Saving...' : 'Save GPS Anchors'}</span>
            </button>
          </div>
        </div>

        {gpsAnchorsFeedback && (
          <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
            gpsAnchorsFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
          }`}>
            {gpsAnchorsFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{gpsAnchorsFeedback.message}</span>
          </div>
        )}

        <div className="space-y-3">
          {knownGpsAnchors.map((anchor, idx) => {
            const previewUrl = getGpsMapUrl({
              gps_address: anchor.formatted || formatGpsAddressParts(anchor),
              gps_latitude: anchor.lat,
              gps_longitude: anchor.lon
            });
            return (
              <div
                key={`gps-anchor-${idx}`}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                    Anchor #{idx + 1}: {anchor.name || 'Unnamed Dock'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCaptureCurrentGpsForAnchor(idx)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Use My Current GPS
                    </button>
                    {previewUrl && (
                      <a
                        href={previewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-bold flex items-center gap-1"
                      >
                        <span>Verify Map Pin</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {knownGpsAnchors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveGpsAnchor(idx)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                        title="Remove Anchor"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Anchor Name</label>
                    <input
                      type="text"
                      value={anchor.name || ''}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'name', e.target.value)}
                      placeholder="Pingcon Warehouse"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Street / No.</label>
                    <input
                      type="text"
                      value={anchor.street || ''}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'street', e.target.value)}
                      placeholder="64 Mendez Rd"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Barangay / District</label>
                    <input
                      type="text"
                      value={anchor.barangay || ''}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'barangay', e.target.value)}
                      placeholder="Baesa"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">City</label>
                    <input
                      type="text"
                      value={anchor.city || ''}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'city', e.target.value)}
                      placeholder="Quezon City"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Region &amp; ZIP</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={anchor.region || ''}
                        onChange={(e) => handleUpdateGpsAnchor(idx, 'region', e.target.value)}
                        placeholder="Metro Manila"
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                      />
                      <input
                        type="text"
                        value={anchor.zip || ''}
                        onChange={(e) => handleUpdateGpsAnchor(idx, 'zip', e.target.value)}
                        placeholder="1106"
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Latitude</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={anchor.lat ?? ''}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'lat', e.target.value)}
                      placeholder="14.6683"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Longitude</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={anchor.lon ?? ''}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'lon', e.target.value)}
                      placeholder="121.0114"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Radius (Meters)</label>
                    <input
                      type="number"
                      min="25"
                      max="5000"
                      value={anchor.radiusMeters ?? 250}
                      onChange={(e) => handleUpdateGpsAnchor(idx, 'radiusMeters', e.target.value)}
                      placeholder="250"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Formatted Watermark &amp; Display Address</label>
                  <input
                    type="text"
                    value={anchor.formatted || ''}
                    onChange={(e) => handleUpdateGpsAnchor(idx, 'formatted', e.target.value)}
                    placeholder="64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5B. EDITABLE OPERATING COMPANY ADDRESSES (PINGCON, KEYSYS, BONITA, A2Z2GO) */}
      <div
        data-testid="company-profiles-settings-card"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-2xl">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Operating Company Addresses
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Editable company addresses printed on Debit Claim forms, Credit Memo vouchers, Replacement forms, and PDFs (Pingcon, Keysys, A2Z2GO, Bonita).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetCompanyProfiles}
              disabled={isSavingCompanyProfiles}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleSaveCompanyProfiles}
              disabled={isSavingCompanyProfiles}
              data-testid="save-company-addresses-btn"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingCompanyProfiles ? 'Saving...' : 'Save Addresses'}</span>
            </button>
          </div>
        </div>

        {companyProfilesFeedback && (
          <div
            className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
              companyProfilesFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
            }`}
          >
            {companyProfilesFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{companyProfilesFeedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {companyProfiles.map((company) => (
            <div
              key={company.shortLabel}
              className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-white">
                  {company.name}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300">
                  {company.shortLabel}
                </span>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Company Address
                </label>
                <input
                  type="text"
                  data-testid={`company-address-${company.shortLabel.toLowerCase()}`}
                  value={company.address}
                  onChange={(e) => handleUpdateCompanyAddress(company.shortLabel, e.target.value)}
                  placeholder="Enter full street, barangay, city, and ZIP address"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 6. MULTI-SYSTEM REST API KEYS & INTEGRATION (SHA-256 HASHED) */}
      {/* (Rendered under showApiKeysView above) */}
      </>
      )}

      {/* Hidden Super-Admin-Only Workstation Activity Playlists (Settings -> Test Mode, Diagnostics & Portal; click runtime version 3× to reveal) */}
      {showConnectionsTab && (
        <AutopilotPlaylistsPanel
          currentUser={currentUser}
          autopilotState={autopilotState}
          onStartAutopilot={onStartAutopilot}
          onStopAutopilot={onStopAutopilot}
        />
      )}

      {/* Warehouse Locations Modal */}
      <WarehouseLocationsModal
        isOpen={isLocationsModalOpen}
        onClose={() => {
          setIsLocationsModalOpen(false);
          setLocationsList(getWarehouseLocations());
        }}
        onLocationsUpdated={(newLocs) => setLocationsList(newLocs)}
      />

      {/* Persistent Supplier Emails Directory Modal */}
      <SupplierDirectoryModal
        isOpen={isDirectoryOpen}
        onClose={() => setIsDirectoryOpen(false)}
        isTestMode={isTestMode}
        currentUser={currentUser}
      />

      {/* Second Party Audit Matrix Reconciliation Counts Modal */}
      {isSecondPartyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setIsSecondPartyModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50 dark:bg-slate-800/60">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  2nd Party Audit Matrix Counts (Tab 3 Source)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Enter second-party / supplier counter-counts per SKU or Barcode. Audit Matrix Tab 1 computes Result = Self - Second Party.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSecondPartyModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto flex-1 text-xs">
              {secondPartyFeedback && (
                <div className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 ${
                  secondPartyFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 text-rose-800 dark:text-rose-200'
                }`}>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{secondPartyFeedback.message}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                  {secondPartyCounts.length} entry(ies) configured
                </span>
                <button
                  type="button"
                  onClick={() => setSecondPartyCounts((prev) => ([
                    ...prev,
                    { sku: '', barcode: '', productName: '', partyName: '', pcsReturned: 0, pcsNotReturned: 0 }
                  ]))}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add SKU / Barcode Row</span>
                </button>
              </div>

              {secondPartyCounts.length === 0 ? (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500">
                  No Second Party counts entered yet. Click &ldquo;Add SKU / Barcode Row&rdquo; to enter supplier/second-party counts for Audit Matrix comparison.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {secondPartyCounts.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 items-end"
                    >
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">SKU</span>
                        <input
                          type="text"
                          value={row.sku || ''}
                          onChange={(e) => setSecondPartyCounts((p) => p.map((x, i) => i === idx ? { ...x, sku: e.target.value } : x))}
                          placeholder="SKU"
                          className="w-full min-w-[90px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono text-xs"
                        />
                      </label>
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Barcode</span>
                        <input
                          type="text"
                          value={row.barcode || ''}
                          onChange={(e) => setSecondPartyCounts((p) => p.map((x, i) => i === idx ? { ...x, barcode: e.target.value } : x))}
                          placeholder="480..."
                          className="w-full min-w-[100px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono text-xs"
                        />
                      </label>
                      <label className="sm:col-span-3 space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Product Name</span>
                        <input
                          type="text"
                          value={row.productName || ''}
                          onChange={(e) => setSecondPartyCounts((p) => p.map((x, i) => i === idx ? { ...x, productName: e.target.value } : x))}
                          placeholder="Product description"
                          className="w-full min-w-[120px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                        />
                      </label>
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Returned Pcs</span>
                        <input
                          type="number"
                          min="0"
                          value={row.pcsReturned ?? 0}
                          onChange={(e) => setSecondPartyCounts((p) => p.map((x, i) => i === idx ? { ...x, pcsReturned: Math.max(0, Number(e.target.value || 0)) } : x))}
                          className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono text-xs text-right"
                        />
                      </label>
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Not Returned</span>
                        <input
                          type="number"
                          min="0"
                          value={row.pcsNotReturned ?? 0}
                          onChange={(e) => setSecondPartyCounts((p) => p.map((x, i) => i === idx ? { ...x, pcsNotReturned: Math.max(0, Number(e.target.value || 0)) } : x))}
                          className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono text-xs text-right"
                        />
                      </label>
                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setSecondPartyCounts((p) => p.filter((_, i) => i !== idx))}
                          className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                          title="Remove row"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsSecondPartyModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSaveSecondPartyCounts}
                disabled={isSavingSecondParty}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingSecondParty ? 'Saving...' : 'Save 2nd Party Counts'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
