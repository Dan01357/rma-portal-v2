import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X, Banknote, RefreshCw, Trash2, PackageCheck, Truck, Camera,
  Upload, CheckCircle2, AlertTriangle, Loader2, FileCheck2, Sparkles,
  ArrowLeft, ArrowRight, ArrowRightLeft, Building2, UserCheck, Settings2, Clock, Mail,
  Plus, Search, Smartphone
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { supplierClaimService } from '../services/supplierClaimService';
import { creditMemoService } from '../services/creditMemoService';
import { notificationService } from '../services/notificationService';
import { supplierDirectoryService, SUPPLIER_DIRECTORY_EVENT } from '../services/supplierDirectoryService';
import { customerDirectoryService, CUSTOMER_DIRECTORY_EVENT } from '../services/customerDirectoryService';
import { getSignatorySettings } from '../utils/signatorySettings';
import {
  extractGoogleDriveFolderId,
  formatQuantityWithPackSize,
  getItemNeedsReorder,
  formatFourChoiceOutcome,
  computeItemPiecesAndValue,
  formatPeso,
  getConsolidatedPickupItems,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  formatDateYmd,
  normalizePhotoUrlArray,
  getGpsAddressDisplay,
  isRealSupplierName
} from '../utils/rmaHelpers';
import {
  resolveReportPartyAndEmails
} from '../utils/followUpWorkflow';
import {
  normalizePhMobileNumber,
  formatPhMobileDisplay
} from '../utils/smsHelpers';
import { evaluateExternalSmsFallbackPolicy } from '../utils/externalEmailPolicy';
import { usePhotoUploadQueue } from '../hooks/usePhotoUploadQueue';
import SupplierPickupFormModal from './SupplierPickupFormModal';
import CameraCaptureModal from './CameraCaptureModal';
import EmailRecipientsEditor from './EmailRecipientsEditor';
import EmailChipInput from './EmailChipInput';
import FollowUpTimelineCard from './FollowUpTimelineCard';
import PhotoQueueThumbnails from './PhotoQueueThumbnails';
import MissingUnitPriceGuardCard from './MissingUnitPriceGuardCard';
import ConfirmActionModal from './ConfirmActionModal';
import {
  findMissingUnitPriceItems,
  isAccountingFormDisposition,
  resolveLinkedResolutionPair
} from '../utils/resolutionPriceGuard';
import {
  useExternalEmailDeliveryStatus,
  getEffectiveDeliveryState
} from '../utils/emailDeliveryTransparency';

function getFourOptions(isSupplierStream) {
  if (isSupplierStream) {
    return [
      {
        id: 'supplier_credit',
        title: 'Return to supplier for Debit Claim',
        subtitle: 'We return these items to the supplier so we get our money back or lessen our next order balance.',
        badge: 'Money Back / Debit Claim',
        icon: Banknote,
        needsPickupForm: true,
        formType: 'debit'
      },
      {
        id: 'supplier_exchange',
        title: 'Return to supplier for Replacement / Exchange',
        subtitle: 'The supplier driver picks up the damaged goods and replaces them with good stock.',
        badge: 'Swap / Replace Items',
        icon: RefreshCw,
        needsPickupForm: true,
        formType: 'replacement'
      },
      {
        id: 'scrap',
        title: 'Throw Away / Dispose (Scrap)',
        subtitle: 'Items cannot be claimed or sold. Dispose at the warehouse Scrap / Disposal Area.',
        badge: 'Dispose / Scrap',
        icon: Trash2,
        needsPickupForm: false,
        formType: null
      },
      {
        id: 'restock_good',
        title: 'Put Back on Good Shelf (Restock)',
        subtitle: 'Items are actually undamaged and safe to sell. Return directly to Good Stock Area.',
        badge: 'Good Stock Restock',
        icon: PackageCheck,
        needsPickupForm: false,
        formType: null
      }
    ];
  }

  return [
    {
      id: 'customer_credit',
      title: 'Customer Credit Memo / Return Handover',
      subtitle: 'Returned items accepted from customer for Credit Memo or account deduction with verification.',
      badge: 'Credit / Return',
      icon: Banknote,
      needsPickupForm: true,
      formType: 'debit'
    },
    {
      id: 'customer_exchange',
      title: 'Customer Buffer Replacement / Good Stock Exchange',
      subtitle: 'Returned items swapped / replaced with good buffer stock for customer with handover verification.',
      badge: 'Buffer Replacement',
      icon: RefreshCw,
      needsPickupForm: true,
      formType: 'replacement'
    },
    {
      id: 'scrap',
      title: 'Throw Away / Dispose (Scrap)',
      subtitle: 'Items cannot be claimed or sold. Dispose at the warehouse Scrap / Disposal Area.',
      badge: 'Dispose / Scrap',
      icon: Trash2,
      needsPickupForm: false,
      formType: null
    },
    {
      id: 'restock_good',
      title: 'Put Back on Good Shelf (Restock)',
      subtitle: 'Items are actually undamaged and safe to sell. Return directly to Good Stock Area.',
      badge: 'Good Stock Restock',
      icon: PackageCheck,
      needsPickupForm: false,
      formType: null
    }
  ];
}

const PH_LEGAL_ID_TYPES = [
  "Driver's License (LTO)",
  'PhilSys National ID (PhilID / ePhilID)',
  'Philippine Passport',
  'UMID Card',
  'SSS ID',
  'Postal ID',
  'PRC Professional ID',
  'Voter’s ID / COMELEC',
  'TIN / BIR Card',
  'Company / Agency ID',
  'Other Valid PH Gov’t / Legal ID'
];

const MAX_PHOTOS_PER_SLOT = 10;
const MAX_TOTAL_PICKUP_PHOTOS = 50;

const PICKUP_PHOTO_SLOTS = [
  {
    key: 'driver_license_front',
    legacyKeys: ['driver_license_front', 'id_license'],
    category: 'driver_license_front',
    stepNum: 1,
    title: 'Driver Valid Gov’t / Legal ID — FRONT',
    hint: 'Upload ANY valid PH gov’t/legal ID (Driver’s License, National ID, Passport, UMID, PRC, SSS, Postal, etc.). AI reads Name, ID Type & ID #!',
    ocrHighlight: true
  },
  {
    key: 'driver_license_back',
    legacyKeys: ['driver_license_back'],
    category: 'driver_license_back',
    stepNum: 2,
    title: 'Driver Valid Gov’t / Legal ID — BACK',
    hint: 'Clear photo of the back of the representative’s valid PH government or legal ID card.',
    ocrHighlight: false
  },
  {
    key: 'truck_plate',
    legacyKeys: ['truck_plate'],
    category: 'truck_license_plate',
    stepNum: 3,
    title: 'Delivery Truck Plate Number',
    hint: 'Photo clearly showing the delivery truck or van plate number. AI auto-fills Truck Plate #!',
    ocrHighlight: true
  },
  {
    key: 'driver_handover',
    legacyKeys: ['driver_handover', 'driver_face'],
    category: 'driver_coworker_handover',
    stepNum: 4,
    title: 'Driver / Co-Worker Photo',
    hint: 'Photo of the driver or staff handling the returned items.',
    ocrHighlight: false
  },
  {
    key: 'pickup_items',
    legacyKeys: ['pickup_items', 'loaded_items', 'signed_form'],
    category: 'delivered_items_pickup',
    stepNum: 5,
    title: 'Damaged Item(s) Picked Up',
    hint: 'Photo showing the actual labeled items handed over for return.',
    ocrHighlight: false
  }
];

function isPendingSupplierName(name) {
  const s = String(name || '').trim().toLowerCase();
  return !s || s === 'pending assignment' || s === 'pending' || s === 'unassigned' || s === 'warehouse' || s === 'n/a';
}

function resolveSavedOptionId(report, isSupplierStream) {
  const meta = (report?.ai_document_metadata && typeof report.ai_document_metadata === 'object')
    ? report.ai_document_metadata
    : {};
  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
    ? meta.supplier_pickup
    : {};
  const raw = String(meta.simple_rtv_disposition || pickup.disposition || report?.disposition || '').toLowerCase().trim();

  if (!raw) return null;
  if (
    raw === 'supplier_credit' ||
    raw === 'customer_credit' ||
    raw.includes('debit claim') ||
    raw.includes('vendor credit') ||
    raw.includes('ap deduction') ||
    raw.includes('debit / credit')
  ) {
    return isSupplierStream ? 'supplier_credit' : 'customer_credit';
  }
  if (
    raw === 'supplier_exchange' ||
    raw === 'customer_exchange' ||
    raw.includes('replacement') ||
    raw.includes('exchange') ||
    raw.includes('buffer')
  ) {
    return isSupplierStream ? 'supplier_exchange' : 'customer_exchange';
  }
  if (raw === 'scrap' || raw.includes('scrap') || raw.includes('dispose')) {
    return 'scrap';
  }
  if (raw === 'restock_good' || raw.includes('restock')) {
    return 'restock_good';
  }
  if (pickup.picked_up_at) {
    return isSupplierStream ? 'supplier_credit' : 'customer_credit';
  }
  return null;
}

function extractExistingClaimIdFromReport(report) {
  if (!report) return null;
  const pickup = report.ai_document_metadata?.supplier_pickup || {};
  if (pickup.claim_number) return String(pickup.claim_number).trim();
  const noteMatch = String(report.notes || '').match(/\[(?:RTV|BUF):\s*([^\]]+)\]/i);
  if (noteMatch && noteMatch[1]) return noteMatch[1].trim();
  if (Array.isArray(report.audit_trail)) {
    const entry = report.audit_trail.find((a) => a?.rtv_number || a?.buf_number);
    if (entry?.rtv_number) return String(entry.rtv_number).trim();
    if (entry?.buf_number) return String(entry.buf_number).trim();
  }
  return null;
}

export default function SimpleSupplierRtvWizardModal({
  isOpen,
  onClose,
  report = null,
  reports = [],
  allReports = [],
  catalogProducts = [],
  activeUser = null,
  isAdmin = false,
  onSuccess,
  onOpenFullAdminModal,
  onSwitchStream = null,
  onUnitPricesPatched = null,
  initialMode = 'wizard'
}) {
  const incomingNormalized = useMemo(() => {
    const base = Array.isArray(reports) && reports.length > 0 ? reports : (report ? [report] : []);
    const list = [];
    const seenRmas = new Set();

    base.forEach((r) => {
      if (!r) return;
      const k = String(r.rma_number || r.rmaNumber || r.id || '').trim();
      if (!k || seenRmas.has(k)) return;
      seenRmas.add(k);
      list.push(r);
    });

    return {
      reports: list,
      rawSignature: list.map((r) => `${r?.id || ''}:${r?.rma_type || ''}:${r?.rma_number || ''}`).join('|')
    };
  }, [reports, report]);

  const rawBatchReports = incomingNormalized.reports;
  const primaryInputReport = rawBatchReports[0] || null;
  const batchKey = incomingNormalized.rawSignature;
  const { extConfig: wizardExtEmailConfig } = useExternalEmailDeliveryStatus(
    rawBatchReports.some((r) => isTestRecord(r))
  );

  const [step, setStep] = useState('choose'); // 'choose' | 'pickup' | 'done'
  const [wizardReports, setWizardReports] = useState([]);
  const [initialClaimReports, setInitialClaimReports] = useState([]);
  const [sendPickupEmail, setSendPickupEmail] = useState(true);
  const [bundleSearchQuery, setBundleSearchQuery] = useState('');
  const [showBundleDropdown, setShowBundleDropdown] = useState(false);
  const [directoryContacts, setDirectoryContacts] = useState(() =>
    supplierDirectoryService.getCachedDirectory({ isTestMode: rawBatchReports.some((r) => isTestRecord(r)) })
  );
  const [selectedOption, setSelectedOption] = useState(null);
  const [supplierName, setSupplierName] = useState('');

  useEffect(() => {
    if (!isOpen || !onClose) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);
  const [supplierEmailTo, setSupplierEmailTo] = useState('');
  const [supplierEmailCc, setSupplierEmailCc] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [smsOutcome, setSmsOutcome] = useState(null);
  const [confirmUnifySupplier, setConfirmUnifySupplier] = useState(false);
  const [scrapNeedsReorder, setScrapNeedsReorder] = useState(true);
  const [driverName, setDriverName] = useState('');
  const [driverIdType, setDriverIdType] = useState("Driver's License (LTO)");
  const [driverLicenseNo, setDriverLicenseNo] = useState('');
  const [truckPlate, setTruckPlate] = useState('');
  const [processedBy, setProcessedBy] = useState('');
  const [existingClaimNumber, setExistingClaimNumber] = useState(null);

  // Eager optimistic photo upload queue across all 5 pickup photo slots
  const photoQueue = usePhotoUploadQueue({
    mode: 'upload',
    concurrency: 3,
    maxPerSlot: MAX_PHOTOS_PER_SLOT,
    maxTotal: MAX_TOTAL_PICKUP_PHOTOS,
    primeFirstFolder: true,
    getStampOptions: () => ({
      addressText: getGpsAddressDisplay(activeReport) || getGpsAddressDisplay(primaryInputReport),
      tagText: processedBy.trim() || activeUser?.name || driverName.trim() || 'Warehouse Staff'
    }),
    uploadFn: async (file, item, sharedCtx) => {
      const slotMeta = PICKUP_PHOTO_SLOTS.find((s) => s.key === item.slotKey);
      const targetRma = activeReport?.rma_number || primaryInputReport?.rma_number || 'RTV';
      const initialFolderId = sharedCtx.folderId || extractGoogleDriveFolderId(
        activeReport?.google_drive_folder_id || activeReport?.google_drive_folder_url
      );
      const res = await catalogService.uploadPhotoWithDetails(
        file,
        targetRma,
        slotMeta?.category || 'supplier_pickup',
        {
          targetFolderId: initialFolderId || null,
          driverName: driverName.trim(),
          truckPlate: truckPlate.trim(),
          supplierName: supplierName.trim() || activeReport?.supplier_name || ''
        }
      );
      if (!res?.url) {
        throw new Error(`Photo upload failed for "${slotMeta?.title || item.slotKey}".`);
      }
      return res;
    }
  });
  const objectUrlsRef = useRef([]);

  const photoSlots = useMemo(() => {
    const map = {};
    PICKUP_PHOTO_SLOTS.forEach((s) => {
      map[s.key] = photoQueue.items.filter((it) => it.slotKey === s.key);
    });
    return map;
  }, [photoQueue.items]);

  const [isScanningId, setIsScanningId] = useState(false);
  const [isScanningPlate, setIsScanningPlate] = useState(false);
  const [ocrNotice, setOcrNotice] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isForwardingToRtv, setIsForwardingToRtv] = useState(false);
  const [rtvLinkFeedback, setRtvLinkFeedback] = useState('');
  const [isResettingTimeline, setIsResettingTimeline] = useState(false);
  const [showResetTimelineConfirm, setShowResetTimelineConfirm] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [emailWarning, setEmailWarning] = useState('');
  const [savedReport, setSavedReport] = useState(null);
  const [savedBatchReports, setSavedBatchReports] = useState(null);
  const [showA4Form, setShowA4Form] = useState(false);
  const [cameraSlotKey, setCameraSlotKey] = useState(null);

  // Known suppliers list & customer/store branch list for autocomplete datalists
  const supplierSuggestions = useMemo(() => {
    const set = new Set();
    catalogProducts.forEach((p) => {
      const s = String(p.supplier_name || p.supplierName || '').trim();
      if (s && !isPendingSupplierName(s)) set.add(s);
    });
    allReports.forEach((r) => {
      const s = String(r.supplier_name || '').trim();
      if (s && !isPendingSupplierName(s)) set.add(s);
    });
    directoryContacts.forEach((c) => {
      const s = String(c.supplier_name || '').trim();
      if (s && !isPendingSupplierName(s)) set.add(s);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catalogProducts, allReports, directoryContacts]);

  const [customerDirContacts, setCustomerDirContacts] = useState(() =>
    customerDirectoryService.getCachedDirectory({ isTestMode: rawBatchReports.some((r) => isTestRecord(r)) })
  );

  const customerBranchSuggestions = useMemo(() => {
    const set = new Set();
    (customerDirContacts || []).forEach((c) => {
      const s = String(c?.customer_name || '').trim();
      if (s && !isPendingSupplierName(s)) set.add(s);
    });
    allReports.forEach((r) => {
      [
        r?.ai_document_metadata?.customer_pickup?.destination_name,
        r?.ai_document_metadata?.supplier_pickup?.customer_name,
        r?.store_branch,
        r?.customer_name,
        r?.reporter_name
      ].forEach((cand) => {
        const s = String(cand || '').trim();
        if (s && !isPendingSupplierName(s)) set.add(s);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allReports, customerDirContacts]);

  // Revoke temporary preview URLs on unmount/reset
  const clearObjectUrls = () => {
    objectUrlsRef.current.forEach((u) => {
      try { URL.revokeObjectURL(u); } catch { }
    });
    objectUrlsRef.current = [];
  };

  // Keep freshest snapshots in refs so background report/catalog refreshes never wipe active user selections mid-flow
  const allReportsRef = useRef(allReports);
  allReportsRef.current = allReports;
  const catalogProductsRef = useRef(catalogProducts);
  catalogProductsRef.current = catalogProducts;
  const rawBatchReportsRef = useRef(rawBatchReports);
  rawBatchReportsRef.current = rawBatchReports;
  const primaryInputReportRef = useRef(primaryInputReport);
  primaryInputReportRef.current = primaryInputReport;

  useEffect(() => {
    const targetReport = primaryInputReportRef.current;
    if (!isOpen || !targetReport) return;
    let isMounted = true;
    clearObjectUrls();
    const activeBatchSnapshot = rawBatchReportsRef.current || [];

    const meta = (targetReport.ai_document_metadata && typeof targetReport.ai_document_metadata === 'object')
      ? targetReport.ai_document_metadata
      : {};
    const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object')
      ? meta.supplier_pickup
      : {};
    const reportIsSupplier = targetReport.rma_type === 'supplier_outbound';

    const bc = String(targetReport.barcode || '').trim();
    const sku = String(targetReport.code || targetReport.sku || '').trim();
    const matchedProd = (catalogProductsRef.current || []).find((p) => {
      const pBc = String(p.barcode || '').trim();
      const pCode = String(p.code || '').trim();
      const pSku = String(p.sku || '').trim();
      return (bc && pBc === bc) || (sku && (pCode === sku || pSku === sku));
    });

    const relatedReport = (allReportsRef.current || []).find((r) => {
      if (!r || (targetReport.id && r.id === targetReport.id)) return false;
      const sameBc = bc && String(r.barcode || '').trim() === bc;
      const sameSku = sku && (String(r.code || '').trim() === sku || String(r.sku || '').trim() === sku);
      return (sameBc || sameSku) && !isPendingSupplierName(r.supplier_name || r.supplierName || r.supplier);
    });

    const custPickupMeta = (meta.customer_pickup && typeof meta.customer_pickup === 'object')
      ? meta.customer_pickup
      : {};
    const partyCandidates = reportIsSupplier
      ? [
        pickup.supplier_name,
        targetReport.supplier_name,
        targetReport.supplierName,
        targetReport.supplier
      ]
      : [
        custPickupMeta.destination_name,
        pickup.customer_name,
        targetReport.store_branch,
        targetReport.customer_name,
        targetReport.reporter_name
      ];
    const initialSupplier = partyCandidates.find((s) => !isPendingSupplierName(s)) || '';
    const cleanInitSupplier = String(initialSupplier).trim();
    const modalIsTest = activeBatchSnapshot.some((r) => notificationService.resolveTestModeActive(r, false));
    const cachedDirList = reportIsSupplier
      ? supplierDirectoryService.getCachedDirectory({ isTestMode: modalIsTest })
      : [];
    const dirInitial = (reportIsSupplier && cleanInitSupplier)
      ? supplierDirectoryService.findBySupplierName(cleanInitSupplier, { isTestMode: modalIsTest })
      : null;
    const initFollowUpToSet = new Set();
    const initFollowUpCcSet = new Set();
    const pushRawEmails = (set, raw) => {
      String(raw || '')
        .split(/[,;\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s && s.includes('@'))
        .forEach((s) => set.add(s));
    };

    if (reportIsSupplier) {
      const followUpParty = resolveReportPartyAndEmails(targetReport, catalogProducts, {
        directory: cachedDirList
      });
      pushRawEmails(initFollowUpToSet, pickup.supplier_email_to);
      pushRawEmails(initFollowUpCcSet, pickup.supplier_email_cc);
      (followUpParty.toEmails || []).forEach((e) => initFollowUpToSet.add(e));
      (followUpParty.ccEmails || []).forEach((e) => initFollowUpCcSet.add(e));
      if (initFollowUpToSet.size === 0 && dirInitial?.email_to) {
        pushRawEmails(initFollowUpToSet, dirInitial.email_to);
      }
      if (initFollowUpCcSet.size === 0 && dirInitial?.email_cc) {
        pushRawEmails(initFollowUpCcSet, dirInitial.email_cc);
      }
    } else {
      // Customer Hub: NEVER auto-fill Supplier Directory emails; read customer emails saved on this report (with ae_email fallback)
      const custPickup = (meta.customer_pickup && typeof meta.customer_pickup === 'object') ? meta.customer_pickup : {};
      pushRawEmails(initFollowUpToSet, custPickup.customer_email_to || pickup.customer_email_to || targetReport.ae_email || '');
      pushRawEmails(initFollowUpCcSet, custPickup.customer_email_cc || pickup.customer_email_cc || '');
    }
    const initToArr = Array.from(initFollowUpToSet);
    const initCcArr = Array.from(initFollowUpCcSet).filter((e) => !initFollowUpToSet.has(e));

    const custPickupInit = (meta.customer_pickup && typeof meta.customer_pickup === 'object') ? meta.customer_pickup : {};
    const custDirInit = (!reportIsSupplier && cleanInitSupplier)
      ? customerDirectoryService.findByCustomerName(cleanInitSupplier, { isTestMode: modalIsTest })
      : null;
    const rawInitPhone = reportIsSupplier
      ? (pickup.supplier_phone || meta?.follow_up?.supplier_phone || (cleanInitSupplier ? supplierDirectoryService.findBySupplierName(cleanInitSupplier, { isTestMode: modalIsTest })?.contact_phone : '') || '')
      : (pickup.customer_phone || custPickupInit.destination_contact_phone || custDirInit?.contact_phone || targetReport.reporter_contact || '');
    const cleanInitPhone = String(rawInitPhone || '').includes('@') ? '' : String(rawInitPhone || '').trim();

    setDirectoryContacts(cachedDirList);
    setSupplierName(cleanInitSupplier);
    setSupplierEmailTo(initToArr.join(', '));
    setSupplierEmailCc(initCcArr.join(', '));
    setPartyPhone(cleanInitPhone);
    setSmsOutcome(null);
    setConfirmUnifySupplier(false);

    if (reportIsSupplier) {
      supplierDirectoryService.loadDirectory({ isTestMode: modalIsTest }).then((dirList) => {
        if (!isMounted || !Array.isArray(dirList)) return;
        setDirectoryContacts(dirList);
        if (!cleanInitSupplier) return;
        const freshMatch = supplierDirectoryService.findBySupplierName(cleanInitSupplier, { isTestMode: modalIsTest });
        if (freshMatch) {
          setSupplierEmailTo((prev) => prev.trim() ? prev : (freshMatch.email_to || ''));
          setSupplierEmailCc((prev) => prev.trim() ? prev : (freshMatch.email_cc || ''));
          if (freshMatch.contact_phone) {
            setPartyPhone((prev) => prev.trim() ? prev : freshMatch.contact_phone);
          }
        }
      }).catch(() => { });
    } else if (cleanInitSupplier) {
      customerDirectoryService.loadDirectory({ isTestMode: modalIsTest }).then(() => {
        if (!isMounted) return;
        const freshCust = customerDirectoryService.findByCustomerName(cleanInitSupplier, { isTestMode: modalIsTest });
        if (freshCust) {
          setSupplierEmailTo((prev) => prev.trim() ? prev : (freshCust.email_to || ''));
          setSupplierEmailCc((prev) => prev.trim() ? prev : (freshCust.email_cc || ''));
          if (freshCust.contact_phone) {
            setPartyPhone((prev) => prev.trim() ? prev : freshCust.contact_phone);
          }
        }
      }).catch(() => { });
    }

    const matchedOptId = resolveSavedOptionId(targetReport, reportIsSupplier);
    setSelectedOption(matchedOptId);
    setScrapNeedsReorder(getItemNeedsReorder(targetReport));

    setDriverName(pickup.driver_name || targetReport.driver_name || '');
    setDriverIdType(pickup.driver_id_type || targetReport.driver_id_type || "Driver's License (LTO)");
    setDriverLicenseNo(pickup.driver_license_no || '');
    setTruckPlate(pickup.truck_plate || '');

    setWizardReports(activeBatchSnapshot);
    setInitialClaimReports(activeBatchSnapshot);
    setBundleSearchQuery('');
    setShowBundleDropdown(false);
    const savedProcessor = String(
      pickup.processed_by ||
      meta.simple_rtv_updated_by ||
      activeBatchSnapshot
        .map((r) => r?.ai_document_metadata?.supplier_pickup?.processed_by || r?.ai_document_metadata?.simple_rtv_updated_by)
        .find((v) => String(v || '').trim()) ||
      activeUser?.name ||
      ''
    ).trim();
    setProcessedBy(savedProcessor);

    const hydratedPhotos = activeBatchSnapshot.find((r) => r?.ai_document_metadata?.supplier_pickup?.photos)?.ai_document_metadata?.supplier_pickup?.photos || pickup.photos || {};
    const hydratedEntries = [];
    PICKUP_PHOTO_SLOTS.forEach((slot) => {
      const urlSet = new Set();
      const keysToCheck = Array.isArray(slot.legacyKeys) ? slot.legacyKeys : [slot.key];
      keysToCheck.forEach((k) => {
        normalizePhotoUrlArray(hydratedPhotos[k]).forEach((u) => urlSet.add(u));
      });
      Array.from(urlSet).slice(0, MAX_PHOTOS_PER_SLOT).forEach((url, idx) => {
        hydratedEntries.push({
          id: `${slot.key}-existing-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          slotKey: slot.key,
          file: null,
          previewUrl: url,
          remoteUrl: url,
          status: 'uploaded',
          isExisting: true
        });
      });
    });
    photoQueue.resetQueue(hydratedEntries);
    const existingDriveFolderId = extractGoogleDriveFolderId(
      targetReport?.google_drive_folder_id || targetReport?.google_drive_folder_url
    );
    if (existingDriveFolderId || targetReport?.google_drive_folder_url) {
      photoQueue.setSharedFolderContext({
        folderId: existingDriveFolderId || null,
        folderUrl: targetReport?.google_drive_folder_url || null
      });
    }

    const directClaimId = activeBatchSnapshot
      .map((r) => extractExistingClaimIdFromReport(r))
      .find(Boolean) || null;
    setExistingClaimNumber(directClaimId);

    // Also look up saved claims store so an existing RTV- ID is never duplicated on edit
    const rmaNumsToCheck = activeBatchSnapshot.map((r) => r.rma_number).filter(Boolean);
    if (!directClaimId && rmaNumsToCheck.length > 0) {
      supplierClaimService.getClaims().then((claims) => {
        if (!isMounted || !Array.isArray(claims)) return;
        const found = claims.find((c) =>
          Array.isArray(c.items) && c.items.some((it) => rmaNumsToCheck.includes(it.rma_number))
        );
        const foundNum = found?.claimNumber || found?.claim_number || null;
        if (foundNum) {
          setExistingClaimNumber((prev) => prev || foundNum);
        }
      }).catch(() => { });
    }

    setErrorMsg('');
    setRtvLinkFeedback('');
    setOcrNotice(null);
    setUploadProgress('');
    setSavedReport(null);
    setSavedBatchReports(null);

    const isPickedUpNow = activeBatchSnapshot.some((r) => Boolean(
      r?.ai_document_metadata?.supplier_pickup?.picked_up_at ||
      String(r?.status || '').toLowerCase() === 'picked_up'
    ));
    // Default ON for first-time pickup completion; default OFF when editing an already-emailed claim to prevent duplicate emails
    setSendPickupEmail(!isPickedUpNow);

    if (initialMode === 'pickup_form' && isPickedUpNow) {
      setShowA4Form(true);
      setStep('done');
    } else {
      setShowA4Form(false);
      setStep('choose');
    }

    return () => {
      isMounted = false;
    };
  }, [isOpen, batchKey, initialMode]);

  useEffect(() => () => clearObjectUrls(), []);

  const workingBatchReports = useMemo(
    () => (wizardReports.length > 0 ? wizardReports : rawBatchReports),
    [wizardReports, rawBatchReports]
  );

  const distinctSuppliersInBatch = useMemo(() => {
    const map = new Map();
    const addCandidate = (rawVal) => {
      if (!isRealSupplierName(rawVal) || isPendingSupplierName(rawVal)) return;
      const clean = String(rawVal).trim();
      const k = clean.toLowerCase();
      if (!map.has(k)) map.set(k, clean);
    };

    workingBatchReports.forEach((r) => {
      const cand = [
        r?.ai_document_metadata?.supplier_pickup?.supplier_name,
        r?.supplier_name,
        r?.supplierName,
        r?.supplier
      ].find((s) => isRealSupplierName(s) && !isPendingSupplierName(s));
      addCandidate(cand);
    });
    return Array.from(map.values());
  }, [workingBatchReports]);

  const wizardCurrentIsTest = useMemo(
    () => workingBatchReports.some((r) => notificationService.resolveTestModeActive(r, false)),
    [workingBatchReports]
  );

  const partyStreamIsSupplier = (workingBatchReports[0] || primaryInputReport)?.rma_type === 'supplier_outbound';
  const partyListIsTest = wizardCurrentIsTest;

  useEffect(() => {
    const syncDir = (e) => {
      const detail = e?.detail;
      if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        if (Boolean(detail.isTestMode) !== Boolean(partyListIsTest)) return;
        if (Array.isArray(detail.list)) {
          setDirectoryContacts(detail.list);
          return;
        }
      } else if (Array.isArray(detail)) {
        setDirectoryContacts(detail);
        return;
      }
      setDirectoryContacts(supplierDirectoryService.getCachedDirectory({ isTestMode: partyListIsTest }));
    };
    window.addEventListener(SUPPLIER_DIRECTORY_EVENT, syncDir);
    return () => window.removeEventListener(SUPPLIER_DIRECTORY_EVENT, syncDir);
  }, [partyListIsTest]);

  useEffect(() => {
    if (!isOpen || partyStreamIsSupplier) return;
    setCustomerDirContacts(customerDirectoryService.getCachedDirectory({ isTestMode: partyListIsTest }));
    customerDirectoryService.loadDirectory({ isTestMode: partyListIsTest }).then((list) => {
      if (Array.isArray(list)) setCustomerDirContacts(list);
    }).catch(() => { });
    const syncCustDir = () => {
      setCustomerDirContacts(customerDirectoryService.getCachedDirectory({ isTestMode: partyListIsTest }));
    };
    window.addEventListener(CUSTOMER_DIRECTORY_EVENT, syncCustDir);
    return () => window.removeEventListener(CUSTOMER_DIRECTORY_EVENT, syncCustDir);
  }, [isOpen, partyListIsTest, partyStreamIsSupplier]);

  const activeBatchIdsSet = useMemo(() => {
    return new Set(
      workingBatchReports
        .map((r) => String(r?.rma_number || r?.rmaNumber || r?.id || '').trim())
        .filter(Boolean)
    );
  }, [workingBatchReports]);

  const bundleCandidateOptions = useMemo(() => {
    if (!primaryInputReport) return [];
    const primaryStream = primaryInputReport.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
    const q = bundleSearchQuery.trim().toLowerCase();
    return (allReports || [])
      .filter((r) => {
        if (!r || isTrashedRecord(r) || isArchivedRecord(r)) return false;
        if (Boolean(isTestRecord(r)) !== Boolean(wizardCurrentIsTest)) return false;
        const rStream = r.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
        if (rStream !== primaryStream) return false;
        const key = String(r.rma_number || r.rmaNumber || r.id || '').trim();
        if (!key || activeBatchIdsSet.has(key)) return false;
        if (!q) return true;
        return (
          key.toLowerCase().includes(q) ||
          String(r.name || '').toLowerCase().includes(q) ||
          String(r.code || r.sku || '').toLowerCase().includes(q) ||
          String(r.barcode || '').toLowerCase().includes(q) ||
          String(r.supplier_name || '').toLowerCase().includes(q) ||
          String(r.store_branch || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [allReports, primaryInputReport, wizardCurrentIsTest, activeBatchIdsSet, bundleSearchQuery]);

  const activeWizardEmailType = useMemo(() => {
    if (selectedOption === 'scrap') return 'rma_scrapped';
    if (selectedOption === 'restock_good') return 'rma_restocked';
    if (selectedOption === 'supplier_exchange' || selectedOption === 'customer_exchange') {
      return 'pickup_replacement';
    }
    return 'pickup_debit_claim';
  }, [selectedOption]);

  const [wizardCustomRecipients, setWizardCustomRecipients] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    const isTestFlag = Boolean(wizardCurrentIsTest);
    const prof = notificationService.getEmailProfile(activeWizardEmailType, isTestFlag);
    const isPickupProf = activeWizardEmailType === 'pickup_debit_claim' || activeWizardEmailType === 'pickup_replacement';
    if (isPickupProf) {
      const newRmaProf = notificationService.getEmailProfile('new_rma', isTestFlag);
      const followUpExtraProf = notificationService.getEmailProfile('supplier_followup', isTestFlag);
      const mergedTo = Array.from(new Set([
        ...(prof.toList || []),
        ...(newRmaProf.toList || []),
        ...(followUpExtraProf.toList || [])
      ].filter(Boolean)));
      const mergedToSet = new Set(mergedTo);
      const mergedCc = Array.from(new Set([
        ...(prof.ccList || []),
        ...(newRmaProf.ccList || []),
        ...(followUpExtraProf.ccList || [])
      ].filter((e) => e && !mergedToSet.has(e))));
      setWizardCustomRecipients({ toList: mergedTo, ccList: mergedCc, isTestMode: isTestFlag });
    } else {
      setWizardCustomRecipients({ toList: prof.toList || [], ccList: prof.ccList || [], isTestMode: isTestFlag });
    }
  }, [isOpen, activeWizardEmailType, wizardCurrentIsTest]);

  if (!isOpen || !primaryInputReport) return null;

  const activeBatchReports = (Array.isArray(savedBatchReports) && savedBatchReports.length > 0)
    ? savedBatchReports
    : workingBatchReports;

  // Track RMAs that were originally part of this saved claim/pickup and removed via "×" so they revert to Pending on Save
  const removedClaimReports = initialClaimReports.filter((orig) => {
    const origKey = String(orig?.rma_number || orig?.rmaNumber || orig?.id || '').trim();
    if (!origKey || activeBatchIdsSet.has(origKey)) return false;
    return Boolean(
      orig?.ai_document_metadata?.supplier_pickup?.picked_up_at ||
      String(orig?.status || '').toLowerCase() === 'picked_up' ||
      extractExistingClaimIdFromReport(orig)
    );
  });

  const handlePartyNameChange = (nextVal) => {
    const prevClean = String(supplierName || '').trim().toLowerCase();
    const nextClean = String(nextVal || '').trim().toLowerCase();
    setSupplierName(nextVal);
    if (errorMsg) setErrorMsg('');
    if (!partyStreamIsSupplier) {
      const custMatch = customerDirectoryService.findByCustomerName(nextVal, { isTestMode: wizardCurrentIsTest });
      if (custMatch && (prevClean !== nextClean || !supplierEmailTo.trim())) {
        setSupplierEmailTo(custMatch.email_to || '');
        setSupplierEmailCc(custMatch.email_cc || '');
        setPartyPhone(custMatch.contact_phone || '');
      } else if (prevClean !== nextClean) {
        setPartyPhone('');
      }
      return;
    }
    const dirMatch = supplierDirectoryService.findBySupplierName(nextVal, { isTestMode: wizardCurrentIsTest });
    if (dirMatch) {
      // Always populate saved directory email & phone when selecting/changing to a known supplier
      if (prevClean !== nextClean || !supplierEmailTo.trim()) {
        setSupplierEmailTo(dirMatch.email_to || '');
        setSupplierEmailCc(dirMatch.email_cc || '');
        setPartyPhone(dirMatch.contact_phone || '');
      }
    } else if (prevClean !== nextClean) {
      setSupplierEmailTo('');
      setSupplierEmailCc('');
      setPartyPhone('');
    }
  };

  const handleAddBundledRma = (candidate) => {
    if (!candidate) return;
    const candKey = String(candidate.rma_number || candidate.rmaNumber || candidate.id || '').trim();
    if (!candKey) return;
    setWizardReports((prev) => {
      const base = prev.length > 0 ? prev : rawBatchReports;
      if (base.some((x) => String(x.rma_number || x.rmaNumber || x.id || '').trim() === candKey)) {
        return base;
      }
      return [...base, candidate];
    });
    setSavedBatchReports(null);
    setBundleSearchQuery('');
    setShowBundleDropdown(false);
    setErrorMsg('');
  };

  const handleRemoveBundledRma = (targetRmaNum) => {
    setWizardReports((prev) => {
      const base = prev.length > 0 ? prev : rawBatchReports;
      if (base.length <= 1) return base;
      return base.filter((x) => (x.rma_number || x.rmaNumber || String(x.id || '')) !== targetRmaNum);
    });
    setSavedBatchReports(null);
  };
  const activeReport = savedReport || activeBatchReports[0] || workingBatchReports[0] || primaryInputReport;
  const isConsolidatedBatch = activeBatchReports.length > 1;
  const batchRmaNumbers = activeBatchReports.map((r) => r.rma_number || r.rmaNumber || String(r.id || '')).filter(Boolean);
  const rmaNumber = activeReport.rma_number || activeReport.rmaNumber || activeReport.id || 'N/A';
  const isTest = workingBatchReports.some((r) => notificationService.resolveTestModeActive(r, false));
  const isSupplierStream = activeReport.rma_type === 'supplier_outbound';
  const optionsList = getFourOptions(isSupplierStream);

  const hasMultipleSuppliersConflict = isConsolidatedBatch && distinctSuppliersInBatch.length > 1;

  const batchSummary = activeBatchReports.length > 0
    ? getConsolidatedPickupItems({
      report: activeReport,
      reports: activeBatchReports,
      catalogProducts,
      combineIdentical: false
    })
    : { items: [], rawCount: 0, hasCombinableDuplicates: false };
  const grandBatchPieces = batchSummary.items.reduce((s, it) => s + it.totalPieces, 0);
  const grandBatchValue = batchSummary.items.reduce((s, it) => s + it.lineTotal, 0);

  const missingPriceItems = findMissingUnitPriceItems(activeBatchReports, catalogProducts);
  const hasMissingPrices = missingPriceItems.length > 0;
  const linkedStreamInfo = resolveLinkedResolutionPair(activeBatchReports, allReports);
  const linkedCounterpartReports = isSupplierStream
    ? linkedStreamInfo.customerReports
    : linkedStreamInfo.supplierReports;
  const activeAccountingFormLabel = !isSupplierStream
    ? (selectedOption === 'customer_exchange' ? 'Customer Replacement Form' : 'Customer Credit Memo Form')
    : (selectedOption === 'supplier_exchange' ? 'Supplier Replacement Form' : 'Supplier Debit Claim Form');

  const handleInlinePricesPatched = (patchedRows = []) => {
    const list = Array.isArray(patchedRows) ? patchedRows.filter(Boolean) : [];
    if (list.length === 0) return;

    const mergeList = (arr) => {
      if (!Array.isArray(arr)) return arr;
      return arr.map((r) => {
        const match = list.find((p) => {
          const idMatch = r?.id && p?.id && String(r.id) === String(p.id);
          const rmaMatch = !p?.id && r?.rma_number && p?.rma_number && String(r.rma_number) === String(p.rma_number) && (!p.rma_type || r.rma_type === p.rma_type);
          return idMatch || rmaMatch;
        });
        return match ? { ...r, price: match.price, price_with_vat: match.price_with_vat, audit_trail: match.audit_trail || r.audit_trail } : r;
      });
    };

    setWizardReports((prev) => mergeList(prev.length > 0 ? prev : rawBatchReports));
    setSavedBatchReports((prev) => (Array.isArray(prev) ? mergeList(prev) : prev));
    setSavedReport((prev) => {
      if (!prev) return prev;
      const merged = mergeList([prev]);
      return merged[0] || prev;
    });
    setErrorMsg('');
    onUnitPricesPatched?.(list);
  };

  const handleOpenAccountingFormSafely = () => {
    if (hasMissingPrices) {
      const missingSummary = missingPriceItems.map((m) => `${m.rmaNumber} (${m.name})`).join(', ');
      setErrorMsg(`Unit Price Required: Please enter a Unit Price greater than ₱0.00 before releasing the ${existingFormLabel} for: ${missingSummary}`);
      return;
    }
    setErrorMsg('');
    setShowA4Form(true);
  };

  const currentOutcome = formatFourChoiceOutcome(activeReport);
  const isAlreadyPickedUp = currentOutcome.isPickedUp;
  const supplierMissing = isPendingSupplierName(supplierName);
  const effectiveClaimNumber =
    existingClaimNumber ||
    currentOutcome.claimNumber ||
    activeBatchReports.map((r) => extractExistingClaimIdFromReport(r)).find(Boolean) ||
    null;

  const handleSelectPhotos = (slotKey, filesInput) => {
    const incomingFiles = filesInput instanceof File
      ? [filesInput]
      : Array.from(filesInput || []).filter((f) => Boolean(f));
    if (incomingFiles.length === 0) return;

    const slotObj = PICKUP_PHOTO_SLOTS.find((s) => s.key === slotKey);
    const wasSlotEmpty = photoQueue.getSlotItems(slotKey).length === 0;
    const { added, skipped, limitReason } = photoQueue.enqueueFiles(incomingFiles, slotKey);

    if (added.length === 0 && skipped > 0) {
      setErrorMsg(
        limitReason === 'slot_limit'
          ? `Maximum ${MAX_PHOTOS_PER_SLOT} photos allowed for "${slotObj?.title || slotKey}". Remove a photo to add another.`
          : `Maximum ${MAX_TOTAL_PICKUP_PHOTOS} total pickup photos reached across all 5 categories. Remove a photo first.`
      );
      return;
    }
    if (skipped > 0) {
      setErrorMsg(
        `Maximum ${MAX_PHOTOS_PER_SLOT} photos per slot (${MAX_TOTAL_PICKUP_PHOTOS} total). Added ${added.length} photo(s); ${skipped} extra photo(s) were skipped.`
      );
    } else {
      setErrorMsg('');
    }

    const firstAcceptedFile = added[0]?.file;
    if (!firstAcceptedFile) return;

    // Non-blocking Gemini AI Vision OCR on first ID photo when Driver Name & ID # are empty
    if (
      slotKey === 'driver_license_front' &&
      wasSlotEmpty &&
      !driverName.trim() &&
      !driverLicenseNo.trim()
    ) {
      setIsScanningId(true);
      setOcrNotice({ type: 'info', text: 'Reading Driver Name, Valid ID Type & ID # from photo...' });
      catalogService.inspectDriverLicense(firstAcceptedFile)
        .then((res) => {
          if (res?.id_type && res.id_type !== 'Unknown') {
            setDriverIdType(String(res.id_type).trim());
          }
          if (res?.driver_name) {
            setDriverName((prev) => prev.trim() || res.driver_name.trim());
          }
          if (res?.license_number) {
            setDriverLicenseNo((prev) => prev.trim() || res.license_number.trim());
          }
          if (res?.driver_name || res?.license_number) {
            const detectedLabel = res?.id_type && res.id_type !== 'Unknown' ? `${res.id_type}: ` : '';
            setOcrNotice({
              type: 'success',
              text: `Auto-filled from ${detectedLabel}${res.driver_name || 'Name n/a'}${res.license_number ? ` • ID # ${res.license_number}` : ''}`
            });
          } else {
            setOcrNotice({
              type: 'warn',
              text: res?.rejection_reason || 'Photo saved! Could not read ID text clearly — please select ID Type and enter Name & ID # below.'
            });
          }
        })
        .catch((err) => {
          console.warn('Valid ID OCR warning:', err);
          setOcrNotice({
            type: 'warn',
            text: 'Photo saved! Auto-read unavailable right now — please select Valid ID Type and enter Name & ID # below.'
          });
        })
        .finally(() => setIsScanningId(false));
    }

    // Non-blocking Gemini AI Vision OCR on first Truck Plate photo when Truck Plate is empty
    if (
      slotKey === 'truck_plate' &&
      wasSlotEmpty &&
      !truckPlate.trim()
    ) {
      setIsScanningPlate(true);
      setOcrNotice({ type: 'info', text: 'Reading Delivery Truck Plate Number from photo...' });
      catalogService.inspectTruckPlate(firstAcceptedFile)
        .then((res) => {
          if (res?.is_valid_plate !== false && res?.plate_number) {
            const cleanPlate = String(res.plate_number).trim().toUpperCase();
            setTruckPlate((prev) => prev.trim() || cleanPlate);
            setOcrNotice({
              type: 'success',
              text: `Auto-filled Truck Plate #: ${cleanPlate}${res?.vehicle_type && res.vehicle_type !== 'Unknown' ? ` (${res.vehicle_type})` : ''}`
            });
          } else {
            setOcrNotice({
              type: 'warn',
              text: res?.rejection_reason || 'Photo saved! Could not read truck plate clearly — please enter Truck Plate Number manually below.'
            });
          }
        })
        .catch((err) => {
          console.warn('Truck Plate OCR warning:', err);
          setOcrNotice({
            type: 'warn',
            text: 'Photo saved! Truck plate auto-read unavailable right now — please enter Truck Plate Number manually below.'
          });
        })
        .finally(() => setIsScanningPlate(false));
    }
  };

  const handleRemovePhoto = (_slotKey, photoId) => {
    setErrorMsg('');
    photoQueue.removeItem(photoId);
  };

  const handleSaveSimpleDecision = async (optionId, waitOnly = false) => {
    setErrorMsg('');
    const opt = optionsList.find((o) => o.id === optionId);
    if (!opt) return;

    if (workingBatchReports.length === 0 || batchSummary.items.length === 0) {
      setErrorMsg('Please select at least 1 item to include from the RMA(s) before continuing.');
      return;
    }

    const cleanSupplier = supplierName.trim();
    if (opt.needsPickupForm && !cleanSupplier) {
      setErrorMsg(
        isSupplierStream
          ? 'Please type or choose the Supplier Company Name first.'
          : 'Please type or enter the Customer / Store Branch Name first.'
      );
      return;
    }

    if (opt.needsPickupForm && hasMultipleSuppliersConflict && !confirmUnifySupplier) {
      setErrorMsg(
        isSupplierStream
          ? `Single-Supplier Guard: Bundled RMAs come from different suppliers (${distinctSuppliersInBatch.join(', ')}). Check "Unify supplier across all bundled RMAs" below or go back and filter to one supplier.`
          : `Single-Customer Guard: Bundled RMAs come from different customers/branches (${distinctSuppliersInBatch.join(', ')}). Check "Unify customer across all bundled RMAs" below or go back and filter to one customer.`
      );
      return;
    }

    // If Debit Claim or Replacement and staff chose "Driver Is Here Now" / "Edit Pickup"
    if (opt.needsPickupForm && !waitOnly) {
      setSelectedOption(optionId);
      setStep('pickup');
      return;
    }

    const cleanProcessedBy = processedBy.trim();
    if (!cleanProcessedBy) {
      setErrorMsg('Please enter "Processed By (Staff Full Name)" before saving this decision.');
      return;
    }

    const effectiveSupplier = cleanSupplier || activeReport.supplier_name || 'Pending Assignment';
    const nowIso = new Date().toISOString();

    setIsSaving(true);
    setUploadProgress(
      isConsolidatedBatch
        ? `Updating ${activeBatchReports.length} bundled RMAs...`
        : 'Saving your decision...'
    );
    try {
      const nextStatus = opt.needsPickupForm
        ? (isSupplierStream ? 'vendor_claimed' : 'under_inspection')
        : 'under_inspection';

      let nextLocation = isSupplierStream ? 'Supplier Return Area (RTV)' : 'Receiving Area';
      if (optionId === 'scrap') {
        nextLocation = 'Disposal / Scrap Area';
      } else if (optionId === 'restock_good') {
        nextLocation = 'Good Stock Area';
      }

      const auditDetail = optionId === 'scrap'
        ? ` [Re-Order: ${scrapNeedsReorder ? 'YES' : 'NO'}]`
        : (waitOnly ? ' (waiting for driver)' : '');

      const dbUpdatedList = [];
      const targetsToSave = workingBatchReports;
      for (let i = 0; i < targetsToSave.length; i++) {
        const rep = targetsToSave[i];

        if (isConsolidatedBatch) {
          setUploadProgress(`Updating RMA ${i + 1} of ${targetsToSave.length} (${rep.rma_number})...`);
        }
        const repMeta = (rep.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
          ? rep.ai_document_metadata
          : {};
        const repPickup = (repMeta.supplier_pickup && typeof repMeta.supplier_pickup === 'object')
          ? repMeta.supplier_pickup
          : {};

        const updatedPickup = (Object.keys(repPickup).length > 0 || supplierEmailTo.trim() || supplierEmailCc.trim() || isConsolidatedBatch || (!isSupplierStream && cleanSupplier))
          ? {
            ...repPickup,
            disposition: optionId,
            disposition_label: opt.title,
            ...(isSupplierStream
              ? {
                supplier_name: effectiveSupplier,
                supplier_email_to: supplierEmailTo.trim(),
                supplier_email_cc: supplierEmailCc.trim()
              }
              : {
                supplier_name: '',
                customer_name: cleanSupplier || repPickup.customer_name || rep.store_branch || '',
                customer_email_to: supplierEmailTo.trim(),
                customer_email_cc: supplierEmailCc.trim(),
                supplier_email_to: '',
                supplier_email_cc: ''
              }),
            ...(isConsolidatedBatch ? { consolidated_rma_numbers: batchRmaNumbers } : {}),
            picked_up_at: null,
            updated_at: nowIso,
            processed_by: cleanProcessedBy,
            ...(isSupplierStream
              ? {}
              : {
                finance_head: getSignatorySettings({ isTestMode: Boolean(wizardCurrentIsTest || isTestRecord(rep)) }).financeHead,
                warehouse_head: getSignatorySettings({ isTestMode: Boolean(wizardCurrentIsTest || isTestRecord(rep)) }).warehouseHead
              })
          }
          : undefined;

        const metadataPatch = {
          simple_rtv_disposition: optionId,
          simple_rtv_label: opt.title,
          simple_rtv_updated_at: nowIso,
          simple_rtv_updated_by: cleanProcessedBy,
          needs_reorder: optionId === 'scrap' ? Boolean(scrapNeedsReorder) : false
        };
        if (updatedPickup) {
          metadataPatch.supplier_pickup = updatedPickup;
        }

        const updated = await catalogService.saveSimpleSupplierRtvDisposition(rep, {
          disposition: optionId,
          status: nextStatus,
          warehouse_location: nextLocation,
          ...(isSupplierStream ? { supplier_name: effectiveSupplier } : {}),
          actorName: cleanProcessedBy,
          inspected_by: cleanProcessedBy,
          clearWorkflowResolution: true,
          auditAction: isConsolidatedBatch ? 'CONSOLIDATED_4CHOICE_DECISION' : 'SIMPLE_4CHOICE_DECISION',
          auditNote: `Staff selected "${opt.title}"${auditDetail}${isConsolidatedBatch ? ` [Consolidated: ${targetsToSave.length} RMAs]` : ''}`,
          metadataPatch
        });
        dbUpdatedList.push(updated);
      }

      setEmailWarning('');
      if (optionId === 'scrap' || optionId === 'restock_good') {
        setUploadProgress(
          isConsolidatedBatch
            ? `Sending ONE consolidated email for ${dbUpdatedList.length} RMAs...`
            : 'Sending lifecycle email notification...'
        );
        try {
          const lifeRes = await notificationService.sendRmaLifecycleNotification({
            eventType: optionId === 'scrap' ? 'scrapped' : 'restocked',
            report: dbUpdatedList[0],
            reports: dbUpdatedList,
            allReports,
            catalogProducts,
            actorName: cleanProcessedBy,
            isTestMode: isTest,
            customRecipients: wizardCustomRecipients,
            customRecipientsIsTest: isTest
          });
          if (!lifeRes || lifeRes.success !== true) {
            setEmailWarning(`Saved successfully, but the email notification failed: ${lifeRes?.error || 'Unknown email error'}`);
          }
        } catch (mailErr) {
          console.warn('Non-blocking error sending 4-Choice lifecycle email:', mailErr);
          setEmailWarning(`Saved successfully, but the email notification failed: ${mailErr?.message || 'Unknown email error'}`);
        }
      }

      setSavedReport(dbUpdatedList[0]);
      setSavedBatchReports(dbUpdatedList);
      setStep('done');
      onSuccess?.(dbUpdatedList.length > 1 ? dbUpdatedList : dbUpdatedList[0]);
    } catch (err) {
      console.error('Failed saving 4-Choice decision:', err);
      setErrorMsg(err?.message || 'Could not save choice. Please try again.');
    } finally {
      setIsSaving(false);
      setUploadProgress('');
    }
  };

  const handleCompletePickupAndGenerateForm = async () => {
    setErrorMsg('');
    if (workingBatchReports.length === 0 || batchSummary.items.length === 0) {
      setErrorMsg(
        isSupplierStream
          ? 'Please select at least 1 RMA to include on the Debit Claim / Replacement Form before continuing.'
          : 'Please select at least 1 RMA to include on the Credit Memo / Replacement Form before continuing.'
      );
      return;
    }
    const cleanProcessedBy = processedBy.trim();
    if (!cleanProcessedBy) {
      setErrorMsg('Please enter "Processed By (Staff Full Name)" before completing pickup verification.');
      return;
    }

    const cleanSupplier = supplierName.trim();
    if (!cleanSupplier) {
      setErrorMsg(
        isSupplierStream
          ? 'Please type or select the Supplier Company Name.'
          : 'Please type or enter the Customer / Store Branch Name.'
      );
      return;
    }

    if (hasMultipleSuppliersConflict && !confirmUnifySupplier) {
      setErrorMsg(
        isSupplierStream
          ? `Single-Supplier Guard: Bundled RMAs come from different suppliers (${distinctSuppliersInBatch.join(', ')}). Check "Unify supplier across all bundled RMAs" or go back and filter to one supplier.`
          : `Single-Customer Guard: Bundled RMAs come from different customers/branches (${distinctSuppliersInBatch.join(', ')}). Check "Unify customer across all bundled RMAs" or go back and filter to one customer.`
      );
      return;
    }

    if (hasMissingPrices) {
      const missingSummary = missingPriceItems.map((m) => `${m.rmaNumber} (${m.name})`).join(', ');
      setErrorMsg(`Unit Price Required: Enter a Unit Price greater than ₱0.00 before releasing the ${activeAccountingFormLabel} for: ${missingSummary}`);
      return;
    }

    const cleanEmailTo = supplierEmailTo.trim();
    const cleanEmailCc = supplierEmailCc.trim();
    const cleanPartyPhone = normalizePhMobileNumber(partyPhone);
    if (partyPhone.trim() && !cleanPartyPhone) {
      setErrorMsg('Invalid Philippine mobile number. Use 09XXXXXXXXX or +639XXXXXXXXX (or leave blank).');
      return;
    }

    if (isSupplierStream) {
      const oversizedSlots = PICKUP_PHOTO_SLOTS.filter((slot) => (photoSlots[slot.key] || []).length > MAX_PHOTOS_PER_SLOT);
      if (oversizedSlots.length > 0) {
        setErrorMsg(`Maximum ${MAX_PHOTOS_PER_SLOT} photos allowed per category (${oversizedSlots.map((s) => s.title).join(', ')}).`);
        return;
      }

      const totalPhotosSelected = PICKUP_PHOTO_SLOTS.reduce(
        (sum, slot) => sum + (Array.isArray(photoSlots[slot.key]) ? photoSlots[slot.key].length : 0),
        0
      );
      if (totalPhotosSelected > MAX_TOTAL_PICKUP_PHOTOS) {
        setErrorMsg(`Maximum ${MAX_TOTAL_PICKUP_PHOTOS} total pickup photos allowed across all 5 categories.`);
        return;
      }

      if (!driverName.trim()) {
        setErrorMsg("Please enter the Driver's / Representative's Full Name (from their valid gov't/legal ID).");
        return;
      }
      if (!truckPlate.trim()) {
        setErrorMsg('Please enter the Truck Plate Number.');
        return;
      }
    }

    setIsSaving(true);
    try {
      let currentFolderId = extractGoogleDriveFolderId(
        activeReport.google_drive_folder_id || activeReport.google_drive_folder_url
      );
      let currentFolderUrl = activeReport.google_drive_folder_url || '';

      const uploadedUrlMap = {};
      const newPhotoUrls = [];
      if (isSupplierStream) {
        if (photoQueue.hasPending) {
          setUploadProgress(`Finishing ${photoQueue.pendingCount} photo upload(s)...`);
        }
        const settled = await photoQueue.waitForPending();
        if (settled.failedCount > 0) {
          throw new Error(
            `${settled.failedCount} photo(s) failed to upload. Tap "Retry" on the failed thumbnail(s) or remove them, then save again.`
          );
        }
        if (!currentFolderId && settled.folderId) currentFolderId = settled.folderId;
        if (!currentFolderUrl && settled.folderUrl) currentFolderUrl = settled.folderUrl;

        PICKUP_PHOTO_SLOTS.forEach((slot) => {
          const slotItems = settled.items.filter((it) => it.slotKey === slot.key && it.remoteUrl);
          uploadedUrlMap[slot.key] = slotItems.map((it) => it.remoteUrl);
          slotItems.forEach((it) => {
            if (!it.isExisting && it.remoteUrl) {
              newPhotoUrls.push(it.remoteUrl);
            }
          });
        });
      }

      PICKUP_PHOTO_SLOTS.forEach((slot) => {
        uploadedUrlMap[slot.key] = (uploadedUrlMap[slot.key] || []).filter(Boolean);
      });
      const totalSavedPhotosCount = PICKUP_PHOTO_SLOTS.reduce(
        (sum, slot) => sum + (uploadedUrlMap[slot.key]?.length || 0),
        0
      );

      const activeOpt = optionsList.find((o) => o.id === selectedOption) || optionsList[0];
      const existingMeta = (activeReport.ai_document_metadata && typeof activeReport.ai_document_metadata === 'object')
        ? activeReport.ai_document_metadata
        : {};
      const existingPickup = (existingMeta.supplier_pickup && typeof existingMeta.supplier_pickup === 'object')
        ? existingMeta.supplier_pickup
        : {};

      // Reuse existing RTV- / BUF- ref if any bundled RMA already belongs to a claim
      const selectedItemOwnClaim = workingBatchReports
        .map((sr) => extractExistingClaimIdFromReport(sr))
        .find(Boolean) || null;
      let resolvedClaimNumber = effectiveClaimNumber || existingPickup.claim_number || selectedItemOwnClaim || null;
      const shouldPersistSupplierClaim =
        isSupplierStream && (
          activeOpt.id === 'supplier_credit' ||
          activeOpt.id === 'supplier_exchange' ||
          isConsolidatedBatch
        );

      let existingClaimsList = null;
      if (shouldPersistSupplierClaim && !resolvedClaimNumber) {
        setUploadProgress('Checking existing claim records...');
        existingClaimsList = await supplierClaimService.getClaims();
        const existingInStore = (existingClaimsList || []).find((c) =>
          Array.isArray(c.items) && c.items.some((it) => batchRmaNumbers.includes(it.rma_number))
        );
        if (existingInStore) {
          resolvedClaimNumber = existingInStore.claimNumber || existingInStore.claim_number;
        } else {
          resolvedClaimNumber = supplierClaimService.generateRtvId(existingClaimsList || [], isTest);
        }
      } else if (!isSupplierStream && activeOpt.id === 'customer_exchange' && !resolvedClaimNumber) {
        resolvedClaimNumber = supplierClaimService.generateBufferId([...allReports, ...workingBatchReports], isTest);
      } else if (!isSupplierStream && activeOpt.id === 'customer_credit' && !resolvedClaimNumber) {
        resolvedClaimNumber = creditMemoService.generateCreditMemoNumber(0, isTest);
      }

      if (resolvedClaimNumber) {
        setExistingClaimNumber(resolvedClaimNumber);
      }

      const targetsToSave = workingBatchReports;
      setUploadProgress(
        isConsolidatedBatch
          ? `Synchronizing ${targetsToSave.length} bundled RMAs (${resolvedClaimNumber || rmaNumber})...`
          : 'Saving pickup verification & generating Letter form...'
      );
      const nowIso = new Date().toISOString();
      const pickedUpAtIso = existingPickup.picked_up_at || nowIso;

      const dbUpdatedList = [];
      const firstTimeSupplierPickupIds = new Set();
      for (let idx = 0; idx < targetsToSave.length; idx++) {
        const rep = targetsToSave[idx];
        const repMeta = (rep.ai_document_metadata && typeof rep.ai_document_metadata === 'object')
          ? rep.ai_document_metadata
          : {};
        const repPickup = (repMeta.supplier_pickup && typeof repMeta.supplier_pickup === 'object')
          ? repMeta.supplier_pickup
          : {};
        const repFollowUp = (repMeta.follow_up && typeof repMeta.follow_up === 'object')
          ? repMeta.follow_up
          : {};
        const isFirstTimeSupplierPickup = Boolean(
          isSupplierStream &&
          sendPickupEmail &&
          !repPickup.picked_up_at &&
          !repFollowUp.case_closed_email_sent_at
        );
        if (isFirstTimeSupplierPickup) {
          firstTimeSupplierPickupIds.add(rep.id);
        }

        const pickupPayload = {
          ...repPickup,
          disposition: activeOpt.id,
          disposition_label: activeOpt.title,
          claim_number: resolvedClaimNumber || null,
          consolidated_rma_numbers: batchRmaNumbers,
          ...(isSupplierStream
            ? {
              supplier_name: cleanSupplier,
              supplier_email_to: cleanEmailTo,
              supplier_email_cc: cleanEmailCc,
              supplier_phone: cleanPartyPhone,
              driver_name: driverName.trim(),
              driver_id_type: driverIdType.trim() || "Driver's License (LTO)",
              driver_license_no: driverLicenseNo.trim(),
              truck_plate: truckPlate.trim().toUpperCase(),
              photos: uploadedUrlMap
            }
            : {
              supplier_name: '',
              customer_name: cleanSupplier,
              customer_email_to: cleanEmailTo,
              customer_email_cc: cleanEmailCc,
              customer_phone: cleanPartyPhone,
              supplier_email_to: '',
              supplier_email_cc: '',
              driver_name: '',
              driver_id_type: '',
              driver_license_no: '',
              truck_plate: '',
              photos: {}
            }),
          drive_folder_id: currentFolderId || null,
          drive_folder_url: currentFolderUrl || null,
          picked_up_at: repPickup.picked_up_at || pickedUpAtIso,
          updated_at: nowIso,
          processed_by: cleanProcessedBy,
          ...(isSupplierStream
            ? {}
            : {
              finance_head: getSignatorySettings({ isTestMode: Boolean(wizardCurrentIsTest || isTestRecord(rep)) }).financeHead,
              warehouse_head: getSignatorySettings({ isTestMode: Boolean(wizardCurrentIsTest || isTestRecord(rep)) }).warehouseHead
            })
        };

        const nextLocation = isSupplierStream ? 'Supplier Return Area (RTV)' : 'Customer Return Area';
        const customerAuditNote = `${repPickup.picked_up_at ? 'Updated' : 'Finalized'} "${activeOpt.title}" for ${cleanSupplier}${resolvedClaimNumber ? ` [${resolvedClaimNumber}]` : ''}${isConsolidatedBatch ? ` (Consolidated: ${batchRmaNumbers.length} RMAs)` : ''} — Processed by ${cleanProcessedBy}.`;
        const supplierAuditNote = `${repPickup.picked_up_at ? 'Updated' : 'Picked up by'} ${driverName.trim()} (Plate ${truckPlate.trim().toUpperCase()}) for "${activeOpt.title}"${resolvedClaimNumber ? ` [${resolvedClaimNumber}]` : ''}${isConsolidatedBatch ? ` (Consolidated: ${batchRmaNumbers.length} RMAs)` : ''} with ${totalSavedPhotosCount} Drive photo(s) archived.`;
        const updatedRep = await catalogService.saveSimpleSupplierRtvDisposition(rep, {
          disposition: activeOpt.id,
          status: 'picked_up',
          warehouse_location: nextLocation,
          ...(isSupplierStream ? { supplier_name: cleanSupplier } : {}),
          actorName: cleanProcessedBy,
          inspected_by: cleanProcessedBy,
          clearWorkflowResolution: true,
          google_drive_folder_id: currentFolderId || null,
          google_drive_folder_url: currentFolderUrl || null,
          appendPhotoUrls: newPhotoUrls,
          auditAction: repPickup.picked_up_at ? 'PICKUP_DETAILS_UPDATED' : (isSupplierStream ? 'SUPPLIER_DRIVER_PICKUP_VERIFIED' : 'CUSTOMER_RESOLUTION_FINALIZED'),
          auditNote: isSupplierStream ? supplierAuditNote : customerAuditNote,
          markCaseClosedEmailSent: isFirstTimeSupplierPickup,
          metadataPatch: {
            simple_rtv_disposition: activeOpt.id,
            simple_rtv_label: activeOpt.title,
            simple_rtv_updated_at: pickupPayload.picked_up_at,
            simple_rtv_updated_by: cleanProcessedBy,
            needs_reorder: false,
            supplier_pickup: pickupPayload,
            ...(isSupplierStream ? {
              follow_up: {
                ...(repMeta.follow_up && typeof repMeta.follow_up === 'object' ? repMeta.follow_up : {}),
                supplier_name: cleanSupplier,
                supplier_email_to: cleanEmailTo,
                supplier_email_cc: cleanEmailCc,
                supplier_phone: cleanPartyPhone,
                supplier_email_cleared: !cleanEmailTo && !cleanEmailCc
              }
            } : {})
          }
        });
        dbUpdatedList.push(updatedRep);
      }

      // Automatically revert any RMAs that were removed from this claim during edit back to Pending
      if (removedClaimReports.length > 0) {
        setUploadProgress(`Reverting ${removedClaimReports.length} removed RMA(s) back to Pending...`);
        for (const rem of removedClaimReports) {
          try {
            await catalogService.resetReportToPending(
              rem.id,
              rem.rma_number || rem.rmaNumber,
              cleanProcessedBy,
              {
                reasonNote: `Removed from ${resolvedClaimNumber || 'pickup claim'} during edit by ${cleanProcessedBy} — automatically reverted to Pending.`
              }
            );
          } catch (resetErr) {
            console.warn(`Could not auto-revert removed RMA ${rem.rma_number}:`, resetErr?.message || resetErr);
          }
        }
      }

      // Persist ONE consolidated Claim record containing STRICTLY the remaining standalone RMAs
      if ((shouldPersistSupplierClaim || resolvedClaimNumber) && isSupplierStream && resolvedClaimNumber) {
        const claimItems = dbUpdatedList.map((rep) => {
          const repRma = rep.rma_number || rep.rmaNumber;
          const calc = computeItemPiecesAndValue(rep, catalogProducts);
          return {
            ...rep,
            rma_number: repRma,
            supplier_name: cleanSupplier,
            quantity: calc.rawQty || Number(rep.quantity) || 1,
            price: calc.recordedUnitPrice,
            price_with_vat: calc.recordedUnitPrice
          };
        });
        const totalUnits = claimItems.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
        const totalClaimAmt = claimItems.reduce((sum, it) => {
          const calc = computeItemPiecesAndValue(it, catalogProducts);
          return sum + calc.lineTotal;
        }, 0);

        await supplierClaimService.saveClaim({
          claimNumber: resolvedClaimNumber,
          supplierName: cleanSupplier,
          generatedBy: cleanProcessedBy,
          items: claimItems,
          totalQuantity: totalUnits,
          totalClaimAmount: totalClaimAmt,
          notes: isTest
            ? `[TEST_MODE] Sandbox${isConsolidatedBatch ? ' Consolidated' : ''} RTV Claim (${batchRmaNumbers.length} RMAs)`
            : (isConsolidatedBatch ? `Consolidated Claim (${batchRmaNumbers.length} RMAs): ${batchRmaNumbers.join(', ')}` : ''),
          isTest,
          preserveReportFields: true
        });

        const tag = `[RTV: ${resolvedClaimNumber}]`;
        for (let i = 0; i < dbUpdatedList.length; i++) {
          const curNotes = String(dbUpdatedList[i]?.notes || '');
          if (!curNotes.includes(tag)) {
            dbUpdatedList[i] = {
              ...dbUpdatedList[i],
              notes: curNotes ? `${curNotes}\n${tag}` : tag
            };
          }
        }
      }

      const isExchangeOutcome =
        activeOpt.id === 'supplier_exchange' ||
        activeOpt.id === 'customer_exchange';

      // Sync contact phone & emails back to active-mode Supplier / Customer Directory (non-blocking)
      if (cleanSupplier && (cleanEmailTo || cleanEmailCc || cleanPartyPhone)) {
        if (isSupplierStream) {
          supplierDirectoryService.upsertFromSubmission(
            {
              supplier_name: cleanSupplier,
              supplier_email_to: cleanEmailTo,
              supplier_email_cc: cleanEmailCc,
              contact_phone: cleanPartyPhone
            },
            { isTestMode: isTest }
          ).catch(() => {});
        } else {
          customerDirectoryService.upsertFromSubmission(
            {
              customer_name: cleanSupplier,
              email_to: cleanEmailTo,
              email_cc: cleanEmailCc,
              contact_phone: cleanPartyPhone
            },
            { isTestMode: isTest }
          ).catch(() => {});
        }
      }

      setEmailWarning('');
      if (sendPickupEmail) {
        setUploadProgress(
          isConsolidatedBatch
            ? `Generating consolidated PDF & emailing for ${dbUpdatedList.length} RMAs...`
            : 'Generating PDF form & dispatching email notification...'
        );
        let pickupSmsDispatched = false;
        const emailWarnings = [];
        try {
          const pickupEmailRes = await notificationService.sendRmaLifecycleNotification({
            eventType: isExchangeOutcome ? 'pickup_replacement' : 'pickup_debit_claim',
            report: dbUpdatedList[0],
            reports: dbUpdatedList,
            allReports,
            catalogProducts,
            actorName: cleanProcessedBy,
            isTestMode: isTest,
            customRecipients: wizardCustomRecipients,
            customRecipientsIsTest: isTest,
            explicitExternalTo: cleanEmailTo,
            explicitExternalCc: cleanEmailCc,
            explicitContactPhone: cleanPartyPhone,
            hasExplicitExternalOverride: true
          });
          if (!pickupEmailRes || pickupEmailRes.success !== true) {
            emailWarnings.push(`Pickup email failed: ${pickupEmailRes?.error || 'Email service did not confirm delivery'}`);
          }
          if (pickupEmailRes?.smsResult) {
            setSmsOutcome(pickupEmailRes.smsResult);
          }
          if (pickupEmailRes?.smsResult && !pickupEmailRes.smsResult.skipped) {
            pickupSmsDispatched = true;
            if (dbUpdatedList[0]) {
              catalogService.appendSmsAuditEntry(
                dbUpdatedList[0],
                pickupEmailRes.smsResult,
                cleanProcessedBy
              ).catch(() => {});
            }
          }
        } catch (mailErr) {
          console.warn('Non-blocking error sending pickup notification email:', mailErr);
          emailWarnings.push(`Pickup email failed: ${mailErr?.message || 'Unexpected error'}`);
        }

        // Step 4 (RMA Closed): Send Thank You / Case Closed email once on first-time Supplier RTV pickup
        // (Skip second SMS fallback if pickup resolution already dispatched SMS for this handover.)
        if (isSupplierStream && firstTimeSupplierPickupIds.size > 0) {
          const newlyClosedReps = dbUpdatedList.filter((r) => firstTimeSupplierPickupIds.has(r.id));
          for (const closedRep of newlyClosedReps) {
            try {
              const closeRes = await notificationService.sendCaseClosedThankYouEmail({
                report: closedRep,
                allReports,
                catalogProducts,
                actorName: cleanProcessedBy,
                pickedUpBy: driverName.trim() || cleanProcessedBy,
                closeReason: `${activeOpt.title}${resolvedClaimNumber ? ` (${resolvedClaimNumber})` : ''}`,
                isTestMode: isTest,
                skipSmsFallback: pickupSmsDispatched,
                explicitExternalTo: cleanEmailTo,
                explicitExternalCc: cleanEmailCc,
                explicitContactPhone: cleanPartyPhone,
                hasExplicitExternalOverride: true
              });
              if (!closeRes || closeRes.success !== true) {
                emailWarnings.push(`Case Closed email (${closedRep.rma_number || closedRep.id}) failed: ${closeRes?.error || 'Email service did not confirm delivery'}`);
              }
              if (!pickupSmsDispatched && closeRes?.smsResult && !closeRes.smsResult.skipped) {
                catalogService.appendSmsAuditEntry(closedRep, closeRes.smsResult, cleanProcessedBy).catch(() => {});
              }
            } catch (closeMailErr) {
              console.warn('Non-blocking error sending Step 4 Case Closed Thank You email:', closeMailErr);
              emailWarnings.push(`Case Closed email (${closedRep.rma_number || closedRep.id}) failed: ${closeMailErr?.message || 'Unexpected error'}`);
            }
          }
        }
        if (emailWarnings.length > 0) {
          setEmailWarning(`Record saved, but email delivery had an issue: ${emailWarnings.join(' | ')}`);
        }
      }

      setInitialClaimReports(dbUpdatedList);
      setSavedReport(dbUpdatedList[0]);
      setSavedBatchReports(dbUpdatedList);
      setStep('done');
      setShowA4Form(true);
      onSuccess?.(dbUpdatedList.length > 1 ? dbUpdatedList : dbUpdatedList[0]);
    } catch (err) {
      console.error('Pickup verification failed:', err);
      setErrorMsg(err?.message || 'Failed to upload photos or save pickup verification. Please try again.');
    } finally {
      setIsSaving(false);
      setUploadProgress('');
    }
  };

  const completedPhotoCount = PICKUP_PHOTO_SLOTS.filter((s) => Array.isArray(photoSlots[s.key]) && photoSlots[s.key].length > 0).length;
  const totalPhotoCount = photoQueue.items.length;
  const newPendingPhotoCount = photoQueue.pendingCount;
  const processedByMissing = !processedBy.trim();
  const chosenOptionObj = optionsList.find((o) => o.id === selectedOption);
  const existingFormLabel = !isSupplierStream
    ? (currentOutcome.formType === 'replacement' ? 'Replacement Form' : 'Credit Memo Form')
    : (currentOutcome.formType === 'replacement' ? 'Replacement Form' : 'Debit Claim Form');
  const activePartySuggestions = isSupplierStream ? supplierSuggestions : customerBranchSuggestions;
  const linkedSupplierRtvNumber =
    activeReport?.ai_document_metadata?.linked_supplier_rtv?.rma_number ||
    activeBatchReports.map((r) => r?.ai_document_metadata?.linked_supplier_rtv?.rma_number).find(Boolean) ||
    '';
  const allBatchLinkedToRtv =
    !isSupplierStream &&
    activeBatchReports.length > 0 &&
    activeBatchReports.every((r) => Boolean(r?.ai_document_metadata?.linked_supplier_rtv?.rma_number));

  const handleForwardToSupplierRtv = async () => {
    if (isSupplierStream || isForwardingToRtv) return;
    const unlinked = activeBatchReports.filter((r) => !r?.ai_document_metadata?.linked_supplier_rtv?.rma_number);
    if (unlinked.length === 0) return;
    setIsForwardingToRtv(true);
    setErrorMsg('');
    setRtvLinkFeedback('');
    try {
      const { createdSupplierRmas, updatedCustomerRmas } = await catalogService.forwardCustomerRmaToSupplierRtv(
        unlinked,
        { isTestMode: isTest, currentUser: activeUser }
      );
      const updatedMap = new Map((updatedCustomerRmas || []).map((u) => [String(u.id || u.rma_number), u]));
      const mergedBatch = activeBatchReports.map((r) => updatedMap.get(String(r.id || r.rma_number)) || r);
      setWizardReports(mergedBatch);
      setSavedReport(mergedBatch[0]);
      setSavedBatchReports(mergedBatch);
      const linkedRef = createdSupplierRmas?.[0]?.rma_number || mergedBatch[0]?.rma_number || rmaNumber;
      setRtvLinkFeedback(`Linked to Supplier RTV (${linkedRef}).`);
      onSuccess?.(mergedBatch.length > 1 ? mergedBatch : mergedBatch[0]);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed linking Customer RMA to Supplier RTV.');
    } finally {
      setIsForwardingToRtv(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-[110] flex items-center justify-center p-2 sm:p-4 bg-slate-900/75 backdrop-blur-sm animate-fadeIn">
        <div className="bg-white dark:bg-slate-900 w-full max-w-3xl max-h-[94dvh] flex flex-col rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">

          {/* Modal Header */}
          <div className={`shrink-0 px-4 sm:px-6 py-3.5 text-white flex items-center justify-between border-b ${isTest ? 'bg-amber-900 border-amber-800' : 'bg-slate-900 border-slate-800'
            }`}>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-black text-base sm:text-lg tracking-tight">
                  {isConsolidatedBatch ? `Consolidated Batch (${activeBatchReports.length} RMAs)` : rmaNumber}
                </span>
                {isTest && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                    🧪 Test Mode
                  </span>
                )}
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${isSupplierStream
                  ? 'bg-purple-500/20 border-purple-400/40 text-purple-200'
                  : 'bg-blue-500/20 border-blue-400/40 text-blue-200'
                  }`}>
                  {isSupplierStream ? 'Supplier RTV' : 'Customer Hub'}
                </span>
                {effectiveClaimNumber && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-mono text-[10px] font-bold">
                    {effectiveClaimNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 truncate mt-0.5">
                {step === 'choose'
                  ? (isSupplierStream
                    ? 'Step 1 of 2: Choose 4-Choice Outcome (Edit or Update Anytime)'
                    : 'Step 1 of 2: Choose Customer Return Resolution (Edit or Update Anytime)')
                  : step === 'pickup'
                    ? (isSupplierStream
                      ? 'Step 2 of 2: Driver Pickup Verification, Supplier Emails & Drive Photos (Max 10/Slot)'
                      : 'Step 2 of 2: Customer Details, Email Recipients & Staff Sign-Off')
                    : (isSupplierStream
                      ? 'Decision Saved — Ready for Warehouse & Supplier Records'
                      : 'Decision Saved — Ready for Warehouse & Customer Records')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5">

            {/* Linked Stream Active-Flow Banner & Switcher (Customer Hub <-> Supplier RTV) */}
            {linkedStreamInfo.hasLinkedPair && (
              <div
                data-testid="wizard-linked-stream-banner"
                className={`p-3 rounded-xl border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  isSupplierStream
                    ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-700'
                    : 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider leading-tight ${
                        isSupplierStream
                          ? 'bg-purple-600 text-white'
                          : 'bg-blue-600 text-white'
                      }`}
                    >
                      <ArrowRightLeft className="w-3 h-3 shrink-0" />
                      <span>{isSupplierStream ? 'Supplier RTV Resolution (Supplier Accounting)' : 'Customer Hub Resolution (Customer Accounting)'}</span>
                    </span>
                    <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300">
                      Linked RMA: {linkedStreamInfo.linkedRmaNumber || rmaNumber}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
                    {isSupplierStream
                      ? 'You are editing the Supplier RTV accounting flow (Debit Claim / Supplier Replacement). Switch if you meant to settle the Customer Hub return.'
                      : 'You are editing the Customer Hub accounting flow (Credit Memo / Customer Replacement). Switch if you meant to process the Supplier RTV claim.'}
                  </p>
                </div>
                {onSwitchStream && linkedCounterpartReports.length > 0 && (
                  <button
                    type="button"
                    data-testid="wizard-switch-stream-btn"
                    onClick={() => onSwitchStream(linkedCounterpartReports)}
                    className={`w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer shrink-0 ${
                      isSupplierStream
                        ? 'bg-blue-600 hover:bg-blue-500 text-white'
                        : 'bg-purple-600 hover:bg-purple-500 text-white'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isSupplierStream ? 'Switch to Customer Hub Resolution' : 'Switch to Supplier RTV Resolution'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Interactive Add / Bundle Another RMA to This Pickup */}
            {step !== 'done' && (
              <div className="p-2.5 sm:p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-black text-indigo-950 dark:text-indigo-100 flex items-center flex-wrap gap-1.5">
                    <Plus className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>{isSupplierStream ? 'Add / Bundle Another RMA to This Pickup' : 'Add / Bundle Another RMA to This Resolution'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-mono">
                      {activeBatchReports.length} RMA{activeBatchReports.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono font-black text-indigo-800 dark:text-indigo-200">
                    {batchSummary.items.length} Line(s) • {grandBatchPieces.toLocaleString()} pcs • {formatPeso(grandBatchValue)}
                  </div>
                </div>

                {/* Removable Bundled RMA Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {workingBatchReports.map((rep, repIdx) => {
                    const num = rep.rma_number || rep.rmaNumber || String(rep.id || '');
                    const canRemove = workingBatchReports.length > 1;
                    return (
                      <span
                        key={num || repIdx}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 font-mono text-[11px] font-bold text-indigo-900 dark:text-indigo-100"
                      >
                        <span>{num}</span>
                        {isSupplierStream && rep.supplier_name && rep.supplier_name !== 'Pending Assignment' && (
                          <span className="font-sans text-[10px] text-slate-500 font-normal">({rep.supplier_name})</span>
                        )}
                        {!isSupplierStream && rep.store_branch && (
                          <span className="font-sans text-[10px] text-slate-500 font-normal">({rep.store_branch})</span>
                        )}
                        {canRemove && (
                          <button
                            type="button"
                            onClick={() => handleRemoveBundledRma(num)}
                            className="ml-0.5 w-4 h-4 rounded-full bg-slate-200 hover:bg-rose-600 hover:text-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center text-[10px] font-black cursor-pointer transition-colors"
                            aria-label={`Remove ${num} from bundle`}
                            title={`Remove ${num} from this pickup`}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>

                {/* Searchable Combobox */}
                <div className="relative">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-indigo-500 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={bundleSearchQuery}
                      onFocus={() => setShowBundleDropdown(true)}
                      onBlur={() => setTimeout(() => setShowBundleDropdown(false), 180)}
                      onChange={(e) => {
                        setBundleSearchQuery(e.target.value);
                        setShowBundleDropdown(true);
                      }}
                      placeholder={`Search ${wizardCurrentIsTest ? 'Sandbox Test ' : 'Live '}${isSupplierStream ? 'Supplier RTV' : 'Customer Hub'} RMA#, SKU, or product name to bundle...`}
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  {showBundleDropdown && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 rounded-xl shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {bundleCandidateOptions.length === 0 ? (
                        <div className="p-3 text-[11px] text-slate-500 text-center">
                          No matching active {wizardCurrentIsTest ? 'Sandbox ' : 'Live '}RMAs found to bundle.
                        </div>
                      ) : (
                        bundleCandidateOptions.map((cand) => {
                          const cNum = cand.rma_number || cand.rmaNumber || String(cand.id || '');
                          return (
                            <button
                              key={cNum}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleAddBundledRma(cand);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 flex items-center justify-between gap-2 text-xs cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-black text-indigo-700 dark:text-indigo-300">{cNum}</span>
                                  {(cand.code || cand.sku) && (
                                    <span className="font-mono text-[10px] text-slate-500">SKU: {cand.code || cand.sku}</span>
                                  )}
                                  {isSupplierStream && cand.supplier_name && cand.supplier_name !== 'Pending Assignment' && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                      {cand.supplier_name}
                                    </span>
                                  )}
                                  {!isSupplierStream && cand.store_branch && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                      {cand.store_branch}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-700 dark:text-slate-300 truncate font-medium">
                                  {`${cand.name || cand.barcode} • ${formatQuantityWithPackSize(cand.quantity || 1, cand.unit_name || 'pc', cand.pieces_per_case)}`}
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-black shrink-0">
                                + Add
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Auto-Reset Notice When Removing Previously Picked-Up RMAs During Edit */}
                {removedClaimReports.length > 0 && (
                  <div
                    data-testid="removed-claim-rmas-notice"
                    className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-[11px] text-amber-900 dark:text-amber-200 font-semibold flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      Removing{' '}
                      <strong className="font-mono">
                        {removedClaimReports.map((r) => r.rma_number || r.rmaNumber).join(', ')}
                      </strong>{' '}
                      from this claim will automatically revert {removedClaimReports.length === 1 ? 'it' : 'them'} back to{' '}
                      <strong>Pending</strong> status when you save.
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Single-Party Guard Banner when bundled RMAs contain different suppliers or customers */}
            {hasMultipleSuppliersConflict && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-400 dark:border-amber-600 space-y-2">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div>
                      {isSupplierStream ? 'Single-Supplier Guard' : 'Single-Customer Guard'}: Bundled RMAs currently belong to multiple {isSupplierStream ? 'suppliers' : 'customers / branches'}:{' '}
                      <span className="font-black underline">{distinctSuppliersInBatch.join(', ')}</span>.
                    </div>
                    <p className="font-normal text-[11px] mt-0.5">
                      {isSupplierStream
                        ? 'Debit Claim & Replacement forms must belong to a single supplier. Either filter the table to one supplier first, or confirm unifying all bundled RMAs under '
                        : 'Credit Memo & Replacement forms must belong to a single customer/branch. Either filter the table to one customer first, or confirm unifying all bundled RMAs under '}
                      <strong>{supplierName || distinctSuppliersInBatch[0]}</strong> below:
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-black text-amber-950 dark:text-amber-100 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={confirmUnifySupplier}
                    onChange={(e) => {
                      setConfirmUnifySupplier(e.target.checked);
                      if (e.target.checked && !supplierName.trim() && distinctSuppliersInBatch[0]) {
                        setSupplierName(distinctSuppliersInBatch[0]);
                      }
                      setErrorMsg('');
                    }}
                    className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Unify all {activeBatchReports.length} RMAs under &quot;{supplierName || distinctSuppliersInBatch[0]}&quot;</span>
                </label>
              </div>
            )}

            {/* Existing Saved Outcome / Instant View & Edit Banner */}
            {currentOutcome.hasDecision && step !== 'pickup' && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm font-semibold min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <div>
                      Current Outcome: <strong>{currentOutcome.label}</strong>
                    </div>
                    {(effectiveClaimNumber || driverName || truckPlate) && (
                      <div className="text-[11px] font-mono text-emerald-800/90 dark:text-emerald-300/90 truncate">
                        {[
                          effectiveClaimNumber ? `Claim: ${effectiveClaimNumber}` : null,
                          driverName ? `Driver: ${driverName}` : null,
                          truckPlate ? `Plate: ${truckPlate}` : null
                        ].filter(Boolean).join(' • ')}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {isAlreadyPickedUp && (
                    <button
                      type="button"
                      data-testid="wizard-open-existing-form-btn"
                      onClick={handleOpenAccountingFormSafely}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      <span>📄 {existingFormLabel}</span>
                    </button>
                  )}
                  {chosenOptionObj?.needsPickupForm && (
                    <button
                      type="button"
                      onClick={() => setStep('pickup')}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 border border-emerald-400 dark:border-emerald-600 text-emerald-800 dark:text-emerald-200 text-xs font-bold cursor-pointer"
                    >
                      {isSupplierStream ? '✏️ Edit Pickup & Photos' : '✏️ Edit Details & Emails'}
                    </button>
                  )}
                  {!isSupplierStream && (
                    allBatchLinkedToRtv ? (
                      <span
                        data-testid="wizard-already-linked-rtv-badge"
                        className="px-3 py-2 rounded-xl bg-purple-100 dark:bg-purple-950/70 border border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 text-xs font-black inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span>Already Linked to Supplier RTV ({linkedSupplierRtvNumber || rmaNumber})</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid="wizard-link-supplier-rtv-btn"
                        disabled={isForwardingToRtv}
                        onClick={handleForwardToSupplierRtv}
                        className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        {isForwardingToRtv ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />}
                        <span>{isForwardingToRtv ? 'Linking...' : 'Link / Forward to Supplier RTV'}</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Item Summary Card */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 flex-wrap">
                  <span>Reported Product / Contents</span>
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white break-words leading-snug">
                  {isConsolidatedBatch
                    ? `${activeBatchReports.length} Consolidated RMAs (${batchSummary.items.length} Line Item${batchSummary.items.length > 1 ? 's' : ''})`
                    : (activeReport.name || activeReport.product_name || activeReport.barcode)}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>
                    Qty:{' '}
                    <strong>
                      {isConsolidatedBatch
                        ? `${grandBatchPieces.toLocaleString()} pcs (${formatPeso(grandBatchValue)})`
                        : formatQuantityWithPackSize(activeReport.quantity || 1, activeReport.unit_name || 'pc', activeReport.pieces_per_case)}
                    </strong>
                  </span>
                  {!isConsolidatedBatch && (activeReport.expiry_date || activeReport.ai_document_metadata?.expiry_date) && (
                    <span className="text-amber-700 dark:text-amber-400 font-bold">
                      Expiry Date: {formatDateYmd(activeReport.expiry_date || activeReport.ai_document_metadata?.expiry_date) || activeReport.expiry_date || activeReport.ai_document_metadata?.expiry_date}
                    </span>
                  )}
                </div>
              </div>
              {isAdmin && onOpenFullAdminModal && (
                <button
                  type="button"
                  onClick={() => onOpenFullAdminModal(activeReport)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-slate-500 flex items-center gap-1 cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Split Qty / Details</span>
                </button>
              )}
            </div>

            {/* Full 4-Step & 10-Calendar-Day Pickup Timeline (Supplier RTV ONLY — never Customer Hub) */}
            {isSupplierStream && step !== 'pickup' && (
              <FollowUpTimelineCard
                report={activeReport}
                catalogProducts={catalogProducts}
                compact={true}
                defaultCollapsed={true}
                isResettingTimeline={isResettingTimeline}
                onResetTimeline={() => {
                  const targets = workingBatchReports.filter(Boolean);
                  if (targets.length === 0) return;
                  setShowResetTimelineConfirm(true);
                }}
              />
            )}

            {/* Step 1: Party Name (Supplier OR Customer / Store Branch) * & Manual Processed By * fields */}
            {step === 'choose' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <div className={`p-3 rounded-xl border-2 transition-colors ${supplierMissing
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600'
                  : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                  }`}>
                  <label className="flex items-center flex-wrap gap-1.5 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-1">
                    <Building2 className={`w-4 h-4 shrink-0 ${supplierMissing ? 'text-amber-600' : 'text-slate-500'}`} />
                    <span>{isSupplierStream ? 'Supplier Company Name *' : 'Customer / Store Branch Name *'}</span>
                    {supplierMissing && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9.5px]">
                        {isSupplierStream ? 'Required for Claim / Replacement' : 'Required for Credit / Replacement'}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    list="supplier-rtv-company-list"
                    value={supplierName}
                    onChange={(e) => handlePartyNameChange(e.target.value)}
                    placeholder={
                      isSupplierStream
                        ? 'Type or pick Supplier Name...'
                        : 'Type or pick Customer / Branch...'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                  />
                  <datalist id="supplier-rtv-company-list">
                    {activePartySuggestions.map((sup) => (
                      <option key={sup} value={sup} />
                    ))}
                  </datalist>
                </div>

                <div className={`p-3 rounded-xl border-2 transition-colors ${processedByMissing
                  ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
                  : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                  }`}>
                  <label
                    htmlFor="wizard-processed-by-step1"
                    className="flex items-center flex-wrap gap-1.5 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-1"
                  >
                    <UserCheck className={`w-4 h-4 shrink-0 ${processedByMissing ? 'text-amber-600' : 'text-emerald-600'}`} />
                    <span>Processed By (Staff Full Name) *</span>
                    {processedByMissing && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9.5px]">
                        Required
                      </span>
                    )}
                  </label>
                  <input
                    id="wizard-processed-by-step1"
                    type="text"
                    value={processedBy}
                    onChange={(e) => {
                      setProcessedBy(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="Type staff full name..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                  />
                </div>
              </div>
            )}

            {/* Error Alert */}
            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs sm:text-sm font-semibold flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* STEP 1: 4 Simple Choices */}
            {step === 'choose' && (() => {
              const primaryEmailType = isSupplierStream ? 'pickup_debit_claim' : 'customer_credit_memo';
              const secondaryEmailType = isSupplierStream ? 'pickup_replacement' : 'customer_replacement';
              const primaryDel = getEffectiveDeliveryState(
                wizardExtEmailConfig,
                isSupplierStream ? 'supplier' : 'customer',
                primaryEmailType
              );
              const secondaryDel = getEffectiveDeliveryState(
                wizardExtEmailConfig,
                isSupplierStream ? 'supplier' : 'customer',
                secondaryEmailType
              );
              const anyExtOn = primaryDel.effectiveExternalOn || secondaryDel.effectiveExternalOn;
              return (
              <div className="space-y-4">
                <div
                  data-testid="wizard-external-delivery-strip"
                  className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex flex-wrap items-center justify-between gap-2 ${
                    anyExtOn
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                  }`}
                >
                  <span>
                    {isSupplierStream
                      ? `Email Delivery — Debit Claim: ${primaryDel.shortLabel} • Replacement: ${secondaryDel.shortLabel}`
                      : `Email Delivery — Credit Memo: ${primaryDel.shortLabel} • Buffer Replacement: ${secondaryDel.shortLabel}`}
                  </span>
                  {!anyExtOn && (
                    <span className="text-[10px] font-semibold opacity-85">
                      Internal staff only until enabled in System Settings
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    {isConsolidatedBatch
                      ? `What do you want to do with these ${activeBatchReports.length} items?`
                      : 'What do you want to do with this item?'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tap one of the 4 simple choices below ({isSupplierStream ? 'Supplier RTV' : 'Customer Hub'}). Everything updates automatically.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {optionsList.map((opt) => {
                    const Icon = opt.icon;
                    const isSelected = selectedOption === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedOption(opt.id);
                          setErrorMsg('');
                        }}
                        className={`p-4 rounded-2xl border-2 text-left transition-all flex flex-col justify-between gap-2 cursor-pointer ${isSelected
                          ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 ring-2 ring-amber-400/50 shadow-md'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-400 dark:hover:border-slate-500'
                          }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className={`p-2 rounded-xl ${isSelected ? 'bg-amber-500 text-slate-950' : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}>
                            <Icon className="w-5 h-5" />
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${isSelected
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}>
                            {opt.badge}
                          </span>
                        </div>
                        <div>
                          <div className="font-black text-sm text-slate-900 dark:text-white leading-snug">
                            {opt.title}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            {opt.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Inline Missing Unit Price Blocker directly above Action Strip so 4 choices stay above the fold */}
                {hasMissingPrices && (
                  isAccountingFormDisposition(chosenOptionObj) ||
                  (currentOutcome.hasDecision && isAccountingFormDisposition(currentOutcome))
                ) && (
                  <MissingUnitPriceGuardCard
                    missingItems={missingPriceItems}
                    formLabel={activeAccountingFormLabel}
                    actorName={processedBy.trim() || activeUser?.name || 'Staff'}
                    canEdit={true}
                    onSavedPrices={handleInlinePricesPatched}
                    testIdPrefix="wizard-missing-price"
                  />
                )}

                {/* Action Strip once an Option is Selected */}
                {chosenOptionObj && (
                  <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3 animate-fadeIn">
                    <div className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                      Selected: {chosenOptionObj.title}
                    </div>

                    {chosenOptionObj.needsPickupForm ? (
                      <div className="space-y-2.5">
                        {(supplierMissing || processedByMissing) && (
                          <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold">
                            Please complete {supplierMissing ? (isSupplierStream ? 'Supplier Name' : 'Customer / Store Branch Name') : ''}{supplierMissing && processedByMissing ? ' and ' : ''}{processedByMissing ? 'Processed By (Staff Full Name)' : ''} above to continue.
                          </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleSaveSimpleDecision(chosenOptionObj.id, true)}
                            className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>
                              {isSupplierStream
                                ? 'Save Choice Only (Waiting for Driver)'
                                : 'Save Resolution Draft'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleSaveSimpleDecision(chosenOptionObj.id, false)}
                            className="px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
                          >
                            {isSupplierStream ? <Truck className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                            <span>
                              {isSupplierStream
                                ? (isAlreadyPickedUp
                                  ? 'Edit Pickup Details, Emails & Photos →'
                                  : 'Driver Is Here — Upload Photos & Print Letter →')
                                : (isAlreadyPickedUp
                                  ? 'Edit Resolution Details, Emails & Form →'
                                  : 'Finalize & Print Customer Form →')}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {/* Re-Order Replacement Stock? YES / NO toggle when Scrap is selected */}
                        {chosenOptionObj.id === 'scrap' && (
                          <div className="p-3 rounded-xl bg-slate-800 border border-slate-700 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-xs font-black text-white">
                                Re-Order Replacement Stock?
                              </span>
                              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${scrapNeedsReorder
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-slate-700 text-slate-300'
                                }`}>
                                {scrapNeedsReorder
                                  ? (isSupplierStream ? 'YES — Queue for Supplier Re-Order' : 'YES — Flag for Stock Replenishment')
                                  : 'NO — Write-Off Only'}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setScrapNeedsReorder(true)}
                                className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${scrapNeedsReorder
                                  ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-300/60 shadow-sm'
                                  : 'bg-slate-900 text-slate-300 border border-slate-600 hover:bg-slate-700'
                                  }`}
                              >
                                YES — Re-Order Stock
                              </button>
                              <button
                                type="button"
                                onClick={() => setScrapNeedsReorder(false)}
                                className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${!scrapNeedsReorder
                                  ? 'bg-rose-600 text-white ring-2 ring-rose-400/60 shadow-sm'
                                  : 'bg-slate-900 text-slate-300 border border-slate-600 hover:bg-slate-700'
                                  }`}
                              >
                                NO — Do Not Re-Order
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Editable Lifecycle Email Recipients before Confirm & Save (Admin Only) */}
                        {isAdmin && (
                          <div className="text-left">
                            <EmailRecipientsEditor
                              emailType={chosenOptionObj.id === 'scrap' ? 'rma_scrapped' : 'rma_restocked'}
                              value={wizardCustomRecipients}
                              onChange={setWizardCustomRecipients}
                              compact={true}
                              defaultExpanded={false}
                              isTestMode={isTest}
                              title="Lifecycle Email Recipients"
                              extraHint="Customer AE email is appended automatically to CC if present."
                            />
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveSimpleDecision(chosenOptionObj.id, false)}
                          className="w-full px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-black flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                          <span>{isSaving ? uploadProgress : `Confirm & Save: ${chosenOptionObj.title}`}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })()}

            {/* STEP 2: Supplier & Email Recipients + 5 Multi-Photo Categories + AI Driver ID Fill + Generate Letter Form */}
            {step === 'pickup' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                        {isSupplierStream ? <Truck className="w-5 h-5 text-amber-600" /> : <FileCheck2 className="w-5 h-5 text-emerald-600" />}
                        <span>
                          {isSupplierStream
                            ? `Driver Pickup Verification (${completedPhotoCount}/5 Optional Slots)`
                            : (selectedOption === 'customer_exchange'
                              ? 'Customer Replacement Details & Printable Form'
                              : 'Customer Credit Memo Details & Printable Form')}
                        </span>
                      </h3>
                      {isSupplierStream && (
                        <span className="px-2.5 py-0.5 rounded-full bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-mono font-black">
                          Total: {totalPhotoCount}/{MAX_TOTAL_PICKUP_PHOTOS} photos (Optional)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isSupplierStream ? (
                        <>Purpose: <strong className="text-slate-800 dark:text-slate-200">{chosenOptionObj?.title}</strong> • All 5 photo categories are <strong>(Optional)</strong> (max {MAX_PHOTOS_PER_SLOT}/slot, {MAX_TOTAL_PICKUP_PHOTOS} total). Upload ID Front / Truck Plate to auto-fill with AI OCR, or submit directly.</>
                      ) : (
                        <>Purpose: <strong className="text-slate-800 dark:text-slate-200">{chosenOptionObj?.title}</strong> • Confirm customer name, email recipients, and Processed By to generate the printable Letter form.</>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('choose')}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                </div>

                {/* Mandatory Unit Price Safeguard at top of Step 2 so release blocker is immediately visible */}
                {hasMissingPrices && (
                  <MissingUnitPriceGuardCard
                    missingItems={missingPriceItems}
                    formLabel={activeAccountingFormLabel}
                    actorName={processedBy.trim() || activeUser?.name || 'Staff'}
                    canEdit={true}
                    onSavedPrices={handleInlinePricesPatched}
                    testIdPrefix="wizard-step2-missing-price"
                  />
                )}

                {/* Party Name * + Party Email To + CC(s) */}
                <div className={`p-4 rounded-xl border-2 space-y-3 ${supplierMissing
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600'
                  : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                  }`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      <Building2 className="w-4 h-4 text-amber-600" />
                      <span>
                        {isSupplierStream
                          ? 'Supplier & Claim Email Recipients'
                          : 'Customer / Store & Handover Email Recipients'}
                      </span>
                    </div>
                    {effectiveClaimNumber && (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-mono text-[10px] font-black">
                        {isSupplierStream ? `Claim ID Kept: ${effectiveClaimNumber}` : `Ref Kept: ${effectiveClaimNumber}`}
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isSupplierStream ? 'Supplier Company Name *' : 'Customer / Store Branch Name *'}
                    </label>
                    <input
                      type="text"
                      list="supplier-rtv-company-list-step2"
                      value={supplierName}
                      onChange={(e) => handlePartyNameChange(e.target.value)}
                      placeholder={
                        isSupplierStream
                          ? 'Type or pick the Supplier Company Name...'
                          : 'Type or pick Customer / Store Branch Name...'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                    <datalist id="supplier-rtv-company-list-step2">
                      {activePartySuggestions.map((sup) => (
                        <option key={sup} value={sup} />
                      ))}
                    </datalist>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <EmailChipInput
                      label={
                        isSupplierStream
                          ? 'Supplier Email — Main Recipient (To)'
                          : 'Customer / Store Email — Main Recipient (To)'
                      }
                      value={supplierEmailTo}
                      onChange={setSupplierEmailTo}
                      placeholder={isSupplierStream ? 'claims@supplier.com' : 'branch.manager@customer.com'}
                      emptyText="No main recipient added yet."
                      accent="amber"
                      testId="wizard-party-email-to"
                    />
                    <EmailChipInput
                      label={isSupplierStream ? 'Supplier Email — CC(s)' : 'Customer / Store Email — CC(s)'}
                      value={supplierEmailCc}
                      onChange={setSupplierEmailCc}
                      placeholder={isSupplierStream ? 'rep@supplier.com' : 'accounting@customer.com'}
                      emptyText="No CC recipients."
                      accent="slate"
                      testId="wizard-party-email-cc"
                    />
                  </div>

                  {/* Mobile # for Semaphore SMS Fallback (only sent when Email To & CC are blank) */}
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          {isSupplierStream
                            ? 'Supplier Mobile # for SMS Fallback (Optional)'
                            : 'Customer Mobile # for SMS Fallback (Optional)'}
                        </span>
                      </span>
                    </label>
                    <input
                      type="tel"
                      data-testid="wizard-party-phone-input"
                      value={partyPhone}
                      onChange={(e) => {
                        setPartyPhone(e.target.value);
                        if (errorMsg) setErrorMsg('');
                      }}
                      placeholder="09171234567 or +639171234567"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                    {(() => {
                      const normPhone = normalizePhMobileNumber(partyPhone);
                      const hasEmail = Boolean(supplierEmailTo.trim() || supplierEmailCc.trim());
                      const isExchangeChoice = selectedOption === 'supplier_exchange' || selectedOption === 'customer_exchange';
                      const canonicalType = isSupplierStream
                        ? (isExchangeChoice ? 'pickup_replacement' : 'pickup_debit_claim')
                        : (isExchangeChoice ? 'customer_replacement' : 'customer_credit_memo');
                      if (partyPhone.trim() && !normPhone) {
                        return (
                          <p className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                            Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).
                          </p>
                        );
                      }
                      if (!normPhone) {
                        return (
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            Optional: Used only when no email address is set above (1 Semaphore Standard credit, &le;160 chars).
                          </p>
                        );
                      }
                      if (hasEmail) {
                        return (
                          <div
                            data-testid="wizard-sms-status-banner"
                            className="p-2.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[10.5px] text-slate-700 dark:text-slate-300"
                          >
                            <strong>Email is Primary (0 SMS credits):</strong> Because an email is set above, only email will be sent. Clear email to trigger SMS fallback to <span className="font-mono font-bold">{formatPhMobileDisplay(normPhone)}</span>.
                          </div>
                        );
                      }
                      const smsCheck = evaluateExternalSmsFallbackPolicy({
                        partyType: isSupplierStream ? 'supplier' : 'customer',
                        partyName: supplierName.trim(),
                        emailType: canonicalType,
                        externalEmails: [],
                        phoneNumber: normPhone,
                        globalConfig: notificationService.getExternalEmailConfig(isTest),
                        supplierDirectory: notificationService._readCachedSupplierDirectory(isTest),
                        customerDirectory: notificationService._readCachedCustomerDirectory(isTest)
                      });
                      const testSandboxPhone = isTest ? notificationService.getTestSandboxPhone() : '';
                      if (!smsCheck.allowed) {
                        return (
                          <div
                            data-testid="wizard-sms-status-banner"
                            className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10.5px] text-amber-900 dark:text-amber-200"
                          >
                            <strong>SMS Fallback Blocked:</strong> {smsCheck.reason}. Enable it in <strong>Settings &rarr; External Email Delivery Controls</strong> ({isTest ? 'Test Mode scope' : 'Live Mode scope'}).
                          </div>
                        );
                      }
                      return (
                        <div
                          data-testid="wizard-sms-status-banner"
                          className={`p-2.5 rounded-xl border text-[10.5px] ${
                            isTest
                              ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                              : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                          }`}
                        >
                          {isTest ? (
                            testSandboxPhone ? (
                              <span>
                                <strong>Test Mode SMS Ready (1 credit):</strong> Will send a real <code className="font-mono">[TEST]</code> SMS to your Test Mode Sandbox Phone <strong className="font-mono">{formatPhMobileDisplay(testSandboxPhone)}</strong>.
                              </span>
                            ) : (
                              <span>
                                <strong>Test Mode Dry-Run (0 credits):</strong> Sandbox Phone in Settings is blank. To receive a <strong>real [TEST] SMS</strong> on your phone, save your mobile # in <strong>Settings &rarr; Test Mode Sandbox Phone</strong>.
                              </span>
                            )
                          ) : (
                            <span>
                              <strong>No Email Set — 1-Credit SMS Fallback Ready:</strong> Will send a &le;160-char GSM-7 SMS to <strong className="font-mono">{formatPhMobileDisplay(normPhone)}</strong> via Semaphore Standard tier.
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Base Internal / Finance Recipients for Pickup Email (Admin Only) */}
                  {isAdmin && (
                    <div className="pt-1">
                      <EmailRecipientsEditor
                        emailType={(selectedOption === 'supplier_exchange' || selectedOption === 'customer_exchange') ? 'pickup_replacement' : 'pickup_debit_claim'}
                        value={wizardCustomRecipients}
                        onChange={setWizardCustomRecipients}
                        compact={true}
                        defaultExpanded={false}
                        isTestMode={isTest}
                        title="Base Internal / Finance Email Recipients"
                        description={
                          isSupplierStream
                            ? (selectedOption === 'supplier_exchange'
                              ? 'Vendor pickup verification with signed Replacement / Exchange PDF attachment & photos.'
                              : 'Vendor pickup verification with signed Debit Claim PDF attachment & photos.')
                            : (selectedOption === 'customer_exchange'
                              ? 'Customer return confirmation with Buffer Replacement / Exchange PDF attachment.'
                              : 'Customer return confirmation with Credit Memo / Return Handover PDF attachment.')
                        }
                        extraHint={
                          isSupplierStream
                            ? 'Any Supplier Email To / CC entered above merges cleanly with these base recipients.'
                            : 'Any Customer / Store Email To / CC entered above merges cleanly with these base recipients.'
                        }
                      />
                    </div>
                  )}
                </div>

                {/* OCR Status (Supplier RTV Only) */}
                {isSupplierStream && ocrNotice && (
                  <div className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${ocrNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-200'
                    : ocrNotice.type === 'warn'
                      ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-200'
                      : 'bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-950/40 dark:border-sky-700 dark:text-sky-200'
                    }`}>
                    {(isScanningId || isScanningPlate) ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Sparkles className="w-4 h-4 shrink-0" />}
                    <span>{ocrNotice.text}</span>
                  </div>
                )}

                {/* 5 Photo Checklist Grid (Supplier RTV Only — hidden for Customer Credit Memo & Replacement) */}
                {isSupplierStream && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {PICKUP_PHOTO_SLOTS.map((slot, slotIdx) => {
                      const slotPhotos = Array.isArray(photoSlots[slot.key]) ? photoSlots[slot.key] : [];
                      const hasImage = slotPhotos.length > 0;
                      const atSlotLimit = slotPhotos.length >= MAX_PHOTOS_PER_SLOT || totalPhotoCount >= MAX_TOTAL_PICKUP_PHOTOS;
                      const isOddLastCard = slotIdx === PICKUP_PHOTO_SLOTS.length - 1 && PICKUP_PHOTO_SLOTS.length % 2 === 1;
                      return (
                        <div
                          key={slot.key}
                          className={`p-3 rounded-xl border-2 transition-colors flex flex-col gap-2.5 ${isOddLastCard ? 'sm:col-span-2' : ''} ${hasImage
                            ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : slot.ocrHighlight
                              ? 'border-amber-300 bg-amber-50/30 dark:bg-amber-950/10'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50'
                            }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black flex items-center justify-center shrink-0">
                                  {slot.stepNum}
                                </span>
                                <span className="text-xs font-black text-slate-900 dark:text-white">
                                  {slot.title}{' '}
                                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">(Optional)</span>
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                {slot.hint}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-black ${hasImage
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                }`}>
                                ({slotPhotos.length}/{MAX_PHOTOS_PER_SLOT})
                              </span>
                              {hasImage && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                            </div>
                          </div>

                          {hasImage && (
                            <PhotoQueueThumbnails
                              items={slotPhotos}
                              onRemove={(photoId) => handleRemovePhoto(slot.key, photoId)}
                              onRetry={photoQueue.retryItem}
                              size="lg"
                              testIdPrefix={`rtv-${slot.key}`}
                            />
                          )}

                          <div className="grid grid-cols-2 gap-2 mt-auto">
                            <button
                              type="button"
                              disabled={atSlotLimit}
                              onClick={() => setCameraSlotKey(slot.key)}
                              className={`px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${atSlotLimit
                                  ? 'cursor-not-allowed bg-slate-300 dark:bg-slate-800 text-slate-500 opacity-60'
                                  : 'cursor-pointer bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white'
                                }`}
                              title="Open Live Watermarked Camera"
                            >
                              <Camera className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Take Photo</span>
                            </button>

                            <label className={`px-2.5 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${atSlotLimit
                                ? 'cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 opacity-60'
                                : 'cursor-pointer bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200'
                              }`}>
                              <Upload className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              <span>Upload from Gallery</span>
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                disabled={atSlotLimit}
                                className="hidden"
                                onChange={(e) => {
                                  handleSelectPhotos(slot.key, e.target.files);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Auto-filled Driver Info, Valid Gov't ID, Truck Plate (Supplier RTV Only) & Manual Processed By (Both Streams) */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      <span>
                        {isSupplierStream
                          ? 'Driver / Representative, Truck & Staff Details (Printed on Letter Form)'
                          : 'Staff Sign-Off (Printed on Letter Form)'}
                      </span>
                    </div>
                    {isSupplierStream && (
                      <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                        Accepts ANY Valid PH Gov’t or Legal ID
                      </span>
                    )}
                  </div>

                  {isSupplierStream && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Driver / Rep Full Name *
                        </label>
                        <input
                          type="text"
                          value={driverName}
                          onChange={(e) => setDriverName(e.target.value)}
                          placeholder="Auto-filled or type name"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Valid Gov’t / Legal ID Type
                        </label>
                        <select
                          value={driverIdType}
                          onChange={(e) => setDriverIdType(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                        >
                          {!PH_LEGAL_ID_TYPES.includes(driverIdType) && driverIdType && (
                            <option value={driverIdType}>{driverIdType}</option>
                          )}
                          {PH_LEGAL_ID_TYPES.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Valid ID Number
                        </label>
                        <input
                          type="text"
                          value={driverLicenseNo}
                          onChange={(e) => setDriverLicenseNo(e.target.value)}
                          placeholder="ID # / License # from photo"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Truck Plate Number *
                        </label>
                        <input
                          type="text"
                          value={truckPlate}
                          onChange={(e) => setTruckPlate(e.target.value)}
                          placeholder="e.g. NAA 1234"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono font-bold uppercase text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  )}

                  <div className={`p-3 rounded-xl border ${processedByMissing
                    ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}>
                    <label
                      htmlFor="wizard-processed-by-step2"
                      className="flex items-center gap-1.5 text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1"
                    >
                      <span>Processed By (Staff Full Name) *</span>
                      {processedByMissing && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9px]">
                          Required
                        </span>
                      )}
                    </label>
                    <input
                      id="wizard-processed-by-step2"
                      type="text"
                      value={processedBy}
                      onChange={(e) => {
                        setProcessedBy(e.target.value);
                        if (errorMsg) setErrorMsg('');
                      }}
                      placeholder="Type staff full name preparing & releasing this pickup"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  {!isSupplierStream && (() => {
                    const activeSignatories = getSignatorySettings({ isTestMode: Boolean(wizardCurrentIsTest || workingBatchReports.some((r) => isTestRecord(r))) });
                    return (
                      <div
                        data-testid="wizard-signatories-readonly"
                        className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                            Official Form Signatories (Read-Only)
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                            Managed in Settings
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Finance Head</div>
                            <div
                              data-testid="wizard-finance-head-readonly"
                              className="mt-0.5 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100"
                            >
                              {activeSignatories.financeHead || 'Not set in Settings'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Warehouse Head</div>
                            <div
                              data-testid="wizard-warehouse-head-readonly"
                              className="mt-0.5 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100"
                            >
                              {activeSignatories.warehouseHead || 'Not set in Settings (blank on form)'}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isSupplierStream
                      ? "Note: Pickup Date & Time, Driver Contact #, Driver Signature, and Releasing Staff's Signature stay blank on the printed Letter sheet so both parties can sign & fill physically at handover."
                      : 'Note: Processed By records the staff member who processed this RMA (shown in emails and the form Processed By field). Finance Head and Warehouse Head approval lines are filled automatically from Settings.'}
                  </p>
                </div>

                {/* Email Notification Control (prevents accidental duplicate emails when editing an existing claim) */}
                <label className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer select-none transition-colors ${sendPickupEmail
                    ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-300 dark:border-blue-700'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                  }`}>
                  <input
                    type="checkbox"
                    data-testid="wizard-send-pickup-email-checkbox"
                    checked={sendPickupEmail}
                    onChange={(e) => setSendPickupEmail(e.target.checked)}
                    className="mt-0.5 rounded border-slate-400 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                  />
                  <div className="text-xs leading-snug">
                    <div className="font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <Mail className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>
                        {isSupplierStream
                          ? (isAlreadyPickedUp ? 'Re-send Pickup / Claim Email Notification' : 'Send Pickup / Claim Email Notification')
                          : (isAlreadyPickedUp ? 'Re-send Customer Resolution Email Notification' : 'Send Customer Resolution Email Notification')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {isAlreadyPickedUp
                        ? 'Unchecked automatically when editing an existing record so recipients are not sent duplicate emails. Check this box if you want to email an updated PDF.'
                        : 'Sends the confirmation email and PDF form to the configured recipients upon completion.'}
                    </p>
                  </div>
                </label>

                {/* Final Confirm Button */}
                <button
                  type="button"
                  data-testid="wizard-confirm-release-form-btn"
                  disabled={isSaving || isScanningId || isScanningPlate || hasMissingPrices}
                  onClick={handleCompletePickupAndGenerateForm}
                  className="w-full px-5 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black flex items-center justify-center gap-2 shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileCheck2 className="w-5 h-5" />}
                  <span>
                    {isSaving
                      ? (uploadProgress || (isSupplierStream ? 'Saving & uploading photos...' : 'Saving & generating form...'))
                      : !isSupplierStream
                        ? (isAlreadyPickedUp
                          ? `Save Updates & Open ${selectedOption === 'customer_exchange' ? 'Replacement' : 'Credit Memo'} Form`
                          : `Confirm & Open ${selectedOption === 'customer_exchange' ? 'Replacement' : 'Credit Memo'} Form`)
                        : isAlreadyPickedUp
                          ? (newPendingPhotoCount > 0
                            ? `Upload ${newPendingPhotoCount} New Photo${newPendingPhotoCount === 1 ? '' : 's'}, Save Updates & Open Letter Form`
                            : 'Save Updates & Open Letter Form (No Duplicate Claim ID)')
                          : totalPhotoCount > 0
                            ? `Upload ${totalPhotoCount} Photo${totalPhotoCount === 1 ? '' : 's'} to RMA Drive, Mark PICKED UP & Print Letter Form`
                            : 'Mark PICKED UP & Print Letter Form (0 Photos Optional)'}
                  </span>
                </button>
              </div>
            )}

            {/* STEP 3: Done Summary */}
            {step === 'done' && (
              <div className="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">
                    {currentOutcome.label}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
                    {isAlreadyPickedUp
                      ? 'Print the Letter-size validation sheet (compact 2-copy cut sheet for 1–4 items, or full page per copy for 5+ items), and have both driver & staff sign.'
                      : 'The RMA record has been updated and is ready for warehouse tracking or driver pickup anytime.'}
                  </p>
                </div>

                {smsOutcome && (!smsOutcome.skipped || smsOutcome.blockedByPolicy) && (
                  <div
                    data-testid="wizard-sms-outcome-banner"
                    className={`text-left p-3 rounded-xl border text-xs ${
                      smsOutcome.dryRun
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                        : (smsOutcome.blockedByPolicy || !smsOutcome.success)
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                          : 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-200'
                    }`}
                  >
                    <div className="font-black flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 shrink-0" />
                      <span>
                        {smsOutcome.dryRun
                          ? 'Test Mode SMS Dry-Run (0 credits)'
                          : smsOutcome.blockedByPolicy
                            ? 'External SMS Blocked by Policy (0 credits)'
                            : smsOutcome.success
                              ? `SMS Sent to ${formatPhMobileDisplay(smsOutcome.sentTo)} (${smsOutcome.creditsUsed || 1} credit, Sender: ${smsOutcome.senderName || 'Pingcon'})`
                              : `SMS Failed: ${smsOutcome.error || 'Semaphore API error'}`}
                      </span>
                    </div>
                    {smsOutcome.reason && (
                      <div className="text-[11px] mt-1 opacity-90">{smsOutcome.reason}</div>
                    )}
                    {smsOutcome.message && (
                      <div className="mt-1.5 p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 font-mono text-[10.5px] text-slate-700 dark:text-slate-200 break-words">
                        {smsOutcome.message}
                      </div>
                    )}
                  </div>
                )}

                {emailWarning && (
                  <div
                    data-testid="wizard-email-warning"
                    className="max-w-lg mx-auto text-left p-3 rounded-xl border bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-semibold flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>{emailWarning}</span>
                  </div>
                )}

                {rtvLinkFeedback && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-100 dark:bg-purple-950/70 border border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 text-xs font-bold">
                    <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>{rtvLinkFeedback}</span>
                  </div>
                )}

                {isAlreadyPickedUp && hasMissingPrices && (
                  <div className="text-left">
                    <MissingUnitPriceGuardCard
                      missingItems={missingPriceItems}
                      formLabel={existingFormLabel}
                      actorName={processedBy.trim() || activeUser?.name || 'Staff'}
                      canEdit={true}
                      onSavedPrices={handleInlinePricesPatched}
                      testIdPrefix="wizard-done-missing-price"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  {isAlreadyPickedUp && (
                    <button
                      type="button"
                      data-testid="wizard-done-open-form-btn"
                      disabled={hasMissingPrices}
                      onClick={handleOpenAccountingFormSafely}
                      className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      <span>Open Letter {existingFormLabel}</span>
                    </button>
                  )}
                  {!isSupplierStream && (
                    allBatchLinkedToRtv ? (
                      <span
                        data-testid="wizard-done-already-linked-rtv-badge"
                        className="px-4 py-2.5 rounded-xl bg-purple-100 dark:bg-purple-950/70 border border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 text-xs sm:text-sm font-black inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span>Already Linked to Supplier RTV ({linkedSupplierRtvNumber || rmaNumber})</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid="wizard-done-link-supplier-rtv-btn"
                        disabled={isForwardingToRtv}
                        onClick={handleForwardToSupplierRtv}
                        className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs sm:text-sm font-black inline-flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        {isForwardingToRtv ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />}
                        <span>{isForwardingToRtv ? 'Linking...' : 'Link / Forward to Supplier RTV'}</span>
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => setStep('choose')}
                    className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    Edit Choice / Details
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-black flex items-center gap-1 cursor-pointer"
                  >
                    <span>Done</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dual-Copy Letter Printable Form Modal */}
      <SupplierPickupFormModal
        isOpen={showA4Form}
        onClose={() => setShowA4Form(false)}
        report={activeReport}
        reports={activeBatchReports}
        allReports={allReports}
        catalogProducts={catalogProducts}
        actorName={processedBy.trim() || activeUser?.name || 'Staff'}
        canEditPrices={true}
        onUnitPricesPatched={handleInlinePricesPatched}
      />

      {/* Live Watermarked Camera Modal for Pickup Slots */}
      <CameraCaptureModal
        isOpen={Boolean(cameraSlotKey)}
        onClose={() => setCameraSlotKey(null)}
        title={`Live Camera — ${PICKUP_PHOTO_SLOTS.find((s) => s.key === cameraSlotKey)?.title || 'Pickup Proof'}`}
        subtitle="Stamps live PHT timestamp, clear GPS street/city address & processor tag"
        gpsLocation={{
          address: getGpsAddressDisplay(activeReport) || getGpsAddressDisplay(primaryInputReport),
          addressParts: activeReport?.ai_document_metadata?.gps_address || primaryInputReport?.ai_document_metadata?.gps_address || null,
          addressLines: activeReport?.ai_document_metadata?.gps_address?.lines || primaryInputReport?.ai_document_metadata?.gps_address?.lines || [],
          latitude:
            activeReport?.gps_latitude ??
            activeReport?.ai_document_metadata?.gps_latitude ??
            primaryInputReport?.gps_latitude ??
            primaryInputReport?.ai_document_metadata?.gps_latitude ??
            null,
          longitude:
            activeReport?.gps_longitude ??
            activeReport?.ai_document_metadata?.gps_longitude ??
            primaryInputReport?.gps_longitude ??
            primaryInputReport?.ai_document_metadata?.gps_longitude ??
            null
        }}
        tagName={processedBy.trim() || activeUser?.name || driverName.trim() || 'Warehouse Staff'}
        multiple={true}
        onCapture={(files) => {
          if (cameraSlotKey && files?.length) {
            handleSelectPhotos(cameraSlotKey, files);
          }
        }}
      />

      <ConfirmActionModal
        isOpen={showResetTimelineConfirm}
        onClose={() => { if (!isResettingTimeline) setShowResetTimelineConfirm(false); }}
        onConfirm={async () => {
          const targets = workingBatchReports.filter(Boolean);
          if (targets.length === 0) return;
          setIsResettingTimeline(true);
          setErrorMsg('');
          try {
            const actor = String(activeUser?.name || processedBy || 'Staff').trim();
            const updatedList = [];
            for (const rep of targets) {
              const updated = await catalogService.resetReportToPending(rep.id, rep.rma_number || rep.rmaNumber, actor);
              updatedList.push(updated);
            }
            setWizardReports(updatedList);
            setSavedReport(null);
            setSavedBatchReports(null);
            setSelectedOption(null);
            setExistingClaimNumber(null);
            setDriverName('');
            setDriverLicenseNo('');
            setTruckPlate('');
            setStep('choose');
            setShowResetTimelineConfirm(false);
            onSuccess?.(updatedList.length > 1 ? updatedList : updatedList[0]);
          } catch (err) {
            setShowResetTimelineConfirm(false);
            setErrorMsg(err?.message || 'Failed resetting timeline to Pending.');
          } finally {
            setIsResettingTimeline(false);
          }
        }}
        title="Reset 4-Step Workflow Timeline?"
        subtitle="Resets the 10-calendar-day countdown and disposition/pickup outcome back to Pending."
        itemName={workingBatchReports.filter(Boolean).map((r) => r.rma_number || r.rmaNumber).filter(Boolean).join(', ') || 'Selected RMA'}
        consequenceText="Clears disposition and pickup logs back to Pending while preserving supplier name and emails."
        tone="warning"
        icon="rotate"
        confirmLabel="Reset Timeline"
        loadingLabel="Resetting..."
        isLoading={isResettingTimeline}
      />
    </>
  );
}
