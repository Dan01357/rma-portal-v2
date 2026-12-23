import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Barcode,
  Search,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  X,
  Server,
  Database,
  Camera,
  Plus,
  Minus,
  Send,
  FileText,
  AlertTriangle,
  MapPin,
  Upload,
  Image as ImageIcon,
  ShieldCheck,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  User,
  Mail,
  Lock,
  Unlock,
  LogOut,
  Users,
  ShieldAlert,
  Package,
  Tag,
  List,
  LayoutGrid,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Filter,
  Trash2,
  Sun,
  Moon,
  Settings,
  Receipt,
  Printer,
  QrCode,
  Download,
  Building2,
  Layers,
  FlaskConical,
  ToggleRight,
  ToggleLeft,
  ClipboardCheck,
  KeyRound,
  Sparkles,
  Calendar,
  Building,
  Truck,
  Ticket,
  Clock,
  Archive,
  FileSpreadsheet,
  FileCheck2,
  Menu
} from 'lucide-react';
import AdminSidebar from './components/AdminSidebar';
import SupplierReportsTab from './components/SupplierReportsTab';
import BackgroundSyncQueuePill from './components/BackgroundSyncQueuePill';
import CreditMemosTab from './components/CreditMemosTab';
import DebitClaimsTab from './components/DebitClaimsTab';
import ReplacementsLedgerTab, { buildReplacementLedgerRows } from './components/ReplacementsLedgerTab';
import CustomerWarehouseReceiptModal from './components/CustomerWarehouseReceiptModal';
import CustomerPickupDispatchModal from './components/CustomerPickupDispatchModal';
import { loadCompanyProfiles } from './utils/companyProfiles';
import { loadSignatorySettings } from './utils/signatorySettings';
import SupplierDirectoryModal from './components/SupplierDirectoryModal';
import CustomerDirectoryModal from './components/CustomerDirectoryModal';
import { downloadQrCodePng, downloadBoxStickerPng } from './utils/qrDownload';
import { downloadCustomSizedStickerPng } from './utils/customStickerCanvas';
import { catalogService } from './services/catalogService';
import { creditMemoService } from './services/creditMemoService';
import { supplierClaimService } from './services/supplierClaimService';
import { supplierDirectoryService } from './services/supplierDirectoryService';
import { customerDirectoryService, CUSTOMER_DIRECTORY_EVENT } from './services/customerDirectoryService';
import TablePagination from './components/TablePagination';
import { authService } from './services/authService';
import { supabase } from './supabaseClient';
import ScannerModal from './components/ScannerModal';
import PendingBarcodesModal from './components/PendingBarcodesModal';
import AdminLoginModal from './components/AdminLoginModal';
import EmployeeManagementModal from './components/EmployeeManagementModal';
import SavedProductsTab from './components/SavedProductsTab';
import SettingsTab from './components/SettingsTab';
import SupplierClaimsTab from './components/SupplierClaimsTab';
import TestModeSandboxTab from './components/TestModeSandboxTab';
import CustomerHubTab from './components/CustomerHubTab';
import ArchiveAndTrashTab from './components/ArchiveAndTrashTab';
import { exportRMAReportsToXlsx, exportCustomerInboundRMAsToXlsx, exportSupplierOutboundClaimsToXlsx } from './utils/exportCsv';
import ProductEditModal from './components/ProductEditModal';
import ImageLightboxModal from './components/ImageLightboxModal';
import NotificationBell from './components/NotificationBell';
import DeleteConfirmationModal from './components/DeleteConfirmationModal';
import ConfirmActionModal from './components/ConfirmActionModal';
import ReturnQRModal from './components/ReturnQRModal';
import QuickRMAActionModal from './components/QuickRMAActionModal';
import SimpleSupplierRtvWizardModal from './components/SimpleSupplierRtvWizardModal';
import ResolutionModeSelectorModal from './components/ResolutionModeSelectorModal';
import SupplierPickupFormModal from './components/SupplierPickupFormModal';
import RMAMatrixExportModal from './components/RMAMatrixExportModal';
import RmaEmailEditorView from './components/RmaEmailEditorView';
import GatekeeperPinModal from './components/GatekeeperPinModal';
import CustomerRMAInvitesModal from './components/CustomerRMAInvitesModal';
import SupplierInput from './components/SupplierInput';
import CameraCaptureModal from './components/CameraCaptureModal';
import BackgroundUploadToast from './components/BackgroundUploadToast';
import { startWorkstationAutopilot } from './utils/workstationAutopilot';
import { stampWatermarkOnImage, stampWatermarkOnFilesConcurrent, isFileWatermarked } from './utils/cameraWatermark';
import { getGpsAddressDisplay, getGpsMapUrl, getWarehouseLocations } from './utils/rmaHelpers';
import {
  classifyRmasForCatalogSync,
  buildRmaCatalogPatch,
  normalizeCatalogSyncProduct
} from './utils/catalogRmaSync';
import { resolveLinkedResolutionPair } from './utils/resolutionPriceGuard';
import { inviteService, formatRemainingCountdown, isPermanentInvite, getInviteAllowedEmails } from './services/inviteService';
import { accessKeyService } from './services/accessKeyService';
import { notificationService } from './services/notificationService';
import { cloneToTestModeService } from './services/cloneToTestModeService';
import { findExistingTestClone } from './utils/cloneToTestMode';
import {
  getManilaDateYmd,
  hasReachedManilaSchedule,
  normalizeTimeHhmm,
  isPlaceholderSupplier
} from './utils/followUpWorkflow';
import { QRCodeSVG } from 'qrcode.react';
import {
  isSplitChildTicket,
  isSplitParentTicket,
  hasAssignedSku,
  formatQuantityWithPackSize,
  getItemNeedsReorder,
  isItemReadyToRestock,
  isItemReorderNeeded,
  isItemScrappedNoReorder,
  isItemOnHold,
  isItemRejected,
  cleanExplanationText,
  formatLifecycleStage as formatLifecycleStageHelper,
  generateUnlabeledBarcode,
  isUnlabeledBarcode,
  getGpsCoordinatesText,
  buildPhotoLightboxGps,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  getTrashDaysRemaining,
  getRealPhotos,
  normalizeWarehouseLocation,
  buildPortalQrPayload,
  parsePortalQrPayload,
  playBeep,
  DEFECT_REASONS,
  getDocumentNumbers,
  formatDateYmd,
  formatDateTimeYmdHm,
  findConsolidatedRtvBatchReports,
  doesCreditMemoLinkReport,
  getCreditMemoRmaNumbers,
  getCustomerRmaStage
} from './utils/rmaHelpers';
import {
  mergeScopedReports
} from './utils/reportScopeHelpers';

/**
 * Universal Lifecycle Stage Formatter & Color Resolver supporting 4-Pillar Resolutions
 */
function formatLifecycleStage(status, item = null) {
  return formatLifecycleStageHelper(status, item);
}



/**
 * Resolves the QR Intake slug from pathname, hash, or query parameters.
 * Examples:
 * - /intake/dock -> "dock"
 * - /intake/returns -> "returns"
 * - #/intake/dock -> "dock"
 * - /?intake=dock -> "dock"
 * - /?slug=dock -> "dock"
 */
function getIntakeSlugFromUrl() {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();

  const pathMatch = path.match(/^\/intake\/([^/?#]+)/i);
  if (pathMatch && pathMatch[1]) return decodeURIComponent(pathMatch[1]);

  const hashMatch = hash.match(/^#\/intake\/([^/?#]+)/i);
  if (hashMatch && hashMatch[1]) return decodeURIComponent(hashMatch[1]);

  try {
    const params = new URLSearchParams(window.location.search);
    const paramSlug = params.get('intake') || params.get('slug');
    if (paramSlug) return decodeURIComponent(paramSlug);
  } catch { }

  return null;
}

/**
 * Reconciles Google OAuth / Magic Link callback redirects for public invite tokens.
 * If Supabase's Site URL redirected an invite OAuth login to '/admin#access_token=...',
 * this immediately restores '/intake?token=...' while preserving the '#access_token' hash
 * so GatekeeperPinModal can verify the Google identity cleanly.
 */
function reconcileInviteOAuthRedirectOnLoad() {
  if (typeof window === 'undefined') return null;
  try {
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const path = window.location.pathname.toLowerCase();

    const hasAuthCallback =
      hash.includes('access_token=') ||
      hash.includes('id_token=') ||
      /[?&]code=/.test(search) ||
      /[?&]token_hash=/.test(search);

    const isOAuthInProgress =
      localStorage.getItem('rma_oauth_in_progress') === 'true' ||
      sessionStorage.getItem('rma_oauth_in_progress') === 'true';

    const pendingToken =
      new URLSearchParams(search).get('token') ||
      localStorage.getItem('rma_pending_oauth_token') ||
      sessionStorage.getItem('rma_pending_oauth_token') ||
      localStorage.getItem('rma_active_invite_token') ||
      sessionStorage.getItem('rma_active_invite_token');

    if (hasAuthCallback && isOAuthInProgress && pendingToken) {
      sessionStorage.setItem('rma_active_invite_token', pendingToken);
      sessionStorage.setItem('rma_pending_oauth_token', pendingToken);
      sessionStorage.setItem('rma_oauth_in_progress', 'true');
      localStorage.setItem('rma_active_invite_token', pendingToken);
      localStorage.setItem('rma_pending_oauth_token', pendingToken);
      localStorage.setItem('rma_oauth_in_progress', 'true');

      const currentParams = new URLSearchParams(search);
      if (path.startsWith('/admin') || currentParams.get('token') !== pendingToken) {
        window.history.replaceState(
          null,
          '',
          `/intake?token=${encodeURIComponent(pendingToken)}${hash}`
        );
      }
      return pendingToken;
    }

    // If visiting /admin directly (not returning from an invite OAuth flow), clear leftover invite token flags
    if (path === '/admin' || path.startsWith('/admin/') || hash.toLowerCase() === '#/admin' || search.includes('admin=true')) {
      sessionStorage.removeItem('rma_active_invite_token');
      sessionStorage.removeItem('rma_pending_oauth_token');
      sessionStorage.removeItem('rma_oauth_in_progress');
      localStorage.removeItem('rma_pending_oauth_token');
      localStorage.removeItem('rma_oauth_in_progress');
    }
  } catch { }
  return null;
}

const SESSION_QRS_LIVE_KEY = 'rma_portal_session_qrs_live';
const SESSION_QRS_TEST_KEY = 'rma_portal_session_qrs_test';

function readSessionSubmittedQrs(isTest = false) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    const raw = window.sessionStorage.getItem(isTest ? SESSION_QRS_TEST_KEY : SESSION_QRS_LIVE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r === 'object') : [];
  } catch {
    return [];
  }
}

function writeSessionSubmittedQrs(isTest = false, list = []) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(
      isTest ? SESSION_QRS_TEST_KEY : SESSION_QRS_LIVE_KEY,
      JSON.stringify((Array.isArray(list) ? list : []).slice(0, 40))
    );
  } catch { }
}

export default function App() {
  // ROUTE DETECTION: '/' (Public Reporter) vs '/admin' (Staff Admin Portal)
  const [isAdminView, setIsAdminView] = useState(() => {
    reconcileInviteOAuthRedirectOnLoad();
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return path === '/admin' || path.startsWith('/admin/') || hash === '#/admin' || window.location.search.includes('admin=true');
  });

  // Authenticated Admin User (Strictly from verified authService session)
  const [currentUser, setCurrentUser] = useState(() => {
    return authService.getCurrentUser();
  });
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);

  // Admin Dashboard Active Route (14 sidebar destinations across 5 enterprise groups)
  const [adminActiveTab, setAdminActiveTab] = useState('products');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('rma_admin_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [creditMemoScopeIsTest, setCreditMemoScopeIsTest] = useState(false);
  const [debitClaimScopeIsTest, setDebitClaimScopeIsTest] = useState(false);
  const [qrWarehouseReceiptReports, setQrWarehouseReceiptReports] = useState(null);
  const [qrPickupDispatchReports, setQrPickupDispatchReports] = useState(null);

  useEffect(() => {
    loadCompanyProfiles().catch(() => { });
    loadSignatorySettings({ isTestMode: false }).catch(() => { });
    loadSignatorySettings({ isTestMode: true }).catch(() => { });
  }, []);
  const adminMainScrollRef = useRef(null);

  useEffect(() => {
    if (isAdminView && adminMainScrollRef.current) {
      adminMainScrollRef.current.scrollTop = 0;
    }
  }, [isAdminView, adminActiveTab]);

  const toggleSidebarCollapse = React.useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('rma_admin_sidebar_collapsed', next ? 'true' : 'false');
      } catch { }
      return next;
    });
  }, []);

  const [testModeStreamType, setTestModeStreamType] = useState('customer_inbound');
  const [sandboxSubTab, setSandboxSubTab] = useState('customer');
  const [customerHubSubTab, setCustomerHubSubTab] = useState('returns');
  const [customerHubExternalSubTab, setCustomerHubExternalSubTab] = useState(null);
  const [sandboxCustomerSubTab, setSandboxCustomerSubTab] = useState('returns');
  const [sandboxExternalSubTab, setSandboxExternalSubTab] = useState(null);
  const [customerHubResetTick, setCustomerHubResetTick] = useState(0);
  const [customerHubExternalStatus, setCustomerHubExternalStatus] = useState(null);

  const handleCustomerHubSubTabChange = React.useCallback((nextSub) => {
    setCustomerHubSubTab(nextSub === 'credit_memos' ? 'credit_memos' : 'returns');
    setCustomerHubExternalSubTab(null);
  }, []);

  const handleSandboxCustomerSubTabChange = React.useCallback((nextSub) => {
    setSandboxCustomerSubTab(nextSub === 'credit_memos' ? 'credit_memos' : 'returns');
    setSandboxExternalSubTab(null);
  }, []);

  const openLiveCustomerHub = React.useCallback((subTab = 'returns') => {
    if (subTab === 'credit_memos') {
      setCreditMemoScopeIsTest(false);
      setAdminActiveTab('credit_memos');
      return;
    }
    setAdminActiveTab('customer_reports');
    setCustomerHubSubTab('returns');
    setCustomerHubExternalSubTab({ value: 'returns', tick: Date.now() });
  }, []);

  // Redirect legacy 'memos' sandbox tab cleanly into Sandbox Customer RMAs -> Credit Memos Ledger
  useEffect(() => {
    if (sandboxSubTab === 'memos') {
      setSandboxSubTab('customer');
      setSandboxCustomerSubTab('credit_memos');
      setSandboxExternalSubTab({ value: 'credit_memos', tick: Date.now() });
    }
  }, [sandboxSubTab]);

  // Strict role gates: Super Admin exclusive admin pages + Admin/Super Admin invites + legacy rma_reports redirect
  useEffect(() => {
    const role = currentUser?.role;
    if (adminActiveTab === 'rma_reports') {
      setAdminActiveTab('customer_reports');
      return;
    }
    if (['settings', 'warehouse_locations', 'api_keys', 'roles_access', 'sandbox'].includes(adminActiveTab) && role !== 'super_admin') {
      setAdminActiveTab('products');
      return;
    }
    if (adminActiveTab === 'rma_invites' && role !== 'super_admin' && role !== 'admin') {
      setAdminActiveTab('products');
    }
  }, [adminActiveTab, currentUser]);

  // Saved Products State
  const [savedProductsList, setSavedProductsList] = useState([]);
  const [isSavedProductsLoading, setIsSavedProductsLoading] = useState(false);
  const [isProductEditOpen, setIsProductEditOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [testSandboxEmail, setTestSandboxEmail] = useState(() => notificationService.getTestSandboxEmail());

  const [supplierDirSyncTick, setSupplierDirSyncTick] = useState(0);
  const [customerDirSyncTick, setCustomerDirSyncTick] = useState(0);

  // Load saved per-email recipient profiles, supplier & customer directories (Live + Sandbox when active) & matrix config from Supabase on mount
  useEffect(() => {
    supplierDirectoryService.loadDirectory({ isTestMode: false }).catch(() => { });
    customerDirectoryService.loadDirectory({ isTestMode: false }).catch(() => { });
    notificationService.loadAllEmailProfilesFromDb()
      .then(({ testSandboxEmail: dbSandbox }) => {
        if (dbSandbox) {
          setTestSandboxEmail(dbSandbox);
        }
      })
      .catch(() => { });

    const syncSandbox = () => {
      setTestSandboxEmail(notificationService.getTestSandboxEmail());
    };
    const syncDir = () => {
      setSupplierDirSyncTick((n) => n + 1);
    };
    const syncCustDir = () => {
      setCustomerDirSyncTick((n) => n + 1);
    };
    window.addEventListener('rma-settings-changed', syncSandbox);
    window.addEventListener('rma-supplier-directory-changed', syncDir);
    window.addEventListener(CUSTOMER_DIRECTORY_EVENT, syncCustDir);
    return () => {
      window.removeEventListener('rma-settings-changed', syncSandbox);
      window.removeEventListener('rma-supplier-directory-changed', syncDir);
      window.removeEventListener(CUSTOMER_DIRECTORY_EVENT, syncCustDir);
    };
  }, []);

  const [staffList, setStaffList] = useState([]);

  // Credit Memos & Supplier Debit Claims State (historical ledger records; unified printing via SupplierPickupFormModal)
  const [creditMemosList, setCreditMemosList] = useState([]);
  const [supplierDebitClaimsList, setSupplierDebitClaimsList] = useState([]);
  const [voidedDebitClaimNumbers, setVoidedDebitClaimNumbers] = useState([]);
  const [pickupFormCreditMemo, setPickupFormCreditMemo] = useState(null);
  const [pickupFormCreditMemos, setPickupFormCreditMemos] = useState([]);
  const [qrModalReport, setQrModalReport] = useState(null);
  const [qrModalReports, setQrModalReports] = useState([]);
  const [sessionSubmittedLiveReports, setSessionSubmittedLiveReports] = useState(() => readSessionSubmittedQrs(false));
  const [sessionSubmittedTestReports, setSessionSubmittedTestReports] = useState(() => readSessionSubmittedQrs(true));

  const recordSessionSubmittedQr = React.useCallback((reportObj) => {
    if (!reportObj || typeof reportObj !== 'object') return;
    const rmaNo = String(reportObj.rma_number || reportObj.rmaNumber || reportObj.id || '').trim();
    if (!rmaNo) return;
    const isTestItem = Boolean(isTestRecord(reportObj));
    const setter = isTestItem ? setSessionSubmittedTestReports : setSessionSubmittedLiveReports;
    setter((prev) => {
      const next = [
        reportObj,
        ...(prev || []).filter((item) => String(item?.rma_number || item?.rmaNumber || item?.id || '').trim().toUpperCase() !== rmaNo.toUpperCase())
      ].slice(0, 40);
      writeSessionSubmittedQrs(isTestItem, next);
      return next;
    });
  }, []);

  const openQrModal = (reportOrList) => {
    if (Array.isArray(reportOrList)) {
      const clean = reportOrList.filter(Boolean);
      setQrModalReports(clean);
      setQrModalReport(clean[0] || null);
    } else if (reportOrList && typeof reportOrList === 'object') {
      setQrModalReports([reportOrList]);
      setQrModalReport(reportOrList);
    } else {
      setQrModalReports([]);
      setQrModalReport(null);
    }
  };

  const closeQrModal = () => {
    setQrModalReport(null);
    setQrModalReports([]);
  };

  // Quick RMA Action Modal State (triggered by Box QR scan or ?rma= URL parameter)
  const [isQuickRmaModalOpen, setIsQuickRmaModalOpen] = useState(false);
  const [quickRmaFocusSection, setQuickRmaFocusSection] = useState(null);
  const [quickRmaNumber, setQuickRmaNumber] = useState(null);
  const [pendingQuickRmaNumber, setPendingQuickRmaNumber] = useState(null);
  const [isCustomerInvitesModalOpen, setIsCustomerInvitesModalOpen] = useState(false);
  const [viewingExplanationModal, setViewingExplanationModal] = useState(null);

  // Hidden Super-Admin-Only Read-Only Workstation Autopilot (Activity Playlists)
  const autopilotRunnerRef = useRef(null);
  const [autopilotState, setAutopilotState] = useState({
    active: false,
    playlistId: null,
    playlistName: '',
    speedId: 'normal',
    shuffle: false,
    loop: true,
    ultraStealth: false,
    stepIndex: 0,
    totalSteps: 0
  });

  const stopAutopilot = useCallback(() => {
    if (autopilotRunnerRef.current) {
      autopilotRunnerRef.current.stop();
      autopilotRunnerRef.current = null;
    }
    setAutopilotState((prev) => (prev.active ? { ...prev, active: false, stepIndex: 0 } : prev));
  }, []);

  const cleanupVirtualAutopilotRecords = useCallback(() => {
    const isVirtualRecord = (obj) => {
      const rma = String(obj?.rma_number || obj?.rmaNumber || '');
      const id = String(obj?.id || obj?.reportId || '');
      return rma.startsWith('RMA-SIM-') || /-999\d{2}-/.test(rma) || id.startsWith('sim-');
    };
    setRecentReportsList((prev) => (Array.isArray(prev) ? prev.filter((r) => !isVirtualRecord(r)) : prev));
    setSubmitSuccessReport((prev) => (prev && isVirtualRecord(prev) ? null : prev));
    setBgSyncJobs((prev) => {
      const next = Array.isArray(prev) ? prev.filter((j) => !isVirtualRecord(j)) : prev;
      bgSyncJobsRef.current = next;
      return next;
    });
  }, []);

  const startAutopilot = useCallback(({ playlistIds = [], playlistId = null, speedId = 'normal', shuffle = false, loop = true, ultraStealth = false }) => {
    if (currentUser?.role !== 'super_admin') return;
    if (autopilotRunnerRef.current) {
      autopilotRunnerRef.current.stop();
      autopilotRunnerRef.current = null;
    }
    const activeIds = Array.isArray(playlistIds) && playlistIds.length > 0 ? playlistIds : (playlistId ? [playlistId] : []);
    setAutopilotState({
      active: true,
      playlistId: activeIds[0] || null,
      playlistName: '',
      speedId,
      shuffle,
      loop,
      ultraStealth,
      stepIndex: 0,
      totalSteps: 0
    });
    autopilotRunnerRef.current = startWorkstationAutopilot({
      playlistIds: activeIds,
      playlistId,
      speedId,
      shuffle,
      loop,
      onNavigateTab: (tabId) => setAdminActiveTab(tabId),
      onNavigateView: (view) => navigateTo(view === 'public' ? '/' : '/admin'),
      onCleanupVirtualRecords: cleanupVirtualAutopilotRecords,
      onStepChange: (info) => {
        setAutopilotState((prev) => ({
          ...prev,
          active: true,
          playlistId: info.playlistId,
          playlistName: info.playlistName,
          stepIndex: info.stepIndex,
          totalSteps: info.totalSteps
        }));
      },
      onStopped: () => {
        autopilotRunnerRef.current = null;
        setAutopilotState((prev) => ({ ...prev, active: false }));
      }
    });
  }, [currentUser?.role, cleanupVirtualAutopilotRecords]);

  useEffect(() => {
    if (!autopilotState.active) return undefined;
    if (currentUser?.role !== 'super_admin') {
      stopAutopilot();
      return undefined;
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape' || (e.ctrlKey && e.shiftKey && e.key === '.')) {
        stopAutopilot();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [autopilotState.active, currentUser?.role, stopAutopilot]);

  useEffect(() => {
    return () => {
      if (autopilotRunnerRef.current) {
        autopilotRunnerRef.current.stop();
        autopilotRunnerRef.current = null;
      }
    };
  }, []);

  // 1-Click Google Identity Lock Gatekeeper Session
  const [intakeSlug, setIntakeSlug] = useState(() => getIntakeSlugFromUrl());
  const [gateSession, setGateSession] = useState(() => {
    // Never auto-unlock the public portal from stale localStorage sessions.
    // Visitors with ?token= must authenticate that token; visitors without ?token= must be logged in as super_admin.
    return null;
  });

  // Live ticking countdown state for public return session
  const [sessionCountdown, setSessionCountdown] = useState({ text: '', isExpired: false, totalSeconds: 0 });

  // Active Real-Time Watchdog for Gatekeeper Session Expiration (Unbypassable live enforcement)
  useEffect(() => {
    const expStr = gateSession?.expires_at || gateSession?.expiresAt;
    if (!gateSession) {
      setSessionCountdown({ text: '', isExpired: false, isPermanent: false, totalSeconds: 0 });
      return;
    }

    if (isPermanentInvite(gateSession) || !expStr) {
      setSessionCountdown({
        text: 'No Expiry • Revocable by Admin',
        isExpired: false,
        isPermanent: true,
        totalSeconds: Infinity
      });
      return;
    }

    const checkExpiration = () => {
      const expTime = new Date(expStr).getTime();
      const now = Date.now();
      const countdown = formatRemainingCountdown(expStr, gateSession?.status || 'active', gateSession);
      setSessionCountdown(countdown);

      if (!countdown.isPermanent && (now >= expTime || countdown.isExpired)) {
        // Session reached expiration!
        try {
          localStorage.removeItem('rma_portal_gate_session');
        } catch { }
        const slug = gateSession.slug;
        accessKeyService.clearSession(slug);
        setGateSession(null);
        showToast('Your authorized return session has expired. Portal locked.', 'warning');
      }
    };

    checkExpiration();
    const interval = setInterval(checkExpiration, 1000);
    return () => clearInterval(interval);
  }, [gateSession]);

  // Active background token verification: Detect revoked or deleted invite links in real-time
  useEffect(() => {
    if (!gateSession?.token) return;

    const verifyActiveToken = async () => {
      try {
        const res = await inviteService.validateInviteToken(gateSession.token);
        // Ignore transient network errors during background polling so active users are not falsely blocked
        if (res.error === 'NETWORK_ERROR' || (!res.valid && res.transient)) {
          return;
        }
        if (!res.valid) {
          try {
            localStorage.removeItem('rma_portal_gate_session');
          } catch { }
          const slug = gateSession.slug;
          accessKeyService.clearSession(slug);
          setGateSession(null);

          if (res.error === 'REVOKED') {
            showToast('Return authorization was revoked by Pingcon Operations. Portal locked.', 'error');
          } else if (res.error === 'EXPIRED') {
            showToast('Return authorization has expired. Portal locked.', 'warning');
          } else if (res.error === 'NOT_FOUND') {
            showToast('Return authorization link has been deleted or is invalid.', 'error');
          }
        }
      } catch (err) {
        console.warn('Background invite token verification notice:', err);
      }
    };

    // 1. Immediate validation on mount / session load
    verifyActiveToken();

    // 2. Fallback poll every 30 seconds while tab is visible (Realtime channel catches revokes/deletes instantly)
    const pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      verifyActiveToken();
    }, 30000);

    // 3. Re-verify on window focus and visibility change
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        verifyActiveToken();
      }
    };
    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', verifyActiveToken);

    // 4. Supabase Realtime channel on rma_invites table
    const inviteChannel = supabase.channel(`rma_inv_guard_${gateSession.token}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rma_invites' }, (payload) => {
        const token = gateSession.token;
        if (payload.eventType === 'DELETE') {
          if (payload.old?.token === token || payload.old?.id === gateSession.id) {
            try { localStorage.removeItem('rma_portal_gate_session'); } catch { }
            setGateSession(null);
            showToast('Return authorization has been deleted by Pingcon Operations.', 'error');
          }
        } else if (payload.eventType === 'UPDATE') {
          if (payload.new?.token === token || payload.new?.id === gateSession.id) {
            if (payload.new?.status === 'revoked') {
              try { localStorage.removeItem('rma_portal_gate_session'); } catch { }
              setGateSession(null);
              showToast('Return authorization was revoked by Pingcon Operations.', 'error');
            }
          }
        }
      })
      .subscribe();

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', verifyActiveToken);
      supabase.removeChannel(inviteChannel);
    };
  }, [gateSession?.token, gateSession?.id, gateSession?.slug]);

  // Synchronize Google Identity authorized email and branch into intake form automatically
  useEffect(() => {
    if (gateSession?.authorized_email) {
      setReporterContact(gateSession.authorized_email);
    }
    if (gateSession?.stream_type !== 'rma_editor') {
      const resolvedEntity = inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch);
      if (resolvedEntity) {
        if (gateSession?.stream_type === 'supplier_outbound' || gateSession?.type === 'internal_warehouse') {
          setItemSupplierName((prev) => prev || resolvedEntity);
        } else {
          setStoreBranch(resolvedEntity);
        }
      }
    }
  }, [gateSession]);

  const handleLockStation = () => {
    try {
      localStorage.removeItem('rma_portal_gate_session');
      localStorage.removeItem('rma_reporter_contact');
      localStorage.removeItem('rma_portal_verified_email');
      sessionStorage.removeItem('rma_oauth_access_token');
      sessionStorage.removeItem(SESSION_QRS_LIVE_KEY);
      sessionStorage.removeItem(SESSION_QRS_TEST_KEY);
    } catch { }
    setSessionSubmittedLiveReports([]);
    setSessionSubmittedTestReports([]);
    supabase.auth.signOut({ scope: 'local' }).catch(() => { });
    const slug = gateSession?.slug || intakeSlug || 'dock';
    accessKeyService.clearSession(slug);
    setGateSession(null);
    showToast('Portal locked. Authorization required.', 'info');
  };

  const restoreQuickRmaIfPending = () => {
    if (pendingQuickRmaNumber) {
      setQuickRmaNumber(pendingQuickRmaNumber);
      setIsQuickRmaModalOpen(true);
      setPendingQuickRmaNumber(null);
    }
  };

  const parseRmaFromScan = (rawText) => {
    const parsed = parsePortalQrPayload(rawText);
    return parsed?.rmaNumber || null;
  };

  const handleCloseQuickRma = () => {
    setIsQuickRmaModalOpen(false);
    setQuickRmaNumber(null);
    setQuickRmaFocusSection(null);
    setPendingQuickRmaNumber(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('rma') || url.searchParams.has('rma_number')) {
        url.searchParams.delete('rma');
        url.searchParams.delete('rma_number');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
      }
    }
  };

  // Listen to browser navigation & check ?rma= query parameter
  useEffect(() => {
    const checkRmaParam = () => {
      const params = new URLSearchParams(window.location.search);
      const rmaParam = params.get('rma') || params.get('rma_number');
      if (rmaParam) {
        const hasAdminAuth = Boolean(authService.getCurrentUser());
        let activeGate = null;
        try {
          const raw = localStorage.getItem('rma_portal_gate_session');
          if (raw) activeGate = JSON.parse(raw);
        } catch { }
        const hasValidGate = Boolean(
          activeGate &&
          (activeGate.authorized_email || activeGate.stream_type === 'supplier_outbound') &&
          (!activeGate.expires_at || new Date(activeGate.expires_at) > new Date())
        );

        // Block unauthenticated external camera / Google Lens scans
        if (!hasAdminAuth && !hasValidGate) {
          showToast('🔒 Private RMA QR/link: Open your approved portal invite link and use the in-app Barcode/QR Scanner.', 'warning');
          return;
        }

        if (hasAdminAuth) {
          setQuickRmaNumber(rmaParam);
          setIsQuickRmaModalOpen(true);
        }
      }
    };

    const handleLocationChange = () => {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const onAdmin = path === '/admin' || path.startsWith('/admin/') || hash === '#/admin' || window.location.search.includes('admin=true');
      setIsAdminView(onAdmin);

      if (onAdmin) {
        try {
          sessionStorage.removeItem('rma_active_invite_token');
          sessionStorage.removeItem('rma_pending_oauth_token');
          sessionStorage.removeItem('rma_oauth_in_progress');
          localStorage.removeItem('rma_pending_oauth_token');
          localStorage.removeItem('rma_oauth_in_progress');
        } catch { }
      }

      const newSlug = getIntakeSlugFromUrl();
      setIntakeSlug(newSlug);
      const urlParams = new URLSearchParams(window.location.search);
      let urlToken = urlParams.get('token');
      if (!urlToken && window.location.hash.includes('token=')) {
        const m = window.location.hash.match(/token=([^&]+)/);
        if (m && m[1]) urlToken = decodeURIComponent(m[1]);
      }
      if (!urlToken && typeof window !== 'undefined' && !onAdmin) {
        try {
          const isOAuthInProgress =
            localStorage.getItem('rma_oauth_in_progress') === 'true' ||
            sessionStorage.getItem('rma_oauth_in_progress') === 'true';
          if (isOAuthInProgress) {
            urlToken =
              localStorage.getItem('rma_pending_oauth_token') ||
              sessionStorage.getItem('rma_pending_oauth_token');
          }
        } catch { }
      }

      if (urlToken) {
        // Keep current unlocked gateSession if it is already unlocked for this exact token
        setGateSession(prev => (prev && prev.token === urlToken) ? prev : null);
      } else {
        setGateSession(accessKeyService.getActiveSession(newSlug));
      }

      // If entering /admin without an active session, open login gate
      if (onAdmin && !authService.getCurrentUser()) {
        setIsLoginModalOpen(true);
      }

      checkRmaParam();
    };

    checkRmaParam();

    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
    };
  }, []);

  // When visiting /admin initially, trigger login if not authenticated
  useEffect(() => {
    if (isAdminView && !currentUser) {
      setIsLoginModalOpen(true);
    }
  }, [isAdminView, currentUser]);

  // Handle Supabase Auth magic link redirect or session
  useEffect(() => {
    const checkSession = async () => {
      try {
        const hasAuthHash = window.location.hash.includes('access_token') ||
          window.location.hash.includes('type=recovery') ||
          window.location.search.includes('code=');

        const localUser = authService.getCurrentUser();
        const urlParams = new URLSearchParams(window.location.search);
        const isInviteOAuthReturn =
          (localStorage.getItem('rma_oauth_in_progress') === 'true' ||
            sessionStorage.getItem('rma_oauth_in_progress') === 'true') &&
          Boolean(
            localStorage.getItem('rma_pending_oauth_token') ||
            sessionStorage.getItem('rma_pending_oauth_token')
          );
        const hasInviteToken = urlParams.has('token') || isInviteOAuthReturn;

        // If visiting via an invite link or returning from invite Google OAuth, let GatekeeperPinModal handle verification and URL hash cleanup
        if (hasInviteToken) {
          setIsAdminView(false);
          setIsLoginModalOpen(false);
          return;
        }

        // If user is not logged in locally and not clicking a magic link in URL, ensure Supabase local session is cleared
        if (!localUser && !hasAuthHash) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => { });
          return;
        }

        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user?.email && (localUser || hasAuthHash)) {
          const email = session.user.email.toLowerCase().trim();
          const employees = await authService.getEmployees();
          const emp = employees.find(e => e.email.toLowerCase() === email) || {
            name: email.split('@')[0],
            email: email,
            role: email === 'finance2@keysysincorporated.com' ? 'super_admin' : 'inventory_staff',
            is_active: true
          };

          if (emp.is_active === false) {
            await authService.logout();
            setCurrentUser(null);
            return;
          }

          const sessionUser = {
            id: emp.id || 1,
            name: emp.name,
            email: emp.email,
            role: emp.role || (email === 'finance2@keysysincorporated.com' ? 'super_admin' : 'inventory_staff'),
            department: emp.department || 'General',
            loggedInAt: new Date().toISOString()
          };

          localStorage.setItem('rma_portal_admin_session', JSON.stringify(sessionUser));
          setCurrentUser(sessionUser);
          setIsLoginModalOpen(false);

          if (window.location.hash.includes('access_token')) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        }
      } catch (err) {
        console.warn('Supabase session check notice:', err);
      }
    };
    checkSession();

    // Listen for cross-tab logout events
    const unsubscribeAuth = authService.onAuthChange((event) => {
      if (event?.type === 'LOGOUT') {
        setCurrentUser(null);
        setIsAdminView(false);
        setIsLoginModalOpen(false);
        setIsQuickRmaModalOpen(false);
        setQuickRmaNumber(null);
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/');
        }
      }
    });

    return () => {
      unsubscribeAuth();
    };
  }, []);

  const navigateTo = (path) => {
    window.history.pushState({}, '', path);
    const onAdmin = path === '/admin' || path === '#/admin';
    setIsAdminView(onAdmin);
    setCustomerHubResetTick(t => t + 1);
    const nextSlug = getIntakeSlugFromUrl();
    setIntakeSlug(nextSlug);
    setGateSession(accessKeyService.getActiveSession(nextSlug));
    if (onAdmin && !currentUser) {
      setIsLoginModalOpen(true);
    }
    if (adminMainScrollRef.current) {
      adminMainScrollRef.current.scrollTop = 0;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    try {
      await authService.logout();
    } catch (e) { }
    setCurrentUser(null);
    setIsAdminView(false);
    setIsLoginModalOpen(false);
    setIsQuickRmaModalOpen(false);
    setQuickRmaNumber(null);
    sessionStorage.removeItem('rma_login_pending_email');
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
    }
    showToast('Logged out of admin dashboard.', 'success');
  };

  // Dark / Light Theme State (Persisted in localStorage)
  const [isDarkMode, setIsDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem('rma_theme');
      if (saved) return saved === 'dark';
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (e) {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (isDarkMode) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('rma_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('rma_theme', 'light');
      }
    } catch (e) { }
  }, [isDarkMode]);

  const toggleTheme = () => setIsDarkMode(prev => !prev);

  // Test Mode State: Exclusively permitted for Super Admin. For all other roles it is ALWAYS false.
  const [isTestMode, setIsTestMode] = useState(() => {
    try {
      const fromAuth = authService.getCurrentUser();
      if (fromAuth?.role !== 'super_admin') return false;
      return localStorage.getItem('rma_portal_test_mode') === 'true';
    } catch (e) {
      return false;
    }
  });

  useEffect(() => {
    if (isTestMode || currentUser?.role === 'super_admin') {
      supplierDirectoryService.loadDirectory({ isTestMode: true }).catch(() => { });
      customerDirectoryService.loadDirectory({ isTestMode: true }).catch(() => { });
    }
  }, [isTestMode, currentUser?.role]);

  // Derived portal stream & environment flags (honors invited Test Mode Sandbox links safely)
  const effectiveIsTestMode = Boolean(isTestMode || gateSession?.is_test);
  const isSupplierRtvPortal = Boolean(
    (currentUser?.role === 'super_admin' && !gateSession && testModeStreamType === 'supplier_outbound') ||
    gateSession?.stream_type === 'supplier_outbound' ||
    (!gateSession?.stream_type && gateSession?.type === 'internal_warehouse')
  );

  const activeSessionSubmittedReports = React.useMemo(() => {
    const raw = effectiveIsTestMode ? sessionSubmittedTestReports : sessionSubmittedLiveReports;
    return (raw || []).filter((r) => Boolean(isTestRecord(r)) === Boolean(effectiveIsTestMode) && !isTrashedRecord(r));
  }, [effectiveIsTestMode, sessionSubmittedTestReports, sessionSubmittedLiveReports]);

  // Lightweight Admin-only Browser Fallback Scheduler (checks Asia/Manila HH:mm every 5 min when tab is visible)
  // Always dispatches Live (isTestMode: false) scheduled reports even while the Admin is working in Test Mode.
  useEffect(() => {
    const role = currentUser?.role;
    if (!isAdminView || !['admin', 'super_admin'].includes(role)) {
      return undefined;
    }

    let cancelled = false;
    const runSchedulerTick = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      try {
        const { data: { session } } = await supabase.auth.getSession();
        const expMs = session?.expires_at ? session.expires_at * 1000 : 0;
        // Strict guard: never emit background 401 when auth JWT is missing or stale/expired
        if (!session?.access_token || expMs <= Date.now() + 30000) {
          return;
        }

        const todayYmd = getManilaDateYmd();
        const matrixCfg = notificationService.getDailyMatrixConfig();

        // 1. Overall RMA Matrix (independent schedule)
        if (
          matrixCfg.autoMatrixEnabled !== false &&
          hasReachedManilaSchedule(normalizeTimeHhmm(matrixCfg.matrixAutoSendTimePht ?? matrixCfg.autoSendTimePht, '13:00'))
        ) {
          const lastMatrixDay = localStorage.getItem('rma_bg_matrix_sent_ymd');
          if (lastMatrixDay !== todayYmd) {
            localStorage.setItem('rma_bg_matrix_sent_ymd', todayYmd);
            notificationService.sendDailyMatrixEmailNow({
              isTestMode: false,
              force: false,
              dryRun: false,
              respectSchedule: true
            }).catch(() => { });
          }
        }

        // 2. Daily RMA Summary (independent schedule)
        if (
          matrixCfg.autoSummaryEnabled !== false &&
          hasReachedManilaSchedule(normalizeTimeHhmm(matrixCfg.summaryAutoSendTimePht ?? matrixCfg.autoSendTimePht, '13:00'))
        ) {
          const lastSummaryDay = localStorage.getItem('rma_bg_summary_sent_ymd');
          if (lastSummaryDay !== todayYmd) {
            localStorage.setItem('rma_bg_summary_sent_ymd', todayYmd);
            notificationService.sendDailySummaryEmailNow({
              isTestMode: false,
              force: false,
              dryRun: false,
              respectSchedule: true
            }).catch(() => { });
          }
        }

        // 3. 3-Tab Audit Matrix (independent schedule)
        if (
          matrixCfg.autoAuditMatrixEnabled !== false &&
          hasReachedManilaSchedule(normalizeTimeHhmm(matrixCfg.auditMatrixAutoSendTimePht ?? matrixCfg.autoSendTimePht, '13:00'))
        ) {
          const lastAuditDay = localStorage.getItem('rma_bg_audit_matrix_sent_ymd');
          if (lastAuditDay !== todayYmd) {
            localStorage.setItem('rma_bg_audit_matrix_sent_ymd', todayYmd);
            notificationService.sendDailyAuditMatrixEmailNow({
              isTestMode: false,
              force: false,
              dryRun: false,
              respectSchedule: true
            }).catch(() => { });
          }
        }

        const followCfg = notificationService.getDailyFollowUpConfig();
        if (
          followCfg.autoEnabled !== false &&
          hasReachedManilaSchedule(normalizeTimeHhmm(followCfg.autoSendTimePht, '13:00'))
        ) {
          const lastFollowDay = localStorage.getItem('rma_bg_followup_sent_ymd');
          if (lastFollowDay !== todayYmd) {
            localStorage.setItem('rma_bg_followup_sent_ymd', todayYmd);
            notificationService.runDailyFollowUpNow({
              isTestMode: false,
              force: false,
              dryRun: false,
              operation: 'run_all',
              respectSchedule: true
            }).catch(() => { });
          }
        }
      } catch { }
    };

    const intervalId = setInterval(runSchedulerTick, 300000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [isAdminView, currentUser?.role]);

  // Automatic 15-minute Gmail IMAP `.xlsx` reply poller while Admin View is active (aligned with 10-min server cooldown; Live & Test Sandbox isolation preserved server-side)
  useEffect(() => {
    const role = currentUser?.role;
    if (!isAdminView || !['admin', 'super_admin'].includes(role)) {
      return undefined;
    }

    let cancelled = false;
    let inFlight = false;
    const runReplySyncTick = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      inFlight = true;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const expMs = session?.expires_at ? session.expires_at * 1000 : 0;
        if (!session?.access_token || expMs <= Date.now() + 30000) {
          return;
        }
        const res = await notificationService.syncEmailRepliesNow({ source: 'admin_auto_poll' });
        if (!cancelled && res) {
          try {
            window.dispatchEvent(new CustomEvent('rma-reply-sync-updated', { detail: res }));
          } catch { }
          if (res.success && Number(res.updatedCount) > 0) {
            refreshAllData();
          } else if (res.success === false && res.configured !== false && res.error) {
            console.warn('[Auto Reply Sync Notice]:', res.error);
          }
        }
      } catch (syncErr) {
        console.warn('[Auto Reply Sync Notice]:', syncErr?.message || syncErr);
      } finally {
        inFlight = false;
      }
    };

    const syncIntervalId = setInterval(runReplySyncTick, 900000);
    return () => {
      cancelled = true;
      clearInterval(syncIntervalId);
    };
  }, [isAdminView, currentUser?.role]);

  // Simple 4-Option Supplier RTV Wizard, Linked Mode Selector, Letter Pickup Validation Form & Daily Matrix Exporter State
  const [simpleRtvWizard, setSimpleRtvWizard] = useState({ isOpen: false, report: null, reports: [], initialMode: 'wizard' });
  const [resolutionModeSelector, setResolutionModeSelector] = useState({
    isOpen: false,
    customerReports: [],
    supplierReports: [],
    linkedRmaNumber: '',
    initialMode: 'wizard'
  });
  const [pickupFormReport, setPickupFormReport] = useState(null);
  const [pickupFormReports, setPickupFormReports] = useState([]);

  const handleUnitPricesPatched = (patchedRows = []) => {
    const list = Array.isArray(patchedRows) ? patchedRows.filter(Boolean) : [];
    if (list.length === 0) return;

    const mergePatched = (r) => {
      if (!r) return r;
      const match = list.find((p) => {
        const idMatch = r.id && p.id && String(r.id) === String(p.id);
        const rmaMatch = !p.id && r.rma_number && p.rma_number && String(r.rma_number) === String(p.rma_number) && (!p.rma_type || r.rma_type === p.rma_type);
        return idMatch || rmaMatch;
      });
      return match
        ? { ...r, price: match.price, price_with_vat: match.price_with_vat, audit_trail: match.audit_trail || r.audit_trail }
        : r;
    };

    setRecentReportsList((prev) => prev.map(mergePatched));
    setPickupFormReport((prev) => (prev ? mergePatched(prev) : prev));
    setPickupFormReports((prev) => (Array.isArray(prev) && prev.length > 0 ? prev.map(mergePatched) : prev));
    showToast(`Unit price${list.length > 1 ? 's' : ''} saved! Accounting form unlocked.`, 'success');
  };

  const launchSimpleWizardDirectly = (reportOrList, initialMode = 'wizard') => {
    if (Array.isArray(reportOrList)) {
      const list = reportOrList.filter(Boolean);
      if (list.length === 0) return;
      if (list.length === 1) {
        const expanded = findConsolidatedRtvBatchReports(list[0], recentReportsList);
        setSimpleRtvWizard({
          isOpen: true,
          report: list[0],
          reports: expanded.length > 1 ? expanded : [list[0]],
          initialMode
        });
        return;
      }
      setSimpleRtvWizard({ isOpen: true, report: list[0], reports: list, initialMode });
      return;
    }
    if (!reportOrList) return;
    const expanded = findConsolidatedRtvBatchReports(reportOrList, recentReportsList);
    setSimpleRtvWizard({
      isOpen: true,
      report: reportOrList,
      reports: expanded.length > 1 ? expanded : [reportOrList],
      initialMode
    });
  };

  const openSimpleWizardModal = (reportOrList, initialMode = 'wizard', options = {}) => {
    if (isAdminView && isViewer) {
      showToast('Viewers have read-only access.', 'error');
      return;
    }
    const list = Array.isArray(reportOrList)
      ? reportOrList.filter(Boolean)
      : (reportOrList ? [reportOrList] : []);
    if (list.length === 0) return;

    const isCustomerSource = list[0]?.rma_type !== 'supplier_outbound';
    if (!options?.skipModeSelector && isCustomerSource) {
      const linkedPair = resolveLinkedResolutionPair(list, recentReportsList);
      if (linkedPair.hasLinkedPair && linkedPair.supplierReports.length > 0) {
        setResolutionModeSelector({
          isOpen: true,
          customerReports: linkedPair.customerReports,
          supplierReports: linkedPair.supplierReports,
          linkedRmaNumber: linkedPair.linkedRmaNumber,
          initialMode
        });
        return;
      }
    }

    launchSimpleWizardDirectly(reportOrList, initialMode);
  };

  const openPickupFormModal = (reportOrList) => {
    setPickupFormCreditMemo(null);
    setPickupFormCreditMemos([]);
    if (Array.isArray(reportOrList)) {
      const list = reportOrList.filter(Boolean);
      if (list.length === 0) return;
      setPickupFormReport(list[0]);
      setPickupFormReports(list);
      return;
    }
    if (!reportOrList) return;
    const expanded = findConsolidatedRtvBatchReports(reportOrList, recentReportsList);
    setPickupFormReport(reportOrList);
    setPickupFormReports(expanded.length > 1 ? expanded : [reportOrList]);
  };
  const [matrixExportModal, setMatrixExportModal] = useState({ isOpen: false, stream: 'overall', isTestMode: false });
  const [portalScanAlert, setPortalScanAlert] = useState(null); // { type: 'error' | 'warning' | 'info', title: string, message: string }

  // Unified QR Scan Handler for in-app ScannerModal (with strict Test vs Live isolation + zero double OTP login)
  const handlePortalQrScanResult = async (rawCode) => {
    try {
      const parsedQr = parsePortalQrPayload(rawCode);
      if (!parsedQr?.rmaNumber) {
        const scannedClean = String(rawCode || '').replace(/[\r\n]/g, '').trim();
        setPortalScanAlert(null);
        instantBarcodeLookupRef.current = true;
        setBarcodeInput(scannedClean);
        setBarcodeLookupRetryTick((n) => n + 1);
        return;
      }

      const scannedRma = parsedQr.rmaNumber;
      const hasAdminAuth = Boolean(currentUser && currentUser.is_active !== false);
      const hasValidGate = Boolean(
        gateSession &&
        (gateSession.authorized_email || gateSession.stream_type === 'supplier_outbound') &&
        (!gateSession.expires_at || new Date(gateSession.expires_at) > new Date())
      );

      if (!hasAdminAuth && !hasValidGate) {
        playBeep('error');
        const msg = '🔒 Please enter the portal using your verified invite link or admin login to scan RMA QR stickers.';
        setPortalScanAlert({ type: 'error', title: 'Portal Authorization Required', message: msg });
        showToast(msg, 'error');
        return;
      }

      const activeContextIsTest = isAdminView
        ? (adminActiveTab === 'sandbox' || isTestMode)
        : effectiveIsTestMode;

      // Fast cross-mode security check for explicitly scoped payloads (PINGCON-RMA:TEST:... / PINGCON-RMA:LIVE:... / RMA-TEST-...)
      const explicitQrIsTest = parsedQr.qrMode === 'test' || scannedRma.toUpperCase().startsWith('RMA-TEST-');
      if (explicitQrIsTest && !activeContextIsTest) {
        playBeep('error');
        const msg = '🔒 Security Block: This is a TEST MODE QR sticker and cannot be scanned inside Live Production!';
        setPortalScanAlert({ type: 'error', title: 'Test Mode QR Blocked in Live Mode', message: msg });
        showToast(msg, 'error');
        return;
      }
      if (parsedQr.isPrivatePayload && !explicitQrIsTest && activeContextIsTest) {
        playBeep('error');
        const msg = '🔒 Security Block: This is a LIVE PRODUCTION QR sticker and cannot be scanned inside Test Mode Sandbox!';
        setPortalScanAlert({ type: 'error', title: 'Live Mode QR Blocked in Test Mode', message: msg });
        showToast(msg, 'error');
        return;
      }

      // Determine preferred stream context so shared rma_number between Customer Hub & Supplier RTV resolves to the active stream
      const preferredStream =
        (isAdminView && adminActiveTab === 'claims') ||
        (!isAdminView && gateSession?.stream_type === 'supplier_outbound')
          ? 'supplier_outbound'
          : 'customer_inbound';

      const pickStreamPreferredRow = (rows = []) => {
        if (!Array.isArray(rows) || rows.length === 0) return null;
        const activeRows = rows.filter((r) => !isTrashedRecord(r));
        const pool = activeRows.length > 0 ? activeRows : rows;
        return (
          pool.find((r) =>
            preferredStream === 'supplier_outbound'
              ? r.rma_type === 'supplier_outbound'
              : r.rma_type !== 'supplier_outbound'
          ) || pool[0]
        );
      };

      // Helper: query Supabase for exact standalone RMA (with graceful prefix fallback for legacy split RMAs like RMA-2026-0137-UGS9 -> -1..-4)
      const fetchParentRmaFromDb = async () => {
        const { data, error } = await supabase
          .from('rma_reports')
          .select('*')
          .eq('rma_number', scannedRma)
          .order('id', { ascending: true })
          .limit(10);
        if (error) throw error;
        if (Array.isArray(data) && data.length > 0) {
          return pickStreamPreferredRow(data);
        }
        // Fallback for legacy printed QR stickers whose items were promoted to -1, -2, -3...
        const { data: legacyData, error: legacyErr } = await supabase
          .from('rma_reports')
          .select('*')
          .ilike('rma_number', `${scannedRma}-%`)
          .order('id', { ascending: true })
          .limit(10);
        if (!legacyErr && Array.isArray(legacyData) && legacyData.length > 0) {
          const validLegacy = legacyData.filter((r) => !isTrashedRecord(r));
          if (validLegacy.length > 0) {
            const picked = pickStreamPreferredRow(validLegacy) || validLegacy[0];
            showToast(`Legacy QR ${scannedRma} was split into ${validLegacy.length} separate RMAs (${validLegacy.map(x => x.rma_number).join(', ')}). Opening ${picked.rma_number}.`, 'info');
            return picked;
          }
        }
        return null;
      };

      // Prefer fresh DB state so QR scans never act on stale cached status/metadata
      // (e.g. immediately after Reset to Pending or Dispatch Pickup in another tab).
      const localMatches = recentReportsList.filter(
        (r) => String(r.rma_number || r.rmaNumber || '').toUpperCase() === scannedRma.toUpperCase()
      );
      const numericLocalMatches = localMatches.filter((r) => /^\d+$/.test(String(r.id || '')));
      const localFallback = pickStreamPreferredRow(numericLocalMatches) || null;

      const hasOptimisticPending = Boolean(
        localMatches.length > 0 ||
        (submitSuccessReport && String(submitSuccessReport.rma_number || submitSuccessReport.rmaNumber || '').toUpperCase() === scannedRma.toUpperCase())
      );

      let matchedReport = null;
      const maxAttempts = hasOptimisticPending && !localFallback ? 12 : 2;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const dbRow = await fetchParentRmaFromDb();
          if (dbRow) {
            matchedReport = dbRow;
            break;
          }
        } catch (lookupErr) {
          console.warn('QR RMA DB lookup attempt failed:', lookupErr?.message || lookupErr);
        }
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }
      if (!matchedReport && localFallback) {
        matchedReport = localFallback;
      }

      const qrIsTest =
        explicitQrIsTest ||
        Boolean(matchedReport && isTestRecord(matchedReport));

      if (qrIsTest && !activeContextIsTest) {
        playBeep('error');
        const msg = '🔒 Security Block: This is a TEST MODE QR sticker and cannot be scanned inside Live Production!';
        setPortalScanAlert({ type: 'error', title: 'Test Mode QR Blocked in Live Mode', message: msg });
        showToast(msg, 'error');
        return;
      }
      if (!qrIsTest && activeContextIsTest) {
        playBeep('error');
        const msg = '🔒 Security Block: This is a LIVE PRODUCTION QR sticker and cannot be scanned inside Test Mode Sandbox!';
        setPortalScanAlert({ type: 'error', title: 'Live Mode QR Blocked in Test Mode', message: msg });
        showToast(msg, 'error');
        return;
      }

      if (!matchedReport) {
        playBeep('error');
        const msg = `RMA "${scannedRma}" was not found in the database yet. If you just submitted it, wait a moment and scan again.`;
        setPortalScanAlert({ type: 'warning', title: 'RMA Record Not Found', message: msg });
        showToast(msg, 'warning');
        return;
      }

      if (isTrashedRecord(matchedReport)) {
        playBeep('error');
        const msg = `RMA "${scannedRma}" is currently in the 30-Day Trash Bin and must be restored before processing.`;
        setPortalScanAlert({ type: 'warning', title: 'RMA Record In Trash', message: msg });
        showToast(msg, 'warning');
        return;
      }

      setPortalScanAlert(null);
      playBeep('success');

      // Customer Hub Strict Stage-Driven QR Gating:
      // 1. pending                  -> Open Dispatch Pickup (or RMA Details for read-only/viewer) — NEVER jump straight to 4-Choice
      // 2. in_transit_or_incomplete -> Open Confirm Warehouse Arrival with all sibling RMAs in that pickup batch
      // 3. complete_received        -> Open Resolution flow (4-Choice)
      // 4. resolved / rejected      -> Open Resolution flow (or RMA Details if rejected)
      const isCustomerInbound = matchedReport.rma_type !== 'supplier_outbound';
      if (isCustomerInbound && (!isAdminView || hasAdminAuth)) {
        const customerStage = getCustomerRmaStage(matchedReport);
        const canOperateQrWorkflow = !isAdminView || (currentUser?.role && currentUser.role !== 'viewer');

        if (customerStage === 'pending') {
          if (canOperateQrWorkflow) {
            setQrPickupDispatchReports([matchedReport]);
          } else {
            handleInspectTriageForReport(matchedReport);
          }
          return;
        }

        if (customerStage === 'in_transit_or_incomplete') {
          const pickupMeta = matchedReport?.ai_document_metadata?.customer_pickup || {};
          const batchId = pickupMeta.pickup_batch_id;
          let batchSiblings = [];
          if (batchId) {
            try {
              const { data: dbSiblings } = await supabase
                .from('rma_reports')
                .select('*')
                .contains('ai_document_metadata', { customer_pickup: { pickup_batch_id: batchId } })
                .order('id', { ascending: true });
              if (Array.isArray(dbSiblings) && dbSiblings.length > 0) {
                batchSiblings = dbSiblings.filter((r) => !isTrashedRecord(r));
              }
            } catch (sibErr) {
              console.warn('Batch sibling DB lookup failed, using local cache:', sibErr?.message || sibErr);
            }
            if (batchSiblings.length === 0) {
              const pool = [...liveReportsList, ...testReportsList];
              batchSiblings = pool.filter(
                (r) => !isTrashedRecord(r) && r?.ai_document_metadata?.customer_pickup?.pickup_batch_id === batchId
              );
            }
          }
          // Guarantee scanned matchedReport is always present in the modal list
          const byKey = new Map();
          batchSiblings.forEach((r) => byKey.set(r.id || r.rma_number, r));
          byKey.set(matchedReport.id || matchedReport.rma_number, matchedReport);
          setQrWarehouseReceiptReports(Array.from(byKey.values()));
          return;
        }

        const isRejectedCustomerRma = String(matchedReport.status || '').toLowerCase() === 'rejected' || Boolean(matchedReport?.ai_document_metadata?.rejected_at);
        if (isRejectedCustomerRma) {
          handleInspectTriageForReport(matchedReport);
          return;
        }

        openSimpleWizardModal(matchedReport, 'wizard');
        return;
      }

      // Supplier RTV: scanning any valid generated RMA QR opens the 4-option wizard directly
      if (!isAdminView || hasAdminAuth) {
        openSimpleWizardModal(matchedReport, 'wizard');
        return;
      } else {
        const msg = 'RMA QR editing is restricted to authorized Warehouse & Admin staff.';
        setPortalScanAlert({ type: 'warning', title: 'Admin Access Required', message: msg });
        showToast(msg, 'warning');
      }
    } catch (err) {
      console.error('QR scan processing error:', err);
      playBeep('error');
      const msg = `Unable to open scanned RMA QR: ${err?.message || 'Unexpected error occurred.'}`;
      setPortalScanAlert({ type: 'error', title: 'QR Scan Error', message: msg });
      showToast(msg, 'error');
    }
  };

  // Strict Role Enforcement: Only Super Admin can have Test Mode enabled.
  // For all other roles (inventory staff, warehouse, admin, viewer, public), Test Mode is ALWAYS FALSE.
  useEffect(() => {
    if (currentUser?.role !== 'super_admin') {
      if (isTestMode) {
        setIsTestMode(false);
      }
      try {
        localStorage.setItem('rma_portal_test_mode', 'false');
      } catch (e) { }
    }
  }, [currentUser, isTestMode]);

  useEffect(() => {
    const handleSyncTestMode = () => {
      try {
        if (currentUser?.role === 'super_admin') {
          setIsTestMode(localStorage.getItem('rma_portal_test_mode') === 'true');
        } else {
          setIsTestMode(false);
        }
      } catch (e) { }
    };
    const handleRmaDataEvent = (e) => {
      handleSyncTestMode();
      if (e?.detail?.type === 'item-split' || e?.detail?.type === 'triage-updated' || e?.detail?.type === 'buffer-closed') {
        scheduleBackgroundRefresh();
      }
    };
    const handleEmployeesChanged = () => {
      authService.getEmployees(true).then((staff) => {
        if (Array.isArray(staff)) {
          setStaffList(staff);
          syncCurrentUserFromStaffList(staff);
        }
      }).catch(() => { });
    };
    window.addEventListener('storage', handleSyncTestMode);
    window.addEventListener('rma-data-changed', handleRmaDataEvent);
    window.addEventListener('rma-employees-changed', handleEmployeesChanged);
    return () => {
      window.removeEventListener('storage', handleSyncTestMode);
      window.removeEventListener('rma-data-changed', handleRmaDataEvent);
      window.removeEventListener('rma-employees-changed', handleEmployeesChanged);
    };
  }, [currentUser]);

  const toggleTestMode = () => {
    const isAllowed = currentUser?.role === 'super_admin';
    if (!isAllowed) {
      showToast('Simulation / Test Mode is strictly restricted to Super Admin.', 'error');
      setIsTestMode(false);
      try {
        localStorage.setItem('rma_portal_test_mode', 'false');
      } catch (e) { }
      return;
    }

    const next = !isTestMode;
    setIsTestMode(next);
    try {
      localStorage.setItem('rma_portal_test_mode', String(next));
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'test-mode-toggled', isTestMode: next } }));
    } catch (e) { }
    if (next) {
      const sandboxTarget = notificationService.getTestSandboxEmail();
      setTestSandboxEmail(sandboxTarget);
      showToast(`🧪 Test Mode Enabled: Emails safely sent exclusively to ${sandboxTarget}`, 'success');
    } else {
      showToast('Live Mode Enabled: Real email delivery active.', 'success');
    }
  };

  // Facebook-Style Notifications System
  const [notifications, setNotifications] = useState(() => {
    try {
      const saved = localStorage.getItem('rma_portal_notifications_v2');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return [
      {
        id: 'seed-notif-1',
        type: 'rma',
        title: 'Pingcon RMA Portal Active',
        message: 'Notification center ready. Intake events and return submissions will alert here.',
        subtext: 'System Notification',
        timestamp: new Date().toISOString(),
        read: false
      }
    ];
  });

  // Persist notifications to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('rma_portal_notifications_v2', JSON.stringify(notifications.slice(0, 60)));
    } catch (e) { }
  }, [notifications]);

  const addNotification = (notif) => {
    setNotifications(prev => [
      {
        id: `notif-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        timestamp: new Date().toISOString(),
        read: false,
        ...notif
      },
      ...prev
    ]);
  };

  const handleMarkAsRead = (id) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  };

  const handleMarkAllAsRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    showToast('All notifications marked as read.', 'success');
  };

  const handleClearAllNotifications = () => {
    setNotifications([]);
    showToast('All notifications cleared.', 'success');
  };

  const handleSelectNotification = (notif) => {
    const notifType = String(notif?.type || '').toLowerCase();
    const targetsCreditMemo =
      notifType === 'credit_memo' ||
      notifType === 'credit_memos' ||
      notif?.targetTab === 'credit_memos' ||
      String(notif?.subTab || '').toLowerCase() === 'credit_memos';

    if (targetsCreditMemo) {
      if (!isAdminView) {
        navigateTo('/admin');
      }
      openLiveCustomerHub('credit_memos');
    } else if (notifType === 'rma') {
      if (isAdminView) {
        openLiveCustomerHub('returns');
      } else {
        setIsReportsModalOpen(true);
      }
    } else if (notifType === 'unknown') {
      if (!isAdminView) {
        navigateTo('/admin');
      }
      openLiveCustomerHub('returns');
      setCustomerHubExternalStatus({ value: 'pending_admin_details', tick: Date.now() });
    } else if (notifType === 'product' || notifType === 'delete') {
      if (isAdminView) {
        setAdminActiveTab('products');
      }
    }
  };

  // Role Permissions
  const isViewer = currentUser?.role === 'viewer';
  const canOperateWorkflow = Boolean(currentUser?.role && !isViewer);
  const canManageRoles = currentUser?.role === 'super_admin';
  const canEditProducts = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const canDeleteProducts = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const canDeleteReports = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const canManageCreditMemos = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const canVerifyBarcodes = ['super_admin', 'admin', 'inventory_staff'].includes(currentUser?.role);

  // Dedicated Confirmation Modal State for Deletions
  const [deleteModalState, setDeleteModalState] = useState(null); // { type, item, id, rmaNumber, title, itemName, itemDetails, itemType }
  const [isDeleteModalLoading, setIsDeleteModalLoading] = useState(false);

  const requestDeleteProduct = (prod) => {
    if (!canDeleteProducts) {
      showToast('You do not have permission to delete catalog products.', 'error');
      return;
    }
    const name = prod?.name || `Barcode ${prod?.barcode || ''}`;
    setDeleteModalState({
      type: 'product',
      item: prod,
      title: 'Delete Product from Catalog?',
      itemName: name,
      itemType: 'product',
      itemDetails: `Barcode: ${prod?.barcode || 'N/A'}${prod?.code ? ` • SKU: ${prod.code}` : ''}`
    });
  };

  const requestDeleteReport = (id, rmaNumber, item) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to delete RMA reports.', 'error');
      return;
    }
    const resolvedItem = item || recentReportsList.find(r => (id && r.id === id) || (rmaNumber && r.rma_number === rmaNumber));
    setDeleteModalState({
      type: 'report',
      id,
      rmaNumber,
      item: resolvedItem,
      title: 'Move to Trash (30-Day Recovery)?',
      itemName: `RMA #${rmaNumber}`,
      itemType: 'report',
      itemDetails: `ID: ${id || 'N/A'} • Return Ticket (Retained in 30-day trash bin before auto-purge)`
    });
  };

  const handleArchiveReport = async (id, rmaNumber, item) => {
    if (!canOperateWorkflow) {
      showToast('Viewers have read-only access.', 'error');
      return;
    }
    mutationEpochRef.current += 1;
    try {
      setRecentReportsList(prev => prev.map(r => {
        const idMatch = Boolean(id && r.id === id);
        const rmaFallbackMatch = Boolean(!id && rmaNumber && r.rma_number === rmaNumber && (!item?.rma_type || r.rma_type === item.rma_type));
        if (idMatch || rmaFallbackMatch) {
          return {
            ...r,
            ai_document_metadata: {
              ...(r.ai_document_metadata || {}),
              is_archived: true,
              is_trashed: false,
              archived_at: new Date().toISOString(),
              archived_by: currentUser?.name || 'Staff'
            }
          };
        }
        return r;
      }));
      await catalogService.archiveReport(id, rmaNumber, currentUser?.name || 'Staff');
      mutationEpochRef.current += 1;
      showToast(`Archived RMA #${rmaNumber} to Archive Vault.`, 'success');
      refreshAllData();
    } catch (e) {
      showToast(`Could not archive report: ${e.message}`, 'error');
      refreshAllData();
    }
  };

  const handleBulkArchiveReports = async (reportsList) => {
    if (!canOperateWorkflow) {
      showToast('Viewers have read-only access.', 'error');
      return;
    }
    mutationEpochRef.current += 1;
    try {
      const idSet = new Set(reportsList.map(r => r.id).filter(Boolean));
      const noIdKeys = new Set(reportsList.filter(r => !r.id && r.rma_number).map(r => `${r.rma_type || ''}::${r.rma_number}`));
      setRecentReportsList(prev => prev.map(r => {
        if (idSet.has(r.id) || (r.rma_number && noIdKeys.has(`${r.rma_type || ''}::${r.rma_number}`))) {
          return {
            ...r,
            ai_document_metadata: {
              ...(r.ai_document_metadata || {}),
              is_archived: true,
              is_trashed: false,
              archived_at: new Date().toISOString(),
              archived_by: currentUser?.name || 'Staff'
            }
          };
        }
        return r;
      }));
      await catalogService.archiveMultipleReports(reportsList, currentUser?.name || 'Staff');
      mutationEpochRef.current += 1;
      setCustomerHubResetTick(t => t + 1);
      showToast(`Archived ${reportsList.length} return reports to Archive Vault.`, 'success');
      refreshAllData();
    } catch (e) {
      showToast(`Could not archive reports: ${e.message}`, 'error');
      refreshAllData();
    }
  };

  const handleRestoreFromTrashOrArchive = async (item) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to restore archived or trashed reports.', 'error');
      return;
    }
    if (!item) return;
    mutationEpochRef.current += 1;
    setRecentReportsList(prev => prev.map(r => {
      const idMatch = Boolean(item.id && r.id === item.id);
      const rmaFallbackMatch = Boolean(!item.id && item.rma_number && r.rma_number === item.rma_number && (!item.rma_type || r.rma_type === item.rma_type));
      if (idMatch || rmaFallbackMatch) {
        const meta = { ...(r.ai_document_metadata || {}) };
        delete meta.is_trashed;
        delete meta.trashed_at;
        delete meta.trashed_by;
        delete meta.purge_after;
        delete meta.is_archived;
        delete meta.archived_at;
        delete meta.archived_by;
        return { ...r, ai_document_metadata: meta };
      }
      return r;
    }));
    try {
      await catalogService.restoreReport(item.id, item.rma_number, currentUser?.name || 'Staff');
      mutationEpochRef.current += 1;
      showToast(`Restored RMA #${item.rma_number} back to active workspace.`, 'success');
      refreshAllData();
    } catch (e) {
      showToast(`Could not restore report: ${e.message}`, 'error');
      refreshAllData();
    }
  };

  const handlePermanentlyDeleteReport = (item) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to permanently delete reports.', 'error');
      return;
    }
    if (!item) return;
    const itemIsTest = isTestRecord(item);
    setDeleteModalState({
      type: 'permanent_delete_report',
      isPermanent: true,
      item,
      scopeBadge: itemIsTest
        ? { label: '🧪 Test Mode Sandbox', tone: 'amber' }
        : { label: '🟢 Live Production', tone: 'emerald' },
      title: 'Permanently Delete RMA Report?',
      itemName: `${item.rma_number || `#${item.id}`}${item.name ? ` — ${item.name}` : ''}`,
      itemType: 'report',
      itemDetails: 'Permanently removes this record from Supabase along with its proof photos and Google Drive folder.',
      confirmLabel: 'Delete Forever',
      deletingLabel: 'Deleting Forever...'
    });
  };

  const handleEmptyTrash = (scopedItems = null, scopeFilter = null) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to empty the trash bin.', 'error');
      return;
    }
    const targetItems = Array.isArray(scopedItems)
      ? scopedItems
      : trashedReportsList.filter((r) => Boolean(isTestRecord(r)) === Boolean(isTestMode));
    if (targetItems.length === 0) {
      showToast('Trash Bin is already empty for this scope.', 'info');
      return;
    }
    const isTestScope = scopeFilter === 'test' || (!scopeFilter && isTestMode);
    const isLiveScope = scopeFilter === 'live' || (!scopeFilter && !isTestMode);
    const scopeLabel = isTestScope
      ? 'Test Mode Sandbox'
      : isLiveScope
        ? 'Live Production'
        : 'All Scopes';
    const scopeBadge = isTestScope
      ? { label: '🧪 Test Mode Sandbox', tone: 'amber' }
      : isLiveScope
        ? { label: '🟢 Live Production', tone: 'emerald' }
        : { label: 'All Scopes (Live + Test)', tone: 'slate' };
    const sampleRmas = targetItems
      .slice(0, 3)
      .map(r => r.rma_number || `#${r.id}`)
      .join(', ');
    const moreSuffix = targetItems.length > 3 ? ` +${targetItems.length - 3} more` : '';

    setDeleteModalState({
      type: 'empty_trash',
      isPermanent: true,
      items: targetItems,
      scopeFilter: scopeFilter || (isTestMode ? 'test' : 'live'),
      scopeLabel,
      scopeBadge,
      title: `Empty ${isTestScope ? 'Test ' : isLiveScope ? 'Live ' : ''}Trash Bin?`,
      itemName: `${targetItems.length} Trashed RMA Report(s) will be permanently destroyed`,
      itemType: 'trashed reports',
      itemDetails: `${sampleRmas}${moreSuffix}`,
      confirmLabel: `Empty Trash (${targetItems.length})`,
      deletingLabel: `Purging ${targetItems.length} Record(s)...`
    });
  };

  const requestBulkDeleteProducts = (productsList) => {
    if (!canDeleteProducts) {
      showToast('You do not have permission to delete catalog products.', 'error');
      return;
    }
    if (!productsList || productsList.length === 0) return;

    setDeleteModalState({
      type: 'bulk_products',
      items: productsList,
      title: `Delete ${productsList.length} Selected Products?`,
      itemName: `${productsList.length} Products will be permanently removed from catalog`,
      itemType: 'products',
      itemDetails: productsList.slice(0, 3).map(p => p.name || p.barcode).join(', ') + (productsList.length > 3 ? '...' : '')
    });
  };

  const requestBulkDeleteReports = (reportsList) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to delete RMA reports.', 'error');
      return;
    }
    if (!reportsList || reportsList.length === 0) return;

    setDeleteModalState({
      type: 'bulk_reports',
      items: reportsList,
      title: `Move ${reportsList.length} Selected Reports to Trash?`,
      itemName: `${reportsList.length} Return reports will be moved to 30-Day Trash Bin`,
      itemType: 'reports',
      itemDetails: reportsList.slice(0, 3).map(r => r.rma_number || `#${r.id}`).join(', ') + (reportsList.length > 3 ? '...' : '')
    });
  };

  // Physical Triage & Inspection Handler
  const handleInspectTriageForReport = (report, options = {}) => {
    if (!report) return;
    setQuickRmaNumber(report.rma_number);
    setQuickRmaFocusSection(options?.focusSection || null);
    setIsQuickRmaModalOpen(true);
  };

  // Edit item from Return Reports to save into Products catalog
  const handleEditProductFromReport = (reportOrChild) => {
    if (!canVerifyBarcodes) {
      showToast('Viewers have read-only access and cannot assign SKUs.', 'error');
      return;
    }
    if (!reportOrChild) return;
    const barcodeStr = String(reportOrChild.barcode || '').trim();
    const explicitName = String(reportOrChild.name || reportOrChild.item_name || reportOrChild.productName || '').trim();

    // Look up existing catalog entry by unique barcode
    const existing = barcodeStr
      ? savedProductsList.find(p => p.barcode && String(p.barcode).trim() === barcodeStr) || null
      : null;

    // Barcode and SKU are strictly different.
    // Filter out barcode values or unassigned placeholders from SKU
    const existingCode = (existing?.code && String(existing.code).trim() !== barcodeStr) ? existing.code : '';
    const reportCode = (reportOrChild.code && String(reportOrChild.code).trim() !== barcodeStr)
      ? reportOrChild.code
      : (reportOrChild.sku && String(reportOrChild.sku).trim() !== barcodeStr)
        ? reportOrChild.sku
        : existingCode;

    const cleanReportCode = (reportCode && !reportCode.toLowerCase().includes('awaiting') && !reportCode.toLowerCase().includes('unidentified'))
      ? reportCode
      : '';

    const cleanItemName = (explicitName && !explicitName.toLowerCase().includes('unidentified'))
      ? explicitName
      : (existing?.name || '');

    setEditingProduct({
      ...(existing && existing.is_verified ? existing : {}),
      id: existing?.id || undefined,
      name: cleanItemName,
      barcode: barcodeStr || existing?.barcode || '',
      code: cleanReportCode || existingCode,
      supplier_name: reportOrChild.supplier_name || existing?.supplier_name || 'Savemore',
      price: reportOrChild.price !== undefined ? reportOrChild.price : (existing?.price || 0),
      price_with_vat: reportOrChild.price_with_vat !== undefined ? reportOrChild.price_with_vat : (existing?.price_with_vat || reportOrChild.price || 0),
      unit_name: reportOrChild.unit_name || existing?.unit_name || 'pc',
      pieces_per_case: reportOrChild.pieces_per_case || existing?.pieces_per_case || existing?.piecesPerCase || null,
      image_url: existing?.is_verified ? (existing.image_url || '') : '',
      ae_name: reportOrChild.ae_name || existing?.ae_name || '',
      ae_email: reportOrChild.ae_email || existing?.ae_email || '',
      company: 'Wholesale Distribution',
      is_verified: Boolean(existing?.is_verified),
      rma_number: reportOrChild.rma_number
    });
    setIsProductEditOpen(true);
  };

  const handleViewCreditMemoVoucher = (memoOrMemos) => {
    setPickupFormReport(null);
    setPickupFormReports([]);
    if (Array.isArray(memoOrMemos)) {
      const list = memoOrMemos.filter(Boolean);
      if (list.length === 0) return;
      setPickupFormCreditMemos(list);
      setPickupFormCreditMemo(list[0]);
    } else if (memoOrMemos) {
      setPickupFormCreditMemo(memoOrMemos);
      setPickupFormCreditMemos([memoOrMemos]);
    }
  };

  const requestDeleteCreditMemo = (memo) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to void credit memos.', 'error');
      return;
    }
    setDeleteModalState({
      type: 'credit_memo',
      item: memo,
      title: 'Void & Delete Credit Memo?',
      itemName: `${memo.credit_memo_number} (₱${Number(memo.credit_amount || 0).toLocaleString()})`,
      itemType: 'credit memo',
      itemDetails: `RMA: ${memo.rma_number || 'N/A'} • Product: ${memo.product_name || 'N/A'}`
    });
  };

  const requestBulkDeleteCreditMemos = (memos) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to void credit memos.', 'error');
      return;
    }
    if (!memos || memos.length === 0) return;

    setDeleteModalState({
      type: 'bulk_credit_memos',
      items: memos,
      title: `Void & Delete ${memos.length} Selected Credit Memos?`,
      itemName: `${memos.length} Credit Memos will be permanently voided from database`,
      itemType: 'credit memos',
      itemDetails: memos.slice(0, 3).map(m => m.credit_memo_number).join(', ') + (memos.length > 3 ? '...' : '')
    });
  };

  const [cloneDuplicateModal, setCloneDuplicateModal] = useState(null);
  const [cloneToast, setCloneToast] = useState(null);
  const [sessionClonedTestReports, setSessionClonedTestReports] = useState([]);
  const canCloneToTestMode = currentUser?.role === 'super_admin';

  useEffect(() => {
    if (!cloneDuplicateModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setCloneDuplicateModal(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [cloneDuplicateModal]);

  const openClonedRecordInTestMode = (targetSubTab = 'customer_returns') => {
    setSandboxSubTab(targetSubTab);
    setAdminActiveTab('sandbox');
    setCloneToast(null);
    setCloneDuplicateModal(null);
  };

  const handleCloneToTestMode = async ({ recordType, record, stream, forceDuplicate = false, suppressToast = false } = {}) => {
    if (!canCloneToTestMode) {
      showToast('Only Super Admins can clone Live records to Test Mode Sandbox.', 'error');
      return { success: false };
    }
    if (!record) return { success: false };

    const targetSubTabFallback =
      recordType === 'supplier_rtv'
        ? 'supplier_rtv'
        : recordType === 'credit_memo'
          ? 'customer_credit_memos'
          : recordType === 'debit_claim'
            ? 'supplier_debit_claims'
            : recordType === 'customer_replacement'
              ? 'customer_replacements'
              : recordType === 'supplier_replacement'
                ? 'supplier_replacements'
                : 'customer_returns';

    if (!forceDuplicate) {
      const mergedTestReports = [
        ...sessionClonedTestReports,
        ...testReportsList.filter((r) => !sessionClonedTestReports.some((c) => c.id === r.id || (c.rma_number && c.rma_number === r.rma_number)))
      ];
      const existingClone = findExistingTestClone(record, {
        recordType,
        testReportsList: mergedTestReports,
        testCreditMemosList,
        testDebitClaimsList: (supplierDebitClaimsList || []).filter((c) => isTestRecord(c))
      });
      if (existingClone) {
        const sourceRef =
          record.credit_memo_number ||
          record.claim_number ||
          record.ref_number ||
          record.rma_number ||
          'Live Record';
        setCloneToast(null);
        setCloneDuplicateModal({
          recordType,
          record,
          stream,
          sourceRef,
          existingRef: existingClone.refNumber,
          targetSubTab: targetSubTabFallback
        });
        return { success: false, duplicatePrompted: true };
      }
    }

    try {
      let result = null;
      if (recordType === 'credit_memo') {
        result = await cloneToTestModeService.cloneCreditMemoToTestMode(record, {
          liveReportsList,
          existingReports: recentReportsList,
          existingCreditMemos: creditMemosList,
          currentUser
        });
      } else if (recordType === 'debit_claim') {
        result = await cloneToTestModeService.cloneDebitClaimToTestMode(record, {
          liveReportsList,
          existingReports: recentReportsList,
          existingClaims: supplierDebitClaimsList,
          currentUser
        });
      } else if (recordType === 'customer_replacement' || recordType === 'supplier_replacement') {
        result = await cloneToTestModeService.cloneReplacementBatchToTestMode(record, {
          stream: stream || (recordType === 'customer_replacement' ? 'customer' : 'supplier'),
          existingReports: recentReportsList,
          existingClaims: supplierDebitClaimsList,
          currentUser
        });
      } else {
        result = await cloneToTestModeService.cloneRmaToTestMode(record, {
          existingReports: recentReportsList,
          currentUser
        });
      }

      if (result?.success) {
        const newlyCloned = [];
        if (result.record && result.record.rma_number) newlyCloned.push(result.record);
        if (Array.isArray(result.clonedChildRmas)) {
          newlyCloned.push(...result.clonedChildRmas.filter((c) => c && c.rma_number));
        }
        if (newlyCloned.length > 0) {
          setSessionClonedTestReports((prev) => {
            const seen = new Set(newlyCloned.map((x) => x.rma_number));
            return [...newlyCloned, ...prev.filter((p) => !seen.has(p.rma_number))];
          });
        }
        const sourceRef =
          record.credit_memo_number ||
          record.claim_number ||
          record.ref_number ||
          record.rma_number ||
          'Live Record';
        await refreshAllData();
        if (!suppressToast) {
          setCloneToast({
            sourceRef,
            newRef: result.refNumber,
            targetSubTab: result.targetSubTab || targetSubTabFallback,
            childCount: Array.isArray(result.clonedChildRmas) ? result.clonedChildRmas.length : 0
          });
        }
      }
      return result;
    } catch (err) {
      showToast(`Could not clone to Test Mode: ${err?.message || 'Unknown error'}`, 'error');
      return { success: false, error: err?.message };
    }
  };

  const handleBatchCloneToTestMode = async (items = [], { onProgress } = {}) => {
    if (!canCloneToTestMode) {
      showToast('Only Super Admins can clone Live records to Test Mode Sandbox.', 'error');
      return { success: false, succeeded: [], failed: [] };
    }
    if (!Array.isArray(items) || items.length === 0) {
      return { success: false, succeeded: [], failed: [] };
    }
    try {
      const result = await cloneToTestModeService.cloneBatchToTestMode(items, {
        liveReportsList,
        existingReports: recentReportsList,
        existingCreditMemos: creditMemosList,
        existingClaims: supplierDebitClaimsList,
        currentUser,
        onProgress
      });
      if (result?.succeeded?.length > 0) {
        await refreshAllData();
      }
      return result;
    } catch (err) {
      showToast(`Batch clone to Test Mode failed: ${err?.message || 'Unknown error'}`, 'error');
      return { success: false, succeeded: [], failed: [{ sourceRef: 'Batch', error: err?.message || 'Unknown error' }] };
    }
  };

  const requestClearAllSandbox = () => {
    if (!canDeleteReports) {
      showToast('You do not have permission to clear sandbox records.', 'error');
      return;
    }
    const totalCount = testReportsList.length + testCreditMemosList.length;
    if (totalCount === 0) return;

    setDeleteModalState({
      type: 'clear_sandbox',
      title: 'Clear All Sandbox Test Records?',
      itemName: `${testReportsList.length} Sandbox RMA(s) & ${testCreditMemosList.length} Test Credit Memo(s)`,
      itemType: 'sandbox records',
      itemDetails: 'Permanently removes all simulated test tickets, test RTV claims, and test Credit Memos without affecting Live data.'
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteModalState) return;
    setIsDeleteModalLoading(true);
    mutationEpochRef.current += 1;
    try {
      if (deleteModalState.type === 'product') {
        const prod = deleteModalState.item;
        const id = prod?.id;
        const barcode = prod?.barcode;
        await catalogService.deleteProduct(prod);
        setSavedProductsList(prev => prev.filter(p => {
          if (id && p.id === id) return false;
          if (barcode && p.barcode === barcode) return false;
          return true;
        }));
        showToast(`Deleted "${deleteModalState.itemName}" from database.`, 'success');
        refreshAllData();
      } else if (deleteModalState.type === 'report') {
        const { id, rmaNumber, item } = deleteModalState;
        mutationEpochRef.current += 1;
        setRecentReportsList(prev => prev.map(r => {
          if ((id && r.id === id) || (rmaNumber && r.rma_number === rmaNumber)) {
            return {
              ...r,
              ai_document_metadata: {
                ...(r.ai_document_metadata || {}),
                is_trashed: true,
                is_archived: false,
                trashed_at: new Date().toISOString(),
                trashed_by: currentUser?.name || 'Staff',
                purge_after: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
              }
            };
          }
          return r;
        }));
        await catalogService.moveReportToTrash(id, rmaNumber, currentUser?.name || 'Staff');
        mutationEpochRef.current += 1;
        setCustomerHubResetTick(t => t + 1);
        showToast(`Moved RMA #${rmaNumber} to 30-Day Trash Bin.`, 'success');
        refreshAllData();
      } else if (deleteModalState.type === 'bulk_products') {
        const items = deleteModalState.items || [];
        await catalogService.deleteMultipleProducts(items);
        const deletedIds = new Set(items.map(p => p.id));
        const deletedBarcodes = new Set(items.map(p => p.barcode));
        setSavedProductsList(prev => prev.filter(p => !deletedIds.has(p.id) && !deletedBarcodes.has(p.barcode)));
        showToast(`Successfully deleted ${items.length} products from catalog.`, 'success');
        refreshAllData();
      } else if (deleteModalState.type === 'bulk_reports') {
        const items = deleteModalState.items || [];
        const idSet = new Set(items.map(r => r.id).filter(Boolean));
        const rmaSet = new Set(items.map(r => r.rma_number).filter(Boolean));
        mutationEpochRef.current += 1;
        setRecentReportsList(prev => prev.map(r => {
          if (idSet.has(r.id) || (r.rma_number && rmaSet.has(r.rma_number))) {
            return {
              ...r,
              ai_document_metadata: {
                ...(r.ai_document_metadata || {}),
                is_trashed: true,
                is_archived: false,
                trashed_at: new Date().toISOString(),
                trashed_by: currentUser?.name || 'Staff',
                purge_after: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
              }
            };
          }
          return r;
        }));
        await catalogService.moveMultipleReportsToTrash(items, currentUser?.name || 'Staff');
        mutationEpochRef.current += 1;
        setCustomerHubResetTick(t => t + 1);
        showToast(`Moved ${items.length} return reports to 30-Day Trash Bin.`, 'success');
        refreshAllData();
      } else if (deleteModalState.type === 'credit_memo') {
        const memo = deleteModalState.item;
        mutationEpochRef.current += 1;
        setCreditMemosList(prev => prev.filter(m => m.credit_memo_number !== memo.credit_memo_number));
        await creditMemoService.deleteCreditMemo(memo.credit_memo_number, memo.report_id);
        mutationEpochRef.current += 1;
        showToast(`Credit Memo ${memo.credit_memo_number} voided and removed.`, 'success');
        refreshAllData();
      } else if (deleteModalState.type === 'bulk_credit_memos') {
        const items = deleteModalState.items || [];
        const memoNumbers = items.map(m => m.credit_memo_number);
        const numSet = new Set(memoNumbers);
        mutationEpochRef.current += 1;
        setCreditMemosList(prev => prev.filter(m => !numSet.has(m.credit_memo_number)));
        await creditMemoService.deleteMultipleCreditMemos(memoNumbers);
        mutationEpochRef.current += 1;
        showToast(`Successfully voided and deleted ${items.length} credit memos from database.`, 'success');
        refreshAllData();
      } else if (deleteModalState.type === 'permanent_delete_report') {
        const item = deleteModalState.item;
        mutationEpochRef.current += 1;
        await catalogService.permanentlyDeleteReport(item.id, item.rma_number, item);
        mutationEpochRef.current += 1;
        setRecentReportsList(prev => prev.filter(r => {
          if (item.id && String(r.id) === String(item.id)) return false;
          if (!item.id && item.rma_number && r.rma_number === item.rma_number && (!item.rma_type || r.rma_type === item.rma_type)) return false;
          return true;
        }));
        showToast(`Permanently deleted RMA #${item.rma_number || item.id}.`, 'success');
        await refreshAllData();
      } else if (deleteModalState.type === 'empty_trash') {
        const items = deleteModalState.items || [];
        const scopeLabel = deleteModalState.scopeLabel || 'Trash';
        mutationEpochRef.current += 1;
        const result = await catalogService.deleteMultipleReports(items);
        mutationEpochRef.current += 1;
        const deletedIdSet = new Set((result?.deletedIds || []).map(id => String(id)));
        const deletedRmaSet = new Set(result?.deletedRmaNumbers || []);
        setRecentReportsList(prev => prev.filter(r => {
          if (r?.id !== undefined && r?.id !== null && deletedIdSet.has(String(r.id))) return false;
          if ((!r?.id || !/^\d+$/.test(String(r.id))) && r?.rma_number && deletedRmaSet.has(r.rma_number)) return false;
          return true;
        }));
        const deletedCount = result?.deletedCount ?? 0;
        const failedCount = result?.failedCount ?? 0;
        if (failedCount === 0) {
          showToast(`Permanently deleted ${deletedCount} ${scopeLabel} trashed record(s).`, 'success');
        } else if (deletedCount > 0) {
          showToast(`Deleted ${deletedCount} record(s), but ${failedCount} failed to delete. Please retry.`, 'error');
        } else {
          showToast(`Failed to purge ${failedCount} trashed record(s). Please try again.`, 'error');
        }
        await refreshAllData();
      } else if (deleteModalState.type === 'clear_sandbox') {
        if (testReportsList.length > 0) {
          await catalogService.deleteMultipleReports(testReportsList);
        }
        if (testCreditMemosList.length > 0) {
          await creditMemoService.deleteMultipleCreditMemos(testCreditMemosList.map(m => m.credit_memo_number));
        }
        try {
          const allClaims = await supplierClaimService.getClaims();
          const testClaims = (allClaims || []).filter(c => isTestRecord(c));
          for (const claim of testClaims) {
            await supplierClaimService.deleteClaim(claim.claim_number || claim.claimNumber);
          }
        } catch (claimErr) {
          console.warn('Clearing sandbox RTV claims notice:', claimErr);
        }
        setCustomerHubResetTick(t => t + 1);
        showToast('All Sandbox Test Mode records, memos, and RTV claims permanently cleared.', 'success');
        await refreshAllData();
      }
      mutationEpochRef.current += 1;
      setDeleteModalState(null);
    } catch (e) {
      showToast(e.message || 'Failed to delete item from database', 'error');
      refreshAllData();
    } finally {
      setIsDeleteModalLoading(false);
    }
  };

  const [showResetDemoModal, setShowResetDemoModal] = useState(false);
  const [isResettingDemo, setIsResettingDemo] = useState(false);

  const handleResetDemoData = () => {
    setShowResetDemoModal(true);
  };

  const executeResetDemoData = async () => {
    setIsResettingDemo(true);
    try {
      localStorage.removeItem('rma_portal_notifications_v2');
      localStorage.removeItem('rma_portal_custom_products');
      await refreshAllData();
      setShowResetDemoModal(false);
      showToast('Sample catalog refreshed.', 'success');
    } catch (e) {
      showToast('Failed to reset demo data.', 'error');
    } finally {
      setIsResettingDemo(false);
    }
  };

  // Database Connection Health State
  const [supaStatus, setSupaStatus] = useState({ checking: true, connected: false, rowsFound: 0 });

  // Accurate GPS Coordinates State (Only saved if accuracy <= 150m)
  const [gpsLocation, setGpsLocation] = useState({
    loading: true,
    latitude: null,
    longitude: null,
    accuracy: null,
    isAccurate: false,
    address: '',
    addressParts: null,
    addressLines: []
  });

  // Reporter Intake Form State (strictly 1 product item = 1 unique RMA # & QR)
  const [barcodeInput, setBarcodeInput] = useState('');
  const [customItemName, setCustomItemName] = useState('');
  const [itemSupplierName, setItemSupplierName] = useState('');
  const lastAutoSupplierRef = useRef('');
  const [detectedProduct, setDetectedProduct] = useState(null);
  const [isCheckingBarcode, setIsCheckingBarcode] = useState(false);
  const [barcodeLookupStatus, setBarcodeLookupStatus] = useState('idle'); // 'idle' | 'checking' | 'found' | 'not_found' | 'error'
  const [barcodeLookupError, setBarcodeLookupError] = useState(null);
  const [previousPendingSuggestion, setPreviousPendingSuggestion] = useState(null);
  const [barcodeLookupRetryTick, setBarcodeLookupRetryTick] = useState(0);
  const instantBarcodeLookupRef = useRef(false);
  const lastAutoItemNameRef = useRef('');
  const [quantity, setQuantity] = useState(1);
  const [unitName, setUnitName] = useState('pc');
  const [piecesPerCaseInput, setPiecesPerCaseInput] = useState('');
  const [selectedReason, setSelectedReason] = useState(DEFECT_REASONS[0]);
  const [explanation, setExplanation] = useState('');
  const [reporterName, setReporterName] = useState(() => {
    try { return localStorage.getItem('rma_reporter_name') || ''; } catch { return ''; }
  });
  const isValidReporterEmail = (val) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val || '').trim());

  const [reporterContact, setReporterContact] = useState(() => {
    try {
      const saved = (localStorage.getItem('rma_reporter_contact') || '').trim();
      if (saved && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(saved)) {
        localStorage.removeItem('rma_reporter_contact');
        return '';
      }
      return saved;
    } catch {
      return '';
    }
  });
  const [customStoreBranch, setCustomStoreBranch] = useState('');
  const [photoFiles, setPhotoFiles] = useState([]); // Array of { file, previewUrl }
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccessReport, setSubmitSuccessReport] = useState(null);
  const [submitSyncStatus, setSubmitSyncStatus] = useState(null); // { rmaNumber, status: 'saving' | 'saved' | 'failed', error?: string, retryPayload?: object }
  const [isUnlabeledItem, setIsUnlabeledItem] = useState(false); // Extra feature: Support reporting items with missing labels / unreadable barcodes

  // Warn user if they attempt to close/reload the tab while an RMA DB insert is still in flight
  useEffect(() => {
    if (submitSyncStatus?.status !== 'saving') return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = 'Your RMA report is still saving to the database. Are you sure you want to leave?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [submitSyncStatus?.status]);

  // Official Logistics Paperwork (DR / Invoice / PO) & Gemini Flash AI OCR (Multi-photo up to 3)
  const [paperworkPhotos, setPaperworkPhotos] = useState([]); // Array of { file, previewUrl, metadata } (max 3)
  const [paperworkMetadata, setPaperworkMetadata] = useState(null);
  const [isInspectingPaperwork, setIsInspectingPaperwork] = useState(false);
  const [paperworkInspectionProgress, setPaperworkInspectionProgress] = useState(null); // { current: 1, total: 3 }
  const paperworkAbortControllerRef = useRef(null);
  const refreshInFlightRef = useRef(null);
  const refreshQueuedRef = useRef(false);
  const bgRefreshTimerRef = useRef(null);
  const lastAutoPurgeRef = useRef(0);
  const lastRefreshAtRef = useRef(0);
  const realtimeConnectedRef = useRef(false);
  const isAdminViewRef = useRef(isAdminView);
  isAdminViewRef.current = isAdminView;
  const adminActiveTabRef = useRef(adminActiveTab);
  adminActiveTabRef.current = adminActiveTab;
  const isTestModeRef = useRef(isTestMode);
  isTestModeRef.current = isTestMode;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const loadedReportScopesRef = useRef({ live_active: false, test_active: false, archive_trash: false });
  const [loadedReportScopes, setLoadedReportScopes] = useState({ live_active: false, test_active: false, archive_trash: false });
  const scopeFetchInFlightRef = useRef({});
  const [reportBucketCounts, setReportBucketCounts] = useState({
    liveActiveTotal: null,
    liveSupplierRtv: null,
    liveCustomerInbound: null,
    archiveTrash: null,
    sandbox: null
  });
  const mutationEpochRef = useRef(0);
  const [bgSyncJobs, setBgSyncJobs] = useState([]);
  const bgSyncJobsRef = useRef([]);
  const bgSyncWorkerRunningRef = useRef(false);
  const bgSyncWorkerStartedAtRef = useRef(0);
  const fastLaneInFlightRef = useRef(new Set());
  const autoResumeHandlerRef = useRef(null);

  const mutateBgSyncJobs = (updater) => {
    const prev = bgSyncJobsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    bgSyncJobsRef.current = next;
    setBgSyncJobs(next);
    return next;
  };

  // Warn before closing/reloading browser tab if background RMA uploads/emails are active or failed
  useEffect(() => {
    const hasUnsentJobs = bgSyncJobs.some(
      (j) => j.status === 'queued' || j.status === 'syncing' || j.status === 'failed'
    );
    if (!hasUnsentJobs) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = 'RMA photos or alert emails are still syncing. Are you sure you want to leave?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [bgSyncJobs]);

  // Automatically resume failed/pending background sync jobs when connection returns or app returns to foreground
  useEffect(() => {
    let lastAutoResumeAt = 0;
    const triggerAutoResume = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (now - lastAutoResumeAt < 1500) return;
      lastAutoResumeAt = now;
      if (typeof autoResumeHandlerRef.current === 'function') {
        autoResumeHandlerRef.current();
      }
    };
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        triggerAutoResume();
      }
    };
    window.addEventListener('online', triggerAutoResume);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', triggerAutoResume);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Auto-clear completed sync jobs after 10 seconds once all queued/failed items are resolved
  useEffect(() => {
    if (bgSyncJobs.length === 0) return undefined;
    const allDone = bgSyncJobs.every((j) => j.status === 'done');
    if (!allDone) return undefined;
    const timer = setTimeout(() => {
      mutateBgSyncJobs((prev) => prev.filter((j) => j.status !== 'done'));
    }, 10000);
    return () => clearTimeout(timer);
  }, [bgSyncJobs]);
  const [paperworkShake, setPaperworkShake] = useState(false);
  const [paperworkError, setPaperworkError] = useState(null);
  const [siNumber, setSiNumber] = useState('');
  const [drNumber, setDrNumber] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [invoiceDrNumber, setInvoiceDrNumber] = useState('');
  const [storeBranch, setStoreBranch] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [batchLotNumber, setBatchLotNumber] = useState('');
  const [isEditingPaperworkDetails, setIsEditingPaperworkDetails] = useState(false);

  // Expiry Date becomes optional whenever "No Barcode" (NO-LABEL) mode is active across all portals/streams
  const isActiveNoBarcode = Boolean(isUnlabeledItem || isUnlabeledBarcode(barcodeInput));
  const isActiveExpiryRequired = Boolean(isSupplierRtvPortal && !isActiveNoBarcode);
  const isDateInputRequired = Boolean(isActiveExpiryRequired);

  // Modals & Queues
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [isReportsModalOpen, setIsReportsModalOpen] = useState(false);
  const [pendingBarcodesList, setPendingBarcodesList] = useState([]);
  const [recentReportsList, setRecentReportsList] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);

  const qrModalTargetIsTest = React.useMemo(() => {
    const sample = qrModalReports[0] || qrModalReport;
    if (sample) return Boolean(isTestRecord(sample));
    if (currentUser && isAdminView) {
      return Boolean(adminActiveTab === 'sandbox' || isTestMode);
    }
    return effectiveIsTestMode;
  }, [qrModalReports, qrModalReport, currentUser, isAdminView, adminActiveTab, isTestMode, effectiveIsTestMode]);

  const qrScopedSessionReports = React.useMemo(() => {
    const raw = qrModalTargetIsTest ? sessionSubmittedTestReports : sessionSubmittedLiveReports;
    return (raw || []).filter((r) => Boolean(isTestRecord(r)) === Boolean(qrModalTargetIsTest) && !isTrashedRecord(r));
  }, [qrModalTargetIsTest, sessionSubmittedTestReports, sessionSubmittedLiveReports]);

  const qrScopedAvailableReports = React.useMemo(() => {
    const merged = [...qrScopedSessionReports, ...(recentReportsList || [])];
    const seen = new Set();

    if (currentUser) {
      return merged.filter((r) => {
        if (!r || isTrashedRecord(r) || isArchivedRecord(r)) return false;
        if (Boolean(isTestRecord(r)) !== Boolean(qrModalTargetIsTest)) return false;
        const k = String(r.rma_number || r.rmaNumber || r.id || '').trim().toUpperCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }

    // Unauthenticated / Gatekeeper Invite User: strictly scoped to own session submissions + invited user's RMAs
    const allowedEmails = new Set(
      (gateSession ? getInviteAllowedEmails(gateSession) : [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const sessionRmaSet = new Set(
      qrScopedSessionReports
        .map((r) => String(r.rma_number || r.rmaNumber || r.id || '').trim().toUpperCase())
        .filter(Boolean)
    );

    return merged.filter((r) => {
      if (!r || isTrashedRecord(r)) return false;
      if (Boolean(isTestRecord(r)) !== Boolean(qrModalTargetIsTest)) return false;
      const k = String(r.rma_number || r.rmaNumber || r.id || '').trim().toUpperCase();
      if (!k || seen.has(k)) return false;
      const isOwnSession = sessionRmaSet.has(k);
      const reporterEmail = String(r.reporter_contact || '').trim().toLowerCase();
      const isOwnEmail = Boolean(reporterEmail && allowedEmails.has(reporterEmail));
      if (!isOwnSession && !isOwnEmail) return false;
      seen.add(k);
      return true;
    });
  }, [currentUser, gateSession, qrScopedSessionReports, recentReportsList, qrModalTargetIsTest]);

  const qrScopedLookupReports = React.useMemo(() => {
    const merged = [...qrScopedSessionReports, ...(recentReportsList || [])];
    const seen = new Set();

    if (currentUser) {
      return merged.filter((r) => {
        if (!r || isTrashedRecord(r) || isArchivedRecord(r)) return false;
        if (Boolean(isTestRecord(r)) !== Boolean(qrModalTargetIsTest)) return false;
        const k = String(r.id ?? `${r.rma_number || ''}::${r.barcode || ''}`).trim().toUpperCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }

    const allowedEmails = new Set(
      (gateSession ? getInviteAllowedEmails(gateSession) : [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const sessionRmaSet = new Set(
      qrScopedSessionReports
        .map((r) => String(r.rma_number || r.rmaNumber || r.id || '').trim().toUpperCase())
        .filter(Boolean)
    );

    return merged.filter((r) => {
      if (!r || isTrashedRecord(r)) return false;
      if (Boolean(isTestRecord(r)) !== Boolean(qrModalTargetIsTest)) return false;
      const rmaKey = String(r.rma_number || r.rmaNumber || r.id || '').trim().toUpperCase();
      const isOwnSession = sessionRmaSet.has(rmaKey);
      const reporterEmail = String(r.reporter_contact || '').trim().toLowerCase();
      const isOwnEmail = Boolean(reporterEmail && allowedEmails.has(reporterEmail));
      if (!isOwnSession && !isOwnEmail) return false;
      const rowKey = String(r.id ?? `${rmaKey}::${r.barcode || ''}`).trim().toUpperCase();
      if (!rowKey || seen.has(rowKey)) return false;
      seen.add(rowKey);
      return true;
    });
  }, [currentUser, gateSession, qrScopedSessionReports, recentReportsList, qrModalTargetIsTest]);

  // Automatically prune orphan report selection IDs whenever recentReportsList updates
  useEffect(() => {
    if (reporterName) {
      try { localStorage.setItem('rma_reporter_name', reporterName); } catch { }
    }
  }, [reporterName]);

  useEffect(() => {
    const trimmed = (reporterContact || '').trim();
    try {
      if (trimmed && isValidReporterEmail(trimmed)) {
        localStorage.setItem('rma_reporter_contact', trimmed);
      } else if (!trimmed) {
        // Keep cleared when empty
      } else {
        localStorage.removeItem('rma_reporter_contact');
      }
    } catch { }
  }, [reporterContact]);



  // Fullscreen Image Lightbox & Live Watermarked Camera Modal State
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [cameraCaptureTarget, setCameraCaptureTarget] = useState(null); // null | 'item' | 'paperwork'

  const [updatingQueueId, setUpdatingQueueId] = useState(null);

  const handleResetReportToPending = async (item) => {
    if (!canOperateWorkflow) {
      showToast('Viewers have read-only access.', 'error');
      return;
    }
    if (!item) return;
    try {
      setUpdatingQueueId(item.id || item.rma_number);
      await catalogService.resetReportToPending(item.id, item.rma_number, currentUser?.name || 'Staff');
      await refreshAllData();
      showToast(`Reset ${item.rma_number} timeline & outcome back to Pending.`, 'success');
    } catch (e) {
      showToast('Could not reset report: ' + e.message, 'error');
    } finally {
      setUpdatingQueueId(null);
    }
  };

  // Helpers to check whether an item is in the pending Ready to Restock or Supplier Re-Order queue
  const isItemReadyToRestock = React.useCallback((item) => {
    if (!item) return false;
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return disp.includes('restock') && !['restocked', 'closed', 'resolved', 'scrapped', 'disposed'].includes(st);
  }, []);

  const isItemReadyForSupplierReorder = React.useCallback((item) => {
    if (!item) return false;
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (disp.includes('scrap') || disp.includes('dispose') || disp.includes('reorder')) && !['scrapped', 'disposed', 'closed', 'resolved', 'restocked'].includes(st);
  }, []);

  const isItemVendorRtv = React.useCallback((item) => {
    if (!item) return false;
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (item.rma_type === 'supplier_outbound' || disp.includes('rtv') || disp.includes('vendor')) && !['closed', 'resolved', 'rejected', 'deleted', 'restocked', 'scrapped', 'disposed'].includes(st);
  }, []);

  const isItemOnHold = React.useCallback((item) => {
    if (!item) return false;
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (disp.includes('quarantine') || disp.includes('hold') || st === 'quarantine' || st === 'hold') && !['closed', 'resolved', 'rejected', 'deleted'].includes(st);
  }, []);

  // 1-Click Coworker Action Handler: Mark as Stocked in WMS ('restocked') or Mark Re-ordered from Supplier ('scrapped')
  const handleConfirmCoworkerAction = async (item, targetStatus) => {
    if (!canOperateWorkflow) {
      showToast('Viewers have read-only access.', 'error');
      return;
    }
    if (!item || updatingQueueId) return;
    const rowKey = item.id || item.rma_number;
    setUpdatingQueueId(rowKey);
    const cleanStatus = targetStatus === 'scrapped' ? 'scrapped' : 'restocked';
    const actorName = currentUser?.name || (cleanStatus === 'restocked' ? 'Warehouse WMS Staff' : 'Purchasing Staff');

    // Optimistic state update so the row status updates to 6- Restocked / 7- Scrapped immediately and vanishes from pending queue filter
    setRecentReportsList(prev => prev.map(r => {
      const matchesRow = (r.id && item.id && String(r.id) === String(item.id)) ||
        (r.rma_number && r.rma_number === item.rma_number);
      if (!matchesRow) return r;
      return { ...r, status: cleanStatus };
    }));

    try {
      await catalogService.confirmCoworkerQueueAction({
        item,
        targetStatus: cleanStatus,
        warehouseLocation: item.warehouse_location || null,
        actorName
      });
      try {
        await notificationService.sendRmaLifecycleNotification({
          eventType: cleanStatus === 'scrapped' ? 'scrapped' : 'restocked',
          report: {
            ...item,
            status: 'resolved',
            ai_document_metadata: {
              ...((item.ai_document_metadata && typeof item.ai_document_metadata === 'object') ? item.ai_document_metadata : {}),
              workflow_resolution: cleanStatus === 'scrapped' ? 'scrapped_no_reorder' : 'restocked',
              resolved_at: new Date().toISOString(),
              resolved_by: actorName
            }
          },
          allReports: recentReportsList,
          catalogProducts: savedProductsList,
          actorName,
          isTestMode: isTestRecord(item) || isTestMode
        });
      } catch (mailErr) {
        console.warn('Non-blocking error sending coworker action email:', mailErr);
      }
      showToast(
        cleanStatus === 'restocked'
          ? `✓ Marked ${item.rma_number} as 6- Restocked in WMS!`
          : `✓ Marked ${item.rma_number} as 7- Scrapped / Written Off!`,
        'success'
      );
      refreshAllData();
    } catch (err) {
      console.error('Failed to confirm coworker queue action:', err);
      showToast(`Could not update status: ${err.message}`, 'error');
      refreshAllData();
    } finally {
      setUpdatingQueueId(null);
    }
  };

  // Operational Segregation & Enterprise Partitioning:
  // 1. Trashed Reports (30-day auto-purge retention)
  const trashedReportsList = React.useMemo(() => {
    return recentReportsList.filter(r => isTrashedRecord(r));
  }, [recentReportsList]);

  // 2. Archived Reports (Enterprise Vault)
  const archivedReportsList = React.useMemo(() => {
    return recentReportsList.filter(r => !isTrashedRecord(r) && isArchivedRecord(r));
  }, [recentReportsList]);

  // 3. Active Records (non-trashed, non-archived)
  const activeReportsList = React.useMemo(() => {
    return recentReportsList.filter(r => !isTrashedRecord(r) && !isArchivedRecord(r));
  }, [recentReportsList]);

  // 4. Test Mode Sandbox Records
  const testReportsList = React.useMemo(() => {
    return activeReportsList.filter(r => isTestRecord(r));
  }, [activeReportsList]);

  // 5. Live Production Records (Strictly non-test, non-trashed, non-archived)
  const liveReportsList = React.useMemo(() => {
    return activeReportsList.filter(r => !isTestRecord(r));
  }, [activeReportsList]);

  // 6. Test vs Live Credit Memos
  const testCreditMemosList = React.useMemo(() => {
    return creditMemosList.filter(m => isTestRecord(m));
  }, [creditMemosList]);

  const liveCreditMemosList = React.useMemo(() => {
    return creditMemosList.filter(m => !isTestRecord(m));
  }, [creditMemosList]);

  // Live Supplier Debit Claims count (matches DebitClaimsTab merge logic: supplier_claims + rma_reports fallback minus voided)
  const liveDebitClaimsCount = React.useMemo(() => {
    const voidedSet = new Set((voidedDebitClaimNumbers || []).map((v) => String(v || '').trim().toUpperCase()));
    const keys = new Set();
    (supplierDebitClaimsList || []).forEach((claim) => {
      const claimNo = String(claim?.claim_number || claim?.claimNumber || '').trim();
      if (!claimNo) return;
      const key = claimNo.toUpperCase();
      if (voidedSet.has(key) || isTestRecord(claim)) return;
      keys.add(key);
    });
    (liveReportsList || []).forEach((r) => {
      if (!r || r.rma_type !== 'supplier_outbound' || isTestRecord(r)) return;
      const pu = r?.ai_document_metadata?.supplier_pickup || {};
      const disp = String(pu.disposition || r?.ai_document_metadata?.simple_rtv_disposition || '').toLowerCase();
      if (disp === 'supplier_exchange' || disp === 'replacement') return;
      const claimNo = String(pu.claim_number || '').trim();
      if (!claimNo || (!claimNo.toUpperCase().startsWith('RTV-') && disp !== 'supplier_credit')) return;
      const key = claimNo.toUpperCase();
      if (voidedSet.has(key)) return;
      keys.add(key);
    });
    return keys.size;
  }, [supplierDebitClaimsList, voidedDebitClaimNumbers, liveReportsList]);

  // Operational Segregation: Inbound Customer Returns vs Outbound Supplier Claims (Filtered on liveReportsList)
  const customerInboundReports = React.useMemo(() => {
    return liveReportsList.filter(r => r.rma_type === 'customer_inbound' || !r.rma_type);
  }, [liveReportsList]);

  const readyToRestockReports = React.useMemo(() => {
    return liveReportsList.filter(r => isItemReadyToRestock(r));
  }, [liveReportsList, isItemReadyToRestock]);

  const reorderNeededReports = React.useMemo(() => {
    return liveReportsList.filter(r => isItemReorderNeeded(r));
  }, [liveReportsList]);

  const scrappedNoReorderReports = React.useMemo(() => {
    return liveReportsList.filter(r => isItemScrappedNoReorder(r));
  }, [liveReportsList]);

  const onHoldReports = React.useMemo(() => {
    return liveReportsList.filter(r => isItemOnHold(r));
  }, [liveReportsList, isItemOnHold]);

  const rejectedReports = React.useMemo(() => {
    return liveReportsList.filter(r => isItemRejected(r));
  }, [liveReportsList]);

  const extractSupplierOutboundReports = React.useCallback((sourceReports = []) => {
    return sourceReports.filter(r => {
      if (!r) return false;
      if (r.rma_type === 'supplier_outbound') return true;
      const disp = String(r.disposition || '').toLowerCase();
      if (disp.includes('restock') || disp.includes('scrap') || disp.includes('quarantine') || disp.includes('buffer') || disp.includes('pending triage')) {
        return false;
      }
      return disp.includes('return to vendor') || disp.includes('rtv') || disp.includes('vendor') || disp.includes('supplier_credit') || disp.includes('supplier_exchange');
    });
  }, []);

  const supplierOutboundReports = React.useMemo(() => {
    return extractSupplierOutboundReports(liveReportsList);
  }, [liveReportsList, extractSupplierOutboundReports]);

  const sandboxCustomerReports = React.useMemo(() => {
    return testReportsList.filter(r => r.rma_type === 'customer_inbound' || !r.rma_type);
  }, [testReportsList]);

  const sandboxSupplierOutboundReports = React.useMemo(() => {
    return extractSupplierOutboundReports(testReportsList);
  }, [testReportsList, extractSupplierOutboundReports]);


  // Real-time synchronization & initial load
  useEffect(() => {
    checkApiConnections();
    captureAccurateGps();

    // 1. Cross-tab & local event bus listener (rma_portal_sync_bus)
    const unsubscribeBus = catalogService.onDataChange((evt) => {
      console.log('[Realtime Event Bus] Event:', evt.type);
      if (Array.isArray(evt.payload?.reports) && evt.payload.reports.length > 0) {
        const byId = new Map();
        const byRma = new Map();
        evt.payload.reports.forEach((rep) => {
          if (rep?.id) byId.set(String(rep.id), rep);
          if (rep?.rma_number && !rep.parent_rma_id) byRma.set(rep.rma_number, rep);
        });
        setRecentReportsList(prev => prev.map(r => {
          const match = (r.id && byId.get(String(r.id))) || (r.rma_number && !r.parent_rma_id && byRma.get(r.rma_number));
          return match ? { ...r, ...match } : r;
        }));
      } else if (evt.payload?.report) {
        const incoming = evt.payload.report;
        setRecentReportsList(prev => prev.map(r => (
          (r.id && incoming.id && String(r.id) === String(incoming.id)) ||
            (r.rma_number && incoming.rma_number && r.rma_number === incoming.rma_number && !r.parent_rma_id)
            ? { ...r, ...incoming }
            : r
        )));
      }
      if (isAdminViewRef.current && !evt.payload?.skipBackgroundRefresh) {
        scheduleBackgroundRefresh();
      }

      if (evt.type === 'report-submitted') {
        const rep = evt.payload?.report;
        addNotification({
          type: 'rma',
          title: `New Return: ${rep?.rma_number || 'RMA Report'}`,
          message: `${rep?.name || rep?.barcode || 'Item'} (${rep?.quantity || 1} units) - Defect: ${rep?.reason || 'Damaged'}`,
          subtext: rep?.reporter_name ? `Reported by ${rep.reporter_name}` : null
        });
      } else if (evt.type === 'coworker-queue-updated') {
        const rep = evt.payload?.report;
        const res = evt.payload?.workflow_resolution;
        const reorderPayload = evt.payload?.reorder;
        let title = `Queue Action: ${evt.payload?.rmaNumber || 'RMA'}`;
        let message = `Status changed to ${evt.payload?.status || 'updated'}`;
        if (reorderPayload?.status === 'reordered') {
          title = `🔄 Reordered: ${evt.payload?.rmaNumber}`;
          message = `${reorderPayload.po_number ? `PO #${reorderPayload.po_number} recorded. ` : ''}4-Choice Outcome & 10-Day SLA unchanged.`;
        } else if (reorderPayload?.status === 'pending') {
          title = `↩️ Reorder Pending: ${evt.payload?.rmaNumber}`;
          message = `Reorder status reset to Pending.`;
        } else if (res === 'restocked') {
          title = `📦 Stocked in WMS: ${evt.payload?.rmaNumber}`;
          message = `${rep?.name || 'Item'} confirmed restocked in inventory.`;
        } else if (res === 'reordered') {
          title = `🔄 Reordered: ${evt.payload?.rmaNumber}`;
          message = `Supplier replacement order recorded.`;
        } else if (res === 'scrapped_no_reorder') {
          title = `🚫 Written Off: ${evt.payload?.rmaNumber}`;
          message = `Item scrap written off.`;
        } else if (evt.payload?.status === 'under_inspection') {
          title = `↩️ Re-opened: ${evt.payload?.rmaNumber}`;
          message = `Reset to pending / under inspection.`;
        }
        addNotification({
          type: 'rma',
          title,
          message,
          subtext: reorderPayload ? 'Reorder Status' : 'Coworker Queue'
        });
      } else if (evt.type === 'report-updated') {
        const rep = evt.payload?.report;
        addNotification({
          type: 'rma',
          title: `Report Updated: ${rep?.rma_number || 'RMA'}`,
          message: `${rep?.name || 'Item'} details updated.`,
          subtext: rep?.status || 'Updated'
        });
      } else if (evt.type === 'unknown-barcode') {
        addNotification({
          type: 'unknown',
          title: 'Unknown Barcode Scanned',
          message: `Barcode #${evt.payload?.barcode} needs catalog verification.`,
          subtext: 'Action Required'
        });
      } else if (evt.type === 'product-deleted') {
        addNotification({
          type: 'delete',
          title: 'Product Removed',
          message: `Product ${evt.payload?.name ? `"${evt.payload.name}"` : `#${evt.payload?.barcode || ''}`} was deleted from catalog.`
        });
      } else if (evt.type === 'barcode-verified') {
        addNotification({
          type: 'product',
          title: 'Barcode Verified',
          message: `Barcode #${evt.payload?.barcode} was verified and catalog details updated.`
        });
      }
    });

    // 2. Supabase Realtime channel is scoped to Admin View in a dedicated effect below
    //    so public intake tabs do not open unnecessary Realtime WAL subscriptions.

    // 3. Supabase Auth listener for email signup & magic link verification
    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        return;
      }

      // STRICT PROTECTION: Only auto-login if the event was an explicit SIGNED_IN event (magic link or OTP verification)
      // Never auto-sign-in on background TOKEN_REFRESHED or tab focus if user is not already logged in
      if (event === 'SIGNED_IN' && session?.user?.email) {
        const cleanEmail = session.user.email.toLowerCase();
        try {
          const urlParams = new URLSearchParams(window.location.search);
          const hasInviteToken = urlParams.has('token') || Boolean(sessionStorage.getItem('rma_pending_oauth_token'));

          // When an invited user logs in via Google, keep them strictly on the public intake form
          if (hasInviteToken) {
            setIsAdminView(false);
            setIsLoginModalOpen(false);
            return;
          }

          const currentPath = (typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '');
          const currentHash = (typeof window !== 'undefined' ? window.location.hash.toLowerCase() : '');
          const isOnAdminRoute = currentPath === '/admin' || currentPath.startsWith('/admin/') || currentHash === '#/admin' || (typeof window !== 'undefined' && window.location.search.includes('admin=true'));

          if (!isOnAdminRoute) {
            setIsAdminView(false);
            setIsLoginModalOpen(false);
            return;
          }

          const staff = await authService.getEmployees();
          const matched = staff.find(e => e.email?.toLowerCase() === cleanEmail);

          if (matched && matched.is_active !== false) {
            const user = {
              id: matched.id || 1,
              name: matched.name,
              email: matched.email,
              role: matched.role || (cleanEmail === 'finance2@keysysincorporated.com' ? 'super_admin' : 'inventory_staff'),
              department: matched.department || 'Operations',
              loggedInAt: new Date().toISOString()
            };
            localStorage.setItem('rma_portal_admin_session', JSON.stringify(user));
            sessionStorage.removeItem('rma_login_pending_email');
            setCurrentUser(user);
            setIsLoginModalOpen(false);
            setIsAdminView(true);
          }
        } catch (e) { }
      }
    });

    // 4. Realtime-aware throttled refresh when returning to tab/window
    //    When Realtime WebSocket is connected, live patches already arrive in-place — skip redundant
    //    full-table re-fetches on tab focus/visibility. Only run 60s-throttled catch-up when offline/fallback.
    const triggerVisibilityRefresh = () => {
      if (!isAdminViewRef.current) return;
      if (realtimeConnectedRef.current) return;
      if (Date.now() - lastRefreshAtRef.current < 60_000) return;
      scheduleBackgroundRefresh();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerVisibilityRefresh();
      }
    };
    const handleFocus = () => triggerVisibilityRefresh();
    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    // 5. Ultra-low-Egress fallback heartbeat (visible Admin tabs only, strictly when Realtime is NOT connected):
    //    3-minute polling fallback if Realtime WebSocket is unavailable.
    const pollInterval = setInterval(() => {
      if (!isAdminViewRef.current) return;
      if (realtimeConnectedRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefreshAtRef.current < 180_000) return;
      refreshAllData();
    }, 180000);

    return () => {
      unsubscribeBus();
      authListener?.subscription?.unsubscribe();
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      clearInterval(pollInterval);
      if (bgRefreshTimerRef.current) {
        clearTimeout(bgRefreshTimerRef.current);
        bgRefreshTimerRef.current = null;
      }
    };
  }, []);

  // Admin-scoped Supabase Realtime subscription & immediate sync on entering Admin View
  useEffect(() => {
    if (!isAdminView) return undefined;

    refreshAllData();

    let realtimeChannel = null;
    try {
      realtimeChannel = supabase
        .channel('rma_realtime_stream')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rma_reports' }, (payload) => {
          // Patch React state in-place from the Realtime payload (0 KB extra Egress instead of re-fetching all 200 rows)
          if (payload?.eventType === 'INSERT' && payload.new) {
            const rep = payload.new;
            if (rep.status !== 'deleted') {
              setRecentReportsList((prev) => {
                const exists = prev.some((r) => String(r.id) === String(rep.id));
                return exists ? prev.map((r) => (String(r.id) === String(rep.id) ? { ...r, ...rep } : r)) : [rep, ...prev];
              });
            }
            addNotification({
              type: 'rma',
              title: `New Return Filed: ${rep.rma_number || 'RMA Report'}`,
              message: `${rep.name || rep.barcode || 'Item'} (${rep.quantity || 1} units) - ${rep.reason || 'Return filed'}`,
              subtext: rep.reporter_name ? `Reported by ${rep.reporter_name}` : 'Intake Portal'
            });
          } else if (payload?.eventType === 'UPDATE' && payload.new) {
            const rep = payload.new;
            setRecentReportsList((prev) => {
              if (rep.status === 'deleted') {
                return prev.filter((r) => String(r.id) !== String(rep.id));
              }
              const exists = prev.some((r) => String(r.id) === String(rep.id));
              return exists ? prev.map((r) => (String(r.id) === String(rep.id) ? { ...r, ...rep } : r)) : [rep, ...prev];
            });
            const res = rep.ai_document_metadata?.workflow_resolution;
            const reorderMeta = rep.ai_document_metadata?.reorder;
            let statusTitle = `RMA Updated: ${rep.rma_number}`;
            let statusMsg = `${rep.name || 'Item'} - Status: ${rep.status}`;
            if (reorderMeta?.status === 'reordered' && !res) {
              statusTitle = `🔄 Reordered: ${rep.rma_number}`;
              statusMsg = `${reorderMeta.po_number ? `PO #${reorderMeta.po_number} recorded. ` : ''}4-Choice Outcome remains independent.`;
            } else if (res === 'restocked') {
              statusTitle = `📦 Stocked in WMS: ${rep.rma_number}`;
              statusMsg = `${rep.name || 'Item'} restocked to inventory.`;
            } else if (res === 'reordered') {
              statusTitle = `🔄 Reordered: ${rep.rma_number}`;
              statusMsg = `Replacement order placed with supplier.`;
            } else if (res === 'scrapped_no_reorder') {
              statusTitle = `🚫 Written Off: ${rep.rma_number}`;
              statusMsg = `Item scrapped without re-ordering.`;
            }
            addNotification({
              type: 'rma',
              title: statusTitle,
              message: statusMsg,
              subtext: rep.supplier_name || 'System Update'
            });
          } else if (payload?.eventType === 'DELETE' && payload.old?.id) {
            setRecentReportsList((prev) => prev.filter((r) => String(r.id) !== String(payload.old.id)));
          } else {
            scheduleBackgroundRefresh();
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
          catalogService._savedProductsCache = null;
          catalogService._savedProductsCacheAt = 0;
          scheduleBackgroundRefresh();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_users' }, () => {
          scheduleBackgroundRefresh();
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            realtimeConnectedRef.current = true;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            realtimeConnectedRef.current = false;
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              console.warn('[Realtime] WebSocket connection unavailable on this device/network. Operating smoothly on HTTP/REST polling fallback.');
            }
          }
        });
    } catch (wsErr) {
      console.warn('[Realtime] Subscription skipped (WebSocket unavailable):', wsErr?.message || wsErr);
    }

    return () => {
      realtimeConnectedRef.current = false;
      if (realtimeChannel) {
        try {
          supabase.removeChannel(realtimeChannel);
        } catch (e) { }
      }
    };
  }, [isAdminView]);

  // Trigger immediate barcode lookup (e.g. Retry Lookup button, scanner Enter, or camera scan)
  const triggerImmediateBarcodeLookup = () => {
    const clean = barcodeInput.trim();
    if (!clean || isUnlabeledItem || isUnlabeledBarcode(clean)) return;
    instantBarcodeLookupRef.current = true;
    setBarcodeLookupRetryTick((n) => n + 1);
  };

  // Check barcode whenever scanned or user stops typing to show recognized catalog description, SKU, unit & pack size
  useEffect(() => {
    const clean = barcodeInput.trim();
    const isSynthetic = Boolean(isUnlabeledItem || isUnlabeledBarcode(clean) || /^(RMA-|MANIFEST)/i.test(clean));
    if (!clean || isSynthetic) {
      instantBarcodeLookupRef.current = false;
      setDetectedProduct(null);
      setBarcodeLookupStatus('idle');
      setBarcodeLookupError(null);
      setPreviousPendingSuggestion(null);
      if (!clean) {
        setCustomItemName('');
        lastAutoItemNameRef.current = '';
      }
      setItemSupplierName((prev) => (prev === lastAutoSupplierRef.current ? '' : prev));
      lastAutoSupplierRef.current = '';
      setIsCheckingBarcode(false);
      return;
    }

    let isCurrent = true;
    const controller = new AbortController();
    const delayMs = instantBarcodeLookupRef.current ? 0 : 200;
    instantBarcodeLookupRef.current = false;

    setIsCheckingBarcode(true);
    setBarcodeLookupStatus('checking');
    setBarcodeLookupError(null);
    setPreviousPendingSuggestion(null);

    const timer = setTimeout(async () => {
      try {
        const result = await catalogService.lookupProduct(clean, { signal: controller.signal });
        if (!isCurrent || controller.signal.aborted) return;

        if (result.status === 'found' && result.product) {
          const found = result.product;
          setDetectedProduct(found);
          setBarcodeLookupStatus('found');
          setBarcodeLookupError(null);
          setPreviousPendingSuggestion(null);
          if (found.name) {
            setCustomItemName(found.name);
            lastAutoItemNameRef.current = found.name;
          }
          if (found.unit_name || found.unitName) {
            const u = String(found.unit_name || found.unitName).toLowerCase();
            setUnitName(u.includes('case') ? 'case' : 'pc');
          }
          const foundPcs = Number(found.pieces_per_case || found.piecesPerCase || 0);
          setPiecesPerCaseInput(foundPcs > 0 ? String(foundPcs) : '');
          // Supplier RTV mode intentionally defaults supplier_name to "Pending Assignment"
          // rather than auto-filling from catalog/erply_products lookups.
          if (isSupplierRtvPortal) {
            setItemSupplierName((prev) => (prev === lastAutoSupplierRef.current ? '' : prev));
            lastAutoSupplierRef.current = '';
          }
        } else if (result.status === 'not_found') {
          setDetectedProduct(null);
          setBarcodeLookupStatus('not_found');
          setBarcodeLookupError(null);
          const prevSuggestion = result.previousPendingReport?.name ? result.previousPendingReport : null;
          setPreviousPendingSuggestion(prevSuggestion);
          if (prevSuggestion?.name) {
            setCustomItemName(prevSuggestion.name);
            lastAutoItemNameRef.current = prevSuggestion.name;
            if (prevSuggestion.unit_name) {
              const u = String(prevSuggestion.unit_name).toLowerCase();
              setUnitName(u.includes('case') ? 'case' : 'pc');
            }
          } else {
            setCustomItemName((prev) => (prev === lastAutoItemNameRef.current ? '' : prev));
            lastAutoItemNameRef.current = '';
          }
          setPiecesPerCaseInput('');
        } else {
          setDetectedProduct(null);
          setBarcodeLookupStatus('error');
          setPreviousPendingSuggestion(null);
          setBarcodeLookupError(result.error || 'Could not reach the product catalog right now.');
        }
      } catch (e) {
        if (!isCurrent || controller.signal.aborted || e?.name === 'AbortError') return;
        setDetectedProduct(null);
        setBarcodeLookupStatus('error');
        setBarcodeLookupError(e?.message || 'Could not reach the product catalog right now.');
      } finally {
        if (isCurrent && !controller.signal.aborted) {
          setIsCheckingBarcode(false);
        }
      }
    }, delayMs);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [barcodeInput, barcodeLookupRetryTick, isUnlabeledItem]);

  // Accurate GPS Location capture (Filters out desktop IP geolocation with > 150m inaccuracies)
  const captureAccurateGps = () => {
    const emptyGeo = {
      loading: false,
      latitude: null,
      longitude: null,
      accuracy: null,
      isAccurate: false,
      address: '',
      addressParts: null,
      addressLines: []
    };
    if (!navigator.geolocation) {
      setGpsLocation(emptyGeo);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const acc = pos.coords.accuracy;
        // Real hardware GPS is usually within 10-100 meters
        if (acc <= 150) {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          setGpsLocation({
            loading: false,
            latitude: lat,
            longitude: lon,
            accuracy: Math.round(acc),
            isAccurate: true,
            address: '',
            addressParts: null,
            addressLines: []
          });

          // Resolve exact street/barangay/city/ZIP non-blocking via server Nominatim proxy
          fetch(`/api/v1/products/lookup?action=reverse-geocode&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((geoData) => {
              if (geoData?.formatted) {
                setGpsLocation((prev) => ({
                  ...prev,
                  address: geoData.formatted,
                  addressParts: {
                    street: geoData.street || '',
                    barangay: geoData.barangay || '',
                    city: geoData.city || '',
                    region: geoData.region || '',
                    zip: geoData.zip || '',
                    formatted: geoData.formatted
                  },
                  addressLines: Array.isArray(geoData.lines) ? geoData.lines : [geoData.formatted]
                }));
              }
            })
            .catch(() => { });
        } else {
          // Desktop Wi-Fi IP geolocation is too inaccurate -> DO NOT RECORD FALSE DATA
          setGpsLocation({ ...emptyGeo, accuracy: acc });
        }
      },
      () => {
        setGpsLocation(emptyGeo);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  };

  const checkApiConnections = async () => {
    try {
      const supaRes = await catalogService.testSupabase();
      if (supaRes) {
        setSupaStatus({ checking: false, connected: supaRes.connected, rowsFound: supaRes.rowsFound });
      }
    } catch (e) { }
  };

  const syncCurrentUserFromStaffList = React.useCallback((staff) => {
    if (!Array.isArray(staff) || staff.length === 0) return;
    const activeSessionUser = authService.getCurrentUser();
    const targetEmail = String(activeSessionUser?.email || '').toLowerCase().trim();
    if (!targetEmail) return;
    const matched = staff.find(e => String(e?.email || '').toLowerCase().trim() === targetEmail);
    if (!matched) return;
    if (matched.is_active === false) {
      authService.logout();
      setCurrentUser(null);
      showToast('Your account was marked inactive. You have been signed out.', 'error');
      return;
    }
    const nextRole = matched.role || activeSessionUser.role;
    const nextName = matched.name || activeSessionUser.name;
    const nextDept = matched.department || activeSessionUser.department;
    if (
      nextRole !== activeSessionUser.role ||
      nextName !== activeSessionUser.name ||
      nextDept !== activeSessionUser.department
    ) {
      const updatedUser = {
        ...activeSessionUser,
        name: nextName,
        role: nextRole,
        department: nextDept
      };
      try {
        localStorage.setItem('rma_portal_admin_session', JSON.stringify(updatedUser));
      } catch { }
      setCurrentUser(updatedUser);
    }
  }, []);

  const loadScopedReportsOnDemand = React.useCallback(async (scope, { limit = 200, force = false } = {}) => {
    if (!isAdminViewRef.current) return [];
    if (!force && loadedReportScopesRef.current[scope]) return [];
    if (scopeFetchInFlightRef.current[scope]) return scopeFetchInFlightRef.current[scope];

    const task = (async () => {
      try {
        const rows = await catalogService.getRecentReports({ scope, limit });
        const safeRows = Array.isArray(rows) ? rows : [];
        loadedReportScopesRef.current = { ...loadedReportScopesRef.current, [scope]: true };
        setLoadedReportScopes((prev) => (prev[scope] ? prev : { ...prev, [scope]: true }));
        setRecentReportsList((prev) => mergeScopedReports(prev, safeRows, scope));

        if (scope === 'archive_trash' && safeRows.length > 0) {
          const nowMs = Date.now();
          if (nowMs - lastAutoPurgeRef.current > 60_000) {
            lastAutoPurgeRef.current = nowMs;
            catalogService.autoPurgeExpiredTrash(safeRows).catch(() => { });
          }
        }
        return safeRows;
      } catch (e) {
        console.warn(`Scoped report load (${scope}) notice:`, e?.message || e);
        return [];
      } finally {
        delete scopeFetchInFlightRef.current[scope];
      }
    })();

    scopeFetchInFlightRef.current[scope] = task;
    return task;
  }, []);

  // Lazy-load Archive & Trash rows only when the Archive & Trash tab is opened (zero egress on routine Live loads)
  useEffect(() => {
    if (!isAdminView) return;
    if (adminActiveTab === 'archive_trash' && !loadedReportScopesRef.current.archive_trash) {
      loadScopedReportsOnDemand('archive_trash', { limit: 200 });
    }
  }, [isAdminView, adminActiveTab, loadScopedReportsOnDemand]);

  // Lazy-load Test Mode Sandbox rows only when Test Mode is enabled or Sandbox tab is opened
  useEffect(() => {
    if (!isAdminView) return;
    if ((isTestMode || adminActiveTab === 'sandbox') && !loadedReportScopesRef.current.test_active) {
      loadScopedReportsOnDemand('test_active', { limit: 200 });
    }
  }, [isAdminView, isTestMode, adminActiveTab, loadScopedReportsOnDemand]);

  const executeRefreshBatch = async () => {
    const batchEpoch = mutationEpochRef.current;
    lastRefreshAtRef.current = Date.now();
    let sawStaleMutation = false;

    // Public Intake view uses targeted `/api/v1/products/lookup?barcode=...` & search;
    // do NOT download the full products catalog (up to 2,500 rows) or Admin datasets on public page loads.
    if (!isAdminViewRef.current) {
      return;
    }

    const activeTabNow = adminActiveTabRef.current;
    const shouldFetchTestScope = Boolean(isTestModeRef.current || activeTabNow === 'sandbox');
    const shouldFetchArchiveScope = Boolean(activeTabNow === 'archive_trash');
    const isSuperAdminNow = currentUserRef.current?.role === 'super_admin';

    // Fetch primary datasets once and share them in-memory to eliminate duplicate full-table scans.
    // Live Active, Test Mode Sandbox, and Archive/Trash are strictly scoped in Postgres so newly created
    // Test Mode or Archived/Trashed rows can NEVER evict Live Supplier RTVs from the active window.
    let fetchedLiveReports = [];
    let fetchedTestReports = [];
    let fetchedLiveTotalCount = null;
    let fetchedArchiveTrashCount = null;
    let fetchedSandboxCount = null;
    let fetchedProducts = [];

    const firstWaveTasks = [
      catalogService.getRecentReports({ scope: 'live_active', limit: 500, withCount: true }).then((result) => {
        const rows = Array.isArray(result?.rows) ? result.rows : [];
        fetchedLiveReports = rows;
        fetchedLiveTotalCount = typeof result?.totalCount === 'number' ? result.totalCount : null;
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        loadedReportScopesRef.current = { ...loadedReportScopesRef.current, live_active: true };
        setLoadedReportScopes((prev) => (prev.live_active ? prev : { ...prev, live_active: true }));
        setRecentReportsList((prev) => mergeScopedReports(prev, rows, 'live_active'));
      }),
      catalogService.getReportBucketCount('archive_trash').then((cnt) => {
        fetchedArchiveTrashCount = cnt;
      }),
      catalogService.getSavedProducts().then(saved => {
        fetchedProducts = saved || [];
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setSavedProductsList(fetchedProducts);
      }),
      authService.getEmployees().then(staff => {
        setStaffList(staff || []);
        syncCurrentUserFromStaffList(staff || []);
      }),
      supplierClaimService.getClaims().then(claims => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setSupplierDebitClaimsList(Array.isArray(claims) ? claims : []);
      }).catch(() => { })
    ];

    if (isSuperAdminNow) {
      firstWaveTasks.push(
        catalogService.getReportBucketCount('test_active').then((cnt) => {
          fetchedSandboxCount = cnt;
        })
      );
    }

    if (shouldFetchTestScope) {
      firstWaveTasks.push(
        catalogService.getRecentReports({ scope: 'test_active', limit: 200 }).then((rows) => {
          fetchedTestReports = Array.isArray(rows) ? rows : [];
          if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
          loadedReportScopesRef.current = { ...loadedReportScopesRef.current, test_active: true };
          setLoadedReportScopes((prev) => (prev.test_active ? prev : { ...prev, test_active: true }));
          setRecentReportsList((prev) => mergeScopedReports(prev, fetchedTestReports, 'test_active'));
        })
      );
    }

    if (shouldFetchArchiveScope) {
      firstWaveTasks.push(
        catalogService.getRecentReports({ scope: 'archive_trash', limit: 200 }).then((rows) => {
          const safeRows = Array.isArray(rows) ? rows : [];
          if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
          loadedReportScopesRef.current = { ...loadedReportScopesRef.current, archive_trash: true };
          setLoadedReportScopes((prev) => (prev.archive_trash ? prev : { ...prev, archive_trash: true }));
          setRecentReportsList((prev) => mergeScopedReports(prev, safeRows, 'archive_trash'));
          if (safeRows.length > 0) {
            const nowMs = Date.now();
            if (nowMs - lastAutoPurgeRef.current > 60_000) {
              lastAutoPurgeRef.current = nowMs;
              catalogService.autoPurgeExpiredTrash(safeRows).catch(() => { });
            }
          }
        })
      );
    }

    await Promise.allSettled(firstWaveTasks);

    // Only if active live rows ever exceed the 500-row loaded window, run 2 zero-byte HEAD count queries
    // so the Customer Inbound and Supplier RTVs KPI cards remain exact at any scale.
    let liveSupplierRtvExact = null;
    let liveCustomerInboundExact = null;
    if (fetchedLiveTotalCount !== null && fetchedLiveTotalCount > fetchedLiveReports.length) {
      const [supCnt, custCnt] = await Promise.all([
        catalogService.getReportBucketCount('live_active', { rmaType: 'supplier_outbound' }),
        catalogService.getReportBucketCount('live_active', { rmaType: 'customer_inbound' })
      ]);
      liveSupplierRtvExact = supCnt;
      liveCustomerInboundExact = custCnt;
    }

    if (mutationEpochRef.current === batchEpoch) {
      setReportBucketCounts((prev) => ({
        liveActiveTotal: fetchedLiveTotalCount,
        liveSupplierRtv: liveSupplierRtvExact,
        liveCustomerInbound: liveCustomerInboundExact,
        archiveTrash: fetchedArchiveTrashCount !== null ? fetchedArchiveTrashCount : prev.archiveTrash,
        sandbox: isSuperAdminNow
          ? (fetchedSandboxCount !== null ? fetchedSandboxCount : prev.sandbox)
          : prev.sandbox
      }));
    }

    const fetchedReports = shouldFetchTestScope
      ? [...fetchedLiveReports, ...fetchedTestReports]
      : fetchedLiveReports;

    // Second wave: reuse fetchedReports & fetchedProducts in-memory (zero extra rma_reports/products scans)
    // and reuse cached voided claim numbers populated by supplierClaimService.getClaims() above.
    await Promise.allSettled([
      catalogService.getPendingBarcodes({ reports: fetchedReports, products: fetchedProducts }).then(pending => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setPendingBarcodesList(pending || []);
      }),
      creditMemoService.getCreditMemos({ reports: fetchedReports }).then(memos => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setCreditMemosList(memos || []);
      }),
      supplierClaimService.getVoidedClaimNumbers().then(voided => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setVoidedDebitClaimNumbers(Array.isArray(voided) ? voided : []);
      }).catch(() => { })
    ]);

    if (sawStaleMutation) {
      refreshQueuedRef.current = true;
    }
  };

  // Coalesce concurrent refreshes so at most one Supabase sync batch runs at a time.
  const refreshAllData = async () => {
    if (bgRefreshTimerRef.current) {
      clearTimeout(bgRefreshTimerRef.current);
      bgRefreshTimerRef.current = null;
    }
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }
    const runLoop = async () => {
      try {
        do {
          refreshQueuedRef.current = false;
          await executeRefreshBatch();
        } while (refreshQueuedRef.current);
      } catch (e) {
        console.warn('Sync notice:', e);
      } finally {
        refreshInFlightRef.current = null;
      }
    };
    const promise = runLoop();
    refreshInFlightRef.current = promise;
    return promise;
  };

  // Debounce passive background notifications (Realtime, EventBus, focus) into one sync.
  const scheduleBackgroundRefresh = () => {
    if (bgRefreshTimerRef.current) {
      clearTimeout(bgRefreshTimerRef.current);
    }
    bgRefreshTimerRef.current = setTimeout(() => {
      bgRefreshTimerRef.current = null;
      refreshAllData();
    }, 1200);
  };

  const fetchReports = refreshAllData;

  const toastTimerRef = useRef(null);

  const showToast = (text, type = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage({ text, type });
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
    }, 5000);
  };

  useEffect(() => {
    const onGlobalToast = (e) => {
      const detail = e?.detail;
      if (detail?.text) {
        showToast(detail.text, detail.type || 'info');
      }
    };
    window.addEventListener('rma-toast', onGlobalToast);
    return () => {
      window.removeEventListener('rma-toast', onGlobalToast);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const appendStampedItemPhotos = (incomingFiles) => {
    const files = Array.from(incomingFiles || []).filter(Boolean);
    if (!files.length) return;

    // Enforce Max 10 photos for Damaged Product
    const availableSlots = 10 - photoFiles.length;
    if (availableSlots <= 0) {
      showToast('Maximum of 10 damaged item photos allowed.', 'warning');
      return;
    }

    const filesToProcess = files.slice(0, availableSlots);
    if (files.length > availableSlots) {
      showToast(`Added ${availableSlots} photo(s). Maximum 10 photos allowed.`, 'info');
    }

    // Optimistic instant local previews — never block the UI while watermarking
    const batchEntries = filesToProcess.map((file, idx) => {
      const alreadyStamped = isFileWatermarked(file);
      return {
        id: `pub-item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        status: alreadyStamped ? 'ready' : 'stamping'
      };
    });

    setPhotoFiles(prev => [...prev, ...batchEntries].slice(0, 10));

    const fallbackCoords = getGpsCoordinatesText(gpsLocation);
    const stampOpts = {
      addressText: gpsLocation?.address || (fallbackCoords ? `Coords: ${fallbackCoords}` : ''),
      addressLines: gpsLocation?.addressLines || [],
      tagText: currentUser?.name || reporterName.trim() || gateSession?.profileName || 'Reporter'
    };

    // Stamp any un-watermarked gallery files asynchronously in background
    batchEntries.forEach((entry) => {
      if (entry.status === 'ready') return;
      stampWatermarkOnImage(entry.file, stampOpts)
        .then((stampedFile) => {
          const nextFile = stampedFile || entry.file;
          const nextPreviewUrl = nextFile !== entry.file ? URL.createObjectURL(nextFile) : entry.previewUrl;
          setPhotoFiles(prev => prev.map(p => {
            if (p.id !== entry.id) return p;
            if (nextPreviewUrl !== p.previewUrl && p.previewUrl) {
              try { URL.revokeObjectURL(p.previewUrl); } catch {}
            }
            return { ...p, file: nextFile, previewUrl: nextPreviewUrl, status: 'ready' };
          }));
        })
        .catch(() => {
          setPhotoFiles(prev => prev.map(p => (p.id === entry.id ? { ...p, status: 'ready' } : p)));
        });
    });
  };

  // Add photos selected by user - stamps Manila time/address watermark asynchronously & keeps local until submit
  const handlePhotoSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (e.target) e.target.value = ''; // Reset input value so subsequent snaps fire onChange reliably
    appendStampedItemPhotos(files);
  };

  const removePhoto = (index) => {
    setPhotoFiles(prev => {
      const updated = [...prev];
      if (updated[index]?.previewUrl) {
        URL.revokeObjectURL(updated[index].previewUrl);
      }
      updated.splice(index, 1);
      return updated;
    });
  };

  // Cancel long-running Gemini Flash Paperwork Inspection
  const cancelPaperworkInspection = () => {
    if (paperworkAbortControllerRef.current) {
      paperworkAbortControllerRef.current.abort();
      paperworkAbortControllerRef.current = null;
    }
    setIsInspectingPaperwork(false);
    setPaperworkInspectionProgress(null);
    showToast('Inspection cancelled. You can select another photo.', 'info');
  };

  // Official Logistics Paperwork (DR / Invoice / PO) Photo Handler with Gemini Flash AI OCR (Multi-photo up to 3)
  const processPaperworkFiles = async (incomingFiles) => {
    const files = Array.from(incomingFiles || []).filter(Boolean);
    if (!files.length) return;

    // Enforce Max 3 photos for Official Paperwork
    const availableSlots = 3 - paperworkPhotos.length;
    if (availableSlots <= 0) {
      showToast('Maximum of 3 official paperwork photos allowed.', 'warning');
      return;
    }

    const fallbackPaperworkCoords = getGpsCoordinatesText(gpsLocation);
    const filesToProcess = await stampWatermarkOnFilesConcurrent(files.slice(0, availableSlots), {
      addressText: gpsLocation?.address || (fallbackPaperworkCoords ? `Coords: ${fallbackPaperworkCoords}` : ''),
      addressLines: gpsLocation?.addressLines || [],
      tagText: currentUser?.name || reporterName.trim() || gateSession?.profileName || 'Reporter'
    });
    if (files.length > availableSlots) {
      showToast(`Processing ${availableSlots} photo(s). Maximum 3 paperwork photos allowed.`, 'info');
    }

    setPaperworkError(null);
    setIsInspectingPaperwork(true);
    setPaperworkInspectionProgress({ current: 1, total: filesToProcess.length });

    const abortController = new AbortController();
    paperworkAbortControllerRef.current = abortController;

    try {
      const validNewPhotos = [];
      let latestValidResult = null;

      for (let i = 0; i < filesToProcess.length; i++) {
        if (abortController.signal.aborted) break;

        const file = filesToProcess[i];
        setPaperworkInspectionProgress({ current: i + 1, total: filesToProcess.length });

        // 1. Inspect paperwork with Gemini Flash via /api/v1/ai/inspect-paperwork
        const inspectionResult = await catalogService.inspectPaperwork(file, abortController.signal);

        if (abortController.signal.aborted) break;

        // 2. Strict Rejection Check
        if (!inspectionResult || !inspectionResult.is_valid_document) {
          setPaperworkShake(true);
          setTimeout(() => setPaperworkShake(false), 900);
          const reason = inspectionResult?.rejection_reason || 'Photo does not appear to be an authentic wholesale Sales Invoice, DR, or PO.';
          setPaperworkError(reason);
          showToast(`Invalid document photo: ${reason}`, 'warning');
          continue; // Strictly block and do NOT add invalid photo!
        }

        latestValidResult = inspectionResult;
        validNewPhotos.push({
          file,
          previewUrl: URL.createObjectURL(file),
          metadata: inspectionResult
        });
      }

      if (abortController.signal.aborted) return;

      if (validNewPhotos.length > 0) {
        setPaperworkPhotos(prev => [...prev, ...validNewPhotos]);
        setPaperworkMetadata(latestValidResult);

        // 3. Accepted Document: Auto-populate separate SI#, DR#, PO# and Store Branch fields!
        if (latestValidResult.si_number) setSiNumber(latestValidResult.si_number);
        if (latestValidResult.dr_number) setDrNumber(latestValidResult.dr_number);
        if (latestValidResult.po_number) setPoNumber(latestValidResult.po_number);
        if (latestValidResult.invoice_dr_number) setInvoiceDrNumber(latestValidResult.invoice_dr_number);
        if (latestValidResult.store_branch && !isSupplierRtvPortal) setStoreBranch(latestValidResult.store_branch);

        const detectedNum = latestValidResult.si_number || latestValidResult.dr_number || latestValidResult.po_number || latestValidResult.invoice_dr_number || 'Detected';
        showToast(`✓ Verified ${latestValidResult.document_type || 'Paperwork'} (${detectedNum})`, 'success');
      }
    } catch (err) {
      if (err.name === 'AbortError' || abortController.signal.aborted) {
        console.log('Paperwork inspection cancelled by user.');
        return;
      }
      console.error('Paperwork inspection error:', err);
      setPaperworkShake(true);
      setTimeout(() => setPaperworkShake(false), 900);
      setPaperworkError('Could not verify paperwork photo. Please ensure document numbers are clear.');
      showToast('Paperwork inspection failed. Please ensure the document is flat and readable.', 'warning');
    } finally {
      setIsInspectingPaperwork(false);
      setPaperworkInspectionProgress(null);
      paperworkAbortControllerRef.current = null;
    }
  };

  const handlePaperworkSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (e.target) e.target.value = '';
    await processPaperworkFiles(files);
  };

  const removePaperworkPhoto = (index) => {
    setPaperworkPhotos(prev => {
      const updated = [...prev];
      if (updated[index]?.previewUrl) {
        URL.revokeObjectURL(updated[index].previewUrl);
      }
      updated.splice(index, 1);
      if (updated.length === 0) {
        setPaperworkMetadata(null);
        setPaperworkError(null);
      }
      return updated;
    });
  };

  const handleEnableUnlabeledItem = () => {
    const tag = generateUnlabeledBarcode();
    setBarcodeInput(tag);
    setIsUnlabeledItem(true);
    if (!customItemName) {
      setCustomItemName('Unlabeled Item');
    }
    showToast(`Unlabeled tag ${tag} assigned. Please attach a clear photo and item description.`, 'info');
  };

  const handleCancelUnlabeledItem = () => {
    setBarcodeInput('');
    setIsUnlabeledItem(false);
    setCustomItemName('');
  };

  const handleSubmitReport = async (e) => {
    e.preventDefault();

    // 0. Gatekeeper Check: Block return unless user is an authenticated Super Admin OR has a verified Invite Token session
    if (!isAdminView && currentUser?.role !== 'super_admin') {
      if (!gateSession || !gateSession.token) {
        showToast('Access restricted. Only authorized invite links or Super Admins can submit from the public portal.', 'error');
        return;
      }
      const check = await inviteService.validateInviteToken(gateSession.token);
      if (!check.valid) {
        try {
          localStorage.removeItem('rma_portal_gate_session');
        } catch { }
        setGateSession(null);
        showToast(
          check.error === 'REVOKED'
            ? 'Submission blocked: Your return authorization has been revoked by Pingcon Operations.'
            : check.error === 'EXPIRED'
              ? 'Submission blocked: Your return authorization link has expired.'
              : 'Submission blocked: Your return authorization link is invalid or deleted.',
          'error'
        );
        return;
      }
    }

    // 1. Strictly single-item return validation (1 item = 1 unique RMA # & QR)
    const activeBarcode = barcodeInput.trim();
    if (!activeBarcode) {
      showToast('Please scan or enter a product barcode / SKU before submitting.', 'warning');
      return;
    }
    if (photoFiles.length === 0) {
      showToast('Photo of damaged product is required before submitting return report.', 'warning');
      return;
    }
    const activeIsNoBarcode = Boolean(isUnlabeledItem || isUnlabeledBarcode(activeBarcode));
    if (isSupplierRtvPortal && !activeIsNoBarcode && !expiryDate) {
      showToast('Product expiration date is required for Supplier RTV reports before submitting.', 'warning');
      return;
    }

    const effectiveItemName = customItemName.trim() || detectedProduct?.name || `Unidentified Item (${activeBarcode})`;
    const submitQty = Math.max(1, parseInt(quantity, 10) || 1);
    const finalUnit = unitName || detectedProduct?.unit_name || 'pc';
    const activeParsedPcs = parseInt(piecesPerCaseInput, 10);
    if (finalUnit === 'case' && (!Number.isFinite(activeParsedPcs) || activeParsedPcs < 1)) {
      showToast('Please count and enter the exact number of pieces per case (minimum 1 pc/case) before submitting.', 'warning');
      return;
    }
    const activeResolvedPiecesPerCase = finalUnit === 'case'
      ? activeParsedPcs
      : (Number(detectedProduct?.pieces_per_case || detectedProduct?.piecesPerCase || 0) || null);

    const cleanActiveSku = (detectedProduct?.code && detectedProduct.code !== activeBarcode)
      ? detectedProduct.code
      : ((detectedProduct?.sku && detectedProduct.sku !== activeBarcode) ? detectedProduct.sku : '');

    const cleanSi = siNumber.trim();
    const cleanDr = drNumber.trim();
    const cleanPo = poNumber.trim();
    const effectiveContact = (gateSession?.authorized_email || reporterContact || '').trim();

    if (!reporterName.trim() || !effectiveContact) {
      showToast('Please provide your name and email address.', 'warning');
      return;
    }
    if (!isValidReporterEmail(effectiveContact)) {
      showToast('Please enter a valid email address (phone numbers are not accepted).', 'warning');
      return;
    }

    const inviteEntity = inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch);
    const rawBranchInput = storeBranch.trim();
    const isExplicitNA = /^n\/?a$/i.test(rawBranchInput);
    const cleanBranchInput = (!rawBranchInput || isExplicitNA) ? '' : rawBranchInput;
    const isSuperAdminSupplierOutbound = Boolean(currentUser?.role === 'super_admin' && !gateSession && testModeStreamType === 'supplier_outbound');
    const isSupplierStream = isSupplierRtvPortal || isSuperAdminSupplierOutbound || gateSession?.stream_type === 'supplier_outbound' || (!gateSession?.stream_type && gateSession?.type === 'internal_warehouse');
    const resolvedBranch = isSupplierStream
      ? null
      : (isExplicitNA ? null : (cleanBranchInput || inviteEntity || null));

    const inviteDefaultSup = isSupplierStream ? inviteEntity : '';
    const explicitSup = isSupplierStream && !isPlaceholderSupplier(itemSupplierName) ? itemSupplierName.trim() : '';
    const defaultPortalSup = inviteDefaultSup && !isPlaceholderSupplier(inviteDefaultSup) ? inviteDefaultSup : '';
    // Strict Customer Hub vs. Supplier RTV separation:
    // Customer Hub (customer_inbound) RMAs MUST save with NO supplier_name (null) and ZERO Supplier Directory linkage.
    const resolvedSupplierFromPortal = isSupplierStream
      ? (explicitSup || defaultPortalSup || 'Pending Assignment')
      : null;

    // Persist reporter contact info in localStorage for 1-tap zero-typing returns
    try {
      localStorage.setItem('rma_reporter_name', reporterName.trim());
      localStorage.setItem('rma_reporter_contact', effectiveContact);
    } catch { }

    // 2. Determine RMA Type
    const determinedRmaType = (isSuperAdminSupplierOutbound || gateSession?.stream_type === 'supplier_outbound' || gateSession?.type === 'internal_warehouse')
      ? 'supplier_outbound'
      : 'customer_inbound';

    // 3. Generate unique standalone RMA Number with isolated atomic cross-device sequence (Test Mode vs Live Mode)
    const rmaNumber = await catalogService.generateAtomicRMANumber(recentReportsList, effectiveIsTestMode);
    const unitPrice = Number(detectedProduct?.price || 0);
    const unitPriceVat = Number(detectedProduct?.price_with_vat || detectedProduct?.priceWithVat || unitPrice || 0);
    const cleanExplanation = (explanation || '').trim() || null;

    // 4. Show success screen with full report details for QR sticker generation INSTANTLY
    const optimisticReportPayload = {
      rma_number: rmaNumber,
      rmaNumber: rmaNumber,
      rma_type: determinedRmaType,
      barcode: activeBarcode,
      name: effectiveItemName,
      productName: effectiveItemName,
      code: cleanActiveSku,
      sku: cleanActiveSku,
      quantity: submitQty,
      unit_name: finalUnit,
      unit: finalUnit,
      pieces_per_case: activeResolvedPiecesPerCase,
      price: unitPrice,
      price_with_vat: unitPriceVat,
      total_items: 1,
      total_quantity: submitQty,
      is_parent: false,
      store_branch: resolvedBranch,
      store: resolvedBranch,
      supplier_name: resolvedSupplierFromPortal,
      supplier: resolvedSupplierFromPortal,
      reason: selectedReason,
      explanation: cleanExplanation,
      disposition: 'Pending',
      status: 'pending',
      reporter_name: reporterName || 'Staff',
      reporter_contact: effectiveContact,
      si_number: cleanSi || null,
      dr_number: cleanDr || null,
      po_number: cleanPo || null,
      invoice_dr_number: cleanDr || null,
      items: [],
      expiry_date: expiryDate || null,
      batch_lot_number: batchLotNumber ? batchLotNumber.trim() : null,
      ai_document_metadata: {
        ...(paperworkMetadata || {}),
        ...(activeIsNoBarcode ? { is_unlabeled: true, provisional_barcode: activeBarcode } : {}),
        ...(effectiveIsTestMode ? { is_test: true, test_mode: true } : {})
      },
      is_test: effectiveIsTestMode,
      notes: effectiveIsTestMode ? '[TEST_MODE] Sandbox Return' : null,
      photoCount: photoFiles.length,
      paperworkCount: paperworkPhotos.length,
      hasGps: gpsLocation.isAccurate,
      created_at: new Date().toISOString()
    };

    setSubmitSuccessReport(optimisticReportPayload);
    recordSessionSubmittedQr(optimisticReportPayload);
    setRecentReportsList(prev => [optimisticReportPayload, ...prev.filter(r => r.rma_number !== rmaNumber)]);

    // 5. Reset item-specific fields immediately (Reporter Name & Contact remain auto-saved for fast next item!)
    const capturedPhotoFiles = [...photoFiles];
    const capturedDetectedProduct = detectedProduct || null;
    const capturedExpiryDate = expiryDate || null;
    const capturedPaperworkPhotos = [...paperworkPhotos];
    const capturedSiNumber = cleanSi || null;
    const capturedDrNumber = cleanDr || null;
    const capturedPoNumber = cleanPo || null;
    const capturedInvoiceDrNumber = cleanDr || null;
    const capturedStoreBranch = resolvedBranch;
    const capturedBatchLotNumber = batchLotNumber ? batchLotNumber.trim() : null;
    const capturedPaperworkMetadata = paperworkMetadata;
    const capturedReporterName = reporterName;
    const capturedReporterContact = effectiveContact;
    const capturedGps = gpsLocation.isAccurate ? gpsLocation : null;
    const capturedReason = selectedReason;

    const capturedUserOverrodeProductName = Boolean(
      detectedProduct &&
      customItemName.trim() &&
      customItemName.trim() !== String(detectedProduct.name || '').trim()
    );
    setBarcodeInput('');
    setCustomItemName('');
    lastAutoItemNameRef.current = '';
    setItemSupplierName('');
    lastAutoSupplierRef.current = '';
    setDetectedProduct(null);
    setBarcodeLookupStatus('idle');
    setBarcodeLookupError(null);
    setQuantity(1);
    setUnitName('pc');
    setPiecesPerCaseInput('');
    setSelectedReason(DEFECT_REASONS[0]);
    setExplanation('');
    setPhotoFiles([]);
    setPaperworkPhotos([]);
    setPaperworkMetadata(null);
    setSiNumber('');
    setDrNumber('');
    setPoNumber('');
    setInvoiceDrNumber('');
    setCustomStoreBranch('');
    setExpiryDate('');
    setBatchLotNumber('');
    setIsUnlabeledItem(false);
    setPaperworkError(null);
    setCustomerHubResetTick(t => t + 1);
    setIsSubmitting(false);

    // 6. Background execution: Persist core RMA row to Supabase FIRST (instant reliability),
    // then upload photos to Google Drive and attach URLs asynchronously.
    // 3-Case Supplier Rule:
    //  1) Blank / Pending Assignment -> strictly Pending Assignment, NO external supplier email.
    //  2) Explicit Supplier RTV name WITH saved Supplier Directory entry -> saved & directory TO/CC attached.
    //  3) Explicit Supplier RTV name NOT yet in Supplier Directory -> saved as that name, internal-only until email added.
    const matchedPortalSupplierDir = (isSupplierStream && !isPlaceholderSupplier(resolvedSupplierFromPortal))
      ? supplierDirectoryService.findBySupplierName(resolvedSupplierFromPortal, { isTestMode: effectiveIsTestMode })
      : null;
    const talliedSupplierEmailTo = isSupplierStream ? (matchedPortalSupplierDir?.email_to || '') : '';
    const talliedSupplierEmailCc = isSupplierStream ? (matchedPortalSupplierDir?.email_cc || '') : '';

    const hasPendingMediaUploads = capturedPhotoFiles.length > 0 || capturedPaperworkPhotos.length > 0;
    const coreSubmitPayload = {
      rmaNumber,
      barcode: activeBarcode,
      code: cleanActiveSku || null,
      sku: cleanActiveSku || null,
      name: effectiveItemName,
      productName: effectiveItemName,
      userOverrodeProductName: capturedUserOverrodeProductName,
      rma_type: determinedRmaType,
      product: capturedDetectedProduct,
      quantity: submitQty,
      unit_name: finalUnit,
      pieces_per_case: activeResolvedPiecesPerCase,
      price: unitPrice,
      price_with_vat: unitPriceVat,
      reporterName: capturedReporterName,
      reporterContact: capturedReporterContact,
      reason: capturedReason,
      explanation: cleanExplanation,
      photos: [],
      paperwork_photos: [],
      si_number: capturedSiNumber,
      dr_number: capturedDrNumber,
      po_number: capturedPoNumber,
      invoice_dr_number: capturedInvoiceDrNumber,
      supplier_name: resolvedSupplierFromPortal,
      store_branch: capturedStoreBranch,
      expiry_date: capturedExpiryDate,
      batch_lot_number: capturedBatchLotNumber,
      notes: effectiveIsTestMode ? '[TEST_MODE] Sandbox Return' : null,
      ai_document_metadata: {
        ...(capturedPaperworkMetadata || {}),
        ...(activeIsNoBarcode ? { is_unlabeled: true, provisional_barcode: activeBarcode } : {}),
        ...(effectiveIsTestMode ? { is_test: true, test_mode: true } : {}),
        ...(hasPendingMediaUploads ? { media_upload_pending: true } : {}),
        ...(isSupplierStream && !isPlaceholderSupplier(resolvedSupplierFromPortal) && (talliedSupplierEmailTo || talliedSupplierEmailCc)
          ? {
            follow_up: {
              ...(capturedPaperworkMetadata?.follow_up || {}),
              supplier_name: resolvedSupplierFromPortal,
              supplier_email_to: talliedSupplierEmailTo,
              supplier_email_cc: talliedSupplierEmailCc
            },
            supplier_pickup: {
              ...(capturedPaperworkMetadata?.supplier_pickup || {}),
              supplier_name: resolvedSupplierFromPortal,
              supplier_email_to: talliedSupplierEmailTo,
              supplier_email_cc: talliedSupplierEmailCc
            }
          }
          : {})
      },
      google_drive_folder_url: null,
      google_drive_folder_id: null,
      gps: capturedGps,
      customRecipients: null,
      deferEmail: true
    };

    const pendingMediaBundle = hasPendingMediaUploads
      ? {
        photoFiles: capturedPhotoFiles,
        paperworkPhotos: capturedPaperworkPhotos,
        photoMeta: {
          rmaType: determinedRmaType,
          customerName: determinedRmaType === 'supplier_outbound' ? null : capturedStoreBranch,
          storeBranch: determinedRmaType === 'supplier_outbound' ? null : capturedStoreBranch,
          supplierName: resolvedSupplierFromPortal,
          is_unlabeled: activeIsNoBarcode
        },
        effectiveIsTestMode
      }
      : null;

    setSubmitSyncStatus({
      rmaNumber,
      status: 'saving',
      error: null,
      retryPayload: coreSubmitPayload,
      pendingMedia: pendingMediaBundle
    });

    enqueueBackgroundSyncJob({
      id: `${rmaNumber}_${Date.now()}`,
      rmaNumber,
      itemName: effectiveItemName,
      status: 'queued',
      phase: 'saving',
      hasPhotos: hasPendingMediaUploads,
      dbSaved: false,
      photosSynced: !hasPendingMediaUploads,
      emailSent: false,
      error: null,
      payload: coreSubmitPayload,
      savedReport: null,
      pendingMedia: pendingMediaBundle,
      partialUploadedMedia: null,
      uploadedMedia: null,
      isTestMode: effectiveIsTestMode
    });
  };

  const updateBgSyncJob = (jobId, patch) => {
    mutateBgSyncJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, ...(typeof patch === 'function' ? patch(j) : patch) } : j))
    );
  };

  /**
   * FAST LANE: Persist the core RMA row to Supabase immediately (never blocked behind
   * previous RMAs' slow Google Drive uploads or SMTP emails).
   * Idempotent via catalogService.submitReport (lookup-before-retry + 3x backoff).
   */
  const runFastLaneDbSave = async (jobId) => {
    if (fastLaneInFlightRef.current.has(jobId)) return;
    const job = bgSyncJobsRef.current.find((j) => j.id === jobId);
    if (!job || job.dbSaved) {
      drainBgSyncQueue();
      return;
    }

    fastLaneInFlightRef.current.add(jobId);
    const rmaNumber = job.rmaNumber;
    updateBgSyncJob(jobId, { status: 'syncing', phase: 'saving', error: null });

    try {
      const res = await catalogService.submitReport(job.payload);
      const savedReport = res?.report || job.payload;
      const nextPhase = job.hasPhotos ? 'queued_media' : 'queued_email';
      updateBgSyncJob(jobId, {
        dbSaved: true,
        savedReport,
        status: 'queued',
        phase: nextPhase,
        error: null
      });
      setSubmitSyncStatus((prev) =>
        prev?.rmaNumber === rmaNumber
          ? { rmaNumber, status: 'saved', error: null, retryPayload: null, pendingMedia: null }
          : prev
      );
      if (res?.report) {
        recordSessionSubmittedQr(res.report);
        setRecentReportsList((prev) => [res.report, ...prev.filter((r) => r.rma_number !== rmaNumber)]);
      }
      // Hand off immediately to Slow Lane for photo upload + alert email
      drainBgSyncQueue();
    } catch (err) {
      const errMsg = err?.message || 'Database save failed';
      console.error(`Fast-lane DB save failed for ${rmaNumber}:`, err);
      updateBgSyncJob(jobId, { status: 'failed', phase: 'failed', error: errMsg });
      setSubmitSyncStatus((prev) =>
        prev?.rmaNumber === rmaNumber
          ? { rmaNumber, status: 'failed', error: errMsg, retryPayload: job.payload, pendingMedia: job.pendingMedia }
          : prev
      );
      showToast(`${rmaNumber}: ${errMsg}. Open the sync pill in the bottom-right to Retry.`, 'error');
    } finally {
      fastLaneInFlightRef.current.delete(jobId);
    }
  };

  /**
   * SLOW LANE: Upload remote photos (Google Drive -> Supabase Storage fallback, ZERO base64),
   * confirm DB persistence via syncReportMedia, and send the New RMA Alert email.
   */
  const runSingleBgSyncJob = async (jobId) => {
    let job = bgSyncJobsRef.current.find((j) => j.id === jobId);
    if (!job) return;

    // Ensure Fast Lane has saved the DB row first (in case Retry was triggered on a job without dbSaved)
    if (!job.dbSaved) {
      await runFastLaneDbSave(jobId);
      job = bgSyncJobsRef.current.find((j) => j.id === jobId);
      if (!job || !job.dbSaved) return;
    }

    const rmaNumber = job.rmaNumber;
    bgSyncWorkerStartedAtRef.current = Date.now();
    updateBgSyncJob(jobId, { status: 'syncing', error: null });

    try {
      let savedReport = job.savedReport;

      // Step B: Upload remote photos & verify persistence on rma_reports (skipped if already synced)
      let uploadedMedia = job.uploadedMedia || {
        photos: [],
        paperwork_photos: [],
        google_drive_folder_url: null,
        google_drive_folder_id: null,
        syncedDbReport: null
      };
      if (job.pendingMedia && !job.photosSynced) {
        updateBgSyncJob(jobId, { phase: 'uploading_photos' });
        bgSyncWorkerStartedAtRef.current = Date.now();
        let mediaResult = await uploadAndSyncSubmissionMedia(
          savedReport || job.payload,
          rmaNumber,
          job.pendingMedia,
          {
            skipEmailDispatch: true,
            partialUploadedMedia: job.partialUploadedMedia || null
          }
        );

        // Preserve any partial uploaded URLs so a transient blip on photo #2 never re-uploads photo #1
        if (!mediaResult?.ok && mediaResult?.partialUploadedMedia) {
          updateBgSyncJob(jobId, { partialUploadedMedia: mediaResult.partialUploadedMedia });
        }

        // One outer automatic retry with backoff if media upload/sync failed transiently
        if (!mediaResult?.ok || !mediaResult?.verifiedInDb) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const latestJob = bgSyncJobsRef.current.find((j) => j.id === jobId);
          bgSyncWorkerStartedAtRef.current = Date.now();
          mediaResult = await uploadAndSyncSubmissionMedia(
            savedReport || job.payload,
            rmaNumber,
            job.pendingMedia,
            {
              skipEmailDispatch: true,
              partialUploadedMedia: mediaResult?.partialUploadedMedia || latestJob?.partialUploadedMedia || null
            }
          );
          if (!mediaResult?.ok && mediaResult?.partialUploadedMedia) {
            updateBgSyncJob(jobId, { partialUploadedMedia: mediaResult.partialUploadedMedia });
          }
        }

        if (!mediaResult?.ok || !mediaResult?.verifiedInDb) {
          throw new Error(mediaResult?.error || 'Photo upload or database media sync failed');
        }
        uploadedMedia = mediaResult;
        savedReport = mediaResult.syncedDbReport || savedReport;
        updateBgSyncJob(jobId, {
          photosSynced: true,
          uploadedMedia,
          partialUploadedMedia: null,
          savedReport
        });
      }

      // Step C: Dispatch New RMA Alert email (uses verified remote URLs only; 25s timeout + 3x backoff inside sendRMANotification)
      if (!job.emailSent) {
        updateBgSyncJob(jobId, { phase: 'sending_email' });
        bgSyncWorkerStartedAtRef.current = Date.now();
        const enrichedReportForEmail = {
          ...(uploadedMedia?.syncedDbReport || savedReport || job.payload || {}),
          photos: uploadedMedia?.photos?.length ? uploadedMedia.photos : (savedReport?.photos || []),
          paperwork_photos: uploadedMedia?.paperwork_photos?.length
            ? uploadedMedia.paperwork_photos
            : (savedReport?.paperwork_photos || []),
          ...(uploadedMedia?.google_drive_folder_url ? { google_drive_folder_url: uploadedMedia.google_drive_folder_url } : {}),
          ...(uploadedMedia?.google_drive_folder_id ? { google_drive_folder_id: uploadedMedia.google_drive_folder_id } : {})
        };
        if (savedReport) {
          recordSessionSubmittedQr(enrichedReportForEmail);
          setRecentReportsList((prev) => [enrichedReportForEmail, ...prev.filter((r) => r.rma_number !== rmaNumber)]);
        }

        const emailRes = await notificationService.sendRMANotification(enrichedReportForEmail, Boolean(job.isTestMode), {
          customRecipients: null
        });
        if (!emailRes || emailRes.success === false) {
          const errDetail = emailRes?.error || 'Email service did not confirm delivery';
          throw new Error(`Email failed: ${String(errDetail).slice(0, 140)}`);
        }
        updateBgSyncJob(jobId, { emailSent: true });
        if (enrichedReportForEmail?.rma_type === 'supplier_outbound' && !job.isTestMode) {
          notificationService.requestDailyFollowUpCatchUp({ isTestMode: false }).catch(() => {});
        }
      }

      updateBgSyncJob(jobId, { status: 'done', phase: 'done', error: null });
    } catch (err) {
      const errMsg = err?.message || 'Background sync failed';
      console.error(`Background sync failed for ${rmaNumber}:`, err);
      updateBgSyncJob(jobId, { status: 'failed', phase: 'failed', error: errMsg });
      showToast(`${rmaNumber}: ${errMsg}. Open the sync pill in the bottom-right to Retry.`, 'error');
    }
  };

  const drainBgSyncQueue = async () => {
    // Watchdog guard: if a worker flag were ever stuck beyond 2 minutes without progress, recover cleanly
    if (bgSyncWorkerRunningRef.current) {
      const elapsed = Date.now() - (bgSyncWorkerStartedAtRef.current || 0);
      if (elapsed < 120000) return;
      console.warn('Recovering stalled background sync worker flag after watchdog timeout.');
    }
    bgSyncWorkerRunningRef.current = true;
    bgSyncWorkerStartedAtRef.current = Date.now();
    try {
      while (true) {
        const nextJob = bgSyncJobsRef.current.find((j) => j.status === 'queued' && j.dbSaved);
        if (!nextJob) break;
        await runSingleBgSyncJob(nextJob.id);
      }
    } finally {
      bgSyncWorkerRunningRef.current = false;
      bgSyncWorkerStartedAtRef.current = 0;
    }
    // Re-check once in case a Fast-Lane save completed right before finally ran
    if (bgSyncJobsRef.current.some((j) => j.status === 'queued' && j.dbSaved)) {
      setTimeout(() => drainBgSyncQueue(), 0);
    }
  };

  const enqueueBackgroundSyncJob = (newJob) => {
    mutateBgSyncJobs((prev) => [newJob, ...prev.slice(0, 24)]);
    // Fire Fast-Lane DB save immediately (never blocked by previous jobs' slow photo uploads/emails)
    Promise.resolve().then(() => {
      runFastLaneDbSave(newJob.id);
    });
  };

  const handleRetryBgSyncJob = (jobId) => {
    const target = bgSyncJobsRef.current.find((j) => j.id === jobId);
    if (!target) return;
    const nextPhase = !target.dbSaved
      ? 'saving'
      : (!target.photosSynced ? 'uploading_photos' : 'sending_email');
    updateBgSyncJob(jobId, { status: 'queued', phase: nextPhase, error: null });
    if (!target.dbSaved) {
      Promise.resolve().then(() => runFastLaneDbSave(jobId));
    } else {
      Promise.resolve().then(() => drainBgSyncQueue());
    }
  };

  const handleRetryAllFailedBgSyncJobs = ({ autoResumed = false } = {}) => {
    const failedIdsNeedingDb = [];
    let failedCount = 0;
    mutateBgSyncJobs((prev) =>
      prev.map((j) => {
        if (j.status !== 'failed') return j;
        failedCount += 1;
        if (!j.dbSaved) failedIdsNeedingDb.push(j.id);
        const nextPhase = !j.dbSaved
          ? 'saving'
          : (!j.photosSynced ? 'uploading_photos' : 'sending_email');
        return { ...j, status: 'queued', phase: nextPhase, error: null };
      })
    );
    if (failedCount === 0) {
      // Also kick drain if any dbSaved jobs are sitting queued
      if (bgSyncJobsRef.current.some((j) => j.status === 'queued' && j.dbSaved)) {
        Promise.resolve().then(() => drainBgSyncQueue());
      }
      return;
    }
    if (autoResumed) {
      showToast(`Connection restored — automatically resuming ${failedCount} pending RMA sync${failedCount === 1 ? '' : 's'}...`, 'info');
    }
    failedIdsNeedingDb.forEach((id) => {
      Promise.resolve().then(() => runFastLaneDbSave(id));
    });
    Promise.resolve().then(() => drainBgSyncQueue());
  };

  autoResumeHandlerRef.current = () => {
    const hasFailed = bgSyncJobsRef.current.some((j) => j.status === 'failed');
    const hasQueuedReady = bgSyncJobsRef.current.some((j) => j.status === 'queued' && j.dbSaved);
    if (hasFailed) {
      handleRetryAllFailedBgSyncJobs({ autoResumed: true });
    } else if (hasQueuedReady && !bgSyncWorkerRunningRef.current) {
      drainBgSyncQueue();
    }
  };

  const handleDismissCompletedBgSyncJobs = () => {
    mutateBgSyncJobs((prev) => prev.filter((j) => j.status !== 'done'));
  };

  const handleDismissBgSyncJob = (jobId) => {
    mutateBgSyncJobs((prev) => prev.filter((j) => j.id !== jobId));
  };

  const uploadAndSyncSubmissionMedia = async (savedReport, targetRmaNumber, mediaBundle, options = {}) => {
    const skipEmailDispatch = Boolean(options?.skipEmailDispatch);
    const partial = options?.partialUploadedMedia || {};
    const {
      photoFiles: bundlePhotoFiles = [],
      paperworkPhotos: bundlePaperworkPhotos = [],
      photoMeta = {},
      effectiveIsTestMode: bundleIsTestMode = false
    } = mediaBundle || {};

    const validDamagedFiles = bundlePhotoFiles.filter((p) => Boolean(p?.file));
    const validPaperworkFiles = bundlePaperworkPhotos.filter((item) => Boolean(item?.file));

    if (validDamagedFiles.length === 0 && validPaperworkFiles.length === 0) {
      return {
        ok: true,
        verifiedInDb: true,
        photos: [],
        paperwork_photos: [],
        google_drive_folder_url: null,
        google_drive_folder_id: null,
        syncedDbReport: savedReport || null
      };
    }

    const isRemoteHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());

    // Preserve already-uploaded remote URLs by index across retries so partial successes are never re-uploaded
    const damagedByIndex = { ...(partial.damagedByIndex || {}) };
    const paperworkByIndex = { ...(partial.paperworkByIndex || {}) };
    let rmaDamagedFolderId = partial.rmaDamagedFolderId || null;
    let rmaDamagedFolderUrl = partial.rmaDamagedFolderUrl || null;
    let rmaPaperworkFolderId = partial.rmaPaperworkFolderId || null;
    let rmaPaperworkFolderUrl = partial.rmaPaperworkFolderUrl || null;

    const uploadErrors = [];

    for (let idx = 0; idx < validDamagedFiles.length; idx++) {
      if (isRemoteHttpUrl(damagedByIndex[idx])) continue;
      const p = validDamagedFiles[idx];
      const meta = { ...photoMeta, targetFolderId: rmaDamagedFolderId };
      try {
        const upRes = await catalogService.uploadPhotoWithDetails(p.file, targetRmaNumber, 'damaged_items', meta);
        if (upRes?.url && isRemoteHttpUrl(upRes.url)) {
          damagedByIndex[idx] = upRes.url.trim();
          if (upRes.rmaFolderId && !rmaDamagedFolderId) {
            rmaDamagedFolderId = upRes.rmaFolderId;
            rmaDamagedFolderUrl = upRes.rmaFolderUrl;
          }
        } else {
          uploadErrors.push(`Photo ${idx + 1} did not return a remote URL`);
        }
      } catch (upErr) {
        console.warn(`Damaged photo ${idx + 1} upload failed (no base64 fallback):`, upErr?.message || upErr);
        uploadErrors.push(upErr?.message || `Photo ${idx + 1} upload failed`);
      }
    }

    for (let idx = 0; idx < validPaperworkFiles.length; idx++) {
      if (isRemoteHttpUrl(paperworkByIndex[idx])) continue;
      const item = validPaperworkFiles[idx];
      const meta = { ...photoMeta, targetFolderId: rmaPaperworkFolderId };
      try {
        const upRes = await catalogService.uploadPhotoWithDetails(item.file, targetRmaNumber, 'official_paperwork', meta);
        if (upRes?.url && isRemoteHttpUrl(upRes.url)) {
          paperworkByIndex[idx] = upRes.url.trim();
          if (upRes.rmaFolderId && !rmaPaperworkFolderId) {
            rmaPaperworkFolderId = upRes.rmaFolderId;
            rmaPaperworkFolderUrl = upRes.rmaFolderUrl;
          }
        } else {
          uploadErrors.push(`Paperwork photo ${idx + 1} did not return a remote URL`);
        }
      } catch (upErr) {
        console.warn(`Paperwork photo ${idx + 1} upload failed (no base64 fallback):`, upErr?.message || upErr);
        uploadErrors.push(upErr?.message || `Paperwork photo ${idx + 1} upload failed`);
      }
    }

    const allUploadedDamagedUrls = Object.keys(damagedByIndex)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => damagedByIndex[k])
      .filter(isRemoteHttpUrl);
    const uploadedPaperworkUrls = Object.keys(paperworkByIndex)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => paperworkByIndex[k])
      .filter(isRemoteHttpUrl);

    const gdriveFolderUrl = rmaDamagedFolderUrl || rmaPaperworkFolderUrl || null;
    const gdriveFolderId = rmaDamagedFolderId || rmaPaperworkFolderId || null;

    const nextPartialUploadedMedia = {
      damagedByIndex,
      paperworkByIndex,
      rmaDamagedFolderId,
      rmaDamagedFolderUrl,
      rmaPaperworkFolderId,
      rmaPaperworkFolderUrl
    };

    // Strict integrity: if ANY submitted photo failed to upload to Drive + Supabase Storage,
    // fail honestly so the job retries without silently losing photos or emailing base64.
    if (
      uploadErrors.length > 0 ||
      allUploadedDamagedUrls.length < validDamagedFiles.length ||
      uploadedPaperworkUrls.length < validPaperworkFiles.length
    ) {
      return {
        ok: false,
        verifiedInDb: false,
        error: uploadErrors[0] || 'Photo upload failed — will retry automatically',
        photos: allUploadedDamagedUrls,
        paperwork_photos: uploadedPaperworkUrls,
        google_drive_folder_url: gdriveFolderUrl,
        google_drive_folder_id: gdriveFolderId,
        syncedDbReport: null,
        partialUploadedMedia: nextPartialUploadedMedia
      };
    }

    let syncedDbReport = null;
    try {
      syncedDbReport = await catalogService.syncReportMedia(
        { id: savedReport?.id, rmaNumber: targetRmaNumber },
        {
          photos: allUploadedDamagedUrls,
          paperwork_photos: uploadedPaperworkUrls,
          google_drive_folder_url: gdriveFolderUrl,
          google_drive_folder_id: gdriveFolderId,
          clearMediaPending: true,
          existingMetadata: savedReport?.ai_document_metadata || null,
          mergeExisting: true
        }
      );
    } catch (syncErr) {
      console.error(`Failed to persist uploaded photos for ${targetRmaNumber}:`, syncErr);
      return {
        ok: false,
        verifiedInDb: false,
        error: `Photo sync failed (${syncErr?.message || 'network timeout'})`,
        photos: allUploadedDamagedUrls,
        paperwork_photos: uploadedPaperworkUrls,
        google_drive_folder_url: gdriveFolderUrl,
        google_drive_folder_id: gdriveFolderId,
        syncedDbReport: null,
        partialUploadedMedia: nextPartialUploadedMedia
      };
    }

    // Confirm remote photo URLs are actually persisted on the returned DB row before marking photosSynced: true
    const dbPhotos = Array.isArray(syncedDbReport?.photos) ? syncedDbReport.photos.filter(isRemoteHttpUrl) : [];
    const dbPaperwork = Array.isArray(syncedDbReport?.paperwork_photos)
      ? syncedDbReport.paperwork_photos.filter(isRemoteHttpUrl)
      : [];
    const damagedConfirmed = validDamagedFiles.length === 0 || dbPhotos.length > 0;
    const paperworkConfirmed = validPaperworkFiles.length === 0 || dbPaperwork.length > 0;

    if (!syncedDbReport || !damagedConfirmed || !paperworkConfirmed) {
      return {
        ok: false,
        verifiedInDb: false,
        error: 'Database did not confirm saved photo URLs — retrying photo sync',
        photos: allUploadedDamagedUrls,
        paperwork_photos: uploadedPaperworkUrls,
        google_drive_folder_url: gdriveFolderUrl,
        google_drive_folder_id: gdriveFolderId,
        syncedDbReport: null,
        partialUploadedMedia: nextPartialUploadedMedia
      };
    }

    if (!skipEmailDispatch) {
      const enrichedReportForEmail = {
        ...(syncedDbReport || savedReport || {}),
        photos: dbPhotos.length > 0 ? dbPhotos : allUploadedDamagedUrls,
        paperwork_photos: dbPaperwork.length > 0 ? dbPaperwork : uploadedPaperworkUrls,
        ...(gdriveFolderUrl ? { google_drive_folder_url: gdriveFolderUrl } : {}),
        ...(gdriveFolderId ? { google_drive_folder_id: gdriveFolderId } : {})
      };
      if (savedReport) {
        recordSessionSubmittedQr(enrichedReportForEmail);
        setRecentReportsList(prev => [enrichedReportForEmail, ...prev.filter(r => r.rma_number !== targetRmaNumber)]);
      }
      notificationService.sendRMANotification(enrichedReportForEmail, bundleIsTestMode, {
        customRecipients: null
      }).catch(emailErr => {
        console.warn('Background RMA report notification notice (with photos):', emailErr?.message || emailErr);
      });
    }

    return {
      ok: true,
      verifiedInDb: true,
      photos: dbPhotos.length > 0 ? dbPhotos : allUploadedDamagedUrls,
      paperwork_photos: dbPaperwork.length > 0 ? dbPaperwork : uploadedPaperworkUrls,
      google_drive_folder_url: gdriveFolderUrl,
      google_drive_folder_id: gdriveFolderId,
      syncedDbReport
    };
  };

  const handleRetryFailedSubmit = async () => {
    const targetRma = submitSyncStatus?.rmaNumber;
    if (!targetRma) return;
    // Delegate to the unified background sync queue if the job is present (prevents duplicate parallel submitReport calls)
    const matchingJob = bgSyncJobsRef.current.find((j) => j.rmaNumber === targetRma);
    if (matchingJob) {
      setSubmitSyncStatus((prev) =>
        prev?.rmaNumber === targetRma ? { ...prev, status: 'saving', error: null } : prev
      );
      handleRetryBgSyncJob(matchingJob.id);
      return;
    }
    if (!submitSyncStatus?.retryPayload) return;
    const pendingMedia = submitSyncStatus?.pendingMedia || null;
    const payload = { ...submitSyncStatus.retryPayload, deferEmail: Boolean(pendingMedia) };
    setSubmitSyncStatus({ rmaNumber: targetRma, status: 'saving', error: null, retryPayload: payload, pendingMedia });
    try {
      const res = await catalogService.submitReport(payload);
      setSubmitSyncStatus({ rmaNumber: targetRma, status: 'saved', error: null, retryPayload: null, pendingMedia: null });
      if (res?.report) {
        recordSessionSubmittedQr(res.report);
        setRecentReportsList(prev => [res.report, ...prev.filter(r => r.rma_number !== targetRma)]);
      }
      if (pendingMedia) {
        await uploadAndSyncSubmissionMedia(res?.report || payload, targetRma, pendingMedia);
      }
      showToast(`${targetRma} successfully saved to database!`, 'success');
      setTimeout(() => refreshAllData(), 100);
    } catch (err) {
      const errMsg = err?.message || 'Retry failed';
      setSubmitSyncStatus({ rmaNumber: targetRma, status: 'failed', error: errMsg, retryPayload: payload, pendingMedia });
      showToast(`Retry failed for ${targetRma}: ${errMsg}`, 'error');
    }
  };

  // Compute whether the public portal Gatekeeper lock screen is active so the
  // interactive intake form is never exposed below the fold to unauthorized visitors.
  const isPublicGatekeeperOpen = (() => {
    if (typeof window === 'undefined') return false;
    if (isAdminView) return false;

    const urlParams = new URLSearchParams(window.location.search);
    let urlToken = urlParams.get('token');
    if (!urlToken && window.location.hash.includes('token=')) {
      const m = window.location.hash.match(/token=([^&]+)/);
      if (m && m[1]) urlToken = decodeURIComponent(m[1]);
    }
    if (!urlToken) {
      try {
        const isOAuthInProgress =
          localStorage.getItem('rma_oauth_in_progress') === 'true' ||
          sessionStorage.getItem('rma_oauth_in_progress') === 'true';
        if (isOAuthInProgress) {
          urlToken =
            localStorage.getItem('rma_pending_oauth_token') ||
            sessionStorage.getItem('rma_pending_oauth_token') ||
            sessionStorage.getItem('rma_active_invite_token') ||
            localStorage.getItem('rma_active_invite_token');
        }
      } catch { }
    }

    if (urlToken) {
      return !gateSession || gateSession.token !== urlToken;
    }
    if (currentUser?.role === 'super_admin') return false;
    return true;
  })();

  return (
    <div className={isAdminView && currentUser
      ? 'h-dvh overflow-hidden w-full max-w-full bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans transition-colors duration-200 box-border print:h-auto print:overflow-visible print:bg-white'
      : 'min-h-dvh w-full max-w-full bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans p-3 sm:p-6 lg:p-8 pt-safe pb-safe transition-colors duration-200 overflow-x-clip box-border print:p-0 print:bg-white'
    }>
      {/* Dynamic container width: spacious centered card for public reporter (max-w-2xl) and full-width enterprise workspace for admin */}
      <div id="app-main-view-container" className={isAdminView && currentUser
        ? 'h-full w-full min-w-0 box-border print:h-auto'
        : `${isAdminView ? 'w-full max-w-7xl' : 'w-full max-w-2xl'} mx-auto space-y-4 sm:space-y-6 transition-all duration-300 min-w-0 box-border print:max-w-none print:space-y-0`
      }>

        {/* ================================================================= */}
        {/* 1. PUBLIC REPORTER PORTAL / SCOPED EMAIL RMA EDITOR               */}
        {/* ================================================================= */}
        {!isAdminView && (
          isPublicGatekeeperOpen ? (
            <div className="min-h-dvh" aria-hidden="true" />
          ) : gateSession?.stream_type === 'rma_editor' ? (
            <RmaEmailEditorView
              gateSession={gateSession}
              sessionCountdown={sessionCountdown}
              allReports={recentReportsList}
              catalogProducts={savedProductsList}
              isDarkMode={isDarkMode}
              onToggleTheme={toggleTheme}
              onLockStation={handleLockStation}
              onRefreshReports={refreshAllData}
              onToast={showToast}
            />
          ) : (
            <div className="space-y-4 animate-in fade-in duration-200 print:space-y-0">

              {/* Top Navigation Bar: Station Branding, Device Lock & Theme Control */}
              <div
                data-testid="public-portal-header"
                className="print:hidden flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 p-3 sm:p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xs"
              >
                <div
                  data-testid="public-portal-identity"
                  className="flex items-start sm:items-center gap-2.5 min-w-0 flex-[1_1_280px]"
                >
                  <div className="p-2 rounded-2xl bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-900 text-blue-600 dark:text-blue-400 shrink-0">
                    {gateSession?.type === 'internal_warehouse' ? <Building2 className="w-4 h-4" /> : <Package className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span
                        data-testid="public-portal-email-title"
                        className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white leading-snug min-w-0 max-w-full [overflow-wrap:anywhere]"
                      >
                        {gateSession ? (gateSession.profileName || 'Station Active') : 'Customer & Warehouse Returns'}
                      </span>
                      {gateSession?.slug && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold shrink-0">
                          /{gateSession.slug}
                        </span>
                      )}
                    </div>
                    {sessionCountdown.text && !gateSession ? (
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border transition-all ${sessionCountdown.totalSeconds < 300
                          ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-300 dark:border-rose-800 animate-pulse'
                          : sessionCountdown.totalSeconds < 1800
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          }`}>
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>Link expires in: <strong>{sessionCountdown.text}</strong></span>
                        </span>
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium leading-tight">
                        {gateSession ? 'Authorized Return Intake Active' : 'Pingcon RMA Return Intake'}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  data-testid="public-portal-actions"
                  className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end ml-auto max-w-full"
                >
                  {activeSessionSubmittedReports.length >= 1 && (
                    <button
                      type="button"
                      data-testid="public-portal-session-qrs-btn"
                      onClick={() => openQrModal(activeSessionSubmittedReports)}
                      className="touch-target px-2.5 sm:px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                      title="View, resize, or print all RMA QR cards submitted during this session"
                    >
                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                      <span>Session QRs ({activeSessionSubmittedReports.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsScannerOpen(true)}
                    className="touch-target px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                    title="Scan product barcode or printed RMA sticker QR"
                  >
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Scan RMA QR</span>
                  </button>

                  {gateSession && (
                    <button
                      type="button"
                      onClick={handleLockStation}
                      className="touch-target px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 border border-slate-200 dark:border-slate-700 text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                      title="Lock device and require 6-digit PIN"
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Lock Device</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="touch-target p-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shadow-2xs transition-colors cursor-pointer shrink-0"
                    title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    aria-label="Toggle Theme"
                  >
                    {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
                  </button>
                </div>
              </div>

              {/* High-Visibility QR Scan Feedback / Cross-Mode Security Alert Banner */}
              {portalScanAlert && (
                <div
                  role="alert"
                  className={`print:hidden p-4 rounded-2xl border-2 shadow-sm flex items-start justify-between gap-3 animate-in fade-in slide-in-from-top-2 ${portalScanAlert.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-100'
                    : 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-100'
                    }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${portalScanAlert.type === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`} />
                    <div className="space-y-0.5 text-xs">
                      <div className="font-black uppercase tracking-wider">{portalScanAlert.title}</div>
                      <p className="font-semibold leading-relaxed">{portalScanAlert.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPortalScanAlert(null)}
                    aria-label="Dismiss scan alert"
                    className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Super Admin Status, Test Mode & Destination Hub Control Banner on Public Portal:
                Only displayed if the active user is an authenticated Super Admin.
                Must NEVER render for users accessing via an invite token. */}
              {currentUser?.role === 'super_admin' && !(() => {
                if (typeof window === 'undefined') return false;
                const p = new URLSearchParams(window.location.search);
                return p.has('token') || Boolean(gateSession);
              })() && (
                  <div className={`print:hidden p-4 sm:p-5 rounded-3xl border transition-all text-xs space-y-3.5 shadow-xs ${isTestMode
                    ? 'bg-amber-500/10 dark:bg-amber-950/40 border-amber-500/40 text-amber-900 dark:text-amber-200'
                    : 'bg-emerald-500/10 dark:bg-emerald-950/40 border-emerald-500/40 text-emerald-900 dark:text-emerald-200'
                    }`}>
                    {/* Row 1: Identity & Mode Controls */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                        <div className={`p-2.5 rounded-2xl shrink-0 shadow-xs ${isTestMode ? 'bg-amber-500 text-slate-950 font-black' : 'bg-emerald-600 text-white'
                          }`}>
                          {isTestMode ? <FlaskConical className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <strong className="font-black text-xs sm:text-sm">
                              {isTestMode ? '🧪 Super Admin Sandbox Active' : '🟢 Live Delivery Mode Active'}
                            </strong>
                            <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-slate-900/80 border border-current/20 font-bold whitespace-nowrap">
                              {currentUser.name || 'Danilo Alvaro (Super Admin)'}
                            </span>
                          </div>
                          <p className="text-[11px] opacity-85 leading-relaxed">
                            {isTestMode
                              ? `Test emails routed safely to ${testSandboxEmail} • Reports saved to database.`
                              : testModeStreamType === 'supplier_outbound'
                                ? 'Official supplier RTV reports saved to Supplier Claims (RTV) & routed to suppliers & Assigned AEs.'
                                : 'Official customer return reports saved to Customer Returns Hub & routed to Warehouse / Finance.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-stretch sm:self-center justify-end">
                        <button
                          type="button"
                          onClick={toggleTestMode}
                          className={`touch-target px-3.5 py-2 rounded-xl font-black text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap ${isTestMode
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/20'
                            : 'bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700'
                            }`}
                          title="Toggle Test / Sandbox Mode"
                        >
                          {isTestMode ? <ToggleRight className="w-4 h-4 text-slate-950" /> : <ToggleLeft className="w-4 h-4 text-slate-400" />}
                          <span>{isTestMode ? 'Test Mode: ON' : 'Test Mode: OFF'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => navigateTo('/admin')}
                          className="touch-target px-3.5 py-2 rounded-xl text-xs font-bold bg-white/90 hover:bg-white dark:bg-slate-800/90 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-2xs transition-all cursor-pointer active:scale-95 flex items-center gap-1 whitespace-nowrap"
                          title="Return to Admin Dashboard"
                        >
                          <span>Admin Portal</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Row 2: Report Destination Hub Selector (Always available for Super Admin whether Test Mode is ON or OFF) */}
                    <div className={`pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${isTestMode ? 'border-amber-400/40 dark:border-amber-800/60' : 'border-emerald-400/40 dark:border-emerald-800/60'
                      }`}>
                      <div className="space-y-0.5">
                        <span className="text-[11px] font-black uppercase tracking-wider block">
                          Report Destination Hub:
                        </span>
                        <span className="text-[10px] opacity-80 block">
                          Choose whether this return goes to Customer RMA Hub or Supplier RTV Hub
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-white/80 dark:bg-slate-900/90 border border-current/20 sm:w-auto w-full shrink-0">
                        <button
                          type="button"
                          onClick={() => setTestModeStreamType('customer_inbound')}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${testModeStreamType === 'customer_inbound'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                          <span>📥 Customer RMA Hub</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTestModeStreamType('supplier_outbound')}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${testModeStreamType === 'supplier_outbound'
                            ? 'bg-purple-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                          <span>📤 Supplier RTV Hub</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              {/* Fluid Header Typography */}
              <div className="print:hidden text-center space-y-1.5 pb-1">
                <h1 className="text-fluid-title font-black text-slate-900 dark:text-white tracking-tight">
                  Report Item for Return
                </h1>
                <p className="text-fluid-subtitle text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Scan code, attach proof photo, and submit return report.
                </p>
              </div>

              {/* Submission Success Screen with Full Dark Mode Support */}
              {submitSuccessReport ? (
                <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80 rounded-3xl p-5 sm:p-8 shadow-sm text-center space-y-4 animate-in zoom-in-95 print:border-0 print:shadow-none print:p-0 print:bg-transparent">
                  <div className="print:hidden w-16 h-16 bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                    <CheckCircle className="w-8 h-8" />
                  </div>
                  <div className="print:hidden">
                    <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">Return Report Filed!</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Your report has been logged and the inventory team has been notified.
                    </p>
                  </div>

                  <div className="print:hidden p-3.5 sm:p-4 bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl text-left text-xs space-y-2">
                    <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                      <span className="text-slate-500 dark:text-slate-400">RMA Number:</span>
                      <strong className="font-mono text-emerald-800 dark:text-emerald-300 text-sm">{submitSuccessReport.rmaNumber}</strong>
                    </div>

                    <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                      <span className="text-slate-500 dark:text-slate-400">Barcode:</span>
                      <strong className="font-mono text-slate-800 dark:text-slate-200">{submitSuccessReport.barcode}</strong>
                    </div>
                    <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                      <span className="text-slate-500 dark:text-slate-400">Item:</span>
                      <strong className="text-slate-800 dark:text-slate-200 text-right truncate ml-2">{submitSuccessReport.productName}</strong>
                    </div>
                    {submitSuccessReport.rma_type !== 'supplier_outbound' && submitSuccessReport.store_branch && (
                      <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                        <span className="text-slate-500 dark:text-slate-400">Store / Branch:</span>
                        <strong className="text-slate-800 dark:text-slate-200">{submitSuccessReport.store_branch}</strong>
                      </div>
                    )}
                    <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                      <span className="text-slate-500 dark:text-slate-400">Reason:</span>
                      <strong className="text-slate-800 dark:text-slate-200">{submitSuccessReport.reason}</strong>
                    </div>

                    <div className="flex justify-between pt-0.5">
                      <span className="text-slate-500 dark:text-slate-400">Photos Attached:</span>
                      <strong className="text-emerald-700 dark:text-emerald-400">{submitSuccessReport.photoCount} Image(s)</strong>
                    </div>
                  </div>

                  {/* Generated RMA QR Code Box Sticker Card */}
                  <div id="public-success-qr-card" className="p-3.5 sm:p-4 bg-white dark:bg-slate-950 border-2 border-dashed border-emerald-300 dark:border-emerald-800 rounded-2xl flex flex-col sm:flex-row items-center gap-3.5 sm:gap-4 text-left shadow-xs print:border-black print:shadow-none print:mx-auto print:max-w-md print:bg-white">
                    <div className="p-2.5 bg-white rounded-xl border border-slate-300 dark:border-slate-700 shadow-xs shrink-0 text-center">
                      <QRCodeSVG
                        id="filed-report-qr-svg"
                        value={buildPortalQrPayload(
                          submitSuccessReport.rmaNumber,
                          Boolean(submitSuccessReport.is_test || isTestRecord(submitSuccessReport) || effectiveIsTestMode)
                        )}
                        size={110}
                        level="H"
                        includeMargin={false}
                      />
                      <span className="text-[8px] font-mono font-black text-slate-700 block mt-1 tracking-wider">
                        PORTAL SCANNER ONLY
                      </span>
                    </div>

                    <div className="space-y-1 min-w-0 flex-1 text-center sm:text-left">
                      <div className="flex items-center justify-center sm:justify-start gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300">
                          Printable QR Ready
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-300 font-mono font-bold">
                          Qty:{' '}
                          {formatQuantityWithPackSize(
                            submitSuccessReport.quantity || 1,
                            submitSuccessReport.unit_name || 'pc',
                            submitSuccessReport.pieces_per_case || submitSuccessReport.piecesPerCase
                          )}
                        </span>
                        {submitSuccessReport.rma_type !== 'supplier_outbound' && submitSuccessReport.store_branch && (
                          <span className="text-[10px] text-blue-700 dark:text-blue-300 font-bold truncate">
                            • {submitSuccessReport.store_branch}
                          </span>
                        )}
                      </div>
                      <div className="font-mono font-black text-slate-900 dark:text-white text-base truncate">
                        {submitSuccessReport.rmaNumber}
                      </div>
                      <div className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate">
                        {submitSuccessReport.productName}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                        {submitSuccessReport.barcode && (
                          <div>Barcode: <strong className="font-mono text-slate-700 dark:text-slate-300">{submitSuccessReport.barcode}</strong>{(submitSuccessReport.sku || submitSuccessReport.code) ? ` • SKU: ${submitSuccessReport.sku || submitSuccessReport.code}` : ''}</div>
                        )}
                        {submitSuccessReport.expiry_date && (
                          <div>Expiry (YYYY-MM-DD): <strong className="font-mono text-slate-700 dark:text-slate-300">{formatDateYmd(submitSuccessReport.expiry_date) || submitSuccessReport.expiry_date}</strong></div>
                        )}
                        <div>Reported by: <strong className="text-slate-700 dark:text-slate-300">{submitSuccessReport.reporter_name || 'Staff'}</strong></div>
                        {submitSuccessReport.reporter_contact && <div>Contact: <strong className="font-mono text-slate-700 dark:text-slate-300">{submitSuccessReport.reporter_contact}</strong></div>}
                        {submitSuccessReport.invoice_dr_number && (
                          <div>DR/Invoice #: <strong className="font-mono text-violet-700 dark:text-violet-300">{submitSuccessReport.invoice_dr_number}</strong> {submitSuccessReport.rma_type !== 'supplier_outbound' && submitSuccessReport.store_branch ? `(${submitSuccessReport.store_branch})` : ''}</div>
                        )}
                        <div>Date &amp; Time (YYYY-MM-DD HH:mm): <span className="font-mono">{formatDateTimeYmdHm(submitSuccessReport.created_at || Date.now())}</span></div>
                      </div>

                      {/* Reporter Signature Area */}
                      <div className="pt-2 border-t-2 border-dashed border-slate-300 dark:border-slate-700 text-[10px]">
                        <div className="flex items-center justify-between text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-4">
                          <span>Reporter Signature:</span>
                          <span>Date: ____________</span>
                        </div>
                        <div className="border-b-2 border-slate-800 dark:border-slate-300 w-full mb-1"></div>
                        <div className="text-[8px] text-slate-600 dark:text-slate-400 font-semibold text-center">
                          Signed by {submitSuccessReport.reporter_name || 'Staff'} • Physical Return Handover
                        </div>
                      </div>

                      <p className="print:hidden text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                        Download QR (PNG) or resize &amp; print directly onto paper/labels for instant warehouse intake scanning.
                      </p>

                      {/* Live Database Sync Confirmation / Error & Retry Banner */}
                      {submitSyncStatus?.rmaNumber === submitSuccessReport.rmaNumber && (
                        <div className="print:hidden pt-1">
                          {submitSyncStatus.status === 'saving' && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-[11px] font-bold">
                              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                              <span>Saving to database...</span>
                            </div>
                          )}
                          {submitSyncStatus.status === 'saved' && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Confirmed saved to records</span>
                            </div>
                          )}
                          {submitSyncStatus.status === 'failed' && (
                            <div role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border-2 border-rose-400 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs space-y-2">
                              <div className="flex items-start gap-1.5 font-bold">
                                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                                <span>Failed to save to database: {submitSyncStatus.error || 'Network or server error'}</span>
                              </div>
                              <button
                                type="button"
                                onClick={handleRetryFailedSubmit}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Retry Save</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons: Save QR (PNG), Resize / Print QR, Report Another */}
                  <div className="print:hidden grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const dateFormatted = formatDateTimeYmdHm(submitSuccessReport.created_at || Date.now());
                          await downloadCustomSizedStickerPng({
                            svgElementOrId: 'filed-report-qr-svg',
                            widthMm: 90,
                            heightMm: 105,
                            rmaNumber: submitSuccessReport.rmaNumber,
                            isTestMode: Boolean(submitSuccessReport.is_test || isTestRecord(submitSuccessReport) || effectiveIsTestMode),
                            streamType: submitSuccessReport.rma_type || 'customer_inbound',
                            itemName: submitSuccessReport.productName || submitSuccessReport.name || 'Returned Merchandise',
                            barcode: submitSuccessReport.barcode,
                            sku: submitSuccessReport.sku || submitSuccessReport.code || '',
                            quantity: submitSuccessReport.quantity || 1,
                            unit: submitSuccessReport.unit_name || submitSuccessReport.unit || 'pc',
                            piecesPerCase: submitSuccessReport.items?.[0]?.pieces_per_case || submitSuccessReport.items?.[0]?.piecesPerCase || 1,
                            expiryDate: submitSuccessReport.expiry_date || submitSuccessReport.items?.[0]?.expiry_date || '',
                            reason: submitSuccessReport.reason || 'Defective / Return',
                            reporter: submitSuccessReport.reporter_name || submitSuccessReport.reporter || 'Staff',
                            reporterContact: submitSuccessReport.reporter_contact || '',
                            dateTimeFormatted: dateFormatted,
                            storeBranch: submitSuccessReport.rma_type === 'supplier_outbound' ? null : submitSuccessReport.store_branch,
                            totalItems: submitSuccessReport.total_items,
                            totalQuantity: submitSuccessReport.total_quantity,
                            items: submitSuccessReport.items,
                            filename: `${submitSuccessReport.rmaNumber}-QR.png`
                          });
                          showToast(`Printable QR Card for ${submitSuccessReport.rmaNumber} downloaded!`, 'success');
                        } catch (err) {
                          console.error('Failed to download QR PNG:', err);
                          showToast('Failed to download QR image.', 'warning');
                        }
                      }}
                      className="touch-target w-full py-3 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-extrabold text-xs rounded-2xl shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                      title="Download high-resolution Printable RMA QR Card PNG"
                    >
                      <Download className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Save QR (PNG)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openQrModal(submitSuccessReport)}
                      className="touch-target w-full py-3 px-3 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-2xl shadow-md shadow-blue-600/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                      title="Open Printable QR Resize & Print Studio"
                    >
                      <Printer className="w-4 h-4 shrink-0" />
                      <span>Resize / Print QR</span>
                    </button>

                    {activeSessionSubmittedReports.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => openQrModal(activeSessionSubmittedReports)}
                        className="touch-target w-full py-3 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-2xl shadow-md shadow-indigo-600/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 sm:col-span-3"
                        title="Open Consolidated QR Print Studio with all QRs submitted in this session"
                      >
                        <QrCode className="w-4 h-4 shrink-0" />
                        <span>🖨️ Print All {activeSessionSubmittedReports.length} QRs This Session</span>
                      </button>
                    )}

                    {currentUser && (
                      <button
                        type="button"
                        onClick={() => openSimpleWizardModal(submitSuccessReport, 'wizard')}
                        className="touch-target w-full py-3 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-2xl shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 sm:col-span-3"
                        title="Open the 4 simple Supplier RTV choices or log Driver Pickup & print Letter form"
                      >
                        <Truck className="w-4 h-4 shrink-0" />
                        <span>Choose Disposition / Log Driver Pickup →</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSubmitSuccessReport(null)}
                      className="touch-target w-full py-3 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-extrabold text-xs rounded-2xl transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Plus className="w-4 h-4 shrink-0" />
                      <span>Report Another</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitReport} className="print:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-7 shadow-sm space-y-6">

                  {/* Authorized Return Identity & Live Session Timer Banner */}
                  {gateSession && (
                    <div className="p-3.5 sm:p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-inner ${gateSession.stream_type === 'supplier_outbound'
                          ? 'bg-purple-100 dark:bg-purple-900/60 text-purple-600 dark:text-purple-400'
                          : 'bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400'
                          }`}>
                          {gateSession.stream_type === 'supplier_outbound' ? <Truck className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                            <span>{gateSession.entity_name || gateSession.store_branch || 'Authorized Partner'}</span>
                            {gateSession.is_test && (
                              <span className="text-[10px] font-black uppercase bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full">
                                🧪 Test Mode Sandbox
                              </span>
                            )}
                            {gateSession.authorized_email && (
                              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-100/70 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full font-bold">
                                ✓ {gateSession.authorized_email}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-snug break-words">
                            {gateSession.stream_type === 'supplier_outbound'
                              ? `Authorized Supplier Return to Vendor (RTV)${gateSession.is_test ? ' • Test Sandbox Only' : ''}`
                              : 'Customer Return Authorization'}
                          </p>
                        </div>
                      </div>

                      {sessionCountdown.text && (
                        <div className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 shrink-0 self-start sm:self-auto border transition-all ${sessionCountdown.totalSeconds < 300
                          ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-300 dark:border-rose-800 animate-pulse'
                          : sessionCountdown.totalSeconds < 1800
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          }`}>
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Link expires in: <strong>{sessionCountdown.text}</strong></span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 1. RETURN ITEM DETAILS (1 Item = 1 Standalone RMA # & QR) */}
                  <div className="p-4 sm:p-5 rounded-3xl bg-slate-50/70 dark:bg-slate-800/40 border-2 border-slate-200 dark:border-slate-800 space-y-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="block text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <Package className="w-4 h-4 text-blue-600" />
                        <span>1. Return Item Details</span>
                      </label>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        1 Item = 1 Separate RMA # &amp; QR
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsScannerOpen(true)}
                      className="w-full py-3.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[13px] sm:text-sm rounded-2xl flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-all active:scale-[0.99] cursor-pointer"
                    >
                      <Camera className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                      <span>Scan Product Barcode or RMA Sticker QR</span>
                    </button>

                    {/* Missing Barcode / Unlabeled Item Action Strip */}
                    <div className="pt-0.5">
                      {!isUnlabeledItem ? (
                        <button
                          type="button"
                          onClick={handleEnableUnlabeledItem}
                          className="w-full py-2 px-3 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/80 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                        >
                          <Tag className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>Missing Barcode / Unlabeled Item? Click here to report</span>
                        </button>
                      ) : (
                        <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-400 dark:border-amber-700 rounded-2xl text-xs flex items-center justify-between gap-3 shadow-xs animate-in fade-in">
                          <div className="flex items-center gap-2 min-w-0">
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <div className="min-w-0">
                              <span className="font-black text-amber-950 dark:text-amber-200 block">
                                Missing Barcode Tracking Tag Assigned
                              </span>
                              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                                Tag: <strong className="font-mono text-amber-950 dark:text-white">{barcodeInput}</strong>. Photo proof required so staff can identify the SKU.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleCancelUnlabeledItem}
                            className="px-2.5 py-1 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 rounded-xl text-[10px] font-black border border-slate-300 dark:border-slate-600 cursor-pointer shrink-0 shadow-2xs"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5 pt-1">
                      {/* Full-width Barcode Input Field */}
                      <div className="relative w-full">
                        <Barcode className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          data-testid="intake-barcode-input"
                          required
                          value={barcodeInput}
                          readOnly={isUnlabeledItem}
                          onChange={(e) => setBarcodeInput(e.target.value.replace(/[\r\n]/g, ''))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              triggerImmediateBarcodeLookup();
                            }
                          }}
                          placeholder={isUnlabeledItem ? "🏷️ Missing / Damaged Barcode (Auto-Assigned System Tag)" : "Scan or type product barcode / SKU here..."}
                          className={`w-full pl-10 pr-4 py-2.5 rounded-2xl text-xs font-bold font-mono transition-colors shadow-2xs ${isUnlabeledItem
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-400 text-amber-900 dark:text-amber-200 cursor-not-allowed select-none'
                            : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-600'
                            }`}
                        />
                      </div>

                      {/* Quantity Stepper & Unit Selector on a responsive row */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 shrink-0">Qty:</span>
                          <div className="flex items-center border-2 border-slate-300 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-800 p-1 focus-within:border-blue-600 shadow-2xs">
                            <button
                              type="button"
                              onClick={() => setQuantity(Math.max(1, (parseInt(quantity, 10) || 1) - 1))}
                              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-50 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 font-black text-lg flex items-center justify-center cursor-pointer shadow-xs active:scale-90 transition-all"
                              title="Decrease quantity (-1)"
                            >
                              <Minus className="w-4 h-4 sm:w-5 sm:h-5" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              max="99999"
                              value={quantity}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '') {
                                  setQuantity('');
                                } else {
                                  const parsed = parseInt(val, 10);
                                  if (!isNaN(parsed) && parsed >= 0) {
                                    setQuantity(parsed);
                                  }
                                }
                              }}
                              onBlur={() => {
                                const q = Math.max(1, parseInt(quantity, 10) || 1);
                                setQuantity(q);
                              }}
                              className="w-12 sm:w-14 text-center text-sm font-black text-slate-900 dark:text-white bg-transparent border-0 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Directly enter return quantity"
                            />
                            <button
                              type="button"
                              onClick={() => setQuantity(Math.max(1, (parseInt(quantity, 10) || 0) + 1))}
                              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-50 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 font-black text-lg flex items-center justify-center cursor-pointer shadow-xs active:scale-90 transition-all"
                              title="Increase quantity (+1)"
                            >
                              <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                            </button>
                          </div>
                        </div>

                        {/* Unit Dropdown Selector: pc, case */}
                        <div className="flex items-center gap-2 min-w-0 max-w-full">
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 shrink-0">Unit:</span>
                          <select
                            value={unitName}
                            onChange={(e) => {
                              const nextUnit = e.target.value;
                              setUnitName(nextUnit);
                              if (nextUnit === 'case' && !piecesPerCaseInput && (detectedProduct?.pieces_per_case || detectedProduct?.piecesPerCase)) {
                                setPiecesPerCaseInput(String(detectedProduct.pieces_per_case || detectedProduct.piecesPerCase));
                              }
                            }}
                            className="min-w-0 max-w-full px-3 py-2 bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 cursor-pointer shadow-2xs h-[44px]"
                            title="Select unit: pc (piece) or case"
                          >
                            <option value="pc">pc (piece)</option>
                            <option value="case">case</option>
                          </select>
                        </div>
                      </div>

                      {/* Conditional Pieces-Per-Case Input & Physical Count Verification Notice (Shown ONLY when Unit = case) */}
                      {unitName === 'case' && (() => {
                        const caseQty = Math.max(1, parseInt(quantity, 10) || 1);
                        const pcsVal = parseInt(piecesPerCaseInput, 10);
                        const validPcs = Number.isFinite(pcsVal) && pcsVal >= 1 ? pcsVal : 0;
                        const totalCalculatedPcs = validPcs > 0 ? caseQty * validPcs : 0;
                        return (
                          <div
                            data-testid="public-case-pack-section"
                            className="mt-2 p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border-2 border-amber-400 dark:border-amber-700 space-y-2.5 animate-in fade-in"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor="public-pieces-per-case-input"
                                className="text-xs font-black uppercase tracking-wider text-amber-950 dark:text-amber-100 flex items-center gap-1.5"
                              >
                                <Package className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                                <span>Pieces per Case (pcs/case) <span className="text-rose-600">*</span></span>
                              </label>
                              {totalCalculatedPcs > 0 ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-600 text-white font-mono">
                                  Total: {caseQty} {caseQty === 1 ? 'case' : 'cases'} × {validPcs} pcs = {totalCalculatedPcs.toLocaleString()} pcs
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 uppercase">
                                  Required for Case Unit
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                              <input
                                id="public-pieces-per-case-input"
                                data-testid="public-pieces-per-case-input"
                                type="number"
                                inputMode="numeric"
                                min="1"
                                max="10000"
                                required={unitName === 'case' && Boolean(barcodeInput.trim())}
                                value={piecesPerCaseInput}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (raw === '') {
                                    setPiecesPerCaseInput('');
                                  } else {
                                    const parsed = parseInt(raw, 10);
                                    if (!Number.isNaN(parsed) && parsed >= 0) {
                                      setPiecesPerCaseInput(String(parsed));
                                    }
                                  }
                                }}
                                placeholder="e.g. 24"
                                className="w-full sm:w-44 min-w-[130px] px-3.5 py-2.5 bg-white dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-600 rounded-xl text-sm font-black font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                pieces inside 1 case
                              </span>
                            </div>

                            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-white/85 dark:bg-slate-900/75 border border-amber-300 dark:border-amber-800 text-[11.5px] text-amber-950 dark:text-amber-100 leading-snug">
                              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              <span>
                                <strong>Count Check Required:</strong> Please physically count how many pieces are inside each case and enter the exact amount per case so inventory and claim quantities are accurate.
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Item Description / Name Input (Auto-populated if recognized, user-customizable if uncatalogued) */}
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                          Item Description / Name
                        </label>
                        {detectedProduct ? (
                          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                            <CheckCircle className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            Auto-populated
                          </span>
                        ) : barcodeLookupStatus === 'error' ? (
                          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-2 py-0.5 rounded-full">
                            Enter manually or retry lookup
                          </span>
                        ) : barcodeInput.trim() && !isActiveNoBarcode ? (
                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full">
                            Custom name for label & triage
                          </span>
                        ) : null}
                      </div>

                      <div className="relative w-full">
                        <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          data-testid="intake-item-name-input"
                          value={customItemName}
                          onChange={(e) => setCustomItemName(e.target.value)}
                          placeholder={detectedProduct?.name || "e.g. Oishi Prawn Crackers 60g, MSH12 Ballpen"}
                          className={`w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-800 border rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 transition-colors shadow-2xs ${detectedProduct
                            ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/20'
                            : 'border-slate-300 dark:border-slate-700'
                            }`}
                        />
                      </div>
                    </div>

                    {/* Per-Item Supplier Name (Supplier RTV mode only) */}
                    {isSupplierRtvPortal && (() => {
                      const isInviteSupplierPrefilled = Boolean(
                        gateSession?.stream_type === 'supplier_outbound' &&
                        inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch)
                      );
                      return (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <label htmlFor="intake-item-supplier-input" className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                              {isInviteSupplierPrefilled ? 'Supplier Name' : 'Supplier Name (Optional)'}
                            </label>
                            {isInviteSupplierPrefilled ? (
                              <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 px-2 py-0.5 rounded-full whitespace-nowrap">
                                Auto-Populated via RTV Invite
                              </span>
                            ) : itemSupplierName && !isPlaceholderSupplier(itemSupplierName) ? (
                              <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded-full whitespace-nowrap">
                                Supplier set
                              </span>
                            ) : null}
                          </div>
                          <div className="relative w-full">
                            <Building className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none z-10" />
                            <SupplierInput
                              id="intake-item-supplier-input"
                              name="intakeItemSupplierName"
                              value={itemSupplierName}
                              onChange={setItemSupplierName}
                              isTestMode={effectiveIsTestMode}
                              placeholder="Optional: e.g., Supplier A, Suy Sing Commercial Corp"
                              className="w-full pl-10 pr-8 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600 shadow-2xs"
                            />
                            {itemSupplierName && (
                              <button
                                type="button"
                                onClick={() => setItemSupplierName('')}
                                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-full cursor-pointer z-10"
                                title="Clear supplier name"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Recognized Product / Lookup Status Banner */}
                    {isCheckingBarcode || barcodeLookupStatus === 'checking' ? (
                      <div
                        data-testid="barcode-lookup-checking-banner"
                        className="p-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-2 text-slate-500 dark:text-slate-400"
                      >
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                        <span>Checking Saved Products & Live Catalog...</span>
                      </div>
                    ) : detectedProduct ? (
                      <div
                        data-testid="barcode-recognized-banner"
                        className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 rounded-2xl flex items-center gap-3 animate-in fade-in"
                      >
                        {detectedProduct.imageUrl ? (
                          <button
                            type="button"
                            onClick={() => setLightboxPhoto({
                              images: [detectedProduct.imageUrl],
                              initialIndex: 0,
                              url: detectedProduct.imageUrl,
                              title: detectedProduct.name,
                              subtitle: `SKU: ${detectedProduct.code} • ₱${Number(detectedProduct.priceWithVat || 0).toFixed(2)}`
                            })}
                            className="w-14 h-14 rounded-xl overflow-hidden border border-emerald-400 bg-white shrink-0 cursor-zoom-in hover:opacity-85 transition-opacity"
                            title="Click to zoom recognized product photo"
                          >
                            <img src={detectedProduct.imageUrl} alt={detectedProduct.name} className="w-full h-full object-cover" />
                          </button>
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-emerald-200/70 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-center justify-center shrink-0 font-bold">
                            <CheckCircle className="w-6 h-6" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300 bg-emerald-200/60 dark:bg-emerald-900/60 px-2 py-0.5 rounded-full inline-block">
                              {detectedProduct.alternateMatches?.length > 0 ? 'Default Match' : 'Recognized Product'}
                            </span>
                            {detectedProduct.source && (
                              <span
                                data-testid="barcode-recognized-source"
                                className="text-[10px] font-bold text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-slate-800/80 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full inline-block"
                              >
                                {String(detectedProduct.source).toLowerCase().includes('erply') ? 'Live Catalog' : 'Saved Products'}
                              </span>
                            )}
                            {detectedProduct.alternateMatches?.length > 0 && (
                              <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100/80 dark:bg-indigo-950/70 px-2 py-0.5 rounded-full inline-block">
                                +{detectedProduct.alternateMatches.length} Alternate {detectedProduct.alternateMatches.length === 1 ? 'Mapping' : 'Mappings'}
                              </span>
                            )}
                            {detectedProduct.versionsCount > 1 && (
                              <span
                                data-testid="scanner-default-version-badge"
                                className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100/80 dark:bg-indigo-950/70 px-2 py-0.5 rounded-full inline-block"
                              >
                                Default Version ({detectedProduct.versionsCount} saved)
                              </span>
                            )}
                            {detectedProduct.barcode_role === 'old' && (
                              <span
                                data-testid="scanner-old-barcode-notice"
                                className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-950/70 px-2 py-0.5 rounded-full inline-block"
                              >
                                Old Barcode{detectedProduct.replaced_by_barcode ? ` → New: ${detectedProduct.replaced_by_barcode}` : ''}
                              </span>
                            )}
                          </div>
                          <div className="font-bold text-slate-900 dark:text-white text-xs break-words leading-snug">
                            {detectedProduct.name}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                            <span>SKU: {detectedProduct.code || '—'}</span>
                            <span>•</span>
                            <span>₱{Number(detectedProduct.priceWithVat || 0).toFixed(2)}</span>
                            <span>•</span>
                            <span>Unit: {detectedProduct.unit_name || detectedProduct.unitName || 'pc'}</span>
                            {Number(detectedProduct.pieces_per_case || detectedProduct.piecesPerCase || 0) > 0 && (
                              <>
                                <span>•</span>
                                <span>{Number(detectedProduct.pieces_per_case || detectedProduct.piecesPerCase)} pcs/case</span>
                              </>
                            )}
                          </div>
                          {detectedProduct.alternateMatches?.length > 0 && (
                            <div className="mt-1.5">
                              <select
                                aria-label="Switch matched SKU or barcode variant"
                                value={String(detectedProduct.id || '')}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  const allOptions = [detectedProduct, ...(detectedProduct.alternateMatches || [])];
                                  const chosen = allOptions.find(opt => String(opt.id || '') === nextId);
                                  if (!chosen) return;
                                  const others = allOptions.filter(opt => String(opt.id || '') !== nextId);
                                  const nextProd = {
                                    ...chosen,
                                    alternateMatches: others,
                                    alternateMatchesCount: others.length
                                  };
                                  setDetectedProduct(nextProd);
                                  if (nextProd.name) {
                                    setCustomItemName(nextProd.name);
                                    lastAutoItemNameRef.current = nextProd.name;
                                  }
                                  if (nextProd.unit_name || nextProd.unitName) {
                                    const u = (nextProd.unit_name || nextProd.unitName).toLowerCase();
                                    setUnitName(u.includes('case') ? 'case' : 'pc');
                                  }
                                  const pcs = Number(nextProd.pieces_per_case || nextProd.piecesPerCase || 0);
                                  setPiecesPerCaseInput(pcs > 0 ? String(pcs) : '');
                                }}
                                className="w-full max-w-xs px-2 py-1 bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-lg text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
                              >
                                <option value={String(detectedProduct.id || '')}>
                                  {detectedProduct.barcode || 'No Barcode'} • {detectedProduct.code || 'No SKU'} — {detectedProduct.name}
                                </option>
                                {detectedProduct.alternateMatches.map((alt) => (
                                  <option key={String(alt.id || `${alt.barcode}-${alt.code}`)} value={String(alt.id || '')}>
                                    {alt.barcode || 'No Barcode'} • {alt.code || 'No SKU'} — {alt.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : barcodeLookupStatus === 'error' && barcodeInput.trim() && !isActiveNoBarcode ? (
                      <div
                        data-testid="barcode-lookup-error-banner"
                        className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 rounded-2xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-rose-900 dark:text-rose-200 animate-in fade-in"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="font-bold text-rose-950 dark:text-rose-100">
                              Could not check the product catalog right now.
                            </div>
                            <div className="text-[11px] text-rose-800 dark:text-rose-300 leading-snug mt-0.5">
                              Tap <strong>Retry Lookup</strong> to check again, or enter the item name above to continue.
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid="barcode-lookup-retry-btn"
                          onClick={triggerImmediateBarcodeLookup}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors shadow-2xs"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry Lookup</span>
                        </button>
                      </div>
                    ) : barcodeLookupStatus === 'not_found' && barcodeInput.trim() && !isActiveNoBarcode ? (
                      <div
                        data-testid="barcode-unregistered-banner"
                        className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-2xl text-xs flex items-center gap-2 text-amber-800 dark:text-amber-200 animate-in fade-in"
                      >
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>
                          {previousPendingSuggestion?.name ? (
                            <>
                              <strong className="font-black">Previously reported description auto-filled</strong> (not yet registered in catalog). You can edit the product name above if needed — admin staff will assign the official SKU.
                            </>
                          ) : (
                            'Barcode not yet registered. You can enter the product name above so it appears as the Returned Item on the box label and return voucher! Admin staff will be notified to record the item details.'
                          )}
                        </span>
                      </div>
                    ) : null}

                    {/* Defect Reason (Dropdown), Expiry Date & Explanation */}
                    <div className="space-y-2 pt-1">
                      <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Defect / Return Reason *
                      </label>
                      <select
                        value={selectedReason}
                        onChange={(e) => setSelectedReason(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 shadow-2xs cursor-pointer"
                      >
                        {DEFECT_REASONS.map(reason => (
                          <option key={reason} value={reason}>{reason}</option>
                        ))}
                      </select>

                      {/* Product Expiration Date: Required for Supplier RTV (unless No Barcode / Unlabeled), Optional for Customer Hub */}
                      <div className={`p-3 rounded-2xl border-2 space-y-1.5 transition-all ${isActiveExpiryRequired && !expiryDate
                        ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700/90'
                        : expiryDate
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                          : 'bg-slate-50/80 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700'
                        }`}>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <label className="text-xs font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                            <Calendar className={`w-4 h-4 shrink-0 ${expiryDate ? 'text-emerald-600 dark:text-emerald-400' : isActiveExpiryRequired ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`} />
                            <span>
                              Product Expiration Date{' '}
                              {isActiveExpiryRequired && <span className="text-rose-500 font-black">*</span>}
                            </span>
                          </label>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full whitespace-nowrap ${expiryDate
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : isActiveExpiryRequired
                                ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}>
                              {expiryDate ? '✓ Verified' : isActiveExpiryRequired ? 'Required *' : 'Optional'}
                            </span>
                          </div>
                        </div>
                        <input
                          type="date"
                          required={isDateInputRequired}
                          value={expiryDate}
                          onChange={(e) => setExpiryDate(e.target.value)}
                          className={`w-full px-3.5 py-2 bg-white dark:bg-slate-900 border rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 transition-all ${expiryDate
                            ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500'
                            : isActiveExpiryRequired
                              ? 'border-amber-400 dark:border-amber-600 focus:ring-amber-500'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                            }`}
                        />
                        {!expiryDate && (
                          <p className={`text-[10px] font-bold ${isActiveExpiryRequired ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}>
                            {isActiveExpiryRequired
                              ? '* Required for Supplier RTV claims (both Live & Test Mode)'
                              : isActiveNoBarcode
                                ? 'Optional for No Barcode / Unlabeled items — fill in if expiry date is visible.'
                                : 'Optional for Customer Hub returns — fill in if batch/expiry is visible.'}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1 pt-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-bold text-slate-600 dark:text-slate-400">
                            Optional Explanation / Notes
                          </span>
                          <span className={`font-mono font-bold ${explanation.length >= 250
                            ? 'text-rose-600 dark:text-rose-400'
                            : explanation.length >= 200
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-400 dark:text-slate-500'
                            }`}>
                            {explanation.length}/250 chars
                          </span>
                        </div>
                        <input
                          type="text"
                          maxLength={250}
                          value={explanation}
                          onChange={(e) => setExplanation(e.target.value.slice(0, 250))}
                          placeholder="Optional defect notes (max 250 chars)..."
                          className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 shadow-2xs"
                        />
                      </div>
                    </div>

                    {/* Optional Damaged Product Photo for this line item */}
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-1.5 min-w-0">
                          <Camera className="w-4 h-4 text-rose-500 shrink-0" />
                          <span>Damaged Product Photo</span>
                          <span className="text-[9px] font-black text-rose-700 bg-rose-100 dark:bg-rose-950/70 dark:text-rose-300 px-2 py-0.5 rounded-full border border-rose-300 dark:border-rose-800 whitespace-nowrap shrink-0">
                            Required *
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-400 font-bold whitespace-nowrap">
                          {photoFiles.length}/10 photos
                        </span>
                      </div>

                      {photoFiles.length < 10 && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setCameraCaptureTarget('item')}
                            className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-[0.99]"
                            title="Open live watermarked camera viewfinder"
                          >
                            <Camera className="w-4 h-4 text-emerald-400" />
                            <span>Take Photo</span>
                          </button>
                          <label className="py-2.5 px-3 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-[0.99]">
                            <Upload className="w-4 h-4 text-rose-500" />
                            <span>Upload from Gallery</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={handlePhotoSelect}
                              className="hidden"
                            />
                          </label>
                        </div>
                      )}

                      {photoFiles.length === 0 ? (
                        <div className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-rose-300 dark:border-rose-800 rounded-2xl bg-white dark:bg-slate-850 text-center min-h-[84px]">
                          <Camera className="w-5 h-5 text-rose-500 mb-1" />
                          <span className="text-xs font-black text-rose-950 dark:text-rose-200">
                            Snap Live Photo or Upload Item Proof
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            Live camera stamps PHT time &amp; street/city address (Required *)
                          </span>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-2">
                          {photoFiles.map((item, idx) => (
                            <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border-2 border-rose-200 dark:border-rose-800 group shadow-2xs bg-slate-100 dark:bg-slate-800">
                              <button
                                type="button"
                                onClick={() => setLightboxPhoto({
                                  images: photoFiles.map(p => p.previewUrl),
                                  initialIndex: idx,
                                  url: item.previewUrl,
                                  title: 'Damaged Product Photo',
                                  subtitle: `Photo ${idx + 1} of ${photoFiles.length}`
                                })}
                                className="w-full h-full block cursor-zoom-in"
                                title="Click to view enlarged photo"
                              >
                                <img src={item.previewUrl} alt="Damaged Item" className="w-full h-full object-cover" />
                              </button>
                              <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded text-[8px] font-black bg-slate-900/80 text-white shadow-xs">
                                {item.status === 'stamping' ? 'Stamping...' : `#${idx + 1}`}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); removePhoto(idx); }}
                                className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-full opacity-90 hover:opacity-100 transition-opacity z-10 cursor-pointer shadow-xs"
                                title="Remove photo"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2. PROOF OF PAPERWORK & COMMERCIAL DOCUMENTS */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div>
                        <label className="block text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2 flex-wrap">
                          <FileText className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                          <span>2. Paperwork Proof & Commercial Documents</span>
                          <span className="text-[9px] font-bold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/70 border border-violet-200 dark:border-violet-900/60 px-2 py-0.5 rounded-full">
                            AI Auto-Detect
                          </span>
                        </label>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Snap official paperwork to auto-fill document numbers and branch, or enter manually below.
                        </p>
                      </div>
                      <span className="text-[10px] text-slate-400 font-bold self-start sm:self-auto">
                        Up to 3 photos
                      </span>
                    </div>

                    {/* Paperwork Photo Box (Zone 2) */}
                    <div className={`p-4 rounded-2xl border-2 transition-all flex flex-col justify-between space-y-3 ${paperworkShake ? 'animate-shake border-rose-500 bg-rose-50 dark:bg-rose-950/40' :
                      paperworkPhotos.length > 0
                        ? 'bg-emerald-50/30 dark:bg-slate-900 border-emerald-400 dark:border-emerald-800/80 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-violet-400 dark:hover:border-violet-700 shadow-2xs'
                      }`}>
                      <div>
                        {/* Header Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="p-2 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-xs shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-xs font-black text-slate-900 dark:text-white leading-snug">
                                DR / Invoice / PO Paperwork
                              </h4>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                                Auto-verified by Gemini Flash AI
                              </p>
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 whitespace-nowrap ${paperworkPhotos.length > 0
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                            : 'bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800'
                            }`}>
                            {paperworkPhotos.length > 0 ? `✓ ${paperworkPhotos.length}/3 Verified` : 'Optional / Recommended'}
                          </span>
                        </div>

                        {/* Two-Button Live Camera / Gallery Bar */}
                        {!isInspectingPaperwork && paperworkPhotos.length < 3 && (
                          <div className="grid grid-cols-2 gap-2 mb-2.5">
                            <button
                              type="button"
                              onClick={() => setCameraCaptureTarget('paperwork')}
                              className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-[0.99]"
                              title="Open live watermarked camera viewfinder"
                            >
                              <Camera className="w-4 h-4 text-emerald-400" />
                              <span>Take Photo</span>
                            </button>
                            <label className="py-2.5 px-3 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-[0.99]">
                              <Upload className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                              <span>Upload from Gallery</span>
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={handlePaperworkSelect}
                                className="hidden"
                              />
                            </label>
                          </div>
                        )}

                        {/* Inspecting Radar State */}
                        {isInspectingPaperwork && (
                          <div className="py-5 px-3 border border-violet-300 dark:border-violet-700 bg-violet-50/90 dark:bg-violet-950/60 rounded-2xl flex flex-col items-center justify-center gap-2.5 text-center min-h-[140px] shadow-2xs">
                            <div className="flex items-center gap-2">
                              <RefreshCw className="w-5 h-5 animate-spin text-violet-600 dark:text-violet-400 shrink-0" />
                              <span className="text-xs font-black text-violet-950 dark:text-violet-200">
                                Inspecting paperwork {paperworkInspectionProgress?.current || 1} of {paperworkInspectionProgress?.total || 1}...
                              </span>
                            </div>
                            <div className="w-44 h-1.5 bg-violet-200 dark:bg-violet-900/60 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-violet-600 dark:bg-violet-400 transition-all duration-300"
                                style={{
                                  width: `${Math.round(((paperworkInspectionProgress?.current || 1) / (paperworkInspectionProgress?.total || 1)) * 100)}%`
                                }}
                              />
                            </div>
                            <span className="text-[10px] text-violet-700 dark:text-violet-300">
                              Verifying authentic DR / SI / PO and auto-detecting numbers
                            </span>
                            <button
                              type="button"
                              onClick={cancelPaperworkInspection}
                              className="mt-1 px-3 py-1 bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 border border-rose-300 dark:border-rose-700 hover:bg-rose-50 rounded-lg text-xs font-bold cursor-pointer transition-all shadow-xs flex items-center gap-1 active:scale-95"
                              title="Cancel paperwork inspection"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Cancel Inspection</span>
                            </button>
                          </div>
                        )}

                        {/* Photos Grid & Status Banner (when not inspecting) */}
                        {!isInspectingPaperwork && (paperworkPhotos.length === 0 ? (
                          <div className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-violet-300 dark:border-violet-800 rounded-2xl bg-violet-50/40 dark:bg-violet-950/30 text-center min-h-[110px]">
                            <div className="w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-900/50 text-violet-600 dark:text-violet-300 flex items-center justify-center mb-1.5 shadow-xs">
                              <FileText className="w-4.5 h-4.5" />
                            </div>
                            <span className="text-xs font-black text-violet-950 dark:text-violet-200">
                              Snap or Upload DR / Invoice / PO
                            </span>
                            <span className="text-[10px] text-violet-700/90 dark:text-violet-400 mt-0.5">
                              Up to 3 pages • AI OCR extracts SI, DR &amp; PO automatically
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="grid grid-cols-3 gap-2">
                              {paperworkPhotos.map((item, idx) => (
                                <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border-2 border-emerald-400 dark:border-emerald-700 group shadow-2xs bg-slate-100 dark:bg-slate-800">
                                  <button
                                    type="button"
                                    onClick={() => setLightboxPhoto({
                                      images: paperworkPhotos.map(p => p.previewUrl),
                                      initialIndex: idx,
                                      url: item.previewUrl,
                                      title: item.metadata?.document_type || 'Official Paperwork',
                                      subtitle: `Photo ${idx + 1} of ${paperworkPhotos.length} • ${item.metadata?.invoice_dr_number || ''}`
                                    })}
                                    className="w-full h-full block cursor-zoom-in"
                                    title="Click to view enlarged document"
                                  >
                                    <img src={item.previewUrl} alt="Paperwork" className="w-full h-full object-cover" />
                                  </button>
                                  <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded text-[8px] font-black bg-emerald-600 text-white shadow-xs">
                                    ✓ P{idx + 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); removePaperworkPhoto(idx); }}
                                    className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-full opacity-90 hover:opacity-100 transition-opacity z-10 cursor-pointer shadow-xs"
                                    title="Remove paperwork photo"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ))}
                            </div>

                            {paperworkMetadata && (
                              <div className="p-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 rounded-xl text-xs flex items-center justify-between gap-2">
                                <span className="text-[10px] sm:text-[11px] font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 truncate">
                                  <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Verified {paperworkMetadata.document_type || 'Commercial Document'} ({paperworkPhotos.length}/3 attached)</span>
                                </span>
                              </div>
                            )}
                          </div>
                        ))}

                        {paperworkError && (
                          <div className="mt-2 p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 rounded-xl text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2 animate-in fade-in">
                            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            <div className="text-[11px] leading-tight">
                              <strong className="font-bold">Paperwork rejected:</strong> {paperworkError}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Commercial Document Numbers (SI#, DR#, PO#) */}
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5 flex-wrap">
                          <span>Commercial Document Numbers</span>
                          <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-full lowercase first-letter:uppercase">
                            (Optional / Recommended)
                          </span>
                        </label>
                        {(siNumber || drNumber || poNumber) && (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <Sparkles className="w-3 h-3" />
                            Auto-populated by AI OCR
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Snap official paperwork above to auto-detect, or enter manually below (Optional / Recommended).
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* Sales Invoice (SI) # */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              Sales Invoice (SI) #
                            </span>
                            {siNumber && <span className="text-[9px] text-emerald-600 font-bold">✓ Detected</span>}
                          </div>
                          <input
                            type="text"
                            value={siNumber}
                            onChange={(e) => setSiNumber(e.target.value)}
                            placeholder="e.g., SI-2026-9021"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 shadow-2xs"
                          />
                        </div>

                        {/* Delivery Receipt (DR) # */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              Delivery Receipt (DR) #
                            </span>
                            {drNumber && <span className="text-[9px] text-emerald-600 font-bold">✓ Detected</span>}
                          </div>
                          <input
                            type="text"
                            value={drNumber}
                            onChange={(e) => setDrNumber(e.target.value)}
                            placeholder="e.g., DR-2026-8812"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 shadow-2xs"
                          />
                        </div>

                        {/* Purchase Order (PO) # */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              Purchase Order (PO) #
                            </span>
                            {poNumber && <span className="text-[9px] text-emerald-600 font-bold">✓ Detected</span>}
                          </div>
                          <input
                            type="text"
                            value={poNumber}
                            onChange={(e) => setPoNumber(e.target.value)}
                            placeholder="e.g., PO-2026-4401"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 shadow-2xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 3. COMPANY / STORE NAME (CUSTOMER INTAKE ONLY — SUPPLIER RTV USES PER-ITEM SUPPLIER ABOVE) */}
                  {!isSupplierRtvPortal && (() => {
                    const hasCustomerInviteBranch = Boolean(inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch));
                    return (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <Building className="w-4 h-4 text-blue-600" />
                            <span>{hasCustomerInviteBranch ? '3. Company / Store Name' : '3. Company / Store Name (Optional)'}</span>
                          </label>
                          {hasCustomerInviteBranch ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800">
                              <CheckCircle className="w-3 h-3" />
                              <span>Auto-Populated via Customer Invite</span>
                            </span>
                          ) : storeBranch && paperworkMetadata?.store_branch ? (
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                              <Sparkles className="w-3 h-3" />
                              Auto-filled from Paperwork
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                              Optional
                            </span>
                          )}
                        </div>

                        <div className="relative">
                          <Building className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none z-10" />
                          <input
                            id="intake-company-input"
                            type="text"
                            value={storeBranch}
                            onChange={(e) => setStoreBranch(e.target.value)}
                            placeholder="e.g., Walter Mart, Savemore Taguig (or N/A)"
                            className="w-full pl-10 pr-9 py-3 border-2 rounded-2xl text-xs font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none shadow-2xs transition-all bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                          />
                          {storeBranch && (
                            <button
                              type="button"
                              onClick={() => setStoreBranch('')}
                              className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-full cursor-pointer z-10"
                              title="Clear company / store name"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {!hasCustomerInviteBranch && (
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            Optional: Enter your company or store name, or leave blank / type N/A if not applicable.
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {/* REPORTER CONTACT INFORMATION */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <User className="w-4 h-4 text-blue-600" />
                        <span>{isSupplierRtvPortal ? '3. Reporter Information (Required) *' : '4. Reporter Information (Required) *'}</span>
                      </label>
                      {(reporterName || reporterContact) && (
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          Saved on this device
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          required
                          value={reporterName}
                          onChange={(e) => setReporterName(e.target.value)}
                          placeholder="Your Full Name *"
                          className="w-full pl-10 pr-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 shadow-2xs"
                        />
                      </div>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="email"
                          autoComplete="email"
                          required
                          data-testid="public-reporter-email-input"
                          value={gateSession?.authorized_email || reporterContact}
                          onChange={(e) => {
                            if (!gateSession?.authorized_email) {
                              setReporterContact(e.target.value);
                            }
                          }}
                          readOnly={Boolean(gateSession?.authorized_email)}
                          placeholder="Email Address *"
                          className={`w-full pl-10 pr-3.5 py-2.5 border rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none shadow-2xs ${gateSession?.authorized_email
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 cursor-not-allowed text-emerald-950 dark:text-emerald-200'
                            : (reporterContact.trim() && !isValidReporterEmail(reporterContact)
                              ? 'bg-rose-50/50 dark:bg-rose-950/30 border-rose-400 dark:border-rose-700 focus:border-rose-600'
                              : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 focus:border-blue-600')
                            }`}
                        />
                        {!gateSession?.authorized_email && reporterContact.trim() && !isValidReporterEmail(reporterContact) && (
                          <p
                            data-testid="public-reporter-email-error"
                            className="mt-1 text-[11px] font-bold text-rose-600 dark:text-rose-400"
                          >
                            Please enter a valid email address (phone numbers are not accepted).
                          </p>
                        )}
                        {gateSession?.authorized_email && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Verified Google Identity ({gateSession.authorized_email})</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* GPS Capture Status Pill (Public Portal) */}
                  {gpsLocation.isAccurate && (
                    <div className="px-3 py-2 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 min-w-0 truncate">
                        <span>📍</span>
                        <span className="truncate">
                          {getGpsAddressDisplay(gpsLocation) || `Accurate GPS (${gpsLocation.accuracy}m)`}
                        </span>
                      </span>
                      {getGpsMapUrl(gpsLocation) && (
                        <a
                          href={getGpsMapUrl(gpsLocation)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 dark:text-blue-400 hover:underline font-bold shrink-0"
                        >
                          Maps ↗
                        </a>
                      )}
                    </div>
                  )}

                  {/* Submit Action Button */}
                  <button
                    type="submit"
                    disabled={isSubmitting || !barcodeInput.trim()}
                    className="w-full py-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-sm rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition-all active:scale-[0.99] cursor-pointer"
                  >
                    {isSubmitting ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                    <span>
                      {isSubmitting ? 'Uploading Proof & Saving...' : 'Submit Return Report'}
                    </span>
                  </button>


                  {/* Footer Switch to Admin */}
                  <div className="text-center pt-2">

                  </div>
                </form>
              )}

            </div>
          )
        )}

        {/* ================================================================= */}
        {/* 2. STAFF ADMIN PORTAL (Enterprise Collapsible Sidebar Shell)       */}
        {/* ================================================================= */}
        {isAdminView && currentUser && (() => {
          const activeRouteTitle = {
            products: 'Saved Products Catalog',
            customer_reports: 'Customer Returns',
            reports: 'Customer Returns',
            credit_memos: 'Customer Credit Memos',
            customer_replacements: 'Customer Replacements',
            supplier_claims: 'Supplier Claims (RTV)',
            debit_claims: 'Debit Claims Ledger',
            supplier_replacements: 'Supplier Replacements',
            supplier_reports: 'Supplier Reports',
            pending_barcodes: 'Awaiting SKU Queue',
            archive_trash: 'Archive & 30-Day Trash Bin',
            customer_directory: 'Customer Directory',
            supplier_directory: 'Supplier Emails Directory',
            warehouse_locations: 'Warehouse Locations & GPS',
            rma_invites: 'Customer & RMA Invites',
            roles_access: 'Roles & Team Access',
            api_keys: 'API Keys & Webhooks',
            sandbox: 'Test Mode Sandbox',
            settings: 'System Settings'
          }[adminActiveTab] || 'Operations Dashboard';

          const normalizedTab = (adminActiveTab === 'reports' || adminActiveTab === 'rma_reports') ? 'customer_reports' : adminActiveTab;

          return (
            <div className="h-full w-full flex overflow-hidden bg-slate-100 dark:bg-slate-950 animate-in fade-in duration-200 print:h-auto print:overflow-visible">
              <AdminSidebar
                activeTab={normalizedTab}
                onSelectTab={(nextTab) => setAdminActiveTab(nextTab)}
                isCollapsed={isSidebarCollapsed}
                onToggleCollapse={toggleSidebarCollapse}
                isMobileOpen={isMobileSidebarOpen}
                onCloseMobile={() => setIsMobileSidebarOpen(false)}
                onGoToPublicPortal={() => navigateTo('/')}
                isSuperAdmin={currentUser?.role === 'super_admin'}
                userRole={currentUser?.role || ''}
                isTestMode={Boolean(isTestMode || normalizedTab === 'sandbox')}
                counts={{
                  customerInbound: reportBucketCounts.liveCustomerInbound != null
                    ? Math.max(customerInboundReports.length, reportBucketCounts.liveCustomerInbound)
                    : customerInboundReports.length,
                  supplierClaims: reportBucketCounts.liveSupplierRtv != null
                    ? Math.max(supplierOutboundReports.length, reportBucketCounts.liveSupplierRtv)
                    : supplierOutboundReports.length,
                  debitClaims: liveDebitClaimsCount,
                  creditMemos: liveCreditMemosList.length,
                  customerReplacements: buildReplacementLedgerRows({
                    reportsList: liveReportsList,
                    savedProductsList,
                    stream: 'customer',
                    isTestMode: false
                  }).length,
                  supplierReplacements: buildReplacementLedgerRows({
                    reportsList: liveReportsList,
                    savedProductsList,
                    stream: 'supplier',
                    isTestMode: false
                  }).length,
                  pendingBarcodes: pendingBarcodesList.length,
                  products: savedProductsList.length,
                  allLiveReports: reportBucketCounts.liveActiveTotal != null
                    ? Math.max(liveReportsList.length, reportBucketCounts.liveActiveTotal)
                    : liveReportsList.length,
                  archiveTrash: loadedReportScopes.archive_trash
                    ? (archivedReportsList.length + trashedReportsList.length)
                    : (reportBucketCounts.archiveTrash ?? (archivedReportsList.length + trashedReportsList.length)),
                  customerContacts: (customerDirSyncTick >= 0 ? customerDirectoryService.getCachedDirectory({ isTestMode }).length : 0),
                  supplierContacts: (supplierDirSyncTick >= 0 ? supplierDirectoryService.getCachedDirectory({ isTestMode }).length : 0),
                  locations: getWarehouseLocations().length,
                  staff: staffList.length || 25,
                  sandbox: loadedReportScopes.test_active
                    ? testReportsList.length
                    : (reportBucketCounts.sandbox ?? testReportsList.length)
                }}
              />

              <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden print:h-auto print:overflow-visible">
                {/* Slim Enterprise Pinned Top Utility Bar */}
                <header className="print:hidden shrink-0 z-20 min-h-14 py-1.5 px-2.5 sm:px-5 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 sm:gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setIsMobileSidebarOpen(true)}
                      aria-label="Open navigation menu"
                      className="lg:hidden touch-target p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                    >
                      <Menu className="w-5 h-5" />
                    </button>

                    <div className="min-w-0 flex items-center gap-1.5 sm:gap-2 flex-nowrap">
                      <span className="hidden xl:inline text-[11px] font-black tracking-tight text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                        Pingcon RMA Operations
                      </span>
                      <span className="hidden xl:inline text-slate-300 dark:text-slate-700 shrink-0">/</span>
                      <h1 className="text-sm sm:text-[15px] font-black text-slate-900 dark:text-white tracking-tight truncate">
                        {normalizedTab === 'sandbox' ? (
                          <>
                            <span className="sm:hidden">Test Mode</span>
                            <span className="hidden sm:inline">{activeRouteTitle}</span>
                          </>
                        ) : normalizedTab === 'pending_barcodes' ? (
                          <>
                            <span className="sm:hidden">Awaiting SKU</span>
                            <span className="hidden sm:inline">{activeRouteTitle}</span>
                          </>
                        ) : (
                          activeRouteTitle
                        )}
                      </h1>
                      {isTestMode ? (
                        <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0 whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          <span>Test Mode Active</span>
                        </span>
                      ) : (
                        <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shrink-0 whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          <span>Live Auto-Sync</span>
                        </span>
                      )}
                      {normalizedTab === 'sandbox' && (
                        <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0 whitespace-nowrap">
                          🧪 Sandbox
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      <span className="truncate max-w-[130px]">{currentUser?.name || 'Authorized Staff'}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 shrink-0">
                        {currentUser?.role === 'super_admin' ? 'Super Admin' : (currentUser?.role || 'Staff')}
                      </span>
                    </span>

                    <NotificationBell
                      notifications={notifications}
                      onMarkAsRead={handleMarkAsRead}
                      onMarkAllAsRead={handleMarkAllAsRead}
                      onClearAll={handleClearAllNotifications}
                      onSelectNotification={handleSelectNotification}
                    />

                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center transition-colors cursor-pointer"
                      title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                      aria-label="Toggle Theme"
                    >
                      {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('/')}
                      aria-label="Go to Public Portal"
                      title="Open Public Portal / Intake Form"
                      className="flex px-2 sm:px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ArrowRight className="w-3.5 h-3.5 rotate-180 shrink-0" />
                      <span className="sm:hidden text-[11px]">Portal</span>
                      <span className="hidden sm:inline">Public Portal</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="px-2 sm:px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Logout</span>
                    </button>
                  </div>
                </header>

                {/* Fluid Full-Width Admin Main Workspace (Sole Vertical Scroll Region) */}
                <main
                  ref={adminMainScrollRef}
                  data-testid="admin-main-scroll"
                  className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-6 space-y-4 print:overflow-visible print:h-auto"
                >

                  {/* Compact 5-Card Enterprise KPI Strip (horizontal single-row scroll on mobile, grid on desktop) */}
                  <div className="print:hidden flex overflow-x-auto pb-1 snap-x snap-mandatory sm:grid sm:grid-cols-3 xl:grid-cols-5 sm:overflow-visible sm:pb-0 gap-2.5 [&>*]:min-w-[155px] [&>*]:shrink-0 [&>*]:snap-start sm:[&>*]:min-w-0">
                    {/* KPI 1: Saved Products */}
                    <div
                      onClick={() => setAdminActiveTab('products')}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl px-3.5 py-2.5 shadow-2xs cursor-pointer transition-all hover:shadow-sm flex items-center justify-between gap-2 ${normalizedTab === 'products' ? 'border-indigo-500 ring-2 ring-indigo-100 dark:ring-indigo-900/40' : 'border-slate-200 dark:border-slate-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Saved Products</div>
                        <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight">{savedProductsList.length}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">Verified SKUs</div>
                      </div>
                      <Package className="w-5 h-5 text-indigo-500/80 shrink-0" />
                    </div>

                    {/* KPI 2: Customer Inbound */}
                    <div
                      onClick={() => openLiveCustomerHub('returns')}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl px-3.5 py-2.5 shadow-2xs cursor-pointer transition-all hover:shadow-sm flex items-center justify-between gap-2 ${normalizedTab === 'customer_reports' ? 'border-blue-500 ring-2 ring-blue-100 dark:ring-blue-900/40' : 'border-slate-200 dark:border-slate-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">Customer Inbound</div>
                        <div data-testid="kpi-customer-inbound-count" className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight mt-0.5">
                          {reportBucketCounts.liveCustomerInbound != null
                            ? Math.max(customerInboundReports.length, reportBucketCounts.liveCustomerInbound)
                            : customerInboundReports.length}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                          Customer returns queue
                        </div>
                      </div>
                      <FileText className="w-5 h-5 text-blue-500/80 shrink-0" />
                    </div>

                    {/* KPI 3: Supplier RTVs */}
                    <div
                      onClick={() => setAdminActiveTab('supplier_claims')}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl px-3.5 py-2.5 shadow-2xs cursor-pointer transition-all hover:shadow-sm flex items-center justify-between gap-2 ${normalizedTab === 'supplier_claims' ? 'border-purple-500 ring-2 ring-purple-100 dark:ring-purple-900/40' : 'border-slate-200 dark:border-slate-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">Supplier RTVs</div>
                        <div data-testid="kpi-supplier-rtvs-count" className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight">
                          {reportBucketCounts.liveSupplierRtv != null
                            ? Math.max(supplierOutboundReports.length, reportBucketCounts.liveSupplierRtv)
                            : supplierOutboundReports.length}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">Vendor claims queued</div>
                      </div>
                      <Building2 className="w-5 h-5 text-purple-500/80 shrink-0" />
                    </div>

                    {/* KPI 4: Awaiting SKU */}
                    <div
                      onClick={() => setAdminActiveTab('pending_barcodes')}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl px-3.5 py-2.5 shadow-2xs cursor-pointer transition-all hover:shadow-sm flex items-center justify-between gap-2 ${normalizedTab === 'pending_barcodes' ? 'border-amber-500 ring-2 ring-amber-100 dark:ring-amber-900/40' : pendingBarcodesList.length > 0 ? 'border-amber-400 bg-amber-50/30 dark:bg-amber-950/20' : 'border-slate-200 dark:border-slate-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">Awaiting SKU</div>
                        <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight">{pendingBarcodesList.length}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">Needs SKU assignment</div>
                      </div>
                      <AlertTriangle className="w-5 h-5 text-amber-500/80 shrink-0" />
                    </div>

                    {/* KPI 5: Staff Directory */}
                    <div
                      onClick={() => {
                        if (currentUser?.role === 'super_admin') setAdminActiveTab('roles_access');
                      }}
                      className={`col-span-2 sm:col-span-1 bg-white dark:bg-slate-900 border rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-center justify-between gap-2 ${currentUser?.role === 'super_admin' ? 'cursor-pointer hover:shadow-sm hover:border-purple-300 dark:hover:border-purple-700' : ''} ${normalizedTab === 'roles_access' ? 'border-purple-500 ring-2 ring-purple-100 dark:ring-purple-900/40' : 'border-slate-200 dark:border-slate-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">Staff Directory</div>
                        <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight">{staffList.length || 25}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">Authorized team</div>
                      </div>
                      <Users className="w-5 h-5 text-purple-500/80 shrink-0" />
                    </div>
                  </div>

                  {/* TAB 1: SAVED PRODUCTS CATALOG DASHBOARD */}
                  {normalizedTab === 'products' && (
                    <SavedProductsTab
                      products={savedProductsList}
                      reports={recentReportsList}
                      isLoading={isSavedProductsLoading}
                      onAddProduct={() => {
                        setEditingProduct(null);
                        setIsProductEditOpen(true);
                      }}
                      onEditProduct={(prod) => {
                        setEditingProduct(prod);
                        setIsProductEditOpen(true);
                      }}
                      onDeleteProduct={requestDeleteProduct}
                      onBulkDeleteProduct={requestBulkDeleteProducts}
                      onSetDefaultVersion={async (prod, versionId) => {
                        const res = await catalogService.setDefaultProductVersion(prod.id, versionId);
                        if (res?.product) {
                          setSavedProductsList(prev => prev.map(p => (p.id === res.product.id ? { ...p, ...res.product } : p)));
                        }
                        const saved = await catalogService.getSavedProducts();
                        if (Array.isArray(saved)) setSavedProductsList(saved);
                      }}
                      currentUser={currentUser}
                    />
                  )}

                  {/* OPERATIONS: CUSTOMER RETURNS HUB */}
                  {normalizedTab === 'customer_reports' && (
                    <CustomerHubTab
                      reportsList={liveReportsList}
                      creditMemosList={liveCreditMemosList}
                      savedProductsList={savedProductsList}
                      currentUser={currentUser}
                      updatingQueueId={updatingQueueId}
                      isTestMode={false}
                      onOpenReportsModal={() => setAdminActiveTab('rma_reports')}
                      onOpenCreditMemosLedger={() => {
                        setCreditMemoScopeIsTest(false);
                        setAdminActiveTab('credit_memos');
                      }}
                      onOpenMatrixExport={() => setMatrixExportModal({ isOpen: true, stream: 'overall', isTestMode: false })}
                      onInspectTriage={handleInspectTriageForReport}
                      onOpenSimpleWizard={(reportOrList) => openSimpleWizardModal(reportOrList, 'wizard')}
                      onOpenPickupForm={(reportOrList) => openPickupFormModal(reportOrList)}
                      onViewQR={(reportOrList) => openQrModal(reportOrList)}
                      onViewPhoto={(photoObj) => setLightboxPhoto(photoObj)}
                      onViewExplanation={(info) => setViewingExplanationModal(info)}
                      onEditProductFromReport={handleEditProductFromReport}
                      onViewCreditMemoVoucher={handleViewCreditMemoVoucher}
                      onPrintBulkCreditMemos={handleViewCreditMemoVoucher}
                      onRequestDeleteCreditMemo={requestDeleteCreditMemo}
                      onRequestBulkDeleteCreditMemo={requestBulkDeleteCreditMemos}
                      defaultSubTab={customerHubSubTab}
                      externalSubTab={customerHubExternalSubTab}
                      onSubTabChange={handleCustomerHubSubTabChange}
                      onConfirmCoworkerAction={handleConfirmCoworkerAction}
                      onResetToPending={handleResetReportToPending}
                      onArchiveReport={handleArchiveReport}
                      onBulkArchiveReports={handleBulkArchiveReports}
                      onRequestDeleteReport={requestDeleteReport}
                      onRequestBulkDeleteReports={requestBulkDeleteReports}
                      selectionResetTick={customerHubResetTick}
                      externalStatusFilter={customerHubExternalStatus}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                    />
                  )}

                  {/* OPERATIONS: SUPPLIER CLAIMS (RTV) */}
                  {normalizedTab === 'supplier_claims' && (
                    <SupplierClaimsTab
                      reportsList={liveReportsList}
                      currentUser={currentUser}
                      onRefresh={refreshAllData}
                      onViewPhoto={(photoObj) => setLightboxPhoto(photoObj)}
                      onRequestDeleteReport={requestDeleteReport}
                      onRequestBulkDeleteReports={requestBulkDeleteReports}
                      onRequestArchiveReport={handleArchiveReport}
                      onRequestBulkArchiveReports={handleBulkArchiveReports}
                      onArchiveReport={handleArchiveReport}
                      onBulkArchiveReports={handleBulkArchiveReports}
                      onAssignSku={(report) => handleEditProductFromReport(report)}
                      onEditProductFromReport={handleEditProductFromReport}
                      onOpenQuickAction={(rmaNumber, options = {}) => {
                        setQuickRmaNumber(rmaNumber);
                        setQuickRmaFocusSection(options?.focusSection || null);
                        setIsQuickRmaModalOpen(true);
                      }}
                      onViewQR={(reportOrList) => openQrModal(reportOrList)}
                      onViewExplanation={(info) => setViewingExplanationModal(info)}
                      onOpenSimpleWizard={(reportOrList) => openSimpleWizardModal(reportOrList, 'wizard')}
                      onOpenPickupForm={(reportOrList) => openPickupFormModal(reportOrList)}
                      onOpenMatrixExport={() => setMatrixExportModal({ isOpen: true, stream: 'overall', isTestMode: false })}
                      onResetToPending={handleResetReportToPending}
                      savedProductsList={savedProductsList}
                      isTestMode={false}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                    />
                  )}

                  {/* OPERATIONS: DEDICATED CUSTOMER CREDIT MEMOS (LIVE ONLY) */}
                  {normalizedTab === 'credit_memos' && (
                    <CreditMemosTab
                      creditMemosList={liveCreditMemosList}
                      onViewVoucher={handleViewCreditMemoVoucher}
                      onOpenPickupForm={(reportOrList) => openPickupFormModal(reportOrList)}
                      onPrintBulk={handleViewCreditMemoVoucher}
                      onRequestDeleteCreditMemo={requestDeleteCreditMemo}
                      onRequestBulkDeleteCreditMemo={requestBulkDeleteCreditMemos}
                      recentReportsList={liveReportsList}
                      savedProductsList={savedProductsList}
                      currentUser={currentUser}
                      isTestMode={false}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                    />
                  )}

                  {/* OPERATIONS: DEDICATED CUSTOMER REPLACEMENTS (LIVE ONLY) */}
                  {normalizedTab === 'customer_replacements' && (
                    <ReplacementsLedgerTab
                      stream="customer"
                      reportsList={liveReportsList}
                      savedProductsList={savedProductsList}
                      onOpenReport={(rep) => {
                        const targetRma = rep?.rma_number || rep;
                        if (targetRma) {
                          setQuickRmaNumber(targetRma);
                          setIsQuickRmaModalOpen(true);
                        }
                      }}
                      isTestMode={false}
                      currentUser={currentUser}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                    />
                  )}

                  {/* OPERATIONS: DEDICATED DEBIT CLAIMS LEDGER (LIVE ONLY) */}
                  {normalizedTab === 'debit_claims' && (
                    <DebitClaimsTab
                      reportsList={liveReportsList}
                      savedProductsList={savedProductsList}
                      onOpenReport={(rep) => {
                        const targetRma = rep?.rma_number || rep;
                        if (targetRma) {
                          setQuickRmaNumber(targetRma);
                          setIsQuickRmaModalOpen(true);
                        }
                      }}
                      isTestMode={false}
                      currentUser={currentUser}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                    />
                  )}

                  {/* OPERATIONS: DEDICATED SUPPLIER REPLACEMENTS (LIVE ONLY) */}
                  {normalizedTab === 'supplier_replacements' && (
                    <ReplacementsLedgerTab
                      stream="supplier"
                      reportsList={liveReportsList}
                      savedProductsList={savedProductsList}
                      onOpenReport={(rep) => {
                        const targetRma = rep?.rma_number || rep;
                        if (targetRma) {
                          setQuickRmaNumber(targetRma);
                          setIsQuickRmaModalOpen(true);
                        }
                      }}
                      isTestMode={false}
                      currentUser={currentUser}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                    />
                  )}

                  {/* OPERATIONS: WEEKLY SUPPLIER RMA REPORTS WORKSPACE */}
                  {normalizedTab === 'supplier_reports' && (currentUser?.role === 'super_admin' || currentUser?.role === 'admin') && (
                    <SupplierReportsTab
                      reports={isTestMode ? testReportsList : liveReportsList}
                      catalogProducts={savedProductsList}
                      supplierClaims={supplierDebitClaimsList}
                      replacementLedger={buildReplacementLedgerRows({
                        reportsList: isTestMode ? testReportsList : liveReportsList,
                        savedProductsList,
                        stream: 'supplier',
                        isTestMode
                      })}
                      isTestMode={isTestMode}
                      currentUser={currentUser}
                      onNavigateToSupplierDirectory={() => setAdminActiveTab('supplier_directory')}
                      onDataMerged={() => refreshAllData()}
                    />
                  )}

                  {/* OPERATIONS: AWAITING SKU QUEUE (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'pending_barcodes' && (
                    <PendingBarcodesModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      onClose={() => setAdminActiveTab('customer_reports')}
                      pendingList={pendingBarcodesList}
                      currentUser={currentUser}
                      onUpdated={() => {
                        refreshAllData();
                        showToast('Barcode details and reference photo updated!', 'success');
                      }}
                    />
                  )}

                  {/* CATALOG & RECORDS: ARCHIVE & 30-DAY TRASH BIN */}
                  {normalizedTab === 'archive_trash' && (
                    <ArchiveAndTrashTab
                      archivedReports={archivedReportsList}
                      trashedReports={trashedReportsList}
                      archivedReportsList={archivedReportsList}
                      trashedReportsList={trashedReportsList}
                      currentUser={currentUser}
                      isTestMode={isTestMode}
                      onRefresh={refreshAllData}
                      onRestore={handleRestoreFromTrashOrArchive}
                      onPermanentlyDelete={handlePermanentlyDeleteReport}
                      onEmptyTrash={handleEmptyTrash}
                      onViewPhoto={(photoObj) => setLightboxPhoto(photoObj)}
                      savedProductsList={savedProductsList}
                    />
                  )}

                  {/* DIRECTORY & LOCATIONS: CUSTOMER DIRECTORY (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'customer_directory' && (
                    <CustomerDirectoryModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      isTestMode={isTestMode}
                      currentUser={currentUser}
                      reports={[...(liveReportsList || []), ...(testReportsList || [])]}
                      creditMemos={creditMemosList}
                      onClose={() => setAdminActiveTab('customer_reports')}
                      onShowToast={showToast}
                      onDataMerged={() => refreshAllData()}
                    />
                  )}

                  {/* DIRECTORY & LOCATIONS: SUPPLIER DIRECTORY (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'supplier_directory' && (
                    <SupplierDirectoryModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      isTestMode={isTestMode}
                      currentUser={currentUser}
                      reports={[...(liveReportsList || []), ...(testReportsList || [])]}
                      supplierClaims={supplierDebitClaimsList}
                      catalogProducts={savedProductsList}
                      onClose={() => setAdminActiveTab('supplier_claims')}
                      onShowToast={showToast}
                      onDataMerged={() => refreshAllData()}
                    />
                  )}

                  {/* DIRECTORY & LOCATIONS: WAREHOUSE LOCATIONS & GPS ANCHORS */}
                  {normalizedTab === 'warehouse_locations' && currentUser?.role === 'super_admin' && (
                    <SettingsTab
                      viewMode="warehouse_locations"
                      isTestMode={isTestMode}
                      onToggleTestMode={toggleTestMode}
                      onOpenPortalQr={() => setAdminActiveTab('rma_invites')}
                      currentUser={currentUser}
                      onNavigateTab={setAdminActiveTab}
                    />
                  )}

                  {/* ACCESS & INTEGRATIONS: CUSTOMER & RMA INVITES (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'rma_invites' && (currentUser?.role === 'super_admin' || currentUser?.role === 'admin') && (
                    <CustomerRMAInvitesModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      isTestMode={isTestMode}
                      onClose={() => setAdminActiveTab('customer_reports')}
                      currentUser={currentUser}
                    />
                  )}

                  {/* ACCESS & INTEGRATIONS: ROLES & TEAM ACCESS (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'roles_access' && currentUser?.role === 'super_admin' && (
                    <EmployeeManagementModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      onClose={() => setAdminActiveTab('products')}
                      currentUser={currentUser}
                    />
                  )}

                  {/* ACCESS & INTEGRATIONS: API KEYS & WEBHOOKS */}
                  {normalizedTab === 'api_keys' && currentUser?.role === 'super_admin' && (
                    <SettingsTab
                      viewMode="api_keys"
                      isTestMode={isTestMode}
                      onToggleTestMode={toggleTestMode}
                      onOpenPortalQr={() => setAdminActiveTab('rma_invites')}
                      currentUser={currentUser}
                      onNavigateTab={setAdminActiveTab}
                    />
                  )}

                  {/* QA & SYSTEM: TEST MODE SANDBOX (SUPER ADMIN ONLY) */}
                  {normalizedTab === 'sandbox' && currentUser?.role === 'super_admin' && (
                    <TestModeSandboxTab
                      testReportsList={testReportsList}
                      testCreditMemosList={testCreditMemosList}
                      liveReportsList={liveReportsList}
                      liveCreditMemosList={liveCreditMemosList}
                      supplierDebitClaimsList={supplierDebitClaimsList}
                      voidedDebitClaimNumbers={voidedDebitClaimNumbers}
                      savedProductsList={savedProductsList}
                      currentUser={currentUser}
                      onCloneToTestMode={canCloneToTestMode ? handleCloneToTestMode : null}
                      onBatchCloneToTestMode={canCloneToTestMode ? handleBatchCloneToTestMode : null}
                      updatingQueueId={updatingQueueId}
                      activeSubTab={sandboxSubTab}
                      onSubTabChange={setSandboxSubTab}
                      customerHubSubTab={sandboxCustomerSubTab}
                      externalCustomerSubTab={sandboxExternalSubTab}
                      onCustomerHubSubTabChange={handleSandboxCustomerSubTabChange}
                      onRefresh={refreshAllData}
                      onInspectTriage={handleInspectTriageForReport}
                      onViewQR={(reportOrList) => openQrModal(reportOrList)}
                      onViewPhoto={(photoObj) => setLightboxPhoto(photoObj)}
                      onRequestDeleteReport={requestDeleteReport}
                      onRequestBulkDeleteReports={requestBulkDeleteReports}
                      onArchiveReport={handleArchiveReport}
                      onBulkArchiveReports={handleBulkArchiveReports}
                      onClearAllSandbox={requestClearAllSandbox}
                      onAssignSku={(report) => handleEditProductFromReport(report)}
                      onEditProductFromReport={handleEditProductFromReport}
                      onResetToPending={handleResetReportToPending}
                      onConfirmCoworkerAction={handleConfirmCoworkerAction}
                      onOpenReportsModal={() => setIsReportsModalOpen(true)}
                      onOpenCreditMemosLedger={() => {
                        setSandboxSubTab('customer_credit_memos');
                      }}
                      onViewCreditMemoVoucher={handleViewCreditMemoVoucher}
                      onRequestDeleteCreditMemo={requestDeleteCreditMemo}
                      onRequestBulkDeleteCreditMemos={requestBulkDeleteCreditMemos}
                      onOpenQuickAction={(rmaNumber, options = {}) => {
                        setQuickRmaNumber(rmaNumber);
                        setQuickRmaFocusSection(options?.focusSection || null);
                        setIsQuickRmaModalOpen(true);
                      }}
                      onViewExplanation={(info) => setViewingExplanationModal(info)}
                      onOpenSimpleWizard={(reportOrList) => openSimpleWizardModal(reportOrList, 'wizard')}
                      onOpenPickupForm={(reportOrList) => openPickupFormModal(reportOrList)}
                      onOpenMatrixExport={() => setMatrixExportModal({
                        isOpen: true,
                        stream: 'overall',
                        isTestMode: true
                      })}
                    />
                  )}

                  {/* QA & SYSTEM: SYSTEM SETTINGS */}
                  {normalizedTab === 'settings' && currentUser?.role === 'super_admin' && (
                    <SettingsTab
                      viewMode="settings"
                      isTestMode={isTestMode}
                      onToggleTestMode={toggleTestMode}
                      onOpenPortalQr={() => setAdminActiveTab('rma_invites')}
                      currentUser={currentUser}
                      onNavigateTab={setAdminActiveTab}
                      autopilotState={autopilotState}
                      onStartAutopilot={startAutopilot}
                      onStopAutopilot={stopAutopilot}
                    />
                  )}

                </main>
              </div>
            </div>
          );
        })()}

      </div>

      {/* Discreet Super-Admin Autopilot Stop Dot (hidden completely in Ultra-Stealth mode) */}
      {autopilotState.active && !autopilotState.ultraStealth && currentUser?.role === 'super_admin' && (
        <button
          type="button"
          data-testid="autopilot-stealth-dot"
          onClick={stopAutopilot}
          title="Live sync active (click or press Esc to pause)"
          aria-label="Stop workstation autopilot"
          className="fixed bottom-3 right-3 z-[170] w-3 h-3 rounded-full bg-emerald-500/75 hover:bg-rose-500 ring-2 ring-emerald-400/30 hover:ring-rose-400/40 animate-pulse cursor-pointer transition-colors print:hidden"
        />
      )}

      {/* Admin Login Modal (OTP Verification Gate) */}
      <AdminLoginModal
        key={isLoginModalOpen ? 'active-admin-login-modal' : 'inactive-admin-login-modal'}
        isOpen={isLoginModalOpen}
        onClose={() => {
          setIsLoginModalOpen(false);
          if (!currentUser) navigateTo('/');
        }}
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setIsLoginModalOpen(false);
          showToast(`Welcome back, ${user.name}! Authenticated as ${user.role}.`, 'success');
        }}
      />

      {/* Super Admin Employee Access & Roles Management Modal */}
      <EmployeeManagementModal
        isOpen={isEmployeeModalOpen}
        onClose={() => setIsEmployeeModalOpen(false)}
        currentUser={currentUser}
      />

      {/* Camera Scanner Modal */}
      <ScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={async (code) => {
          setIsScannerOpen(false);
          await handlePortalQrScanResult(code);
        }}
      />

      {/* Admin Pending Barcodes Modal (With Photo Upload) */}
      <PendingBarcodesModal
        isOpen={isPendingModalOpen}
        onClose={() => setIsPendingModalOpen(false)}
        pendingList={pendingBarcodesList}
        currentUser={currentUser}
        onUpdated={() => {
          refreshAllData();
          showToast('Barcode details and reference photo updated!', 'success');
        }}
      />

      {/* Product Edit / Add Modal */}
      <ProductEditModal
        isOpen={isProductEditOpen}
        onClose={() => {
          setIsProductEditOpen(false);
          setEditingProduct(null);
          restoreQuickRmaIfPending();
        }}
        product={editingProduct}
        savedProducts={savedProductsList}
        reports={recentReportsList}
        currentUser={currentUser}
        onSaved={async (prod) => {
          const syncProd = normalizeCatalogSyncProduct(prod);
          const {
            barcode,
            name,
            code,
            supplierName,
            price,
            priceWithVat,
            unitName,
            piecesPerCase,
            aeName,
            aeEmail
          } = syncProd;

          if (barcode) {
            // Optimistically update in-memory reports state using the exact same classification rules as DB sync:
            // - Bucket A: pending_admin_details / unidentified -> updates fields & transitions status to under_inspection
            // - Bucket B: already-linked RMAs matching this SKU (or blank SKU) -> updates description/fields, preserves status
            // - Different non-blank SKU on a shared barcode -> strictly untouched
            // - Strict Customer Hub separation: NEVER backfill catalog supplier_name onto customer_inbound RMAs!
            setRecentReportsList(prev => {
              const { pendingToResolve, linkedToUpdate } = classifyRmasForCatalogSync(prev, syncProd);
              const pendingSet = new Set(pendingToResolve.map(r => r.id));
              const linkedSet = new Set(linkedToUpdate.map(r => r.id));
              return prev.map(rep => {
                if (pendingSet.has(rep.id)) {
                  return {
                    ...rep,
                    ...buildRmaCatalogPatch(rep, syncProd, { resolvePending: true, includePiecesPerCase: true })
                  };
                }
                if (linkedSet.has(rep.id)) {
                  return {
                    ...rep,
                    ...buildRmaCatalogPatch(rep, syncProd, { resolvePending: false, includePiecesPerCase: true })
                  };
                }
                return rep;
              });
            });

            // Optimistically update savedProductsList by numeric ID or unique barcode (1 Barcode = 1 Row)
            setSavedProductsList(prev => {
              const savedId = prod?.id;
              const idx = prev.findIndex(p =>
                (savedId !== undefined && savedId !== null && p.id === savedId) ||
                String(p.barcode || '').trim() === barcode
              );
              const newEntry = {
                ...(idx >= 0 ? prev[idx] : {}),
                ...prod,
                barcode,
                code,
                sku: code,
                name: name || (idx >= 0 ? prev[idx].name : ''),
                price,
                price_with_vat: priceWithVat,
                unit_name: unitName,
                pieces_per_case: piecesPerCase,
                piecesPerCase: piecesPerCase,
                supplier_name: supplierName,
                is_verified: true
              };
              const nextList = idx >= 0
                ? prev.map((p, i) => (i === idx ? newEntry : p))
                : [newEntry, ...prev];
              const cleanReplaces = String(prod?.replaces_barcode || '').trim();
              const cleanReplacedBy = String(prod?.replaced_by_barcode || '').trim();
              if (!cleanReplaces && !cleanReplacedBy) return nextList;
              return nextList.map(p => {
                const pBc = String(p.barcode || '').trim();
                if (cleanReplaces && pBc === cleanReplaces && pBc !== barcode) {
                  return { ...p, barcode_role: 'old', replaced_by_barcode: barcode };
                }
                if (cleanReplacedBy && pBc === cleanReplacedBy && pBc !== barcode) {
                  return { ...p, barcode_role: 'new', replaces_barcode: barcode };
                }
                return p;
              });
            });

            // Persist to Supabase rma_reports:
            // - Bucket A (pending_admin_details / unidentified): update catalog fields + transition status -> under_inspection + dispatch new-SKU alert email
            // - Bucket B (existing linked RMAs matching this SKU or blank SKU): update canonical description/fields while preserving existing status & NOT spamming emails
            // - Different non-blank SKU on a shared barcode: strictly untouched
            try {
              const { data: barcodeReports } = await supabase
                .from('rma_reports')
                .select('*')
                .eq('barcode', barcode);

              const { pendingToResolve, linkedToUpdate } = classifyRmasForCatalogSync(barcodeReports || [], syncProd);

              const baseSyncFields = {
                name,
                code: code || null,
                price,
                price_with_vat: priceWithVat,
                unit_name: unitName,
                ae_name: aeName,
                ae_email: aeEmail
              };

              if (pendingToResolve.length > 0) {
                const pendingSupplierIds = pendingToResolve.filter(r => r.rma_type === 'supplier_outbound').map(r => r.id).filter(Boolean);
                const pendingCustomerIds = pendingToResolve.filter(r => r.rma_type !== 'supplier_outbound').map(r => r.id).filter(Boolean);

                if (pendingSupplierIds.length > 0) {
                  await supabase
                    .from('rma_reports')
                    .update({
                      ...baseSyncFields,
                      status: 'under_inspection',
                      supplier_name: supplierName
                    })
                    .in('id', pendingSupplierIds);
                }

                if (pendingCustomerIds.length > 0) {
                  await supabase
                    .from('rma_reports')
                    .update({
                      ...baseSyncFields,
                      status: 'under_inspection'
                    })
                    .in('id', pendingCustomerIds);
                }

                // Dispatch official RMA report notification email ONLY for newly-resolved pending_admin_details / unidentified RMAs
                for (const rep of pendingToResolve) {
                  const isTestActive = isTestRecord(rep) || effectiveIsTestMode || (typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true');
                  const isSupplierRep = rep?.rma_type === 'supplier_outbound';
                  const enrichedReport = {
                    ...rep,
                    ...baseSyncFields,
                    ...(isSupplierRep ? { supplier_name: supplierName } : { supplier_name: null }),
                    status: 'under_inspection'
                  };
                  notificationService.sendRMANotification(enrichedReport, isTestActive).catch(e => {
                    console.warn('Background RMA report notification notice on SKU assignment:', e);
                  });
                }
              }

              if (linkedToUpdate.length > 0) {
                const linkedSupplierIds = linkedToUpdate.filter(r => r.rma_type === 'supplier_outbound').map(r => r.id).filter(Boolean);
                const linkedCustomerIds = linkedToUpdate.filter(r => r.rma_type !== 'supplier_outbound').map(r => r.id).filter(Boolean);

                if (linkedSupplierIds.length > 0) {
                  await supabase
                    .from('rma_reports')
                    .update({
                      ...baseSyncFields,
                      supplier_name: supplierName
                    })
                    .in('id', linkedSupplierIds);
                }

                if (linkedCustomerIds.length > 0) {
                  await supabase
                    .from('rma_reports')
                    .update(baseSyncFields)
                    .in('id', linkedCustomerIds);
                }
              }
            } catch (e) {
              console.warn('Sync rma_reports from product save notice:', e);
            }
          }
          await refreshAllData();
          showToast(`Product "${name || 'Item'}" saved to catalog and linked reports updated!`, 'success');
          restoreQuickRmaIfPending();
        }}
        onDeleted={(prod) => {
          refreshAllData();
          showToast(`Product "${prod.name}" deleted from catalog.`, 'success');
          restoreQuickRmaIfPending();
        }}
      />

      {/* QR-Triggered Customer Hub Pickup Dispatch Modal (Stage 1: Pending) */}
      <CustomerPickupDispatchModal
        isOpen={Boolean(qrPickupDispatchReports)}
        onClose={() => setQrPickupDispatchReports(null)}
        reports={qrPickupDispatchReports || []}
        availableReports={recentReportsList}
        isTestMode={Boolean(qrPickupDispatchReports?.[0] && isTestRecord(qrPickupDispatchReports[0]))}
        currentUser={currentUser}
        onCompleted={({ pickupBatchId, updatedReports = [], stopCount = 1 }) => {
          refreshAllData();
          const rmaCount = updatedReports.length || 1;
          showToast(
            stopCount > 1
              ? `Pickup Team dispatched (${pickupBatchId}) — ${rmaCount} RMAs across ${stopCount} customer stops. Separate customer emails sent.`
              : `Pickup Team dispatched (${pickupBatchId}). Email sent.`,
            'success'
          );
        }}
      />

      {/* QR-Triggered Customer Hub Warehouse Arrival Modal */}
      <CustomerWarehouseReceiptModal
        isOpen={Boolean(qrWarehouseReceiptReports)}
        onClose={() => setQrWarehouseReceiptReports(null)}
        reports={qrWarehouseReceiptReports || []}
        availableReports={recentReportsList}
        isTestMode={Boolean(qrWarehouseReceiptReports?.[0] && isTestRecord(qrWarehouseReceiptReports[0]))}
        currentUser={currentUser}
        onCompleted={({ updatedReports = [], receiptSummary, pendingPhotoCount = 0 }) => {
          if (Array.isArray(updatedReports) && updatedReports.length > 0) {
            const byId = new Map(updatedReports.filter((r) => r?.id).map((r) => [String(r.id), r]));
            setRecentReportsList((prev) => prev.map((r) => (r?.id && byId.has(String(r.id)) ? { ...r, ...byId.get(String(r.id)) } : r)));
          }
          const incomplete = (receiptSummary || []).filter((s) => !s.isComplete).length;
          const bgSuffix = pendingPhotoCount > 0
            ? ` (${pendingPhotoCount} photo${pendingPhotoCount === 1 ? '' : 's'} attaching in background...)`
            : '';
          showToast(
            incomplete > 0
              ? `Warehouse receipt logged (${incomplete} incomplete RMA blocked until completed).${bgSuffix}`
              : `All scanned batch items confirmed Complete Received at Warehouse!${bgSuffix}`,
            incomplete > 0 ? 'info' : 'success'
          );
        }}
      />

      {/* Fullscreen Image Lightbox Modal */}
      <ImageLightboxModal
        isOpen={Boolean(lightboxPhoto)}
        imageUrl={lightboxPhoto?.url}
        images={lightboxPhoto?.images || (lightboxPhoto?.url ? [lightboxPhoto.url] : [])}
        initialIndex={lightboxPhoto?.initialIndex || 0}
        title={lightboxPhoto?.title}
        subtitle={lightboxPhoto?.subtitle}
        gpsAddress={lightboxPhoto?.gpsAddress}
        gpsCoordinates={lightboxPhoto?.gpsCoordinates}
        gpsMapUrl={lightboxPhoto?.gpsMapUrl}
        gpsAccuracy={lightboxPhoto?.gpsAccuracy}
        onClose={() => setLightboxPhoto(null)}
      />

      {/* Live Watermarked Camera Modal (Product / Paperwork Photos) */}
      <CameraCaptureModal
        isOpen={Boolean(cameraCaptureTarget)}
        onClose={() => setCameraCaptureTarget(null)}
        title={cameraCaptureTarget === 'paperwork' ? 'Paperwork Proof — Live Camera' : 'Damaged Item Photo — Live Camera'}
        subtitle="Stamps live PHT timestamp, street/barangay/city/ZIP address & reporter tag"
        gpsLocation={gpsLocation}
        tagName={currentUser?.name || reporterName.trim() || gateSession?.profileName || 'Reporter'}
        multiple={true}
        onCapture={(files) => {
          if (!files?.length) return;
          if (cameraCaptureTarget === 'paperwork') {
            processPaperworkFiles(files);
          } else {
            appendStampedItemPhotos(files);
          }
        }}
      />

      {/* Global Non-Blocking Background Photo Upload Toast */}
      <BackgroundUploadToast />

      {/* Unified Printable RMA QR Card & Consolidated Multi-Select Studio */}
      <ReturnQRModal
        isOpen={Boolean(qrModalReport || qrModalReports.length > 0)}
        onClose={() => {
          closeQrModal();
          restoreQuickRmaIfPending();
        }}
        report={qrModalReport}
        reports={qrModalReports}
        availableReports={qrScopedAvailableReports}
        lookupReports={qrScopedLookupReports}
        sessionReports={qrScopedSessionReports}
        onOpenQuickAction={(rmaOrReport) => {
          setPendingQuickRmaNumber(null);
          const repObj = typeof rmaOrReport === 'object' && rmaOrReport !== null
            ? rmaOrReport
            : recentReportsList.find((r) => r.rma_number === rmaOrReport) || null;
          const rmaStr = typeof rmaOrReport === 'string'
            ? rmaOrReport
            : (rmaOrReport?.rma_number || rmaOrReport?.rmaNumber || '');

          closeQrModal();
          if (repObj?.rma_type === 'supplier_outbound' || isSupplierRtvPortal) {
            openSimpleWizardModal(repObj || { rma_number: rmaStr }, 'wizard');
          } else {
            setQuickRmaNumber(rmaStr);
            setIsQuickRmaModalOpen(true);
          }
        }}
      />

      {/* RMA QR Code Quick Processing Modal */}
      <QuickRMAActionModal
        isOpen={isQuickRmaModalOpen}
        onClose={handleCloseQuickRma}
        rmaNumber={quickRmaNumber}
        initialFocusSection={quickRmaFocusSection}
        currentUser={currentUser}
        gateSession={gateSession}
        isTestMode={isTestMode}
        onAdminVerified={(admin) => setCurrentUser(admin)}
        savedProductsList={savedProductsList}
        creditMemosList={creditMemosList}
        recentReportsList={recentReportsList}
        onOpenSimpleSupplierWizard={(rep) => {
          const currentRma = rep?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          openSimpleWizardModal(rep, 'wizard');
        }}
        onOpenSupplierPickupForm={(rep) => {
          const currentRma = rep?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          openPickupFormModal(rep);
        }}
        onAssignSku={(reportToEdit) => {
          const currentRma = reportToEdit?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          handleEditProductFromReport(reportToEdit);
        }}
        onViewCreditMemoVoucher={(memo) => {
          const currentRma = memo?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          handleViewCreditMemoVoucher(memo);
        }}
        onViewReportQR={(rep) => {
          const currentRma = rep?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          openQrModal(rep);
        }}
        onOpenLightbox={setLightboxPhoto}
        onReportUpdated={(updated) => {
          if (updated?.rma_number) {
            setQuickRmaNumber(updated.rma_number);
          }
          if (updated && (updated.id || updated.rma_number)) {
            setRecentReportsList(prev => prev.map(r => {
              const idMatch = r && r.id && updated.id && String(r.id) === String(updated.id);
              const sameStream = !updated.rma_type || !r?.rma_type || r.rma_type === updated.rma_type;
              const rmaMatch = !updated.id && r && r.rma_number && updated.rma_number && String(r.rma_number) === String(updated.rma_number) && sameStream && !r.parent_rma_id;
              return (idMatch || rmaMatch) ? { ...r, ...updated } : r;
            }));
          }
        }}
        onRefresh={(updated, newChild) => {
          if (newChild) {
            setRecentReportsList(prev => {
              const filtered = prev.filter(r => r.id !== newChild.id && !(r.rma_number === newChild.rma_number && (!newChild.rma_type || r.rma_type === newChild.rma_type)));
              const updatedList = filtered.map(r => {
                const idMatch = updated && r.id && updated.id && String(r.id) === String(updated.id);
                const sameStream = !updated?.rma_type || !r?.rma_type || r.rma_type === updated.rma_type;
                if (idMatch || (updated && !updated.id && r.rma_number && r.rma_number === updated.rma_number && sameStream)) {
                  return { ...r, ...updated };
                }
                return r;
              });
              return [newChild, ...updatedList];
            });
          } else if (updated && (updated.id || updated.rma_number)) {
            if (updated.rma_number) {
              setQuickRmaNumber(updated.rma_number);
            }
            setRecentReportsList(prev => prev.map(r => {
              const idMatch = r && r.id && updated.id && String(r.id) === String(updated.id);
              const sameStream = !updated.rma_type || !r?.rma_type || r.rma_type === updated.rma_type;
              const rmaMatch = !updated.id && r && r.rma_number && updated.rma_number && String(r.rma_number) === String(updated.rma_number) && sameStream;
              return (idMatch || rmaMatch) ? { ...r, ...updated } : r;
            }));
          }
          refreshAllData();
        }}
      />

      {/* Explicit 4-Choice Resolution Mode Selector for Customer RMAs Linked to Supplier RTV */}
      <ResolutionModeSelectorModal
        isOpen={resolutionModeSelector.isOpen}
        onClose={() => {
          setResolutionModeSelector({
            isOpen: false,
            customerReports: [],
            supplierReports: [],
            linkedRmaNumber: '',
            initialMode: 'wizard'
          });
          restoreQuickRmaIfPending();
        }}
        customerReports={resolutionModeSelector.customerReports}
        supplierReports={resolutionModeSelector.supplierReports}
        linkedRmaNumber={resolutionModeSelector.linkedRmaNumber}
        onSelectCustomer={(custReports) => {
          const mode = resolutionModeSelector.initialMode || 'wizard';
          setResolutionModeSelector({
            isOpen: false,
            customerReports: [],
            supplierReports: [],
            linkedRmaNumber: '',
            initialMode: 'wizard'
          });
          launchSimpleWizardDirectly(custReports, mode);
        }}
        onSelectSupplier={(supReports) => {
          const mode = resolutionModeSelector.initialMode || 'wizard';
          setResolutionModeSelector({
            isOpen: false,
            customerReports: [],
            supplierReports: [],
            linkedRmaNumber: '',
            initialMode: 'wizard'
          });
          launchSimpleWizardDirectly(supReports, mode);
        }}
      />

      {/* Unified 4-Choice Outcome & Driver Pickup Wizard (Customer Hub + Supplier RTV) */}
      <SimpleSupplierRtvWizardModal
        isOpen={simpleRtvWizard.isOpen}
        onClose={() => {
          setSimpleRtvWizard({ isOpen: false, report: null, reports: [], initialMode: 'wizard' });
          restoreQuickRmaIfPending();
        }}
        report={simpleRtvWizard.report}
        reports={simpleRtvWizard.reports}
        allReports={recentReportsList}
        catalogProducts={savedProductsList}
        activeUser={currentUser || gateSession}
        isAdmin={Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'super_admin'))}
        initialMode={simpleRtvWizard.initialMode}
        onSwitchStream={(targetReports) => {
          launchSimpleWizardDirectly(targetReports, 'wizard');
        }}
        onUnitPricesPatched={handleUnitPricesPatched}
        onSuccess={(updatedOrList) => {
          const updatedList = Array.isArray(updatedOrList)
            ? updatedOrList.filter(Boolean)
            : (updatedOrList ? [updatedOrList] : []);
          if (updatedList.length > 0) {
            setRecentReportsList(prev => prev.map(r => {
              const match = updatedList.find(updated => {
                const idMatch = r && r.id && updated.id && String(r.id) === String(updated.id);
                const sameStream = !updated.rma_type || !r?.rma_type || r.rma_type === updated.rma_type;
                const rmaMatch = !updated.id && r && r.rma_number && updated.rma_number && String(r.rma_number) === String(updated.rma_number) && sameStream && !r.parent_rma_id;
                return idMatch || rmaMatch;
              });
              return match ? { ...r, ...match } : r;
            }));
          }
          refreshAllData();
          const primaryUpdated = updatedList[0];
          const batchSuffix = updatedList.length > 1 ? ` (${updatedList.length} RMAs)` : '';
          showToast(
            primaryUpdated?.rma_type === 'supplier_outbound'
              ? `Supplier RTV decision saved${batchSuffix}!`
              : `Customer RMA decision saved${batchSuffix}!`,
            'success'
          );
        }}
        onOpenFullAdminModal={(rep) => {
          setPendingQuickRmaNumber(null);
          setSimpleRtvWizard({ isOpen: false, report: null, reports: [], initialMode: 'wizard' });
          setQuickRmaNumber(rep?.rma_number || rep?.rmaNumber);
          setIsQuickRmaModalOpen(true);
        }}
      />

      {/* Standalone Unified Dual-Copy US Letter Form Preview / Re-print Modal (Supplier RTV + Customer Hub + Historical Credit Memos) */}
      <SupplierPickupFormModal
        isOpen={
          Boolean(pickupFormReport) ||
          pickupFormReports.length > 0 ||
          Boolean(pickupFormCreditMemo) ||
          pickupFormCreditMemos.length > 0
        }
        onClose={() => {
          setPickupFormReport(null);
          setPickupFormReports([]);
          setPickupFormCreditMemo(null);
          setPickupFormCreditMemos([]);
          restoreQuickRmaIfPending();
        }}
        report={pickupFormReport}
        reports={pickupFormReports}
        creditMemo={pickupFormCreditMemo}
        creditMemos={pickupFormCreditMemos}
        allReports={recentReportsList}
        catalogProducts={savedProductsList}
        actorName={currentUser?.name || gateSession?.name || 'Staff'}
        canEditPrices={Boolean(!isViewer)}
        onUnitPricesPatched={handleUnitPricesPatched}
      />

      {/* Overall RMA Excel Matrix (.xlsx) Exporter (Customer Hub + Supplier RTV, Live/Test Isolated) */}
      <RMAMatrixExportModal
        isOpen={matrixExportModal.isOpen}
        onClose={() => setMatrixExportModal((prev) => ({ ...prev, isOpen: false }))}
        reports={recentReportsList}
        catalogProducts={savedProductsList}
        creditMemos={creditMemosList}
        stream={matrixExportModal.stream}
        isTestMode={matrixExportModal.isTestMode}
      />

      {/* Toast Alert Notification */}
      {toastMessage && (
        <div
          data-testid="global-app-toast"
          role={toastMessage.type === 'error' || toastMessage.type === 'warning' ? 'alert' : 'status'}
          className="print:hidden fixed top-[68px] right-4 left-4 sm:left-auto sm:max-w-sm z-[180] pointer-events-none animate-in fade-in slide-in-from-top-3"
        >
          <div className={`pointer-events-auto px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2 ${toastMessage.type === 'error'
            ? 'bg-rose-50 border-rose-300 text-rose-800'
            : toastMessage.type === 'warning'
              ? 'bg-amber-50 border-amber-300 text-amber-900'
              : 'bg-slate-900 border-slate-700 text-white'
            }`}>
            {toastMessage.type === 'error' || toastMessage.type === 'warning' ? (
              <AlertTriangle className={`w-4 h-4 shrink-0 ${toastMessage.type === 'error' ? 'text-rose-600' : 'text-amber-600'}`} />
            ) : (
              <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="flex-1">{toastMessage.text}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded-lg opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Demo Data Reset Confirmation Modal */}
      <ConfirmActionModal
        isOpen={showResetDemoModal}
        onClose={() => { if (!isResettingDemo) setShowResetDemoModal(false); }}
        onConfirm={executeResetDemoData}
        title="Reset Demo Data?"
        subtitle="Reloads local demo notifications and sample catalog items."
        itemName="Local Demo Cache & Sample Catalog"
        consequenceText="Clears cached local demo products and notifications in this browser, then refreshes catalog data."
        tone="warning"
        icon="rotate"
        confirmLabel="Reset Demo Data"
        loadingLabel="Refreshing..."
        isLoading={isResettingDemo}
      />

      {/* Universal Delete Confirmation Modal */}
      <DeleteConfirmationModal
        isOpen={Boolean(deleteModalState)}
        onClose={() => { if (!isDeleteModalLoading) setDeleteModalState(null); }}
        onConfirm={handleConfirmDelete}
        title={deleteModalState?.title || 'Confirm Deletion'}
        itemName={deleteModalState?.itemName}
        itemType={deleteModalState?.itemType || 'item'}
        itemDetails={deleteModalState?.itemDetails}
        isDeleting={isDeleteModalLoading}
        isPermanent={Boolean(deleteModalState?.isPermanent)}
        scopeBadge={deleteModalState?.scopeBadge || null}
        confirmLabel={deleteModalState?.confirmLabel || ''}
        deletingLabel={deleteModalState?.deletingLabel || ''}
      />


      {/* 1-Click Google Identity Lock Gatekeeper Screen */}
      <GatekeeperPinModal
        isOpen={isPublicGatekeeperOpen}
        currentSlug={intakeSlug}
        onUnlock={(session) => {
          setGateSession(session);
          try {
            localStorage.setItem('rma_portal_gate_session', JSON.stringify(session));
          } catch { }
          if (session?.authorized_email) {
            setReporterContact(session.authorized_email);
          }
          if (session?.stream_type !== 'rma_editor') {
            const entity = inviteService.normalizeEntityName(session?.entity_name || session?.store_branch);
            if (entity) {
              setStoreBranch(entity);
            } else {
              setStoreBranch('');
            }
          }
          showToast(`Portal Unlocked: ${session.profileName || session.authorized_email}`, 'success');
        }}
        onOpenAdminLogin={() => {
          setIsAdminView(true);
          setIsLoginModalOpen(true);
        }}
      />

      {/* Customer RMA Invites Modal (Google Identity Locked Return Links) */}
      <CustomerRMAInvitesModal
        isOpen={isCustomerInvitesModalOpen}
        onClose={() => setIsCustomerInvitesModalOpen(false)}
        currentUser={currentUser}
        isTestMode={isTestMode}
      />

      {/* Full Reporter Explanation / Notes Viewer Modal */}
      {viewingExplanationModal && (
        <div
          className="print:hidden fixed inset-0 z-[110] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setViewingExplanationModal(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 font-mono font-black text-[11px] border border-blue-200 dark:border-blue-800">
                    {viewingExplanationModal.rmaNumber || 'RMA Report'}
                  </span>
                  {viewingExplanationModal.reason && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold text-[10px] border border-rose-200 dark:border-rose-800">
                      {viewingExplanationModal.reason}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                  {viewingExplanationModal.productName || 'Returned Item'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setViewingExplanationModal(null)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
                title="Close explanation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                Full Reporter Explanation / Notes:
              </span>
              <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words font-medium">
                {cleanExplanationText(viewingExplanationModal.explanation)}
              </p>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Reported by: <strong className="text-slate-700 dark:text-slate-300">{viewingExplanationModal.reporter || 'Staff'}</strong></span>
              <button
                type="button"
                onClick={() => setViewingExplanationModal(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-bold text-xs transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {cloneDuplicateModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          data-testid="clone-duplicate-confirm-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCloneDuplicateModal(null);
          }}
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Already Cloned in Test Mode
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Live record <strong className="font-mono whitespace-nowrap">{cloneDuplicateModal.sourceRef}</strong> already has an active Sandbox copy (<strong className="font-mono text-amber-700 dark:text-amber-300 whitespace-nowrap">{cloneDuplicateModal.existingRef}</strong>).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCloneDuplicateModal(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close duplicate clone confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span>Test Mode only — real suppliers and customers will not be emailed. Live records are never modified.</span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCloneDuplicateModal(null)}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const payload = cloneDuplicateModal;
                  setCloneDuplicateModal(null);
                  handleCloneToTestMode({
                    recordType: payload.recordType,
                    record: payload.record,
                    stream: payload.stream,
                    forceDuplicate: true
                  });
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Clone Another Copy
              </button>
              <button
                type="button"
                onClick={() => openClonedRecordInTestMode(cloneDuplicateModal.targetSubTab)}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
              >
                Open Existing Test Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {cloneToast && (
        <div
          data-testid="clone-to-test-toast"
          className="fixed bottom-5 right-5 z-40 max-w-md bg-slate-900 dark:bg-slate-800 text-white border border-amber-400/60 rounded-2xl px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-black text-amber-300">
              Cloned to Test Mode Sandbox
            </div>
            <div className="text-[11px] text-slate-200 break-words">
              <span className="font-mono">{cloneToast.sourceRef}</span> →{' '}
              <span className="font-mono font-bold text-white">{cloneToast.newRef}</span>
              {cloneToast.childCount > 0 ? ` (+${cloneToast.childCount} child RMA${cloneToast.childCount === 1 ? '' : 's'})` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {adminActiveTab !== 'sandbox' && (
              <button
                type="button"
                data-testid="open-cloned-in-test-mode-btn"
                onClick={() => openClonedRecordInTestMode(cloneToast.targetSubTab)}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer whitespace-nowrap"
              >
                Open in Test Mode
              </button>
            )}
            <button
              type="button"
              onClick={() => setCloneToast(null)}
              aria-label="Dismiss clone notification"
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <BackgroundSyncQueuePill
        jobs={bgSyncJobs}
        onRetryJob={handleRetryBgSyncJob}
        onRetryAllFailed={handleRetryAllFailedBgSyncJobs}
        onDismissCompleted={handleDismissCompletedBgSyncJobs}
        onDismissJob={handleDismissBgSyncJob}
      />

    </div>
  );
}
