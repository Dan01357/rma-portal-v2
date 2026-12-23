import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileSpreadsheet,
  Send,
  Eye,
  Download,
  SlidersHorizontal,
  Search,
  CalendarClock,
  Save,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShieldAlert,
  Loader2,
  X,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ExternalLink,
  FlaskConical,
  Mail,
  CheckSquare,
  Square,
  RotateCcw,
  GitMerge
} from 'lucide-react';
import EntityMergeModal from './EntityMergeModal';
import { notificationService, SETTINGS_SYNC_EVENT } from '../services/notificationService';
import { isExternalEmailTypeEnabled } from '../utils/externalEmailPolicy';
import {
  supplierDirectoryService,
  SUPPLIER_DIRECTORY_EVENT
} from '../services/supplierDirectoryService';
import {
  DAY_OF_WEEK_OPTIONS,
  getDayOfWeekLabel,
  parseWeeklySupplierReportConfig,
  resolveWeeklyReportDateWindow,
  resolveEffectiveSupplierReportConfig,
  resolveSupplierNameForReport,
  filterActiveSupplierReportRows,
  groupSupplierRmasForWeeklyReport,
  buildWeeklySupplierReportXlsxBytes,
  buildWeeklySupplierReportEmailContent
} from '../utils/weeklySupplierReport';
import { replacementLedgerService } from '../services/replacementLedgerService';
import {
  formatTime12hFromHhmm,
  splitEmailStringOrList
} from '../utils/followUpWorkflow';
import {
  formatDateYmd,
  formatDateTimeYmdHm,
  formatPeso,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  isRealSupplierName
} from '../utils/rmaHelpers';
import { normalizeSupplierDirectoryKey } from '../utils/supplierDirectoryHelpers';

const PAGE_SIZE_OPTIONS = [25, 50, 100];

function base64ToUint8Array(base64Str) {
  const bin = atob(String(base64Str || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function downloadXlsxAttachment(attachment) {
  if (!attachment) return false;
  let bytes = null;
  if (attachment.bytes instanceof Uint8Array) {
    bytes = attachment.bytes;
  } else if (attachment.content instanceof Uint8Array) {
    bytes = attachment.content;
  } else if (typeof attachment.content === 'string' && attachment.content.length > 0) {
    bytes = base64ToUint8Array(attachment.content);
  }
  if (!bytes || bytes.length === 0) return false;
  const blob = new Blob([bytes], {
    type: attachment.contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = attachment.filename || 'Weekly_Supplier_RMA_Report.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

function formatRangeBadge(effectiveCfg, globalCfg) {
  const mode = effectiveCfg.rangeMode || globalCfg.rangeMode || 'rolling_days';
  const isOverride = effectiveCfg.isCustomOverride && effectiveCfg.rangeMode !== 'inherit';
  let label = '';
  if (mode === 'all_time') {
    label = 'All Time';
  } else if (mode === 'custom') {
    if (effectiveCfg.customStartDate && effectiveCfg.customEndDate) {
      label = `${effectiveCfg.customStartDate} → ${effectiveCfg.customEndDate}`;
    } else {
      label = 'Custom Range';
    }
  } else {
    label = `Past ${effectiveCfg.rollingDays || 7}d`;
  }
  return { label, isOverride };
}

/**
 * Operational Weekly Supplier RMA Reports Workspace
 * Lives under Admin Sidebar -> Supplier RTV -> Supplier Reports.
 * Supports 100-1,000+ suppliers with search, filters, pagination, bulk opt-in/out,
 * per-supplier overrides, All Time / Rolling / Custom ranges, instant .xlsx download,
 * single-supplier preview modal, and strict Live vs. Test Mode isolation.
 */
export default function SupplierReportsTab({
  reports = [],
  catalogProducts = [],
  supplierClaims = [],
  replacementLedger = [],
  isTestMode = false,
  currentUser = null,
  onNavigateToSupplierDirectory = null,
  onDataMerged = null
}) {
  const [savedConfig, setSavedConfig] = useState(() =>
    notificationService.getWeeklySupplierReportConfig(isTestMode)
  );
  const [config, setConfig] = useState(() =>
    notificationService.getWeeklySupplierReportConfig(isTestMode)
  );
  const [directory, setDirectory] = useState(() =>
    supplierDirectoryService.getCachedDirectory({ isTestMode })
  );
  const [extEmailConfig, setExtEmailConfig] = useState(() =>
    notificationService.getExternalEmailConfig(isTestMode)
  );

  // UI state
  const [isSaving, setIsSaving] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [rowBusyKey, setRowBusyKey] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);

  // Search, filter, pagination, selection
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'has_open' | 'enabled' | 'excluded' | 'missing_email' | 'paused'
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());

  // Modals
  const [previewModal, setPreviewModal] = useState(null); // { supplierName, loading, data, error }
  const [settingsModalSupplier, setSettingsModalSupplier] = useState(null); // row object
  const [supplierOverrideDraft, setSupplierOverrideDraft] = useState(null);
  const [confirmSendModal, setConfirmSendModal] = useState(null); // { title, description, supplierNames, count, onConfirm }
  const [showSupplierMergeModal, setShowSupplierMergeModal] = useState(false);

  // Mode-isolated Run History & Diagnostics
  const [logsState, setLogsState] = useState({ loading: false, statusSummary: null, logs: [] });
  const [replacementMetaMap, setReplacementMetaMap] = useState({});

  useEffect(() => {
    let active = true;
    replacementLedgerService.getMetaMap().then((meta) => {
      if (active && meta && typeof meta === 'object') setReplacementMetaMap(meta);
    }).catch(() => {});
    return () => { active = false; };
  }, [isTestMode]);

  // Sync when switching Live <-> Test Mode
  useEffect(() => {
    const fresh = notificationService.getWeeklySupplierReportConfig(isTestMode);
    setSavedConfig(fresh);
    setConfig(fresh);
    setDirectory(supplierDirectoryService.getCachedDirectory({ isTestMode }));
    setExtEmailConfig(notificationService.getExternalEmailConfig(isTestMode));
    setSelectedKeys(new Set());
    setPreviewModal(null);
    setSettingsModalSupplier(null);
    setConfirmSendModal(null);
    setFeedback(null);
    setCurrentPage(1);
  }, [isTestMode]);

  // Listen to settings & directory sync events
  useEffect(() => {
    const onSettingsSync = () => {
      const fresh = notificationService.getWeeklySupplierReportConfig(isTestMode);
      setSavedConfig(fresh);
      setConfig(fresh);
      setExtEmailConfig(notificationService.getExternalEmailConfig(isTestMode));
    };
    const onDirSync = () => {
      setDirectory(supplierDirectoryService.getCachedDirectory({ isTestMode }));
    };
    window.addEventListener(SETTINGS_SYNC_EVENT, onSettingsSync);
    window.addEventListener(SUPPLIER_DIRECTORY_EVENT, onDirSync);
    return () => {
      window.removeEventListener(SETTINGS_SYNC_EVENT, onSettingsSync);
      window.removeEventListener(SUPPLIER_DIRECTORY_EVENT, onDirSync);
    };
  }, [isTestMode]);

  const loadLogs = useCallback(async () => {
    setLogsState((p) => ({ ...p, loading: true }));
    const res = await notificationService.fetchWeeklySupplierReportLogs(isTestMode);
    setLogsState({
      loading: false,
      statusSummary: res?.statusSummary || null,
      logs: Array.isArray(res?.logs) ? res.logs : []
    });
  }, [isTestMode]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  // Check if global schedule defaults have unsaved changes
  const isScheduleDirty = useMemo(() => {
    const keys = [
      'enabled',
      'dayOfWeek',
      'sendTimePht',
      'rangeMode',
      'rollingDays',
      'customStartDate',
      'customEndDate',
      'includeAllActivePending',
      'includeAutoScrappedHeldSection'
    ];
    return keys.some((k) => config[k] !== savedConfig[k]);
  }, [config, savedConfig]);

  const customDateRangeInvalid = Boolean(
    config.rangeMode === 'custom' &&
    config.customStartDate &&
    config.customEndDate &&
    config.customStartDate > config.customEndDate
  );

  const globalDateWindowPreview = useMemo(
    () => resolveWeeklyReportDateWindow({ config }),
    [config]
  );

  const sandboxEmail = useMemo(
    () => notificationService.getTestSandboxEmail(),
    [isTestMode]
  );

  const globalExternalPaused = useMemo(() => {
    if (!extEmailConfig) return true;
    return !isExternalEmailTypeEnabled(extEmailConfig, 'supplier', 'weekly_supplier_report');
  }, [extEmailConfig]);

  const weeklyPausedReason = useMemo(() => {
    if (!extEmailConfig || extEmailConfig.supplierExternalEmailsEnabled !== true) {
      return 'External Supplier Emails are paused';
    }
    if (extEmailConfig.supplierEmailTypes?.weekly_supplier_report === false) {
      return 'Weekly Consolidated Supplier RMA Report external delivery is turned OFF';
    }
    return '';
  }, [extEmailConfig]);

  const enrichedReplacementLedger = useMemo(() => {
    const list = Array.isArray(replacementLedger) ? replacementLedger : [];
    return list.map((rep) => {
      const key = String(rep?.ref_number || rep?.replacement_ref || '').trim().toUpperCase();
      const saved = key ? replacementMetaMap[key] : null;
      if (!saved) return rep;
      return {
        ...rep,
        status: saved.status || rep.status,
        deduction_si_numbers: saved.deduction_si_numbers || rep.deduction_si_numbers,
        updated_at: saved.updated_at || rep.updated_at
      };
    });
  }, [replacementLedger, replacementMetaMap]);

  // Group ALL supplier_outbound RMAs (without filtering out excluded suppliers, so they remain visible in the table!)
  const groupedReportData = useMemo(() => {
    return groupSupplierRmasForWeeklyReport({
      reports,
      catalogProducts,
      supplierClaims,
      replacementLedger: enrichedReplacementLedger,
      supplierDirectory: directory,
      config,
      isTestMode,
      respectSupplierInclusion: false
    });
  }, [reports, catalogProducts, supplierClaims, enrichedReplacementLedger, directory, config, isTestMode]);

  // Build unified scalable supplier rows (Directory + RMAs + Overrides)
  const allSupplierRows = useMemo(() => {
    const map = new Map();

    const ensureEntry = (supplierName) => {
      const clean = String(supplierName || '').trim();
      const key = normalizeSupplierDirectoryKey(clean);
      if (!key) return null;
      if (!map.has(key)) {
        map.set(key, {
          supplierKey: key,
          supplierName: clean,
          inDirectory: false,
          emailToList: [],
          emailCcList: [],
          directoryEmailEnabled: true,
          group: null,
          allTimeRmaCount: 0,
          earliestRmaDate: ''
        });
      }
      return map.get(key);
    };

    // 1. Seed from Supplier Directory
    for (const entry of (Array.isArray(directory) ? directory : [])) {
      const name = entry?.supplier_name || entry?.supplierName;
      if (!isRealSupplierName(name)) continue;
      const row = ensureEntry(name);
      if (!row) continue;
      row.inDirectory = true;
      row.emailToList = splitEmailStringOrList(entry.email_to || entry.supplier_email_to || '');
      row.emailCcList = splitEmailStringOrList(entry.email_cc || entry.supplier_email_cc || '');
      row.directoryEmailEnabled = entry.email_enabled !== false;
    }

    // 2. Track all-time counts & earliest date from active supplier_outbound RMAs
    for (const r of (Array.isArray(reports) ? reports : [])) {
      if (!r || typeof r !== 'object') continue;
      if (isTrashedRecord(r) || isArchivedRecord(r)) continue;
      if (Boolean(isTestRecord(r)) !== Boolean(isTestMode)) continue;
      if (String(r.rma_type || '').toLowerCase() !== 'supplier_outbound') continue;
      const sName = resolveSupplierNameForReport(r, catalogProducts);
      if (!isRealSupplierName(sName)) continue;
      const row = ensureEntry(sName);
      if (!row) continue;
      row.allTimeRmaCount += 1;
      const ymd = formatDateYmd(r.created_at);
      if (ymd && (!row.earliestRmaDate || ymd < row.earliestRmaDate)) {
        row.earliestRmaDate = ymd;
      }
    }

    // 3. Attach grouped report buckets
    for (const grp of (groupedReportData?.groups || [])) {
      const row = ensureEntry(grp.supplierName);
      if (!row) continue;
      row.group = grp;
    }

    // 4. Hide orphaned zero-RMA suppliers (not present in Supplier RTV) & compute effective settings
    return filterActiveSupplierReportRows(Array.from(map.values()))
      .map((row) => {
        const eff = resolveEffectiveSupplierReportConfig(config, row.supplierKey);
        const pendingCount = row.group?.pendingPickup?.length || 0;
        const resolvedCount = row.group?.completedResolved?.length || 0;
        const heldCount = row.group?.autoScrappedHeld?.length || 0;
        const notPickedUpCount = row.group?.notPickedUp?.length ?? (pendingCount + heldCount);
        const alreadyPickedUpCount = row.group?.alreadyPickedUp?.length ?? resolvedCount;
        const unpricedCount = Number(row.group?.unpricedCount || 0);
        const totalInWindow = row.group?.allItems?.length || 0;
        const totalValueWithVat = Number(row.group?.totalValueWithVat || 0);
        const debitClaimsCount = Number(row.group?.debitClaimsCount || 0);
        const replacementsCount = Number(row.group?.replacementsCount || 0);
        const hasEmail = row.emailToList.length > 0;
        const isEmailPaused = globalExternalPaused || !row.directoryEmailEnabled;
        const rangeBadge = formatRangeBadge(eff, config);

        return {
          ...row,
          effectiveConfig: eff,
          includedInWeekly: eff.includedInWeekly,
          hasCustomOverride: eff.isCustomOverride,
          rangeBadge,
          pendingCount,
          resolvedCount,
          heldCount,
          notPickedUpCount,
          alreadyPickedUpCount,
          unpricedCount,
          totalInWindow,
          totalValueWithVat,
          debitClaimsCount,
          replacementsCount,
          hasEmail,
          isEmailPaused
        };
      })
      .sort((a, b) => {
        // Put suppliers with unpicked RMAs first, then alphabetical
        if (b.notPickedUpCount !== a.notPickedUpCount) return b.notPickedUpCount - a.notPickedUpCount;
        if (b.totalInWindow !== a.totalInWindow) return b.totalInWindow - a.totalInWindow;
        return a.supplierName.localeCompare(b.supplierName);
      });
  }, [directory, reports, isTestMode, groupedReportData, config, globalExternalPaused]);

  // Filter counts
  const filterCounts = useMemo(() => {
    let hasOpen = 0;
    let missingPrice = 0;
    let enabled = 0;
    let excluded = 0;
    let missingEmail = 0;
    let paused = 0;
    for (const row of allSupplierRows) {
      if (row.notPickedUpCount > 0) hasOpen += 1;
      if (row.unpricedCount > 0) missingPrice += 1;
      if (row.includedInWeekly) enabled += 1;
      else excluded += 1;
      if (!row.hasEmail) missingEmail += 1;
      if (row.isEmailPaused) paused += 1;
    }
    return {
      all: allSupplierRows.length,
      has_open: hasOpen,
      missing_price: missingPrice,
      enabled,
      excluded,
      missing_email: missingEmail,
      paused
    };
  }, [allSupplierRows]);

  // Filtered rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSupplierRows.filter((row) => {
      if (activeFilter === 'has_open' && row.notPickedUpCount === 0) return false;
      if (activeFilter === 'missing_price' && row.unpricedCount === 0) return false;
      if (activeFilter === 'enabled' && !row.includedInWeekly) return false;
      if (activeFilter === 'excluded' && row.includedInWeekly) return false;
      if (activeFilter === 'missing_email' && row.hasEmail) return false;
      if (activeFilter === 'paused' && !row.isEmailPaused) return false;

      if (q) {
        const hay = `${row.supplierName} ${row.emailToList.join(' ')} ${row.emailCcList.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allSupplierRows, activeFilter, searchQuery]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, activeFilter, pageSize]);

  // Persist config helper
  const persistConfig = async (nextConfig, successMsg = '') => {
    setIsSaving(true);
    try {
      const saved = await notificationService.saveWeeklySupplierReportConfig(nextConfig, isTestMode);
      setSavedConfig(saved);
      setConfig(saved);
      if (successMsg) {
        setFeedback({ type: 'success', message: successMsg });
      }
      return saved;
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed saving report settings.'
      });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveScheduleDefaults = async () => {
    if (customDateRangeInvalid) {
      setFeedback({ type: 'error', message: 'Start Date must be on or before End Date.' });
      return;
    }
    await persistConfig(
      config,
      `Saved default schedule (${getDayOfWeekLabel(config.dayOfWeek)} at ${formatTime12hFromHhmm(config.sendTimePht)} PHT) for ${isTestMode ? 'Test Mode Sandbox' : 'Live Production'}.`
    );
  };

  // Toggle single supplier auto-send inclusion immediately
  const handleToggleSupplierInclusion = async (row) => {
    const nextIncluded = !row.includedInWeekly;
    const prevOverride = config.supplierOverrides?.[row.supplierKey] || {};
    const nextOverrides = { ...(config.supplierOverrides || {}) };
    const updated = {
      includedInWeekly: nextIncluded,
      rangeMode: prevOverride.rangeMode || 'inherit',
      rollingDays: prevOverride.rollingDays || 7,
      customStartDate: prevOverride.customStartDate || '',
      customEndDate: prevOverride.customEndDate || ''
    };
    if (updated.includedInWeekly && updated.rangeMode === 'inherit') {
      delete nextOverrides[row.supplierKey];
    } else {
      nextOverrides[row.supplierKey] = updated;
    }
    const nextCfg = parseWeeklySupplierReportConfig({ ...config, supplierOverrides: nextOverrides });
    setConfig(nextCfg);
    await persistConfig(
      nextCfg,
      `${row.supplierName} ${nextIncluded ? 'included in' : 'excluded from'} automatic weekly reports.`
    );
  };

  // Bulk include / exclude selected suppliers
  const handleBulkInclusion = async (include) => {
    if (selectedKeys.size === 0) return;
    const nextOverrides = { ...(config.supplierOverrides || {}) };
    for (const key of selectedKeys) {
      const prev = nextOverrides[key] || {};
      const updated = {
        includedInWeekly: include,
        rangeMode: prev.rangeMode || 'inherit',
        rollingDays: prev.rollingDays || 7,
        customStartDate: prev.customStartDate || '',
        customEndDate: prev.customEndDate || ''
      };
      if (updated.includedInWeekly && updated.rangeMode === 'inherit') {
        delete nextOverrides[key];
      } else {
        nextOverrides[key] = updated;
      }
    }
    const nextCfg = parseWeeklySupplierReportConfig({ ...config, supplierOverrides: nextOverrides });
    setConfig(nextCfg);
    const count = selectedKeys.size;
    await persistConfig(
      nextCfg,
      `${count} supplier${count === 1 ? '' : 's'} ${include ? 'included in' : 'excluded from'} automatic weekly reports.`
    );
    setSelectedKeys(new Set());
  };

  // Selection helpers
  const allVisibleSelected = paginatedRows.length > 0 && paginatedRows.every((r) => selectedKeys.has(r.supplierKey));
  const toggleSelectAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        paginatedRows.forEach((r) => next.delete(r.supplierKey));
      } else {
        paginatedRows.forEach((r) => next.add(r.supplierKey));
      }
      return next;
    });
  };
  const toggleSelectRow = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Instant client-side .xlsx download for a single supplier (genuine OOXML Uint8Array bytes)
  const handleDownloadSupplierXlsx = (row) => {
    if (!row.group || row.totalInWindow === 0) {
      setFeedback({
        type: 'error',
        message: `No matching RMAs found for ${row.supplierName} in the active date window (${row.rangeBadge.label}).`
      });
      return;
    }
    const xlsxPkg = buildWeeklySupplierReportXlsxBytes({
      group: row.group,
      dateWindow: row.group.effectiveDateWindow || globalDateWindowPreview,
      isTestMode
    });
    if (downloadXlsxAttachment(xlsxPkg)) {
      setFeedback({
        type: 'success',
        message: `Downloaded ${xlsxPkg.filename} (${row.totalInWindow} RMA item${row.totalInWindow === 1 ? '' : 's'}).`
      });
    }
  };

  // Single-supplier Preview Modal (instant local preview + server dry-run routing verification)
  const handleOpenPreview = async (row) => {
    setPreviewModal({
      supplierName: row.supplierName,
      row,
      loading: true,
      data: null,
      error: null
    });

    // Save unsaved overrides first if dirty so backend preview matches UI
    if (isScheduleDirty) {
      await persistConfig(config);
    }

    try {
      const res = await notificationService.runWeeklySupplierReportNow({
        isTestMode,
        dryRun: true,
        force: true,
        respectSchedule: false,
        supplierName: row.supplierName
      });
      const matched = res?.suppliers?.[0] || null;
      if (res?.success && matched) {
        setPreviewModal({
          supplierName: row.supplierName,
          row,
          loading: false,
          data: matched,
          dateWindow: matched.dateWindow || res.dateWindow,
          error: null
        });
        return;
      }

      // Fallback to client-side preview if supplier has local RMAs or server returned empty
      if (row.group && row.totalInWindow > 0) {
        const win = row.group.effectiveDateWindow || globalDateWindowPreview;
        const xlsxPkg = buildWeeklySupplierReportXlsxBytes({ group: row.group, dateWindow: win, isTestMode });
        const content = buildWeeklySupplierReportEmailContent({
          group: row.group,
          dateWindow: win,
          isTestMode,
          attachFilename: xlsxPkg?.filename || ''
        });
        setPreviewModal({
          supplierName: row.supplierName,
          row,
          loading: false,
          dateWindow: win,
          data: {
            supplierName: row.supplierName,
            totalRmas: row.totalInWindow,
            pendingPickupCount: row.pendingCount,
            completedResolvedCount: row.resolvedCount,
            autoScrappedHeldCount: row.heldCount,
            notPickedUpCount: row.notPickedUpCount,
            alreadyPickedUpCount: row.alreadyPickedUpCount,
            unpricedCount: row.unpricedCount,
            totalValueWithVat: row.totalValueWithVat,
            debitClaimsCount: row.debitClaimsCount,
            replacementsCount: row.replacementsCount,
            deliveredTo: isTestMode ? [sandboxEmail] : (row.emailToList.length > 0 ? row.emailToList : ['Internal RMA Team']),
            deliveredCc: isTestMode ? [] : row.emailCcList,
            externalSuppressed: row.isEmailPaused,
            subject: content.subject,
            attachmentFilename: xlsxPkg?.filename || null,
            previewHtml: content.html
          },
          error: null
        });
      } else {
        setPreviewModal({
          supplierName: row.supplierName,
          row,
          loading: false,
          data: null,
          error: `No Supplier RTV RMAs match ${row.supplierName} for ${row.rangeBadge.label}. Try switching this supplier's Date Range to "All Time (Start to Finish)".`
        });
      }
    } catch (err) {
      setPreviewModal({
        supplierName: row.supplierName,
        row,
        loading: false,
        data: null,
        error: err?.message || 'Failed generating report preview.'
      });
    }
  };

  // Dispatch execution (single, selected, or full weekly batch)
  const executeDispatch = async ({ supplierNames = null, label = '' } = {}) => {
    setIsBatchRunning(true);
    setFeedback(null);
    try {
      if (isScheduleDirty) {
        await persistConfig(config);
      }
      const res = await notificationService.runWeeklySupplierReportNow({
        isTestMode,
        dryRun: false,
        force: true,
        respectSchedule: false,
        ...(Array.isArray(supplierNames) && supplierNames.length === 1
          ? { supplierName: supplierNames[0] }
          : {}),
        ...(Array.isArray(supplierNames) && supplierNames.length > 1
          ? { supplierNames }
          : {})
      });
      if (!res?.success) {
        setFeedback({
          type: 'error',
          message: res?.error || res?.message || 'Report dispatch failed.'
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: `Sent ${res.emailsSent || 0} consolidated report email${res.emailsSent === 1 ? '' : 's'} in ${res.mode} (${label || res.dateWindow?.periodLabel || ''}).`
      });
      setSelectedKeys(new Set());
      loadLogs();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed dispatching supplier reports.'
      });
    } finally {
      setIsBatchRunning(false);
      setRowBusyKey('');
    }
  };

  const requestSendSingle = (row) => {
    if (isTestMode) {
      setRowBusyKey(row.supplierKey);
      executeDispatch({ supplierNames: [row.supplierName], label: row.supplierName });
      return;
    }
    const warnings = [];
    if (row.unpricedCount > 0) {
      warnings.push(`Price Warning: ${row.unpricedCount} item${row.unpricedCount === 1 ? '' : 's'} for ${row.supplierName} currently ${row.unpricedCount === 1 ? 'has' : 'have'} no unit price (₱0.00). Totals will exclude unpriced items until priced.`);
    }
    if (row.isEmailPaused) {
      warnings.push('External supplier delivery is currently paused for this supplier; the email will route to internal review recipients only.');
    }
    setConfirmSendModal({
      title: `Send Report to ${row.supplierName}?`,
      description: `This will immediately email the consolidated RMA report (.xlsx attached) for ${row.supplierName} (${row.totalInWindow} RMA item${row.totalInWindow === 1 ? '' : 's'}, ${row.rangeBadge.label}).`,
      recipientsSummary: row.hasEmail
        ? `To: ${row.emailToList.join(', ')}${row.emailCcList.length ? ` | CC: ${row.emailCcList.join(', ')}` : ''}`
        : 'No supplier email configured — will route to internal RMA fallback recipients.',
      warning: warnings.length > 0 ? warnings.join(' ') : null,
      confirmLabel: 'Send Report Now',
      onConfirm: async () => {
        setConfirmSendModal(null);
        setRowBusyKey(row.supplierKey);
        await executeDispatch({ supplierNames: [row.supplierName], label: row.supplierName });
      }
    });
  };

  const requestSendSelected = () => {
    const selectedRows = allSupplierRows.filter((r) => selectedKeys.has(r.supplierKey));
    if (selectedRows.length === 0) return;
    const names = selectedRows.map((r) => r.supplierName);
    const totalUnpricedSelected = selectedRows.reduce((sum, r) => sum + (r.unpricedCount || 0), 0);
    if (isTestMode) {
      executeDispatch({ supplierNames: names, label: `${names.length} selected supplier(s)` });
      return;
    }
    setConfirmSendModal({
      title: `Send Reports to ${names.length} Selected Supplier${names.length === 1 ? '' : 's'}?`,
      description: `Each selected supplier with matching RMAs will receive one consolidated email with an attached .xlsx workbook. External Email Delivery Controls remain enforced.`,
      recipientsSummary: names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : ''),
      warning: totalUnpricedSelected > 0
        ? `Price Warning: ${totalUnpricedSelected} item${totalUnpricedSelected === 1 ? '' : 's'} across the selected suppliers currently have missing unit prices (₱0.00).`
        : null,
      confirmLabel: `Send to ${names.length} Supplier${names.length === 1 ? '' : 's'}`,
      onConfirm: async () => {
        setConfirmSendModal(null);
        await executeDispatch({ supplierNames: names, label: `${names.length} selected supplier(s)` });
      }
    });
  };

  const requestSendWeeklyBatch = () => {
    const eligibleRows = allSupplierRows.filter((r) => r.includedInWeekly && r.totalInWindow > 0);
    const eligibleCount = eligibleRows.length;
    const totalUnpricedBatch = eligibleRows.reduce((sum, r) => sum + (r.unpricedCount || 0), 0);
    if (isTestMode) {
      executeDispatch({ label: `Test Batch (${eligibleCount} eligible)` });
      return;
    }
    const batchWarnings = [];
    if (totalUnpricedBatch > 0) {
      batchWarnings.push(`Price Warning: ${totalUnpricedBatch} item${totalUnpricedBatch === 1 ? '' : 's'} across eligible suppliers have missing unit prices (₱0.00).`);
    }
    if (globalExternalPaused) {
      batchWarnings.push(`${weeklyPausedReason || 'External supplier email delivery is currently paused'} in System Settings — reports will route to internal recipients only.`);
    }
    setConfirmSendModal({
      title: 'Send Weekly Batch Now (Live Production)?',
      description: `Dispatches consolidated RMA reports to ${eligibleCount} included supplier${eligibleCount === 1 ? '' : 's'} with matching RMAs. Excluded suppliers (${filterCounts.excluded}) will be skipped.`,
      recipientsSummary: `Default Window: ${globalDateWindowPreview.periodLabel} (per-supplier overrides honored)`,
      warning: batchWarnings.length > 0 ? batchWarnings.join(' ') : null,
      confirmLabel: `Send Live Batch (${eligibleCount})`,
      onConfirm: async () => {
        setConfirmSendModal(null);
        await executeDispatch({ label: `Live Batch (${eligibleCount} eligible)` });
      }
    });
  };

  // Per-Supplier Settings Modal handlers
  const openSupplierSettings = (row) => {
    const existing = config.supplierOverrides?.[row.supplierKey];
    setSettingsModalSupplier(row);
    setSupplierOverrideDraft({
      includedInWeekly: existing ? existing.includedInWeekly !== false : true,
      rangeMode: existing?.rangeMode || 'inherit',
      rollingDays: existing?.rollingDays || config.rollingDays || 7,
      customStartDate: existing?.customStartDate || '',
      customEndDate: existing?.customEndDate || ''
    });
  };

  const handleSaveSupplierOverride = async () => {
    if (!settingsModalSupplier || !supplierOverrideDraft) return;
    if (
      supplierOverrideDraft.rangeMode === 'custom' &&
      supplierOverrideDraft.customStartDate &&
      supplierOverrideDraft.customEndDate &&
      supplierOverrideDraft.customStartDate > supplierOverrideDraft.customEndDate
    ) {
      setFeedback({ type: 'error', message: 'Start Date must be on or before End Date.' });
      return;
    }
    const key = settingsModalSupplier.supplierKey;
    const nextOverrides = { ...(config.supplierOverrides || {}) };
    if (supplierOverrideDraft.includedInWeekly && supplierOverrideDraft.rangeMode === 'inherit') {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = { ...supplierOverrideDraft };
    }
    const nextCfg = parseWeeklySupplierReportConfig({ ...config, supplierOverrides: nextOverrides });
    setConfig(nextCfg);
    await persistConfig(nextCfg, `Updated report settings for ${settingsModalSupplier.supplierName}.`);
    setSettingsModalSupplier(null);
  };

  const handleResetSupplierOverride = async () => {
    if (!settingsModalSupplier) return;
    const nextOverrides = { ...(config.supplierOverrides || {}) };
    delete nextOverrides[settingsModalSupplier.supplierKey];
    const nextCfg = parseWeeklySupplierReportConfig({ ...config, supplierOverrides: nextOverrides });
    setConfig(nextCfg);
    await persistConfig(nextCfg, `Reset ${settingsModalSupplier.supplierName} to global defaults.`);
    setSettingsModalSupplier(null);
  };

  const activeEligibleCount = allSupplierRows.filter((r) => r.includedInWeekly && r.totalInWindow > 0).length;

  return (
    <div data-testid="supplier-reports-tab" className="space-y-5">
      {/* 1. PAGE HEADER — Single Primary CTA */}
      <div
        className={`p-5 sm:p-6 rounded-3xl border shadow-sm ${
          isTestMode
            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/80'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`p-2.5 rounded-2xl border shrink-0 ${
              isTestMode
                ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800'
            }`}>
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  Weekly Supplier RMA Reports
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase ${
                    isTestMode
                      ? 'bg-amber-500 text-white'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  {isTestMode ? 'Test Mode Sandbox' : 'Live Production'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Manage weekly consolidated supplier emails and <span className="font-mono font-bold">.xlsx</span> workbooks. Toggle suppliers in or out, override date ranges, or preview and send individual reports on demand.
              </p>
            </div>
          </div>

          {/* Actions: Secondary Merge Duplicates + Primary Send Batch */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              data-testid="supplier-reports-merge-btn"
              onClick={() => setShowSupplierMergeModal(true)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
              title="Merge duplicate supplier names into one canonical name"
            >
              <GitMerge className="w-4 h-4" />
              <span>Merge Duplicates</span>
            </button>
            <button
              type="button"
              data-testid={isTestMode ? 'send-test-batch-reports-btn' : 'send-live-batch-reports-btn'}
              disabled={isBatchRunning || activeEligibleCount === 0}
              onClick={requestSendWeeklyBatch}
              className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50 ${
                isTestMode
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {isBatchRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>
                {isTestMode
                  ? `Send Test Batch Now (${activeEligibleCount})`
                  : `Send Weekly Batch Now (${activeEligibleCount})`}
              </span>
            </button>
          </div>
        </div>

        {/* Test Mode Sandbox Isolation Banner */}
        {isTestMode && (
          <div
            data-testid="supplier-reports-sandbox-banner"
            className="mt-4 p-3 rounded-2xl bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5"
          >
            <FlaskConical className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <div>
              <strong>Sandbox Isolation Active:</strong> All test reports route exclusively to{' '}
              <span className="font-mono font-bold">{sandboxEmail}</span>. Live supplier addresses are never emailed in Test Mode, and run history below is isolated to Sandbox runs.
            </div>
          </div>
        )}

        {/* Global External Supplier Email Paused Notice (Live Mode) */}
        {!isTestMode && globalExternalPaused && (
          <div
            data-testid="supplier-reports-external-paused-banner"
            className="mt-4 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <strong>External Supplier Delivery Paused (Safe Internal Review Mode):</strong> {weeklyPausedReason ? `${weeklyPausedReason} — reports` : 'Reports'} will route to your internal RMA team with an audit banner listing the intended supplier recipients until enabled in <strong>System Settings → External Email Delivery Controls</strong>.
            </div>
          </div>
        )}
      </div>

      {/* Feedback Toast Banner */}
      {feedback && (
        <div
          data-testid="supplier-reports-feedback"
          className={`p-3.5 rounded-2xl text-xs font-bold border flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. SCHEDULE & DEFAULT SCOPE PANEL (Collapsible) */}
      <div
        data-testid="supplier-reports-schedule-panel"
        className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden"
      >
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setScheduleExpanded((v) => !v)}
            className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
          >
            <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
              Weekly Schedule &amp; Default Report Scope
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                config.enabled !== false
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
              }`}
            >
              {config.enabled !== false
                ? `${getDayOfWeekLabel(config.dayOfWeek)} ${formatTime12hFromHhmm(config.sendTimePht)} PHT`
                : 'Auto-Send Paused'}
            </span>
            {scheduleExpanded ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {scheduleExpanded && (
            <button
              type="button"
              data-testid="save-schedule-defaults-btn"
              disabled={isSaving || !isScheduleDirty || customDateRangeInvalid}
              onClick={handleSaveScheduleDefaults}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                isScheduleDirty
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
              }`}
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isSaving ? 'Saving...' : isScheduleDirty ? 'Save Schedule Defaults' : 'Defaults Saved'}</span>
            </button>
          )}
        </div>

        {scheduleExpanded && (
          <div className="p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Auto-Send Switch */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                    Auto-Send Weekly
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.enabled !== false}
                    data-testid="weekly-supplier-report-enabled-toggle"
                    onClick={() => setConfig((p) => ({ ...p, enabled: !(p.enabled !== false) }))}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                      config.enabled !== false
                        ? 'bg-indigo-600'
                        : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        config.enabled !== false ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  {config.enabled !== false
                    ? `Active: ${getDayOfWeekLabel(config.dayOfWeek)} at ${formatTime12hFromHhmm(config.sendTimePht)} PHT`
                    : 'Paused — manual sends and previews still work anytime.'}
                </p>
              </div>

              {/* Day of Week (muted when paused) */}
              <div
                className={`p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 transition-opacity ${
                  config.enabled === false ? 'opacity-55' : ''
                }`}
              >
                <label className="block text-xs font-black text-slate-800 dark:text-slate-100 mb-1.5">
                  Send Day (Asia/Manila)
                </label>
                <select
                  data-testid="weekly-supplier-report-day-select"
                  disabled={config.enabled === false}
                  value={config.dayOfWeek}
                  onChange={(e) => setConfig((p) => ({ ...p, dayOfWeek: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white disabled:cursor-not-allowed"
                >
                  {DAY_OF_WEEK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              {/* Honest Send Time Label */}
              <div
                className={`p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 transition-opacity ${
                  config.enabled === false ? 'opacity-55' : ''
                }`}
              >
                <label className="block text-xs font-black text-slate-800 dark:text-slate-100 mb-1.5">
                  Send Time (PHT)
                </label>
                <input
                  type="time"
                  data-testid="weekly-supplier-report-time-input"
                  disabled={config.enabled === false}
                  value={config.sendTimePht || '13:00'}
                  onChange={(e) => setConfig((p) => ({ ...p, sendTimePht: e.target.value || '13:00' }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white disabled:cursor-not-allowed"
                />
              </div>

              {/* Default Content Date Range */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <label className="block text-xs font-black text-slate-800 dark:text-slate-100 mb-1.5">
                  Default Content Date Range
                </label>
                <select
                  data-testid="weekly-supplier-report-range-mode"
                  value={config.rangeMode || 'rolling_days'}
                  onChange={(e) => setConfig((p) => ({ ...p, rangeMode: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="rolling_days">Rolling Days (Past 7 Days default)</option>
                  <option value="all_time">All Time (Start to Finish)</option>
                  <option value="custom">Custom Date Range</option>
                </select>
              </div>
            </div>

            {/* Range Details + Operational Inclusion Checkboxes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                {config.rangeMode === 'all_time' ? (
                  <div data-testid="all-time-range-hint" className="space-y-1">
                    <div className="text-xs font-black text-indigo-800 dark:text-indigo-300">
                      All Time (Start to Finish)
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Automatically covers every RMA on record for each supplier from their <strong>earliest recorded RMA date</strong> through <strong>today (PHT)</strong>.
                    </p>
                  </div>
                ) : config.rangeMode === 'custom' ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1">
                          Start Date
                        </label>
                        <input
                          type="date"
                          data-testid="weekly-supplier-report-start-date"
                          value={config.customStartDate || ''}
                          onChange={(e) => setConfig((p) => ({ ...p, customStartDate: e.target.value }))}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1">
                          End Date
                        </label>
                        <input
                          type="date"
                          data-testid="weekly-supplier-report-end-date"
                          value={config.customEndDate || ''}
                          onChange={(e) => setConfig((p) => ({ ...p, customEndDate: e.target.value }))}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                    {customDateRangeInvalid && (
                      <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        Start Date must be on or before End Date.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-slate-700 dark:text-slate-200">Lookback:</span>
                      <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-600 overflow-hidden bg-white dark:bg-slate-900">
                        {[7, 14, 30].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setConfig((p) => ({ ...p, rollingDays: d }))}
                            className={`px-3 py-1.5 text-[11px] font-black cursor-pointer transition-colors ${
                              Number(config.rollingDays) === d
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {d}d{d === 7 ? ' (Weekly)' : ''}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={365}
                          data-testid="weekly-supplier-report-rolling-days"
                          value={config.rollingDays || 7}
                          onChange={(e) =>
                            setConfig((p) => ({
                              ...p,
                              rollingDays: Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 7))
                            }))
                          }
                          className="w-16 px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white"
                        />
                        <span className="text-[11px] text-slate-500">days</span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Active window: <strong className="text-slate-700 dark:text-slate-200">{globalDateWindowPreview.periodLabel}</strong>
                    </p>
                  </div>
                )}
              </div>

              {/* Plain Warehouse/Finance Content Toggles */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <label
                  className={`flex items-start gap-2.5 ${
                    config.rangeMode === 'all_time' ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    data-testid="weekly-supplier-report-include-open"
                    disabled={config.rangeMode === 'all_time'}
                    checked={config.rangeMode === 'all_time' ? true : config.includeAllActivePending !== false}
                    onChange={(e) => setConfig((p) => ({ ...p, includeAllActivePending: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span className="text-[11px] text-slate-700 dark:text-slate-200">
                    <strong>Always include open / awaiting-pickup RMAs</strong>{' '}
                    {config.rangeMode === 'all_time'
                      ? '(automatically included in All Time mode)'
                      : '(even if filed before the selected date window)'}
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="weekly-supplier-report-include-autoscrap"
                    checked={config.includeAutoScrappedHeldSection !== false}
                    onChange={(e) => setConfig((p) => ({ ...p, includeAutoScrappedHeldSection: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span className="text-[11px] text-slate-700 dark:text-slate-200">
                    <strong>Include past-10-day held items still stored at the warehouse</strong> (available for supplier pickup; manually disposed items stay in Resolved)
                  </span>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. SCALABLE SUPPLIER REPORTS DIRECTORY & TABLE */}
      <div
        data-testid="supplier-reports-table-section"
        className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden"
      >
        {/* Search + Filter Pills Toolbar */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="supplier-reports-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search supplier name or recipient email..."
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500/30 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                <strong className="text-slate-800 dark:text-white">{filterCounts.enabled}</strong> of{' '}
                <strong className="text-slate-800 dark:text-white">{filterCounts.all}</strong> suppliers enabled for weekly auto-send
              </span>
              {onNavigateToSupplierDirectory && (
                <button
                  type="button"
                  onClick={onNavigateToSupplierDirectory}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] cursor-pointer"
                >
                  <span>Supplier Directory</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'All Suppliers', count: filterCounts.all },
              { id: 'has_open', label: 'Not Picked Up', count: filterCounts.has_open },
              { id: 'missing_price', label: 'Missing Prices', count: filterCounts.missing_price, isWarn: filterCounts.missing_price > 0 },
              { id: 'enabled', label: 'Auto-Send On', count: filterCounts.enabled },
              { id: 'excluded', label: 'Excluded', count: filterCounts.excluded },
              { id: 'missing_email', label: 'Missing Email', count: filterCounts.missing_email },
              { id: 'paused', label: 'Email Paused', count: filterCounts.paused }
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                data-testid={`supplier-filter-${pill.id}`}
                onClick={() => setActiveFilter(pill.id)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeFilter === pill.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : pill.isWarn
                      ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800 hover:bg-rose-100'
                      : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    activeFilter === pill.id
                      ? 'bg-white/20 text-white'
                      : pill.isWarn
                        ? 'bg-rose-200 dark:bg-rose-900 text-rose-900 dark:text-rose-100'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            ))}
          </div>

          {/* Bulk Action Bar */}
          {selectedKeys.size > 0 && (
            <div
              data-testid="supplier-reports-bulk-bar"
              className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="font-black text-indigo-900 dark:text-indigo-200">
                {selectedKeys.size} supplier{selectedKeys.size === 1 ? '' : 's'} selected
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBulkInclusion(true)}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 text-[11px] font-black hover:bg-indigo-100 cursor-pointer"
                >
                  Include in Weekly
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkInclusion(false)}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-black hover:bg-slate-100 cursor-pointer"
                >
                  Exclude from Weekly
                </button>
                <button
                  type="button"
                  disabled={isBatchRunning}
                  onClick={requestSendSelected}
                  className={`px-3 py-1.5 rounded-xl text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                    isTestMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Now to Selected ({selectedKeys.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKeys(new Set())}
                  className="px-2 py-1.5 text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Empty State */}
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No suppliers match your current search or filter.
          </div>
        ) : (
          <>
            {/* DESKTOP TABLE (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-5 pr-2 w-10">
                      <button
                        type="button"
                        onClick={toggleSelectAllVisible}
                        aria-label="Select all visible suppliers"
                        className="text-slate-500 hover:text-indigo-600 cursor-pointer"
                      >
                        {allVisibleSelected ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-3 min-w-[220px]">Supplier</th>
                    <th className="py-3 px-3 whitespace-nowrap">RMAs in Window</th>
                    <th className="py-3 px-3 min-w-[200px]">Recipients (To / CC)</th>
                    <th className="py-3 px-3 whitespace-nowrap">Date Range</th>
                    <th className="py-3 px-3 whitespace-nowrap">Auto-Send</th>
                    <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedRows.map((row) => {
                    const isSelected = selectedKeys.has(row.supplierKey);
                    const isBusy = rowBusyKey === row.supplierKey;
                    return (
                      <tr
                        key={row.supplierKey}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/20'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 pl-5 pr-2 align-top">
                          <button
                            type="button"
                            onClick={() => toggleSelectRow(row.supplierKey)}
                            aria-label={`Select ${row.supplierName}`}
                            className="mt-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-indigo-600" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        {/* Supplier Name — never prematurely clipped */}
                        <td className="py-3 px-3 align-top">
                          <div className="font-bold text-slate-900 dark:text-white leading-snug">
                            {row.supplierName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {row.heldCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                {row.heldCount} held &gt;10d
                              </span>
                            )}
                            {row.allTimeRmaCount > 0 && (
                              <span className="text-[10px] text-slate-400">
                                {row.allTimeRmaCount} all-time{row.earliestRmaDate ? ` (since ${row.earliestRmaDate})` : ''}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* RMAs in Window */}
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-black ${
                                row.notPickedUpCount > 0
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-800'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {row.notPickedUpCount} not picked up
                            </span>
                            {row.alreadyPickedUpCount > 0 && (
                              <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                {row.alreadyPickedUpCount} picked up
                              </span>
                            )}
                          </div>
                          {row.totalInWindow > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="text-[11px] text-slate-600 dark:text-slate-300 font-bold">
                                {formatPeso(row.totalValueWithVat)}
                                {(row.debitClaimsCount > 0 || row.replacementsCount > 0) && (
                                  <span className="font-normal text-slate-400 ml-1">
                                    • {[
                                      row.debitClaimsCount > 0 ? `${row.debitClaimsCount} claim${row.debitClaimsCount === 1 ? '' : 's'}` : '',
                                      row.replacementsCount > 0 ? `${row.replacementsCount} repl` : ''
                                    ].filter(Boolean).join(', ')}
                                  </span>
                                )}
                              </span>
                              {row.unpricedCount > 0 && (
                                <span
                                  data-testid="supplier-row-unpriced-badge"
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-800"
                                  title="Some RMA items have ₱0.00 unit price and are excluded from totals until priced."
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  {row.unpricedCount} unpriced
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Recipients (To / CC) */}
                        <td className="py-3 px-3 align-top">
                          {row.hasEmail ? (
                            <div className="space-y-0.5">
                              <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                                {row.emailToList.join(', ')}
                              </div>
                              {row.emailCcList.length > 0 && (
                                <div className="text-[10px] text-slate-500 font-mono">
                                  CC: {row.emailCcList.join(', ')}
                                </div>
                              )}
                              {row.isEmailPaused && (
                                <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                  <ShieldAlert className="w-3 h-3" />
                                  External Email Paused
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                              <AlertTriangle className="w-3 h-3" />
                              Missing Email
                            </span>
                          )}
                        </td>

                        {/* Date Range */}
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                              row.rangeBadge.isOverride
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {row.rangeBadge.label}
                          </span>
                        </td>

                        {/* Auto-Send Switch */}
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={row.includedInWeekly}
                            aria-label={`Include ${row.supplierName} in automatic weekly reports`}
                            onClick={() => handleToggleSupplierInclusion(row)}
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                              row.includedInWeekly
                                ? 'bg-emerald-500'
                                : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                row.includedInWeekly ? 'translate-x-4.5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </td>

                        {/* Row Actions */}
                        <td className="py-3 pl-3 pr-5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenPreview(row)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="Preview consolidated email"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              disabled={row.totalInWindow === 0}
                              onClick={() => handleDownloadSupplierXlsx(row)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              title="Download .xlsx workbook"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>.xlsx</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBatchRunning || isBusy || row.totalInWindow === 0}
                              onClick={() => requestSendSingle(row)}
                              className={`px-2.5 py-1.5 rounded-lg text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                                isTestMode
                                  ? 'bg-amber-600 hover:bg-amber-700'
                                  : 'bg-indigo-600 hover:bg-indigo-700'
                              }`}
                              title="Send report now for this supplier"
                            >
                              {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                              <span>Send</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openSupplierSettings(row)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                              title="Per-supplier report settings"
                              aria-label={`Settings for ${row.supplierName}`}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* MOBILE STACKED CARDS (<md) — Zero Truncation, Zero Double Scrollbars */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {paginatedRows.map((row) => {
                const isSelected = selectedKeys.has(row.supplierKey);
                const isBusy = rowBusyKey === row.supplierKey;
                return (
                  <div
                    key={row.supplierKey}
                    className={`p-4 space-y-3 ${isSelected ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSelectRow(row.supplierKey)}
                          className="mt-0.5 text-slate-400 cursor-pointer shrink-0"
                          aria-label={`Select ${row.supplierName}`}
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                            {row.supplierName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                row.notPickedUpCount > 0
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-800'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {row.notPickedUpCount} not picked up
                            </span>
                            {row.alreadyPickedUpCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                {row.alreadyPickedUpCount} picked up
                              </span>
                            )}
                            {row.unpricedCount > 0 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-800">
                                <AlertTriangle className="w-3 h-3" />
                                {row.unpricedCount} unpriced
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {row.rangeBadge.label}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={row.includedInWeekly}
                          onClick={() => handleToggleSupplierInclusion(row)}
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                            row.includedInWeekly ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                              row.includedInWeekly ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <span className="text-[10px] font-bold text-slate-500">
                          {row.includedInWeekly ? 'Auto ON' : 'Excluded'}
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] pl-6">
                      {row.hasEmail ? (
                        <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                          <Mail className="w-3 h-3 inline mr-1 text-slate-400" />
                          {row.emailToList.join(', ')}
                          {row.isEmailPaused && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-sans font-bold text-[10px]">
                              Paused
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300 font-bold">
                          <AlertTriangle className="w-3 h-3" /> Missing Email in Supplier Directory
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(row)}
                        className="py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        disabled={row.totalInWindow === 0}
                        onClick={() => handleDownloadSupplierXlsx(row)}
                        className="py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.xlsx</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBatchRunning || isBusy || row.totalInWindow === 0}
                        onClick={() => requestSendSingle(row)}
                        className={`py-2 rounded-xl text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${
                          isTestMode ? 'bg-amber-600' : 'bg-indigo-600'
                        }`}
                      >
                        {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        <span>Send</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openSupplierSettings(row)}
                        className="py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* PAGINATION FOOTER */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-slate-600 dark:text-slate-400">
                Showing{' '}
                <strong className="text-slate-900 dark:text-white">
                  {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRows.length)}
                </strong>{' '}
                of <strong className="text-slate-900 dark:text-white">{filteredRows.length}</strong> suppliers
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200"
                >
                  {PAGE_SIZE_OPTIONS.map((sz) => (
                    <option key={sz} value={sz}>{sz} / page</option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 px-1">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 4. COLLAPSED-BY-DEFAULT RUN HISTORY & DIAGNOSTICS (Mode-Isolated) */}
      <div
        data-testid="supplier-reports-diagnostics"
        className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setDiagnosticsExpanded((v) => !v)}
          className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Run History &amp; Delivery Diagnostics ({isTestMode ? 'Test Sandbox' : 'Live Production'})
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              • Last Run:{' '}
              <strong>
                {logsState.statusSummary?.lastRunAt
                  ? formatDateTimeYmdHm(logsState.statusSummary.lastRunAt)
                  : 'Never'}
              </strong>
              {logsState.statusSummary?.lastStats && (
                <>
                  {' '}• Sent: <strong>{logsState.statusSummary.lastStats.emailsSent ?? 0}</strong> /{' '}
                  {logsState.statusSummary.lastStats.suppliersGrouped ?? 0}
                </>
              )}
            </span>
          </div>
          {diagnosticsExpanded ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {diagnosticsExpanded && (
          <div className="p-5 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Showing recent automated and manual dispatches strictly for <strong>{isTestMode ? 'Test Sandbox' : 'Live Production'}</strong>.
              </p>
              <button
                type="button"
                onClick={loadLogs}
                disabled={logsState.loading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${logsState.loading ? 'animate-spin' : ''}`} />
                <span>Refresh Run History</span>
              </button>
            </div>

            {logsState.logs.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-slate-500 text-center">
                No dispatches recorded yet in {isTestMode ? 'Test Sandbox' : 'Live Production'}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase">
                      <th className="py-2 pr-3">Date / Time</th>
                      <th className="py-2 px-3">Trigger</th>
                      <th className="py-2 px-3">Period</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 pl-3 text-right">Sent / Grouped</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {logsState.logs.slice(0, 10).map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 pr-3 font-mono whitespace-nowrap">
                          {formatDateTimeYmdHm(entry.timestamp)}
                        </td>
                        <td className="py-2 px-3">
                          {entry.triggerSource === 'cron_scheduler' ? 'Scheduled Cron' : 'Manual Dispatch'}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                          {entry.periodLabel || '—'}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                              entry.status === 'success'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            }`}
                          >
                            {entry.status}
                          </span>
                        </td>
                        <td className="py-2 pl-3 text-right font-bold">
                          {entry.emailsSent ?? 0} / {entry.suppliersGrouped ?? 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SINGLE-SUPPLIER PREVIEW MODAL (Sticky Header/Footer, Single Scroll Body — No Nested Double Scrollbars) */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          data-testid="supplier-report-preview-modal"
        >
          <div className="w-full max-w-4xl max-h-[90vh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            {/* Sticky Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  Report Preview — {previewModal.supplierName}
                </h3>
                {previewModal.dateWindow?.periodLabel && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Window: {previewModal.dateWindow.periodLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Single Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {previewModal.loading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                  <span>Preparing consolidated report preview...</span>
                </div>
              ) : previewModal.error ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-semibold">
                  {previewModal.error}
                </div>
              ) : previewModal.data ? (
                <>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div>
                      <strong className="text-slate-700 dark:text-slate-200">Subject:</strong>{' '}
                      <span className="font-mono text-slate-900 dark:text-white">{previewModal.data.subject}</span>
                    </div>
                    <div>
                      <strong className="text-slate-700 dark:text-slate-200">Recipients (To):</strong>{' '}
                      <span className="font-mono text-emerald-700 dark:text-emerald-300">
                        {(previewModal.data.deliveredTo || []).join(', ') || 'None'}
                      </span>
                      {previewModal.data.deliveredCc?.length > 0 && (
                        <>
                          {' '}| <strong className="text-slate-700 dark:text-slate-200">CC:</strong>{' '}
                          <span className="font-mono">{previewModal.data.deliveredCc.join(', ')}</span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-500 dark:text-slate-400">
                      <span>
                        Not Picked Up:{' '}
                        <strong className="text-amber-700 dark:text-amber-300">
                          {previewModal.data.notPickedUpCount ?? ((previewModal.data.pendingPickupCount || 0) + (previewModal.data.autoScrappedHeldCount || 0))}
                        </strong>
                        {(previewModal.data.autoScrappedHeldCount || 0) > 0 && (
                          <span> ({previewModal.data.autoScrappedHeldCount} &gt;10d held)</span>
                        )}
                      </span>
                      <span>•</span>
                      <span>
                        Already Picked Up:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-300">
                          {previewModal.data.alreadyPickedUpCount ?? previewModal.data.completedResolvedCount ?? 0}
                        </strong>
                      </span>
                      {(previewModal.data.unpricedCount || 0) > 0 && (
                        <span
                          data-testid="preview-unpriced-warning-badge"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-800"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          {previewModal.data.unpricedCount} unpriced (₱0.00)
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 break-all">
                      <strong className="text-slate-700 dark:text-slate-200">Attachment:</strong>{' '}
                      <span className="font-mono break-all">{previewModal.data.attachmentFilename || 'None'}</span>
                    </div>
                  </div>

                  {/* Rendered email HTML inside auto-sized container (single modal scroll, zero nested scrollbars, scripts still blocked) */}
                  {previewModal.data.previewHtml && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white overflow-hidden">
                      <iframe
                        title={`Report Preview for ${previewModal.supplierName}`}
                        srcDoc={previewModal.data.previewHtml}
                        className="w-full min-h-[420px] bg-white block"
                        sandbox="allow-same-origin"
                        scrolling="no"
                        onLoad={(e) => {
                          try {
                            const doc = e.currentTarget.contentDocument;
                            const h = Math.max(
                              doc?.body?.scrollHeight || 0,
                              doc?.documentElement?.scrollHeight || 0
                            );
                            if (h > 0) e.currentTarget.style.height = `${h + 24}px`;
                          } catch {}
                        }}
                      />
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* Sticky Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-center"
              >
                Close
              </button>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={!previewModal.row || previewModal.row.totalInWindow === 0}
                  onClick={() => handleDownloadSupplierXlsx(previewModal.row)}
                  className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .xlsx</span>
                </button>
                <button
                  type="button"
                  disabled={isBatchRunning || !previewModal.row || previewModal.row.totalInWindow === 0}
                  onClick={() => {
                    const r = previewModal.row;
                    setPreviewModal(null);
                    requestSendSingle(r);
                  }}
                  className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                    isTestMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isTestMode ? 'Send Test Report Now' : 'Send Report Now'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PER-SUPPLIER SETTINGS MODAL */}
      {settingsModalSupplier && supplierOverrideDraft && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          data-testid="supplier-override-modal"
        >
          <div className="w-full max-w-lg max-h-[90vh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  Supplier Report Settings
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {settingsModalSupplier.supplierName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsModalSupplier(null)}
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close supplier settings"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Auto-Send Inclusion */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                <div>
                  <div className="font-black text-slate-800 dark:text-white">Include in Automatic Weekly Dispatch</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    When off, this supplier is skipped during scheduled weekly runs.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={supplierOverrideDraft.includedInWeekly}
                  onClick={() =>
                    setSupplierOverrideDraft((p) => ({ ...p, includedInWeekly: !p.includedInWeekly }))
                  }
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    supplierOverrideDraft.includedInWeekly ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      supplierOverrideDraft.includedInWeekly ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Date Range Override */}
              <div className="space-y-2">
                <label className="block font-black text-slate-800 dark:text-white">
                  Content Date Range for This Supplier
                </label>
                <select
                  value={supplierOverrideDraft.rangeMode}
                  onChange={(e) => setSupplierOverrideDraft((p) => ({ ...p, rangeMode: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="inherit">Use Global Default ({globalDateWindowPreview.rangeMode === 'all_time' ? 'All Time' : globalDateWindowPreview.rangeMode === 'custom' ? 'Custom' : `Past ${config.rollingDays}d`})</option>
                  <option value="rolling_days">Rolling Days (Override)</option>
                  <option value="all_time">All Time (Start to Finish)</option>
                  <option value="custom">Custom Date Range (Override)</option>
                </select>

                {supplierOverrideDraft.rangeMode === 'rolling_days' && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={supplierOverrideDraft.rollingDays}
                      onChange={(e) =>
                        setSupplierOverrideDraft((p) => ({
                          ...p,
                          rollingDays: Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 7))
                        }))
                      }
                      className="w-24 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono font-bold"
                    />
                    <span className="text-slate-500">days lookback</span>
                  </div>
                )}

                {supplierOverrideDraft.rangeMode === 'all_time' && (
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300 pt-1">
                    Includes all RMAs for this supplier from{' '}
                    <strong>{settingsModalSupplier.earliestRmaDate || 'earliest record'}</strong> through today.
                  </p>
                )}

                {supplierOverrideDraft.rangeMode === 'custom' && (
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Start Date</label>
                      <input
                        type="date"
                        value={supplierOverrideDraft.customStartDate}
                        onChange={(e) => setSupplierOverrideDraft((p) => ({ ...p, customStartDate: e.target.value }))}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">End Date</label>
                      <input
                        type="date"
                        value={supplierOverrideDraft.customEndDate}
                        onChange={(e) => setSupplierOverrideDraft((p) => ({ ...p, customEndDate: e.target.value }))}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Synced Recipients from Supplier Directory */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-slate-800 dark:text-white">
                    Recipients (Synced with Supplier Directory)
                  </span>
                  {onNavigateToSupplierDirectory && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsModalSupplier(null);
                        onNavigateToSupplierDirectory();
                      }}
                      className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Edit Emails</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 break-all">
                  <strong>To:</strong> {settingsModalSupplier.emailToList.join(', ') || 'None configured'}
                </div>
                {settingsModalSupplier.emailCcList.length > 0 && (
                  <div className="text-[11px] font-mono text-slate-500 break-all">
                    <strong>CC:</strong> {settingsModalSupplier.emailCcList.join(', ')}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetSupplierOverride}
                className="px-3 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Default</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSettingsModalSupplier(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveSupplierOverride}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  Save Supplier Settings
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL FOR LIVE DISPATCHES */}
      {confirmSendModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="p-5 space-y-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {confirmSendModal.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {confirmSendModal.description}
              </p>
              {confirmSendModal.recipientsSummary && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-200 break-all">
                  {confirmSendModal.recipientsSummary}
                </div>
              )}
              {confirmSendModal.warning && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 font-semibold">
                  {confirmSendModal.warning}
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSendModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSendModal.onConfirm}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{confirmSendModal.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <EntityMergeModal
        isOpen={showSupplierMergeModal}
        onClose={() => setShowSupplierMergeModal(false)}
        entityType="supplier"
        isTestMode={isTestMode}
        initialSelectedNames={allSupplierRows
          .filter((r) => selectedKeys.has(r.supplierKey))
          .map((r) => r.supplierName)}
        directory={directory}
        reports={reports}
        supplierClaims={supplierClaims}
        catalogProducts={catalogProducts}
        currentUser={currentUser}
        onMerged={(res) => {
          if (Array.isArray(res?.directory)) {
            setDirectory(res.directory);
          }
          setSelectedKeys(new Set());
          setFeedback({
            type: 'success',
            message: `Merged ${res?.sourceNames?.length || 2} suppliers into "${res?.canonicalName}" — updated ${res?.updatedRmasCount || 0} RMA(s) and ${res?.updatedClaimsCount || 0} Debit Claim(s).`
          });
          onDataMerged?.(res);
        }}
      />
    </div>
  );
}
