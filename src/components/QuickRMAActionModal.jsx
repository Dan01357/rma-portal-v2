import React, { useState, useEffect, useMemo, useRef } from 'react';
import VatPriceInput from './VatPriceInput';
import {
  X,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Mail,
  Package,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Printer,
  Edit3,
  Building2,
  Sparkles,
  RefreshCw,
  Tag,
  Shield,
  KeyRound,
  ArrowLeft,
  Folder,
  Copy,
  Scissors,
  Truck,
  Plus,
  Minus,
  ArrowRightLeft,
  Info,
  FileText,
  FileCheck2,
  Zap,
  Clock,
  Send,
  MapPin,
  ChevronDown,
  ChevronUp,
  ImagePlus
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { authService } from '../services/authService';
import { catalogService } from '../services/catalogService';
import { usePhotoUploadQueue } from '../hooks/usePhotoUploadQueue';
import PhotoQueueThumbnails from './PhotoQueueThumbnails';
import { notificationService } from '../services/notificationService';
import { supplierDirectoryService } from '../services/supplierDirectoryService';
import { receivingLookupService } from '../services/receivingLookupService';
import {
  getReceivingLookupMeta,
  getReceivingMatchedSuppliers,
  findMatchedReceivingSupplier,
  formatReceivingDeliveredDateYmd
} from '../utils/receivingLookupHelpers';
import SupplierFollowUpModal from './SupplierFollowUpModal';
import WarehouseReceivingInspectorModal from './WarehouseReceivingInspectorModal';
import ConfirmActionModal from './ConfirmActionModal';
import { emitAppToast } from '../utils/appToast';
import FollowUpTimelineCard from './FollowUpTimelineCard';
import EmailChipInput from './EmailChipInput';
import { getCleanHumanWorkflowStatus, normalizeSupplierGroupKey } from '../utils/followUpWorkflow';
import {
  getProcessedSupplierDocuments,
  resolveCanonicalSupplierName,
  syncSupplierNameAcrossMetadata
} from '../utils/supplierIntegrity';
import {
  isSplitChildTicket,
  isSplitParentTicket,
  hasAssignedSku,
  cleanExplanationText,
  buildPhotoLightboxGps,
  normalizeWarehouseLocation,
  getRealPhotos,
  isUnlabeledBarcode,
  isMissingBarcodeReport,
  isTestRecord,
  formatFourChoiceOutcome,
  getItemNeedsReorder,
  resolveReorderStatus,
  formatDateYmd,
  formatDateTimeYmdHm,
  doesCreditMemoLinkReport,
  getGpsAddressDisplay,
  getGpsMapUrl,
  isRealSupplierName,
  resolveStrictDrNumber,
  getCustomerRmaStage
} from '../utils/rmaHelpers';
import { copyTextSafe } from '../utils/clipboard';
import RMATimelineAudit from './RMATimelineAudit';
import ProductAutoSuggest from './ProductAutoSuggest';

const QUICK_AUTH_STORAGE_KEY = 'rma_quick_auth_admin';

function resolveSplitMetadata(choiceValue, timestamp, actorName, isTest) {
  const val = String(choiceValue || '').trim();
  const baseMeta = isTest ? { is_test: true, test_mode: true } : {};
  if (val === 'restock_good') {
    return {
      ...baseMeta,
      simple_rtv_disposition: 'restock_good',
      simple_rtv_label: 'Put Back on Good Shelf (Restock)',
      simple_rtv_updated_at: timestamp,
      simple_rtv_updated_by: actorName,
      needs_reorder: false
    };
  }
  if (val === 'scrap') {
    return {
      ...baseMeta,
      simple_rtv_disposition: 'scrap',
      simple_rtv_label: 'Throw Away / Dispose (Scrap)',
      simple_rtv_updated_at: timestamp,
      simple_rtv_updated_by: actorName,
      needs_reorder: true
    };
  }
  if (val === 'supplier_credit' || val === 'customer_credit') {
    return {
      ...baseMeta,
      simple_rtv_disposition: val,
      simple_rtv_updated_at: timestamp,
      simple_rtv_updated_by: actorName,
      needs_reorder: false
    };
  }
  if (val === 'supplier_exchange' || val === 'customer_exchange') {
    return {
      ...baseMeta,
      simple_rtv_disposition: val,
      simple_rtv_updated_at: timestamp,
      simple_rtv_updated_by: actorName,
      needs_reorder: false
    };
  }
  return baseMeta;
}

function resolveSplitLocation(choiceValue, report) {
  if (choiceValue === 'restock_good') return 'Good Stock Area';
  if (choiceValue === 'scrap') return 'Disposal / Scrap Area';
  if (choiceValue === 'supplier_credit' || choiceValue === 'supplier_exchange') return 'Supplier Return Area (RTV)';
  if (choiceValue === 'customer_credit' || choiceValue === 'customer_exchange') return 'Customer Return Area';
  return normalizeWarehouseLocation(report?.warehouse_location, report);
}

function resolveSplitDbStatus(choiceValue, isSupplier) {
  if (isSupplier && (choiceValue === 'supplier_credit' || choiceValue === 'supplier_exchange')) {
    return 'vendor_claimed';
  }
  return 'under_inspection';
}

export default function QuickRMAActionModal({
  isOpen,
  onClose,
  rmaNumber,
  currentUser,
  onAdminVerified,
  savedProductsList = [],
  creditMemosList = [],
  recentReportsList = [],
  onAssignSku,
  onOpenCreditMemo,
  onViewCreditMemoVoucher,
  onViewReportQR,
  onOpenLightbox,
  onReportUpdated,
  onRefresh,
  gateSession = null,
  isTestMode = false,
  initialFocusSection = null,
  onOpenSimpleSupplierWizard,
  onOpenSupplierPickupForm
}) {
  const [report, setReport] = useState(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [reportError, setReportError] = useState(null);
  const [syncAttempt, setSyncAttempt] = useState(1);

  useEffect(() => {
    if (!isOpen || typeof onClose !== 'function') return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);
  const [retryTrigger, setRetryTrigger] = useState(0);

  const [isUpdatingType, setIsUpdatingType] = useState(false);
  const [typeFeedback, setTypeFeedback] = useState(null);
  const [isFollowUpModalOpen, setIsFollowUpModalOpen] = useState(false);
  const [followUpFeedback, setFollowUpFeedback] = useState(null);
  const [isFollowUpBusy, setIsFollowUpBusy] = useState(false);
  const [showResetTimelineConfirm, setShowResetTimelineConfirm] = useState(false);

  // Partial Triage & Line Item Split State
  const [isSplitting, setIsSplitting] = useState(false);
  const [splitPart1Qty, setSplitPart1Qty] = useState(1);
  const [splitPart1Choice, setSplitPart1Choice] = useState('restock_good');
  const [splitPart2Choice, setSplitPart2Choice] = useState('scrap');
  const [splitPart2Reason, setSplitPart2Reason] = useState('Damaged packaging / Defective units');
  const [isExecutingSplit, setIsExecutingSplit] = useState(false);
  const [splitSuccessMessage, setSplitSuccessMessage] = useState('');

  // Official Logistics Paperwork (SI / DR / PO), Supplier & Metadata Overrides
  const [adminSiNumber, setAdminSiNumber] = useState('');
  const [adminDrNumber, setAdminDrNumber] = useState('');
  const [adminPoNumber, setAdminPoNumber] = useState('');
  const [adminBatchLotNumber, setAdminBatchLotNumber] = useState('');
  const [adminWarehouseLocation, setAdminWarehouseLocation] = useState('');
  const [adminAeName, setAdminAeName] = useState('');
  const [adminAeEmail, setAdminAeEmail] = useState('');
  const [adminStoreBranch, setAdminStoreBranch] = useState('');
  const [adminSupplierName, setAdminSupplierName] = useState('');
  const [adminSupplierEmailTo, setAdminSupplierEmailTo] = useState('');
  const [adminSupplierEmailCc, setAdminSupplierEmailCc] = useState('');
  const [adminExpiryDate, setAdminExpiryDate] = useState('');
  const [adminReceivingLookup, setAdminReceivingLookup] = useState(null);
  const [isQuickSwitchingSupplier, setIsQuickSwitchingSupplier] = useState(false);
  const [dirSaveFeedback, setDirSaveFeedback] = useState('');
  const [receivingInspectorState, setReceivingInspectorState] = useState({ open: false, mode: 'sku', query: '' });
  const [isSupplierOverrideUnlocked, setIsSupplierOverrideUnlocked] = useState(false);
  const [showUnlockSupplierConfirm, setShowUnlockSupplierConfirm] = useState(false);

  const processedSupplierGuard = useMemo(() => getProcessedSupplierDocuments(report), [report]);
  const isSupplierFieldLocked = Boolean(processedSupplierGuard.isProtected && !isSupplierOverrideUnlocked);

  // Super Admin Silent Override & Product Details Hooks
  const [adminRmaNumber, setAdminRmaNumber] = useState('');
  const [adminCreatedAt, setAdminCreatedAt] = useState('');
  const [adminIsTest, setAdminIsTest] = useState(false);
  const [adminProductName, setAdminProductName] = useState('');
  const [adminBarcode, setAdminBarcode] = useState('');
  const [adminSku, setAdminSku] = useState('');
  const [adminQuantity, setAdminQuantity] = useState(1);
  const [adminUnitName, setAdminUnitName] = useState('pc');
  const [adminPrice, setAdminPrice] = useState(0);
  const [adminPriceWithVat, setAdminPriceWithVat] = useState(0);
  const [adminPiecesPerCase, setAdminPiecesPerCase] = useState(null);

  const [isEditingAiDetails, setIsEditingAiDetails] = useState(false);
  const [isAdvancedEditOpen, setIsAdvancedEditOpen] = useState(false);
  const [isOverviewDangerOpen, setIsOverviewDangerOpen] = useState(false);
  const isEditingAiDetailsRef = useRef(false);
  isEditingAiDetailsRef.current = isEditingAiDetails;
  const editDetailsSectionRef = useRef(null);
  const [isSavingAiDetails, setIsSavingAiDetails] = useState(false);
  const [copyDrSuccess, setCopyDrSuccess] = useState(false);

  const [reorderPoInput, setReorderPoInput] = useState('');
  const [reorderNotesInput, setReorderNotesInput] = useState('');
  const [isReorderBusy, setIsReorderBusy] = useState(false);
  const [reorderFeedback, setReorderFeedback] = useState(null);
  const [extraPhotoFeedback, setExtraPhotoFeedback] = useState(null);
  const extraPhotoInputRef = useRef(null);
  const reportRef = useRef(report);
  reportRef.current = report;

  const extraPhotoQueue = usePhotoUploadQueue({
    mode: 'upload',
    concurrency: 3,
    maxPerSlot: 20,
    maxTotal: 20,
    primeFirstFolder: true,
    uploadFn: async (file, _item, sharedCtx) => {
      const rep = reportRef.current;
      if (!rep) throw new Error('Report unavailable');
      return catalogService.uploadPhotoWithDetails(
        file,
        rep.rma_number || 'GENERAL',
        'damaged_items',
        {
          isTestMode: isTestRecord(rep),
          targetFolderId: sharedCtx.folderId || rep.google_drive_folder_id || null,
          itemName: rep.name || '',
          supplierName: rep.supplier_name || ''
        }
      );
    },
    onItemComplete: async (completedItem) => {
      const rep = reportRef.current;
      if (!rep || !completedItem?.remoteUrl) return;
      try {
        const updated = await catalogService.appendReportPhotos(rep, [completedItem.remoteUrl], {
          googleDriveFolderUrl: completedItem.driveFolderUrl || rep.google_drive_folder_url || null,
          googleDriveFolderId: completedItem.driveFolderId || rep.google_drive_folder_id || null,
          actorName: verifiedAdmin?.name || currentUser?.name || currentUser?.email || 'Admin'
        });
        setReport(updated);
        onReportUpdated?.(updated);
        onRefresh?.(updated);
        extraPhotoQueue.removeItem(completedItem.id);
        setExtraPhotoFeedback({
          type: 'success',
          text: `Photo attached to ${rep.rma_number}.`
        });
      } catch (err) {
        setExtraPhotoFeedback({
          type: 'error',
          text: err?.message || 'Uploaded photo but failed to attach to report.'
        });
      }
    }
  });

  // Manual Resend Initial RMA Alert Email State
  const [isResendConfirmOpen, setIsResendConfirmOpen] = useState(false);
  const [isResendingInitialEmail, setIsResendingInitialEmail] = useState(false);
  const [resendEmailFeedback, setResendEmailFeedback] = useState(null);
  const resendEmailCardRef = useRef(null);

  useEffect(() => {
    setResendEmailFeedback(null);
    setIsResendConfirmOpen(Boolean(isOpen && initialFocusSection === 'resend_email'));
  }, [report?.id, rmaNumber, isOpen, initialFocusSection]);

  useEffect(() => {
    if (isOpen && report && initialFocusSection === 'resend_email' && resendEmailCardRef.current) {
      const timer = setTimeout(() => {
        try {
          resendEmailCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch { }
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [isOpen, report?.id, initialFocusSection]);

  const handleConfirmResendInitialEmail = async () => {
    if (!report || isResendingInitialEmail) return;
    setIsResendingInitialEmail(true);
    setResendEmailFeedback(null);
    try {
      const effectiveTestMode = Boolean(isTestMode || isTestRecord(report));
      const actorName = verifiedAdmin?.name || currentUser?.name || currentUser?.email || 'Admin';
      const res = await catalogService.resendInitialRmaEmail(report, {
        isTestMode: effectiveTestMode,
        actorName
      });
      if (res?.updatedReport) {
        setReport(res.updatedReport);
        onReportUpdated?.(res.updatedReport);
        onRefresh?.(res.updatedReport);
      }
      if (res?.success) {
        const deliveredTo = res.dispatchResult?.deliveredTo || (res.dispatchResult?.resolvedToList || []).join(', ');
        const deliveredCc = Array.isArray(res.dispatchResult?.deliveredCc)
          ? res.dispatchResult.deliveredCc
          : (res.dispatchResult?.resolvedCcList || []);
        const modeLabel = res.dispatchResult?.testMode ? 'Test Mode Sandbox' : 'Live Production';
        setIsResendConfirmOpen(false);
        setResendEmailFeedback({
          type: 'success',
          text: `Initial RMA alert email resent (${modeLabel}) to ${deliveredTo || 'configured recipients'}${deliveredCc.length > 0 ? ` (CC: ${deliveredCc.join(', ')})` : ''}.`
        });
      } else {
        setResendEmailFeedback({
          type: 'error',
          text: res?.error || 'Failed to resend initial RMA alert email.'
        });
      }
    } catch (err) {
      setResendEmailFeedback({
        type: 'error',
        text: err?.message || 'Unexpected error while resending initial RMA alert email.'
      });
    } finally {
      setIsResendingInitialEmail(false);
    }
  };

  const handleUploadAdditionalPhotos = (event) => {
    const files = Array.from(event?.target?.files || []);
    if (event?.target) event.target.value = '';
    if (!report || files.length === 0) return;

    setExtraPhotoFeedback(null);
    if (report.google_drive_folder_id || report.google_drive_folder_url) {
      extraPhotoQueue.setSharedFolderContext({
        folderId: report.google_drive_folder_id || null,
        folderUrl: report.google_drive_folder_url || null
      });
    }
    extraPhotoQueue.enqueueFiles(files);
  };

  useEffect(() => {
    const rMeta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
      ? report.ai_document_metadata
      : {};
    const reorderObj = (rMeta.reorder && typeof rMeta.reorder === 'object') ? rMeta.reorder : {};
    setReorderPoInput(String(reorderObj.po_number || '').trim());
    setReorderNotesInput(String(reorderObj.notes || '').trim());
    setReorderFeedback(null);
  }, [report?.id, report?.rma_number, report?.ai_document_metadata?.reorder?.po_number, report?.ai_document_metadata?.reorder?.notes]);

  const handleUpdateReorderStatus = async (nextStatus = 'reordered') => {
    if (!report || isReorderBusy) return;
    setIsReorderBusy(true);
    setReorderFeedback(null);
    try {
      const updated = await catalogService.markAsReordered({
        item: report,
        reorderStatus: nextStatus,
        poNumber: reorderPoInput,
        notes: reorderNotesInput,
        actorName: verifiedAdmin?.name || currentUser?.name || currentUser?.email || 'Admin'
      });
      setReport(updated);
      onReportUpdated?.(updated);
      onRefresh?.(updated);
      setReorderFeedback({
        type: 'success',
        text: nextStatus === 'reordered'
          ? (report?.rma_type === 'supplier_outbound'
            ? `Marked Reordered${reorderPoInput.trim() ? ` (PO #${reorderPoInput.trim()})` : ''}. 4-Choice Outcome & 10-Day SLA remain unchanged.`
            : `Marked Reordered${reorderPoInput.trim() ? ` (PO #${reorderPoInput.trim()})` : ''}. Customer Return Resolution remains unchanged.`)
          : 'Reorder status reset to Pending.'
      });
    } catch (e) {
      setReorderFeedback({ type: 'error', text: e?.message || 'Failed updating Reorder status.' });
    } finally {
      setIsReorderBusy(false);
    }
  };

  // Authentication & Verification State
  const [verifiedAdmin, setVerifiedAdmin] = useState(null);
  const [authStep, setAuthStep] = useState('email'); // 'email' | 'otp'
  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [isVerifying, setIsVerifying] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [authSuccessMsg, setAuthSuccessMsg] = useState(null);

  // Reclassify RMA Type between customer_inbound and supplier_outbound
  const handleToggleRmaType = async (newType) => {
    if (!report || isUpdatingType) return;
    const currentType = report.rma_type || 'customer_inbound';
    if (currentType === newType) return;

    setIsUpdatingType(true);
    setTypeFeedback(null);
    try {
      const curDisp = String(report.ai_document_metadata?.simple_rtv_disposition || report.disposition || '').toLowerCase();
      let targetDisposition;
      let targetStatus = 'under_inspection';

      if (newType === 'customer_inbound') {
        if (curDisp === 'supplier_credit') targetDisposition = 'customer_credit';
        else if (curDisp === 'supplier_exchange') targetDisposition = 'customer_exchange';
        else if (curDisp === 'scrap' || curDisp === 'restock_good') targetDisposition = curDisp;
        else targetDisposition = 'Pending';
      } else {
        if (curDisp === 'customer_credit') {
          targetDisposition = 'supplier_credit';
          targetStatus = 'vendor_claimed';
        } else if (curDisp === 'customer_exchange') {
          targetDisposition = 'supplier_exchange';
          targetStatus = 'vendor_claimed';
        } else if (curDisp === 'scrap' || curDisp === 'restock_good') {
          targetDisposition = curDisp;
        } else {
          targetDisposition = 'Pending';
        }
      }

      const updatedMeta = { ...(report.ai_document_metadata || {}) };
      if (['supplier_credit', 'customer_credit', 'supplier_exchange', 'customer_exchange', 'scrap', 'restock_good'].includes(targetDisposition)) {
        updatedMeta.simple_rtv_disposition = targetDisposition;
      }

      const updatedReport = {
        ...report,
        rma_type: newType,
        disposition: targetDisposition,
        status: targetStatus,
        ai_document_metadata: updatedMeta
      };
      setReport(updatedReport);

      if (onReportUpdated) {
        onReportUpdated(updatedReport);
      }

      const cleanId = report.id || report.rma_number;
      const savedData = await catalogService.updateRMAType(cleanId, newType, targetDisposition, targetStatus);
      const finalReport = { ...updatedReport, ...(savedData || {}), ai_document_metadata: updatedMeta };
      setReport(finalReport);

      setTypeFeedback(newType === 'customer_inbound' ? 'Moved to Customer Hub (Inbound)' : 'Moved to Supplier RTV Hub (Outbound)');
      setTimeout(() => setTypeFeedback(null), 3000);

      if (onRefresh) {
        onRefresh(finalReport);
      }
      try {
        window.dispatchEvent(new CustomEvent('rma-data-changed', {
          detail: { type: 'report-updated', report: finalReport }
        }));
      } catch { }
    } catch (err) {
      console.error('Failed to update RMA type:', err);
      const revertedReport = { ...report, rma_type: currentType };
      setReport(revertedReport);
      if (onReportUpdated) {
        onReportUpdated(revertedReport);
      }
      emitAppToast(`Could not switch return type: ${err.message}`, 'error');
    } finally {
      setIsUpdatingType(false);
    }
  };

  // Synchronize split defaults when report updates
  useEffect(() => {
    if (!report) return;
    const qty = Number(report.quantity) || 1;
    if (qty > 1) {
      setSplitPart1Qty(Math.max(1, qty - 1));
      setSplitPart2Reason(report.reason || 'Damaged packaging / Defective units');
    }
  }, [report]);

  const totalSplitQty = Number(report?.quantity) || 0;
  const maxSplitVal = Math.max(1, totalSplitQty - 1);
  const derivedPart2Qty = Math.max(1, totalSplitQty - (parseInt(splitPart1Qty, 10) || 1));

  const handleSplitPart1Change = (val) => {
    if (val === '') {
      setSplitPart1Qty('');
      return;
    }
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed)) {
      if (parsed > maxSplitVal) setSplitPart1Qty(maxSplitVal);
      else if (parsed < 1) setSplitPart1Qty(1);
      else setSplitPart1Qty(parsed);
    }
  };

  const handleSplitPart2Change = (val) => {
    if (val === '') {
      setSplitPart1Qty(maxSplitVal);
      return;
    }
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed)) {
      const clampedP2 = Math.max(1, Math.min(maxSplitVal, parsed));
      setSplitPart1Qty(totalSplitQty - clampedP2);
    }
  };

  const handleSplitPart1Blur = () => {
    const parsed = parseInt(splitPart1Qty, 10);
    if (isNaN(parsed) || parsed < 1) setSplitPart1Qty(1);
    else if (parsed > maxSplitVal) setSplitPart1Qty(maxSplitVal);
    else setSplitPart1Qty(parsed);
  };

  const stepSplitPart1 = (delta) => {
    const current = parseInt(splitPart1Qty, 10) || 1;
    const next = Math.max(1, Math.min(maxSplitVal, current + delta));
    setSplitPart1Qty(next);
  };

  const stepSplitPart2 = (delta) => {
    stepSplitPart1(-delta);
  };

  const handleSwapSplit = () => {
    const p1 = parseInt(splitPart1Qty, 10) || 1;
    const p2 = totalSplitQty - p1;
    if (p2 >= 1 && p2 <= maxSplitVal) {
      setSplitPart1Qty(p2);
    }
  };

  const handleExecuteSplit = async () => {
    if (!report || isExecutingSplit) return;
    const totalQty = Number(report.quantity) || 0;
    const p1Qty = parseInt(splitPart1Qty, 10);
    const p2Qty = totalQty - p1Qty;

    if (isNaN(p1Qty) || p1Qty < 1 || p2Qty < 1 || p1Qty + p2Qty !== totalQty) {
      emitAppToast(`Invalid split quantities. Part 1 must be between 1 and ${Math.max(1, totalQty - 1)}.`, 'warning');
      return;
    }

    setIsExecutingSplit(true);
    try {
      const inspectorName = verifiedAdmin?.name || currentUser?.name || 'Warehouse Staff';
      const reportIsTest = isTestRecord(report);
      const isSupplier = report.rma_type === 'supplier_outbound';

      let resolvedPaperworkPhotos = report.paperwork_photos;
      let resolvedAuditTrail = report.audit_trail;
      if (report.id && (resolvedPaperworkPhotos === undefined || resolvedAuditTrail === undefined)) {
        const heavy = await catalogService.getReportHeavyDetails(report.id);
        if (heavy) {
          if (resolvedPaperworkPhotos === undefined) resolvedPaperworkPhotos = heavy.paperwork_photos;
          if (resolvedAuditTrail === undefined) resolvedAuditTrail = heavy.audit_trail;
        }
      }

      const candidateSuffixes = ['B', 'C', 'D', 'E'].map((s) => `${report.rma_number}-${s}`);
      const { data: existingChildren } = await supabase
        .from('rma_reports')
        .select('rma_number')
        .in('rma_number', candidateSuffixes);
      const takenSet = new Set((existingChildren || []).map((r) => r.rma_number));
      const childRmaNumber = candidateSuffixes.find((num) => !takenSet.has(num)) || `${report.rma_number}-F`;

      const timestamp = new Date().toISOString();
      const p1Disp = splitPart1Choice === 'pending' ? 'Pending' : splitPart1Choice;
      const p2Disp = splitPart2Choice === 'pending' ? 'Pending' : splitPart2Choice;

      const p1Meta = {
        ...(report.ai_document_metadata && typeof report.ai_document_metadata === 'object' ? report.ai_document_metadata : {}),
        ...resolveSplitMetadata(splitPart1Choice, timestamp, inspectorName, reportIsTest)
      };
      const p2Meta = resolveSplitMetadata(splitPart2Choice, timestamp, inspectorName, reportIsTest);

      const childBaseNotes = `Split from parent ticket ${report.rma_number} (${p2Qty} of ${totalQty} units).`;
      const childNotes = reportIsTest ? `[TEST_MODE] ${childBaseNotes}` : childBaseNotes;

      const childPayload = {
        rma_number: childRmaNumber,
        barcode: report.barcode,
        code: report.code,
        name: report.name,
        supplier_name: isSupplier ? (report.supplier_name || 'Pending Assignment') : null,
        price: report.price || 0,
        price_with_vat: report.price_with_vat || 0,
        unit_name: report.unit_name || 'pc',
        quantity: p2Qty,
        total_quantity: p2Qty,
        disposition: p2Disp,
        warehouse_location: resolveSplitLocation(splitPart2Choice, report),
        status: resolveSplitDbStatus(splitPart2Choice, isSupplier),
        reason: splitPart2Reason || report.reason || 'Damaged packaging / Defective units',
        explanation: `Split from ${report.rma_number} (${p2Qty} of ${totalQty} units).`,
        parent_rma_id: report.id,
        items: [],
        total_items: 1,
        photos: getRealPhotos(report.photos),
        paperwork_photos: resolvedPaperworkPhotos || [],
        store_branch: report.store_branch,
        si_number: report.si_number,
        dr_number: report.dr_number,
        po_number: report.po_number,
        invoice_dr_number: report.invoice_dr_number,
        reporter_name: report.reporter_name,
        reporter_contact: report.reporter_contact,
        reported_by: report.reported_by,
        ae_name: report.ae_name,
        ae_email: report.ae_email,
        company: report.company,
        rma_type: report.rma_type || 'customer_inbound',
        inspected_by: inspectorName,
        inspected_at: timestamp,
        ai_document_metadata: p2Meta,
        notes: childNotes,
        audit_trail: [
          {
            timestamp,
            stage: 'SPLIT_CREATED',
            actor: inspectorName,
            disposition: p2Disp,
            note: `Created via partial split from ${report.rma_number} (${p2Qty} ${report.unit_name || 'pcs'})`
          }
        ]
      };

      const { data: newChild, error: childError } = await supabase
        .from('rma_reports')
        .insert([childPayload])
        .select('*')
        .single();

      if (childError) throw childError;

      const existingAudit = Array.isArray(resolvedAuditTrail) ? [...resolvedAuditTrail] : [];
      const parentUpdates = {
        quantity: p1Qty,
        total_quantity: p1Qty,
        status: resolveSplitDbStatus(splitPart1Choice, isSupplier),
        disposition: p1Disp,
        warehouse_location: resolveSplitLocation(splitPart1Choice, report),
        inspected_by: inspectorName,
        inspected_at: timestamp,
        ai_document_metadata: p1Meta,
        items: [],
        total_items: 1,
        notes: `${report.notes ? report.notes + ' | ' : ''}Split: Kept ${p1Qty} units, split ${p2Qty} units to ${childRmaNumber}`,
        audit_trail: [
          ...existingAudit,
          {
            timestamp,
            stage: 'SPLIT_EXECUTED',
            actor: inspectorName,
            disposition: p1Disp,
            note: `Split ticket: Kept ${p1Qty} units on ${report.rma_number}, created ${childRmaNumber} with ${p2Qty} units`
          }
        ]
      };

      const { data: updatedParent, error: parentError } = await supabase
        .from('rma_reports')
        .update(parentUpdates)
        .eq('id', report.id)
        .select('*')
        .single();

      if (parentError) throw parentError;

      const finalParent = updatedParent || { ...report, ...parentUpdates };
      setReport(finalParent);
      setIsSplitting(false);
      setSplitSuccessMessage(`Successfully split: Kept ${p1Qty} ${report.unit_name || 'pcs'} on this ticket, and created new ticket ${childRmaNumber} with ${p2Qty} ${report.unit_name || 'pcs'}!`);
      setTimeout(() => setSplitSuccessMessage(''), 10000);

      if (onRefresh) {
        onRefresh(finalParent, newChild);
      }
      window.dispatchEvent(new CustomEvent('rma-data-changed', { detail: { type: 'item-split', parentId: report.id, childId: newChild?.id } }));
    } catch (err) {
      console.error('Failed to execute split:', err);
      emitAppToast(`Split failed: ${err.message}`, 'error');
    } finally {
      setIsExecutingSplit(false);
    }
  };

  // Check if current logged-in user is already admin/super admin OR has an active verified portal session
  useEffect(() => {
    if (!isOpen) return;

    if (currentUser && (currentUser.role === 'super_admin' || currentUser.role === 'admin')) {
      setVerifiedAdmin(currentUser);
      return;
    }

    let resolvedGate = gateSession;
    if (!resolvedGate) {
      try {
        const raw = localStorage.getItem('rma_portal_gate_session');
        if (raw) resolvedGate = JSON.parse(raw);
      } catch { }
    }

    if (resolvedGate && (resolvedGate.authorized_email || resolvedGate.stream_type === 'supplier_outbound')) {
      const notExpired = !resolvedGate.expires_at || new Date(resolvedGate.expires_at) > new Date();
      if (notExpired) {
        setVerifiedAdmin({
          name: resolvedGate.user_name || resolvedGate.profileName || resolvedGate.authorized_email || 'Authorized Staff',
          email: resolvedGate.user_email || resolvedGate.authorized_email || '',
          role: 'staff',
          isGateAuthorized: true,
          stream_type: resolvedGate.stream_type,
          is_test: Boolean(resolvedGate.is_test)
        });
        return;
      }
    }

    try {
      const cached = sessionStorage.getItem(QUICK_AUTH_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (parsed.role === 'super_admin' || parsed.role === 'admin')) {
          setVerifiedAdmin(parsed);
          return;
        }
      }
    } catch { }

    setVerifiedAdmin(null);
    setAuthStep('email');
    setOtpInput('');
  }, [isOpen, currentUser, gateSession]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  // 1. Primary fetch when modal opens, rmaNumber changes, or manual retry requested
  useEffect(() => {
    if (!isOpen || !rmaNumber) {
      setReport(null);
      setReportError(null);
      setIsLoadingReport(false);
      setSyncAttempt(1);
      return;
    }

    let isMounted = true;
    const cleanRma = String(rmaNumber).trim();

    if (report && (
      String(report.rma_number || '').toUpperCase() === cleanRma.toUpperCase() ||
      String(report.id) === cleanRma
    )) {
      setIsLoadingReport(false);
      setReportError(null);
      return;
    }

    const findInReports = (list) => {
      if (!Array.isArray(list) || !cleanRma) return null;
      const target = cleanRma.toUpperCase();
      return list.find(r => (String(r.rma_number || '').toUpperCase() === target && !r.parent_rma_id) || String(r.id) === cleanRma)
        || list.find(r => String(r.rma_number || '').toUpperCase() === target);
    };

    const immediateMatch = findInReports(recentReportsList);
    if (immediateMatch) {
      setReport(immediateMatch);
      setIsLoadingReport(false);
      setReportError(null);
      return;
    }

    setIsLoadingReport(true);
    setReportError(null);
    setSyncAttempt(1);

    (async () => {
      const maxAttempts = 12;
      let foundRecord = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (!isMounted) return;
        setSyncAttempt(attempt);

        const tickMatch = findInReports(recentReportsList);
        if (tickMatch) {
          foundRecord = tickMatch;
          break;
        }

        try {
          let query = supabase.from('rma_reports').select('*');
          if (/^\d+$/.test(cleanRma)) {
            query = query.or(`rma_number.ilike.${cleanRma},id.eq.${cleanRma}`);
          } else {
            query = query.ilike('rma_number', cleanRma);
          }

          const { data, error } = await query;
          if (!error && Array.isArray(data) && data.length > 0) {
            foundRecord = data.find(d => !d.parent_rma_id) || data[0];
            break;
          }
        } catch (e) {
          console.warn(`RMA sync attempt ${attempt} notice:`, e?.message);
        }

        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }

      if (!isMounted) return;

      if (foundRecord) {
        setReport(foundRecord);
        setIsLoadingReport(false);
        setReportError(null);
      } else {
        setIsLoadingReport(false);
        setReportError(`No return report found matching "${cleanRma}". The record may still be syncing to the cloud or the QR code may be invalid.`);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isOpen, rmaNumber, retryTrigger]);

  // 2. Silent background sync when recentReportsList updates
  useEffect(() => {
    if (!isOpen || !rmaNumber || !recentReportsList.length) return;
    const cleanRma = String(rmaNumber).trim().toUpperCase();
    const match = recentReportsList.find(
      r => (String(r.rma_number || '').toUpperCase() === cleanRma && !r.parent_rma_id) ||
        String(r.id) === cleanRma
    ) || recentReportsList.find(
      r => String(r.rma_number || '').toUpperCase() === cleanRma
    );
    if (match) {
      setReport(prev => {
        if (!prev) return match;
        if (!prev.parent_rma_id && match.parent_rma_id) return prev;
        if (prev.rma_type && match.rma_type && prev.rma_type !== match.rma_type) return prev;
        if (
          prev.status !== match.status ||
          prev.disposition !== match.disposition ||
          prev.warehouse_location !== match.warehouse_location ||
          prev.supplier_name !== match.supplier_name ||
          prev.quantity !== match.quantity ||
          prev.total_quantity !== match.total_quantity ||
          JSON.stringify(prev.items) !== JSON.stringify(match.items) ||
          prev.code !== match.code ||
          prev.name !== match.name ||
          prev.notes !== match.notes ||
          prev.updated_at !== match.updated_at ||
          JSON.stringify(prev.ai_document_metadata) !== JSON.stringify(match.ai_document_metadata)
        ) {
          return {
            ...match,
            ...(match.audit_trail === undefined && prev.audit_trail !== undefined ? { audit_trail: prev.audit_trail } : {}),
            ...(match.paperwork_photos === undefined && prev.paperwork_photos !== undefined ? { paperwork_photos: prev.paperwork_photos } : {})
          };
        }
        return prev;
      });
    }
  }, [isOpen, rmaNumber, recentReportsList]);

  // 3. Lazy-load heavy per-row columns (`audit_trail`, `paperwork_photos`) only when this modal opens
  const heavyLoadedIdRef = useRef(null);
  useEffect(() => {
    if (!isOpen || !report?.id) {
      if (!isOpen) heavyLoadedIdRef.current = null;
      return;
    }
    if (report.audit_trail !== undefined && report.paperwork_photos !== undefined) {
      return;
    }
    const targetId = report.id;
    if (String(heavyLoadedIdRef.current) === String(targetId)) {
      return;
    }
    heavyLoadedIdRef.current = targetId;

    let cancelled = false;
    catalogService.getReportHeavyDetails(targetId).then((details) => {
      if (cancelled || !details) return;
      setReport((prev) => {
        if (!prev || String(prev.id) !== String(targetId)) return prev;
        return {
          ...prev,
          audit_trail: details.audit_trail,
          paperwork_photos: details.paperwork_photos
        };
      });
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, report?.id, report?.audit_trail, report?.paperwork_photos]);

  // Extract unique known suppliers for suggestion autocomplete (strictly isolated by Live vs Test mode)
  const knownSuppliers = useMemo(() => {
    const set = new Set();
    const modeIsTest = Boolean(report ? isTestRecord(report) : isTestMode);
    if (!modeIsTest) {
      (savedProductsList || []).forEach(p => {
        const s = (p.supplier_name || p.supplierName || '').trim();
        if (isRealSupplierName(s)) {
          set.add(s);
        }
      });
    }
    (recentReportsList || []).forEach(r => {
      if (Boolean(isTestRecord(r)) !== modeIsTest) return;
      const s = (r.supplier_name || '').trim();
      if (isRealSupplierName(s)) {
        set.add(s);
      }
    });
    (supplierDirectoryService.getCachedDirectory({ isTestMode: modeIsTest }) || []).forEach(c => {
      const s = (c.supplier_name || '').trim();
      if (isRealSupplierName(s)) {
        set.add(s);
      }
    });
    return Array.from(set).sort();
  }, [savedProductsList, recentReportsList, report, isTestMode]);

  // Reset edit mode & Advanced accordions only when opening modal or switching to a different RMA ticket
  useEffect(() => {
    setIsEditingAiDetails(false);
    setIsAdvancedEditOpen(false);
    setIsOverviewDangerOpen(false);
  }, [isOpen, report?.id, report?.rma_number]);

  useEffect(() => {
    if (isEditingAiDetails && editDetailsSectionRef.current) {
      editDetailsSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isEditingAiDetails]);

  // Synchronize AI-extracted or existing paperwork document details whenever report changes (unless actively editing)
  useEffect(() => {
    if (report && !isEditingAiDetailsRef.current) {
      const meta = report.ai_document_metadata || {};
      const pickup = meta.supplier_pickup || {};
      const bc = String(report.barcode || '').trim();
      const skuCode = String(report.code || report.sku || '').trim();
      const matchedCatalogProd = (savedProductsList || []).find((p) =>
        (bc && p.barcode && String(p.barcode).trim() === bc) ||
        (skuCode && (String(p.code || '').trim() === skuCode || String(p.sku || '').trim() === skuCode))
      );
      const resolvedInitSupplier = resolveCanonicalSupplierName(report, { fallback: '' }) || '';
      setIsSupplierOverrideUnlocked(false);
      setShowUnlockSupplierConfirm(false);

      setAdminSiNumber(report.si_number || meta.si_number || '');
      setAdminDrNumber(resolveStrictDrNumber(report, meta));
      setAdminPoNumber(report.po_number || meta.po_number || '');
      setAdminBatchLotNumber(String(report.batch_lot_number || '').trim());
      setAdminWarehouseLocation(String(report.warehouse_location || '').trim());
      setAdminAeName(String(report.ae_name || '').trim());
      setAdminAeEmail(String(report.ae_email || '').trim());
      setAdminStoreBranch(report.store_branch || '');
      setAdminSupplierName(resolvedInitSupplier);
      setAdminReceivingLookup(getReceivingLookupMeta(report));
      setDirSaveFeedback('');
      const modeIsTest = Boolean(isTestRecord(report));
      const followUpMeta = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};
      const dirMatch = resolvedInitSupplier
        ? supplierDirectoryService.findBySupplierName(resolvedInitSupplier, { isTestMode: modeIsTest })
        : null;
      setAdminSupplierEmailTo(followUpMeta.supplier_email_to || pickup.supplier_email_to || dirMatch?.email_to || '');
      setAdminSupplierEmailCc(followUpMeta.supplier_email_cc || pickup.supplier_email_cc || dirMatch?.email_cc || '');
      supplierDirectoryService.loadDirectory({ isTestMode: modeIsTest }).then(() => {
        if (resolvedInitSupplier) {
          const refreshed = supplierDirectoryService.findBySupplierName(resolvedInitSupplier, { isTestMode: modeIsTest });
          if (refreshed) {
            setAdminSupplierEmailTo((prev) => prev.trim() ? prev : (refreshed.email_to || ''));
            setAdminSupplierEmailCc((prev) => prev.trim() ? prev : (refreshed.email_cc || ''));
          }
        }
      }).catch(() => { });
      const rawExpiryVal = report.expiry_date || report.expiration_date;
      setAdminExpiryDate(rawExpiryVal ? String(rawExpiryVal).slice(0, 10) : '');

      // Advanced override hooks (Date Logged anchored to Asia/Manila PHT)
      setAdminRmaNumber(report.rma_number || '');
      const phtCreated = report.created_at ? formatDateTimeYmdHm(report.created_at) : '';
      setAdminCreatedAt(phtCreated ? phtCreated.replace(' ', 'T') : '');
      const isTestFlag = Boolean(report.is_test || meta.is_test || (report.notes && report.notes.includes('[TEST_MODE]')));
      setAdminIsTest(isTestFlag);
      setAdminProductName(report.name || '');
      setAdminBarcode(report.barcode || '');
      setAdminSku(report.code || report.sku || '');
      setAdminQuantity(Number(report.quantity) || 1);
      setAdminUnitName(report.unit_name || 'pc');
      const netP = Number(report.price || 0);
      setAdminPrice(netP);
      setAdminPriceWithVat(Number(report.price_with_vat || report.priceWithVat || (netP > 0 ? Number((netP * 1.12).toFixed(2)) : 0)));
      setAdminPiecesPerCase(report.pieces_per_case || matchedCatalogProd?.pieces_per_case || null);
    }
  }, [
    report?.id,
    report?.rma_number,
    report?.created_at,
    report?.is_test,
    report?.name,
    report?.barcode,
    report?.code,
    report?.sku,
    report?.quantity,
    report?.total_quantity,
    report?.unit_name,
    report?.price,
    report?.price_with_vat,
    report?.si_number,
    report?.dr_number,
    report?.po_number,
    report?.batch_lot_number,
    report?.warehouse_location,
    report?.ae_name,
    report?.ae_email,
    report?.invoice_dr_number,
    report?.store_branch,
    report?.supplier_name,
    report?.expiry_date,
    report?.expiration_date,
    savedProductsList
  ]);

  const handleAutoPopulateEditDetails = (item, { fromBarcode = false } = {}) => {
    if (!item) return;
    if (item.name) setAdminProductName(item.name);
    const candidateBarcode = String(item.barcode || '').trim();
    const canEditBarcodeNow = ['super_admin', 'admin', 'inventory_staff'].includes(verifiedAdmin?.role) ||
      ['super_admin', 'admin', 'inventory_staff'].includes(currentUser?.role);
    if (fromBarcode && canEditBarcodeNow && candidateBarcode) {
      setAdminBarcode(candidateBarcode);
    }
    const candidateSku = String(item.code || item.sku || '').trim();
    const lockedBc = String((fromBarcode && candidateBarcode) || adminBarcode || report?.barcode || '').trim();
    if (
      candidateSku &&
      candidateSku !== lockedBc &&
      !candidateSku.toLowerCase().includes('awaiting') &&
      !candidateSku.toLowerCase().includes('unidentified')
    ) {
      setAdminSku(candidateSku);
    }
    if (report?.rma_type === 'supplier_outbound') {
      const sup = String(item.supplierName || item.supplier_name || item.supplier || '').trim();
      if (sup && !/^(pending assignment|unassigned|warehouse|n\/a)$/i.test(sup)) {
        const prevSupKey = normalizeSupplierGroupKey(adminSupplierName);
        const nextSupKey = normalizeSupplierGroupKey(sup);
        setAdminSupplierName(sup);
        const dirMatch = supplierDirectoryService.findBySupplierName(sup, { isTestMode: Boolean(report && isTestRecord(report)) });
        if (dirMatch) {
          setAdminSupplierEmailTo((prev) => (prevSupKey !== nextSupKey || !prev.trim()) ? (dirMatch.email_to || '') : prev);
          setAdminSupplierEmailCc((prev) => (prevSupKey !== nextSupKey || !prev.trim()) ? (dirMatch.email_cc || '') : prev);
        } else if (prevSupKey !== nextSupKey) {
          setAdminSupplierEmailTo('');
          setAdminSupplierEmailCc('');
        }
      }
    }
    if (item.unitName || item.unit_name) {
      setAdminUnitName(item.unitName || item.unit_name);
    }
    const netP = Number(item.price || 0);
    const vatP = Number(item.priceWithVat || item.price_with_vat || 0);
    if (netP > 0) {
      setAdminPrice(Number(netP.toFixed(2)));
      setAdminPriceWithVat(vatP > 0 ? Number(vatP.toFixed(2)) : Number((netP * 1.12).toFixed(2)));
    } else if (vatP > 0) {
      setAdminPriceWithVat(Number(vatP.toFixed(2)));
      setAdminPrice(Number((vatP / 1.12).toFixed(2)));
    }
    const pcs = Number(item.pieces_per_case || item.piecesPerCase || 0);
    if (pcs > 0) {
      setAdminPiecesPerCase(pcs);
    }
  };

  const handleRequestOtp = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    setAuthError(null);
    setAuthSuccessMsg(null);

    if (!cleanEmail) {
      setAuthError('Please enter your company email address.');
      return;
    }

    if (countdown > 0) return;

    setIsVerifying(true);
    try {
      const employees = await authService.getEmployees();
      const emp = employees.find(em => em.email?.toLowerCase() === cleanEmail);

      if (!emp) {
        throw new Error(`Access Denied: "${cleanEmail}" is not recognized as an authorized company account.`);
      }
      if (emp.is_active === false) {
        throw new Error(`Access Denied: The employee account (${cleanEmail}) is marked as Resigned or Inactive.`);
      }
      if (emp.role !== 'super_admin' && emp.role !== 'admin') {
        throw new Error(`Permission Restricted: Only Admin and Super Admin roles can operate Return Quick Actions.`);
      }

      const res = await authService.requestOtp(cleanEmail);
      setAuthStep('otp');
      setCountdown(60);
      setAuthSuccessMsg(`Verification code sent to ${cleanEmail}. Please enter the 6-digit OTP code below.`);
      if (res?.rateLimited) {
        setAuthError(res.message);
      }
    } catch (err) {
      setAuthError(err.message || 'Failed to dispatch OTP code. Please check your email.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanOtp = otpInput.trim();
    setAuthError(null);

    if (!cleanOtp) {
      setAuthError('Please enter the 6-digit OTP code.');
      return;
    }

    setIsVerifying(true);
    try {
      const res = await authService.verifyOtp(cleanEmail, cleanOtp);
      if (res?.success && res.user) {
        if (res.user.role !== 'admin' && res.user.role !== 'super_admin') {
          throw new Error('Access Denied: Only Admin and Super Admin roles can access Quick Actions.');
        }

        const verified = {
          id: res.user.id,
          name: res.user.name,
          email: res.user.email,
          role: res.user.role,
          department: res.user.department || 'Finance'
        };

        setVerifiedAdmin(verified);
        sessionStorage.setItem(QUICK_AUTH_STORAGE_KEY, JSON.stringify(verified));
        setAuthSuccessMsg(`Welcome, ${verified.name}! Admin Quick Actions unlocked.`);
        if (onAdminVerified) {
          onAdminVerified(verified);
        }
      } else {
        throw new Error('Verification failed. Please check the code.');
      }
    } catch (err) {
      setAuthError(err.message || 'Invalid or expired OTP code.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSwitchAccount = () => {
    setVerifiedAdmin(null);
    sessionStorage.removeItem(QUICK_AUTH_STORAGE_KEY);
    setAuthStep('email');
    setOtpInput('');
    setAuthError(null);
    setAuthSuccessMsg(null);
  };

  const handleSaveAiDetails = async () => {
    if (!report?.id) return;
    setIsSavingAiDetails(true);
    try {
      const isSuperAdminRole = currentUser?.role === 'super_admin' || verifiedAdmin?.role === 'super_admin';
      const isAdminOrSuperRole = isSuperAdminRole || currentUser?.role === 'admin' || verifiedAdmin?.role === 'admin';
      const isSupplierEditStream = report?.rma_type === 'supplier_outbound';
      const cleanSi = adminSiNumber.trim();
      const cleanDr = adminDrNumber.trim();
      const cleanPo = adminPoNumber.trim();
      const primaryDoc = cleanDr || null;
      const cleanStoreBranch = isSupplierEditStream ? null : (adminStoreBranch.trim() || null);
      const cleanSupplier = adminSupplierName.trim();
      const cleanSupplierEmailTo = adminSupplierEmailTo.trim();
      const cleanSupplierEmailCc = adminSupplierEmailCc.trim();
      const cleanExpiry = adminExpiryDate ? adminExpiryDate.slice(0, 10) : null;
      const cleanRmaNum = isSuperAdminRole && adminRmaNumber.trim() ? adminRmaNumber.trim() : report.rma_number;
      const parseCreatedPht = (rawVal) => {
        const s = String(rawVal || '').trim();
        if (!s) return report.created_at;
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
          const withSec = s.length === 16 ? `${s}:00` : s;
          const d = new Date(`${withSec}+08:00`);
          if (!Number.isNaN(d.getTime())) return d.toISOString();
        }
        const fallbackD = new Date(s);
        return Number.isNaN(fallbackD.getTime()) ? report.created_at : fallbackD.toISOString();
      };
      const cleanCreated = isSuperAdminRole && adminCreatedAt ? parseCreatedPht(adminCreatedAt) : report.created_at;
      const parsedNetPrice = parseFloat(adminPrice);
      const safeNetPrice = Number.isFinite(parsedNetPrice) && parsedNetPrice >= 0 ? parsedNetPrice : Number(report.price || 0);
      const parsedVatPrice = parseFloat(adminPriceWithVat);
      const safeVatPrice = Number.isFinite(parsedVatPrice) && parsedVatPrice > 0
        ? parsedVatPrice
        : (safeNetPrice > 0 ? Number((safeNetPrice * 1.12).toFixed(2)) : Number(report.price_with_vat || 0));

      const cleanBatchLot = adminBatchLotNumber.trim() || null;
      const cleanWhLoc = adminWarehouseLocation.trim() || null;
      const cleanAeName = adminAeName.trim() || null;
      const cleanAeEmail = adminAeEmail.trim().toLowerCase() || null;

      const updates = {
        rma_number: cleanRmaNum,
        created_at: cleanCreated,
        store_branch: cleanStoreBranch,
        si_number: cleanSi || null,
        dr_number: cleanDr || null,
        po_number: cleanPo || null,
        batch_lot_number: cleanBatchLot,
        warehouse_location: cleanWhLoc,
        ae_name: cleanAeName,
        ae_email: cleanAeEmail,
        invoice_dr_number: primaryDoc,
        expiry_date: cleanExpiry
      };

      const baseMeta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
        ? { ...report.ai_document_metadata }
        : {};
      baseMeta.dr_number = cleanDr || null;
      baseMeta.invoice_dr_number = cleanDr || null;
      baseMeta.dr_cleared = !cleanDr;
      updates.ai_document_metadata = baseMeta;
      const prevFu = (baseMeta.follow_up && typeof baseMeta.follow_up === 'object') ? baseMeta.follow_up : {};
      const prevPu = (baseMeta.supplier_pickup && typeof baseMeta.supplier_pickup === 'object') ? baseMeta.supplier_pickup : {};

      if (adminProductName.trim()) updates.name = adminProductName.trim();
      if (adminSku.trim()) updates.code = adminSku.trim();
      if (adminUnitName.trim()) updates.unit_name = adminUnitName.trim();
      if (adminPrice !== undefined && adminPrice !== '') {
        updates.price = safeNetPrice;
        updates.price_with_vat = safeVatPrice;
      }
      const prevCanonicalSupplier = resolveCanonicalSupplierName(report, { fallback: '' }) || '';
      let effectiveCleanSupplier = (isSupplierEditStream && isSupplierFieldLocked && prevCanonicalSupplier)
        ? prevCanonicalSupplier
        : cleanSupplier;
      let nextReceivingLookup = adminReceivingLookup ? { ...adminReceivingLookup } : (baseMeta.receiving_lookup ? { ...baseMeta.receiving_lookup } : null);

      // Late SKU assignment fallback: if SKU was added/edited and supplier is still blank/Pending Assignment, query Receiving API
      // Never auto-assign / overwrite supplier on already-processed RMAs.
      if (isSupplierEditStream && !processedSupplierGuard.isProtected && adminSku.trim() && !isRealSupplierName(effectiveCleanSupplier)) {
        try {
          const rcvSel = await receivingLookupService.resolveInitialSupplierForSku(adminSku.trim());
          if (rcvSel?.matched && isRealSupplierName(rcvSel.supplier_name)) {
            effectiveCleanSupplier = rcvSel.supplier_name;
            nextReceivingLookup = rcvSel.receiving_lookup;
            if (!cleanPo && rcvSel.po_number) {
              updates.po_number = rcvSel.po_number;
            }
          }
        } catch { }
      }

      if (isSupplierEditStream) {
        if (effectiveCleanSupplier) {
          updates.supplier_name = effectiveCleanSupplier;
        }
        if (nextReceivingLookup) {
          const matchedEntry = findMatchedReceivingSupplier(nextReceivingLookup.matched_suppliers || [], effectiveCleanSupplier);
          baseMeta.receiving_lookup = {
            ...nextReceivingLookup,
            selected_supplier_name: effectiveCleanSupplier || nextReceivingLookup.selected_supplier_name || null,
            delivered_at: matchedEntry ? (matchedEntry.delivered_at || null) : (normalizeSupplierGroupKey(effectiveCleanSupplier) === normalizeSupplierGroupKey(nextReceivingLookup.selected_supplier_name) ? nextReceivingLookup.delivered_at : null),
            po_number: matchedEntry ? (matchedEntry.po_number || null) : (cleanPo || null),
            reference_number: matchedEntry ? (matchedEntry.reference_number || null) : null,
            sales_invoice_number: matchedEntry ? (matchedEntry.sales_invoice_number || null) : null,
            selection_mode: 'manual'
          };
        }
        const cleanFu = { ...prevFu };
        delete cleanFu.by_supplier;
        delete cleanFu.item_emails;
        baseMeta.follow_up = {
          ...cleanFu,
          ...(effectiveCleanSupplier ? { supplier_name: effectiveCleanSupplier } : {}),
          supplier_email_to: cleanSupplierEmailTo,
          supplier_email_cc: cleanSupplierEmailCc,
          supplier_email_cleared: !cleanSupplierEmailTo
        };
        if (Object.keys(prevPu).length > 0 || cleanSupplierEmailTo || cleanSupplierEmailCc) {
          baseMeta.supplier_pickup = {
            ...prevPu,
            ...(effectiveCleanSupplier ? { supplier_name: effectiveCleanSupplier } : {}),
            supplier_email_to: cleanSupplierEmailTo,
            supplier_email_cc: cleanSupplierEmailCc
          };
        }
        updates.ai_document_metadata = syncSupplierNameAcrossMetadata(baseMeta, effectiveCleanSupplier);

        if (
          processedSupplierGuard.isProtected &&
          isSupplierOverrideUnlocked &&
          effectiveCleanSupplier &&
          normalizeSupplierGroupKey(effectiveCleanSupplier) !== normalizeSupplierGroupKey(prevCanonicalSupplier)
        ) {
          const prevAudit = Array.isArray(report.audit_trail) ? report.audit_trail : [];
          updates.audit_trail = [
            ...prevAudit,
            {
              timestamp: new Date().toISOString(),
              action: 'SUPPLIER_OVERRIDE_ON_PROCESSED_RMA',
              stage: String(report.status || 'PROCESSED').toUpperCase(),
              actor: verifiedAdmin?.name || currentUser?.name || currentUser?.email || 'Admin',
              note: `Unlocked and changed supplier on processed RMA (${processedSupplierGuard.summaryLabel}): "${prevCanonicalSupplier || 'None'}" → "${effectiveCleanSupplier}"`
            }
          ];
        }
      } else {
        // Customer Hub RMAs must have zero supplier linkage
        updates.supplier_name = null;
      }

      if (isAdminOrSuperRole && adminQuantity) {
        const singleQty = Math.max(1, Number(adminQuantity) || 1);
        updates.quantity = singleQty;
        updates.total_quantity = singleQty;
      }

      const canEditBarcodeRole = isAdminOrSuperRole || currentUser?.role === 'inventory_staff' || verifiedAdmin?.role === 'inventory_staff';
      if (canEditBarcodeRole && adminBarcode.trim()) {
        updates.barcode = adminBarcode.trim();
        const currentMetaForBc = (updates.ai_document_metadata && typeof updates.ai_document_metadata === 'object')
          ? { ...updates.ai_document_metadata }
          : { ...baseMeta };
        if (!isUnlabeledBarcode(updates.barcode)) {
          currentMetaForBc.is_unlabeled = false;
          delete currentMetaForBc.provisional_barcode;
          updates.ai_document_metadata = currentMetaForBc;
        }
      }

      if (isSuperAdminRole) {
        const currentMeta = (updates.ai_document_metadata && typeof updates.ai_document_metadata === 'object')
          ? { ...updates.ai_document_metadata }
          : { ...baseMeta };
        let currentNotes = report.notes || '';
        if (adminIsTest === false) {
          delete currentMeta.is_test;
          delete currentMeta.test_mode;
          currentNotes = currentNotes.replace(/\[TEST_MODE\]/gi, '').trim();
          updates.notes = currentNotes;
          updates.ai_document_metadata = currentMeta;
        } else if (adminIsTest === true) {
          currentMeta.is_test = true;
          if (!currentNotes.includes('[TEST_MODE]')) {
            currentNotes = `[TEST_MODE] ${currentNotes}`.trim();
          }
          updates.notes = currentNotes;
          updates.ai_document_metadata = currentMeta;
        }
      }

      const updatePromise = supabase
        .from('rma_reports')
        .update(updates)
        .eq('id', report.id);

      const { error } = await Promise.race([
        updatePromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Supabase update timeout')), 25000))
      ]);

      if (error) {
        console.warn('Initial update failed, falling back to core columns:', error.message);
        const fallback = { ...updates };
        delete fallback.is_test;
        delete fallback.test_mode;
        const colMatch = error.message.match(/Could not find the '([^']+)' column/i) || error.message.match(/column rma_reports\.([a-zA-Z0-9_]+) does not exist/i);
        if (colMatch && colMatch[1]) {
          delete fallback[colMatch[1]];
        }
        if (error.message.includes('si_number')) delete fallback.si_number;
        if (error.message.includes('dr_number')) delete fallback.dr_number;
        if (error.message.includes('po_number')) delete fallback.po_number;
        if (error.message.includes('invoice_dr_number')) delete fallback.invoice_dr_number;
        if (error.message.includes('store_branch')) delete fallback.store_branch;
        if (error.message.includes('batch_lot_number')) delete fallback.batch_lot_number;
        const { error: fbErr } = await Promise.race([
          supabase.from('rma_reports').update(fallback).eq('id', report.id),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Supabase fallback timeout')), 25000))
        ]);
        if (fbErr) throw fbErr;
      }

      const resolvedSupplierDisplay = isSupplierEditStream
        ? (updates.supplier_name || cleanSupplier || report.supplier_name || 'Pending Assignment')
        : null;

      const updatedReport = {
        ...report,
        ...updates,
        store_branch: cleanStoreBranch,
        si_number: cleanSi || null,
        dr_number: cleanDr || null,
        po_number: cleanPo || null,
        invoice_dr_number: primaryDoc,
        supplier_name: resolvedSupplierDisplay,
        supplier: resolvedSupplierDisplay,
        expiry_date: cleanExpiry,
        expiration_date: cleanExpiry,
        ...(adminPiecesPerCase ? { pieces_per_case: adminPiecesPerCase } : {})
      };

      const saveIsTest = Boolean((adminIsTest !== null && adminIsTest !== undefined) ? adminIsTest : isTestRecord(report));
      if (isSupplierEditStream && isRealSupplierName(cleanSupplier) && (cleanSupplierEmailTo || cleanSupplierEmailCc)) {
        supplierDirectoryService.upsertFromSubmission(
          {
            supplier_name: cleanSupplier,
            supplier_email_to: cleanSupplierEmailTo,
            supplier_email_cc: cleanSupplierEmailCc
          },
          { isTestMode: saveIsTest }
        ).catch(() => { });
      }

      setReport(updatedReport);
      setIsEditingAiDetails(false);

      if (typeof onRefresh === 'function') {
        onRefresh(updatedReport);
      }
      if (typeof onReportUpdated === 'function') {
        onReportUpdated(updatedReport);
      }
      try {
        window.dispatchEvent(new CustomEvent('rma-data-changed', {
          detail: { type: 'report-updated', report: updatedReport }
        }));
      } catch { }
    } catch (e) {
      console.error('Failed to update commercial document and AI details:', e);
      emitAppToast('Failed to save updated details: ' + (e?.message || e), 'error');
    } finally {
      setIsSavingAiDetails(false);
    }
  };

  if (!isOpen) return null;

  const isSupplierStream = report?.rma_type === 'supplier_outbound';
  const cleanBarcode = String(report?.barcode || '').trim();
  const matchedProduct = cleanBarcode
    ? savedProductsList.find(p => p.barcode && String(p.barcode).trim() === cleanBarcode)
    : null;

  const existingMemo = report
    ? creditMemosList.find(m => doesCreditMemoLinkReport(m, report))
    : null;

  const isSkuAssigned = hasAssignedSku(report, savedProductsList);

  const itemQty = Number(report?.quantity) || 1;
  const itemUnitPrice = Number(report?.price_with_vat) || Number(report?.price) || Number(matchedProduct?.price_with_vat) || Number(matchedProduct?.price) || 0;
  const totalClaimValue = itemQty * itemUnitPrice;
  const isHighValueClaim = totalClaimValue > 10000;
  const isSuperAdmin = (verifiedAdmin?.role === 'super_admin' || currentUser?.role === 'super_admin');
  const isAdminOrSuper = isSuperAdmin || verifiedAdmin?.role === 'admin' || currentUser?.role === 'admin';
  const canEditBarcode = isAdminOrSuper || verifiedAdmin?.role === 'inventory_staff' || currentUser?.role === 'inventory_staff';
  const isViewerRole = currentUser?.role === 'viewer';
  const canIssueCreditMemo = isAdminOrSuper && (!isHighValueClaim || isSuperAdmin);

  const photoList = getRealPhotos(
    report?.photos ||
    (report?.photo_urls ? (Array.isArray(report.photo_urls) ? report.photo_urls : [report.photo_urls]) : (report?.photo_url ? [report.photo_url] : []))
  );

  const reporterName = report?.reporter_name || report?.reported_by || report?.customer_name || 'Staff / Customer';
  const reporterContact = report?.reporter_contact || report?.reporter_phone || report?.phone || '';

  const paperworkList = report?.paperwork_photos
    ? (Array.isArray(report.paperwork_photos) ? report.paperwork_photos : [report.paperwork_photos])
    : [];
  const aiMetadata = report?.ai_document_metadata || null;
  const outcome = formatFourChoiceOutcome(report);
  const pickupInfo = aiMetadata?.supplier_pickup || null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl sm:max-w-3xl lg:max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[92dvh] sm:max-h-[92vh] flex flex-col">
        {/* Mobile Drag Indicator */}
        <div className="bottom-sheet-handle sm:hidden" />

        {/* Header Bar */}
        <div className="relative shrink-0 bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 px-4 sm:px-6 py-3.5 sm:py-4 text-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="p-2 bg-white/10 rounded-xl backdrop-blur-xs border border-white/20 shrink-0">
                <Sparkles className="w-5 h-5 text-amber-300" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-lg font-black tracking-tight">
                    RMA Details &amp; Quick Actions
                  </h3>
                  <span className="hidden sm:inline-flex text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/20 text-white font-bold shrink-0">
                    {isSupplierStream ? 'Supplier RTV' : 'Customer Hub'}
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-blue-100 font-medium leading-snug">
                  4-Choice Outcome, Split Qty, Documents, Credit Memo &amp; Audit Trail
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer shrink-0"
              title="Close Quick Actions"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-4 flex-1 overflow-y-auto overscroll-contain">

          {/* 1. Loading State */}
          {isLoadingReport && !report && (
            <div className="py-8 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Loading return record... Attempt {syncAttempt} of 12
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Syncing <span className="font-mono font-bold text-blue-600">{rmaNumber}</span>...
              </p>
            </div>
          )}

          {/* 2. Error State */}
          {reportError && !report && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-start gap-3 text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs flex-1">
                <div className="font-bold">Return Record Not Found</div>
                <p className="leading-relaxed">{reportError}</p>
                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReportError(null);
                      setRetryTrigger(prev => prev + 1);
                    }}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    Close Window
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 3. Report Loaded */}
          {report && (
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-4 space-y-3">
              {/* Stream indicator badge (Stream Switcher isolated in Advanced / Danger Zone) */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Workflow Stream:
                </span>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${isSupplierStream
                    ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                    : 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                  }`}>
                  {isSupplierStream ? 'Supplier RTV (Outbound)' : 'Customer Hub (Inbound)'}
                </span>
              </div>

              {typeFeedback && (
                <div className="p-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-xl text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{typeFeedback}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-3">
                <div className="space-y-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Return Authorization
                  </span>
                  <div className="text-lg font-black font-mono text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>{report.rma_number || rmaNumber}</span>
                    {isTestRecord(report) && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase">
                        🧪 Test Mode
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {!isSkuAssigned && onAssignSku && (
                    <button
                      type="button"
                      onClick={() => onAssignSku(report)}
                      className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-2xs cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      <span>Assign SKU</span>
                    </button>
                  )}
                  {onViewReportQR && (
                    <button
                      type="button"
                      onClick={() => onViewReportQR(report)}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                      title="Print Box QR Sticker"
                    >
                      <Printer className="w-3.5 h-3.5 text-blue-600" />
                      <span>Print QR Sticker</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Product Info Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Item Barcode</span>
                  <div className="font-mono font-bold text-slate-900 dark:text-white text-sm flex items-center gap-1.5 flex-wrap">
                    {isMissingBarcodeReport(report) ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 font-bold text-xs border border-amber-300 dark:border-amber-700">
                        🏷️ Missing Barcode
                      </span>
                    ) : (
                      <span>{report.barcode || 'N/A'}</span>
                    )}
                  </div>
                  {(report.code || report.sku || matchedProduct?.code) && (
                    <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                      SKU: {report.code || report.sku || matchedProduct?.code}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Product Name</span>
                  <div className="font-bold text-slate-900 dark:text-white break-words leading-snug" title={report.name || report.product_name}>
                    {report.name || report.product_name || matchedProduct?.name || `Barcode ${report.barcode}`}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    Qty: <strong>{itemQty} {report.unit_name || 'pc'}</strong>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Defect / Reason</span>
                  <span className="inline-block px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold">
                    {report.reason || 'Damaged'}
                  </span>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Reported By</span>
                  <div className="font-bold text-slate-800 dark:text-slate-200">{reporterName}</div>
                  {reporterContact && (
                    <div className="font-mono text-[10px] text-slate-500">{reporterContact}</div>
                  )}
                </div>
              </div>

              {/* (d) Proof Photos + Post-Submission Photo Upload + Google Drive Folder Link */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase text-slate-400">Proof Photos:</span>
                    {photoList.length > 0 ? (
                      photoList.map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onOpenLightbox && onOpenLightbox({
                            images: photoList,
                            initialIndex: idx,
                            url,
                            title: report.name || `Return ${report.rma_number}`,
                            subtitle: `Photo ${idx + 1}/${photoList.length} • RMA #${report.rma_number}`,
                            ...buildPhotoLightboxGps(report)
                          })}
                          className="w-10 h-10 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-600 hover:scale-105 shadow-xs transition-transform cursor-zoom-in inline-block"
                          title="Click to zoom proof photo"
                        >
                          <img
                            src={url}
                            alt={`Proof ${idx + 1}`}
                            onError={(e) => {
                              if (!e.currentTarget.dataset.err) {
                                e.currentTarget.dataset.err = '1';
                                e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.75'%3E%3Crect width='18' height='18' x='3' y='3' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3C/svg%3E";
                              }
                            }}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">No photos attached yet</span>
                    )}

                    {!isViewerRole && (
                      <>
                        <input
                          ref={extraPhotoInputRef}
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleUploadAdditionalPhotos}
                          className="hidden"
                          aria-label="Upload additional evidence photos for this RMA"
                        />
                        <button
                          type="button"
                          onClick={() => extraPhotoInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-800 text-xs font-bold transition-colors cursor-pointer"
                          title="Upload additional evidence photo(s) for this recorded RMA"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>
                            {extraPhotoQueue.hasPending ? `Add Photo (${extraPhotoQueue.pendingCount} uploading)` : 'Add Photo'}
                          </span>
                        </button>
                      </>
                    )}
                  </div>

                  {report?.google_drive_folder_url && (
                    <a
                      href={report.google_drive_folder_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 rounded-xl text-xs font-bold transition-colors cursor-pointer ml-auto"
                      title="Open organized Google Drive folder"
                    >
                      <Folder className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Open RMA Drive Folder</span>
                      <ExternalLink className="w-3 h-3 text-amber-500" />
                    </a>
                  )}
                </div>

                {extraPhotoQueue.items.length > 0 && (
                  <div className="pt-1">
                    <PhotoQueueThumbnails
                      items={extraPhotoQueue.items}
                      onRemove={extraPhotoQueue.removeItem}
                      onRetry={extraPhotoQueue.retryItem}
                      size="sm"
                      testIdPrefix="quick-rma-extra-photo"
                    />
                  </div>
                )}

                {extraPhotoFeedback && (
                  <div className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 ${extraPhotoFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    }`}>
                    {extraPhotoFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{extraPhotoFeedback.text}</span>
                  </div>
                )}
              </div>

              {/* (e) Edit Details & Documents (SI#, DR#, PO#, Supplier, Store Branch, Expiry Date, Batch/Lot#, + Super Admin Silent Restitution) */}
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 border border-violet-200 dark:border-violet-800 flex items-center gap-1">
                      {aiMetadata?.document_type ? (
                        <>
                          <Sparkles className="w-3 h-3 text-violet-600 dark:text-violet-400" />
                          <span>AI Verified {aiMetadata.document_type}</span>
                        </>
                      ) : (
                        <>
                          <FileText className="w-3 h-3 text-violet-600 dark:text-violet-400" />
                          <span>Details &amp; Commercial Documents</span>
                        </>
                      )}
                    </span>
                  </div>

                  {!isEditingAiDetails && !isViewerRole && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingAiDetails(true)}
                        className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit Details &amp; Documents</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-start gap-3 bg-violet-50/50 dark:bg-violet-950/20 p-2.5 rounded-2xl border border-violet-100 dark:border-violet-900/50">
                  {paperworkList.length > 0 && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {paperworkList.map((photoUrl, pIdx) => (
                        <button
                          key={pIdx}
                          type="button"
                          onClick={() => onOpenLightbox && onOpenLightbox({
                            images: paperworkList,
                            initialIndex: pIdx,
                            url: photoUrl,
                            title: aiMetadata?.document_type || 'Paperwork Document',
                            subtitle: `Paperwork ${pIdx + 1}/${paperworkList.length} • DR #${adminDrNumber || report.invoice_dr_number || 'N/A'}`,
                            ...buildPhotoLightboxGps(report)
                          })}
                          className="w-12 h-12 rounded-xl overflow-hidden border border-violet-200 dark:border-violet-800 hover:scale-105 shadow-xs transition-transform cursor-zoom-in shrink-0 relative"
                          title={`Click to view paperwork photo ${pIdx + 1}`}
                        >
                          <img
                            src={photoUrl}
                            alt={`Paperwork ${pIdx + 1}`}
                            onError={(e) => {
                              if (!e.currentTarget.dataset.err) {
                                e.currentTarget.dataset.err = '1';
                                e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.75'%3E%3Crect width='18' height='18' x='3' y='3' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3C/svg%3E";
                              }
                            }}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-0 right-0 px-1 text-[8px] bg-slate-900/80 text-white font-mono">P{pIdx + 1}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex-1 min-w-0 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold ${(adminSiNumber || report.si_number)
                          ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
                        }`}>
                        SI #: {adminSiNumber || report.si_number || 'N/A'}
                      </span>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold ${(adminDrNumber || report.dr_number)
                          ? 'bg-violet-100 dark:bg-violet-950/70 text-violet-800 dark:text-violet-200 border border-violet-200 dark:border-violet-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
                        }`}>
                        DR #: {adminDrNumber || report.dr_number || 'N/A'}
                      </span>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold ${(adminPoNumber || report.po_number)
                          ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
                        }`}>
                        PO #: {adminPoNumber || report.po_number || 'N/A'}
                      </span>
                      {(adminDrNumber || report.dr_number || adminSiNumber || report.si_number || adminPoNumber || report.po_number) && (
                        <button
                          type="button"
                          onClick={() => {
                            const docNum = adminDrNumber || report.dr_number || adminSiNumber || report.si_number || adminPoNumber || report.po_number;
                            copyTextSafe(docNum);
                            setCopyDrSuccess(true);
                            setTimeout(() => setCopyDrSuccess(false), 2000);
                          }}
                          className="px-2 py-0.5 text-[10px] font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                          title="Copy Document # for Credit Memo voucher"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copyDrSuccess ? 'Copied!' : 'Copy Doc#'}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px]">
                      {isSupplierStream && (
                        <div className="flex flex-col gap-1 min-w-0 sm:col-span-2">
                          <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                            <span className="text-slate-400 text-[10px] uppercase font-bold shrink-0">Supplier:</span>
                            <strong
                              data-testid="quick-rma-supplier-display"
                              className={`break-words ${adminSupplierName || report.supplier_name ? 'text-slate-800 dark:text-slate-200' : 'text-amber-600 dark:text-amber-400'}`}
                            >
                              {adminSupplierName || report.supplier_name || 'Pending Assignment'}
                            </strong>
                            {(() => {
                              const rl = adminReceivingLookup || getReceivingLookupMeta(report);
                              const matchedList = Array.isArray(rl?.matched_suppliers) ? rl.matched_suppliers : [];
                              const deliveredYmd = isRealSupplierName(adminSupplierName || report.supplier_name)
                                ? formatReceivingDeliveredDateYmd(rl?.delivered_at)
                                : '';
                              return (
                                <>
                                  {deliveredYmd && (
                                    <span
                                      data-testid="quick-rma-delivered-date"
                                      className="inline-flex items-center px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[10px] font-bold"
                                    >
                                      Delivered: {deliveredYmd}
                                    </span>
                                  )}
                                  {matchedList.length > 1 && (
                                    <span
                                      data-testid="quick-rma-multi-supplier-pill"
                                      className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10px] font-bold"
                                    >
                                      {rl?.selection_mode === 'latest_po_multi'
                                        ? 'Latest PO Delivery'
                                        : rl?.selection_mode === 'latest_multi'
                                          ? 'Latest Delivery'
                                          : rl?.selection_mode === 'random_multi'
                                            ? 'Auto-assigned'
                                            : 'Matched'} (1 of {matchedList.length} receiving suppliers)
                                    </span>
                                  )}
                                  {processedSupplierGuard.isProtected && (
                                    <span
                                      data-testid="quick-rma-header-supplier-lock-pill"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[10px] font-bold"
                                      title={`Supplier is soft-locked because this RMA has: ${processedSupplierGuard.summaryLabel}`}
                                    >
                                      <Lock className="w-2.5 h-2.5 shrink-0" />
                                      Locked ({processedSupplierGuard.summaryLabel})
                                    </span>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                          {(() => {
                            const rl = adminReceivingLookup || getReceivingLookupMeta(report);
                            const matchedList = Array.isArray(rl?.matched_suppliers) ? rl.matched_suppliers : [];
                            if (matchedList.length <= 1 || isEditingAiDetails || processedSupplierGuard.isProtected) return null;
                            const currentSup = adminSupplierName || report.supplier_name || '';
                            const currentMatched = findMatchedReceivingSupplier(matchedList, currentSup);
                            return (
                              <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                                  Switch Receiving Supplier:
                                </label>
                                <select
                                  data-testid="quick-rma-matched-supplier-select"
                                  disabled={isQuickSwitchingSupplier}
                                  value={currentMatched ? currentMatched.supplier_name : ''}
                                  onChange={async (e) => {
                                    const nextSupName = e.target.value;
                                    const chosen = findMatchedReceivingSupplier(matchedList, nextSupName);
                                    if (!chosen || !report?.id) return;
                                    setIsQuickSwitchingSupplier(true);
                                    try {
                                      const modeIsTest = Boolean(isTestRecord(report));
                                      await supplierDirectoryService.loadDirectory({ isTestMode: modeIsTest }).catch(() => { });
                                      const dirMatch = supplierDirectoryService.findBySupplierName(chosen.supplier_name, { isTestMode: modeIsTest });
                                      const prevMeta = (report.ai_document_metadata && typeof report.ai_document_metadata === 'object')
                                        ? { ...report.ai_document_metadata }
                                        : {};
                                      const nextRl = {
                                        ...(rl || {}),
                                        selected_supplier_name: chosen.supplier_name,
                                        delivered_at: chosen.delivered_at || null,
                                        po_number: chosen.po_number || null,
                                        reference_number: chosen.reference_number || null,
                                        sales_invoice_number: chosen.sales_invoice_number || null,
                                        selection_mode: 'manual'
                                      };
                                      const prevFu = (prevMeta.follow_up && typeof prevMeta.follow_up === 'object') ? prevMeta.follow_up : {};
                                      const nextEmailTo = dirMatch?.email_to || '';
                                      const nextEmailCc = dirMatch?.email_cc || '';
                                      const nextMeta = syncSupplierNameAcrossMetadata({
                                        ...prevMeta,
                                        receiving_lookup: nextRl,
                                        follow_up: {
                                          ...prevFu,
                                          supplier_name: chosen.supplier_name,
                                          supplier_email_to: nextEmailTo,
                                          supplier_email_cc: nextEmailCc,
                                          supplier_email_cleared: !nextEmailTo
                                        }
                                      }, chosen.supplier_name);
                                      const nextPo = chosen.po_number || null;
                                      const patchPayload = {
                                        supplier_name: chosen.supplier_name,
                                        po_number: nextPo,
                                        ai_document_metadata: nextMeta
                                      };
                                      const { error: swErr } = await supabase
                                        .from('rma_reports')
                                        .update(patchPayload)
                                        .eq('id', report.id);
                                      if (swErr) throw swErr;

                                      if (!dirMatch) {
                                        supplierDirectoryService.ensureSupplierEntry(chosen.supplier_name, {
                                          isTestMode: modeIsTest,
                                          notes: 'Auto-discovered from Warehouse Receiving System'
                                        }).catch(() => { });
                                      }

                                      const updatedRep = {
                                        ...report,
                                        ...patchPayload,
                                        supplier: chosen.supplier_name
                                      };
                                      setAdminSupplierName(chosen.supplier_name);
                                      setAdminPoNumber(nextPo || '');
                                      setAdminReceivingLookup(nextRl);
                                      setAdminSupplierEmailTo(nextEmailTo);
                                      setAdminSupplierEmailCc(nextEmailCc);
                                      setReport(updatedRep);
                                      if (typeof onRefresh === 'function') onRefresh(updatedRep);
                                      if (typeof onReportUpdated === 'function') onReportUpdated(updatedRep);
                                      try {
                                        window.dispatchEvent(new CustomEvent('rma-data-changed', {
                                          detail: { type: 'report-updated', report: updatedRep }
                                        }));
                                      } catch { }
                                    } catch (swCatch) {
                                      console.error('Failed to switch receiving supplier:', swCatch);
                                      emitAppToast('Failed to switch supplier: ' + (swCatch?.message || swCatch), 'error');
                                    } finally {
                                      setIsQuickSwitchingSupplier(false);
                                    }
                                  }}
                                  className="min-w-[220px] max-w-full px-2 py-1 bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 rounded-lg text-[11px] font-bold text-slate-800 dark:text-slate-100"
                                >
                                  {!currentMatched && (
                                    <option value="">Other: {currentSup || 'Custom Supplier'}</option>
                                  )}
                                  {matchedList.map((ms) => {
                                    const dt = formatReceivingDeliveredDateYmd(ms.delivered_at);
                                    const poTag = ms.po_number ? ` • PO: ${ms.po_number}` : '';
                                    return (
                                      <option key={ms.supplier_name} value={ms.supplier_name}>
                                        {ms.supplier_name}{dt ? ` — Delivered ${dt}` : ''}{poTag}
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>
                            );
                          })()}
                          {(() => {
                            const rl = adminReceivingLookup || getReceivingLookupMeta(report);
                            const skuForLookup = String(adminSku || report?.code || report?.sku || rl?.matched_sku || '').trim();
                            const refNum = rl?.reference_number || '';
                            const siNum = rl?.sales_invoice_number || '';
                            const poNum = rl?.po_number || '';
                            const matchedEntry = findMatchedReceivingSupplier(rl?.matched_suppliers || [], adminSupplierName || report?.supplier_name);
                            const deliveryCount = matchedEntry?.delivery_count || (rl?.delivered_at ? 1 : 0);
                            if (!rl && !skuForLookup) return null;
                            return (
                              <div
                                data-testid="quick-rma-receiving-details-card"
                                className="mt-1.5 p-2 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/80 flex flex-wrap items-center justify-between gap-2 text-[10.5px]"
                              >
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-200 font-mono">
                                  <span className="font-sans font-black text-teal-800 dark:text-teal-300 uppercase text-[10px]">
                                    Warehouse Receiving:
                                  </span>
                                  {refNum ? (
                                    <span>Ref: <strong>{refNum}</strong></span>
                                  ) : (
                                    <span className="font-sans text-slate-500 dark:text-slate-400">Not matched yet</span>
                                  )}
                                  {poNum && <span>PO: <strong>{poNum}</strong></span>}
                                  {siNum && <span>SI: <strong>{siNum}</strong></span>}
                                  {deliveryCount > 0 && (
                                    <span className="font-sans text-teal-700 dark:text-teal-300 font-bold">
                                      ({deliveryCount} {deliveryCount === 1 ? 'delivery' : 'deliveries'})
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {refNum && (
                                    <button
                                      type="button"
                                      data-testid="quick-rma-inspect-slip-btn"
                                      onClick={() => setReceivingInspectorState({ open: true, mode: 'reference', query: refNum })}
                                      className="px-2 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-[10px] cursor-pointer"
                                    >
                                      Inspect Slip
                                    </button>
                                  )}
                                  {skuForLookup && (
                                    <button
                                      type="button"
                                      data-testid="quick-rma-inspect-sku-history-btn"
                                      onClick={() => setReceivingInspectorState({ open: true, mode: 'sku', query: skuForLookup })}
                                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-200 border border-teal-300 dark:border-teal-700 font-bold text-[10px] cursor-pointer"
                                    >
                                      View Receiving History
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      {report.rma_type !== 'supplier_outbound' && (adminStoreBranch || (report.store_branch && report.store_branch !== 'Direct Return')) && (
                        <div className="flex items-start gap-1.5 min-w-0">
                          <span className="text-slate-400 text-[10px] uppercase font-bold shrink-0">Store Branch:</span>
                          <strong className="text-slate-800 dark:text-slate-200 break-words">{adminStoreBranch || report.store_branch}</strong>
                        </div>
                      )}
                      {report.batch_lot_number && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400 text-[10px] uppercase font-bold">Batch / Lot #:</span>
                          <strong className="font-mono text-amber-700 dark:text-amber-300 font-bold">{report.batch_lot_number}</strong>
                        </div>
                      )}
                      {(adminExpiryDate || report.expiry_date || report.expiration_date) && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400 text-[10px] uppercase font-bold">Expiry Date:</span>
                          <strong className="text-rose-600 dark:text-rose-400 font-bold">{formatDateYmd(adminExpiryDate || report.expiry_date || report.expiration_date) || adminExpiryDate || report.expiry_date || report.expiration_date}</strong>
                        </div>
                      )}
                      {(() => {
                        const mapUrl = getGpsMapUrl(report);
                        const gpsAddr = getGpsAddressDisplay(report);
                        if (!mapUrl && !gpsAddr) return null;
                        return (
                          <div className="flex items-center gap-1.5 sm:col-span-2">
                            <span className="text-slate-400 text-[10px] uppercase font-bold">GPS Location:</span>
                            {mapUrl ? (
                              <a
                                href={mapUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-bold truncate"
                                title={gpsAddr || 'Open in Google Maps'}
                              >
                                <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                                <span className="truncate">{gpsAddr || 'Open Google Maps'}</span>
                              </a>
                            ) : (
                              <strong className="text-slate-700 dark:text-slate-200 truncate">{gpsAddr}</strong>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* Edit RMA Details Panel */}
                {isEditingAiDetails && (
                  <div ref={editDetailsSectionRef} className="p-3.5 sm:p-4 bg-white dark:bg-slate-800 border-2 border-blue-400 dark:border-blue-600 rounded-2xl space-y-4 animate-in fade-in shadow-md">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                      <div className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                        <Edit3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        <span>Edit RMA Details</span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {isSupplierStream ? 'Supplier RTV Stream' : 'Customer Hub Stream'}
                      </span>
                    </div>

                    <datalist id="admin-supplier-suggestions">
                      {knownSuppliers.map(s => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>

                    {/* Single-Item Product & Catalog Specifications */}
                    <div className="space-y-2.5 p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Product &amp; Catalog Specifications
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Item Name / Product Description</label>
                        <ProductAutoSuggest
                          mode="name"
                          value={adminProductName}
                          onChange={(val) => setAdminProductName(val)}
                          onSelectProduct={handleAutoPopulateEditDetails}
                          placeholder="Type product name to search catalog..."
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Barcode</label>
                          <ProductAutoSuggest
                            mode="barcode"
                            dataTestId="quick-rma-barcode-input"
                            value={adminBarcode}
                            readOnly={!canEditBarcode}
                            disabled={!canEditBarcode}
                            onChange={(val) => canEditBarcode && setAdminBarcode(val)}
                            onSelectProduct={(item) => handleAutoPopulateEditDetails(item, { fromBarcode: true })}
                            placeholder="Type barcode to match SKU..."
                            className={`w-full px-2.5 py-1.5 border rounded-xl text-xs font-mono font-bold ${canEditBarcode
                                ? 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-600'
                                : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                              }`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Assigned SKU / Item Code</label>
                          <ProductAutoSuggest
                            mode="code"
                            value={adminSku}
                            onChange={(val) => setAdminSku(val)}
                            onSelectProduct={handleAutoPopulateEditDetails}
                            placeholder="Type SKU / code..."
                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                            Quantity &amp; Unit
                          </label>
                          <div className="flex gap-1">
                            <input
                              type="number"
                              min="1"
                              aria-label="Ticket total quantity"
                              value={adminQuantity}
                              readOnly={!isAdminOrSuper}
                              disabled={!isAdminOrSuper}
                              onChange={(e) => {
                                if (isAdminOrSuper) {
                                  setAdminQuantity(e.target.value);
                                }
                              }}
                              className={`w-20 px-2 py-1.5 border rounded-xl text-xs font-bold text-center ${isAdminOrSuper
                                  ? 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                                  : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 cursor-not-allowed'
                                }`}
                            />
                            <input
                              type="text"
                              value={adminUnitName}
                              onChange={(e) => setAdminUnitName(e.target.value)}
                              placeholder="pc, case"
                              className="w-full min-w-0 px-2 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <VatPriceInput
                            price={adminPrice}
                            priceWithVat={adminPriceWithVat}
                            onChange={({ price: nextNonVat, priceWithVat: nextWithVat }) => {
                              setAdminPrice(nextNonVat);
                              setAdminPriceWithVat(nextWithVat);
                            }}
                            defaultMode="non_vat"
                            label="Unit Price (PHP)"
                            quantityPcs={Number(adminQuantity) || 0}
                            compact
                            testIdPrefix="quick-rma-vat-price"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Commercial Documents: SI, DR, PO & Batch / Lot */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Commercial Invoices &amp; Delivery Receipts
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 block mb-0.5">Sales Invoice (SI) #</label>
                          <input
                            type="text"
                            value={adminSiNumber}
                            onChange={(e) => setAdminSiNumber(e.target.value)}
                            placeholder="e.g. SI-2026-8819"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-violet-700 dark:text-violet-300 block mb-0.5">Delivery Receipt (DR) #</label>
                          <input
                            type="text"
                            value={adminDrNumber}
                            onChange={(e) => setAdminDrNumber(e.target.value)}
                            placeholder="e.g. DR-44120"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-violet-200 dark:border-violet-800 rounded-xl text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-amber-700 dark:text-amber-300 block mb-0.5">Purchase Order (PO) #</label>
                          <input
                            type="text"
                            value={adminPoNumber}
                            onChange={(e) => setAdminPoNumber(e.target.value)}
                            placeholder="e.g. PO-99120"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-0.5">Batch / Lot #</label>
                          <input
                            type="text"
                            value={adminBatchLotNumber}
                            onChange={(e) => setAdminBatchLotNumber(e.target.value)}
                            placeholder="e.g. LOT-B42"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono font-bold"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Customer Hub Store / Branch (Customer Inbound only) */}
                    {!isSupplierStream && (
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">Store / Customer Branch</label>
                        <input
                          type="text"
                          aria-label="Store or customer branch"
                          value={adminStoreBranch}
                          onChange={(e) => setAdminStoreBranch(e.target.value)}
                          placeholder="e.g. Store branch or outlet (Optional)"
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold"
                        />
                      </div>
                    )}

                    {/* Supplier (Supplier RTV only), Warehouse Location, AE & Product Expiry Information */}
                    <div className="space-y-2">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {isSupplierStream ? 'Supplier, Logistics & Product Expiry Information' : 'Logistics & Product Expiry Information'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {isSupplierStream && (
                          <div className="space-y-1.5">
                            {processedSupplierGuard.isProtected && (
                              <div
                                data-testid="quick-rma-supplier-lock-badge"
                                className="p-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/40 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-800 dark:text-amber-200">
                                    <Lock className="w-3 h-3 shrink-0" />
                                    {isSupplierOverrideUnlocked
                                      ? `Supplier Unlocked (${processedSupplierGuard.summaryLabel})`
                                      : `Locked — ${processedSupplierGuard.summaryLabel}`}
                                  </span>
                                  {isSupplierFieldLocked && !showUnlockSupplierConfirm && (
                                    <button
                                      type="button"
                                      data-testid="quick-rma-unlock-supplier-btn"
                                      onClick={() => setShowUnlockSupplierConfirm(true)}
                                      className="px-2 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Unlock to Edit Supplier
                                    </button>
                                  )}
                                </div>
                                {isSupplierFieldLocked && showUnlockSupplierConfirm && (
                                  <div
                                    data-testid="quick-rma-unlock-supplier-warning"
                                    className="p-2 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-700 space-y-1.5"
                                  >
                                    <p className="text-[10px] font-semibold text-red-800 dark:text-red-200 leading-snug flex items-start gap-1.5">
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                                      <span>
                                        This RMA already has a processed document (<strong>{processedSupplierGuard.summaryLabel}</strong>). Changing the supplier can cause a mismatch with already-issued Debit Claim / Replacement / Credit Memo PDFs and Supplier Reports.
                                      </span>
                                    </p>
                                    <div className="flex items-center gap-2 justify-end">
                                      <button
                                        type="button"
                                        onClick={() => setShowUnlockSupplierConfirm(false)}
                                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="quick-rma-confirm-unlock-supplier-btn"
                                        onClick={() => {
                                          setIsSupplierOverrideUnlocked(true);
                                          setShowUnlockSupplierConfirm(false);
                                        }}
                                        className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold cursor-pointer"
                                      >
                                        Yes, Unlock Supplier Field
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                            {Array.isArray(adminReceivingLookup?.matched_suppliers) && adminReceivingLookup.matched_suppliers.length > 0 && (
                              <div>
                                <label className="text-[10px] font-bold text-sky-700 dark:text-sky-300 block mb-0.5">
                                  Matched Receiving Suppliers ({adminReceivingLookup.matched_suppliers.length})
                                </label>
                                <select
                                  data-testid="edit-rma-matched-supplier-select"
                                  disabled={isSupplierFieldLocked}
                                  value={findMatchedReceivingSupplier(adminReceivingLookup.matched_suppliers, adminSupplierName)?.supplier_name || ''}
                                  onChange={(e) => {
                                    if (isSupplierFieldLocked) return;
                                    const chosen = findMatchedReceivingSupplier(adminReceivingLookup.matched_suppliers, e.target.value);
                                    if (!chosen) return;
                                    setAdminSupplierName(chosen.supplier_name);
                                    setAdminPoNumber(chosen.po_number || '');
                                    setAdminReceivingLookup((prev) => ({
                                      ...(prev || {}),
                                      selected_supplier_name: chosen.supplier_name,
                                      delivered_at: chosen.delivered_at || null,
                                      po_number: chosen.po_number || null,
                                      reference_number: chosen.reference_number || null,
                                      sales_invoice_number: chosen.sales_invoice_number || null,
                                      selection_mode: 'manual'
                                    }));
                                    const dirMatch = supplierDirectoryService.findBySupplierName(chosen.supplier_name, { isTestMode: Boolean(report && isTestRecord(report)) });
                                    setAdminSupplierEmailTo(dirMatch?.email_to || '');
                                    setAdminSupplierEmailCc(dirMatch?.email_cc || '');
                                  }}
                                  className={`w-full px-2.5 py-1.5 border rounded-xl text-xs font-bold ${isSupplierFieldLocked ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500 cursor-not-allowed' : 'bg-sky-50/70 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-slate-800 dark:text-slate-100'}`}
                                >
                                  <option value="">-- Pick matched supplier or type below --</option>
                                  {adminReceivingLookup.matched_suppliers.map((ms) => {
                                    const dt = formatReceivingDeliveredDateYmd(ms.delivered_at);
                                    const poTag = ms.po_number ? ` (PO: ${ms.po_number})` : '';
                                    return (
                                      <option key={ms.supplier_name} value={ms.supplier_name}>
                                        {ms.supplier_name}{dt ? ` — Delivered ${dt}` : ''}{poTag}
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>
                            )}
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-0.5">
                                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">Supplier Name</label>
                                {isRealSupplierName(adminSupplierName) && !supplierDirectoryService.findBySupplierName(adminSupplierName, { isTestMode: Boolean(report && isTestRecord(report)) }) && (
                                  <button
                                    type="button"
                                    data-testid="quick-rma-save-supplier-dir-btn"
                                    onClick={async () => {
                                      try {
                                        const modeIsTest = Boolean(report && isTestRecord(report));
                                        await supplierDirectoryService.upsertContact(
                                          {
                                            supplier_name: adminSupplierName.trim(),
                                            email_to: adminSupplierEmailTo.trim(),
                                            email_cc: adminSupplierEmailCc.trim()
                                          },
                                          { explicitEdit: false, isTestMode: modeIsTest }
                                        );
                                        setDirSaveFeedback(`Saved "${adminSupplierName.trim()}" to ${modeIsTest ? 'Test' : 'Live'} Supplier Directory.`);
                                      } catch (err) {
                                        setDirSaveFeedback(err?.message || 'Could not save to directory.');
                                      }
                                    }}
                                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                  >
                                    + Save to Supplier Directory
                                  </button>
                                )}
                              </div>
                              <input
                                type="text"
                                data-testid="edit-rma-supplier-name-input"
                                list="admin-supplier-suggestions"
                                value={adminSupplierName}
                                disabled={isSupplierFieldLocked}
                                readOnly={isSupplierFieldLocked}
                                onChange={(e) => {
                                  if (isSupplierFieldLocked) return;
                                  const nextVal = e.target.value;
                                  const prevKey = normalizeSupplierGroupKey(adminSupplierName);
                                  const nextKey = normalizeSupplierGroupKey(nextVal);
                                  setAdminSupplierName(nextVal);
                                  setDirSaveFeedback('');
                                  const matchedRcv = findMatchedReceivingSupplier(adminReceivingLookup?.matched_suppliers || [], nextVal);
                                  if (matchedRcv) {
                                    setAdminPoNumber(matchedRcv.po_number || '');
                                    setAdminReceivingLookup((prev) => ({
                                      ...(prev || {}),
                                      selected_supplier_name: matchedRcv.supplier_name,
                                      delivered_at: matchedRcv.delivered_at || null,
                                      po_number: matchedRcv.po_number || null,
                                      reference_number: matchedRcv.reference_number || null,
                                      sales_invoice_number: matchedRcv.sales_invoice_number || null,
                                      selection_mode: 'manual'
                                    }));
                                  }
                                  const dirMatch = supplierDirectoryService.findBySupplierName(nextVal, { isTestMode: Boolean(report && isTestRecord(report)) });
                                  if (dirMatch) {
                                    if (prevKey !== nextKey || !adminSupplierEmailTo.trim()) {
                                      setAdminSupplierEmailTo(dirMatch.email_to || '');
                                      setAdminSupplierEmailCc(dirMatch.email_cc || '');
                                    }
                                  } else if (prevKey !== nextKey) {
                                    setAdminSupplierEmailTo('');
                                    setAdminSupplierEmailCc('');
                                  }
                                }}
                                placeholder="e.g. Suy Sing Commercial Corp"
                                className={`w-full px-2.5 py-1.5 border rounded-xl text-xs font-bold ${isSupplierFieldLocked ? 'bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed' : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700'}`}
                              />
                              {dirSaveFeedback && (
                                <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">{dirSaveFeedback}</p>
                              )}
                            </div>
                          </div>
                        )}
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Product Expiry Date</label>
                          <input
                            type="date"
                            value={adminExpiryDate}
                            onChange={(e) => setAdminExpiryDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        {isSupplierStream && (
                          <>
                            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              <EmailChipInput
                                label="Supplier Email (To)"
                                value={adminSupplierEmailTo}
                                onChange={setAdminSupplierEmailTo}
                                placeholder="claims@supplier.com"
                                emptyText="Auto-fills from Supplier Directory or add manually."
                                accent="indigo"
                                testId="quick-modal-supplier-email-to"
                              />
                              <EmailChipInput
                                label="Supplier Email (CC)"
                                value={adminSupplierEmailCc}
                                onChange={setAdminSupplierEmailCc}
                                placeholder="coordinator@supplier.com"
                                emptyText="No CC recipients."
                                accent="slate"
                                testId="quick-modal-supplier-email-cc"
                              />
                            </div>
                          </>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Warehouse Location</label>
                          <input
                            type="text"
                            value={adminWarehouseLocation}
                            onChange={(e) => setAdminWarehouseLocation(e.target.value)}
                            placeholder="e.g. Rack B2 / Receiving"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Account Executive (AE)</label>
                          <input
                            type="text"
                            value={adminAeName}
                            onChange={(e) => setAdminAeName(e.target.value)}
                            placeholder="Optional AE Name"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">AE Email</label>
                          <input
                            type="email"
                            value={adminAeEmail}
                            onChange={(e) => setAdminAeEmail(e.target.value)}
                            placeholder="Optional AE Email"
                            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Collapsed Advanced / Danger Zone Accordion */}
                    {isSuperAdmin && (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setIsAdvancedEditOpen((v) => !v)}
                          aria-expanded={isAdvancedEditOpen}
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900/80 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center justify-between flex-wrap gap-2 text-xs font-black text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                        >
                          <span className="flex items-center gap-1.5 shrink-0">
                            <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>Advanced / Danger Zone</span>
                          </span>
                          <span className="flex items-center gap-2 text-[10px] font-bold text-slate-500 min-w-0">
                            <span className="truncate max-w-[200px] sm:max-w-none">{adminIsTest ? 'Test Sandbox' : 'Live Production'} • {adminRmaNumber || report?.rma_number}</span>
                            {isAdvancedEditOpen ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                          </span>
                        </button>
                        {isAdvancedEditOpen && (
                          <div className="p-3 bg-white dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-700 space-y-3">
                            <div className="space-y-1.5">
                              <label className="text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
                                Record Environment &amp; Destination Hub
                              </label>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setAdminIsTest(true)}
                                  className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${adminIsTest
                                      ? 'bg-amber-600 text-white shadow-sm'
                                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                    }`}
                                >
                                  <span>🧪 Test Mode Sandbox</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAdminIsTest(false)}
                                  className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${!adminIsTest
                                      ? 'bg-emerald-600 text-white shadow-sm'
                                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                    }`}
                                >
                                  <span>🟢 Live Production Hub</span>
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl">
                              <div>
                                <div className="flex items-center justify-between mb-0.5">
                                  <label className="text-[10px] font-black uppercase text-blue-900 dark:text-blue-300">
                                    RMA Identifier (Ticket ID)
                                  </label>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const nextId = await catalogService.generateAtomicRMANumber(null, adminIsTest);
                                      setAdminRmaNumber(nextId);
                                    }}
                                    className="text-[9px] font-bold text-blue-700 dark:text-blue-300 hover:underline flex items-center gap-0.5 cursor-pointer"
                                  >
                                    ⚡ Generate {adminIsTest ? 'Test' : 'Live'} ID
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  value={adminRmaNumber}
                                  onChange={(e) => setAdminRmaNumber(e.target.value)}
                                  placeholder="e.g. RMA-2026-0099-6KKW"
                                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-xl text-xs font-mono font-black text-blue-700 dark:text-blue-300 shadow-2xs"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-black uppercase text-blue-900 dark:text-blue-300 block mb-0.5">
                                  Date Logged (PHT)
                                </label>
                                <input
                                  type="datetime-local"
                                  value={adminCreatedAt}
                                  onChange={(e) => setAdminCreatedAt(e.target.value)}
                                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. Access Control Gate (or Read-Only Viewer Summary) */}
          {report && isViewerRole && (
            <div className="space-y-3">
              <div className="p-3 bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-2xl flex items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>👁️ Viewer Mode (Read-Only) — Actions, edits, and overrides are disabled for your role.</span>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${outcome.badgeColor}`}>
                  {outcome.label}
                </span>
              </div>
              {isSupplierStream ? (
                <FollowUpTimelineCard
                  report={report}
                  catalogProducts={savedProductsList}
                  compact={true}
                  onResetTimeline={null}
                />
              ) : (
                (() => {
                  const custStage = getCustomerRmaStage(report, outcome);
                  const stepIdx = custStage === 'resolved' ? 4 : custStage === 'complete_received' ? 3 : custStage === 'in_transit_or_incomplete' ? 2 : 1;
                  const steps = ['1. Pending Intake', '2. Pickup Dispatched', '3. Warehouse Received', '4. Resolved'];
                  return (
                    <div data-testid="customer-hub-lifecycle-strip" className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-2 text-xs">
                      <div className="font-black uppercase tracking-wider text-[10.5px] text-blue-900 dark:text-blue-200">
                        Customer Return Lifecycle Progress
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {steps.map((label, idx) => {
                          const done = idx + 1 <= stepIdx;
                          return (
                            <div
                              key={label}
                              className={`px-2 py-1.5 rounded-xl border text-[10.5px] font-bold text-center ${done
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                                }`}
                            >
                              {label}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              )}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <RMATimelineAudit report={report} creditMemosList={creditMemosList} />
              </div>
            </div>
          )}

          {report && !verifiedAdmin && !isViewerRole && (
            <div className="p-4 sm:p-5 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-slate-800 dark:to-slate-800/90 border-2 border-amber-300 dark:border-amber-700 rounded-3xl shadow-sm space-y-3.5">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-amber-500 text-white rounded-2xl shadow-xs shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>Admin Verification Required</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold">
                      Protected Gate
                    </span>
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Only authorized Admin &amp; Super Admin staff can operate Return Quick Actions.
                  </p>
                </div>
              </div>

              {authError && (
                <div className="p-3 bg-rose-100 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-800 rounded-xl text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              {authSuccessMsg && (
                <div className="p-3 bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-800 rounded-xl text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{authSuccessMsg}</span>
                </div>
              )}

              {authStep === 'email' ? (
                <form onSubmit={handleRequestOtp} className="space-y-2.5">
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="Enter company email (e.g. finance2@keysysincorporated.com)"
                      className="w-full pl-10 pr-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-600 transition-all"
                      required
                      autoFocus
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isVerifying || countdown > 0}
                    className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isVerifying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    <span>{isVerifying ? 'Sending Security OTP...' : 'Send 6-Digit OTP to Email'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <div className="p-3 bg-white/70 dark:bg-slate-900/70 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-center justify-between text-xs">
                    <div className="truncate font-mono text-slate-700 dark:text-slate-300">
                      Code sent to: <strong>{emailInput}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAuthStep('email')}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-bold shrink-0 ml-2 cursor-pointer flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3 h-3" />
                      <span>Change</span>
                    </button>
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter 6-Digit OTP (e.g. 123456)"
                      className="w-full pl-10 pr-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-center font-mono tracking-widest text-sm font-black text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 transition-all"
                      required
                      autoFocus
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={isVerifying || otpInput.trim().length < 6}
                      className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isVerifying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      <span>{isVerifying ? 'Verifying OTP...' : 'Verify & Unlock'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={countdown > 0 || isVerifying}
                      onClick={handleRequestOtp}
                      className="px-3 py-2.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {countdown > 0 ? `Resend (${countdown}s)` : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 5. Authenticated Admin Actions (hidden in focused Edit RMA Details mode) */}
          {!isEditingAiDetails && report && verifiedAdmin && (
            <div className="space-y-3">
              {/* Verified Admin Strip */}
              <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap text-emerald-800 dark:text-emerald-300 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-bold break-words">
                    Authenticated: {String(verifiedAdmin.name || '').replace(/\s*\((?:Super\s*)?Admin\)\s*$/i, '').trim() || verifiedAdmin.name}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/70 border border-emerald-300 dark:border-emerald-700 text-[10px] font-black whitespace-nowrap">
                    {verifiedAdmin.role === 'super_admin' ? '👑 Super Admin' : verifiedAdmin.isGateAuthorized ? '📦 Authorized Staff' : '🛡️ Admin'}
                  </span>
                </div>
                {!verifiedAdmin.isGateAuthorized && (
                  <button
                    type="button"
                    onClick={handleSwitchAccount}
                    className="text-[10px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 underline font-medium cursor-pointer"
                  >
                    Switch
                  </button>
                )}
              </div>

              {/* (b) Prominent Resolution & Handover Outcome Banner */}
              <div className="p-4 bg-gradient-to-br from-amber-50 to-orange-50/70 dark:from-amber-950/40 dark:to-slate-900 border-2 border-amber-300 dark:border-amber-700 rounded-2xl space-y-3 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-600" />
                      <span>
                        {isSupplierStream
                          ? 'Current 4-Choice Outcome & Pickup Status'
                          : 'Customer Return Resolution & Handover Status'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-3 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 shadow-2xs ${outcome.badgeColor}`}>
                        <span>{outcome.label}</span>
                      </span>
                      {outcome.choiceKey === 'scrap' && (
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${getItemNeedsReorder(report)
                            ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700'
                            : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}>
                          {getItemNeedsReorder(report) ? 'Re-Order: YES' : 'Re-Order: NO'}
                        </span>
                      )}
                      {outcome.claimNumber && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-mono text-[10px] font-black">
                          {isSupplierStream ? `Claim: ${outcome.claimNumber}` : `Ref: ${outcome.claimNumber}`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {(() => {
                  const custPickupInfo = aiMetadata?.customer_pickup || {};
                  const partyLabelValue = isSupplierStream
                    ? pickupInfo?.supplier_name
                    : (custPickupInfo.destination_name || pickupInfo?.customer_name || report?.store_branch || '');
                  const driverVal = pickupInfo?.driver_name || custPickupInfo.driver_name || '';
                  const plateVal = pickupInfo?.truck_plate || custPickupInfo.truck_plate || '';
                  const toEmailVal = isSupplierStream
                    ? (pickupInfo?.supplier_email_to || '')
                    : (pickupInfo?.customer_email_to || custPickupInfo.customer_email_to || '');
                  const ccEmailVal = isSupplierStream
                    ? (pickupInfo?.supplier_email_cc || '')
                    : (pickupInfo?.customer_email_cc || custPickupInfo.customer_email_cc || '');
                  if (!partyLabelValue && !driverVal && !plateVal && !toEmailVal && !ccEmailVal) return null;
                  return (
                    <div className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-slate-700 dark:text-slate-300 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {partyLabelValue && (
                        <div>
                          <span className="text-slate-400">{isSupplierStream ? 'Supplier:' : 'Customer / Branch:'}</span>{' '}
                          <strong>{partyLabelValue}</strong>
                        </div>
                      )}
                      {driverVal && (
                        <div>
                          <span className="text-slate-400">{isSupplierStream ? 'Driver:' : 'Driver / Rep:'}</span>{' '}
                          <strong>{driverVal}</strong> {plateVal ? `(${plateVal})` : ''}
                        </div>
                      )}
                      {toEmailVal && (
                        <div className="sm:col-span-2 truncate"><span className="text-slate-400">To:</span> <span className="font-mono">{toEmailVal}</span></div>
                      )}
                      {ccEmailVal && (
                        <div className="sm:col-span-2 truncate"><span className="text-slate-400">CC:</span> <span className="font-mono">{ccEmailVal}</span></div>
                      )}
                    </div>
                  );
                })()}

                {(() => {
                  const custStage = !isSupplierStream ? getCustomerRmaStage(report, outcome) : null;
                  const canResolveCustomer = isSupplierStream || custStage === 'complete_received' || custStage === 'resolved';
                  return (
                    <div className="space-y-2">
                      {!canResolveCustomer && (
                        <div className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] font-semibold text-blue-900 dark:text-blue-200">
                          Complete <strong>Dispatch Pickup</strong> and <strong>Warehouse Arrival</strong> from the Customer Hub queue before issuing Credit Memo / Replacement or closing this ticket.
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {onOpenSimpleSupplierWizard && canResolveCustomer && (
                          <button
                            type="button"
                            onClick={() => onOpenSimpleSupplierWizard(report)}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            <span>
                              {isSupplierStream
                                ? 'Open 4-Choice / Pickup Window'
                                : (outcome.hasDecision ? 'Edit Resolution' : 'Process Resolution')}
                            </span>
                          </button>
                        )}

                        {outcome.formType && onOpenSupplierPickupForm && (
                          <button
                            type="button"
                            onClick={() => onOpenSupplierPickupForm(report)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>
                              {outcome.formType === 'replacement'
                                ? 'Replacement Form'
                                : (isSupplierStream ? 'Debit Claim Form' : 'Credit Memo Form')}
                            </span>
                          </button>
                        )}

                        {(() => {
                          const defaultCfg = notificationService.getDailyFollowUpConfig();
                          const wfInfo = getCleanHumanWorkflowStatus(report, savedProductsList, {
                            customerFollowUpDefaultEnabled: defaultCfg.customerFollowUpDefaultEnabled,
                            testStepIntervalSeconds: defaultCfg.testStepIntervalSeconds
                          });
                          const wf = wfInfo.workflow;
                          const custPickupInfo = aiMetadata?.customer_pickup || {};
                          const hasCustomerInfo = Boolean(
                            custPickupInfo.destination_name ||
                            pickupInfo?.customer_name ||
                            pickupInfo?.customer_email_to ||
                            custPickupInfo.customer_email_to ||
                            (report?.store_branch && report.store_branch !== 'Direct Return')
                          );
                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => setIsFollowUpModalOpen(true)}
                                className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 dark:hover:bg-amber-900 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                              >
                                <Building2 className="w-3.5 h-3.5" />
                                <span>
                                  {isSupplierStream
                                    ? (!wf.party.hasValidSupplier ? '+ Set Supplier & Email' : 'Edit Supplier & Email')
                                    : (!hasCustomerInfo ? '+ Set Customer & Email' : 'Edit Customer & Email')}
                                </span>
                              </button>
                              {!wf.isClosed && canResolveCustomer && (
                                <button
                                  type="button"
                                  disabled={isFollowUpBusy}
                                  onClick={async () => {
                                    setIsFollowUpBusy(true);
                                    setFollowUpFeedback(null);
                                    try {
                                      const updated = await catalogService.closeFollowUpCase(report, {
                                        markPickedUp: true,
                                        reason: isSupplierStream ? 'Picked Up — Case Closed' : 'Customer Return — Case Closed',
                                        actorName: verifiedAdmin?.name || currentUser?.name || 'Admin'
                                      });
                                      setReport(updated);
                                      onReportUpdated?.(updated);
                                      onRefresh?.();
                                      setFollowUpFeedback({
                                        type: 'success',
                                        text: isSupplierStream
                                          ? 'Case closed & 10-day countdown stopped.'
                                          : 'Customer return case marked closed.'
                                      });
                                    } catch (e) {
                                      setFollowUpFeedback({ type: 'error', text: e?.message || 'Failed closing case.' });
                                    } finally {
                                      setIsFollowUpBusy(false);
                                    }
                                  }}
                                  className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                                >
                                  <span>✓ Case Close</span>
                                </button>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })()}

                {followUpFeedback && (
                  <div className={`p-2 rounded-xl border text-[11px] font-bold ${followUpFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-700 text-rose-900 dark:text-rose-200'
                    }`}>
                    {followUpFeedback.text}
                  </div>
                )}

                {isSupplierStream ? (
                  <FollowUpTimelineCard
                    report={report}
                    catalogProducts={savedProductsList}
                    compact={true}
                    onResetTimeline={null}
                    isResettingTimeline={isFollowUpBusy}
                  />
                ) : (
                  (() => {
                    const custStage = getCustomerRmaStage(report, outcome);
                    const stepIdx = custStage === 'resolved' ? 4 : custStage === 'complete_received' ? 3 : custStage === 'in_transit_or_incomplete' ? 2 : 1;
                    const steps = ['1. Pending Intake', '2. Pickup Dispatched', '3. Warehouse Received', '4. Resolved'];
                    return (
                      <div data-testid="customer-hub-lifecycle-strip" className="rounded-xl border border-blue-200 dark:border-blue-800 bg-white/90 dark:bg-slate-900/80 p-3 space-y-2 text-xs">
                        <div className="font-black uppercase tracking-wider text-[10.5px] text-blue-900 dark:text-blue-200">
                          Customer Return Lifecycle Progress
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {steps.map((label, idx) => {
                            const done = idx + 1 <= stepIdx;
                            return (
                              <div
                                key={label}
                                className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-bold text-center ${done
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                                  }`}
                              >
                                {label}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>

              {/* (b2) Independent Reorder Status (Replacement PO) Controls */}
              {(() => {
                const reorderInfo = resolveReorderStatus(report);
                return (
                  <div
                    data-testid="quick-rma-reorder-card"
                    className="p-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl space-y-3 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Reorder Status (Replacement PO)</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {isSupplierStream
                            ? 'Tracked independently from 4-Choice Claim Outcome & 10-Day Pickup SLA.'
                            : 'Tracked independently from Customer Return Resolution.'}
                        </p>
                      </div>
                      <span
                        data-testid="quick-rma-reorder-badge"
                        className={`px-3 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 shadow-2xs ${reorderInfo.badgeColor}`}
                      >
                        <span>{reorderInfo.isReordered ? '✓ Reordered' : 'Reorder: Pending'}</span>
                        {reorderInfo.poNumber && <span className="font-mono">({reorderInfo.poNumber})</span>}
                      </span>
                    </div>

                    {reorderInfo.isReordered && (reorderInfo.formattedTime || reorderInfo.reorderedBy) && (
                      <div className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-1.5 flex flex-wrap items-center gap-2">
                        {reorderInfo.formattedTime && (
                          <span>Reordered: <strong className="font-mono">{reorderInfo.formattedTime}</strong></span>
                        )}
                        {reorderInfo.reorderedBy && (
                          <span>by <strong>{reorderInfo.reorderedBy}</strong></span>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                          PO # (Optional)
                        </label>
                        <input
                          type="text"
                          value={reorderPoInput}
                          onChange={(e) => setReorderPoInput(e.target.value)}
                          placeholder="e.g. PO-2026-8812"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                          Reorder Notes (Optional)
                        </label>
                        <input
                          type="text"
                          value={reorderNotesInput}
                          onChange={(e) => setReorderNotesInput(e.target.value)}
                          placeholder={isSupplierStream ? 'Supplier replacement PO notes...' : 'Stock replenishment / PO notes...'}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!reorderInfo.isReordered ? (
                        <button
                          type="button"
                          disabled={isReorderBusy}
                          onClick={() => handleUpdateReorderStatus('reordered')}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <span>{isReorderBusy ? 'Saving...' : 'Mark Reordered'}</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isReorderBusy}
                            onClick={() => handleUpdateReorderStatus('reordered')}
                            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <span>{isReorderBusy ? 'Saving...' : 'Update PO / Notes'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isReorderBusy}
                            onClick={() => handleUpdateReorderStatus('pending')}
                            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            Reset Reorder to Pending
                          </button>
                        </>
                      )}
                    </div>

                    {reorderFeedback && (
                      <div className={`p-2 rounded-xl border text-[11px] font-bold ${reorderFeedback.type === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-700 text-rose-900 dark:text-rose-200'
                        }`}>
                        {reorderFeedback.text}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* (c) Split Qty Feature Intact */}
              {(() => {
                const isChild = isSplitChildTicket(report);
                const splitChildTicket = recentReportsList.find(
                  r => isSplitChildTicket(r) && (
                    r.parent_rma_id === report?.id ||
                    String(r.parent_rma_id) === String(report?.id) ||
                    (report?.rma_number && r.rma_number?.startsWith(report.rma_number + '-'))
                  )
                );
                const parentTicket = isChild
                  ? recentReportsList.find(r => (
                    (report?.parent_rma_id && (r.id === report.parent_rma_id || String(r.id) === String(report.parent_rma_id))) ||
                    (report?.rma_number && r.rma_number === report.rma_number.replace(/-[B-Z]$/i, ''))
                  ))
                  : null;

                const canSplit = Number(report?.quantity) > 1;
                if (!canSplit && !splitChildTicket && !(isChild && parentTicket) && !splitSuccessMessage) {
                  return null;
                }

                return (
                  <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <div className="p-2 rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                          <Scissors className="w-4 h-4" />
                        </div>
                        <div>
                          <h5 className="text-xs font-black text-slate-900 dark:text-white">Split Quantity</h5>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Split partial units into separate tickets (e.g. partial restock &amp; partial scrap/claim).
                          </p>
                        </div>
                      </div>

                      {canSplit && (
                        <button
                          type="button"
                          disabled={!isSkuAssigned}
                          onClick={() => setIsSplitting(prev => !prev)}
                          className={`px-3 py-1.5 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors ${!isSkuAssigned
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                              : isSplitting
                                ? 'bg-blue-700 text-white cursor-pointer'
                                : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 dark:bg-blue-950 dark:text-blue-300 cursor-pointer'
                            }`}
                          title={!isSkuAssigned ? 'Assign an official catalog SKU first before splitting.' : 'Split quantity into two tickets'}
                        >
                          <Scissors className="w-3.5 h-3.5" />
                          <span>{isSplitting ? 'Close Split' : `Split Qty (${report.quantity})`}</span>
                        </button>
                      )}
                    </div>

                    {splitChildTicket && !isChild && (
                      <div className="p-3 bg-blue-50 dark:bg-blue-950/70 border border-blue-300 dark:border-blue-800 rounded-xl flex items-center justify-between gap-3 text-xs">
                        <div>
                          <span className="font-extrabold text-blue-950 dark:text-blue-200">Partially Split Return (Part 1 of 2)</span>
                          <p className="text-[11px] text-blue-700 dark:text-blue-300">
                            This ticket holds <strong>{report.quantity} {report.unit_name || 'pc'}</strong>. Part 2 (<strong>{splitChildTicket.quantity} {splitChildTicket.unit_name || 'pc'}</strong>) is tracked under <strong>{splitChildTicket.rma_number}</strong>.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReport(splitChildTicket)}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <span>Open Part 2 ({splitChildTicket.rma_number})</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {isChild && parentTicket && (
                      <div className="p-3 bg-amber-50 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 rounded-xl flex items-center justify-between gap-3 text-xs">
                        <div>
                          <span className="font-extrabold text-amber-950 dark:text-amber-200">Split Child Ticket (Part 2 of 2)</span>
                          <p className="text-[11px] text-amber-700 dark:text-amber-300">
                            Holds <strong>{report.quantity} {report.unit_name || 'pc'}</strong> split from <strong>{parentTicket.rma_number}</strong>.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReport(parentTicket)}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <span>Open Parent ({parentTicket.rma_number})</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {splitSuccessMessage && (
                      <div className="p-3 bg-blue-50 dark:bg-blue-950/70 border border-blue-300 dark:border-blue-800 rounded-xl text-xs font-bold text-blue-900 dark:text-blue-100 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{splitSuccessMessage}</span>
                      </div>
                    )}

                    {isSplitting && canSplit && (
                      <div className="p-3.5 bg-blue-50/80 dark:bg-blue-950/40 border-2 border-blue-300 dark:border-blue-800 rounded-2xl space-y-3.5">
                        <div className="flex items-center justify-between border-b border-blue-200 dark:border-blue-800/80 pb-2 flex-wrap gap-2">
                          <div className="text-xs font-black text-blue-950 dark:text-blue-100">
                            Total to split: <strong>{totalSplitQty} {report.unit_name || 'pcs'}</strong>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={handleSwapSplit}
                              className="px-2.5 py-1 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 text-xs font-extrabold rounded-lg flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>Swap Quantities</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsSplitting(false)}
                              className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {/* PART 1 */}
                          <div className="p-3 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 rounded-xl space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black uppercase text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-950 px-2 py-0.5 rounded-full">
                                Part 1 ({report.rma_number})
                              </span>
                              <span className="text-xs font-black text-slate-900 dark:text-white">
                                {splitPart1Qty !== '' ? splitPart1Qty : 0} {report.unit_name || 'pcs'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => stepSplitPart1(-1)}
                                disabled={Number(splitPart1Qty) <= 1}
                                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min="1"
                                max={maxSplitVal}
                                value={splitPart1Qty}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => handleSplitPart1Change(e.target.value)}
                                onBlur={handleSplitPart1Blur}
                                className="flex-1 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-black text-center"
                              />
                              <button
                                type="button"
                                onClick={() => stepSplitPart1(1)}
                                disabled={Number(splitPart1Qty) >= maxSplitVal}
                                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div>
                              <label className="text-[9.5px] font-extrabold uppercase text-slate-500 block mb-0.5">4-Choice Outcome</label>
                              <select
                                value={splitPart1Choice}
                                onChange={(e) => setSplitPart1Choice(e.target.value)}
                                className="w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold"
                              >
                                <option value="restock_good">Put Back on Good Shelf (Restock)</option>
                                <option value="scrap">Throw Away / Dispose (Scrap)</option>
                                <option value={isSupplierStream ? 'supplier_credit' : 'customer_credit'}>
                                  {isSupplierStream ? 'Return to supplier for Debit Claim' : 'Accepted for Credit Memo'}
                                </option>
                                <option value={isSupplierStream ? 'supplier_exchange' : 'customer_exchange'}>
                                  {isSupplierStream ? 'Return to supplier for Replacement' : 'Replaced with Good Stock'}
                                </option>
                                <option value="pending">Pending Decision</option>
                              </select>
                            </div>
                          </div>

                          {/* PART 2 */}
                          <div className="p-3 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 rounded-xl space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black uppercase text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 rounded-full">
                                Part 2 ({report.rma_number}-B)
                              </span>
                              <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                                {derivedPart2Qty} {report.unit_name || 'pcs'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => stepSplitPart2(-1)}
                                disabled={derivedPart2Qty <= 1}
                                className="w-8 h-8 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-slate-800 font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min="1"
                                max={maxSplitVal}
                                value={derivedPart2Qty}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => handleSplitPart2Change(e.target.value)}
                                className="flex-1 px-2.5 py-1.5 bg-amber-50/50 dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-lg text-xs font-black text-center"
                              />
                              <button
                                type="button"
                                onClick={() => stepSplitPart2(1)}
                                disabled={derivedPart2Qty >= maxSplitVal}
                                className="w-8 h-8 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-slate-800 font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div>
                              <label className="text-[9.5px] font-extrabold uppercase text-slate-500 block mb-0.5">4-Choice Outcome</label>
                              <select
                                value={splitPart2Choice}
                                onChange={(e) => setSplitPart2Choice(e.target.value)}
                                className="w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold"
                              >
                                <option value="scrap">Throw Away / Dispose (Scrap)</option>
                                <option value="restock_good">Put Back on Good Shelf (Restock)</option>
                                <option value={isSupplierStream ? 'supplier_credit' : 'customer_credit'}>
                                  {isSupplierStream ? 'Return to supplier for Debit Claim' : 'Accepted for Credit Memo'}
                                </option>
                                <option value={isSupplierStream ? 'supplier_exchange' : 'customer_exchange'}>
                                  {isSupplierStream ? 'Return to supplier for Replacement' : 'Replaced with Good Stock'}
                                </option>
                                <option value="pending">Pending Decision</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[9.5px] font-extrabold uppercase text-slate-500 block mb-0.5">Reason for Part 2</label>
                              <input
                                type="text"
                                value={splitPart2Reason}
                                onChange={(e) => setSplitPart2Reason(e.target.value)}
                                placeholder="e.g. Damaged packaging"
                                className="w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-blue-200 dark:border-blue-800/80">
                          <button
                            type="button"
                            onClick={() => setIsSplitting(false)}
                            className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleExecuteSplit}
                            disabled={isExecutingSplit}
                            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                          >
                            {isExecutingSplit ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
                            <span>{isExecutingSplit ? 'Splitting Ticket...' : 'Confirm & Execute Split'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* (f) Historical Linked Customer Credit Memo Print Card (Read-Only, Unified Form) */}
              {!isSupplierStream && existingMemo && (
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                        <Receipt className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-xs font-black text-slate-900 dark:text-white">
                          Linked Credit Memo: {existingMemo.credit_memo_number}
                        </h5>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ₱{Number(existingMemo.credit_amount || existingMemo.amount || 0).toFixed(2)} credited by {existingMemo.credit_issued_by || 'Finance'}
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                      Issued
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onViewCreditMemoVoucher && onViewCreditMemoVoucher(existingMemo)}
                    className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Unified Credit Memo Form</span>
                  </button>
                </div>
              )}

              {/* (f2) Initial RMA Alert Email — Status & Manual Resend */}
              {!isViewerRole && (() => {
                const emailMeta = (aiMetadata?.initial_rma_email && typeof aiMetadata.initial_rma_email === 'object')
                  ? aiMetadata.initial_rma_email
                  : null;
                const auditFallback = !emailMeta && Array.isArray(report?.audit_trail)
                  ? [...report.audit_trail].reverse().find((e) =>
                    ['INITIAL_RMA_EMAIL_SENT', 'INITIAL_RMA_EMAIL_RESENT', 'INITIAL_RMA_EMAIL_FAILED', 'INITIAL_RMA_EMAIL_RESEND_FAILED'].includes(
                      String(e?.action || '').toUpperCase()
                    )
                  )
                  : null;

                const statusKey = emailMeta?.status
                  || (auditFallback
                    ? (String(auditFallback.action).includes('FAILED')
                      ? 'failed'
                      : (String(auditFallback.action).includes('RESENT') ? 'resent' : 'sent'))
                    : 'unknown');
                const lastSentAt = emailMeta?.last_sent_at
                  || (auditFallback && !String(auditFallback.action).includes('FAILED') ? auditFallback.timestamp : null);
                const lastAttemptAt = emailMeta?.last_attempt_at || auditFallback?.timestamp || null;
                const lastActor = emailMeta?.last_actor || auditFallback?.actor || '';
                const lastError = emailMeta?.last_error || auditFallback?.error || '';
                const resendCount = Number(emailMeta?.resend_count) || 0;

                const preview = notificationService.previewInitialRmaEmailRecipients(
                  report,
                  Boolean(isTestMode || isTestRecord(report))
                );

                const statusPill = statusKey === 'resent'
                  ? {
                    label: `Resent ${lastSentAt ? formatDateTimeYmdHm(lastSentAt) : ''}${resendCount > 1 ? ` (${resendCount}×)` : ''}`.trim(),
                    cls: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/70 dark:text-indigo-200 dark:border-indigo-700'
                  }
                  : statusKey === 'sent'
                    ? {
                      label: `Sent ${lastSentAt ? formatDateTimeYmdHm(lastSentAt) : ''}`.trim(),
                      cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700'
                    }
                    : statusKey === 'failed'
                      ? {
                        label: `Last Send Failed${lastAttemptAt ? ` (${formatDateTimeYmdHm(lastAttemptAt)})` : ''}`,
                        cls: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-700'
                      }
                      : {
                        label: 'Not Recorded',
                        cls: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      };

                return (
                  <div
                    ref={resendEmailCardRef}
                    data-testid="initial-rma-email-card"
                    className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 shrink-0">
                          <Mail className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h5 className="text-xs font-black text-slate-900 dark:text-white">
                              Initial RMA Alert Email
                            </h5>
                            <span
                              data-testid="initial-rma-email-status-pill"
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${statusPill.cls}`}
                            >
                              {statusPill.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            Re-triggers the exact initial RMA report alert with proof photos, .xlsx mirror attachment, and edit link.
                            {lastActor ? ` Last triggered by ${lastActor}.` : ''}
                          </p>
                          {statusKey === 'failed' && lastError && (
                            <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 break-words">
                              Last error: {lastError}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid="resend-initial-rma-email-btn"
                        disabled={isResendingInitialEmail}
                        onClick={() => {
                          setResendEmailFeedback(null);
                          setIsResendConfirmOpen((prev) => !prev);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${isResendConfirmOpen
                            ? 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
                            : 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800'
                          }`}
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isResendConfirmOpen ? 'Hide Preview' : 'Resend Initial RMA Email'}</span>
                      </button>
                    </div>

                    {isResendConfirmOpen && (
                      <div
                        data-testid="resend-initial-rma-confirm-panel"
                        className={`p-3.5 rounded-xl border-2 space-y-2.5 text-xs ${preview.testActive
                            ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700'
                            : 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800'
                          }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-black text-slate-900 dark:text-white">
                            Confirm Resend Details
                          </span>
                          <span
                            data-testid="resend-initial-rma-mode-badge"
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${preview.testActive
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-blue-600 text-white'
                              }`}
                          >
                            {preview.testActive ? '🧪 Test Mode Sandbox' : 'Live Production'}
                          </span>
                        </div>

                        <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-900/70 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80">
                          <div className="break-words">
                            <span className="font-bold text-slate-500 dark:text-slate-400">Subject:</span>{' '}
                            <span className="font-mono font-bold text-slate-900 dark:text-white">{preview.subject}</span>
                          </div>
                          <div className="break-words">
                            <span className="font-bold text-slate-500 dark:text-slate-400">To:</span>{' '}
                            <span className="font-mono text-slate-900 dark:text-white" data-testid="resend-preview-to">
                              {preview.toList.join(', ')}
                            </span>
                          </div>
                          {preview.ccList.length > 0 && (
                            <div className="break-words">
                              <span className="font-bold text-slate-500 dark:text-slate-400">CC:</span>{' '}
                              <span className="font-mono text-slate-700 dark:text-slate-300" data-testid="resend-preview-cc">
                                {preview.ccList.join(', ')}
                              </span>
                            </div>
                          )}
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 pt-0.5">
                            Attachments: <strong>.xlsx mirror workbook</strong> +{' '}
                            <strong>{preview.photoCount} proof photo{preview.photoCount === 1 ? '' : 's'}</strong>
                          </div>
                        </div>

                        {preview.testActive && (
                          <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                            Test Mode isolation active — live suppliers, customers, and Account Executives will NOT be emailed.
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isResendingInitialEmail}
                            onClick={() => setIsResendConfirmOpen(false)}
                            className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            data-testid="confirm-resend-initial-rma-email-btn"
                            disabled={isResendingInitialEmail}
                            onClick={handleConfirmResendInitialEmail}
                            className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isResendingInitialEmail
                              ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              : <Send className="w-3.5 h-3.5" />}
                            <span>{isResendingInitialEmail ? 'Sending Email...' : 'Confirm & Send Email'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {resendEmailFeedback && (
                      <div
                        data-testid="resend-initial-rma-feedback"
                        className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-start justify-between gap-2 ${resendEmailFeedback.type === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                            : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-700 text-rose-900 dark:text-rose-200'
                          }`}
                      >
                        <div className="flex items-start gap-1.5 min-w-0 flex-1 break-words">
                          {resendEmailFeedback.type === 'success'
                            ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />}
                          <span>{resendEmailFeedback.text}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setResendEmailFeedback(null)}
                          className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                          aria-label="Dismiss feedback"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* (g) RMA Audit Trail */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <RMATimelineAudit report={report} creditMemosList={creditMemosList} />
              </div>

              {/* (h) Collapsed Advanced / Danger Zone (Workflow Reset isolated from routine actions) */}
              {isAdminOrSuper && (
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsOverviewDangerOpen((v) => !v)}
                    aria-expanded={isOverviewDangerOpen}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900/80 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center justify-between gap-2 text-xs font-black text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Advanced / Danger Zone</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
                      <span>Stream Switcher &amp; Workflow Reset</span>
                      {isOverviewDangerOpen ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                    </span>
                  </button>
                  {isOverviewDangerOpen && (
                    <div className="p-3 bg-white dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-700 space-y-3">
                      <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-700">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                            Reclassify Stream (Customer Hub ↔ Supplier RTV)
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {isSupplierStream ? 'Supplier RTV' : 'Customer Hub'}
                          </span>
                        </div>
                        <div className="bg-slate-200/80 dark:bg-slate-900 p-1 rounded-xl border border-slate-300/80 dark:border-slate-700 flex items-center justify-between gap-1 shadow-2xs">
                          <button
                            type="button"
                            disabled={isUpdatingType}
                            onClick={() => handleToggleRmaType('customer_inbound')}
                            className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${!isSupplierStream
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                          >
                            <Package className="w-3.5 h-3.5 shrink-0" />
                            <span>Customer Hub</span>
                          </button>
                          <button
                            type="button"
                            disabled={isUpdatingType}
                            onClick={() => handleToggleRmaType('supplier_outbound')}
                            className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${isSupplierStream
                                ? 'bg-purple-600 text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                          >
                            <Building2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Supplier RTV</span>
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 text-xs min-w-0 flex-1">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {isSupplierStream
                              ? 'Reset 4-Step Workflow & 10-Day Countdown'
                              : 'Reset Customer Return Workflow to Pending'}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isSupplierStream
                              ? 'Clears disposition & pickup logs back to Pending while preserving supplier name and emails.'
                              : 'Clears dispatch, arrival, and resolution logs back to Pending while preserving customer & branch details.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isFollowUpBusy}
                          onClick={() => {
                            if (!report) return;
                            setShowResetTimelineConfirm(true);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                          title={isSupplierStream
                            ? 'Reset full 4-step workflow timeline, 10-day countdown & disposition outcome back to Pending'
                            : 'Reset Customer Return workflow and resolution back to Pending'}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isFollowUpBusy ? 'animate-spin' : ''}`} />
                          <span>{isFollowUpBusy ? 'Resetting...' : (isSupplierStream ? 'Reset Timeline' : 'Reset to Pending')}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="shrink-0 bg-slate-50 dark:bg-slate-800/80 px-4 sm:px-6 py-3 pb-safe border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 font-mono text-[11px] truncate pr-2">
            {report?.rma_number || rmaNumber || 'RMA Portal'}
          </span>
          {report && isEditingAiDetails ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsEditingAiDetails(false)}
                className="touch-target px-4 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 rounded-xl font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingAiDetails}
                onClick={handleSaveAiDetails}
                className="touch-target px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-black shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              >
                {isSavingAiDetails && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSavingAiDetails ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="touch-target px-5 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 rounded-xl font-bold transition-colors cursor-pointer"
            >
              Done / Close
            </button>
          )}
        </div>
      </div>

      <SupplierFollowUpModal
        isOpen={isFollowUpModalOpen}
        onClose={() => setIsFollowUpModalOpen(false)}
        report={report}
        allReports={recentReportsList}
        catalogProducts={savedProductsList}
        isTestMode={Boolean(report && isTestRecord(report))}
        currentUser={verifiedAdmin || currentUser}
        onUpdated={(saved) => {
          if (saved) setReport(saved);
          onReportUpdated?.(saved);
          onRefresh?.();
        }}
      />

      <WarehouseReceivingInspectorModal
        isOpen={receivingInspectorState.open}
        onClose={() => setReceivingInspectorState((prev) => ({ ...prev, open: false }))}
        initialMode={receivingInspectorState.mode}
        initialQuery={receivingInspectorState.query}
      />

      <ConfirmActionModal
        isOpen={showResetTimelineConfirm}
        onClose={() => { if (!isFollowUpBusy) setShowResetTimelineConfirm(false); }}
        onConfirm={async () => {
          if (!report) return;
          setIsFollowUpBusy(true);
          setFollowUpFeedback(null);
          try {
            const updated = await catalogService.resetReportToPending(
              report.id,
              report.rma_number,
              verifiedAdmin?.name || currentUser?.name || 'Admin'
            );
            setReport(updated);
            onReportUpdated?.(updated);
            onRefresh?.(updated);
            setShowResetTimelineConfirm(false);
            setFollowUpFeedback({
              type: 'success',
              text: isSupplierStream
                ? `Timeline, 10-day countdown & disposition outcome reset to Pending for ${report.rma_number}.`
                : `Customer return workflow reset to Pending for ${report.rma_number}.`
            });
          } catch (e) {
            setShowResetTimelineConfirm(false);
            setFollowUpFeedback({
              type: 'error',
              text: e?.message || 'Failed resetting timeline to Pending.'
            });
          } finally {
            setIsFollowUpBusy(false);
          }
        }}
        title={isSupplierStream ? 'Reset 4-Step Workflow Timeline?' : 'Reset Customer Return to Pending?'}
        subtitle={isSupplierStream
          ? 'Resets the 10-calendar-day countdown and disposition/pickup outcome.'
          : 'Clears dispatch, arrival, and resolution logs back to Pending.'}
        itemName={report?.rma_number || 'Selected RMA'}
        itemDetails={report?.product_name || ''}
        consequenceText={isSupplierStream
          ? 'Clears disposition and pickup logs back to Pending while preserving supplier name and emails.'
          : 'Clears dispatch, arrival, and resolution logs back to Pending while preserving customer and branch details.'}
        tone="warning"
        icon="rotate"
        confirmLabel={isSupplierStream ? 'Reset Timeline' : 'Reset to Pending'}
        loadingLabel="Resetting..."
        isLoading={isFollowUpBusy}
      />
    </div>
  );
}
