import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  PackageCheck,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  Send,
  ChevronDown,
  ShieldAlert,
  Camera,
  Smartphone,
  Plus,
  Search,
  Building2,
  Mail
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import {
  customerDirectoryService,
  normalizeCustomerKey
} from '../services/customerDirectoryService';
import { notificationService } from '../services/notificationService';
import { backgroundPhotoUploadService } from '../services/backgroundPhotoUploadService';
import {
  resolveUnifiedReorderState,
  getCustomerRmaStage,
  isTestRecord,
  isTrashedRecord
} from '../utils/rmaHelpers';
import { normalizePhMobileNumber, formatPhMobileDisplay } from '../utils/smsHelpers';
import { usePhotoUploadQueue } from '../hooks/usePhotoUploadQueue';
import {
  useExternalEmailDeliveryStatus,
  getEffectiveDeliveryState
} from '../utils/emailDeliveryTransparency';
import EmailChipInput from './EmailChipInput';
import CameraCaptureModal from './CameraCaptureModal';
import PhotoQueueThumbnails from './PhotoQueueThumbnails';

const MAX_WAREHOUSE_PHOTOS = 10;

function getReportKey(r) {
  return String(r?.id ?? r?.rma_number ?? '').trim();
}

function getReportCustomerName(r) {
  const cp = r?.ai_document_metadata?.customer_pickup || {};
  return String(cp.destination_name || r?.store_branch || r?.reporter_name || '').trim();
}

function getInitialReceivedQty(r) {
  const cp = r?.ai_document_metadata?.customer_pickup || {};
  const prevRec = cp.received_qty ?? cp.received_quantity;
  const expected = Math.max(1, Number(r?.quantity || r?.total_quantity || 1));
  return prevRec !== undefined && prevRec !== null ? Number(prevRec) : expected;
}

function resolveContactForReport(rep, isTestMode) {
  const cp = rep?.ai_document_metadata?.customer_pickup || {};
  const customerName = getReportCustomerName(rep);
  const dirMatch = customerName
    ? customerDirectoryService.findByCustomerName(customerName, { isTestMode: Boolean(isTestMode) })
    : null;
  const rawPhone = String(cp.destination_contact_phone || dirMatch?.contact_phone || '').trim();
  const phone = rawPhone.includes('@') ? '' : rawPhone;
  const emailTo = String(
    cp.customer_email_to ||
    cp.destination_contact_email ||
    dirMatch?.email_to ||
    rep?.ae_email ||
    ''
  ).trim();
  const emailCc = String(cp.customer_email_cc || dirMatch?.email_cc || '').trim();
  return { customerName, phone, emailTo, emailCc };
}

async function uploadWarehousePhoto(file, rmaNumber) {
  const url = await catalogService.uploadPhoto(
    file,
    rmaNumber || 'RECEIPT',
    'customer_warehouse_received',
    { rmaType: 'customer_inbound' }
  );
  if (!url || typeof url !== 'string') {
    throw new Error('Photo upload failed.');
  }
  return url;
}

export default function CustomerWarehouseReceiptModal({
  isOpen,
  onClose,
  reports = [],
  availableReports = [],
  isTestMode = false,
  currentUser = null,
  onCompleted = null
}) {
  const initialList = useMemo(
    () => (Array.isArray(reports) ? reports : [reports]).filter(Boolean),
    [reports]
  );
  const initialSeedKey = useMemo(
    () => initialList.map(getReportKey).join('|'),
    [initialList]
  );

  const [includedReports, setIncludedReports] = useState([]);
  const [showAddRmaPicker, setShowAddRmaPicker] = useState(false);
  const [addRmaSearch, setAddRmaSearch] = useState('');
  const [showAllPickerMatches, setShowAllPickerMatches] = useState(false);

  const [qtyById, setQtyById] = useState({});
  const [reorderById, setReorderById] = useState({});
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [finalizeShortage, setFinalizeShortage] = useState(false);
  const [showAdminOverride, setShowAdminOverride] = useState(false);
  const [isSmUp, setIsSmUp] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : true
  );
  const [notes, setNotes] = useState('');
  const [destinationName, setDestinationName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmailTo, setCustomerEmailTo] = useState('');
  const [customerEmailCc, setCustomerEmailCc] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeList = includedReports.length > 0 ? includedReports : initialList;
  const first = activeList[0] || null;
  const firstPickup = first?.ai_document_metadata?.customer_pickup || {};

  const canUseAdminOverride = ['admin', 'super_admin'].includes(String(currentUser?.role || '').toLowerCase());
  const { extConfig: receiptExtEmailConfig } = useExternalEmailDeliveryStatus(isTestMode);
  const receiptDeliveryState = getEffectiveDeliveryState(
    receiptExtEmailConfig,
    'customer',
    'customer_warehouse_arrival'
  );

  const photoQueue = usePhotoUploadQueue({
    mode: 'upload',
    concurrency: 3,
    maxPerSlot: MAX_WAREHOUSE_PHOTOS,
    maxTotal: MAX_WAREHOUSE_PHOTOS,
    getStampOptions: () => ({
      tagText: currentUser?.name || 'Warehouse Receiving'
    }),
    uploadFn: (file) => uploadWarehousePhoto(file, first?.rma_number)
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = (ev) => setIsSmUp(ev.matches);
    setIsSmUp(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const seedFirst = initialList[0] || null;
    const seedPickup = seedFirst?.ai_document_metadata?.customer_pickup || {};

    setErrorMsg('');
    setFinalizeShortage(false);
    setShowAdminOverride(false);
    setNotes('');
    setShowAddRmaPicker(false);
    setAddRmaSearch('');
    setShowAllPickerMatches(false);
    setIncludedReports(initialList);

    const initQty = {};
    const initReorder = {};
    initialList.forEach((r) => {
      initQty[r.id] = getInitialReceivedQty(r);
      initReorder[r.id] = resolveUnifiedReorderState(r).status;
    });
    setQtyById(initQty);
    setReorderById(initReorder);
    photoQueue.resetQueue(
      Array.isArray(seedPickup.warehouse_received_photos) ? seedPickup.warehouse_received_photos : []
    );

    const initContact = resolveContactForReport(seedFirst, isTestMode);
    setDestinationName(initContact.customerName);
    setCustomerPhone(initContact.phone);
    setCustomerEmailTo(initContact.emailTo);
    setCustomerEmailCc(initContact.emailCc);

    if (initContact.customerName) {
      customerDirectoryService
        .loadDirectory({ isTestMode: Boolean(isTestMode) })
        .then(() => {
          if (!active) return;
          const freshMatch = customerDirectoryService.findByCustomerName(initContact.customerName, {
            isTestMode: Boolean(isTestMode)
          });
          if (!freshMatch) return;
          const freshPhone = String(freshMatch.contact_phone || '').trim();
          if (freshPhone && !freshPhone.includes('@')) {
            setCustomerPhone((prev) => (prev.trim() ? prev : freshPhone));
          }
          if (freshMatch.email_to) {
            setCustomerEmailTo((prev) => (prev.trim() ? prev : freshMatch.email_to));
          }
          if (freshMatch.email_cc) {
            setCustomerEmailCc((prev) => (prev.trim() ? prev : freshMatch.email_cc));
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isOpen, initialSeedKey, isTestMode]);

  const includedKeySet = useMemo(
    () => new Set(activeList.map(getReportKey)),
    [activeList]
  );

  // Zero-egress candidate pool: reuses already-loaded reports passed from parent view
  const candidatePool = useMemo(() => {
    const modeFlag = Boolean(isTestMode);
    return (Array.isArray(availableReports) ? availableReports : []).filter((r) => {
      if (!r || isTrashedRecord(r)) return false;
      if (r.rma_type === 'supplier_outbound') return false;
      if (isTestRecord(r) !== modeFlag) return false;
      const k = getReportKey(r);
      if (!k || includedKeySet.has(k)) return false;
      return getCustomerRmaStage(r) === 'in_transit_or_incomplete';
    });
  }, [availableReports, isTestMode, includedKeySet]);

  const filteredCandidatePool = useMemo(() => {
    const q = addRmaSearch.trim().toLowerCase();
    if (!q) return candidatePool;
    return candidatePool.filter((r) => {
      const cp = r?.ai_document_metadata?.customer_pickup || {};
      return (
        String(r.rma_number || '').toLowerCase().includes(q) ||
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.code || r.sku || '').toLowerCase().includes(q) ||
        String(r.barcode || '').toLowerCase().includes(q) ||
        String(r.store_branch || r.reporter_name || '').toLowerCase().includes(q) ||
        String(cp.destination_name || '').toLowerCase().includes(q) ||
        String(cp.pickup_batch_id || '').toLowerCase().includes(q)
      );
    });
  }, [candidatePool, addRmaSearch]);

  const customerGroups = useMemo(() => {
    const map = new Map();
    activeList.forEach((rep) => {
      const contact = resolveContactForReport(rep, isTestMode);
      const normKey = normalizeCustomerKey(contact.customerName) || '__unnamed';
      if (!map.has(normKey)) {
        map.set(normKey, {
          key: normKey,
          customerName: contact.customerName || 'Unassigned Customer',
          emailTo: contact.emailTo,
          emailCc: contact.emailCc,
          phone: contact.phone,
          reports: []
        });
      }
      const grp = map.get(normKey);
      grp.reports.push(rep);
      if (!grp.emailTo && contact.emailTo) grp.emailTo = contact.emailTo;
      if (!grp.emailCc && contact.emailCc) grp.emailCc = contact.emailCc;
      if (!grp.phone && contact.phone) grp.phone = contact.phone;
    });
    return Array.from(map.values());
  }, [activeList, isTestMode]);

  const isMultiCustomer = customerGroups.length > 1;
  const activeCustomerKeySet = useMemo(
    () => new Set(customerGroups.map((g) => g.key).filter((k) => k !== '__unnamed')),
    [customerGroups]
  );

  const analysis = useMemo(() => {
    let completeCount = 0;
    let incompleteCount = 0;
    let totalExpected = 0;
    const rows = activeList.map((r) => {
      const expected = Math.max(1, Number(r.quantity || r.total_quantity || 1));
      totalExpected += expected;
      const received = Math.max(0, Math.floor(Number(qtyById[r.id] ?? 0)));
      const shortage = Math.max(0, expected - received);
      const isComplete = received >= expected;
      if (isComplete) completeCount += 1;
      else incompleteCount += 1;
      return { report: r, expected, received, shortage, isComplete };
    });
    return {
      rows,
      completeCount,
      incompleteCount,
      totalExpected,
      allComplete: incompleteCount === 0 && rows.length > 0
    };
  }, [activeList, qtyById]);

  if (!isOpen || activeList.length === 0) return null;

  const handleAddRmaReport = (rep) => {
    const key = getReportKey(rep);
    if (!key || includedKeySet.has(key)) return;
    setIncludedReports((prev) => {
      const base = prev.length > 0 ? prev : initialList;
      return [...base, rep];
    });
    setQtyById((prev) => ({
      ...prev,
      [rep.id]: prev[rep.id] !== undefined ? prev[rep.id] : getInitialReceivedQty(rep)
    }));
    setReorderById((prev) => ({
      ...prev,
      [rep.id]: prev[rep.id] !== undefined ? prev[rep.id] : resolveUnifiedReorderState(rep).status
    }));
    setErrorMsg('');
  };

  const handleRemoveRmaReport = (rep) => {
    if (activeList.length <= 1) return;
    const key = getReportKey(rep);
    const nextList = activeList.filter((r) => getReportKey(r) !== key);
    setIncludedReports(nextList);
    setQtyById((prev) => {
      const next = { ...prev };
      delete next[rep.id];
      return next;
    });
    setReorderById((prev) => {
      const next = { ...prev };
      delete next[rep.id];
      return next;
    });
    // If removing the previous primary RMA changed the remaining single customer, refresh contact fields cleanly
    const nextFirst = nextList[0];
    if (nextFirst && getReportKey(first) === key) {
      const nextCustomerKey = normalizeCustomerKey(getReportCustomerName(nextFirst));
      const curCustomerKey = normalizeCustomerKey(destinationName);
      if (nextCustomerKey && nextCustomerKey !== curCustomerKey) {
        const nextContact = resolveContactForReport(nextFirst, isTestMode);
        setDestinationName(nextContact.customerName);
        setCustomerPhone(nextContact.phone);
        setCustomerEmailTo(nextContact.emailTo);
        setCustomerEmailCc(nextContact.emailCc);
      }
    }
    setErrorMsg('');
  };

  const handlePhotoSelect = (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    const { added, skipped } = photoQueue.enqueueFiles(files);
    if (added.length === 0 && skipped > 0) {
      setErrorMsg(`Maximum ${MAX_WAREHOUSE_PHOTOS} warehouse arrival photos allowed.`);
    } else if (skipped > 0) {
      setErrorMsg(`Added ${added.length} photo(s). Maximum ${MAX_WAREHOUSE_PHOTOS} warehouse arrival photos allowed.`);
    } else {
      setErrorMsg('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const rawPhone = String(customerPhone || '').trim();
    const normalizedPhone = !isMultiCustomer && rawPhone ? normalizePhMobileNumber(rawPhone) : '';
    if (!isMultiCustomer && rawPhone && !normalizedPhone) {
      setErrorMsg('Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX), or leave Mobile # blank.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const cleanDestName = destinationName.trim();
      const receivedBy = currentUser?.name || currentUser?.email || 'Warehouse Staff';
      const { readyUrls, pendingTasks } = photoQueue.detachPendingTasks();

      const receiptPayload = {
        receivedQtyById: qtyById,
        reorderStatusById: reorderById,
        needsReorderById: Object.fromEntries(
          Object.entries(reorderById).map(([k, v]) => [k, v === 'needs_reorder'])
        ),
        warehousePhotos: readyUrls,
        finalizeShortage,
        notes,
        received_by: receivedBy,
        preservePerReportContact: isMultiCustomer,
        ...(!isMultiCustomer
          ? {
              destination_name: cleanDestName,
              destination_contact_phone: normalizedPhone,
              customer_email_to: customerEmailTo,
              customer_email_cc: customerEmailCc
            }
          : {})
      };

      const { updatedReports, receiptSummary } = await catalogService.confirmCustomerWarehouseReceipt(
        activeList,
        receiptPayload,
        { isTestMode: Boolean(isTestMode), currentUser }
      );

      // Snapshot modal details for the arrival email (strictly scoped when multi-customer)
      const emailDispatchInfo = isMultiCustomer
        ? {
            received_by: receivedBy,
            receipt_notes: notes
          }
        : {
            ...firstPickup,
            destination_name: cleanDestName || firstPickup.destination_name || first?.store_branch || '',
            destination_contact_phone: normalizedPhone,
            customer_email_to: customerEmailTo,
            customer_email_cc: customerEmailCc,
            received_by: receivedBy,
            receipt_notes: notes
          };
      const emailTestMode = Boolean(isTestMode);

      if (!isMultiCustomer && cleanDestName && (normalizedPhone || customerEmailTo.trim() || customerEmailCc.trim())) {
        customerDirectoryService
          .upsertFromSubmission(
            {
              customer_name: cleanDestName,
              pickup_address: firstPickup.destination_address || '',
              contact_phone: normalizedPhone,
              email_to: customerEmailTo,
              email_cc: customerEmailCc
            },
            { isTestMode: emailTestMode }
          )
          .catch(() => {});
      }

      const emailToSnapshot = isMultiCustomer ? undefined : customerEmailTo;
      const emailCcSnapshot = isMultiCustomer ? undefined : customerEmailCc;
      const rmaLabel =
        activeList.length > 1
          ? `${first?.rma_number || 'Batch'} (+${activeList.length - 1} RMAs)`
          : (first?.rma_number || 'Warehouse Arrival');

      let arrivalEmailWarning = null;
      if (pendingTasks.length === 0) {
        const arrivalRes = await notificationService.sendCustomerWarehouseArrivalEmailsByStop({
          reports: updatedReports,
          receiptSummary,
          dispatchInfo: emailDispatchInfo,
          warehousePhotos: readyUrls,
          isTestMode: emailTestMode,
          customerEmailTo: emailToSnapshot,
          customerEmailCc: emailCcSnapshot
        }).catch((err) => {
          console.warn('Non-blocking warehouse arrival email error:', err);
          return { success: false, error: err?.message || 'Warehouse arrival email failed' };
        });
        if (!arrivalRes || arrivalRes.success !== true) {
          arrivalEmailWarning = arrivalRes?.error || 'Warehouse arrival saved, but email notification did not confirm delivery.';
        }
      } else {
        backgroundPhotoUploadService.enqueueJob({
          label: `Arrival Photos — ${rmaLabel}`,
          existingUrls: readyUrls,
          pendingTasks,
          getStampOptions: () => ({ tagText: currentUser?.name || 'Warehouse Receiving' }),
          uploadFn: (file) => uploadWarehousePhoto(file, first?.rma_number),
          onPatchFn: async (allUrls) => catalogService.patchCustomerWarehousePhotos(updatedReports, allUrls),
          onEmailFn: async (allUrls, patchedReports) => {
            const bgRes = await notificationService.sendCustomerWarehouseArrivalEmailsByStop({
              reports: Array.isArray(patchedReports) && patchedReports.length > 0 ? patchedReports : updatedReports,
              receiptSummary,
              dispatchInfo: emailDispatchInfo,
              warehousePhotos: allUrls,
              isTestMode: emailTestMode,
              customerEmailTo: emailToSnapshot,
              customerEmailCc: emailCcSnapshot
            });
            if (!bgRes || bgRes.success !== true) {
              throw new Error(bgRes?.error || 'Warehouse arrival email delivery failed');
            }
          }
        });
      }

      onCompleted?.({
        updatedReports,
        receiptSummary,
        pendingPhotoCount: pendingTasks.length,
        ...(arrivalEmailWarning ? { emailWarning: arrivalEmailWarning } : {})
      });
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed confirming warehouse receipt.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const visiblePickerMatches = showAllPickerMatches
    ? filteredCandidatePool
    : filteredCandidatePool.slice(0, 8);

  return (
    <>
      <div
        className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
        onClick={onClose}
      >
        <form
          onSubmit={handleSubmit}
          onClick={(e) => e.stopPropagation()}
          data-testid="customer-warehouse-receipt-modal"
          className="w-full max-w-4xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Sticky Header */}
          <div className="px-5 py-4 bg-emerald-800 text-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-xl bg-white/15 shrink-0">
                <PackageCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black leading-snug">
                    Confirm Warehouse Arrival ({activeList.length} RMA{activeList.length > 1 ? 's' : ''})
                  </h3>
                  {isMultiCustomer && (
                    <span
                      data-testid="receipt-multi-customer-badge"
                      className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase"
                    >
                      {customerGroups.length} Customers
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-emerald-100 leading-snug">
                  {isMultiCustomer
                    ? `Receiving across ${customerGroups.length} customers — each customer receives a separate, strictly scoped arrival notification.`
                    : `Batch: ${firstPickup.pickup_batch_id || (activeList.length > 1 ? `Consolidated Batch (${activeList.length} RMAs)` : 'Single RMA')} • Verify actual received quantities before proceeding to Credit Memo / Replacement / Resolution.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
              aria-label="Close Warehouse Receipt Modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Single Scrollable Body (No Nested Vertical Scrollbars) */}
          <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
            {errorMsg && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Completeness Status Banner */}
            <div className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${
              analysis.allComplete
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}>
              <div className="flex items-center gap-2 font-bold min-w-0 flex-1">
                {analysis.allComplete ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                )}
                <span>
                  {analysis.allComplete
                    ? 'All picked-up items arrived completely. Ready for next process (Credit Memo / Replacement / Scrap / Restock / Reject).'
                    : `${analysis.incompleteCount} RMA(s) incomplete / short. Incomplete RMAs are blocked from Credit Memo / Replacement until completed.`}
                </span>
              </div>
              {!analysis.allComplete && (
                <button
                  type="button"
                  data-testid="receipt-mark-all-expected-btn"
                  onClick={() => {
                    const next = {};
                    analysis.rows.forEach(({ report: r, expected }) => {
                      next[r.id] = expected;
                    });
                    setQtyById((prev) => ({ ...prev, ...next }));
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shadow-2xs shrink-0 cursor-pointer transition-colors"
                >
                  ✓ Mark All Expected
                </button>
              )}
            </div>

            {/* RMAs Receiving Section + Inline "+ Add RMA" Picker */}
            <div
              data-testid="receipt-items-section"
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-slate-100/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
                    RMAs Being Received ({activeList.length} item{activeList.length === 1 ? '' : 's'} • {analysis.totalExpected} expected qty)
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="receipt-add-rma-btn"
                  onClick={() => {
                    setShowAddRmaPicker((v) => !v);
                    setShowAllPickerMatches(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-black transition-colors cursor-pointer ${
                    showAddRmaPicker
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                  }`}
                >
                  {showAddRmaPicker ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{showAddRmaPicker ? 'Close RMA Picker' : 'Add RMA'}</span>
                </button>
              </div>

              {/* Inline Collapsible Eligible In-Transit / Incomplete RMA Picker (No inner vertical scrollbar) */}
              {showAddRmaPicker && (
                <div
                  data-testid="receipt-add-rma-picker"
                  className="p-3.5 bg-emerald-50/60 dark:bg-emerald-950/25 border-b border-emerald-200 dark:border-emerald-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-emerald-950 dark:text-emerald-200">
                      Add Eligible Customer RMAs to This Arrival Session ({isTestMode ? 'Test Mode' : 'Live Mode'})
                    </span>
                    <span className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {filteredCandidatePool.length} eligible RMA{filteredCandidatePool.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      data-testid="receipt-add-rma-search"
                      value={addRmaSearch}
                      onChange={(e) => {
                        setAddRmaSearch(e.target.value);
                        setShowAllPickerMatches(false);
                      }}
                      placeholder="Search by RMA #, customer/store branch, product name, SKU, barcode, or batch..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {visiblePickerMatches.length === 0 ? (
                    <div className="py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                      {addRmaSearch.trim()
                        ? `No eligible in-transit / incomplete Customer RMAs matching "${addRmaSearch}".`
                        : 'No other in-transit or incomplete Customer Hub RMAs available to add in this mode.'}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {visiblePickerMatches.map((cand) => {
                        const candKey = getReportKey(cand);
                        const candBranch = getReportCustomerName(cand) || 'Unassigned Customer';
                        const candCustKey = normalizeCustomerKey(candBranch);
                        const sameCustomer = Boolean(candCustKey && activeCustomerKeySet.has(candCustKey));
                        const cp = cand?.ai_document_metadata?.customer_pickup || {};
                        const isIncomplete =
                          String(cand.status || '').toLowerCase() === 'partial_received' ||
                          String(cp.stage || '').toLowerCase() === 'incomplete_received' ||
                          String(cp.receipt_status || '').toLowerCase() === 'incomplete';
                        const skuText = String(cand.code || cand.sku || cand.barcode || '').trim();
                        return (
                          <div
                            key={`receipt-pick-${candKey}`}
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-black text-[11px] text-blue-700 dark:text-blue-400">
                                  {cand.rma_number}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold break-words">
                                  {candBranch}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    sameCustomer
                                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                      : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                  }`}
                                >
                                  {sameCustomer ? 'Same Customer' : 'Different Customer'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    isIncomplete
                                      ? 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300'
                                      : 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300'
                                  }`}
                                >
                                  {isIncomplete ? 'Incomplete Arrival' : 'In Transit'}
                                </span>
                              </div>
                              <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 break-words">
                                {String(cand.name || 'Unnamed Item').trim()}
                                {skuText ? (
                                  <span className="font-mono font-semibold text-slate-500 dark:text-slate-400">
                                    {' '}• {skuText}
                                  </span>
                                ) : null}
                                {' '}• {cand.quantity || cand.total_quantity || 1} {cand.unit_name || 'pc'}
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid={`receipt-add-rma-item-${cand.id || cand.rma_number}`}
                              onClick={() => handleAddRmaReport(cand)}
                              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add</span>
                            </button>
                          </div>
                        );
                      })}
                      {!showAllPickerMatches && filteredCandidatePool.length > 8 && (
                        <button
                          type="button"
                          onClick={() => setShowAllPickerMatches(true)}
                          className="w-full py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950 cursor-pointer"
                        >
                          Show all {filteredCandidatePool.length} eligible RMAs
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Quantity Verification: Table on >= sm Desktop, Stacked Cards on < sm Mobile */}
              {isSmUp ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs" data-testid="receipt-items-table">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase text-slate-500">
                        <th className="py-2.5 px-3 min-w-[240px]">RMA, Product &amp; Store</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Expected</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">Actual Received</th>
                        <th className="py-2.5 px-2 whitespace-nowrap">Completeness</th>
                        <th className="py-2.5 px-3 text-center whitespace-nowrap">Reorder Status</th>
                        {activeList.length > 1 && (
                          <th className="py-2.5 px-2 text-right whitespace-nowrap">Action</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {analysis.rows.map(({ report: r, expected, shortage, isComplete }) => {
                        const skuText = String(r.code || r.sku || r.barcode || '').trim();
                        const branchText = getReportCustomerName(r);
                        return (
                          <tr key={getReportKey(r)}>
                            <td className="py-2.5 px-3 align-top">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-black text-blue-700 dark:text-blue-400">
                                  {r.rma_number}
                                </span>
                                {branchText && (
                                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold break-words">
                                    {branchText}
                                  </span>
                                )}
                              </div>
                              {String(r.name || '').trim() && (
                                <div className="font-semibold text-slate-800 dark:text-slate-200 break-words mt-0.5">
                                  {r.name}
                                </div>
                              )}
                              {skuText && (
                                <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 break-all">
                                  SKU: {skuText}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-bold whitespace-nowrap align-top">
                              {expected} {r.unit_name || 'pc'}
                            </td>
                            <td className="py-2.5 px-2 text-center align-top">
                              <input
                                type="number"
                                min={0}
                                max={expected * 5}
                                aria-label={`Actual Received Quantity for ${r.rma_number}`}
                                data-testid={`received-qty-${r.rma_number}`}
                                value={qtyById[r.id] ?? 0}
                                onChange={(e) => setQtyById((p) => ({ ...p, [r.id]: e.target.value }))}
                                className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono font-black"
                              />
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap align-top">
                              {isComplete ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                                  Complete
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                                  Short by {shortage}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center align-top">
                              <select
                                aria-label={`Reorder Status for ${r.rma_number}`}
                                data-testid={`receipt-reorder-${r.rma_number}`}
                                value={reorderById[r.id] || 'none'}
                                onChange={(e) => setReorderById((p) => ({ ...p, [r.id]: e.target.value }))}
                                className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer focus:outline-none ${
                                  reorderById[r.id] === 'reordered'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
                                    : reorderById[r.id] === 'needs_reorder'
                                      ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700'
                                      : 'bg-slate-50 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                }`}
                              >
                                <option value="none">No</option>
                                <option value="needs_reorder">Needs Reorder</option>
                                <option value="reordered">Reordered</option>
                              </select>
                            </td>
                            {activeList.length > 1 && (
                              <td className="py-2.5 px-2 text-right align-top">
                                <button
                                  type="button"
                                  data-testid={`receipt-remove-rma-${r.rma_number}`}
                                  onClick={() => handleRemoveRmaReport(r)}
                                  aria-label={`Remove ${r.rma_number} from arrival session`}
                                  title={`Remove ${r.rma_number} from this arrival session`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50 cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span className="sr-only sm:not-sr-only">Remove</span>
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-3 space-y-2.5" data-testid="receipt-mobile-cards">
                  {analysis.rows.map(({ report: r, expected, shortage, isComplete }) => {
                    const skuText = String(r.code || r.sku || r.barcode || '').trim();
                    const branchText = getReportCustomerName(r);
                    return (
                      <div
                        key={getReportKey(r)}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-black text-blue-700 dark:text-blue-400 text-xs">
                                {r.rma_number}
                              </span>
                              {branchText && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold break-words">
                                  {branchText}
                                </span>
                              )}
                            </div>
                            {String(r.name || '').trim() && (
                              <div className="font-semibold text-slate-800 dark:text-slate-200 text-xs break-words">
                                {r.name}
                              </div>
                            )}
                            {skuText && (
                              <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 break-all">
                                SKU: {skuText}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            {isComplete ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                                Complete
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                                Short by {shortage}
                              </span>
                            )}
                            {activeList.length > 1 && (
                              <button
                                type="button"
                                data-testid={`receipt-remove-rma-${r.rma_number}`}
                                onClick={() => handleRemoveRmaReport(r)}
                                aria-label={`Remove ${r.rma_number} from arrival session`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 dark:text-rose-300 dark:bg-rose-950/60 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 items-end">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">Expected</div>
                            <div className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs">
                              {expected} {r.unit_name || 'pc'}
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Actual Received
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={expected * 5}
                              aria-label={`Actual Received Quantity for ${r.rma_number}`}
                              data-testid={`received-qty-${r.rma_number}`}
                              value={qtyById[r.id] ?? 0}
                              onChange={(e) => setQtyById((p) => ({ ...p, [r.id]: e.target.value }))}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono font-black text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Reorder Status
                          </label>
                          <select
                            aria-label={`Reorder Status for ${r.rma_number}`}
                            data-testid={`receipt-reorder-${r.rma_number}`}
                            value={reorderById[r.id] || 'none'}
                            onChange={(e) => setReorderById((p) => ({ ...p, [r.id]: e.target.value }))}
                            className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer focus:outline-none ${
                              reorderById[r.id] === 'reordered'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
                                : reorderById[r.id] === 'needs_reorder'
                                  ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700'
                                  : 'bg-white text-slate-700 border-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
                            }`}
                          >
                            <option value="none">No</option>
                            <option value="needs_reorder">Needs Reorder</option>
                            <option value="reordered">Reordered</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collapsed-by-default Advanced / Admin Override Disclosure (Admin & Super Admin only) */}
            {!analysis.allComplete && canUseAdminOverride && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden">
                <button
                  type="button"
                  data-testid="receipt-admin-override-toggle"
                  onClick={() => setShowAdminOverride((v) => !v)}
                  aria-expanded={showAdminOverride}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-[11px] font-black text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Advanced / Admin Override</span>
                    {finalizeShortage && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9.5px] font-black">
                        Active
                      </span>
                    )}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${showAdminOverride ? 'rotate-180' : ''}`} />
                </button>
                {showAdminOverride && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        data-testid="receipt-admin-override-checkbox"
                        checked={finalizeShortage}
                        onChange={(e) => setFinalizeShortage(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-amber-600"
                      />
                      <div className="text-[11px]">
                        <div className="font-black text-slate-800 dark:text-slate-100">
                          Admin Override: Adjust RMA quantity to actual received units and unlock next process
                        </div>
                        <div className="text-slate-500">
                          Leave unchecked if the missing units will arrive in a follow-up delivery (keeps RMA blocked in "Incomplete Arrival").
                        </div>
                      </div>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* Brought-Back Damaged Items Photo Upload (Max 10, Optional) */}
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-black uppercase text-slate-700 dark:text-slate-200">
                    Photos of Brought-Back Damaged Items at Warehouse (Optional, Max 10)
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {activeList.length > 1
                      ? `These warehouse photos will be attached to all ${activeList.length} RMAs and sent in the arrival email (replacing the customer's initial intake photos).`
                      : "These warehouse photos will be sent in the arrival email (replacing the customer's initial intake photos)."}
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold text-slate-500 shrink-0">
                  {photoQueue.items.length}/{MAX_WAREHOUSE_PHOTOS}
                </span>
              </div>

              <PhotoQueueThumbnails
                items={photoQueue.items}
                onRemove={photoQueue.removeItem}
                onRetry={photoQueue.retryItem}
                size="md"
                testIdPrefix="warehouse-photo"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={photoQueue.items.length >= MAX_WAREHOUSE_PHOTOS}
                  onClick={() => setIsCameraOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Timestamp Camera</span>
                </button>
                <label
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 ${
                    photoQueue.items.length >= MAX_WAREHOUSE_PHOTOS ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Warehouse Item Photo(s)</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    data-testid="warehouse-photo-upload-input"
                    disabled={photoQueue.items.length >= MAX_WAREHOUSE_PHOTOS}
                    onChange={(e) => {
                      handlePhotoSelect(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {photoQueue.hasPending && (
                  <span
                    data-testid="warehouse-nonblocking-upload-hint"
                    className="text-[10.5px] font-semibold text-blue-700 dark:text-blue-300"
                  >
                    {photoQueue.pendingCount} photo{photoQueue.pendingCount === 1 ? '' : 's'} uploading — you can confirm now and they will attach in the background.
                  </span>
                )}
              </div>
            </div>

            {/* Customer Notification Recipients: Single-Customer Editable Form vs. Multi-Customer Scoped Summary */}
            {isMultiCustomer ? (
              <div
                data-testid="receipt-multi-customer-summary"
                className="p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/30 space-y-2.5"
              >
                <div className="flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-black uppercase text-amber-950 dark:text-amber-200">
                      Per-Customer Arrival Notifications ({customerGroups.length} Customers)
                    </div>
                    <div className="text-[10.5px] text-amber-800 dark:text-amber-300">
                      Each customer will receive a separate arrival email/SMS using their own saved recipients (zero cross-customer data leakage).
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {customerGroups.map((grp) => (
                    <div
                      key={grp.key}
                      className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/70 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-[11px] text-slate-900 dark:text-white break-words">
                          {grp.customerName}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                          {grp.reports.length} RMA{grp.reports.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5 break-all">
                        <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          {grp.emailTo || 'Internal recipients only'}
                          {grp.emailCc ? ` (CC: ${grp.emailCc})` : ''}
                        </span>
                      </div>
                      {grp.phone && (
                        <div className="text-[10.5px] font-mono text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                          <Smartphone className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{formatPhMobileDisplay(grp.phone) || grp.phone}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Customer / Store Name
                    </label>
                    <input
                      type="text"
                      data-testid="receipt-customer-name-input"
                      value={destinationName}
                      onChange={(e) => setDestinationName(e.target.value)}
                      placeholder="e.g. Savemore Market — Makati Branch"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Mobile # for SMS (Optional)
                    </label>
                    <div className="relative">
                      <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                      <input
                        type="tel"
                        data-testid="receipt-customer-phone-input"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="09171234567 or +639171234567"
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    {!customerEmailTo.trim() && normalizePhMobileNumber(customerPhone) && (
                      <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold mt-1">
                        {isTestMode
                          ? `Test Mode: Arrival SMS routes ONLY to Test Sandbox Phone (or 0-credit dry-run if blank).`
                          : `No email set — 1-credit arrival SMS will be sent to ${formatPhMobileDisplay(customerPhone)}.`}
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <EmailChipInput
                    label="Customer / Store Email — Main (To) (Optional)"
                    value={customerEmailTo}
                    onChange={setCustomerEmailTo}
                    placeholder="store.manager@customer.com"
                    emptyText="Internal recipients always receive this email."
                    accent="emerald"
                    testId="receipt-customer-email-to"
                  />
                  <EmailChipInput
                    label="Customer / Store Email — CC (Optional)"
                    value={customerEmailCc}
                    onChange={setCustomerEmailCc}
                    placeholder="accounting@customer.com"
                    emptyText="No CC recipients."
                    accent="slate"
                    testId="receipt-customer-email-cc"
                  />
                </div>
              </div>
            )}

            {!receiptDeliveryState.effectiveExternalOn && (
              <div
                data-testid="receipt-internal-only-banner"
                className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 flex items-start gap-2 text-[11px]"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                <span>
                  <strong>Internal Team Only ({receiptDeliveryState.reason}):</strong> Warehouse arrival confirmation will email internal staff only (no external customer email or SMS).
                </span>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                Warehouse Receiving Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Condition upon arrival, discrepancy remarks, etc."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="confirm-warehouse-receipt-btn"
              className={`inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl text-white text-xs font-black shadow-sm cursor-pointer disabled:opacity-50 transition-colors whitespace-nowrap ${
                !analysis.allComplete && !finalizeShortage
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Send className="w-4 h-4 shrink-0" />}
              <span className="sm:hidden">
                {isSubmitting
                  ? 'Saving...'
                  : !analysis.allComplete && !finalizeShortage
                    ? (receiptDeliveryState.effectiveExternalOn ? 'Save Incomplete & Email' : 'Save Incomplete (Internal)')
                    : (receiptDeliveryState.effectiveExternalOn ? 'Confirm Arrival & Email' : 'Confirm Arrival (Internal)')}
              </span>
              <span className="hidden sm:inline">
                {isSubmitting
                  ? 'Saving...'
                  : !analysis.allComplete && !finalizeShortage
                    ? (receiptDeliveryState.effectiveExternalOn ? 'Save Incomplete Arrival & Send Email' : 'Save Incomplete Arrival (Internal Email Only)')
                    : (receiptDeliveryState.effectiveExternalOn ? 'Confirm Received at Warehouse & Send Email' : 'Confirm Received at Warehouse (Internal Email Only)')}
              </span>
            </button>
          </div>
        </form>
      </div>
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Timestamp Camera — Warehouse Arrival Proof"
        subtitle="Stamps live PHT date/time & warehouse receiving tag"
        tagName={currentUser?.name || 'Warehouse Receiving'}
        multiple={true}
        onCapture={(files) => {
          if (files) handlePhotoSelect(Array.isArray(files) ? files : [files]);
        }}
      />
    </>
  );
}
