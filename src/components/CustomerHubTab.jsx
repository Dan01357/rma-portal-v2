import React, { useState, useEffect } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  MapPin,
  Package,
  QrCode,
  Receipt,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
  Clock,
  Edit3,
  Zap,
  Scissors,
  CheckCircle2,
  Truck,
  PackageCheck,
  XCircle,
  ArrowRightLeft,
  Mail,
  FlaskConical
} from 'lucide-react';
import TablePagination from './TablePagination';
import TableRowActionsMenu from './TableRowActionsMenu';
import CreditMemosTab from './CreditMemosTab';
import SupplierFollowUpModal from './SupplierFollowUpModal';
import CustomerPickupDispatchModal from './CustomerPickupDispatchModal';
import CustomerWarehouseReceiptModal from './CustomerWarehouseReceiptModal';
import CustomerRejectClaimModal from './CustomerRejectClaimModal';
import { exportCustomerInboundRMAsToXlsx } from '../utils/exportCsv';
import { catalogService } from '../services/catalogService';
import {
  DEFECT_REASONS,
  cleanExplanationText,
  formatFourChoiceOutcome,
  formatQuantityWithPackSize,
  getDocumentNumbers,
  getRealPhotos,
  hasAssignedSku,
  isItemRejected,
  isItemReorderNeeded,
  isItemScrappedNoReorder,
  isSplitChildTicket,
  isSplitParentTicket,
  isMissingBarcodeReport,
  normalizeWarehouseLocation,
  formatDateYmd,
  doesCreditMemoLinkReport,
  findConsolidatedRtvBatchReports,
  getGpsAddressDisplay,
  getGpsMapUrl,
  buildPhotoLightboxGps,
  resolveUnifiedReorderState,
  getCustomerRmaStage,
  getCustomerHubStageDisplay,
  getCustomerBranchKey,
  compareRmaNumbers
} from '../utils/rmaHelpers';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import { resolveLinkedResolutionPair } from '../utils/resolutionPriceGuard';

export default function CustomerHubTab({
  reportsList = [],
  creditMemosList = [],
  savedProductsList = [],
  currentUser,
  coworkerQueueFilter = 'all',
  onClearCoworkerQueueFilter,
  updatingQueueId = null,
  isTestMode = false,
  onOpenReportsModal,
  onOpenMatrixExport,
  onInspectTriage,
  onOpenSimpleWizard,
  onOpenPickupForm,
  onViewQR,
  onViewPhoto,
  onViewExplanation,
  onEditProductFromReport,
  onViewCreditMemoVoucher,
  onConfirmCoworkerAction,
  onResetToPending,
  onArchiveReport,
  onBulkArchiveReports,
  onRequestDeleteReport,
  onRequestBulkDeleteReports,
  onPrintBulkCreditMemos,
  onRequestDeleteCreditMemo,
  onRequestBulkDeleteCreditMemo,
  onOpenCreditMemosLedger = null,
  defaultSubTab = 'returns',
  externalSubTab = null,
  onSubTabChange,
  selectionResetTick = 0,
  externalStatusFilter = null,
  onCloneToTestMode = null
}) {
  const isDesktopMd = useIsDesktopMd();
  const isViewer = currentUser?.role === 'viewer';
  const canOperateWorkflow = Boolean(currentUser?.role && !isViewer);
  const canUpdateItemDetails = ['super_admin', 'admin', 'inventory_staff'].includes(currentUser?.role);
  const canManageCreditMemos = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const canDeleteReports = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';

  const [activeSubTab, setActiveSubTab] = useState(() => (
    defaultSubTab === 'credit_memos' ? 'credit_memos' : 'returns'
  ));
  const [followUpModalReport, setFollowUpModalReport] = useState(null);
  const [customerRowBusyId, setCustomerRowBusyId] = useState(null);
  const [customerFollowUpBanner, setCustomerFollowUpBanner] = useState(null);
  const [bulkMoreOpen, setBulkMoreOpen] = useState(false);

  const handleMarkReordered = async (item, nextStatus = 'reordered') => {
    if (!canOperateWorkflow || !item || customerRowBusyId) return;
    const key = item.id || item.rma_number;
    setCustomerRowBusyId(key);
    setCustomerFollowUpBanner(null);
    try {
      await catalogService.updateIndependentReorderFlag(item, {
        status: nextStatus,
        actor: currentUser?.name || currentUser?.email || 'Admin'
      });
      setCustomerFollowUpBanner({
        type: 'success',
        text: nextStatus === 'reordered'
          ? `${item.rma_number} marked Reordered.`
          : nextStatus === 'needs_reorder'
            ? `${item.rma_number} flagged as Needs Reorder.`
            : `${item.rma_number} reorder status set to No.`
      });
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'reorder-updated', rmaNumber: item.rma_number } }));
    } catch (err) {
      setCustomerFollowUpBanner({ type: 'error', text: err?.message || 'Failed updating Reorder status.' });
    } finally {
      setCustomerRowBusyId(null);
    }
  };
  const onSubTabChangeRef = React.useRef(onSubTabChange);
  onSubTabChangeRef.current = onSubTabChange;

  useEffect(() => {
    const requestedSub = typeof externalSubTab === 'string'
      ? externalSubTab
      : externalSubTab?.value;
    if (requestedSub === 'returns' || requestedSub === 'credit_memos') {
      setActiveSubTab(requestedSub);
    }
  }, [externalSubTab]);

  useEffect(() => {
    if (onSubTabChangeRef.current) {
      onSubTabChangeRef.current(activeSubTab);
    }
  }, [activeSubTab]);

  const [reportsViewMode, setReportsViewMode] = useState(() => {
    return localStorage.getItem('rma_admin_reports_view_mode') || 'table';
  });

  // Return Reports Filtering, Sorting & Pagination State
  const [reportsSearchQuery, setReportsSearchQuery] = useState('');
  const [reportsBranchFilter, setReportsBranchFilter] = useState('all');
  const [reportsReasonFilter, setReportsReasonFilter] = useState('all');
  const [reportsStatusFilter, setReportsStatusFilter] = useState('all');
  const [reportsDispositionFilter, setReportsDispositionFilter] = useState('all');
  const [reportsReorderFilter, setReportsReorderFilter] = useState('all');
  const [reportsDateFrom, setReportsDateFrom] = useState('');
  const [reportsDateTo, setReportsDateTo] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [reportsSortField, setReportsSortField] = useState('id');
  const [reportsSortDirection, setReportsSortDirection] = useState('desc');
  const [reportsCurrentPage, setReportsCurrentPage] = useState(1);
  const [reportsPageSize, setReportsPageSize] = useState(10);
  const [selectedReportIds, setSelectedReportIds] = useState(new Set());
  const [dispatchModalReports, setDispatchModalReports] = useState(null);
  const [warehouseReceiptReports, setWarehouseReceiptReports] = useState(null);
  const [rejectClaimReports, setRejectClaimReports] = useState(null);
  const [isForwardingToRtv, setIsForwardingToRtv] = useState(false);
  const [hubActionBanner, setHubActionBanner] = useState(null);

  const isRmaIncompleteOrInTransit = (rep) => {
    const st = String(rep?.status || '').toLowerCase();
    const stage = String(rep?.ai_document_metadata?.customer_pickup?.stage || '').toLowerCase();
    const receiptStatus = String(rep?.ai_document_metadata?.customer_pickup?.receipt_status || '').toLowerCase();
    return (
      st === 'pickup_dispatched' ||
      st === 'partial_received' ||
      stage === 'pickup_dispatched' ||
      stage === 'incomplete_received' ||
      receiptStatus === 'incomplete'
    );
  };

  const openWarehouseReceiptForReports = (targetList) => {
    const arr = (Array.isArray(targetList) ? targetList : [targetList]).filter(Boolean);
    if (!arr.length) return;
    // If any selected RMA belongs to a pickup_batch_id, include all sibling RMAs from that batch
    const batchIds = new Set(
      arr.map((r) => r?.ai_document_metadata?.customer_pickup?.pickup_batch_id).filter(Boolean)
    );
    if (batchIds.size > 0) {
      const siblings = (reportsList || []).filter((r) =>
        batchIds.has(r?.ai_document_metadata?.customer_pickup?.pickup_batch_id)
      );
      const merged = new Map();
      siblings.forEach((r) => merged.set(r.id || r.rma_number, r));
      arr.forEach((r) => merged.set(r.id || r.rma_number, r));
      if (merged.size > 0) {
        setWarehouseReceiptReports(Array.from(merged.values()));
        return;
      }
    }
    setWarehouseReceiptReports(arr);
  };

  const handleForwardToSupplierRtv = async (targetList) => {
    const arr = (Array.isArray(targetList) ? targetList : [targetList]).filter(Boolean);
    if (!arr.length) return;
    const unforwarded = arr.filter((r) => !r?.ai_document_metadata?.linked_supplier_rtv?.rma_number);
    if (unforwarded.length === 0) {
      setHubActionBanner({ type: 'info', message: 'Selected RMA(s) are already linked to Supplier RTV.' });
      return;
    }
    setIsForwardingToRtv(true);
    setHubActionBanner(null);
    try {
      const { createdSupplierRmas } = await catalogService.forwardCustomerRmaToSupplierRtv(unforwarded, {
        isTestMode: Boolean(isTestMode),
        currentUser
      });
      setHubActionBanner({
        type: 'success',
        message: `Forwarded ${createdSupplierRmas.length} RMA(s) to Supplier RTV (Customer Hub record preserved).`
      });
      clearReportsSelection();
    } catch (err) {
      setHubActionBanner({ type: 'error', message: err?.message || 'Failed forwarding to Supplier RTV.' });
    } finally {
      setIsForwardingToRtv(false);
    }
  };

  const handleToggleReorderFlag = async (rep) => {
    if (!canOperateWorkflow || !rep || customerRowBusyId) return;
    const currentStatus = resolveUnifiedReorderState(rep).status;
    const nextStatus = currentStatus === 'none'
      ? 'needs_reorder'
      : currentStatus === 'needs_reorder'
        ? 'reordered'
        : 'none';
    const key = rep.id || rep.rma_number;
    setCustomerRowBusyId(key);
    try {
      await catalogService.updateIndependentReorderFlag(rep, {
        status: nextStatus,
        actor: currentUser?.name || currentUser?.email || 'Admin'
      });
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'reorder-updated', rmaNumber: rep.rma_number } }));
    } catch (err) {
      setHubActionBanner({ type: 'error', message: err?.message || 'Failed updating reorder status.' });
    } finally {
      setCustomerRowBusyId(null);
    }
  };

  const openRejectClaimForReports = (targetList) => {
    const arr = (Array.isArray(targetList) ? targetList : [targetList]).filter(Boolean);
    if (!arr.length) return;
    const blocked = arr.filter((r) => {
      const stg = getCustomerRmaStage(r);
      return stg === 'pending' || stg === 'in_transit_or_incomplete';
    });
    if (blocked.length > 0) {
      setHubActionBanner({
        type: 'error',
        message: `${blocked.length} selected RMA(s) must be confirmed Complete Received at Warehouse before rejecting.`
      });
      return;
    }
    const customerKeys = Array.from(new Set(arr.map((r) => getCustomerBranchKey(r)).filter(Boolean)));
    if (arr.length > 1 && customerKeys.length > 1) {
      setHubActionBanner({
        type: 'error',
        message: 'Cannot reject RMAs from multiple customers/branches in one batch. Select RMAs from the same customer/branch.'
      });
      return;
    }
    setRejectClaimReports(arr);
  };


  useEffect(() => {
    setSelectedReportIds(prev => {
      if (prev.size === 0) return prev;
      const valid = new Set(reportsList.flatMap(r => [r.id, r.rma_number].filter(Boolean)));
      const next = new Set([...prev].filter(id => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [reportsList]);


  // Clear selections when switching between Live Mode and Sandbox Test Mode
  useEffect(() => {
    setSelectedReportIds(new Set());
    setReportsCurrentPage(1);
  }, [isTestMode, selectionResetTick]);

  // Reset to page 1 when coworker queue filter changes
  useEffect(() => {
    setReportsCurrentPage(1);
  }, [coworkerQueueFilter]);

  // Honor external status filter navigation (e.g. from notification bell)
  useEffect(() => {
    if (externalStatusFilter && externalStatusFilter.value) {
      setActiveSubTab('returns');
      setReportsStatusFilter(externalStatusFilter.value);
      setReportsCurrentPage(1);
    }
  }, [externalStatusFilter]);

  const handleSetReportsViewMode = (mode) => {
    setReportsViewMode(mode);
    try {
      localStorage.setItem('rma_admin_reports_view_mode', mode);
    } catch (e) { }
  };

  const handleReportsSort = (field) => {
    setReportsCurrentPage(1);
    if (reportsSortField === field) {
      setReportsSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setReportsSortField(field);
      setReportsSortDirection('asc');
    }
  };


  const resetReportsFilters = () => {
    setReportsSearchQuery('');
    setReportsBranchFilter('all');
    setReportsReasonFilter('all');
    setReportsStatusFilter('all');
    setReportsDispositionFilter('all');
    setReportsReorderFilter('all');
    if (onClearCoworkerQueueFilter) onClearCoworkerQueueFilter();
    setReportsDateFrom('');
    setReportsDateTo('');
    setReportsCurrentPage(1);
    setSelectedReportIds(new Set());
  };

  const customerReportsOnly = React.useMemo(() => {
    return reportsList.filter(item => item.rma_type !== 'supplier_outbound');
  }, [reportsList]);

  const customerScopedTotal = customerReportsOnly.length;

  const { branchOptions, branchCounts } = React.useMemo(() => {
    const counts = { all: customerReportsOnly.length };
    const set = new Set();
    customerReportsOnly.forEach(item => {
      const b = (item.store_branch && item.store_branch !== 'Direct Return')
        ? String(item.store_branch).trim()
        : (item.reporter_name || item.reported_by || '').trim();
      if (b) {
        set.add(b);
        counts[b] = (counts[b] || 0) + 1;
      }
    });
    return { branchOptions: ['all', ...Array.from(set).sort()], branchCounts: counts };
  }, [customerReportsOnly]);

  const resolveCustomerItemPricing = React.useCallback((item) => {
    const matchedProduct = savedProductsList.find(p => p.barcode && String(p.barcode) === String(item.barcode));
    const qty = Number(item.quantity || 1);
    const price = Number(item.price_with_vat || item.price || matchedProduct?.price_with_vat || matchedProduct?.price || 0);
    const total = qty * price;
    return { matchedProduct, qty, price, total };
  }, [savedProductsList]);

  const isItemReadyToRestock = React.useCallback((item) => {
    if (!item) return false;
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return disp.includes('restock') && !['restocked', 'closed', 'resolved', 'scrapped', 'disposed'].includes(st);
  }, []);

  const isItemOnHold = React.useCallback((item) => {
    if (!item) return false;
    const disp = String(item.disposition || '').toLowerCase();
    const st = String(item.status || '').toLowerCase();
    return (disp.includes('quarantine') || disp.includes('hold') || st === 'quarantine' || st === 'hold') && !['closed', 'resolved', 'rejected', 'deleted'].includes(st);
  }, []);

  const processedReports = React.useMemo(() => {
    const q = reportsSearchQuery.toLowerCase().trim();
    let list = reportsList.filter(item => {
      // Customer RMA Hub strictly isolates to Customer Inbound Returns at ALL times
      if (item.rma_type === 'supplier_outbound') {
        return false;
      }

      if (q) {
        const matches = (
          String(item.id || '').includes(q) ||
          (item.rma_number || '').toLowerCase().includes(q) ||
          (item.barcode || '').toLowerCase().includes(q) ||
          (item.name || '').toLowerCase().includes(q) ||
          (item.reporter_name || item.reported_by || '').toLowerCase().includes(q) ||
          (item.reporter_contact || '').toLowerCase().includes(q) ||
          (item.reason || '').toLowerCase().includes(q) ||
          (item.warehouse_location || '').toLowerCase().includes(q) ||
          (item.store_branch || '').toLowerCase().includes(q) ||
          (item.invoice_dr_number || '').toLowerCase().includes(q) ||
          (item.si_number || '').toLowerCase().includes(q) ||
          (item.dr_number || '').toLowerCase().includes(q) ||
          (item.po_number || '').toLowerCase().includes(q) ||
          (item.batch_lot_number || '').toLowerCase().includes(q)
        );
        if (!matches) return false;
      }

      if (reportsBranchFilter !== 'all') {
        const b = (item.store_branch && item.store_branch !== 'Direct Return')
          ? String(item.store_branch).trim()
          : (item.reporter_name || item.reported_by || '').trim();
        if (b.toLowerCase() !== reportsBranchFilter.toLowerCase()) return false;
      }

      if (reportsReasonFilter !== 'all') {
        const itemReasonNorm = (item.reason || '').replace(/^\d+-\s*/, '').toLowerCase().trim();
        const filterReasonNorm = reportsReasonFilter.replace(/^\d+-\s*/, '').toLowerCase().trim();
        if (itemReasonNorm !== filterReasonNorm) return false;
      }

      if (reportsStatusFilter !== 'all') {
        const s = String(item.status || 'pending').toLowerCase();
        const outcome = formatFourChoiceOutcome(item);
        const stageDisplay = getCustomerHubStageDisplay(item, outcome);
        if (reportsStatusFilter === 'pending_pickup' || reportsStatusFilter === 'pending_decision') {
          if (stageDisplay.key !== 'pending_pickup') return false;
        } else if (reportsStatusFilter === 'being_picked_up') {
          if (stageDisplay.key !== 'being_picked_up') return false;
        } else if (reportsStatusFilter === 'incomplete_arrival') {
          if (stageDisplay.key !== 'incomplete_arrival') return false;
        } else if (reportsStatusFilter === 'complete_received') {
          if (stageDisplay.key !== 'complete_received') return false;
        } else if (reportsStatusFilter === 'resolved') {
          if (stageDisplay.key !== 'resolved') return false;
        } else if (reportsStatusFilter === 'rejected') {
          if (stageDisplay.key !== 'rejected') return false;
        } else if (reportsStatusFilter === 'waiting_debit') {
          if (!(outcome.choiceKey === 'debit' && !outcome.isPickedUp)) return false;
        } else if (reportsStatusFilter === 'picked_up_debit') {
          if (!(outcome.choiceKey === 'debit' && outcome.isPickedUp)) return false;
        } else if (reportsStatusFilter === 'waiting_replacement') {
          if (!(outcome.choiceKey === 'replacement' && !outcome.isPickedUp)) return false;
        } else if (reportsStatusFilter === 'picked_up_replacement') {
          if (!(outcome.choiceKey === 'replacement' && outcome.isPickedUp)) return false;
        } else if (reportsStatusFilter === 'scrap') {
          if (outcome.choiceKey !== 'scrap') return false;
        } else if (reportsStatusFilter === 'restock_good') {
          if (outcome.choiceKey !== 'restock') return false;
        } else if (reportsStatusFilter === 'pending_admin_details') {
          const isUnmappedStandalone = !hasAssignedSku(item, savedProductsList) || s === 'pending_admin_details';
          if (!isUnmappedStandalone) return false;
        } else if (reportsStatusFilter === 'received_at_dock') {
          if (stageDisplay.key !== 'complete_received' && s !== 'received_at_dock') return false;
        } else if (reportsStatusFilter === 'draft') {
          if (s !== 'draft') return false;
        } else if (reportsStatusFilter === 'restocked') {
          if (s !== 'restocked' && s !== 'closed' && s !== 'resolved') return false;
        } else if (reportsStatusFilter === 'scrapped') {
          if (s !== 'scrapped' && s !== 'disposed') return false;
        } else if (s !== reportsStatusFilter.toLowerCase()) {
          return false;
        }
      }

      // Disposition filter (supports numbered prefix e.g. "1- Pending Triage")
      if (reportsDispositionFilter !== 'all') {
        const itemDispNorm = (item.disposition || 'Pending Triage').replace(/^\d+-\s*/, '').toLowerCase().trim();
        const filterDispNorm = reportsDispositionFilter.replace(/^\d+-\s*/, '').toLowerCase().trim();
        if (itemDispNorm !== filterDispNorm) return false;
      }

      // Date Range filters
      // Unified Coworker Workstation Queue Filters
      if (coworkerQueueFilter === 'restock') {
        if (!isItemReadyToRestock(item, reportsList)) return false;
      } else if (coworkerQueueFilter === 'reorder' || coworkerQueueFilter === 'scrap') {
        if (!isItemReorderNeeded(item, reportsList)) return false;
      } else if (coworkerQueueFilter === 'scrap_no_reorder') {
        if (!isItemScrappedNoReorder(item, reportsList)) return false;
      } else if (coworkerQueueFilter === 'hold' || coworkerQueueFilter === 'quarantine') {
        if (!isItemOnHold(item, reportsList)) return false;
      } else if (coworkerQueueFilter === 'rejected') {
        if (!isItemRejected(item, reportsList)) return false;
      }

      if (reportsDateFrom) {
        const itemDate = new Date(item.created_at || 0).toISOString().slice(0, 10);
        if (itemDate < reportsDateFrom) return false;
      }

      if (reportsDateTo) {
        const itemDate = new Date(item.created_at || 0).toISOString().slice(0, 10);
        if (itemDate > reportsDateTo) return false;
      }

      if (reportsReorderFilter !== 'all') {
        const rState = resolveUnifiedReorderState(item);
        if (reportsReorderFilter === 'reordered' && !rState.isReordered) return false;
        if (reportsReorderFilter === 'needs_reorder' && !rState.isNeedsReorder) return false;
        if (reportsReorderFilter === 'none' && !rState.isNone) return false;
        if (reportsReorderFilter === 'pending' && rState.isReordered) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (reportsSortField === 'rma_number') {
        const cmp = compareRmaNumbers(a, b);
        return reportsSortDirection === 'asc' ? cmp : -cmp;
      }
      let valA, valB;
      switch (reportsSortField) {
        case 'id':
          valA = Number(a.id) || 0;
          valB = Number(b.id) || 0;
          break;
        case 'barcode':
          valA = String(a.barcode || '').toLowerCase();
          valB = String(b.barcode || '').toLowerCase();
          break;
        case 'name':
          valA = String(a.name || '').toLowerCase();
          valB = String(b.name || '').toLowerCase();
          break;
        case 'quantity':
          valA = Number(a.quantity) || 1;
          valB = Number(b.quantity) || 1;
          break;
        case 'reason':
          valA = String(a.reason || '').toLowerCase();
          valB = String(b.reason || '').toLowerCase();
          break;
        case 'reporter':
          valA = String(a.reporter_name || a.reported_by || '').toLowerCase();
          valB = String(b.reporter_name || b.reported_by || '').toLowerCase();
          break;
        case 'store_branch':
          valA = String(a.store_branch || '').toLowerCase();
          valB = String(b.store_branch || '').toLowerCase();
          break;
        case 'invoice_dr_number':
          valA = String(a.invoice_dr_number || a.dr_number || a.si_number || a.po_number || '').toLowerCase();
          valB = String(b.invoice_dr_number || b.dr_number || b.si_number || b.po_number || '').toLowerCase();
          break;
        case 'status':
        case 'lifecycle_stage':
          valA = String(a.status || 'received_at_dock').toLowerCase();
          valB = String(b.status || 'received_at_dock').toLowerCase();
          break;
        case 'disposition':
          valA = String(a.disposition || 'Pending Triage').toLowerCase();
          valB = String(b.disposition || 'Pending Triage').toLowerCase();
          break;
        case 'warehouse_location':
          valA = String(a.warehouse_location || '').toLowerCase();
          valB = String(b.warehouse_location || '').toLowerCase();
          break;
        case 'total':
          valA = resolveCustomerItemPricing(a).total;
          valB = resolveCustomerItemPricing(b).total;
          break;
        case 'created_at':
          valA = new Date(a.created_at || 0).getTime();
          valB = new Date(b.created_at || 0).getTime();
          break;
        default:
          valA = a.id;
          valB = b.id;
      }

      if (valA < valB) return reportsSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return reportsSortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [
    reportsList,
    reportsSearchQuery,
    reportsBranchFilter,
    reportsReasonFilter,
    reportsStatusFilter,
    reportsDispositionFilter,
    reportsReorderFilter,
    coworkerQueueFilter,
    isItemReadyToRestock,
    reportsDateFrom,
    reportsDateTo,
    reportsSortField,
    reportsSortDirection,
    resolveCustomerItemPricing
  ]);

  // Paginated Return Reports Slice
  const paginatedReports = React.useMemo(() => {
    const start = (reportsCurrentPage - 1) * reportsPageSize;
    return processedReports.slice(start, start + reportsPageSize);
  }, [processedReports, reportsCurrentPage, reportsPageSize]);

  // Bulk Selection Helpers for Reports (Strictly defined AFTER paginatedReports)
  const isAllReportsPageSelected = React.useMemo(() => {
    if (paginatedReports.length === 0) return false;
    return paginatedReports.every(r => selectedReportIds.has(r.id || r.rma_number));
  }, [paginatedReports, selectedReportIds]);

  const toggleSelectReport = (id) => {
    setSelectedReportIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllReportsPage = () => {
    setSelectedReportIds(prev => {
      const next = new Set(prev);
      if (isAllReportsPageSelected) {
        paginatedReports.forEach(r => next.delete(r.id || r.rma_number));
      } else {
        paginatedReports.forEach(r => next.add(r.id || r.rma_number));
      }
      return next;
    });
  };

  const selectAllFilteredReports = () => {
    const next = new Set();
    processedReports.forEach(r => next.add(r.id || r.rma_number));
    setSelectedReportIds(next);
  };

  const clearReportsSelection = () => {
    setSelectedReportIds(new Set());
    setBulkMoreOpen(false);
  };

  const selectedReportsList = React.useMemo(() => {
    return reportsList.filter(r => selectedReportIds.has(r.id || r.rma_number));
  }, [reportsList, selectedReportIds]);

  const renderBulkActionBar = (isCardView = false) => {
    if (selectedReportIds.size === 0) return null;

    const stageCounts = selectedReportsList.reduce((acc, r) => {
      const stg = getCustomerRmaStage(r);
      acc[stg] = (acc[stg] || 0) + 1;
      return acc;
    }, { pending: 0, in_transit_or_incomplete: 0, complete_received: 0, resolved: 0 });

    const allPending = stageCounts.pending === selectedReportsList.length;
    const allInTransit = stageCounts.in_transit_or_incomplete === selectedReportsList.length;
    const allComplete = stageCounts.complete_received === selectedReportsList.length;
    const allResolved = stageCounts.resolved === selectedReportsList.length;
    const allReadyForResolution = (stageCounts.complete_received + stageCounts.resolved) === selectedReportsList.length;

    const eligibleForCm = selectedReportsList.filter(
      (r) => !isItemOnHold(r, reportsList) && !isItemRejected(r, reportsList) && !isRmaIncompleteOrInTransit(r) && getCustomerRmaStage(r) !== 'pending'
    );

    return (
      <div
        data-testid="customer-hub-bulk-bar"
        className={`sticky bottom-0 z-40 px-3 py-2.5 sm:px-3.5 bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-sm text-white flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 shadow-2xl animate-in fade-in ${
          isCardView ? 'rounded-2xl border border-slate-700' : 'border-t border-slate-700'
        }`}
      >
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px] font-black shrink-0">
            {selectedReportIds.size}
          </span>
          <span className="text-[11px] font-bold text-slate-200 whitespace-nowrap">
            {selectedReportIds.size} selected
          </span>
          {selectedReportIds.size < processedReports.length && (
            <button
              type="button"
              onClick={selectAllFilteredReports}
              className="text-[11px] text-blue-300 hover:text-white underline font-semibold cursor-pointer whitespace-nowrap"
            >
              Select all {processedReports.length}
            </button>
          )}
          {!allPending && !allInTransit && !allComplete && !allResolved && (
            <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
              Mixed stages
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap lg:flex-nowrap justify-end">
          {/* Stage 1: Pending -> Dispatch Pickup */}
          {canOperateWorkflow && allPending && (
            <button
              type="button"
              data-testid="bulk-dispatch-pickup-btn"
              onClick={() => setDispatchModalReports(selectedReportsList)}
              className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-[11px] font-black flex items-center gap-1 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              title="Dispatch Pickup Team for selected pending Customer Hub RMAs"
            >
              <Truck className="w-3.5 h-3.5 shrink-0" />
              <span>Dispatch Pickup ({selectedReportIds.size})</span>
            </button>
          )}

          {/* Stage 2: Being Picked Up / Incomplete -> Confirm Arrival */}
          {canOperateWorkflow && allInTransit && (
            <button
              type="button"
              data-testid="bulk-warehouse-arrival-btn"
              onClick={() => openWarehouseReceiptForReports(selectedReportsList)}
              className="px-2.5 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-[11px] font-black flex items-center gap-1 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              title="Confirm items arrived at warehouse & verify received quantities"
            >
              <PackageCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Confirm Arrival ({selectedReportIds.size})</span>
            </button>
          )}

          {/* Stage 3 (Complete Received) & Stage 4 (Resolved): Process Resolution / Reject Claim */}
          {canOperateWorkflow && allReadyForResolution && onOpenSimpleWizard && (
            <button
              type="button"
              data-testid="bulk-process-resolution-btn"
              onClick={() => onOpenSimpleWizard(selectedReportsList.length > 1 ? selectedReportsList : selectedReportsList[0])}
              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[11px] font-black flex items-center gap-1 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              title="Process Resolution (Credit Memo / Replacement / Scrap / Restock)"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>Process Resolution ({selectedReportIds.size})</span>
            </button>
          )}

          {canOperateWorkflow && allComplete && (
            <button
              type="button"
              data-testid="bulk-reject-claim-btn"
              onClick={() => openRejectClaimForReports(selectedReportsList)}
              className="px-2.5 py-1.5 bg-rose-700 hover:bg-rose-600 text-white rounded-xl text-[11px] font-black flex items-center gap-1 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              title="Reject selected Customer Hub RMAs (must belong to the same customer/branch)"
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Reject Claim ({selectedReportIds.size})</span>
            </button>
          )}

          {/* Always Accessible: Print QRs */}
          {onViewQR && (
            <button
              type="button"
              onClick={() => onViewQR(selectedReportsList.length === 1 ? selectedReportsList[0] : selectedReportsList)}
              className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-[11px] font-black flex items-center gap-1 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              title="Open Consolidated QR Print & PNG Studio for selected Customer Hub RMAs"
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span>Print QRs ({selectedReportIds.size})</span>
            </button>
          )}

          {/* Compact "More Actions ▾" Dropdown for Secondary & Destructive Actions */}
          {(canOperateWorkflow || canDeleteReports) && (
            <div className="relative">
              <button
                type="button"
                data-testid="bulk-more-actions-btn"
                aria-haspopup="menu"
                aria-expanded={bulkMoreOpen}
                onClick={() => setBulkMoreOpen((prev) => !prev)}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>More</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${bulkMoreOpen ? 'rotate-180' : ''}`} />
              </button>

              {bulkMoreOpen && (
                <>
                  <div
                    className="fixed inset-0 z-[95]"
                    onClick={() => setBulkMoreOpen(false)}
                  />
                  <div
                    role="menu"
                    data-testid="bulk-more-actions-menu"
                    className="absolute right-0 bottom-full mb-2 w-56 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-[100] text-slate-800 dark:text-slate-100"
                  >
                    {canOperateWorkflow && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="bulk-forward-supplier-rtv-btn"
                        disabled={isForwardingToRtv}
                        onClick={() => {
                          setBulkMoreOpen(false);
                          handleForwardToSupplierRtv(selectedReportsList);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-bold text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/50 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                        <span>{isForwardingToRtv ? 'Forwarding...' : 'Send to Supplier RTV'}</span>
                      </button>
                    )}
                    {canOperateWorkflow && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setBulkMoreOpen(false);
                          onBulkArchiveReports(selectedReportsList);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                        <span>Archive Selected ({selectedReportIds.size})</span>
                      </button>
                    )}
                    {canDeleteReports && (
                      <>
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setBulkMoreOpen(false);
                            onRequestBulkDeleteReports(selectedReportsList);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Move to Trash ({selectedReportIds.size})</span>
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={clearReportsSelection}
            className="px-2.5 py-1.5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            Deselect
          </button>
        </div>
      </div>
    );
  };

  const hasActiveCustomerFilters = Boolean(
    reportsSearchQuery ||
    reportsBranchFilter !== 'all' ||
    reportsReasonFilter !== 'all' ||
    reportsStatusFilter !== 'all' ||
    reportsDispositionFilter !== 'all' ||
    reportsReorderFilter !== 'all' ||
    coworkerQueueFilter !== 'all' ||
    reportsDateFrom ||
    reportsDateTo
  );

  const buildCustomerRowActions = (item, outcome) => {
    const busyRow = customerRowBusyId === (item.id || item.rma_number) || updatingQueueId === (item.id || item.rma_number);
    const stage = getCustomerRmaStage(item, outcome);
    const isRejected = isItemRejected(item, reportsList) || String(item.status || '').toLowerCase() === 'rejected';
    const isLinkedToRtv = Boolean(item?.ai_document_metadata?.linked_supplier_rtv?.rma_number);
    const reorderState = resolveUnifiedReorderState(item);
    const canResetPending = Boolean(
      stage !== 'pending' ||
      outcome.hasDecision ||
      isLinkedToRtv ||
      String(item.status || 'pending').toLowerCase() !== 'pending'
    );
    const isUnassignedSku = canUpdateItemDetails && !savedProductsList.some(p => p.barcode && String(p.barcode) === String(item.barcode));

    // Stage-Driven Primary Action directly on every row
    let primaryAction;
    if (!canOperateWorkflow) {
      primaryAction = {
        label: 'Details',
        title: `View details, documents, or audit trail for ${item.rma_number}`,
        variant: 'slateSubtle',
        icon: <FileText className="w-3 h-3 shrink-0" />,
        onClick: () => onInspectTriage(item)
      };
    } else if (stage === 'pending') {
      primaryAction = {
        label: 'Dispatch Pickup',
        ariaLabel: `Dispatch Pickup for ${item.rma_number}`,
        title: 'Dispatch Pickup Team for this customer return',
        variant: 'skySolid',
        icon: <Truck className="w-3 h-3 shrink-0" />,
        onClick: () => setDispatchModalReports([item])
      };
    } else if (stage === 'in_transit_or_incomplete') {
      primaryAction = {
        label: 'Confirm Arrival',
        ariaLabel: `Confirm Warehouse Arrival for ${item.rma_number}`,
        title: 'Confirm warehouse arrival & verify received quantities for this pickup batch',
        variant: 'tealSolid',
        icon: <PackageCheck className="w-3 h-3 shrink-0" />,
        onClick: () => openWarehouseReceiptForReports([item])
      };
    } else if (stage === 'complete_received' && onOpenSimpleWizard) {
      primaryAction = {
        label: 'Process Resolution',
        ariaLabel: `Process Resolution for ${item.rma_number}`,
        title: 'Process Resolution (Credit Memo / Replacement / Scrap / Restock)',
        variant: 'indigoSolid',
        icon: <Zap className="w-3 h-3 shrink-0" />,
        onClick: () => {
          const batchGroup = findConsolidatedRtvBatchReports(item, reportsList);
          onOpenSimpleWizard(batchGroup.length > 1 ? batchGroup : item);
        }
      };
    } else if (stage === 'resolved' && !isRejected && onOpenSimpleWizard) {
      primaryAction = {
        label: 'Edit Resolution',
        ariaLabel: `Edit Resolution for ${item.rma_number}`,
        title: 'Edit saved resolution, claim details, or handover photos',
        variant: 'indigoSubtle',
        icon: <Edit3 className="w-3 h-3 shrink-0" />,
        onClick: () => {
          const batchGroup = findConsolidatedRtvBatchReports(item, reportsList);
          onOpenSimpleWizard(batchGroup.length > 1 ? batchGroup : item);
        }
      };
    } else {
      primaryAction = {
        label: 'Details',
        title: `View details, documents, or audit trail for ${item.rma_number}`,
        variant: 'slateSubtle',
        icon: <FileText className="w-3 h-3 shrink-0" />,
        onClick: () => onInspectTriage(item)
      };
    }

    // Unified printable form item (Credit Memo Form or Replacement Form — also supports legacy saved Credit Memos)
    const existingMemo = creditMemosList.find(m => doesCreditMemoLinkReport(m, item));
    const hasUnifiedOutcomeForm = Boolean(onOpenPickupForm && outcome.formType && (stage === 'complete_received' || stage === 'resolved'));
    const unifiedFormMenuItem = hasUnifiedOutcomeForm
      ? {
          key: 'pickup_form',
          label: outcome.formType === 'replacement' ? 'Replacement Form' : 'Credit Memo Form',
          title: outcome.formType === 'replacement'
            ? 'View / Print Unified Dual-Copy Replacement Form'
            : 'View / Print Unified Dual-Copy Credit Memo Form',
          tone: 'success',
          icon: <FileText className="w-3.5 h-3.5" />,
          onClick: () => {
            const batchGroup = findConsolidatedRtvBatchReports(item, reportsList);
            onOpenPickupForm(batchGroup.length > 1 ? batchGroup : item);
          }
        }
      : (existingMemo && onViewCreditMemoVoucher
        ? {
            key: 'cm_unified_form',
            label: 'Credit Memo Form',
            title: `Print Unified Credit Memo Form: ${existingMemo.credit_memo_number}`,
            tone: 'success',
            icon: <Receipt className="w-3.5 h-3.5" />,
            onClick: () => onViewCreditMemoVoucher(existingMemo)
          }
        : null);

    const menuItems = [
      canOperateWorkflow && {
        key: 'details',
        label: Number(item.quantity) > 1 ? 'Split Qty / Details' : 'Details',
        title: Number(item.quantity) > 1
          ? `Split Qty or edit details for ${item.rma_number}`
          : `View details, documents, or audit trail for ${item.rma_number}`,
        icon: Number(item.quantity) > 1 ? <Scissors className="w-3.5 h-3.5 text-slate-500" /> : <FileText className="w-3.5 h-3.5 text-slate-500" />,
        onClick: () => onInspectTriage(item)
      },
      canOperateWorkflow && {
        key: 'resend_initial_email',
        label: 'Resend Initial RMA Email',
        title: `Preview recipients and resend the initial RMA alert email for ${item.rma_number}`,
        icon: <Mail className="w-3.5 h-3.5 text-indigo-600" />,
        onClick: () => onInspectTriage(item, { focusSection: 'resend_email' })
      },
      unifiedFormMenuItem,
      canOperateWorkflow && stage === 'complete_received' && {
        key: 'reject_claim',
        label: 'Reject Claim',
        title: `Reject ${item.rma_number} and send rejection email with reason`,
        tone: 'danger',
        icon: <XCircle className="w-3.5 h-3.5" />,
        onClick: () => openRejectClaimForReports([item])
      },
      canOperateWorkflow && (stage === 'complete_received' || stage === 'resolved') && !isLinkedToRtv && {
        key: 'forward_supplier_rtv',
        label: 'Send to Supplier RTV',
        title: 'Create linked Supplier RTV record while preserving this Customer Hub record',
        tone: 'primary',
        disabled: isForwardingToRtv,
        icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
        onClick: () => handleForwardToSupplierRtv([item])
      },
      canOperateWorkflow && isLinkedToRtv && onOpenSimpleWizard && (() => {
        const pair = resolveLinkedResolutionPair([item], reportsList);
        if (!pair.hasLinkedPair || pair.supplierReports.length === 0) return null;
        return {
          key: 'open_linked_supplier_rtv_wizard',
          label: 'Open Supplier RTV Resolution',
          title: `Open Supplier RTV 4-Choice Resolution for linked ${pair.linkedRmaNumber || item.rma_number}`,
          tone: 'primary',
          icon: <Truck className="w-3.5 h-3.5" />,
          onClick: () => onOpenSimpleWizard(pair.supplierReports, 'wizard', { skipModeSelector: true })
        };
      })(),
      canOperateWorkflow && stage === 'resolved' && isItemReadyToRestock(item, reportsList) && {
        key: 'restocked_wms',
        label: 'Restocked in WMS',
        title: '1-click confirm that this item has been stocked in WMS (updates status to 6- Restocked)',
        tone: 'success',
        disabled: updatingQueueId === (item.id || item.rma_number),
        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
        onClick: () => onConfirmCoworkerAction(item, 'restocked')
      },
      canOperateWorkflow && !reorderState.isReordered && !isRejected && !['deleted', 'trashed'].includes(String(item.status || '').toLowerCase()) && {
        key: 'mark_reordered',
        label: 'Mark Reordered',
        title: 'Mark replacement PO as Reordered (independent of resolution status)',
        tone: 'primary',
        disabled: busyRow,
        icon: <RotateCcw className="w-3.5 h-3.5" />,
        onClick: () => handleMarkReordered(item, 'reordered')
      },
      canOperateWorkflow && stage === 'resolved' && isItemScrappedNoReorder(item, reportsList) && {
        key: 'written_off',
        label: 'Written Off',
        title: '1-click confirm that this total loss is written off without re-ordering',
        tone: 'danger',
        disabled: updatingQueueId === (item.id || item.rma_number),
        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
        onClick: () => onConfirmCoworkerAction(item, 'scrapped')
      },
      canOperateWorkflow && stage === 'resolved' && isItemOnHold(item, reportsList) && {
        key: 'release_hold',
        label: 'Release Hold',
        title: 'Release hold via Resolution window',
        tone: 'warning',
        icon: <Unlock className="w-3.5 h-3.5" />,
        onClick: () => (onOpenSimpleWizard ? onOpenSimpleWizard(item) : onInspectTriage(item))
      },
      isUnassignedSku && {
        key: 'assign_sku',
        label: 'Assign SKU',
        title: `Assign official SKU and save "${item.name || item.barcode}" to Products catalog`,
        tone: 'primary',
        icon: <Package className="w-3.5 h-3.5" />,
        onClick: () => onEditProductFromReport(item)
      },
      !isTestMode && onCloneToTestMode && {
        key: 'clone_to_test',
        label: 'Clone to Test Mode',
        title: `Create an isolated Test Mode Sandbox copy of ${item.rma_number}`,
        tone: 'warning',
        dividerBefore: true,
        icon: <FlaskConical className="w-3.5 h-3.5" />,
        onClick: () => onCloneToTestMode({ recordType: 'customer_rma', record: item })
      },
      canOperateWorkflow && canResetPending && {
        key: 'reset_pending',
        label: 'Reset to Pending',
        title: 'Re-open item and reset to pending',
        dividerBefore: true,
        tone: 'danger',
        disabled: updatingQueueId === (item.id || item.rma_number),
        icon: <RotateCcw className="w-3.5 h-3.5" />,
        onClick: () => onResetToPending && onResetToPending(item)
      },
      canOperateWorkflow && {
        key: 'archive',
        label: 'Archive to Vault',
        title: `Archive RMA #${item.rma_number} to Enterprise Vault`,
        dividerBefore: !(canOperateWorkflow && canResetPending),
        icon: <Archive className="w-3.5 h-3.5 text-slate-500" />,
        onClick: () => onArchiveReport(item.id, item.rma_number, item)
      },
      canDeleteReports && {
        key: 'delete',
        label: 'Move to Trash',
        title: `Move RMA #${item.rma_number} to 30-Day Trash Bin`,
        tone: 'danger',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        onClick: () => onRequestDeleteReport(item.id, item.rma_number, item)
      }
    ];

    return { primaryAction, menuItems };
  };

  return (
  <div className="space-y-4 w-full min-w-0">
    {activeSubTab === 'credit_memos' ? (
      <CreditMemosTab
        creditMemosList={creditMemosList}
        recentReportsList={reportsList}
        onCloneToTestMode={onCloneToTestMode}
        savedProductsList={savedProductsList}
        currentUser={currentUser}
        onViewVoucher={onViewCreditMemoVoucher}
        onOpenPickupForm={onOpenPickupForm}
        onPrintBulk={onPrintBulkCreditMemos || onViewCreditMemoVoucher}
        onRequestDeleteCreditMemo={onRequestDeleteCreditMemo}
        onRequestBulkDeleteCreditMemo={onRequestBulkDeleteCreditMemo}
        isTestMode={isTestMode}
      />
    ) : (
  <div className="space-y-4 w-full min-w-0 box-border">
    {/* Streamlined Header Banner (1:1 Parity with Supplier RTV, Customer Return Blue Palette) */}
    <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-50 to-indigo-50/50 dark:from-blue-950/30 dark:to-slate-900 border border-blue-200 dark:border-blue-800/70 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs w-full min-w-0">
      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
        <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20 shrink-0">
          <Package className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
              Customer Returns &amp; Credit Memo Hub
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
              Customer Inbound
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shrink-0">
              {processedReports.length} {processedReports.length === 1 ? 'Return' : 'Returns'} Active
            </span>
            {isTestMode && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-slate-950 shrink-0">
                🧪 Sandbox Test Mode
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
            Process store &amp; branch merchandise returns, billing document matching, and consolidated <strong>Customer Credit Memos</strong>.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap shrink-0 self-start sm:self-auto">
        {onOpenCreditMemosLedger && (
          <button
            type="button"
            onClick={onOpenCreditMemosLedger}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-700 text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer shrink-0 transition-colors"
            title="Switch to Credit Memos Ledger"
          >
            <Receipt className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Credit Memos Ledger ({creditMemosList.length})</span>
          </button>
        )}
      </div>
    </div>

    {/* Compact 1-Row Filter Controls Bar + Selection & Export Strip (1:1 Parity with Supplier RTV) */}
    <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3 shadow-xs w-full min-w-0 box-border">
      {customerFollowUpBanner && (
        <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
          customerFollowUpBanner.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
            : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-700 text-rose-900 dark:text-rose-200'
        }`}>
          <span>{customerFollowUpBanner.text}</span>
          <button type="button" onClick={() => setCustomerFollowUpBanner(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 w-full min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap md:items-center gap-2.5 w-full md:w-auto min-w-0">
          {/* Customer / Branch Filter */}
          <div className="flex items-center gap-1.5 w-full md:w-auto min-w-0">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
              Branch:
            </label>
            <select
              aria-label="Customer Branch Filter"
              value={reportsBranchFilter}
              onChange={(e) => {
                setReportsBranchFilter(e.target.value);
                setReportsCurrentPage(1);
                setSelectedReportIds(new Set());
              }}
              className="w-full md:w-auto px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 cursor-pointer shadow-2xs md:max-w-[200px] truncate box-border"
              title="Filter by Customer / Store Branch"
            >
              {branchOptions.map(branch => {
                const count = branchCounts[branch] || 0;
                return (
                  <option key={branch} value={branch}>
                    {branch === 'all' ? `All Branches (${customerScopedTotal})` : `${branch} (${count})`}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Stage & Status Filter */}
          <div className="flex items-center gap-1.5 w-full md:w-auto min-w-0">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
              Stage:
            </label>
            <select
              aria-label="Customer Stage & Status Filter"
              value={reportsStatusFilter}
              onChange={(e) => {
                setReportsStatusFilter(e.target.value);
                setReportsCurrentPage(1);
              }}
              className="w-full md:w-auto px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 cursor-pointer shadow-2xs truncate box-border"
              title="Filter by Customer Hub Stage or Resolution Outcome"
            >
              <option value="all">All Stages &amp; Statuses</option>
              <option value="pending_pickup">Pending Pickup</option>
              <option value="being_picked_up">🚚 Being Picked Up</option>
              <option value="incomplete_arrival">⚠️ Incomplete Arrival</option>
              <option value="complete_received">✅ Complete Received</option>
              <option value="rejected">❌ Rejected</option>
              <option value="picked_up_debit">Resolution — Credit Return Handover</option>
              <option value="waiting_debit">Resolution — Credit Return Pending</option>
              <option value="picked_up_replacement">Resolution — Buffer Replaced</option>
              <option value="waiting_replacement">Resolution — Buffer Replacement Pending</option>
              <option value="restock_good">Resolution — Restocked</option>
              <option value="scrap">Resolution — Scrapped / Disposed</option>
              <option value="pending_admin_details">Awaiting SKU</option>
            </select>
          </div>

          {/* Reorder Status Filter */}
          <div className="flex items-center gap-1.5 w-full md:w-auto min-w-0">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
              Reorder:
            </label>
            <select
              aria-label="Reorder Status Filter"
              value={reportsReorderFilter}
              onChange={(e) => {
                setReportsReorderFilter(e.target.value);
                setReportsCurrentPage(1);
              }}
              className="w-full md:w-auto px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-600 cursor-pointer shadow-2xs truncate box-border"
              title="Filter by independent Reorder Status"
            >
              <option value="all">All Reorder Statuses</option>
              <option value="none">Reorder: No</option>
              <option value="needs_reorder">Needs Reorder</option>
              <option value="reordered">✓ Reordered</option>
            </select>
          </div>

          {/* More Filters Toggle (Reason + Date Range) */}
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`px-2.5 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showMoreFilters || reportsReasonFilter !== 'all' || reportsDateFrom || reportsDateTo
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700'
                : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
            }`}
            title="Show Reason & Date Range filters"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>More Filters</span>
          </button>

          {hasActiveCustomerFilters && (
            <button
              type="button"
              onClick={resetReportsFilters}
              className="w-full sm:w-auto px-2.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer box-border"
              title="Reset all filters"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-auto md:min-w-[200px] lg:min-w-[235px] min-w-0">
          <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={reportsSearchQuery}
            onChange={(e) => {
              setReportsSearchQuery(e.target.value);
              setReportsCurrentPage(1);
            }}
            placeholder="Search RMA#, product, SKU, branch..."
            className="w-full pl-8 pr-8 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-600 box-border"
          />
          {reportsSearchQuery && (
            <button
              type="button"
              onClick={() => {
                setReportsSearchQuery('');
                setReportsCurrentPage(1);
              }}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Secondary Filters (Defect Reason & Date Range) */}
      {showMoreFilters && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <select
            aria-label="Defect Reason Filter"
            value={reportsReasonFilter}
            onChange={(e) => {
              setReportsReasonFilter(e.target.value);
              setReportsCurrentPage(1);
            }}
            className="w-full min-w-0 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600 cursor-pointer truncate box-border"
          >
            <option value="all">All Defect Reasons</option>
            {DEFECT_REASONS.map(r => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 rounded-xl text-xs min-w-0 box-border">
            <span className="text-[10px] font-bold text-slate-400 uppercase shrink-0">From</span>
            <input
              type="date"
              aria-label="Customer Hub From Date"
              value={reportsDateFrom}
              onChange={(e) => {
                setReportsDateFrom(e.target.value);
                setReportsCurrentPage(1);
              }}
              className="bg-transparent text-slate-900 dark:text-white font-mono text-[11px] focus:outline-none cursor-pointer w-full min-w-0"
            />
          </div>
          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 rounded-xl text-xs min-w-0 box-border">
            <span className="text-[10px] font-bold text-slate-400 uppercase shrink-0">To</span>
            <input
              type="date"
              aria-label="Customer Hub To Date"
              value={reportsDateTo}
              onChange={(e) => {
                setReportsDateTo(e.target.value);
                setReportsCurrentPage(1);
              }}
              className="bg-transparent text-slate-900 dark:text-white font-mono text-[11px] focus:outline-none cursor-pointer w-full min-w-0"
            />
          </div>
        </div>
      )}

      {/* Selection, View Switcher & Outlined Export Strip (Parity with Supplier RTV) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (selectedReportIds.size === processedReports.length && processedReports.length > 0) {
                clearReportsSelection();
              } else {
                selectAllFilteredReports();
              }
            }}
            className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            {selectedReportIds.size === processedReports.length && processedReports.length > 0
              ? 'Deselect All'
              : `Select All (${processedReports.length})`}
          </button>

          {isDesktopMd && (
            <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700 shrink-0">
              <button
                type="button"
                onClick={() => handleSetReportsViewMode('table')}
                className={`px-2 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                  reportsViewMode === 'table'
                    ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Rows / Table View"
              >
                <List className="w-3 h-3 shrink-0" />
                <span>Rows List</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetReportsViewMode('grid')}
                className={`px-2 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                  reportsViewMode === 'grid'
                    ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Grid / Cards View"
              >
                <LayoutGrid className="w-3 h-3 shrink-0" />
                <span>Cards</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto flex-wrap">
          {!isTestMode && onOpenMatrixExport && (
            <button
              type="button"
              onClick={() => onOpenMatrixExport('overall')}
              className="text-xs text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-100 flex items-center gap-1.5 font-black cursor-pointer bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 px-3 py-1.5 rounded-xl shadow-2xs hover:shadow-xs transition-all whitespace-nowrap"
              title="Download Overall RMA Matrix (.xlsx) combining Customer Hub & Supplier RTV"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Overall RMA Matrix (.xlsx)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => exportCustomerInboundRMAsToXlsx(selectedReportsList.length > 0 ? selectedReportsList : processedReports, null, savedProductsList, isTestMode)}
            className="text-xs text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-100 flex items-center gap-1.5 font-bold cursor-pointer bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-3 py-1.5 rounded-xl shadow-2xs hover:shadow-xs transition-all whitespace-nowrap"
            title="Export Customer Inbound RMAs to Excel (.xlsx) with Store Branch, Customer Name, DR#, AE Name, and Credit Memo #"
          >
            <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Export Customer Returns (.xlsx)</span>
          </button>
        </div>
      </div>
    </div>

    {customerScopedTotal === 0 ? (
      <p className="text-xs text-slate-400 py-8 text-center">No return reports filed yet.</p>
    ) : processedReports.length === 0 ? (
      <div className="text-center py-10 space-y-2 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700">
        <p className="text-xs font-bold text-slate-700 dark:text-slate-200">No return reports match the selected filters.</p>
        <button
          type="button"
          onClick={resetReportsFilters}
          className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
        >
          Clear filters
        </button>
      </div>
    ) : (
      <>
        {reportsViewMode === 'table' && isDesktopMd && (
      /* ============================================================ */
      /* ROWS / TABLE VIEW: WITH SORTABLE COLUMNS & LIGHTBOX PHOTOS   */
      /* ============================================================ */
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-x-clip shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 select-none">
                {/* Select All Checkbox Header */}
                <th className="py-2 px-1 w-6 text-center">
                  <input
                    type="checkbox"
                    checked={isAllReportsPageSelected}
                    onChange={toggleSelectAllReportsPage}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                    title={isAllReportsPageSelected ? "Deselect all on this page" : "Select all on this page"}
                  />
                </th>
                <th
                  onClick={() => handleReportsSort('id')}
                  className="py-2 px-1 font-black text-slate-900 dark:text-white w-8 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors group"
                  title="Click to sort by Serial Number"
                >
                  <div className="flex items-center gap-0.5">
                    <span>SN</span>
                    {reportsSortField === 'id' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th className="py-2 px-0.5 w-9 text-center" title="Proof Photo">
                  <ImageIcon className="w-4 h-4 mx-auto text-slate-400" />
                </th>
                <th
                  onClick={() => handleReportsSort('rma_number')}
                  className="py-2 pl-1 pr-2.5 min-w-[175px] cursor-pointer hover:text-blue-600 transition-colors group whitespace-nowrap"
                  title="Click to sort by RMA #"
                >
                  <div className="flex items-center gap-0.5">
                    <span>RMA # &amp; Date</span>
                    {reportsSortField === 'rma_number' || reportsSortField === 'created_at' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={() => handleReportsSort('store_branch')}
                  className="py-2 px-1 min-w-[155px] cursor-pointer hover:text-blue-600 transition-colors group"
                  title="Click to sort by Customer / Store Branch"
                >
                  <div className="flex items-center gap-0.5">
                    <span>Branch &amp; Bin</span>
                    {reportsSortField === 'store_branch' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={() => handleReportsSort('name')}
                  className="py-2 px-1 min-w-[130px] cursor-pointer hover:text-blue-600 transition-colors group"
                  title="Click to sort by Product Name / SKU"
                >
                  <div className="flex items-center gap-0.5">
                    <span>Product &amp; SKU</span>
                    {reportsSortField === 'name' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={() => handleReportsSort('disposition')}
                  className="py-2 px-1 w-[132px] cursor-pointer hover:text-blue-600 transition-colors group"
                  title="Click to sort by Stage & Disposition"
                >
                  <div className="flex items-center gap-0.5">
                    <span>Stage &amp; Disposition</span>
                    {reportsSortField === 'disposition' || reportsSortField === 'lifecycle_stage' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th className="py-2 px-1 min-w-[115px] font-bold">
                  Defect &amp; Notes
                </th>
                <th
                  onClick={() => handleReportsSort('quantity')}
                  className="py-2 px-1 text-right cursor-pointer hover:text-blue-600 transition-colors group whitespace-nowrap"
                  title="Click to sort by Quantity & Unit"
                >
                  <div className="flex items-center justify-end gap-0.5">
                    <span>Qty</span>
                    {reportsSortField === 'quantity' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={() => handleReportsSort('total')}
                  className="py-2 px-1 text-right cursor-pointer hover:text-blue-600 transition-colors group whitespace-nowrap"
                  title="Click to sort by Total Credit Value"
                >
                  <div className="flex items-center justify-end gap-0.5">
                    <span>Total Credit</span>
                    {reportsSortField === 'total' ? (
                      reportsSortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
                    ) : <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0" />}
                  </div>
                </th>
                <th className="py-2 px-1.5 w-[118px] text-right font-bold whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
              {paginatedReports.map((item, index) => {
                const photoList = getRealPhotos(item.photos);
                const isSelected = selectedReportIds.has(item.id || item.rma_number);
                const { matchedProduct, price, total } = resolveCustomerItemPricing(item);
                const resolvedName = (item.name && !item.name.toLowerCase().startsWith('unidentified'))
                  ? item.name
                  : (matchedProduct?.name || item.name || `Unidentified (${item.barcode})`);
                const resolvedSku = item.code || item.sku || matchedProduct?.code || matchedProduct?.sku || '';
                const rowKeyId = item.id || item.rma_number;
                const outcome = formatFourChoiceOutcome(item);
                const stageDisplay = getCustomerHubStageDisplay(item, outcome);
                const reorderState = resolveUnifiedReorderState(item);
                const existingMemo = creditMemosList.find(m => doesCreditMemoLinkReport(m, item));
                const displayBranch = (item.store_branch && item.store_branch !== 'Direct Return')
                  ? item.store_branch
                  : (item.reporter_name || item.reported_by || 'Direct Customer Return');
                const binLocation = item.warehouse_location ? normalizeWarehouseLocation(item.warehouse_location, item) : '';
                const mapUrl = getGpsMapUrl(item);
                const gpsAddr = getGpsAddressDisplay(item);
                const docs = getDocumentNumbers(item);
                const rawNote = String(item.explanation || item.notes || '').trim();
                const cleanNote = cleanExplanationText(rawNote);
                const { primaryAction, menuItems } = buildCustomerRowActions(item, outcome);

                return (
                  <React.Fragment key={rowKeyId}>
                    <tr
                      onClick={(e) => {
                        if (e.target.closest('input, button, a')) return;
                        onInspectTriage(item);
                      }}
                      className={`transition-colors cursor-pointer ${isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/50'
                        : 'hover:bg-blue-50/50 dark:hover:bg-slate-800/60'
                        }`}
                      title={`Click row to inspect & process RMA #${item.rma_number}`}
                    >
                      {/* 1. Checkbox */}
                      <td className="py-2 px-1 text-center w-7" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectReport(item.id || item.rma_number)}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                        />
                      </td>

                      {/* 2. SN */}
                      <td className="py-2 px-1 font-mono whitespace-nowrap w-9">
                        <span className="font-black text-blue-900 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800 px-1 py-0.5 rounded-lg text-[10.5px]">
                          #{(reportsCurrentPage - 1) * reportsPageSize + index + 1}
                        </span>
                      </td>

                      {/* 3. Photo Thumbnail */}
                      <td className="py-2 px-0.5 text-center w-10" onClick={(e) => e.stopPropagation()}>
                        {photoList.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => onViewPhoto && onViewPhoto({
                              images: photoList,
                              initialIndex: 0,
                              url: photoList[0],
                              title: resolvedName || `Return ${item.rma_number}`,
                              subtitle: `RMA #${item.rma_number} • Reported by ${item.reporter_name || item.reported_by || 'Staff'} • ${item.reason || 'Damaged'}`,
                              ...buildPhotoLightboxGps(item)
                            })}
                            className="relative w-8 h-8 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 inline-block hover:scale-105 transition-all shadow-2xs cursor-zoom-in"
                            title="Click to view full-size proof photo"
                          >
                            <img
                              src={photoList[0]}
                              alt="Proof"
                              onError={(e) => {
                                if (!e.currentTarget.dataset.err) {
                                  e.currentTarget.dataset.err = '1';
                                  e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.75'%3E%3Crect width='18' height='18' x='3' y='3' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3C/svg%3E";
                                }
                              }}
                              className="w-full h-full object-cover"
                            />
                            {photoList.length > 1 && (
                              <span className="absolute bottom-0 right-0 bg-black/70 text-white text-[8px] font-black px-1 rounded-tl">
                                +{photoList.length - 1}
                              </span>
                            )}
                          </button>
                        ) : (
                          <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-300 dark:text-slate-600 flex items-center justify-center mx-auto border border-slate-200 dark:border-slate-700">
                            <ImageIcon className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </td>

                      {/* 4. RMA # & Date + Linked Credit Memo + Docs */}
                      <td className="py-2.5 pl-1 pr-2.5 min-w-[175px] align-top">
                        <div className="flex items-center gap-1 whitespace-nowrap text-[10.5px]">
                          <button
                            type="button"
                            onClick={() => onInspectTriage(item)}
                            className="font-mono font-black text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline text-left cursor-pointer whitespace-nowrap"
                            title={`Inspect & process RMA #${item.rma_number}`}
                          >
                            {item.rma_number}
                          </button>
                          {onViewQR && (
                            <button
                              type="button"
                              onClick={() => onViewQR({ ...item, name: resolvedName })}
                              className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-md transition-colors cursor-pointer shrink-0"
                              title={`View & Print Box QR Sticker for ${item.rma_number}`}
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">
                          {item.created_at ? formatDateYmd(item.created_at) : ''}
                        </div>
                        {isTestMode && item.ai_document_metadata?.cloned_from_live?.refNumber && (
                          <div
                            data-testid="linked-from-live-badge"
                            className="mt-1 inline-flex flex-wrap items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9.5px] font-mono font-black"
                            title={`Cloned from Live ${item.ai_document_metadata.cloned_from_live.refNumber}`}
                          >
                            <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                            <span>Linked from Live:</span>
                            <span className="whitespace-nowrap">{item.ai_document_metadata.cloned_from_live.refNumber}</span>
                          </div>
                        )}
                        {mapUrl && (
                          <a
                            href={mapUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-start gap-0.5 text-[9.5px] font-semibold leading-snug mt-0.5 max-w-[185px]"
                            title={gpsAddr || 'View GPS Location on Google Maps'}
                          >
                            <MapPin className="w-2.5 h-2.5 text-rose-500 shrink-0 mt-0.5" />
                            <span className="line-clamp-2 break-words">{gpsAddr || 'GPS Map'}</span>
                          </a>
                        )}
                        <div className="flex items-center gap-1 flex-wrap mt-1">
                          {existingMemo && (
                            <button
                              type="button"
                              onClick={() => onViewCreditMemoVoucher && onViewCreditMemoVoucher(existingMemo)}
                              className="px-1.5 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-mono font-black text-[9.5px] inline-flex items-center gap-1 cursor-pointer"
                              title={`Print Unified Credit Memo Form ${existingMemo.credit_memo_number}`}
                            >
                              <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                              <span>{existingMemo.credit_memo_number}</span>
                            </button>
                          )}
                          {isSplitChildTicket(item) ? (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                              ✂️ Part 2
                            </span>
                          ) : isSplitParentTicket(item, reportsList) ? (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                              ✂️ Part 1
                            </span>
                          ) : null}
                          {docs.si !== 'N/A' && (
                            <span className="px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-mono text-[9px] font-bold">
                              SI: {docs.si}
                            </span>
                          )}
                          {docs.dr !== 'N/A' && (
                            <span className="px-1.5 py-0.2 rounded bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 font-mono text-[9px] font-bold">
                              DR: {docs.dr}
                            </span>
                          )}
                          {docs.po !== 'N/A' && (
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono text-[9px] font-bold">
                              PO: {docs.po}
                            </span>
                          )}
                          {(() => {
                            const linkedRtv = item?.ai_document_metadata?.linked_supplier_rtv;
                            if (!linkedRtv?.rma_number) return null;
                            return (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-300 font-mono text-[9px] font-black">
                                In Supplier RTV: {linkedRtv.rma_number}
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      {/* 5. Branch & Bin (1:1 parity with Supplier RTV Vendor & Bin) */}
                      <td className="py-2.5 px-1 min-w-[120px] max-w-[165px] align-top">
                        <div className="font-bold text-slate-900 dark:text-white text-[11.5px] leading-snug line-clamp-2 break-words" title={displayBranch}>
                          {displayBranch}
                        </div>
                        {(item.reporter_name || item.reported_by) && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1 break-words mt-0.5" title={item.reporter_contact || ''}>
                            {item.reporter_name || item.reported_by}
                            {item.reporter_contact ? ` • ${item.reporter_contact}` : ''}
                          </div>
                        )}
                        {binLocation && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-0.5 line-clamp-1 break-words" title={binLocation}>
                            {binLocation}
                          </div>
                        )}
                      </td>

                      {/* 6. Product & SKU (No Supplier-only link leakage) */}
                      <td className="py-2.5 px-1.5 min-w-[175px] max-w-[245px] align-top" title={resolvedName}>
                        <div className="font-bold text-slate-900 dark:text-white line-clamp-3 leading-snug break-words">{resolvedName}</div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 space-y-0.5">
                          <div className="whitespace-nowrap">
                            SKU: <span className={resolvedSku ? 'font-semibold text-slate-700 dark:text-slate-300' : 'font-bold text-amber-600 dark:text-amber-400'}>{resolvedSku || 'Unassigned'}</span>
                          </div>
                          {item.barcode && (
                            <div className="whitespace-nowrap text-slate-400 dark:text-slate-500">
                              BC: {item.barcode}
                            </div>
                          )}
                          {isMissingBarcodeReport(item) && (
                            <span className="inline-flex items-center gap-0.5 mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                              🏷️ Missing Barcode
                            </span>
                          )}
                        </div>
                        {(item.batch_lot_number || item.expiry_date) && (
                          <div className="flex items-center gap-1 flex-wrap mt-0.5 font-normal">
                            {item.batch_lot_number && (
                              <span className="text-[9.5px] font-mono text-slate-600 dark:text-slate-300 font-semibold bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                                Lot: {item.batch_lot_number}
                              </span>
                            )}
                            {item.expiry_date && (
                              <span className="text-[9.5px] font-mono font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.2 rounded border border-rose-200/80 dark:border-rose-800 whitespace-nowrap">
                                Exp: {formatDateYmd(item.expiry_date) || item.expiry_date}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 7. Stage & Disposition (Single canonical active stage pill + active Reorder badge when flagged) */}
                      <td className="py-2.5 px-1 w-[124px] max-w-[138px] align-top">
                        <div className="flex flex-col items-start gap-1">
                          {stageDisplay.interactive ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openWarehouseReceiptForReports([item]);
                              }}
                              data-testid={`stage-pill-${item.rma_number}`}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border inline-block leading-snug shadow-2xs cursor-pointer transition-colors ${stageDisplay.badgeClass}`}
                              title="Click to confirm warehouse arrival & verify received quantities"
                            >
                              {stageDisplay.label}
                            </button>
                          ) : (
                            <span
                              data-testid={`stage-pill-${item.rma_number}`}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border inline-block leading-snug shadow-2xs ${stageDisplay.badgeClass}`}
                            >
                              {stageDisplay.label}
                            </span>
                          )}
                          {reorderState.status !== 'none' && (
                            canOperateWorkflow ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleReorderFlag(item);
                                }}
                                data-testid={`reorder-pill-${item.rma_number}`}
                                className={`px-2 py-0.5 rounded-md text-[9.5px] border inline-flex flex-wrap items-center gap-0.5 leading-tight cursor-pointer transition-colors ${reorderState.pillClass}`}
                                title={reorderState.isReordered
                                  ? `Reordered${reorderState.formattedTime ? ` on ${reorderState.formattedTime}` : ''}${reorderState.poNumber ? ` • PO #${reorderState.poNumber}` : ''} — Click to cycle`
                                  : 'Click to cycle Reorder status: Needs Reorder → Reordered → No'}
                              >
                                <span>{reorderState.label}</span>
                                {reorderState.poNumber && <span className="font-mono">({reorderState.poNumber})</span>}
                              </button>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[9.5px] border inline-flex flex-wrap items-center gap-0.5 leading-tight ${reorderState.pillClass}`}
                              >
                                <span>{reorderState.label}</span>
                                {reorderState.poNumber && <span className="font-mono">({reorderState.poNumber})</span>}
                              </span>
                            )
                          )}
                        </div>
                      </td>

                      {/* 8. Defect & Notes (1:1 parity with Supplier RTV) */}
                      <td className="py-2.5 px-1 min-w-[85px] max-w-[120px] align-top">
                        <div className="space-y-1">
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold text-[10px] inline-block whitespace-normal leading-snug" title={item.reason || 'Damaged'}>
                            {item.reason || 'Damaged'}
                          </span>
                          {cleanNote && (
                            <button
                              type="button"
                              onClick={() => onViewExplanation && onViewExplanation({
                                rmaNumber: item.rma_number,
                                productName: resolvedName,
                                reason: item.reason || 'Damaged',
                                explanation: cleanNote,
                                reporter: item.reporter_name || item.reported_by || 'Staff'
                              })}
                              className="group text-left flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100/90 hover:bg-blue-50 dark:bg-slate-800/80 dark:hover:bg-blue-950/60 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer max-w-full"
                              title="Click to read full reporter explanation"
                            >
                              <span className="text-[10px] text-slate-600 dark:text-slate-300 italic truncate max-w-[110px]">
                                &ldquo;{cleanNote}&rdquo;
                              </span>
                              <span className="text-[9.5px] font-black text-blue-600 dark:text-blue-400 shrink-0 group-hover:underline">
                                Read
                              </span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 9. Qty */}
                      <td className="py-2.5 px-1 text-right whitespace-nowrap align-top">
                        <span className="font-mono font-black text-[11px] text-blue-900 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-lg border border-blue-200/80 dark:border-blue-800 shadow-2xs inline-flex items-center">
                          {formatQuantityWithPackSize(item.quantity, item.unit_name, item.pieces_per_case || matchedProduct?.pieces_per_case)}
                        </span>
                      </td>

                      {/* 10. Total Credit (1:1 parity with Supplier RTV Total Claim) */}
                      <td className="py-2.5 px-1 text-right whitespace-nowrap align-top">
                        <div className="font-mono font-black text-[11.5px] text-blue-900 dark:text-blue-200">
                          ₱{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                          <span className="text-[9px] font-bold text-slate-400">w/ VAT</span>
                        </div>
                        <div className="font-mono text-[9.5px] text-slate-400 dark:text-slate-500 mt-0.5">
                          @ ₱{price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Non-VAT: ₱{(price / 1.12).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                        </div>
                        {price <= 0 && (
                          <div className="mt-1 flex justify-end">
                            <span
                              data-testid={`missing-price-badge-${item.rma_number}`}
                              className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-700 font-sans text-[9px] font-black"
                              title="Unit price is missing or ₱0.00 — required before releasing Credit Memo or Replacement form"
                            >
                              Missing Price
                            </span>
                          </div>
                        )}
                      </td>

                      {/* 11. Actions: ONE Primary Action + "..." Overflow Menu */}
                      <td className="py-2.5 px-1.5 text-right w-[118px] align-top" onClick={(e) => e.stopPropagation()}>
                        <TableRowActionsMenu
                          primaryAction={primaryAction}
                          menuItems={menuItems}
                        />
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Floating Bulk Action Bar for Return Reports Table */}
        {renderBulkActionBar(false)}

        <TablePagination
          currentPage={reportsCurrentPage}
          pageSize={reportsPageSize}
          totalItems={processedReports.length}
          onPageChange={setReportsCurrentPage}
          onPageSizeChange={(newSize) => {
            setReportsPageSize(newSize);
            setReportsCurrentPage(1);
          }}
        />
      </div>
        )}

      {/* ============================================================ */}
      {/* GRID / CARDS VIEW (Auto on <md, or selectable on desktop)    */}
      {/* ============================================================ */}
      {(!isDesktopMd || reportsViewMode !== 'table') && (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {paginatedReports.map((item, index) => {
            const photoList = getRealPhotos(item.photos);
            const isSelected = selectedReportIds.has(item.id || item.rma_number);
            const { matchedProduct, total } = resolveCustomerItemPricing(item);
            const resolvedName = (item.name && !item.name.toLowerCase().startsWith('unidentified'))
              ? item.name
              : (matchedProduct?.name || item.name || `Unidentified (${item.barcode})`);
            const resolvedSku = item.code || item.sku || matchedProduct?.code || matchedProduct?.sku || '';
            const outcome = formatFourChoiceOutcome(item);
            const cardStageDisplay = getCustomerHubStageDisplay(item, outcome);
            const reorderState = resolveUnifiedReorderState(item);
            const existingMemo = creditMemosList.find(m => doesCreditMemoLinkReport(m, item));
            const displayBranch = (item.store_branch && item.store_branch !== 'Direct Return')
              ? item.store_branch
              : (item.reporter_name || item.reported_by || 'Direct Customer Return');
            const binLocation = item.warehouse_location ? normalizeWarehouseLocation(item.warehouse_location, item) : '';
            const docs = getDocumentNumbers(item);
            const rawNote = String(item.explanation || item.notes || '').trim();
            const cleanNote = cleanExplanationText(rawNote);
            const { primaryAction, menuItems } = buildCustomerRowActions(item, outcome);

            return (
              <div
                key={item.id || item.rma_number}
                className={`p-4 border rounded-2xl space-y-2.5 transition-all shadow-xs ${isSelected
                  ? 'bg-blue-50/90 dark:bg-blue-950/60 border-blue-500'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-slate-600'
                  }`}
              >
                {/* Card Top Row: SN, RMA #, QR + Single Primary Action & Overflow Menu */}
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectReport(item.id || item.rma_number)}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                    <span className="font-mono font-black text-[11px] text-blue-900 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800 px-1.5 py-0.5 rounded-lg">
                      #{(reportsCurrentPage - 1) * reportsPageSize + index + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectTriage(item)}
                        className="font-mono font-black text-blue-700 dark:text-blue-400 hover:underline text-xs cursor-pointer"
                        title={`Inspect & process RMA #${item.rma_number}`}
                      >
                        {item.rma_number}
                      </button>
                      {onViewQR && (
                        <button
                          type="button"
                          onClick={() => onViewQR({ ...item, name: resolvedName })}
                          className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-md transition-colors cursor-pointer shrink-0"
                          title={`View & Print Box QR Sticker for ${item.rma_number}`}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                    {existingMemo && (
                      <button
                        type="button"
                        onClick={() => onViewCreditMemoVoucher && onViewCreditMemoVoucher(existingMemo)}
                        className="px-1.5 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-mono font-black text-[10px] cursor-pointer"
                      >
                        {existingMemo.credit_memo_number}
                      </button>
                    )}
                    {isTestMode && item.ai_document_metadata?.cloned_from_live?.refNumber && (
                      <span
                        data-testid="linked-from-live-badge"
                        className="inline-flex flex-wrap items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9.5px] font-mono font-black"
                        title={`Cloned from Live ${item.ai_document_metadata.cloned_from_live.refNumber}`}
                      >
                        <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                        <span>Linked from Live:</span>
                        <span className="whitespace-nowrap">{item.ai_document_metadata.cloned_from_live.refNumber}</span>
                      </span>
                    )}
                  </div>
                  <div className="shrink-0">
                    <TableRowActionsMenu
                      primaryAction={primaryAction}
                      menuItems={menuItems}
                    />
                  </div>
                </div>

                {/* Product & Single Qty / Value Line */}
                <div className="min-w-0">
                  <h4 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm break-words leading-snug" title={resolvedName}>
                    {resolvedName}
                  </h4>
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    <span>Qty: <strong className="text-slate-900 dark:text-white">{formatQuantityWithPackSize(item.quantity, item.unit_name, item.pieces_per_case || matchedProduct?.pieces_per_case)}</strong></span>
                    <span>• SKU: <strong className={resolvedSku ? 'text-slate-700 dark:text-slate-200' : 'text-amber-600 dark:text-amber-400'}>{resolvedSku || 'Unassigned'}</strong></span>
                    {item.barcode && <span>• BC: {item.barcode}</span>}
                    {total > 0 ? (
                      <span>• <strong className="text-blue-800 dark:text-blue-300">₱{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                    ) : (
                      <span
                        data-testid={`mobile-missing-price-badge-${item.rma_number}`}
                        className="px-1.5 py-0.2 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-700 font-sans text-[9.5px] font-black"
                      >
                        Missing Price
                      </span>
                    )}
                  </div>
                </div>

                {/* Clean Status Row: Single Active Stage Pill + Linked RTV + Single Unified Reorder Pill + Defect Pill */}
                <div className="flex items-center flex-wrap gap-1.5">
                  {cardStageDisplay.interactive ? (
                    <button
                      type="button"
                      onClick={() => openWarehouseReceiptForReports([item])}
                      data-testid={`card-stage-pill-${item.rma_number}`}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border shadow-2xs cursor-pointer transition-colors ${cardStageDisplay.badgeClass}`}
                      title="Click to confirm warehouse arrival & verify received quantities"
                    >
                      {cardStageDisplay.label}
                    </button>
                  ) : (
                    <span
                      data-testid={`card-stage-pill-${item.rma_number}`}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border shadow-2xs ${cardStageDisplay.badgeClass}`}
                    >
                      {cardStageDisplay.label}
                    </span>
                  )}
                  {item?.ai_document_metadata?.linked_supplier_rtv?.rma_number && (
                    <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 border border-purple-300 font-mono text-[10px] font-black">
                      In Supplier RTV: {item.ai_document_metadata.linked_supplier_rtv.rma_number}
                    </span>
                  )}
                  {canOperateWorkflow ? (
                    <button
                      type="button"
                      onClick={() => handleToggleReorderFlag(item)}
                      className={`px-2 py-0.5 rounded-md text-[10px] border cursor-pointer transition-colors ${reorderState.pillClass}`}
                      title="Click to cycle Reorder status: No → Needs Reorder → Reordered"
                    >
                      {reorderState.label}
                      {reorderState.poNumber ? ` (${reorderState.poNumber})` : ''}
                    </button>
                  ) : (
                    <span className={`px-2 py-0.5 rounded-md text-[10px] border ${reorderState.pillClass}`}>
                      {reorderState.label}
                      {reorderState.poNumber ? ` (${reorderState.poNumber})` : ''}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold">
                    {item.reason || 'Damaged'}
                  </span>
                  {isMissingBarcodeReport(item) && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                      🏷️ Missing Barcode
                    </span>
                  )}
                </div>

                {/* Branch, Bin, Reporter & Commercial Docs */}
                <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      📍 {displayBranch}
                      {binLocation ? <span className="font-normal text-slate-500 dark:text-slate-400"> • {binLocation}</span> : null}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {item.created_at ? formatDateYmd(item.created_at) : ''}
                    </span>
                  </div>
                  {(item.reporter_name || item.reported_by) && (
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[10.5px]">
                      <span>Reported by: <strong className="text-slate-700 dark:text-slate-200">{item.reporter_name || item.reported_by}</strong></span>
                      {item.reporter_contact && <span className="font-mono">{item.reporter_contact}</span>}
                    </div>
                  )}
                  {cleanNote && (
                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-200/80 dark:border-slate-700/80">
                      <span className="text-[10px] text-slate-600 dark:text-slate-300 italic truncate">
                        &ldquo;{cleanNote}&rdquo;
                      </span>
                      <button
                        type="button"
                        onClick={() => onViewExplanation && onViewExplanation({
                          rmaNumber: item.rma_number,
                          productName: resolvedName,
                          reason: item.reason || 'Damaged',
                          explanation: cleanNote,
                          reporter: item.reporter_name || item.reported_by || 'Staff'
                        })}
                        className="text-[10px] font-black text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                      >
                        Read Full
                      </button>
                    </div>
                  )}
                  {(docs.si !== 'N/A' || docs.dr !== 'N/A' || docs.po !== 'N/A' || item.batch_lot_number || item.expiry_date) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      {docs.si !== 'N/A' && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-mono font-bold">
                          SI: {docs.si}
                        </span>
                      )}
                      {docs.dr !== 'N/A' && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 font-mono font-bold">
                          DR: {docs.dr}
                        </span>
                      )}
                      {docs.po !== 'N/A' && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono font-bold">
                          PO: {docs.po}
                        </span>
                      )}
                      {item.batch_lot_number && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono">
                          Lot: {item.batch_lot_number}
                        </span>
                      )}
                      {item.expiry_date && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-mono">
                          Exp: {formatDateYmd(item.expiry_date) || item.expiry_date}
                        </span>
                      )}
                    </div>
                  )}
                  {(() => {
                    const cardGpsMapUrl = getGpsMapUrl(item);
                    const cardGpsAddr = getGpsAddressDisplay(item);
                    if (!cardGpsMapUrl && !cardGpsAddr) return null;
                    return (
                      <div className="pt-0.5">
                        {cardGpsMapUrl ? (
                          <a
                            href={cardGpsMapUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline max-w-full"
                            title="Open GPS location in Google Maps"
                          >
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{cardGpsAddr || 'View GPS on Google Maps'}</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 max-w-full">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{cardGpsAddr}</span>
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Photos preview */}
                {photoList.length > 0 && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold">
                      {photoList.length} Photo{photoList.length > 1 ? 's' : ''}:
                    </span>
                    <div className="flex gap-1.5 overflow-x-auto py-0.5">
                      {photoList.map((url, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => onViewPhoto && onViewPhoto({
                            images: photoList,
                            initialIndex: i,
                            url,
                            title: resolvedName || `Return ${item.rma_number}`,
                            subtitle: `Photo ${i + 1} of ${photoList.length} • RMA #${item.rma_number}`,
                            ...buildPhotoLightboxGps(item)
                          })}
                          className="w-10 h-10 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-zoom-in hover:opacity-85 transition-opacity shrink-0"
                          title="Click to zoom proof photo"
                        >
                          <img
                            src={url}
                            alt="Proof"
                            onError={(e) => {
                              if (!e.currentTarget.dataset.err) {
                                e.currentTarget.dataset.err = '1';
                                e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.75'%3E%3Crect width='18' height='18' x='3' y='3' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3C/svg%3E";
                              }
                            }}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating Bulk Action Bar for Grid Cards */}
        {renderBulkActionBar(true)}

        <TablePagination
          currentPage={reportsCurrentPage}
          pageSize={reportsPageSize}
          totalItems={processedReports.length}
          onPageChange={setReportsCurrentPage}
          onPageSizeChange={(newSize) => {
            setReportsPageSize(newSize);
            setReportsCurrentPage(1);
          }}
        />
      </div>
      )}
      </>
    )}
  </div>
    )}


    {/* Action feedback banner (completeness gate / RTV forward / etc.) */}
    {hubActionBanner && (
      <div
        className={`fixed bottom-4 right-4 z-[90] max-w-md p-3.5 rounded-2xl shadow-xl border text-xs font-bold flex items-center justify-between gap-3 ${
          hubActionBanner.type === 'error'
            ? 'bg-rose-600 text-white border-rose-500'
            : hubActionBanner.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-slate-900 text-white border-slate-700'
        }`}
      >
        <span>{hubActionBanner.message}</span>
        <button
          type="button"
          onClick={() => setHubActionBanner(null)}
          className="p-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    )}

    {/* Customer Hub Stage B: Dispatch Pickup Team Modal */}
    <CustomerPickupDispatchModal
      isOpen={Boolean(dispatchModalReports)}
      onClose={() => setDispatchModalReports(null)}
      reports={dispatchModalReports || []}
      availableReports={customerReportsOnly}
      isTestMode={isTestMode}
      currentUser={currentUser}
      onCompleted={({ pickupBatchId, updatedReports = [], stopCount = 1 }) => {
        clearReportsSelection();
        const rmaCount = updatedReports.length || 1;
        setHubActionBanner({
          type: 'success',
          message:
            stopCount > 1
              ? `Pickup Team dispatched (${pickupBatchId}) — ${rmaCount} RMAs across ${stopCount} customer stops. Separate customer emails sent.`
              : `Pickup Team dispatched (${pickupBatchId}). Email sent.`
        });
      }}
    />

    {/* Customer Hub Stage C: Warehouse Arrival & Completeness Modal */}
    <CustomerWarehouseReceiptModal
      isOpen={Boolean(warehouseReceiptReports)}
      onClose={() => setWarehouseReceiptReports(null)}
      reports={warehouseReceiptReports || []}
      availableReports={customerReportsOnly}
      isTestMode={isTestMode}
      currentUser={currentUser}
      onCompleted={({ receiptSummary, pendingPhotoCount = 0 }) => {
        clearReportsSelection();
        const incomplete = (receiptSummary || []).filter((s) => !s.isComplete).length;
        const bgPhotoSuffix = pendingPhotoCount > 0
          ? ` ${pendingPhotoCount} photo${pendingPhotoCount === 1 ? '' : 's'} uploading in background — email will send automatically once attached.`
          : ' Email sent.';
        setHubActionBanner({
          type: incomplete > 0 ? 'info' : 'success',
          message: incomplete > 0
            ? `Warehouse receipt logged (${incomplete} RMA incomplete — blocked until completed).${bgPhotoSuffix}`
            : `All items confirmed Complete Received at Warehouse. Ready for resolution.${bgPhotoSuffix}`
        });
      }}
    />

    {/* Customer Hub Stage D5: Reject Claim Modal */}
    <CustomerRejectClaimModal
      isOpen={Boolean(rejectClaimReports)}
      onClose={() => setRejectClaimReports(null)}
      reports={rejectClaimReports || []}
      isTestMode={isTestMode}
      currentUser={currentUser}
      onCompleted={(updated) => {
        clearReportsSelection();
        setHubActionBanner({ type: 'success', message: `Rejected ${updated.length} RMA claim(s) and sent rejection email.` });
      }}
    />

    {/* Customer & Email Details Modal */}
    <SupplierFollowUpModal
      isOpen={Boolean(followUpModalReport)}
      onClose={() => setFollowUpModalReport(null)}
      report={followUpModalReport}
      catalogProducts={savedProductsList}
      isTestMode={isTestMode}
      currentUser={currentUser}
      onUpdated={() => {
        window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'followup-updated' } }));
      }}
    />
  </div>
  );
}
