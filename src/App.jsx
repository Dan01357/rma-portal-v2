import React, { useState, useEffect, useRef } from 'react';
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
  Phone,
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
import CreditMemosTab from './components/CreditMemosTab';
import SupplierDirectoryModal from './components/SupplierDirectoryModal';
import { downloadQrCodePng, downloadBoxStickerPng } from './utils/qrDownload';
import { downloadCustomSizedStickerPng } from './utils/customStickerCanvas';
import { catalogService } from './services/catalogService';
import { creditMemoService } from './services/creditMemoService';
import { supplierClaimService } from './services/supplierClaimService';
import { supplierDirectoryService } from './services/supplierDirectoryService';
import TablePagination from './components/TablePagination';
import { authService } from './services/authService';
import { supabase } from './supabaseClient';
import ScannerModal from './components/ScannerModal';
import PendingBarcodesModal from './components/PendingBarcodesModal';
import RMAReportsModal from './components/RMAReportsModal';
import AdminLoginModal from './components/AdminLoginModal';
import EmployeeManagementModal from './components/EmployeeManagementModal';
import SavedProductsTab from './components/SavedProductsTab';
import SettingsTab from './components/SettingsTab';
import SupplierClaimsTab from './components/SupplierClaimsTab';
import TestModeSandboxTab from './components/TestModeSandboxTab';
import CustomerHubTab from './components/CustomerHubTab';
import ArchiveAndTrashTab from './components/ArchiveAndTrashTab';
import { exportRMAReportsToXlsx, exportCustomerInboundRMAsToXlsx, exportSupplierOutboundClaimsToXlsx } from './utils/exportCsv';
import CreditMemoModal from './components/CreditMemoModal';
import CreditMemoVoucherModal from './components/CreditMemoVoucherModal';
import ProductEditModal from './components/ProductEditModal';
import ImageLightboxModal from './components/ImageLightboxModal';
import NotificationBell from './components/NotificationBell';
import DeleteConfirmationModal from './components/DeleteConfirmationModal';
import ReturnQRModal from './components/ReturnQRModal';
import QuickRMAActionModal from './components/QuickRMAActionModal';
import SimpleSupplierRtvWizardModal from './components/SimpleSupplierRtvWizardModal';
import SupplierPickupFormModal from './components/SupplierPickupFormModal';
import RMAMatrixExportModal from './components/RMAMatrixExportModal';
import RmaEmailEditorView from './components/RmaEmailEditorView';
import GatekeeperPinModal from './components/GatekeeperPinModal';
import CustomerRMAInvitesModal from './components/CustomerRMAInvitesModal';
import SupplierInput from './components/SupplierInput';
import CameraCaptureModal from './components/CameraCaptureModal';
import { stampWatermarkOnFiles } from './utils/cameraWatermark';
import { getGpsAddressDisplay, getGpsMapUrl, getWarehouseLocations } from './utils/rmaHelpers';
import { inviteService, formatRemainingCountdown, isPermanentInvite, getInviteAllowedEmails } from './services/inviteService';
import { accessKeyService } from './services/accessKeyService';
import { notificationService } from './services/notificationService';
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
  getReportManifestItems,
  isBatchManifest,
  formatQuantityWithPackSize,
  formatManifestBreakdown,
  resolveBatchManifestLifecycle,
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
  mapReasonToConditionGrade,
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
  isManifestSubItem,
  sumManifestQuantity,
  summarizeBatchSuppliers,
  summarizeBatchDocNumbers
} from './utils/rmaHelpers';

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
  } catch {}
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
      } catch {}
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

  // Strict role gate: Super Admin exclusive admin pages
  useEffect(() => {
    if (['settings', 'warehouse_locations', 'api_keys', 'roles_access'].includes(adminActiveTab) && currentUser?.role !== 'super_admin') {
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

  // Load saved per-email recipient profiles, supplier directory (Live + Sandbox when active) & matrix config from Supabase on mount
  useEffect(() => {
    supplierDirectoryService.loadDirectory({ isTestMode: false }).catch(() => {});
    notificationService.loadAllEmailProfilesFromDb()
      .then(({ testSandboxEmail: dbSandbox }) => {
        if (dbSandbox) {
          setTestSandboxEmail(dbSandbox);
        }
      })
      .catch(() => {});

    const syncSandbox = () => {
      setTestSandboxEmail(notificationService.getTestSandboxEmail());
    };
    const syncDir = () => {
      setSupplierDirSyncTick((n) => n + 1);
    };
    window.addEventListener('rma-settings-changed', syncSandbox);
    window.addEventListener('rma-supplier-directory-changed', syncDir);
    return () => {
      window.removeEventListener('rma-settings-changed', syncSandbox);
      window.removeEventListener('rma-supplier-directory-changed', syncDir);
    };
  }, []);

  const [staffList, setStaffList] = useState([]);

  // Credit Memos State
  const [creditMemosList, setCreditMemosList] = useState([]);
  const [isCreditMemoModalOpen, setIsCreditMemoModalOpen] = useState(false);
  const [selectedCreditMemoReport, setSelectedCreditMemoReport] = useState(null);
  const [selectedCreditMemoReports, setSelectedCreditMemoReports] = useState([]);
  const [editingCreditMemo, setEditingCreditMemo] = useState(null);
  const [creditMemoWarningTarget, setCreditMemoWarningTarget] = useState(null);
  const [voucherModalMemo, setVoucherModalMemo] = useState(null);
  const [voucherModalMemos, setVoucherModalMemos] = useState([]);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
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
  const [quickRmaNumber, setQuickRmaNumber] = useState(null);
  const [pendingQuickRmaNumber, setPendingQuickRmaNumber] = useState(null);
  const [isCustomerInvitesModalOpen, setIsCustomerInvitesModalOpen] = useState(false);
  const [viewingExplanationModal, setViewingExplanationModal] = useState(null);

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

    // 2. Poll every 4 seconds to catch dashboard revokes and deletes instantly
    const pollInterval = setInterval(verifyActiveToken, 4000);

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
      supplierDirectoryService.loadDirectory({ isTestMode: true }).catch(() => {});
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

  // Lightweight Admin-only Browser Fallback Scheduler (checks Asia/Manila HH:mm every 60s when Admin has active session)
  useEffect(() => {
    const role = currentUser?.role;
    if (!isAdminView || !['admin', 'super_admin'].includes(role) || isTestMode) {
      return undefined;
    }

    let cancelled = false;
    const runSchedulerTick = async () => {
      if (cancelled) return;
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
        if (
          matrixCfg.autoEnabled !== false &&
          hasReachedManilaSchedule(normalizeTimeHhmm(matrixCfg.autoSendTimePht, '13:00'))
        ) {
          const lastMatrixDay = localStorage.getItem('rma_bg_matrix_sent_ymd');
          if (lastMatrixDay !== todayYmd) {
            localStorage.setItem('rma_bg_matrix_sent_ymd', todayYmd);
            notificationService.sendDailyMatrixEmailNow({
              isTestMode: false,
              force: false,
              dryRun: false,
              respectSchedule: true
            }).catch(() => {});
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
            }).catch(() => {});
          }
        }
      } catch {}
    };

    const intervalId = setInterval(runSchedulerTick, 60000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [isAdminView, currentUser?.role, isTestMode]);

  // Automatic 60-second Gmail IMAP `.xlsx` reply poller while Admin View is active (Live & Test Sandbox isolation preserved server-side)
  useEffect(() => {
    const role = currentUser?.role;
    if (!isAdminView || !['admin', 'super_admin'].includes(role)) {
      return undefined;
    }

    let cancelled = false;
    let inFlight = false;
    const runReplySyncTick = async () => {
      if (cancelled || inFlight) return;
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
          } catch {}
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

    const syncIntervalId = setInterval(runReplySyncTick, 60000);
    return () => {
      cancelled = true;
      clearInterval(syncIntervalId);
    };
  }, [isAdminView, currentUser?.role]);

  // Simple 4-Option Supplier RTV Wizard, Letter Pickup Validation Form & Daily Matrix Exporter State
  const [simpleRtvWizard, setSimpleRtvWizard] = useState({ isOpen: false, report: null, reports: [], initialMode: 'wizard' });
  const [pickupFormReport, setPickupFormReport] = useState(null);
  const [pickupFormReports, setPickupFormReports] = useState([]);

  const openSimpleWizardModal = (reportOrList, initialMode = 'wizard') => {
    if (isAdminView && isViewer) {
      showToast('Viewers have read-only access.', 'error');
      return;
    }
    if (Array.isArray(reportOrList)) {
      const list = reportOrList.filter(Boolean);
      if (list.length === 0) return;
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

  const openPickupFormModal = (reportOrList) => {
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
        setPortalScanAlert(null);
        setBarcodeInput(rawCode);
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

      // Helper: query Supabase without .maybeSingle() because batch manifests can have multiple rows per rma_number
      const fetchParentRmaFromDb = async () => {
        const { data, error } = await supabase
          .from('rma_reports')
          .select('*')
          .eq('rma_number', scannedRma)
          .order('is_parent', { ascending: false })
          .order('id', { ascending: true })
          .limit(10);
        if (error) throw error;
        if (!Array.isArray(data) || data.length === 0) return null;
        return (
          data.find((r) => !isTrashedRecord(r) && r.parent_rma_id == null && r.is_parent) ||
          data.find((r) => !isTrashedRecord(r) && r.parent_rma_id == null) ||
          data.find((r) => !isTrashedRecord(r)) ||
          data[0]
        );
      };

      // Check local state first, preferring a persisted DB row with numeric id (not an optimistic pre-insert row)
      const localMatches = recentReportsList.filter(
        (r) => String(r.rma_number || r.rmaNumber || '').toUpperCase() === scannedRma.toUpperCase()
      );
      let matchedReport =
        localMatches.find((r) => /^\d+$/.test(String(r.id || '')) && !isTrashedRecord(r) && r.parent_rma_id == null && r.is_parent) ||
        localMatches.find((r) => /^\d+$/.test(String(r.id || '')) && !isTrashedRecord(r) && r.parent_rma_id == null) ||
        localMatches.find((r) => /^\d+$/.test(String(r.id || ''))) ||
        null;

      const hasOptimisticPending = Boolean(
        localMatches.length > 0 ||
        (submitSuccessReport && String(submitSuccessReport.rma_number || submitSuccessReport.rmaNumber || '').toUpperCase() === scannedRma.toUpperCase())
      );

      if (!matchedReport) {
        const maxAttempts = hasOptimisticPending ? 12 : 2;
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

      // On BOTH Public Portal ('/') and Admin Portal ('/admin'), scanning any valid generated RMA QR
      // opens the 4-option wizard directly (Customer perspective for Customer Hub, Supplier perspective for Supplier RTV)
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
      }).catch(() => {});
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
        if ((id && r.id === id) || (rmaNumber && r.rma_number === rmaNumber)) {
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
      const rmaSet = new Set(reportsList.map(r => r.rma_number).filter(Boolean));
      setRecentReportsList(prev => prev.map(r => {
        if (idSet.has(r.id) || (r.rma_number && rmaSet.has(r.rma_number))) {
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
      if ((item.id && r.id === item.id) || (item.rma_number && r.rma_number === item.rma_number)) {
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

  const handlePermanentlyDeleteReport = async (item) => {
    if (!canDeleteReports) {
      showToast('You do not have permission to permanently delete reports.', 'error');
      return;
    }
    if (!item) return;
    mutationEpochRef.current += 1;
    try {
      setRecentReportsList(prev => prev.filter(r => {
        if (item.id && r.id === item.id) return false;
        if (item.rma_number && r.rma_number === item.rma_number) return false;
        return true;
      }));
      await catalogService.permanentlyDeleteReport(item.id, item.rma_number, item);
      mutationEpochRef.current += 1;
      showToast(`Permanently deleted RMA #${item.rma_number}.`, 'success');
      refreshAllData();
    } catch (e) {
      showToast(`Could not delete report: ${e.message}`, 'error');
      refreshAllData();
    }
  };

  const handleEmptyTrash = async () => {
    if (!canDeleteReports) {
      showToast('You do not have permission to empty the trash bin.', 'error');
      return;
    }
    if (trashedReportsList.length === 0) {
      showToast('Trash Bin is already empty.', 'info');
      return;
    }
    const confirmed = window.confirm(`PERMANENT TRASH PURGE WARNING:\n\nAre you sure you want to permanently delete all ${trashedReportsList.length} items from the 30-day trash bin? This action cannot be reversed.`);
    if (!confirmed) return;
    try {
      const trashedIds = new Set(trashedReportsList.map(r => r.id || r.rma_number));
      setRecentReportsList(prev => prev.filter(r => !trashedIds.has(r.id) && !trashedIds.has(r.rma_number)));
      for (const item of trashedReportsList) {
        try {
          await catalogService.permanentlyDeleteReport(item.id, item.rma_number, item);
        } catch (e) {
          console.warn('Empty trash item failed:', e);
        }
      }
      showToast('Trash bin emptied successfully.', 'success');
      refreshAllData();
    } catch (e) {
      showToast(`Failed to empty trash: ${e.message}`, 'error');
      refreshAllData();
    }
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

  // Credit Memo Handlers
  const handleOpenCreditMemoForReport = (reportOrList) => {
    if (!canManageCreditMemos) {
      showToast('Only Admin or Super Admin can issue Finance Credit Memos.', 'error');
      return;
    }
    const list = Array.isArray(reportOrList)
      ? reportOrList.filter(Boolean)
      : (reportOrList ? [reportOrList] : []);
    if (list.length === 0) return;

    if (list.length === 1 && !hasAssignedSku(list[0], savedProductsList)) {
      setCreditMemoWarningTarget({
        item: list[0],
        title: "Financial Validation & Safety Guard",
        message: "Cannot issue Finance Credit Memo for ₱0.00 or unassigned SKU. Please click 'Assign SKU' first to register the official item code and verified price into the catalog."
      });
      return;
    }

    setSelectedCreditMemoReport(list[0]);
    setSelectedCreditMemoReports(list);
    setEditingCreditMemo(null);
    setIsCreditMemoModalOpen(true);
  };

  // Physical Triage & Inspection Handler
  const handleInspectTriageForReport = (report) => {
    if (!report) return;
    setQuickRmaNumber(report.rma_number);
    setIsQuickRmaModalOpen(true);
  };

  const handleOpenCreateCreditMemo = () => {
    if (!canManageCreditMemos) {
      showToast('Only Admin or Super Admin can issue Finance Credit Memos.', 'error');
      return;
    }
    setSelectedCreditMemoReport(null);
    setSelectedCreditMemoReports([]);
    setEditingCreditMemo(null);
    setIsCreditMemoModalOpen(true);
  };

  const handleEditCreditMemo = (memo) => {
    if (!canManageCreditMemos) {
      showToast('Only Admin or Super Admin can edit Finance Credit Memos.', 'error');
      return;
    }
    setSelectedCreditMemoReport(null);
    setSelectedCreditMemoReports([]);
    setEditingCreditMemo(memo);
    setIsCreditMemoModalOpen(true);
  };

  // Edit item from Return Reports to save into Products catalog
  const handleEditProductFromReport = (reportOrChild) => {
    if (!canVerifyBarcodes) {
      showToast('Viewers have read-only access and cannot assign SKUs.', 'error');
      return;
    }
    if (!reportOrChild) return;
    const isChild = Boolean(reportOrChild.is_manifest_child);
    const barcodeStr = String(reportOrChild.barcode || '').trim();
    const explicitName = String(reportOrChild.name || reportOrChild.item_name || reportOrChild.productName || '').trim();

    // Look up existing catalog entry strictly by this exact barcode
    const existing = barcodeStr ? savedProductsList.find(p => p.barcode && String(p.barcode).trim() === barcodeStr) : null;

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

    // If a child item is passed, strictly prioritize THAT child item's name and barcode.
    // Never fall back to another sibling or "Batch Return Manifest" title!
    const isBatchManifestTitle = explicitName.toLowerCase().startsWith('batch return manifest');
    const cleanItemName = (!isBatchManifestTitle && !explicitName.toLowerCase().includes('unidentified'))
      ? explicitName
      : (existing?.name && !existing.name.toLowerCase().startsWith('batch return manifest') ? existing.name : '');

    setEditingProduct({
      ...(existing && existing.is_verified ? existing : {}),
      id: existing?.id || undefined,
      child_id: reportOrChild.child_id || reportOrChild.id,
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
      is_manifest_child: isChild,
      parent_rma_id: reportOrChild.parent_rma_id,
      rma_number: reportOrChild.rma_number
    });
    setIsProductEditOpen(true);
  };

  const handleViewCreditMemoVoucher = (memoOrMemos) => {
    if (Array.isArray(memoOrMemos)) {
      setVoucherModalMemos(memoOrMemos);
      setVoucherModalMemo(memoOrMemos[0] || null);
    } else {
      setVoucherModalMemo(memoOrMemos);
      setVoucherModalMemos(memoOrMemos ? [memoOrMemos] : []);
    }
    setIsVoucherModalOpen(true);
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

  const handleResetDemoData = async () => {
    if (window.confirm('Reset all demo data and reload sample catalog?')) {
      try {
        localStorage.removeItem('rma_portal_notifications_v2');
        localStorage.removeItem('rma_portal_custom_products');
        await refreshAllData();
        showToast('Sample catalog refreshed.', 'success');
      } catch (e) {
        showToast('Failed to reset demo data.', 'error');
      }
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

  // Reporter Intake Form State
  const [manifestItems, setManifestItems] = useState([]); // Queued return line items for Multi-Item Batch Return
  const [barcodeInput, setBarcodeInput] = useState('');
  const [customItemName, setCustomItemName] = useState('');
  const [itemSupplierName, setItemSupplierName] = useState('');
  const lastAutoSupplierRef = useRef('');
  const [detectedProduct, setDetectedProduct] = useState(null);
  const [isCheckingBarcode, setIsCheckingBarcode] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [unitName, setUnitName] = useState('pc');
  const [piecesPerCaseInput, setPiecesPerCaseInput] = useState('');
  const [selectedReason, setSelectedReason] = useState(DEFECT_REASONS[0]);
  const [explanation, setExplanation] = useState('');
  const [reporterName, setReporterName] = useState(() => {
    try { return localStorage.getItem('rma_reporter_name') || ''; } catch { return ''; }
  });
  const [reporterContact, setReporterContact] = useState(() => {
    try { return localStorage.getItem('rma_reporter_contact') || ''; } catch { return ''; }
  });
  const [customStoreBranch, setCustomStoreBranch] = useState('');
  const [photoFiles, setPhotoFiles] = useState([]); // Array of { file, previewUrl }
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccessReport, setSubmitSuccessReport] = useState(null);
  const [isUnlabeledItem, setIsUnlabeledItem] = useState(false); // Extra feature: Support reporting items with missing labels / unreadable barcodes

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
  const mutationEpochRef = useRef(0);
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
  const isDateInputRequired = Boolean(isActiveExpiryRequired && (manifestItems.length === 0 || barcodeInput.trim()));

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
        if (!r || isTrashedRecord(r) || isArchivedRecord(r) || isManifestSubItem(r, merged)) return false;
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
      if (!r || isTrashedRecord(r) || isManifestSubItem(r, merged)) return false;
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
        const k = String(r.id ?? `${r.rma_number || ''}::${r.barcode || ''}::${r.is_parent ? 'P' : 'C'}`).trim().toUpperCase();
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
      const rowKey = String(r.id ?? `${rmaKey}::${r.barcode || ''}::${r.is_parent ? 'P' : 'C'}`).trim().toUpperCase();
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
    if (reporterContact) {
      try { localStorage.setItem('rma_reporter_contact', reporterContact); } catch { }
    }
  }, [reporterContact]);



  // Fullscreen Image Lightbox & Live Watermarked Camera Modal State
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [cameraCaptureTarget, setCameraCaptureTarget] = useState(null); // null | 'item' | 'paperwork'

  const [coworkerQueueFilter, setCoworkerQueueFilter] = useState('all'); // 'all' | 'restock' | 'reorder' | 'scrap_no_reorder'
  const [updatingQueueId, setUpdatingQueueId] = useState(null);

  useEffect(() => {
    setCoworkerQueueFilter('all');
  }, [adminActiveTab, sandboxSubTab]);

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

  // Helpers to check whether an item (or batch manifest) is in the pending Ready to Restock or Supplier Re-Order queue
  const isItemReadyToRestock = React.useCallback((item, allReports = recentReportsList) => {
    if (!item) return false;
    const isManifestRow = !item.is_unpacked_manifest_item && isBatchManifest(item, allReports);
    if (isManifestRow) {
      const children = getReportManifestItems(item, allReports);
      return children.some(c => {
        const d = String(c?.disposition || '').toLowerCase();
        const st = String(c?.status || '').toLowerCase();
        return d.includes('restock') && !['restocked', 'closed', 'resolved', 'scrapped', 'disposed'].includes(st);
      });
    }
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return disp.includes('restock') && !['restocked', 'closed', 'resolved', 'scrapped', 'disposed'].includes(st);
  }, [recentReportsList]);

  const isItemReadyForSupplierReorder = React.useCallback((item, allReports = recentReportsList) => {
    if (!item) return false;
    const isManifestRow = !item.is_unpacked_manifest_item && isBatchManifest(item, allReports);
    if (isManifestRow) {
      const children = getReportManifestItems(item, allReports);
      return children.some(c => {
        const d = String(c?.disposition || '').toLowerCase();
        const st = String(c?.status || '').toLowerCase();
        return (d.includes('scrap') || d.includes('dispose') || d.includes('reorder')) && !['scrapped', 'disposed', 'closed', 'resolved', 'restocked'].includes(st);
      });
    }
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (disp.includes('scrap') || disp.includes('dispose') || disp.includes('reorder')) && !['scrapped', 'disposed', 'closed', 'resolved', 'restocked'].includes(st);
  }, [recentReportsList]);

  const isItemVendorRtv = React.useCallback((item, allReports = recentReportsList) => {
    if (!item) return false;
    const isManifestRow = !item.is_unpacked_manifest_item && isBatchManifest(item, allReports);
    if (isManifestRow) {
      const children = getReportManifestItems(item, allReports);
      return children.some(c => {
        const d = String(c?.disposition || '').toLowerCase();
        const st = String(c?.status || '').toLowerCase();
        return (c?.rma_type === 'supplier_outbound' || d.includes('rtv') || d.includes('vendor')) && !['closed', 'resolved', 'rejected', 'deleted', 'restocked', 'scrapped', 'disposed'].includes(st);
      });
    }
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (item.rma_type === 'supplier_outbound' || disp.includes('rtv') || disp.includes('vendor')) && !['closed', 'resolved', 'rejected', 'deleted', 'restocked', 'scrapped', 'disposed'].includes(st);
  }, [recentReportsList]);

  const isItemOnHold = React.useCallback((item, allReports = recentReportsList) => {
    if (!item) return false;
    const isManifestRow = !item.is_unpacked_manifest_item && isBatchManifest(item, allReports);
    if (isManifestRow) {
      const children = getReportManifestItems(item, allReports);
      return children.some(c => {
        const d = String(c?.disposition || '').toLowerCase();
        const st = String(c?.status || '').toLowerCase();
        return (d.includes('quarantine') || d.includes('hold') || st === 'quarantine' || st === 'hold') && !['closed', 'resolved', 'rejected', 'deleted'].includes(st);
      });
    }
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (disp.includes('quarantine') || disp.includes('hold') || st === 'quarantine' || st === 'hold') && !['closed', 'resolved', 'rejected', 'deleted'].includes(st);
  }, [recentReportsList]);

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
        (r.id && item.parent_rma_id && String(r.id) === String(item.parent_rma_id)) ||
        (r.rma_number && r.rma_number === item.rma_number);
      if (!matchesRow) return r;

      let updatedItems = r.items;
      if (Array.isArray(r.items) && r.items.length > 0) {
        const targetBc = item.is_unpacked_manifest_item && item.barcode ? String(item.barcode).trim() : null;
        updatedItems = r.items.map(c => {
          const cBc = String(c.barcode || '').trim();
          const cDisp = String(c.disposition || '').toLowerCase();
          if ((targetBc && cBc === targetBc) || (!targetBc && ((cleanStatus === 'restocked' && cDisp.includes('restock')) || (cleanStatus === 'scrapped' && (cDisp.includes('scrap') || cDisp.includes('dispose')))))) {
            return { ...c, status: cleanStatus };
          }
          return c;
        });
      }
      return {
        ...r,
        status: cleanStatus,
        items: updatedItems
      };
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

  // Operational Segregation: Inbound Customer Returns vs Outbound Supplier Claims (Filtered on liveReportsList)
  const customerInboundReports = React.useMemo(() => {
    return liveReportsList.filter(r => (r.rma_type === 'customer_inbound' || !r.rma_type) && !isManifestSubItem(r, liveReportsList));
  }, [liveReportsList]);

  const readyToRestockReports = React.useMemo(() => {
    return liveReportsList.filter(r => !isManifestSubItem(r, liveReportsList) && isItemReadyToRestock(r, liveReportsList));
  }, [liveReportsList]);

  const reorderNeededReports = React.useMemo(() => {
    return liveReportsList.filter(r => !isManifestSubItem(r, liveReportsList) && isItemReorderNeeded(r, liveReportsList));
  }, [liveReportsList]);

  const scrappedNoReorderReports = React.useMemo(() => {
    return liveReportsList.filter(r => !isManifestSubItem(r, liveReportsList) && isItemScrappedNoReorder(r, liveReportsList));
  }, [liveReportsList]);

  const onHoldReports = React.useMemo(() => {
    return liveReportsList.filter(r => !isManifestSubItem(r, liveReportsList) && isItemOnHold(r, liveReportsList));
  }, [liveReportsList]);

  const rejectedReports = React.useMemo(() => {
    return liveReportsList.filter(r => !isManifestSubItem(r, liveReportsList) && isItemRejected(r, liveReportsList));
  }, [liveReportsList]);

  const extractSupplierOutboundReports = React.useCallback((sourceReports = []) => {
    const unpacked = [];
    sourceReports.forEach(r => {
      if (isManifestSubItem(r, sourceReports)) return;
      const isExplicitSupplierOutbound = r.rma_type === 'supplier_outbound';
      const disp = String(r.disposition || '').toLowerCase();
      const isManifest = isBatchManifest(r, sourceReports);
      const manifestChildren = isManifest ? getReportManifestItems(r, sourceReports) : [];
      const hasRtvChild = manifestChildren.some(c => {
        const cDisp = String(c.disposition || '').toLowerCase();
        return c.rma_type === 'supplier_outbound' || cDisp.includes('rtv') || cDisp.includes('vendor') || cDisp.includes('supplier_credit') || cDisp.includes('supplier_exchange');
      });

      if (!isExplicitSupplierOutbound && !hasRtvChild) {
        if (disp.includes('restock') || disp.includes('scrap') || disp.includes('quarantine') || disp.includes('buffer') || disp.includes('pending triage')) {
          return;
        }
        const isRtvDisposition = disp.includes('return to vendor') || disp.includes('rtv') || disp.includes('vendor') || disp.includes('supplier_credit') || disp.includes('supplier_exchange');
        if (!isRtvDisposition) return;
      }

      if (isManifest && manifestChildren.length > 0) {
        manifestChildren.forEach((child, cIdx) => {
          const cDisp = String(child.disposition || '').toLowerCase();
          if (!isExplicitSupplierOutbound && child.rma_type !== 'supplier_outbound' && (cDisp.includes('restock') || cDisp.includes('scrap') || cDisp.includes('quarantine') || cDisp.includes('buffer'))) return;
          const isParentRtvOrSupplier = isExplicitSupplierOutbound || disp.includes('return to vendor') || disp.includes('rtv') || disp.includes('vendor') || disp.includes('supplier_credit') || disp.includes('supplier_exchange');
          const isChildRtvOrSupplier = child.rma_type === 'supplier_outbound' || cDisp.includes('rtv') || cDisp.includes('vendor') || cDisp.includes('supplier_credit') || cDisp.includes('supplier_exchange');
          if (!isParentRtvOrSupplier && !isChildRtvOrSupplier) return;
          unpacked.push({ ...r, ...child, id: child.id || `${r.id}_${cIdx}` });
        });
        return;
      }
      unpacked.push(r);
    });
    return unpacked;
  }, []);

  const supplierOutboundReports = React.useMemo(() => {
    return extractSupplierOutboundReports(liveReportsList);
  }, [liveReportsList, extractSupplierOutboundReports]);

  const sandboxCustomerReports = React.useMemo(() => {
    return testReportsList.filter(r => (r.rma_type === 'customer_inbound' || !r.rma_type) && !isManifestSubItem(r, testReportsList));
  }, [testReportsList]);

  const sandboxSupplierOutboundReports = React.useMemo(() => {
    return extractSupplierOutboundReports(testReportsList);
  }, [testReportsList, extractSupplierOutboundReports]);

  // Hub-scoped Coworker Inventory & Procurement Queues (Full Parity for Live & Sandbox)
  const scopeSourceReports = adminActiveTab === 'sandbox' ? testReportsList : liveReportsList;

  const activeHubReports = React.useMemo(() => {
    if (adminActiveTab === 'sandbox') {
      return sandboxSubTab === 'supplier' ? sandboxSupplierOutboundReports : sandboxCustomerReports;
    }
    if (adminActiveTab === 'supplier_claims') {
      return supplierOutboundReports;
    }
    return customerInboundReports;
  }, [adminActiveTab, sandboxSubTab, sandboxSupplierOutboundReports, sandboxCustomerReports, supplierOutboundReports, customerInboundReports]);

  const hubReadyToRestockCount = React.useMemo(() => {
    return activeHubReports.filter(r => isItemReadyToRestock(r, scopeSourceReports)).length;
  }, [activeHubReports, scopeSourceReports, isItemReadyToRestock]);

  const hubReorderNeededCount = React.useMemo(() => {
    return activeHubReports.filter(r => isItemReorderNeeded(r, scopeSourceReports)).length;
  }, [activeHubReports, scopeSourceReports]);

  const hubScrappedNoReorderCount = React.useMemo(() => {
    return activeHubReports.filter(r => isItemScrappedNoReorder(r, scopeSourceReports)).length;
  }, [activeHubReports, scopeSourceReports]);


  // Real-time synchronization & initial load
  useEffect(() => {
    refreshAllData();
    checkApiConnections();
    captureAccurateGps();

    // 1. Cross-tab & local event bus listener (rma_portal_sync_bus)
    const unsubscribeBus = catalogService.onDataChange((evt) => {
      console.log('[Realtime Event Bus] Event:', evt.type);
      if (evt.payload?.report) {
        const incoming = evt.payload.report;
        setRecentReportsList(prev => prev.map(r => (
          (r.id && incoming.id && String(r.id) === String(incoming.id)) ||
            (r.rma_number && incoming.rma_number && r.rma_number === incoming.rma_number && !r.parent_rma_id)
            ? { ...r, ...incoming }
            : r
        )));
      }
      scheduleBackgroundRefresh();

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

    // 2. Supabase Realtime channel with graceful error handling & HTTP polling fallback
    let realtimeChannel = null;
    try {
      realtimeChannel = supabase
        .channel('rma_realtime_stream')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rma_reports' }, (payload) => {
          scheduleBackgroundRefresh();
          if (payload?.eventType === 'INSERT' && payload.new) {
            const rep = payload.new;
            addNotification({
              type: 'rma',
              title: `New Return Filed: ${rep.rma_number || 'RMA Report'}`,
              message: `${rep.name || rep.barcode || 'Item'} (${rep.quantity || 1} units) - ${rep.reason || 'Return filed'}`,
              subtext: rep.reporter_name ? `Reported by ${rep.reporter_name}` : 'Intake Portal'
            });
          } else if (payload?.eventType === 'UPDATE' && payload.new) {
            const rep = payload.new;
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
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
          scheduleBackgroundRefresh();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_users' }, () => {
          scheduleBackgroundRefresh();
        })
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.warn('[Realtime] WebSocket connection unavailable on this device/network. Operating smoothly on HTTP/REST polling fallback.');
          }
        });
    } catch (wsErr) {
      console.warn('[Realtime] Subscription skipped (WebSocket unavailable):', wsErr?.message || wsErr);
    }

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

    // 4. Immediate instant update when returning to tab/window
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleBackgroundRefresh();
      }
    };
    const handleFocus = () => scheduleBackgroundRefresh();
    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    // 5. Calm 20-second heartbeat backup polling (realtime Supabase handles instant live sync)
    const pollInterval = setInterval(() => {
      refreshAllData();
    }, 20000);

    return () => {
      unsubscribeBus();
      if (realtimeChannel) {
        try {
          supabase.removeChannel(realtimeChannel);
        } catch (e) { }
      }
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

  // Check barcode whenever user stops typing to show recognized product name + image
  useEffect(() => {
    const clean = barcodeInput.trim();
    if (!clean) {
      setDetectedProduct(null);
      setCustomItemName('');
      setItemSupplierName((prev) => (prev === lastAutoSupplierRef.current ? '' : prev));
      lastAutoSupplierRef.current = '';
      setIsCheckingBarcode(false);
      return;
    }

    let isCurrent = true;
    setIsCheckingBarcode(true);

    const timer = setTimeout(async () => {
      try {
        const found = await catalogService.findProduct(clean);
        // Guard against race conditions: only update if this request is still the active one
        if (!isCurrent) return;
        setDetectedProduct(found);
        if (found?.name) {
          setCustomItemName(found.name);
        }
        if (found?.unit_name || found?.unitName) {
          const u = (found.unit_name || found.unitName).toLowerCase();
          setUnitName(u.includes('case') ? 'case' : 'pc');
        }
        const foundPcs = Number(found?.pieces_per_case || found?.piecesPerCase || 0);
        if (foundPcs > 0) {
          setPiecesPerCaseInput(String(foundPcs));
        } else {
          setPiecesPerCaseInput('');
        }
        // Supplier RTV mode intentionally defaults supplier_name to "Pending Assignment"
        // rather than auto-filling from catalog/erply_products lookups.
        if (isSupplierRtvPortal) {
          setItemSupplierName((prev) => (prev === lastAutoSupplierRef.current ? '' : prev));
          lastAutoSupplierRef.current = '';
        }
      } catch (e) {
        if (!isCurrent) return;
        setDetectedProduct(null);
      } finally {
        if (isCurrent) {
          setIsCheckingBarcode(false);
        }
      }
    }, 300);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [barcodeInput]);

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
            .catch(() => {});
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
      } catch {}
      setCurrentUser(updatedUser);
    }
  }, []);

  const executeRefreshBatch = async () => {
    const batchEpoch = mutationEpochRef.current;
    let sawStaleMutation = false;
    await Promise.allSettled([
      catalogService.getPendingBarcodes().then(pending => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setPendingBarcodesList(pending || []);
      }),
      catalogService.getRecentReports(500).then(reports => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setRecentReportsList(reports || []);
        if (Array.isArray(reports) && reports.length > 0) {
          const nowMs = Date.now();
          if (nowMs - lastAutoPurgeRef.current > 60_000) {
            lastAutoPurgeRef.current = nowMs;
            catalogService.autoPurgeExpiredTrash(reports).catch(() => { });
          }
        }
      }),
      catalogService.getSavedProducts().then(saved => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setSavedProductsList(saved || []);
      }),
      authService.getEmployees().then(staff => {
        setStaffList(staff || []);
        syncCurrentUserFromStaffList(staff || []);
      }),
      creditMemoService.getCreditMemos().then(memos => {
        if (mutationEpochRef.current !== batchEpoch) { sawStaleMutation = true; return; }
        setCreditMemosList(memos || []);
      })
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
    }, 250);
  };

  const fetchReports = refreshAllData;

  const showToast = (text, type = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 5000);
  };

  const appendStampedItemPhotos = async (incomingFiles) => {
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

    const stampedFiles = await stampWatermarkOnFiles(filesToProcess, {
      addressText: gpsLocation?.address || '',
      addressLines: gpsLocation?.addressLines || [],
      tagText: currentUser?.name || reporterName.trim() || gateSession?.profileName || 'Reporter'
    });

    // Keep photos local in browser until final report submission (prevents orphan Google Drive uploads)
    const newPhotos = stampedFiles.map(file => ({
      file,
      previewUrl: URL.createObjectURL(file)
    }));

    setPhotoFiles(prev => [...prev, ...newPhotos]);
  };

  // Add photos selected by user - stamps Manila time/address watermark & keeps local until submit
  const handlePhotoSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (e.target) e.target.value = ''; // Reset input value so subsequent snaps fire onChange reliably
    await appendStampedItemPhotos(files);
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

    const filesToProcess = await stampWatermarkOnFiles(files.slice(0, availableSlots), {
      addressText: gpsLocation?.address || '',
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

  // Add current item to manifest queue
  const handleAddManifestItem = () => {
    const cleanBarcode = barcodeInput.trim();
    if (!cleanBarcode) {
      showToast('Please scan or enter a product barcode / SKU before adding.', 'warning');
      return;
    }

    const itemIsNoBarcode = Boolean(isUnlabeledItem || isUnlabeledBarcode(cleanBarcode));
    if (isSupplierRtvPortal && !itemIsNoBarcode && !expiryDate) {
      showToast('Product expiration date is required for Supplier RTV items before adding to manifest.', 'warning');
      return;
    }

    if (photoFiles.length === 0) {
      showToast('At least one photo of the damaged product is required before adding it to the manifest.', 'warning');
      return;
    }

    const effectiveItemName = customItemName.trim() || detectedProduct?.name || (cleanBarcode ? `Unidentified Item (${cleanBarcode})` : 'General Return Item');
    const submitQty = Math.max(1, parseInt(quantity, 10) || 1);
    const finalUnit = unitName || detectedProduct?.unit_name || 'pc';
    const parsedPcsPerCase = parseInt(piecesPerCaseInput, 10);
    if (finalUnit === 'case' && (!Number.isFinite(parsedPcsPerCase) || parsedPcsPerCase < 1)) {
      showToast('Please count and enter the exact number of pieces per case (minimum 1 pc/case) before adding to manifest.', 'warning');
      return;
    }
    const resolvedPiecesPerCase = finalUnit === 'case'
      ? parsedPcsPerCase
      : (Number(detectedProduct?.pieces_per_case || detectedProduct?.piecesPerCase || 0) || null);

    const cleanSku = (detectedProduct?.code && detectedProduct.code !== cleanBarcode)
      ? detectedProduct.code
      : ((detectedProduct?.sku && detectedProduct.sku !== cleanBarcode) ? detectedProduct.sku : '');

    const inviteDefaultSup = isSupplierRtvPortal ? inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch) : '';
    const explicitItemSup = isSupplierRtvPortal && !isPlaceholderSupplier(itemSupplierName) ? itemSupplierName.trim() : '';
    const catalogSup = isSupplierRtvPortal
      ? ''
      : String(
          detectedProduct?.supplier_name ||
          detectedProduct?.supplierName ||
          detectedProduct?.supplier ||
          ''
        ).trim();
    const defaultPortalSup = inviteDefaultSup && !isPlaceholderSupplier(inviteDefaultSup) ? inviteDefaultSup : '';
    const resolvedDetectedSupplier = explicitItemSup || (!isPlaceholderSupplier(catalogSup) ? catalogSup : '') || defaultPortalSup || 'Pending Assignment';

    const newItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      barcode: cleanBarcode,
      code: cleanSku,
      sku: cleanSku,
      name: effectiveItemName,
      productName: effectiveItemName,
      quantity: submitQty,
      unit_name: finalUnit,
      unit: finalUnit,
      pieces_per_case: resolvedPiecesPerCase,
      supplier_name: resolvedDetectedSupplier,
      supplierName: resolvedDetectedSupplier,
      supplier: resolvedDetectedSupplier,
      price: Number(detectedProduct?.price || 0),
      price_with_vat: Number(detectedProduct?.price_with_vat || detectedProduct?.priceWithVat || detectedProduct?.price || 0),
      reason: selectedReason,
      explanation: explanation || '',
      expiry_date: expiryDate || null,
      batch_lot_number: batchLotNumber.trim() || null,
      si_number: siNumber.trim() || null,
      dr_number: drNumber.trim() || null,
      po_number: poNumber.trim() || null,
      is_unlabeled: itemIsNoBarcode,
      photoFiles: [...photoFiles],
      detectedProduct: detectedProduct || null,
      created_at: new Date().toISOString()
    };

    setManifestItems(prev => [...prev, newItem]);

    // Reset item-specific fields
    setIsUnlabeledItem(false);
    setBarcodeInput('');
    setCustomItemName('');
    setItemSupplierName('');
    lastAutoSupplierRef.current = '';
    setDetectedProduct(null);
    setQuantity(1);
    setUnitName('pc');
    setPiecesPerCaseInput('');
    setSelectedReason(DEFECT_REASONS[0]);
    setExplanation('');
    setExpiryDate('');
    setPhotoFiles([]);

    showToast(`Added "${newItem.name}" (${newItem.quantity} ${newItem.unit}) to manifest`, 'success');
  };

  // Update quantity or supplier inline on a queued manifest item
  const handleUpdateManifestItem = (itemId, patch) => {
    setManifestItems(prev => prev.map((it) => {
      if (it.id !== itemId) return it;
      const next = { ...it, ...patch };
      if (patch.quantity !== undefined) {
        next.quantity = Math.max(1, parseInt(patch.quantity, 10) || 1);
      }
      if (patch.pieces_per_case !== undefined) {
        const parsedPcs = parseInt(patch.pieces_per_case, 10);
        next.pieces_per_case = Number.isFinite(parsedPcs) && parsedPcs >= 1 ? parsedPcs : null;
      }
      if (patch.supplier_name !== undefined) {
        const cleanSup = String(patch.supplier_name || '').trim() || 'Pending Assignment';
        next.supplier_name = cleanSup;
        next.supplierName = cleanSup;
        next.supplier = cleanSup;
      }
      return next;
    }));
  };

  // Remove an item from the manifest queue
  const handleRemoveManifestItem = (itemId) => {
    setManifestItems(prev => prev.filter(it => it.id !== itemId));
    showToast('Item removed from manifest.', 'info');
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

    // 1. Gather all line items: previously added manifest items + active item if user has typed a barcode
    let itemsToSubmit = [...manifestItems];
    const activeBarcode = barcodeInput.trim();
    if (activeBarcode) {
      if (photoFiles.length === 0) {
        showToast('Photo of damaged product is required before submitting return report.', 'warning');
        return;
      }
      const activeIsNoBarcode = Boolean(isUnlabeledItem || isUnlabeledBarcode(activeBarcode));
      if (isSupplierRtvPortal && !activeIsNoBarcode && !expiryDate) {
        showToast('Product expiration date is required for Supplier RTV reports before submitting.', 'warning');
        return;
      }
      const effectiveItemName = customItemName.trim() || detectedProduct?.name || (activeBarcode ? `Unidentified Item (${activeBarcode})` : 'General Return Item');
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

      const inviteDefaultActiveSup = isSupplierRtvPortal ? inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch) : '';
      const explicitActiveSup = isSupplierRtvPortal && !isPlaceholderSupplier(itemSupplierName) ? itemSupplierName.trim() : '';
      const catalogActiveSup = isSupplierRtvPortal
        ? ''
        : String(
            detectedProduct?.supplier_name ||
            detectedProduct?.supplierName ||
            detectedProduct?.supplier ||
            ''
          ).trim();
      const defaultPortalSup = inviteDefaultActiveSup && !isPlaceholderSupplier(inviteDefaultActiveSup) ? inviteDefaultActiveSup : '';
      const resolvedActiveSupplier = explicitActiveSup || (!isPlaceholderSupplier(catalogActiveSup) ? catalogActiveSup : '') || defaultPortalSup || 'Pending Assignment';

      itemsToSubmit.push({
        id: `item_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        barcode: activeBarcode,
        code: cleanActiveSku,
        sku: cleanActiveSku,
        name: effectiveItemName,
        productName: effectiveItemName,
        quantity: submitQty,
        unit_name: finalUnit,
        unit: finalUnit,
        pieces_per_case: activeResolvedPiecesPerCase,
        supplier_name: resolvedActiveSupplier,
        supplierName: resolvedActiveSupplier,
        supplier: resolvedActiveSupplier,
        price: Number(detectedProduct?.price || 0),
        price_with_vat: Number(detectedProduct?.price_with_vat || detectedProduct?.priceWithVat || detectedProduct?.price || 0),
        reason: selectedReason,
        explanation: explanation || '',
        expiry_date: expiryDate || null,
        batch_lot_number: batchLotNumber.trim() || null,
        si_number: siNumber.trim() || null,
        dr_number: drNumber.trim() || null,
        po_number: poNumber.trim() || null,
        is_unlabeled: Boolean(isUnlabeledItem || isUnlabeledBarcode(activeBarcode)),
        photoFiles: [...photoFiles],
        detectedProduct: detectedProduct || null,
        created_at: new Date().toISOString()
      });
    }

    if (itemsToSubmit.length === 0) {
      showToast('Please enter a product barcode or add at least one item to the return manifest.', 'warning');
      return;
    }

    // Strictly enforce at least 1 photo per item, valid pieces_per_case for 'case' items, and mandatory expiration date for regular-barcode Supplier RTV items
    for (let i = 0; i < itemsToSubmit.length; i++) {
      const it = itemsToSubmit[i];
      if ((it.unit_name || it.unit) === 'case' && (!Number.isFinite(Number(it.pieces_per_case)) || Number(it.pieces_per_case) < 1)) {
        showToast(`Item #${i + 1} (${it.name || it.barcode}) uses "case" unit — please enter how many pieces are per case.`, 'warning');
        return;
      }
      if (!it.photoFiles || it.photoFiles.length === 0) {
        showToast(`Photo of damaged product is required for item "${it.name || it.barcode}". Please attach proof photo.`, 'warning');
        return;
      }
      const itemIsNoBarcode = Boolean(it.is_unlabeled || isUnlabeledBarcode(it.barcode));
      if (isSupplierRtvPortal && !itemIsNoBarcode && !it.expiry_date) {
        showToast(`Product expiration date is required for Supplier RTV item "${it.name || it.barcode}". Please select expiry date.`, 'warning');
        return;
      }
    }

    const cleanSi = siNumber.trim();
    const cleanDr = drNumber.trim();
    const cleanPo = poNumber.trim();
    const effectiveContact = (gateSession?.authorized_email || reporterContact || '').trim();

    if (!reporterName.trim() || !effectiveContact) {
      showToast('Please provide your name and contact information.', 'warning');
      return;
    }

    const inviteEntity = inviteService.normalizeEntityName(gateSession?.entity_name || gateSession?.store_branch);
    const rawBranchInput = storeBranch.trim();
    const isExplicitNA = /^n\/?a$/i.test(rawBranchInput);
    const cleanBranchInput = (!rawBranchInput || isExplicitNA) ? '' : rawBranchInput;
    const isSuperAdminSupplierOutbound = Boolean(currentUser?.role === 'super_admin' && !gateSession && testModeStreamType === 'supplier_outbound');
    const isSupplierStream = isSupplierRtvPortal || isSuperAdminSupplierOutbound || gateSession?.stream_type === 'supplier_outbound' || (!gateSession?.stream_type && gateSession?.type === 'internal_warehouse');
    // Supplier Outbound RTV never stores a Customer Store Branch
    const resolvedBranch = isSupplierStream
      ? null
      : (isExplicitNA ? null : (cleanBranchInput || inviteEntity || null));
    const isPlaceholderSup = (val) => {
      const s = String(val || '').trim().toLowerCase();
      return !s || s === 'warehouse' || s === 'pending assignment' || s === 'unassigned' || s === 'n/a';
    };
    const fallbackPortalSup = (isSupplierStream && inviteEntity && !isPlaceholderSup(inviteEntity)) ? inviteEntity : '';
    const resolvedSupplierFromPortal = summarizeBatchSuppliers(itemsToSubmit, fallbackPortalSup);

    // Persist reporter contact info in localStorage for 1-tap zero-typing returns
    try {
      localStorage.setItem('rma_reporter_name', reporterName.trim());
      localStorage.setItem('rma_reporter_contact', effectiveContact);
    } catch { }

    // 2. Determine RMA Type based on station Gatekeeper profile or Super Admin stream selector (works whether Test Mode is ON or OFF)
    const determinedRmaType = (isSuperAdminSupplierOutbound || gateSession?.stream_type === 'supplier_outbound' || gateSession?.type === 'internal_warehouse')
      ? 'supplier_outbound'
      : 'customer_inbound';

    // 3. Generate ONE unique RMA Number with isolated sequence (Test Mode vs Live Mode)
    const rmaNumber = catalogService.generateRMANumber(recentReportsList, effectiveIsTestMode);
    const totalItemsCount = itemsToSubmit.length;
    const totalQuantityCount = sumManifestQuantity(itemsToSubmit, quantity);
    const commonUnit = itemsToSubmit.every(it => it.unit_name === itemsToSubmit[0].unit_name) ? itemsToSubmit[0].unit_name : 'mixed';
    const isBatchManifestTicket = itemsToSubmit.length > 1;
    // For batch manifests, barcode is strictly rmaNumber to completely prevent child item barcode contamination
    const primaryBarcode = isBatchManifestTicket ? rmaNumber : (itemsToSubmit[0]?.barcode || rmaNumber);
    const primaryName = isBatchManifestTicket ? `Batch Return Manifest (${itemsToSubmit.length} items)` : itemsToSubmit[0].name;
    const primaryReason = isBatchManifestTicket ? `Multi-Item Defect (${itemsToSubmit.length} items)` : itemsToSubmit[0].reason;
    const primaryExplanation = isBatchManifestTicket
      ? (itemsToSubmit.map(it => (it.explanation || '').trim()).filter(Boolean).join(' | ') || null)
      : ((itemsToSubmit[0]?.explanation || '').trim() || null);
    const primaryDocNumber = cleanDr || null;
    const sortedExpiries = itemsToSubmit.map(it => it.expiry_date).filter(Boolean).sort();
    const earliestExpiry = sortedExpiries[0] || null;
    const batchNetTotal = Number(itemsToSubmit.reduce((acc, it) => acc + ((Number(it.price) || 0) * (Number(it.quantity) || 1)), 0).toFixed(2));
    const batchVatTotal = Number(itemsToSubmit.reduce((acc, it) => acc + ((Number(it.price_with_vat || it.price) || 0) * (Number(it.quantity) || 1)), 0).toFixed(2));
    const normalizedItemsForSubmit = itemsToSubmit.map(it => ({
      ...it,
      si_number: String(it.si_number || '').trim() || (cleanSi || null),
      dr_number: String(it.dr_number || '').trim() || (cleanDr || null),
      po_number: String(it.po_number || '').trim() || (cleanPo || null),
      batch_lot_number: String(it.batch_lot_number || '').trim() || (batchLotNumber ? batchLotNumber.trim() : null)
    }));

    // 4. Show success screen with full report details for QR sticker generation INSTANTLY!
    const optimisticReportPayload = {
      rma_number: rmaNumber,
      rmaNumber: rmaNumber,
      rma_type: determinedRmaType,
      barcode: primaryBarcode,
      name: primaryName,
      productName: primaryName,
      code: isBatchManifestTicket ? '' : ((itemsToSubmit[0]?.code && itemsToSubmit[0]?.code !== primaryBarcode) ? itemsToSubmit[0]?.code : ''),
      sku: isBatchManifestTicket ? '' : ((itemsToSubmit[0]?.sku && itemsToSubmit[0]?.sku !== primaryBarcode) ? itemsToSubmit[0]?.sku : ''),
      quantity: totalQuantityCount,
      unit_name: commonUnit,
      unit: commonUnit,
      pieces_per_case: !isBatchManifestTicket ? (itemsToSubmit[0]?.pieces_per_case || null) : null,
      price: batchNetTotal,
      price_with_vat: batchVatTotal,
      total_items: totalItemsCount,
      total_quantity: totalQuantityCount,
      is_parent: isBatchManifestTicket,
      store_branch: resolvedBranch,
      store: resolvedBranch,
      supplier_name: resolvedSupplierFromPortal,
      supplier: resolvedSupplierFromPortal,
      reason: primaryReason,
      explanation: primaryExplanation,
      disposition: 'Pending',
      status: 'pending',
      reporter_name: reporterName || 'Staff',
      reporter_contact: effectiveContact,
      si_number: isBatchManifestTicket ? (summarizeBatchDocNumbers(normalizedItemsForSubmit, 'si_number', cleanSi) || null) : (cleanSi || null),
      dr_number: isBatchManifestTicket ? (summarizeBatchDocNumbers(normalizedItemsForSubmit, 'dr_number', cleanDr) || null) : (cleanDr || null),
      po_number: isBatchManifestTicket ? (summarizeBatchDocNumbers(normalizedItemsForSubmit, 'po_number', cleanPo) || null) : (cleanPo || null),
      invoice_dr_number: primaryDocNumber,
      items: normalizedItemsForSubmit,
      expiry_date: earliestExpiry,
      batch_lot_number: batchLotNumber ? batchLotNumber.trim() : null,
      ai_document_metadata: {
        ...(paperworkMetadata || {}),
        ...(effectiveIsTestMode ? { is_test: true, test_mode: true } : {})
      },
      is_test: effectiveIsTestMode,
      notes: effectiveIsTestMode ? '[TEST_MODE] Sandbox Return' : null,
      photoCount: itemsToSubmit.reduce((acc, it) => acc + (it.photoFiles?.length || 0), 0),
      paperworkCount: paperworkPhotos.length,
      hasGps: gpsLocation.isAccurate,
      created_at: new Date().toISOString()
    };

    setSubmitSuccessReport(optimisticReportPayload);
    recordSessionSubmittedQr(optimisticReportPayload);
    setRecentReportsList(prev => [optimisticReportPayload, ...prev.filter(r => r.rma_number !== rmaNumber)]);

    // 5. Reset form fields immediately so UI is completely responsive
    const capturedItems = [...normalizedItemsForSubmit];
    const capturedEarliestExpiry = earliestExpiry;
    const capturedPaperworkPhotos = [...paperworkPhotos];
    const capturedSiNumber = cleanSi || null;
    const capturedDrNumber = cleanDr || null;
    const capturedPoNumber = cleanPo || null;
    const capturedInvoiceDrNumber = primaryDocNumber;
    const capturedStoreBranch = resolvedBranch;
    const capturedBatchLotNumber = batchLotNumber ? batchLotNumber.trim() : null;
    const capturedPaperworkMetadata = paperworkMetadata;
    const capturedReporterName = reporterName;
    const capturedReporterContact = effectiveContact;
    const capturedGps = gpsLocation.isAccurate ? gpsLocation : null;

    setManifestItems([]);
    setBarcodeInput('');
    setCustomItemName('');
    setItemSupplierName('');
    lastAutoSupplierRef.current = '';
    setDetectedProduct(null);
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

    // 6. Background execution: hierarchical Google Drive upload, Supabase insertion, email
    (async () => {
      try {
        const submissionHasUnlabeled = Boolean(
          isUnlabeledItem ||
          isUnlabeledBarcode(primaryBarcode) ||
          capturedItems.some((it) => it.is_unlabeled || isUnlabeledBarcode(it.barcode))
        );
        const photoMeta = {
          rmaType: determinedRmaType,
          customerName: determinedRmaType === 'supplier_outbound' ? null : capturedStoreBranch,
          storeBranch: determinedRmaType === 'supplier_outbound' ? null : capturedStoreBranch,
          supplierName: capturedItems[0]?.supplier_name,
          is_unlabeled: submissionHasUnlabeled
        };

        // 1. Upload damaged item photos sequentially so the folder is created once and reused for all photos
        const uploadedPhotosByItem = {};
        const allUploadedDamagedUrls = [];
        let rmaDamagedFolderId = null;
        let rmaDamagedFolderUrl = null;

        for (const item of capturedItems) {
          uploadedPhotosByItem[item.id] = [];
          if (Array.isArray(item.photoFiles)) {
            for (const p of item.photoFiles) {
              if (!p?.file) continue;
              const meta = { ...photoMeta, targetFolderId: rmaDamagedFolderId };
              let res = null;
              try {
                res = await catalogService.uploadPhotoWithDetails(p.file, rmaNumber, 'damaged_items', meta);
              } catch (upErr) {
                console.warn('Drive upload error, falling back to base64:', upErr);
              }
              if (res?.url) {
                uploadedPhotosByItem[item.id].push(res.url);
                allUploadedDamagedUrls.push(res.url);
              } else {
                // Fallback to base64 so user's real photo is NEVER lost!
                try {
                  const b64 = await catalogService.fileToBase64(p.file);
                  if (b64) {
                    uploadedPhotosByItem[item.id].push(b64);
                    allUploadedDamagedUrls.push(b64);
                  }
                } catch (b64Err) {
                  console.warn('Base64 fallback error:', b64Err);
                }
              }
              if (res?.rmaFolderId && !rmaDamagedFolderId) {
                rmaDamagedFolderId = res.rmaFolderId;
                rmaDamagedFolderUrl = res.rmaFolderUrl;
              }
            }
          }
        }

        // 2. Upload official paperwork photos sequentially so that the paperwork folder is created once
        const paperworkResults = [];
        let rmaPaperworkFolderId = null;
        let rmaPaperworkFolderUrl = null;

        for (const item of capturedPaperworkPhotos) {
          if (!item.file) continue;
          const meta = { ...photoMeta, targetFolderId: rmaPaperworkFolderId };
          let res = null;
          try {
            res = await catalogService.uploadPhotoWithDetails(item.file, rmaNumber, 'official_paperwork', meta);
          } catch (upErr) {
            console.warn('Paperwork upload error, falling back to base64:', upErr);
          }
          if (res?.url) {
            paperworkResults.push(res);
          } else {
            try {
              const b64 = await catalogService.fileToBase64(item.file);
              if (b64) {
                paperworkResults.push({ url: b64 });
              }
            } catch (b64Err) {
              console.warn('Paperwork base64 fallback error:', b64Err);
            }
          }
          if (res?.rmaFolderId && !rmaPaperworkFolderId) {
            rmaPaperworkFolderId = res.rmaFolderId;
            rmaPaperworkFolderUrl = res.rmaFolderUrl;
          }
        }

        const uploadedPaperworkUrls = paperworkResults.map(r => r?.url).filter(Boolean);
        const gdriveFolderUrl = rmaDamagedFolderUrl || rmaPaperworkFolderUrl || paperworkResults[0]?.rmaFolderUrl || null;
        const gdriveFolderId = rmaDamagedFolderId || rmaPaperworkFolderId || paperworkResults[0]?.rmaFolderId || null;

        const res = await catalogService.submitReport({
          rmaNumber,
          barcode: primaryBarcode,
          name: primaryName,
          productName: primaryName,
          rma_type: determinedRmaType,
          is_parent: isBatchManifestTicket,
          product: isBatchManifestTicket ? null : (capturedItems[0]?.detectedProduct || null),
          quantity: totalQuantityCount,
          pieces_per_case: !isBatchManifestTicket ? (capturedItems[0]?.pieces_per_case || null) : null,
          total_items: totalItemsCount,
          total_quantity: totalQuantityCount,
          items: capturedItems.map(it => ({
            barcode: it.barcode,
            code: (it.code && it.code !== it.barcode) ? it.code : ((it.sku && it.sku !== it.barcode) ? it.sku : null),
            sku: (it.sku && it.sku !== it.barcode) ? it.sku : ((it.code && it.code !== it.barcode) ? it.code : null),
            name: it.name,
            productName: it.name,
            quantity: it.quantity,
            unit_name: it.unit_name,
            unit: it.unit_name,
            pieces_per_case: it.pieces_per_case || null,
            price: it.price,
            price_with_vat: it.price_with_vat,
            supplier_name: it.supplier_name,
            reason: it.reason,
            explanation: it.explanation,
            expiry_date: it.expiry_date || null,
            batch_lot_number: it.batch_lot_number || null,
            si_number: it.si_number || null,
            dr_number: it.dr_number || null,
            po_number: it.po_number || null,
            is_unlabeled: Boolean(it.is_unlabeled || isUnlabeledBarcode(it.barcode)),
            photos: uploadedPhotosByItem[it.id] || []
          })),
          reporterName: capturedReporterName,
          reporterContact: capturedReporterContact,
          reason: primaryReason,
          explanation: primaryExplanation,
          photos: allUploadedDamagedUrls.length > 0 ? allUploadedDamagedUrls : [],
          paperwork_photos: uploadedPaperworkUrls,
          si_number: capturedSiNumber,
          dr_number: capturedDrNumber,
          po_number: capturedPoNumber,
          invoice_dr_number: capturedInvoiceDrNumber,
          supplier_name: resolvedSupplierFromPortal,
          store_branch: capturedStoreBranch,
          expiry_date: capturedEarliestExpiry || capturedItems[0]?.expiry_date || null,
          batch_lot_number: capturedBatchLotNumber,
          condition_grade: mapReasonToConditionGrade(primaryReason),
          notes: effectiveIsTestMode ? '[TEST_MODE] Sandbox Return' : null,
          ai_document_metadata: {
            ...(capturedPaperworkMetadata || {}),
            ...(submissionHasUnlabeled ? { is_unlabeled: true, provisional_barcode: primaryBarcode } : {}),
            ...(effectiveIsTestMode ? { is_test: true, test_mode: true } : {})
          },
          google_drive_folder_url: gdriveFolderUrl,
          google_drive_folder_id: gdriveFolderId,
          gps: capturedGps,
          customRecipients: null
        });

        if (res?.report) {
          recordSessionSubmittedQr(res.report);
          setRecentReportsList(prev => [res.report, ...prev.filter(r => r.rma_number !== rmaNumber)]);
        }
        setTimeout(() => {
          refreshAllData();
        }, 100);
      } catch (err) {
        console.error('Background report sync error:', err);
        showToast(`Database sync warning: ${err.message || 'Could not sync report to database'}`, 'error');
      }
    })();
  };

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
          gateSession?.stream_type === 'rma_editor' ? (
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
            <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 p-3.5 sm:p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xs">
              <div className="flex items-center gap-2.5 min-w-0 w-full sm:w-auto">
                <div className="p-2 rounded-2xl bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-900 text-blue-600 dark:text-blue-400 shrink-0">
                  {gateSession?.type === 'internal_warehouse' ? <Building2 className="w-4 h-4" /> : <Package className="w-4 h-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white leading-tight break-words">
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

              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end w-full sm:w-auto pt-2 sm:pt-0 border-t border-slate-100 dark:border-slate-800 sm:border-t-0">
                {activeSessionSubmittedReports.length >= 1 && (
                  <button
                    type="button"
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
                            : 'Official return reports saved to database & sent directly to supplier & Assigned AEs.'}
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

                  {submitSuccessReport.total_items > 1 ? (
                    <>
                      <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                        <span className="text-slate-500 dark:text-slate-400">Manifest Summary:</span>
                        <strong className="font-mono text-blue-700 dark:text-blue-300">
                          {formatManifestBreakdown(submitSuccessReport.items, true)}
                        </strong>
                      </div>
                      {submitSuccessReport.rma_type !== 'supplier_outbound' && (
                        <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                          <span className="text-slate-500 dark:text-slate-400">Store / Branch:</span>
                          <strong className="text-slate-800 dark:text-slate-200">{submitSuccessReport.store_branch || 'N/A'}</strong>
                        </div>
                      )}
                      <div className="pt-1 space-y-1">
                        <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 block">
                          Included Manifest Items:
                        </span>
                        <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                          {submitSuccessReport.items.map((it, idx) => (
                            <div key={idx} className="flex justify-between items-center text-[11px] bg-white/80 dark:bg-slate-800/80 p-1.5 rounded-lg border border-emerald-200/70 dark:border-emerald-900/50">
                              <span className="truncate pr-2 font-bold text-slate-800 dark:text-slate-200">
                                • {it.name || it.productName} ({it.barcode})
                              </span>
                              <span className="font-mono font-black shrink-0 text-slate-900 dark:text-white">
                                {formatQuantityWithPackSize(it.quantity, it.unit_name || it.unit || 'pc', it.pieces_per_case || it.piecesPerCase)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                        <span className="text-slate-500 dark:text-slate-400">Barcode:</span>
                        <strong className="font-mono text-slate-800 dark:text-slate-200">{submitSuccessReport.barcode}</strong>
                      </div>
                      <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                        <span className="text-slate-500 dark:text-slate-400">Item:</span>
                        <strong className="text-slate-800 dark:text-slate-200 text-right truncate ml-2">{submitSuccessReport.productName}</strong>
                      </div>
                      <div className="flex justify-between border-b border-emerald-200/80 dark:border-emerald-900/60 pb-1.5">
                        <span className="text-slate-500 dark:text-slate-400">Reason:</span>
                        <strong className="text-slate-800 dark:text-slate-200">{submitSuccessReport.reason}</strong>
                      </div>
                    </>
                  )}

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
                        {submitSuccessReport.total_items > 1
                          ? formatManifestBreakdown(submitSuccessReport.items, true)
                          : formatQuantityWithPackSize(
                            submitSuccessReport.quantity || 1,
                            submitSuccessReport.unit_name || 'pc',
                            submitSuccessReport.items?.[0]?.pieces_per_case || submitSuccessReport.items?.[0]?.piecesPerCase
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
                      {(submitSuccessReport.expiry_date || submitSuccessReport.items?.[0]?.expiry_date) && (
                        <div>Expiry (YYYY-MM-DD): <strong className="font-mono text-slate-700 dark:text-slate-300">{formatDateYmd(submitSuccessReport.expiry_date || submitSuccessReport.items?.[0]?.expiry_date) || submitSuccessReport.expiry_date || submitSuccessReport.items?.[0]?.expiry_date}</strong></div>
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

                {/* 1. LINE ITEM DETAILS & MANIFEST BUILDER */}
                <div className="p-4 sm:p-5 rounded-3xl bg-slate-50/70 dark:bg-slate-800/40 border-2 border-slate-200 dark:border-slate-800 space-y-4 shadow-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="block text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <Package className="w-4 h-4 text-blue-600" />
                      <span>1. Return Item Details</span>
                    </label>
                    {manifestItems.length > 0 && (
                      <span className="text-[10px] font-bold text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/60 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-full whitespace-nowrap">
                        {manifestItems.length} queued{barcodeInput.trim() ? ' + 1 active' : ''}
                      </span>
                    )}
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
                        <Tag className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span>🏷️ Missing Barcode / Unlabeled Item? Click here to report</span>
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
                        required={manifestItems.length === 0}
                        value={barcodeInput}
                        readOnly={isUnlabeledItem}
                        onChange={(e) => setBarcodeInput(e.target.value.replace(/[\r\n]/g, ''))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                          }
                        }}
                        placeholder={isUnlabeledItem ? "🏷️ Missing / Damaged Barcode (Auto-Assigned System Tag)" : (manifestItems.length > 0 ? "Scan or type another product barcode / SKU..." : "Scan or type product barcode / SKU here...")}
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
                      ) : barcodeInput.trim() ? (
                        <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full">
                          Custom name for label & triage
                        </span>
                      ) : null}
                    </div>

                    <div className="relative w-full">
                      <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="text"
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
                            Per-item supplier set
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">
                            Supports multi-supplier batches
                          </span>
                        )}
                      </div>
                      <div className="relative w-full">
                        <Building className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none z-10" />
                        <SupplierInput
                          id="intake-item-supplier-input"
                          name="intakeItemSupplierName"
                          value={itemSupplierName}
                          onChange={setItemSupplierName}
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

                  {/* Recognized Product Banner */}
                  {isCheckingBarcode ? (
                    <div className="p-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-2 text-slate-500 dark:text-slate-400">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      <span>Checking database for recognized item...</span>
                    </div>
                  ) : detectedProduct ? (
                    <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 rounded-2xl flex items-center gap-3 animate-in fade-in">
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
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300 bg-emerald-200/60 dark:bg-emerald-900/60 px-2 py-0.5 rounded-full inline-block mb-0.5">
                          Recognized Product
                        </span>
                        <div className="font-bold text-slate-900 dark:text-white text-xs truncate">
                          {detectedProduct.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          SKU: {detectedProduct.code} • ₱{Number(detectedProduct.priceWithVat || 0).toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ) : barcodeInput.trim() ? (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-2xl text-xs flex items-center gap-2 text-amber-800 dark:text-amber-200 animate-in fade-in">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>
                        Barcode not yet registered. You can enter the product name above so it appears as the Returned Item on the box label and return voucher! Admin staff will be notified to record the item details.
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
                              #{idx + 1}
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

                  {/* Add Another Item to Return Button (secondary outlined style so primary Submit Return remains unambiguous) */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleAddManifestItem}
                      className="w-full py-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 border-2 border-indigo-300 dark:border-indigo-700 font-extrabold text-xs uppercase tracking-wider rounded-2xl flex items-center justify-center gap-2 shadow-2xs transition-all active:scale-[0.99] cursor-pointer"
                    >
                      <Plus className="w-4 h-4 shrink-0" />
                      <span>Add Another Item to Return</span>
                    </button>
                  </div>
                </div>

                {/* QUEUED RETURN MANIFEST PREVIEW */}
                {manifestItems.length > 0 && (
                  <div className="p-4 sm:p-5 rounded-3xl bg-blue-50/60 dark:bg-blue-950/25 border-2 border-blue-200 dark:border-blue-900/60 space-y-3 animate-in fade-in shadow-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-blue-600 text-white rounded-lg shadow-xs">
                          <FileText className="w-4 h-4" />
                        </div>
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                          Queued Return Manifest ({manifestItems.length} {manifestItems.length === 1 ? 'Item' : 'Items'})
                        </h3>
                      </div>
                      <div className="text-xs font-black text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/60 px-2.5 py-1 rounded-full border border-blue-200 dark:border-blue-800">
                        {formatManifestBreakdown(manifestItems, true)}
                      </div>
                    </div>

                    <div className="space-y-2 overflow-visible pr-1">
                      {manifestItems.map((item, idx) => (
                        <div
                          key={item.id || idx}
                          data-manifest-item-index={idx}
                          className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col gap-2.5 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {item.photoFiles && item.photoFiles.length > 0 ? (
                                <img
                                  src={item.photoFiles[0].previewUrl}
                                  alt={item.name}
                                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                  <Package className="w-5 h-5" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-bold text-xs text-slate-900 dark:text-white break-words leading-snug">
                                  {item.name}
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap mt-0.5">
                                  <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded font-bold">
                                    {item.code || item.barcode}
                                  </span>
                                  <span className="font-black text-blue-600 dark:text-blue-400">
                                    Qty: {formatQuantityWithPackSize(item.quantity, item.unit_name || item.unit, item.pieces_per_case || item.piecesPerCase)}
                                  </span>
                                  {item.expiry_date && (
                                    <span className="bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-1.5 py-0.2 rounded-full font-bold">
                                      Expiry Date: {formatDateYmd(item.expiry_date) || item.expiry_date}
                                    </span>
                                  )}
                                  <span className="bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 px-1.5 py-0.2 rounded-full font-bold">
                                    {item.reason}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveManifestItem(item.id)}
                              className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition-colors cursor-pointer shrink-0"
                              title="Remove this item from return manifest"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Inline Editable Qty (and Per-Item Supplier in Supplier RTV mode) */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 items-center">
                            <div className={`${isSupplierRtvPortal ? 'sm:col-span-5' : 'sm:col-span-12'} flex items-center gap-1.5`}>
                              <span className="text-[10px] font-black uppercase text-slate-500 shrink-0">Qty:</span>
                              <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 p-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateManifestItem(item.id, { quantity: Math.max(1, (Number(item.quantity) || 1) - 1) })}
                                  aria-label={`Decrease quantity for ${item.name}`}
                                  className="w-6 h-6 rounded bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-black flex items-center justify-center cursor-pointer hover:text-blue-600"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <input
                                  type="number"
                                  min="1"
                                  max="99999"
                                  aria-label={`Quantity for ${item.name}`}
                                  value={item.quantity ?? 1}
                                  onChange={(e) => handleUpdateManifestItem(item.id, { quantity: e.target.value })}
                                  className="w-12 text-center text-xs font-black text-slate-900 dark:text-white bg-transparent border-0 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleUpdateManifestItem(item.id, { quantity: (Number(item.quantity) || 1) + 1 })}
                                  aria-label={`Increase quantity for ${item.name}`}
                                  className="w-6 h-6 rounded bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-black flex items-center justify-center cursor-pointer hover:text-blue-600"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                              {(item.unit_name || item.unit) === 'case' && (
                                <label className="inline-flex items-center gap-1 ml-1 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                  <span>Pcs/Case:</span>
                                  <input
                                    type="number"
                                    min="1"
                                    max="10000"
                                    aria-label={`Pieces per case for ${item.name}`}
                                    value={item.pieces_per_case ?? ''}
                                    onChange={(e) => handleUpdateManifestItem(item.id, { pieces_per_case: e.target.value })}
                                    className="w-14 px-1.5 py-0.5 rounded-lg border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-slate-900 text-xs font-mono font-black text-center text-slate-900 dark:text-white"
                                  />
                                </label>
                              )}
                              <span className="text-[10px] font-bold text-slate-500">{item.unit_name || item.unit || 'pc'}</span>
                            </div>

                            {isSupplierRtvPortal && (
                              <div className="sm:col-span-7 flex flex-col xs:flex-row sm:flex-row sm:items-center gap-1 sm:gap-1.5 min-w-0">
                                <span className="text-[10px] font-black uppercase text-slate-500 shrink-0">Supplier:</span>
                                <div className="flex-1 min-w-0 w-full">
                                  <SupplierInput
                                    id={`manifest-item-supplier-${idx}`}
                                    name={`manifestItemSupplier_${idx}`}
                                    value={!isPlaceholderSupplier(item.supplier_name) ? item.supplier_name : ''}
                                    onChange={(val) => handleUpdateManifestItem(item.id, { supplier_name: val })}
                                    placeholder="Supplier name (optional)"
                                    className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-[11px] font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                                  />
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Optional Per-Item Commercial Docs (SI / DR / PO) & Batch/Lot # */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1.5 border-t border-slate-100/80 dark:border-slate-800/80">
                            <input
                              type="text"
                              aria-label={`Item ${idx + 1} SI #`}
                              value={item.si_number || ''}
                              onChange={(e) => handleUpdateManifestItem(item.id, { si_number: e.target.value })}
                              placeholder="SI # (opt.)"
                              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[10.5px] font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                            />
                            <input
                              type="text"
                              aria-label={`Item ${idx + 1} DR #`}
                              value={item.dr_number || ''}
                              onChange={(e) => handleUpdateManifestItem(item.id, { dr_number: e.target.value })}
                              placeholder="DR # (opt.)"
                              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[10.5px] font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                            />
                            <input
                              type="text"
                              aria-label={`Item ${idx + 1} PO #`}
                              value={item.po_number || ''}
                              onChange={(e) => handleUpdateManifestItem(item.id, { po_number: e.target.value })}
                              placeholder="Original PO # (opt.)"
                              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[10.5px] font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                            />
                            <input
                              type="text"
                              aria-label={`Item ${idx + 1} Batch / Lot #`}
                              value={item.batch_lot_number || ''}
                              onChange={(e) => handleUpdateManifestItem(item.id, { batch_lot_number: e.target.value })}
                              placeholder="Lot # (opt.)"
                              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[10.5px] font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                      💡 All queued items will be bundled under ONE RMA Box Label &amp; tracking number. Total batch quantity updates automatically ({formatManifestBreakdown(manifestItems, false)} across {manifestItems.length} item{manifestItems.length === 1 ? '' : 's'}).
                    </p>
                  </div>
                )}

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
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="text"
                        required
                        value={gateSession?.authorized_email || reporterContact}
                        onChange={(e) => {
                          if (!gateSession?.authorized_email) {
                            setReporterContact(e.target.value);
                          }
                        }}
                        readOnly={Boolean(gateSession?.authorized_email)}
                        placeholder="Phone No. or Email *"
                        className={`w-full pl-10 pr-3.5 py-2.5 border rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none shadow-2xs ${gateSession?.authorized_email
                          ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 cursor-not-allowed text-emerald-950 dark:text-emerald-200'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 focus:border-blue-600'
                          }`}
                      />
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
                  disabled={isSubmitting || (manifestItems.length === 0 && !barcodeInput.trim())}
                  className="w-full py-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-sm rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition-all active:scale-[0.99] cursor-pointer"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : (
                    <Send className="w-5 h-5" />
                  )}
                  <span>
                    {isSubmitting
                      ? 'Uploading Proof & Saving...'
                      : manifestItems.length > 0
                        ? `Submit Return Manifest (${manifestItems.length + (barcodeInput.trim() ? 1 : 0)} Items)`
                        : 'Submit Return Report'}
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
            customer_reports: 'Customer Returns Hub',
            reports: 'Customer Returns Hub',
            supplier_claims: 'Supplier Claims (RTV)',
            credit_memos: 'Credit Memos Ledger',
            pending_barcodes: 'Awaiting SKU Queue',
            rma_reports: 'Full Audit & Reports',
            archive_trash: 'Archive & 30-Day Trash Bin',
            supplier_directory: 'Supplier Emails Directory',
            warehouse_locations: 'Warehouse Locations & GPS',
            rma_invites: 'Customer & RMA Invites',
            roles_access: 'Roles & Team Access',
            api_keys: 'API Keys & Webhooks',
            sandbox: 'Test Mode Sandbox',
            settings: 'System Settings'
          }[adminActiveTab] || 'Operations Dashboard';

          const normalizedTab = adminActiveTab === 'reports' ? 'customer_reports' : adminActiveTab;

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
                isTestMode={Boolean(isTestMode || normalizedTab === 'sandbox' || (normalizedTab === 'credit_memos' && creditMemoScopeIsTest))}
                counts={{
                  customerInbound: customerInboundReports.length,
                  supplierClaims: supplierOutboundReports.length,
                  creditMemos: liveCreditMemosList.length,
                  pendingBarcodes: pendingBarcodesList.length,
                  products: savedProductsList.length,
                  allLiveReports: liveReportsList.length,
                  archiveTrash: archivedReportsList.length + trashedReportsList.length,
                  supplierContacts: (supplierDirSyncTick >= 0 ? supplierDirectoryService.getCachedDirectory({ isTestMode }).length : 0),
                  locations: getWarehouseLocations().length,
                  staff: staffList.length || 25,
                  sandbox: testReportsList.length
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
                        {activeRouteTitle}
                      </h1>
                      <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shrink-0 whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Live Auto-Sync</span>
                      </span>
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

                  {/* Compact 5-Card Enterprise KPI Strip (clickable shortcuts into key operational routes) */}
                  <div className="print:hidden grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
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

                    {/* KPI 2: Customer Inbound + Quick Jump to Credit Memos Ledger */}
                    <div
                      onClick={() => openLiveCustomerHub('returns')}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl px-3.5 py-2.5 shadow-2xs cursor-pointer transition-all hover:shadow-sm flex items-center justify-between gap-2 ${normalizedTab === 'customer_reports' ? 'border-blue-500 ring-2 ring-blue-100 dark:ring-blue-900/40' : 'border-slate-200 dark:border-slate-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">Customer Inbound</div>
                        <div className="flex items-center flex-wrap gap-2 mt-0.5">
                          <span className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight">{customerInboundReports.length}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCreditMemoScopeIsTest(false);
                              setAdminActiveTab('credit_memos');
                            }}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-pointer whitespace-nowrap"
                            title="Open Credit Memos Ledger"
                          >
                            <span>CM ({liveCreditMemosList.length}) →</span>
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                          ₱{liveCreditMemosList.reduce((acc, m) => acc + Number(m.credit_amount || m.amount || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credited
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
                        <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono leading-tight">{supplierOutboundReports.length}</div>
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
                      currentUser={currentUser}
                    />
                  )}

                  {/* COMPACT COWORKER INVENTORY & PROCUREMENT QUEUES STRIP (Returns & Supplier Claims only) */}
                  {(
                    normalizedTab === 'customer_reports' ||
                    normalizedTab === 'supplier_claims' ||
                    normalizedTab === 'sandbox'
                  ) && (
                    <div className="print:hidden bg-slate-900 dark:bg-slate-950 border border-slate-800 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black uppercase tracking-wider shrink-0">
                          WMS / ERP Sync
                        </span>
                        <span className="text-xs font-black text-white leading-snug">
                          Coworker Inventory &amp; Procurement Queues {normalizedTab === 'sandbox' ? '(Sandbox)' : ''}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setCoworkerQueueFilter(coworkerQueueFilter === 'restock' ? 'all' : 'restock')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer border ${coworkerQueueFilter === 'restock'
                            ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm ring-2 ring-emerald-400/40'
                            : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border-emerald-500/40'
                            }`}
                          title="Filter table to items triaged as Restock to Inventory or Replacement Received"
                        >
                          <span>📦 Ready to Restock ({hubReadyToRestockCount})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCoworkerQueueFilter(coworkerQueueFilter === 'reorder' ? 'all' : 'reorder')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer border ${coworkerQueueFilter === 'reorder'
                            ? 'bg-amber-600 text-white border-amber-500 shadow-sm ring-2 ring-amber-400/40'
                            : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border-amber-500/40'
                            }`}
                          title="Filter table to items flagged for Supplier Replacement PO re-order"
                        >
                          <span>🔄 Supplier Re-Order ({hubReorderNeededCount})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCoworkerQueueFilter(coworkerQueueFilter === 'scrap_no_reorder' ? 'all' : 'scrap_no_reorder')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer border ${coworkerQueueFilter === 'scrap_no_reorder'
                            ? 'bg-rose-700 text-white border-rose-600 shadow-sm ring-2 ring-rose-400/40'
                            : 'bg-slate-800 hover:bg-slate-700 text-rose-300 border-rose-500/40'
                            }`}
                          title="Filter table to items marked as Scrap / Write-Off without supplier re-order"
                        >
                          <span>🚫 No Re-Order / Write-Off ({hubScrappedNoReorderCount})</span>
                        </button>

                        {coworkerQueueFilter !== 'all' && (
                          <button
                            type="button"
                            onClick={() => setCoworkerQueueFilter('all')}
                            className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors cursor-pointer"
                          >
                            Clear Filter
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* OPERATIONS: CUSTOMER RETURNS HUB */}
                  {normalizedTab === 'customer_reports' && (
                    <CustomerHubTab
                      reportsList={liveReportsList}
                      creditMemosList={liveCreditMemosList}
                      savedProductsList={savedProductsList}
                      currentUser={currentUser}
                      coworkerQueueFilter={coworkerQueueFilter}
                      onClearCoworkerQueueFilter={() => setCoworkerQueueFilter('all')}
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
                      onOpenCreditMemo={handleOpenCreditMemoForReport}
                      onOpenCreateCreditMemo={handleOpenCreateCreditMemo}
                      onEditCreditMemo={handleEditCreditMemo}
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
                      onOpenQuickAction={(rmaNumber) => {
                        setQuickRmaNumber(rmaNumber);
                        setIsQuickRmaModalOpen(true);
                      }}
                      onViewQR={(reportOrList) => openQrModal(reportOrList)}
                      onViewExplanation={(info) => setViewingExplanationModal(info)}
                      onOpenSimpleWizard={(reportOrList) => openSimpleWizardModal(reportOrList, 'wizard')}
                      onOpenPickupForm={(reportOrList) => openPickupFormModal(reportOrList)}
                      onOpenMatrixExport={() => setMatrixExportModal({ isOpen: true, stream: 'overall', isTestMode: false })}
                      onResetToPending={handleResetReportToPending}
                      savedProductsList={savedProductsList}
                      coworkerQueueFilter={coworkerQueueFilter}
                      isTestMode={false}
                    />
                  )}

                  {/* OPERATIONS: DEDICATED CREDIT MEMOS LEDGER */}
                  {normalizedTab === 'credit_memos' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-2.5 shadow-2xs">
                        <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                          Ledger Environment Scope:
                        </div>
                        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700" role="group" aria-label="Credit Memos Environment Scope">
                          <button
                            type="button"
                            onClick={() => setCreditMemoScopeIsTest(false)}
                            className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                              !creditMemoScopeIsTest
                                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            🟢 Live Credit Memos ({liveCreditMemosList.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setCreditMemoScopeIsTest(true)}
                            className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                              creditMemoScopeIsTest
                                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            🧪 Sandbox Credit Memos ({testCreditMemosList.length})
                          </button>
                        </div>
                      </div>
                      <CreditMemosTab
                        creditMemosList={creditMemoScopeIsTest ? testCreditMemosList : liveCreditMemosList}
                        onOpenCreateModal={handleOpenCreateCreditMemo}
                        onEditCreditMemo={handleEditCreditMemo}
                        onViewVoucher={handleViewCreditMemoVoucher}
                        onPrintBulk={handleViewCreditMemoVoucher}
                        onRequestDeleteCreditMemo={requestDeleteCreditMemo}
                        onRequestBulkDeleteCreditMemo={requestBulkDeleteCreditMemos}
                        recentReportsList={creditMemoScopeIsTest ? testReportsList : liveReportsList}
                        currentUser={currentUser}
                        isTestMode={creditMemoScopeIsTest}
                      />
                    </div>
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

                  {/* CATALOG & RECORDS: FULL AUDIT & REPORTS (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'rma_reports' && (
                    <RMAReportsModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      onClose={() => setAdminActiveTab('customer_reports')}
                      reports={liveReportsList}
                      liveReportsList={liveReportsList}
                      testReportsList={testReportsList}
                      liveCreditMemosList={liveCreditMemosList}
                      testCreditMemosList={testCreditMemosList}
                      currentUser={currentUser}
                      onDeleteReport={requestDeleteReport}
                      onBulkDeleteReport={requestBulkDeleteReports}
                      creditMemosList={liveCreditMemosList}
                      savedProductsList={savedProductsList}
                      isTestMode={false}
                      onEditProductFromReport={handleEditProductFromReport}
                      onViewReportQR={(repOrList) => openQrModal(repOrList)}
                      onOpenCreditMemo={(rep) => handleOpenCreditMemoForReport(rep)}
                      onViewCreditMemoVoucher={(memo) => handleViewCreditMemoVoucher(memo)}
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
                      onRefresh={refreshAllData}
                      onRestore={handleRestoreFromTrashOrArchive}
                      onPermanentlyDelete={handlePermanentlyDeleteReport}
                      onEmptyTrash={handleEmptyTrash}
                      onViewPhoto={(photoObj) => setLightboxPhoto(photoObj)}
                      savedProductsList={savedProductsList}
                    />
                  )}

                  {/* DIRECTORY & LOCATIONS: SUPPLIER DIRECTORY (EMBEDDED NATIVE PAGE) */}
                  {normalizedTab === 'supplier_directory' && (
                    <SupplierDirectoryModal
                      isOpen={true}
                      isEmbeddedPage={true}
                      isTestMode={isTestMode}
                      currentUser={currentUser}
                      onClose={() => setAdminActiveTab('supplier_claims')}
                      onShowToast={showToast}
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
                  {normalizedTab === 'rma_invites' && (
                    <CustomerRMAInvitesModal
                      isOpen={true}
                      isEmbeddedPage={true}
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

                  {/* QA & SYSTEM: TEST MODE SANDBOX */}
                  {normalizedTab === 'sandbox' && (
                    <TestModeSandboxTab
                      testReportsList={testReportsList}
                      testCreditMemosList={testCreditMemosList}
                      savedProductsList={savedProductsList}
                      currentUser={currentUser}
                      coworkerQueueFilter={coworkerQueueFilter}
                      onClearCoworkerQueueFilter={() => setCoworkerQueueFilter('all')}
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
                        setCreditMemoScopeIsTest(true);
                        setAdminActiveTab('credit_memos');
                      }}
                      onOpenCreateCreditMemo={handleOpenCreateCreditMemo}
                      onOpenCreditMemoForReport={handleOpenCreditMemoForReport}
                      onEditCreditMemo={handleEditCreditMemo}
                      onViewCreditMemoVoucher={handleViewCreditMemoVoucher}
                      onRequestDeleteCreditMemo={requestDeleteCreditMemo}
                      onRequestBulkDeleteCreditMemos={requestBulkDeleteCreditMemos}
                      onOpenQuickAction={(rmaNumber) => {
                        setQuickRmaNumber(rmaNumber);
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
                    />
                  )}

                </main>
              </div>
            </div>
          );
        })()}

      </div>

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

      {/* Full Reports Modal */}
      <RMAReportsModal
        isOpen={isReportsModalOpen}
        onClose={() => setIsReportsModalOpen(false)}
        reports={adminActiveTab === 'sandbox' ? testReportsList : liveReportsList}
        currentUser={currentUser}
        onDeleteReport={requestDeleteReport}
        onBulkDeleteReport={requestBulkDeleteReports}
        creditMemosList={adminActiveTab === 'sandbox' ? testCreditMemosList : liveCreditMemosList}
        savedProductsList={savedProductsList}
        isTestMode={adminActiveTab === 'sandbox'}
        onEditProductFromReport={handleEditProductFromReport}
        onViewReportQR={(repOrList) => openQrModal(repOrList)}
        onOpenCreditMemo={(rep) => {
          setIsReportsModalOpen(false);
          handleOpenCreditMemoForReport(rep);
        }}
        onViewCreditMemoVoucher={(memo) => {
          setIsReportsModalOpen(false);
          handleViewCreditMemoVoucher(memo);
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
        currentUser={currentUser}
        onSaved={async (prod) => {
          const barcode = prod?.barcode ? String(prod.barcode).trim() : '';
          const name = prod?.name || '';
          const code = prod?.code || prod?.sku || '';
          const supplierName = prod?.supplier_name || prod?.supplierName || 'Savemore';
          const price = Number(prod?.price || 0);
          const priceWithVat = Number(prod?.price_with_vat || prod?.priceWithVat || price || 0);
          const unitName = prod?.unit_name || prod?.unitName || 'pc';
          const piecesPerCase = prod?.pieces_per_case || prod?.piecesPerCase || null;
          const aeName = prod?.ae_name || prod?.aeName || null;
          const aeEmail = prod?.ae_email || prod?.aeEmail || null;
          const childIdToMatch = prod?.child_id || editingProduct?.child_id;

          if (barcode) {
            // Optimistically update in-memory reports state so UI shows Logged & SKU immediately
            setRecentReportsList(prev => prev.map(rep => {
              let updated = { ...rep };
              const isManifestParent = rep.is_parent || (String(rep.name || '').toLowerCase().startsWith('batch return manifest'));
              if (rep.barcode && String(rep.barcode).trim() === barcode) {
                updated = {
                  ...updated,
                  name: isManifestParent ? rep.name : (name || rep.name),
                  code: code || rep.code,
                  status: 'under_inspection',
                  supplier_name: supplierName,
                  price: price,
                  price_with_vat: priceWithVat,
                  unit_name: unitName,
                  pieces_per_case: piecesPerCase
                };
              }
              // Also update child items inside rep.items JSON array
              let parsedItems = Array.isArray(updated.items)
                ? [...updated.items]
                : (typeof updated.items === 'string' ? JSON.parse(updated.items || '[]') : []);
              if (parsedItems.length > 0) {
                let itemsChanged = false;
                parsedItems = parsedItems.map(it => {
                  const matchesBarcode = barcode && it.barcode && String(it.barcode).trim() === barcode;
                  const matchesId = childIdToMatch && it.id && String(it.id) === String(childIdToMatch);
                  if (matchesBarcode || matchesId) {
                    itemsChanged = true;
                    return {
                      ...it,
                      code: code,
                      sku: code,
                      name: name || it.name,
                      productName: name || it.productName || it.name,
                      price: price,
                      price_with_vat: priceWithVat,
                      supplier_name: supplierName,
                      unit_name: unitName,
                      pieces_per_case: piecesPerCase
                    };
                  }
                  return it;
                });
                if (itemsChanged) {
                  updated.items = parsedItems;
                }
              }
              return updated;
            }));

            // Optimistically update savedProductsList so manifest drawer badge immediately turns green
            setSavedProductsList(prev => {
              const idx = prev.findIndex(p => p.barcode && String(p.barcode).trim() === barcode);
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
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = newEntry;
                return next;
              }
              return [...prev, newEntry];
            });

            // Persist to Supabase rma_items, parent rma_reports items array, and report records
            try {
              // 1. Update rma_items child table by numeric child id and barcode safely
              if (childIdToMatch && /^\d+$/.test(String(childIdToMatch))) {
                try {
                  await supabase
                    .from('rma_items')
                    .update({
                      sku: code,
                      name: name,
                      price: price,
                      price_with_vat: priceWithVat,
                      supplier_name: supplierName,
                      unit_name: unitName
                    })
                    .eq('id', Number(childIdToMatch));
                } catch (e) {
                  console.warn('Notice updating rma_items by ID:', e?.message);
                }
              }
              if (barcode) {
                try {
                  await supabase
                    .from('rma_items')
                    .update({
                      sku: code,
                      name: name,
                      price: price,
                      price_with_vat: priceWithVat,
                      supplier_name: supplierName,
                      unit_name: unitName
                    })
                    .eq('barcode', String(barcode));
                } catch (e) {
                  console.warn('Notice updating rma_items by barcode:', e?.message);
                }
              }

              // 2. Update parent rma_reports JSON items array
              const { data: parentsWithItems } = await supabase
                .from('rma_reports')
                .select('id, items')
                .not('items', 'is', null);

              if (parentsWithItems && parentsWithItems.length > 0) {
                for (const pr of parentsWithItems) {
                  let pItems = Array.isArray(pr.items)
                    ? pr.items
                    : (typeof pr.items === 'string' ? JSON.parse(pr.items || '[]') : []);
                  let hasMatch = false;
                  pItems = pItems.map(it => {
                    const matchesBarcode = barcode && it.barcode && String(it.barcode).trim() === barcode;
                    const matchesId = childIdToMatch && it.id && String(it.id) === String(childIdToMatch);
                    if (matchesBarcode || matchesId) {
                      hasMatch = true;
                      return {
                        ...it,
                        code: code,
                        sku: code,
                        name: name || it.name,
                        productName: name || it.productName || it.name,
                        price: price,
                        price_with_vat: priceWithVat,
                        supplier_name: supplierName,
                        unit_name: unitName
                      };
                    }
                    return it;
                  });
                  if (hasMatch) {
                    await supabase
                      .from('rma_reports')
                      .update({ items: pItems })
                      .eq('id', pr.id);
                  }
                }
              }

              // 3. Update rma_reports matching barcode (strictly protect parent manifest names)
              const { data: matchedPending } = await supabase
                .from('rma_reports')
                .select('*')
                .eq('barcode', barcode)
                .or('status.eq.pending_admin_details,name.ilike.%unidentified%');

              await supabase
                .from('rma_reports')
                .update({
                  code: code,
                  price: price,
                  price_with_vat: priceWithVat,
                  supplier_name: supplierName,
                  unit_name: unitName,
                  ae_name: aeName,
                  ae_email: aeEmail,
                  status: 'under_inspection'
                })
                .eq('barcode', barcode);

              // Update name only on non-parent records
              await supabase
                .from('rma_reports')
                .update({ name: name })
                .eq('barcode', barcode)
                .neq('is_parent', true)
                .not('name', 'ilike', 'Batch Return Manifest%');

              // If this return was waiting for SKU assignment, dispatch the official RMA report notification email!
              if (matchedPending && matchedPending.length > 0) {
                for (const rep of matchedPending) {
                  const isTestActive = isTestRecord(rep) || effectiveIsTestMode || (typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true');
                  const enrichedReport = {
                    ...rep,
                    name: name,
                    code: code,
                    price: price,
                    price_with_vat: priceWithVat,
                    supplier_name: supplierName,
                    unit_name: unitName,
                    ae_name: aeName,
                    ae_email: aeEmail,
                    status: 'under_inspection'
                  };
                  notificationService.sendRMANotification(enrichedReport, isTestActive).catch(e => {
                    console.warn('Background RMA report notification notice on SKU assignment:', e);
                  });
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

      {/* Finance Credit Memo Issue / Edit Modal */}
      <CreditMemoModal
        isOpen={isCreditMemoModalOpen}
        onClose={() => {
          setIsCreditMemoModalOpen(false);
          setSelectedCreditMemoReport(null);
          setSelectedCreditMemoReports([]);
          setEditingCreditMemo(null);
          restoreQuickRmaIfPending();
        }}
        report={selectedCreditMemoReport}
        reports={selectedCreditMemoReports}
        creditMemo={editingCreditMemo}
        currentUser={currentUser}
        isTestMode={Boolean(
          adminActiveTab === 'sandbox' ||
          (adminActiveTab === 'credit_memos' && creditMemoScopeIsTest) ||
          isTestRecord(editingCreditMemo) ||
          isTestRecord(selectedCreditMemoReport) ||
          selectedCreditMemoReports.some(r => isTestRecord(r))
        )}
        reportsList={
          Boolean(
            adminActiveTab === 'sandbox' ||
            (adminActiveTab === 'credit_memos' && creditMemoScopeIsTest) ||
            isTestRecord(editingCreditMemo) ||
            isTestRecord(selectedCreditMemoReport) ||
            selectedCreditMemoReports.some(r => isTestRecord(r))
          )
            ? testReportsList.filter(r => (r.rma_type === 'customer_inbound' || !r.rma_type) && !isManifestSubItem(r, testReportsList))
            : customerInboundReports
        }
        savedProductsList={savedProductsList}
        creditMemosCount={
          Boolean(
            adminActiveTab === 'sandbox' ||
            (adminActiveTab === 'credit_memos' && creditMemoScopeIsTest) ||
            isTestRecord(editingCreditMemo) ||
            isTestRecord(selectedCreditMemoReport) ||
            selectedCreditMemoReports.some(r => isTestRecord(r))
          )
            ? testCreditMemosList.length
            : liveCreditMemosList.length
        }
        onAssignSku={(targetRep) => {
          setIsCreditMemoModalOpen(false);
          handleEditProductFromReport(targetRep);
        }}
        onSaved={(memo) => {
          if (memo) {
            const linkedRmas = new Set(getCreditMemoRmaNumbers(memo).map(String));
            const linkedIds = new Set([
              ...(Array.isArray(memo.consolidated_report_ids) ? memo.consolidated_report_ids : []),
              memo.report_id
            ].filter(Boolean).map(String));
            setRecentReportsList(prev => prev.map(r => {
              if (
                (r.rma_number && linkedRmas.has(String(r.rma_number))) ||
                (r.id && linkedIds.has(String(r.id)))
              ) {
                return { ...r, status: 'credit_memo_issued' };
              }
              return r;
            }));
          }
          refreshAllData();
          showToast(`Credit Memo ${memo.credit_memo_number} saved!`, 'success');
          restoreQuickRmaIfPending();
        }}
        onViewVoucher={(memo) => {
          setVoucherModalMemo(memo);
          setIsVoucherModalOpen(true);
        }}
      />

      {/* FINANCIAL VALIDATION & SAFETY GUARD MODAL FOR CREDIT MEMO */}
      {creditMemoWarningTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-amber-500/30 max-w-md w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 shadow-inner">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  {creditMemoWarningTarget.title || "Financial Validation & Safety Guard"}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {creditMemoWarningTarget.message || "Cannot issue Finance Credit Memo for ₱0.00 or unassigned SKU. Please click 'Assign SKU' first to register the official item code and verified price into the catalog."}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCreditMemoWarningTarget(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Dismiss
              </button>
              {creditMemoWarningTarget.item && (
                <button
                  type="button"
                  onClick={() => {
                    const target = creditMemoWarningTarget.item;
                    setCreditMemoWarningTarget(null);
                    handleEditProductFromReport(target);
                  }}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-blue-500/20 cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Assign SKU Now</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Official Printable Credit Memorandum Voucher Modal */}
      <CreditMemoVoucherModal
        isOpen={isVoucherModalOpen}
        onClose={() => {
          setIsVoucherModalOpen(false);
          setVoucherModalMemo(null);
          setVoucherModalMemos([]);
          restoreQuickRmaIfPending();
        }}
        creditMemo={voucherModalMemo}
        creditMemos={voucherModalMemos}
      />

      {/* Fullscreen Image Lightbox Modal */}
      <ImageLightboxModal
        isOpen={Boolean(lightboxPhoto)}
        imageUrl={lightboxPhoto?.url}
        images={lightboxPhoto?.images || (lightboxPhoto?.url ? [lightboxPhoto.url] : [])}
        initialIndex={lightboxPhoto?.initialIndex || 0}
        title={lightboxPhoto?.title}
        subtitle={lightboxPhoto?.subtitle}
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
        onCapture={async (files) => {
          const target = cameraCaptureTarget;
          setCameraCaptureTarget(null);
          if (!files?.length) return;
          if (target === 'paperwork') {
            await processPaperworkFiles(files);
          } else {
            await appendStampedItemPhotos(files);
          }
        }}
      />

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
        currentUser={currentUser}
        gateSession={gateSession}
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
        onOpenCreditMemo={(rep, existing) => {
          const currentRma = rep?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          if (existing) {
            setEditingCreditMemo(existing);
            setSelectedCreditMemoReport(rep);
            setSelectedCreditMemoReports([]);
            setIsCreditMemoModalOpen(true);
          } else {
            handleOpenCreditMemoForReport(rep);
          }
        }}
        onViewCreditMemoVoucher={(memo) => {
          const currentRma = memo?.rma_number || quickRmaNumber;
          setQuickRmaNumber(currentRma);
          setPendingQuickRmaNumber(currentRma);
          setIsQuickRmaModalOpen(false);
          setVoucherModalMemo(memo);
          setIsVoucherModalOpen(true);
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
              const rmaMatch = r && r.rma_number && updated.rma_number && String(r.rma_number) === String(updated.rma_number) && !r.parent_rma_id;
              return (idMatch || rmaMatch) ? { ...r, ...updated } : r;
            }));
          }
        }}
        onRefresh={(updated, newChild) => {
          if (newChild) {
            setRecentReportsList(prev => {
              const filtered = prev.filter(r => r.id !== newChild.id && r.rma_number !== newChild.rma_number);
              const updatedList = filtered.map(r => {
                if (updated && (r.id === updated.id || (r.rma_number && r.rma_number === updated.rma_number))) {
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
              const rmaMatch = r && r.rma_number && updated.rma_number && String(r.rma_number) === String(updated.rma_number) && !r.parent_rma_id;
              if (idMatch || rmaMatch) {
                return { ...r, ...updated };
              }
              // Also synchronize child sub-items if parent manifest's supplier was updated
              if (updated.id && r && r.parent_rma_id && String(r.parent_rma_id) === String(updated.id)) {
                return {
                  ...r,
                  supplier_name: updated.supplier_name || r.supplier_name,
                  supplier: updated.supplier || r.supplier
                };
              }
              return r;
            }));
          }
          refreshAllData();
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
        onSuccess={(updatedOrList) => {
          const updatedList = Array.isArray(updatedOrList)
            ? updatedOrList.filter(Boolean)
            : (updatedOrList ? [updatedOrList] : []);
          if (updatedList.length > 0) {
            setRecentReportsList(prev => prev.map(r => {
              const match = updatedList.find(updated => {
                const idMatch = r && r.id && updated.id && String(r.id) === String(updated.id);
                const rmaMatch = r && r.rma_number && updated.rma_number && String(r.rma_number) === String(updated.rma_number) && !r.parent_rma_id;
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

      {/* Standalone Dual-Copy US Letter Pickup Form Preview / Re-print Modal */}
      <SupplierPickupFormModal
        isOpen={Boolean(pickupFormReport) || pickupFormReports.length > 0}
        onClose={() => {
          setPickupFormReport(null);
          setPickupFormReports([]);
          restoreQuickRmaIfPending();
        }}
        report={pickupFormReport}
        reports={pickupFormReports}
        allReports={recentReportsList}
        catalogProducts={savedProductsList}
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
        <div role={toastMessage.type === 'error' || toastMessage.type === 'warning' ? 'alert' : 'status'} className="print:hidden fixed top-[68px] right-4 left-4 sm:left-auto sm:max-w-sm z-[120] pointer-events-none animate-in fade-in slide-in-from-top-3">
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
            <span>{toastMessage.text}</span>
          </div>
        </div>
      )}

      {/* Universal Delete Confirmation Modal */}
      <DeleteConfirmationModal
        isOpen={Boolean(deleteModalState)}
        onClose={() => setDeleteModalState(null)}
        onConfirm={handleConfirmDelete}
        title={deleteModalState?.title || 'Confirm Deletion'}
        itemName={deleteModalState?.itemName}
        itemType={deleteModalState?.itemType || 'item'}
        itemDetails={deleteModalState?.itemDetails}
        isDeleting={isDeleteModalLoading}
      />


      {/* 1-Click Google Identity Lock Gatekeeper Screen */}
      <GatekeeperPinModal
        isOpen={(() => {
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

          // If visiting an invite link with a token, the Gatekeeper MUST be locked until this specific token is authenticated!
          if (urlToken) {
            return !gateSession || gateSession.token !== urlToken;
          }

          // Strictly allow direct public portal access without a "?token=" ONLY if authenticated as Super Admin
          if (currentUser?.role === 'super_admin') return false;

          // Lock public portal for everyone else (non-super-admins, regular staff, or unauthenticated visitors without a token)
          return true;
        })()}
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

    </div>
  );
}
