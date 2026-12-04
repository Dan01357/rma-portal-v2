import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X, DollarSign, RefreshCw, Trash2, PackageCheck, Truck, Camera,
  Upload, CheckCircle2, AlertTriangle, Loader2, FileCheck2, Sparkles,
  ArrowLeft, ArrowRight, Building2, UserCheck, Settings2, Clock, Mail,
  Plus, Search
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { supplierClaimService } from '../services/supplierClaimService';
import { notificationService } from '../services/notificationService';
import { supplierDirectoryService, SUPPLIER_DIRECTORY_EVENT } from '../services/supplierDirectoryService';
import {
  extractGoogleDriveFolderId,
  formatQuantityWithPackSize,
  formatManifestBreakdown,
  getReportManifestItems,
  getItemNeedsReorder,
  formatFourChoiceOutcome,
  computeItemPiecesAndValue,
  formatPeso,
  getConsolidatedPickupItems,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  isManifestSubItem,
  formatDateYmd,
  normalizePhotoUrlArray,
  getGpsAddressDisplay,
  extractDistinctSuppliersFromItems,
  isMixedSuppliersSummary,
  isRealSupplierName,
  getReportLineItemKey,
  getBatchItemOutcome,
  isBatchItemClosed,
  buildScopedBatchReport,
  resolveBatchItemOutcomeMeta
} from '../utils/rmaHelpers';
import { stampWatermarkOnFiles } from '../utils/cameraWatermark';
import {
  groupReportItemsBySupplierForFollowUp,
  resolveReportPartyAndEmails
} from '../utils/followUpWorkflow';
import SupplierPickupFormModal from './SupplierPickupFormModal';
import CameraCaptureModal from './CameraCaptureModal';
import EmailRecipientsEditor from './EmailRecipientsEditor';
import FollowUpTimelineCard from './FollowUpTimelineCard';

function getFourOptions(isSupplierStream) {
  if (isSupplierStream) {
    return [
      {
        id: 'supplier_credit',
        title: 'Return to supplier for Debit Claim',
        subtitle: 'We return these items to the supplier so we get our money back or lessen our next order balance.',
        badge: 'Money Back / Debit Claim',
        icon: DollarSign,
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
      icon: DollarSign,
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
  initialMode = 'wizard'
}) {
  const incomingNormalized = useMemo(() => {
    const base = Array.isArray(reports) && reports.length > 0 ? reports : (report ? [report] : []);
    const parentList = [];
    const seenRmas = new Set();
    const explicitKeysByRma = {};

    const findFullParent = (entry, rmaKey) => {
      if (entry?._fullBatchReport) return entry._fullBatchReport;
      if (entry?.is_unpacked_manifest_item && Array.isArray(allReports) && allReports.length > 0) {
        const hit =
          (entry.parent_rma_id && allReports.find((p) => p && String(p.id) === String(entry.parent_rma_id))) ||
          allReports.find((p) => p && !isManifestSubItem(p, allReports) && String(p.rma_number || p.rmaNumber || '').trim() === rmaKey);
        if (hit) return hit;
      }
      return entry;
    };

    base.forEach((r) => {
      if (!r) return;
      const k = String(r.rma_number || r.rmaNumber || r.id || '').trim();
      if (!k) return;

      if (r.is_unpacked_manifest_item) {
        const itemKey = String(r._itemKey || (r._parentLineRef ? `line_${r._parentLineRef}` : '')).trim();
        if (itemKey) {
          if (!explicitKeysByRma[k]) explicitKeysByRma[k] = [];
          if (!explicitKeysByRma[k].includes(itemKey)) explicitKeysByRma[k].push(itemKey);
        }
      } else if (Array.isArray(r._selectedItemKeys) && r._selectedItemKeys.length > 0) {
        if (!explicitKeysByRma[k]) explicitKeysByRma[k] = [];
        r._selectedItemKeys.forEach((ik) => {
          const cleanIk = String(ik || '').trim();
          if (cleanIk && !explicitKeysByRma[k].includes(cleanIk)) explicitKeysByRma[k].push(cleanIk);
        });
      }

      if (!seenRmas.has(k)) {
        seenRmas.add(k);
        parentList.push(findFullParent(r, k));
      }
    });

    return {
      reports: parentList,
      explicitKeysByRma,
      rawSignature: base.map((r) => `${r?.id || r?.rma_number || ''}:${r?._itemKey || ''}:${(r?._selectedItemKeys || []).join(',')}`).join('|')
    };
  }, [reports, report, allReports]);

  const rawBatchReports = incomingNormalized.reports;
  const primaryInputReport = rawBatchReports[0] || null;
  const batchKey = incomingNormalized.rawSignature;

  const [step, setStep] = useState('choose'); // 'choose' | 'pickup' | 'done'
  const [wizardReports, setWizardReports] = useState([]);
  const [selectedItemKeysByRma, setSelectedItemKeysByRma] = useState({});
  const [bundleSearchQuery, setBundleSearchQuery] = useState('');
  const [showBundleDropdown, setShowBundleDropdown] = useState(false);
  const [directoryContacts, setDirectoryContacts] = useState(() =>
    supplierDirectoryService.getCachedDirectory({ isTestMode: rawBatchReports.some((r) => isTestRecord(r)) })
  );
  const [selectedOption, setSelectedOption] = useState(null);
  const [supplierName, setSupplierName] = useState('');
  const [supplierEmailTo, setSupplierEmailTo] = useState('');
  const [supplierEmailCc, setSupplierEmailCc] = useState('');
  const [confirmUnifySupplier, setConfirmUnifySupplier] = useState(false);
  const [scrapNeedsReorder, setScrapNeedsReorder] = useState(true);
  const [driverName, setDriverName] = useState('');
  const [driverIdType, setDriverIdType] = useState("Driver's License (LTO)");
  const [driverLicenseNo, setDriverLicenseNo] = useState('');
  const [truckPlate, setTruckPlate] = useState('');
  const [processedBy, setProcessedBy] = useState('');
  const [existingClaimNumber, setExistingClaimNumber] = useState(null);

  // Photo slots: { [slotKey]: Array<{ id, file, previewUrl, existingUrl }> }
  const [photoSlots, setPhotoSlots] = useState({});
  const objectUrlsRef = useRef([]);

  const [isScanningId, setIsScanningId] = useState(false);
  const [isScanningPlate, setIsScanningPlate] = useState(false);
  const [ocrNotice, setOcrNotice] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isResettingTimeline, setIsResettingTimeline] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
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

  const customerBranchSuggestions = useMemo(() => {
    const set = new Set();
    allReports.forEach((r) => {
      [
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
  }, [allReports]);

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
  const incomingExplicitKeysRef = useRef(incomingNormalized.explicitKeysByRma);
  incomingExplicitKeysRef.current = incomingNormalized.explicitKeysByRma;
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

    const manifestFirstItem = Array.isArray(targetReport.items) && targetReport.items.length > 0 ? targetReport.items[0] : null;
    const relatedReport = (allReportsRef.current || []).find((r) => {
      if (!r || (targetReport.id && r.id === targetReport.id)) return false;
      const sameParent = targetReport.id && r.parent_rma_id && String(r.parent_rma_id) === String(targetReport.id);
      const sameBc = bc && String(r.barcode || '').trim() === bc;
      const sameSku = sku && (String(r.code || '').trim() === sku || String(r.sku || '').trim() === sku);
      return (sameParent || sameBc || sameSku) && !isPendingSupplierName(r.supplier_name || r.supplierName || r.supplier);
    });

    const partyCandidates = reportIsSupplier
      ? [
        pickup.supplier_name,
        targetReport.supplier_name,
        targetReport.supplierName,
        targetReport.supplier,
        matchedProd?.supplier_name,
        matchedProd?.supplierName,
        matchedProd?.supplier,
        manifestFirstItem?.supplier_name,
        manifestFirstItem?.supplierName,
        relatedReport?.supplier_name,
        relatedReport?.supplierName
      ]
      : [
        pickup.customer_name,
        !isPendingSupplierName(pickup.supplier_name) ? pickup.supplier_name : '',
        targetReport.store_branch,
        targetReport.customer_name,
        targetReport.reporter_name
      ];
    const initialSupplier = partyCandidates.find((s) => !isPendingSupplierName(s)) || '';
    const cleanInitSupplier = String(initialSupplier).trim();
    const modalIsTest = activeBatchSnapshot.some((r) => isTestRecord(r));
    const cachedDirList = supplierDirectoryService.getCachedDirectory({ isTestMode: modalIsTest });
    const dirInitial = (reportIsSupplier && cleanInitSupplier)
      ? supplierDirectoryService.findBySupplierName(cleanInitSupplier, { isTestMode: modalIsTest })
      : null;
    const followUpGroups = groupReportItemsBySupplierForFollowUp(targetReport, allReports, catalogProducts, {
      directory: cachedDirList
    });
    const followUpParty = resolveReportPartyAndEmails(targetReport, catalogProducts, {
      directory: cachedDirList
    });
    const initFollowUpToSet = new Set();
    const initFollowUpCcSet = new Set();
    const pushRawEmails = (set, raw) => {
      String(raw || '')
        .split(/[,;\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s && s.includes('@'))
        .forEach((s) => set.add(s));
    };
    pushRawEmails(initFollowUpToSet, pickup.supplier_email_to);
    pushRawEmails(initFollowUpCcSet, pickup.supplier_email_cc);
    if (followUpGroups.length > 0) {
      followUpGroups.forEach((g) => {
        (g.toEmails || []).forEach((e) => initFollowUpToSet.add(e));
        (g.ccEmails || []).forEach((e) => initFollowUpCcSet.add(e));
      });
    } else {
      (followUpParty.toEmails || []).forEach((e) => initFollowUpToSet.add(e));
      (followUpParty.ccEmails || []).forEach((e) => initFollowUpCcSet.add(e));
    }
    if (initFollowUpToSet.size === 0 && dirInitial?.email_to) {
      pushRawEmails(initFollowUpToSet, dirInitial.email_to);
    }
    if (initFollowUpCcSet.size === 0 && dirInitial?.email_cc) {
      pushRawEmails(initFollowUpCcSet, dirInitial.email_cc);
    }
    const initToArr = Array.from(initFollowUpToSet);
    const initCcArr = Array.from(initFollowUpCcSet).filter((e) => !initFollowUpToSet.has(e));

    setDirectoryContacts(cachedDirList);
    setSupplierName(cleanInitSupplier);
    setSupplierEmailTo(initToArr.join(', '));
    setSupplierEmailCc(initCcArr.join(', '));
    setConfirmUnifySupplier(false);

    supplierDirectoryService.loadDirectory({ isTestMode: modalIsTest }).then((dirList) => {
      if (!isMounted || !Array.isArray(dirList)) return;
      setDirectoryContacts(dirList);
      if (!reportIsSupplier || !cleanInitSupplier) return;
      const freshMatch = supplierDirectoryService.findBySupplierName(cleanInitSupplier, { isTestMode: modalIsTest });
      if (freshMatch) {
        setSupplierEmailTo((prev) => prev.trim() ? prev : (freshMatch.email_to || ''));
        setSupplierEmailCc((prev) => prev.trim() ? prev : (freshMatch.email_cc || ''));
      }
    }).catch(() => { });

    const matchedOptId = resolveSavedOptionId(targetReport, reportIsSupplier);
    setSelectedOption(matchedOptId);
    setScrapNeedsReorder(getItemNeedsReorder(targetReport));

    setDriverName(pickup.driver_name || targetReport.driver_name || '');
    setDriverIdType(pickup.driver_id_type || targetReport.driver_id_type || "Driver's License (LTO)");
    setDriverLicenseNo(pickup.driver_license_no || '');
    setTruckPlate(pickup.truck_plate || '');

    setWizardReports(activeBatchSnapshot);
    const initialSelectionMap = {};
    const explicitMap = incomingExplicitKeysRef.current || {};
    activeBatchSnapshot.forEach((rep) => {
      const rKey = String(rep.rma_number || rep.rmaNumber || rep.id || '').trim();
      if (!rKey) return;
      const manifest = getReportManifestItems(rep, allReportsRef.current || []);
      if (manifest.length <= 1) return;
      if (Array.isArray(explicitMap[rKey]) && explicitMap[rKey].length > 0) {
        const explicitSet = new Set(explicitMap[rKey]);
        const matchedKeys = manifest
          .map((it, idx) => {
            const k = getReportLineItemKey(it, idx);
            const lk = `line_${idx + 1}`;
            return (explicitSet.has(k) || explicitSet.has(lk)) ? k : null;
          })
          .filter(Boolean);
        initialSelectionMap[rKey] = matchedKeys.length > 0
          ? matchedKeys
          : manifest.map((it, idx) => getReportLineItemKey(it, idx));
      } else {
        const openKeys = manifest
          .map((it, idx) => (!isBatchItemClosed(it, rep, idx) ? getReportLineItemKey(it, idx) : null))
          .filter(Boolean);
        initialSelectionMap[rKey] = openKeys.length > 0
          ? openKeys
          : manifest.map((it, idx) => getReportLineItemKey(it, idx));
      }
    });
    setSelectedItemKeysByRma(initialSelectionMap);
    setBundleSearchQuery('');
    setShowBundleDropdown(false);
    const savedProcessor = String(
      pickup.processed_by ||
      meta.simple_rtv_updated_by ||
      activeBatchSnapshot
        .map((r) => r?.ai_document_metadata?.supplier_pickup?.processed_by || r?.ai_document_metadata?.simple_rtv_updated_by)
        .find((v) => String(v || '').trim()) ||
      ''
    ).trim();
    setProcessedBy(savedProcessor);

    const hydratedPhotos = activeBatchSnapshot.find((r) => r?.ai_document_metadata?.supplier_pickup?.photos)?.ai_document_metadata?.supplier_pickup?.photos || pickup.photos || {};
    const hydratedSlots = {};
    PICKUP_PHOTO_SLOTS.forEach((slot) => {
      const urlSet = new Set();
      const keysToCheck = Array.isArray(slot.legacyKeys) ? slot.legacyKeys : [slot.key];
      keysToCheck.forEach((k) => {
        normalizePhotoUrlArray(hydratedPhotos[k]).forEach((u) => urlSet.add(u));
      });
      hydratedSlots[slot.key] = Array.from(urlSet).slice(0, MAX_PHOTOS_PER_SLOT).map((url, idx) => ({
        id: `${slot.key}-existing-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file: null,
        previewUrl: url,
        existingUrl: url
      }));
    });
    setPhotoSlots(hydratedSlots);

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
    setOcrNotice(null);
    setUploadProgress('');
    setSavedReport(null);
    setSavedBatchReports(null);

    const isPickedUpNow = activeBatchSnapshot.some((r) => Boolean(
      r?.ai_document_metadata?.supplier_pickup?.picked_up_at ||
      String(r?.status || '').toLowerCase() === 'picked_up'
    ));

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

  const scopedWorkingBatchReports = useMemo(() => {
    return workingBatchReports
      .map((rep) => {
        const rKey = String(rep?.rma_number || rep?.rmaNumber || rep?.id || '').trim();
        const manifest = getReportManifestItems(rep, allReports);
        if (manifest.length <= 1) return rep;
        const savedKeys = selectedItemKeysByRma[rKey];
        if (!Array.isArray(savedKeys)) return rep;
        return buildScopedBatchReport(rep, new Set(savedKeys), allReports);
      })
      .filter(Boolean);
  }, [workingBatchReports, selectedItemKeysByRma, allReports]);

  const distinctSuppliersInBatch = useMemo(() => {
    const map = new Map();
    const addCandidate = (rawVal) => {
      if (!isRealSupplierName(rawVal) || isPendingSupplierName(rawVal)) return;
      const clean = String(rawVal).trim();
      const k = clean.toLowerCase();
      if (!map.has(k)) map.set(k, clean);
    };

    scopedWorkingBatchReports.forEach((r) => {
      const items = getReportManifestItems(r, allReports);
      const itemSuppliers = extractDistinctSuppliersFromItems(items);
      if (itemSuppliers.length > 0) {
        itemSuppliers.forEach(addCandidate);
      } else {
        const cand = [
          r?.ai_document_metadata?.supplier_pickup?.supplier_name,
          r?.supplier_name,
          r?.supplierName,
          r?.supplier
        ].find((s) => isRealSupplierName(s) && !isPendingSupplierName(s));
        addCandidate(cand);
      }
    });
    return Array.from(map.values());
  }, [scopedWorkingBatchReports, allReports]);

  const wizardCurrentIsTest = useMemo(
    () => workingBatchReports.some((r) => isTestRecord(r)),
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
        if (!r || isTrashedRecord(r) || isArchivedRecord(r) || isManifestSubItem(r, allReports)) return false;
        if (Boolean(isTestRecord(r)) !== Boolean(wizardCurrentIsTest)) return false;
        const rStream = r.rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
        if (rStream !== primaryStream) return false;
        const key = String(r.rma_number || r.rmaNumber || r.id || '').trim();
        if (!key || activeBatchIdsSet.has(key)) return false;
        if (!q) return true;
        const parentMatch = (
          key.toLowerCase().includes(q) ||
          String(r.name || '').toLowerCase().includes(q) ||
          String(r.code || r.sku || '').toLowerCase().includes(q) ||
          String(r.barcode || '').toLowerCase().includes(q) ||
          String(r.supplier_name || '').toLowerCase().includes(q) ||
          String(r.store_branch || '').toLowerCase().includes(q)
        );
        if (parentMatch) return true;
        const childItems = getReportManifestItems(r, allReports);
        return childItems.some((it) => (
          String(it?.name || it?.productName || '').toLowerCase().includes(q) ||
          String(it?.code || it?.sku || '').toLowerCase().includes(q) ||
          String(it?.barcode || '').toLowerCase().includes(q) ||
          String(it?.supplier_name || it?.supplierName || '').toLowerCase().includes(q)
        ));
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
    const prof = notificationService.getEmailProfile(activeWizardEmailType, Boolean(wizardCurrentIsTest));
    setWizardCustomRecipients({ toList: prof.toList || [], ccList: prof.ccList || [] });
  }, [isOpen, activeWizardEmailType, wizardCurrentIsTest]);

  if (!isOpen || !primaryInputReport) return null;

  const activeBatchReports = (Array.isArray(savedBatchReports) && savedBatchReports.length > 0)
    ? savedBatchReports
    : scopedWorkingBatchReports;

  const batchRmaEntries = workingBatchReports
    .map((rep) => {
      const rKey = String(rep?.rma_number || rep?.rmaNumber || rep?.id || '').trim();
      const lines = getReportManifestItems(rep, allReports);
      if (lines.length <= 1) return null;
      const selectedKeys = Array.isArray(selectedItemKeysByRma[rKey])
        ? selectedItemKeysByRma[rKey]
        : lines.map((it, idx) => getReportLineItemKey(it, idx));
      return {
        report: rep,
        rmaKey: rKey,
        lines,
        selectedKeys,
        selectedSet: new Set(selectedKeys)
      };
    })
    .filter(Boolean);

  const hasPartialBatchSelection = batchRmaEntries.some((entry) => entry.selectedKeys.length < entry.lines.length);

  const handleToggleBatchItem = (rmaKey, itemKey) => {
    setSelectedItemKeysByRma((prev) => {
      const entry = batchRmaEntries.find((e) => e.rmaKey === rmaKey);
      const current = Array.isArray(prev[rmaKey])
        ? prev[rmaKey]
        : (entry ? entry.lines.map((it, idx) => getReportLineItemKey(it, idx)) : []);
      const exists = current.includes(itemKey);
      const next = exists ? current.filter((k) => k !== itemKey) : [...current, itemKey];
      return { ...prev, [rmaKey]: next };
    });
    setSavedBatchReports(null);
    setErrorMsg('');
  };

  const handleSetBatchItemsSelection = (rmaKey, nextKeys) => {
    setSelectedItemKeysByRma((prev) => ({
      ...prev,
      [rmaKey]: Array.from(new Set(nextKeys))
    }));
    setSavedBatchReports(null);
    setErrorMsg('');
  };

  const handlePartyNameChange = (nextVal) => {
    setSupplierName(nextVal);
    if (errorMsg) setErrorMsg('');
    if (!partyStreamIsSupplier) return;
    const dirMatch = supplierDirectoryService.findBySupplierName(nextVal, { isTestMode: wizardCurrentIsTest });
    if (dirMatch) {
      setSupplierEmailTo((prev) => (prev.trim() ? prev : (dirMatch.email_to || '')));
      setSupplierEmailCc((prev) => (prev.trim() ? prev : (dirMatch.email_cc || '')));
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
    const candLines = getReportManifestItems(candidate, allReports);
    if (candLines.length > 1) {
      const openEntries = candLines
        .map((it, idx) => ({
          it,
          idx,
          key: getReportLineItemKey(it, idx),
          isOpen: !isBatchItemClosed(it, candidate, idx)
        }))
        .filter((e) => e.isOpen);
      const pool = openEntries.length > 0
        ? openEntries
        : candLines.map((it, idx) => ({ it, idx, key: getReportLineItemKey(it, idx), isOpen: true }));
      const activeSupNorm = supplierName.trim().toLowerCase();
      const supMatched = activeSupNorm && !isPendingSupplierName(activeSupNorm)
        ? pool.filter((e) => String(e.it?.supplier_name || e.it?.supplierName || e.it?.supplier || '').trim().toLowerCase() === activeSupNorm)
        : [];
      const defaultKeys = (supMatched.length > 0 && supMatched.length < pool.length)
        ? supMatched.map((e) => e.key)
        : pool.map((e) => e.key);
      setSelectedItemKeysByRma((prev) => ({
        ...prev,
        [candKey]: defaultKeys
      }));
    }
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
    setSelectedItemKeysByRma((prev) => {
      if (!(targetRmaNum in prev)) return prev;
      const next = { ...prev };
      delete next[targetRmaNum];
      return next;
    });
    setSavedBatchReports(null);
  };
  const activeReport = savedReport || activeBatchReports[0] || workingBatchReports[0] || primaryInputReport;
  const isConsolidatedBatch = activeBatchReports.length > 1;
  const batchRmaNumbers = activeBatchReports.map((r) => r.rma_number || r.rmaNumber || String(r.id || '')).filter(Boolean);
  const rmaNumber = activeReport.rma_number || activeReport.rmaNumber || activeReport.id || 'N/A';
  const isTest = workingBatchReports.some((r) => isTestRecord(r));
  const isSupplierStream = activeReport.rma_type === 'supplier_outbound';
  const optionsList = getFourOptions(isSupplierStream);

  const hasMultipleSuppliersConflict = (isConsolidatedBatch || batchRmaEntries.length > 0) && distinctSuppliersInBatch.length > 1;

  const batchSummary = activeBatchReports.length > 0
    ? getConsolidatedPickupItems({
        report: activeReport,
        reports: activeBatchReports,
        allReports,
        catalogProducts,
        combineIdentical: false
      })
    : { items: [], rawCount: 0, hasCombinableDuplicates: false };
  const grandBatchPieces = batchSummary.items.reduce((s, it) => s + it.totalPieces, 0);
  const grandBatchValue = batchSummary.items.reduce((s, it) => s + it.lineTotal, 0);

  const manifestItems = getReportManifestItems(activeReport, allReports);
  const isManifest = manifestItems.length > 1 || Number(activeReport.total_items) > 1;
  const currentOutcome = formatFourChoiceOutcome(activeReport);
  const isAlreadyPickedUp = currentOutcome.isPickedUp;
  const supplierMissing = isPendingSupplierName(supplierName);
  const effectiveClaimNumber = hasPartialBatchSelection
    ? (currentOutcome.claimNumber || (Array.isArray(savedBatchReports) && savedBatchReports.length > 0 ? existingClaimNumber : null) || null)
    : (existingClaimNumber ||
       currentOutcome.claimNumber ||
       activeBatchReports.map((r) => extractExistingClaimIdFromReport(r)).find(Boolean) ||
       null);

  const handleSelectPhotos = async (slotKey, filesInput) => {
    const incomingFiles = filesInput instanceof File
      ? [filesInput]
      : Array.from(filesInput || []).filter((f) => Boolean(f));
    if (incomingFiles.length === 0) return;

    const slotObj = PICKUP_PHOTO_SLOTS.find((s) => s.key === slotKey);
    const currentSlotList = Array.isArray(photoSlots[slotKey]) ? photoSlots[slotKey] : [];
    const currentTotalCount = PICKUP_PHOTO_SLOTS.reduce(
      (sum, s) => sum + (Array.isArray(photoSlots[s.key]) ? photoSlots[s.key].length : 0),
      0
    );

    const slotRemaining = Math.max(0, MAX_PHOTOS_PER_SLOT - currentSlotList.length);
    const totalRemaining = Math.max(0, MAX_TOTAL_PICKUP_PHOTOS - currentTotalCount);
    const allowedCount = Math.min(slotRemaining, totalRemaining);

    if (slotRemaining <= 0) {
      setErrorMsg(`Maximum ${MAX_PHOTOS_PER_SLOT} photos allowed for "${slotObj?.title || slotKey}". Remove a photo to add another.`);
      return;
    }
    if (totalRemaining <= 0) {
      setErrorMsg(`Maximum ${MAX_TOTAL_PICKUP_PHOTOS} total pickup photos reached across all 5 categories. Remove a photo first.`);
      return;
    }

    const acceptedFiles = incomingFiles.slice(0, allowedCount);
    if (incomingFiles.length > allowedCount) {
      setErrorMsg(
        `Maximum ${MAX_PHOTOS_PER_SLOT} photos per slot (${MAX_TOTAL_PICKUP_PHOTOS} total). Added ${acceptedFiles.length} photo(s); ${incomingFiles.length - acceptedFiles.length} extra photo(s) were skipped.`
      );
    } else {
      setErrorMsg('');
    }

    const reportGeoAddr = getGpsAddressDisplay(activeReport) || getGpsAddressDisplay(primaryInputReport);
    const stampedFiles = await stampWatermarkOnFiles(acceptedFiles, {
      addressText: reportGeoAddr,
      tagText: processedBy.trim() || activeUser?.name || driverName.trim() || 'Warehouse Staff'
    });

    const newEntries = stampedFiles.map((file, idx) => {
      const previewUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(previewUrl);
      return {
        id: `${slotKey}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl,
        existingUrl: ''
      };
    });

    setPhotoSlots((prev) => {
      const prevList = Array.isArray(prev[slotKey]) ? prev[slotKey] : [];
      const prevTotal = PICKUP_PHOTO_SLOTS.reduce(
        (sum, s) => sum + (Array.isArray(prev[s.key]) ? prev[s.key].length : 0),
        0
      );
      const room = Math.max(0, Math.min(MAX_PHOTOS_PER_SLOT - prevList.length, MAX_TOTAL_PICKUP_PHOTOS - prevTotal));
      if (room <= 0) return prev;
      return {
        ...prev,
        [slotKey]: [...prevList, ...newEntries.slice(0, room)]
      };
    });

    // Auto-read Driver's Valid Gov't / Legal ID Front with Gemini AI Vision on first ID photo when Driver Name & ID # are empty
    if (
      slotKey === 'driver_license_front' &&
      currentSlotList.length === 0 &&
      !driverName.trim() &&
      !driverLicenseNo.trim()
    ) {
      setIsScanningId(true);
      setOcrNotice({ type: 'info', text: 'Reading Driver Name, Valid ID Type & ID # from photo...' });
      try {
        const res = await catalogService.inspectDriverLicense(acceptedFiles[0]);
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
      } catch (err) {
        console.warn('Valid ID OCR warning:', err);
        setOcrNotice({
          type: 'warn',
          text: 'Photo saved! Auto-read unavailable right now — please select Valid ID Type and enter Name & ID # below.'
        });
      } finally {
        setIsScanningId(false);
      }
    }

    // Auto-read Delivery Truck Plate Number with Gemini AI Vision on first Slot 3 photo when Truck Plate is empty
    if (
      slotKey === 'truck_plate' &&
      currentSlotList.length === 0 &&
      !truckPlate.trim()
    ) {
      setIsScanningPlate(true);
      setOcrNotice({ type: 'info', text: 'Reading Delivery Truck Plate Number from photo...' });
      try {
        const res = await catalogService.inspectTruckPlate(acceptedFiles[0]);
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
      } catch (err) {
        console.warn('Truck Plate OCR warning:', err);
        setOcrNotice({
          type: 'warn',
          text: 'Photo saved! Truck plate auto-read unavailable right now — please enter Truck Plate Number manually below.'
        });
      } finally {
        setIsScanningPlate(false);
      }
    }
  };

  const handleRemovePhoto = (slotKey, photoId) => {
    setErrorMsg('');
    setPhotoSlots((prev) => {
      const prevList = Array.isArray(prev[slotKey]) ? prev[slotKey] : [];
      const target = prevList.find((item) => item.id === photoId);
      if (target?.previewUrl && !target?.existingUrl) {
        try { URL.revokeObjectURL(target.previewUrl); } catch { }
      }
      return {
        ...prev,
        [slotKey]: prevList.filter((item) => item.id !== photoId)
      };
    });
  };

  const handleSaveSimpleDecision = async (optionId, waitOnly = false) => {
    setErrorMsg('');
    const opt = optionsList.find((o) => o.id === optionId);
    if (!opt) return;

    if (scopedWorkingBatchReports.length === 0 || batchSummary.items.length === 0) {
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
        `Single-Supplier Guard: Bundled RMAs come from different suppliers (${distinctSuppliersInBatch.join(', ')}). Check "Unify supplier across all bundled RMAs" below or go back and filter to one supplier.`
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
      const scopedUpdatedList = [];
      const targetsToSave = scopedWorkingBatchReports;
      for (let i = 0; i < targetsToSave.length; i++) {
        const scopedRep = targetsToSave[i];
        const fullRep = scopedRep._fullBatchReport || scopedRep;
        const isPartialRep = Boolean(scopedRep._isPartialBatchSelection);
        const selKeys = Array.isArray(scopedRep._selectedItemKeys) ? scopedRep._selectedItemKeys : [];
        const selRefs = Array.isArray(scopedRep._selectedLineRefs) ? scopedRep._selectedLineRefs : [];
        const itemScopeTag = isPartialRep
          ? ` [Per-Item: ${selKeys.length} of ${scopedRep._totalBatchItemsCount} item(s)]`
          : '';

        if (isConsolidatedBatch) {
          setUploadProgress(`Updating RMA ${i + 1} of ${targetsToSave.length} (${scopedRep.rma_number})...`);
        }
        const repMeta = (scopedRep.ai_document_metadata && typeof scopedRep.ai_document_metadata === 'object')
          ? scopedRep.ai_document_metadata
          : {};
        const repPickup = (repMeta.supplier_pickup && typeof repMeta.supplier_pickup === 'object')
          ? repMeta.supplier_pickup
          : {};

        const updatedPickup = (Object.keys(repPickup).length > 0 || supplierEmailTo.trim() || supplierEmailCc.trim() || isConsolidatedBatch || (!isSupplierStream && cleanSupplier))
          ? {
            ...repPickup,
            disposition: optionId,
            disposition_label: opt.title,
            supplier_name: isSupplierStream ? effectiveSupplier : (!isPendingSupplierName(scopedRep.supplier_name) ? scopedRep.supplier_name : ''),
            ...(isSupplierStream ? {} : { customer_name: cleanSupplier || repPickup.customer_name || scopedRep.store_branch || '' }),
            supplier_email_to: supplierEmailTo.trim(),
            supplier_email_cc: supplierEmailCc.trim(),
            ...(isConsolidatedBatch ? { consolidated_rma_numbers: batchRmaNumbers } : {}),
            picked_up_at: null,
            updated_at: nowIso,
            processed_by: cleanProcessedBy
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

        const updated = await catalogService.saveSimpleSupplierRtvDisposition(fullRep, {
          disposition: optionId,
          status: nextStatus,
          warehouse_location: nextLocation,
          supplier_name: isSupplierStream ? effectiveSupplier : (scopedRep.supplier_name || effectiveSupplier),
          unifyMixedSuppliers: Boolean(confirmUnifySupplier),
          selectedItemKeys: selKeys.length > 0 ? selKeys : undefined,
          selectedLineRefs: selRefs.length > 0 ? selRefs : undefined,
          actorName: cleanProcessedBy,
          inspected_by: cleanProcessedBy,
          clearWorkflowResolution: true,
          auditAction: isConsolidatedBatch ? 'CONSOLIDATED_4CHOICE_DECISION' : 'SIMPLE_4CHOICE_DECISION',
          auditNote: `Staff selected "${opt.title}"${auditDetail}${itemScopeTag}${isConsolidatedBatch ? ` [Batch of ${targetsToSave.length} RMAs]` : ''}`,
          metadataPatch
        });
        dbUpdatedList.push(updated);
        if (isPartialRep) {
          const scopedFresh = buildScopedBatchReport(updated, new Set(selKeys), allReports) || scopedRep;
          scopedUpdatedList.push({
            ...scopedFresh,
            status: nextStatus,
            disposition: optionId,
            warehouse_location: nextLocation,
            ai_document_metadata: {
              ...(scopedFresh.ai_document_metadata || {}),
              ...metadataPatch
            }
          });
        } else {
          scopedUpdatedList.push(updated);
        }
      }

      if (optionId === 'scrap' || optionId === 'restock_good') {
        setUploadProgress(
          isConsolidatedBatch
            ? `Sending ONE consolidated email for ${scopedUpdatedList.length} RMAs...`
            : 'Sending lifecycle email notification...'
        );
        try {
          await notificationService.sendRmaLifecycleNotification({
            eventType: optionId === 'scrap' ? 'scrapped' : 'restocked',
            report: scopedUpdatedList[0],
            reports: scopedUpdatedList,
            allReports,
            catalogProducts,
            actorName: cleanProcessedBy,
            isTestMode: isTest,
            customRecipients: wizardCustomRecipients
          });
        } catch (mailErr) {
          console.warn('Non-blocking error sending 4-Choice lifecycle email:', mailErr);
        }
      }

      setSavedReport(scopedUpdatedList[0]);
      setSavedBatchReports(scopedUpdatedList);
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
    if (scopedWorkingBatchReports.length === 0 || batchSummary.items.length === 0) {
      setErrorMsg('Please select at least 1 item to include on the Debit Claim / Replacement Form before continuing.');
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
        `Single-Supplier Guard: Bundled RMAs come from different suppliers (${distinctSuppliersInBatch.join(', ')}). Check "Unify supplier across all bundled RMAs" or go back and filter to one supplier.`
      );
      return;
    }

    const cleanEmailTo = supplierEmailTo.trim();
    const cleanEmailCc = supplierEmailCc.trim();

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

    setIsSaving(true);
    try {
      let currentFolderId = extractGoogleDriveFolderId(
        activeReport.google_drive_folder_id || activeReport.google_drive_folder_url
      );
      let currentFolderUrl = activeReport.google_drive_folder_url || '';

      const uploadedUrlMap = {};
      const pendingUploads = [];
      PICKUP_PHOTO_SLOTS.forEach((slot) => {
        const entries = Array.isArray(photoSlots[slot.key]) ? photoSlots[slot.key] : [];
        uploadedUrlMap[slot.key] = new Array(entries.length).fill('');
        entries.forEach((entry, idx) => {
          if (entry?.file) {
            pendingUploads.push({ slot, idx, entry });
          } else if (entry?.existingUrl) {
            uploadedUrlMap[slot.key][idx] = entry.existingUrl;
          }
        });
      });

      const newPhotoUrls = [];
      const totalToUpload = pendingUploads.length;
      if (totalToUpload > 0) {
        let completedUploads = 0;

        // Upload the first new photo sequentially to obtain/reuse currentFolderId before batch concurrency
        const firstTask = pendingUploads[0];
        setUploadProgress(`Uploading 1 of ${totalToUpload} photos (${firstTask.slot.title})...`);
        const firstRes = await catalogService.uploadPhotoWithDetails(
          firstTask.entry.file,
          rmaNumber,
          firstTask.slot.category,
          {
            targetFolderId: currentFolderId || null,
            driverName: driverName.trim(),
            truckPlate: truckPlate.trim(),
            supplierName: cleanSupplier
          }
        );
        if (!firstRes?.url) {
          throw new Error(`Photo upload failed for "${firstTask.slot.title}". Please check connection and retry.`);
        }
        uploadedUrlMap[firstTask.slot.key][firstTask.idx] = firstRes.url;
        newPhotoUrls.push(firstRes.url);
        completedUploads = 1;
        if (!currentFolderId && firstRes.rmaFolderId) currentFolderId = firstRes.rmaFolderId;
        if (!currentFolderUrl && firstRes.rmaFolderUrl) currentFolderUrl = firstRes.rmaFolderUrl;

        // Upload remaining new photos in controlled batches of 4
        const UPLOAD_BATCH_SIZE = 4;
        const remainingTasks = pendingUploads.slice(1);
        for (let b = 0; b < remainingTasks.length; b += UPLOAD_BATCH_SIZE) {
          const chunk = remainingTasks.slice(b, b + UPLOAD_BATCH_SIZE);
          setUploadProgress(`Uploading ${completedUploads + 1} of ${totalToUpload} photos...`);
          const chunkResults = await Promise.all(
            chunk.map(async (task) => {
              const res = await catalogService.uploadPhotoWithDetails(
                task.entry.file,
                rmaNumber,
                task.slot.category,
                {
                  targetFolderId: currentFolderId || null,
                  driverName: driverName.trim(),
                  truckPlate: truckPlate.trim(),
                  supplierName: cleanSupplier
                }
              );
              if (!res?.url) {
                throw new Error(`Photo upload failed for "${task.slot.title}". Please check connection and retry.`);
              }
              completedUploads += 1;
              setUploadProgress(`Uploading ${completedUploads} of ${totalToUpload} photos...`);
              if (!currentFolderId && res.rmaFolderId) currentFolderId = res.rmaFolderId;
              if (!currentFolderUrl && res.rmaFolderUrl) currentFolderUrl = res.rmaFolderUrl;
              return { task, res };
            })
          );
          chunkResults.forEach(({ task, res }) => {
            uploadedUrlMap[task.slot.key][task.idx] = res.url;
            newPhotoUrls.push(res.url);
          });
        }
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

      // Reuse existing RTV- / BUF- ref ONLY if it belongs to the currently selected items (never steal a sibling item's claim ID in a partial batch)
      const selectedItemOwnClaim = scopedWorkingBatchReports
        .map((sr) => {
          if (sr._isPartialBatchSelection) {
            const firstSelected = Array.isArray(sr.items) && sr.items[0] ? sr.items[0] : null;
            return firstSelected
              ? resolveBatchItemOutcomeMeta(firstSelected, sr._fullBatchReport || sr, Number(firstSelected._parentLineRef || 1) - 1).claim_number
              : null;
          }
          return extractExistingClaimIdFromReport(sr);
        })
        .find(Boolean) || null;
      let resolvedClaimNumber = hasPartialBatchSelection
        ? (selectedItemOwnClaim || null)
        : (effectiveClaimNumber || existingPickup.claim_number || null);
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
        const existingInStore = !hasPartialBatchSelection
          ? (existingClaimsList || []).find((c) =>
              Array.isArray(c.items) && c.items.some((it) => batchRmaNumbers.includes(it.rma_number))
            )
          : null;
        if (existingInStore) {
          resolvedClaimNumber = existingInStore.claimNumber || existingInStore.claim_number;
        } else {
          resolvedClaimNumber = supplierClaimService.generateRtvId(existingClaimsList || [], isTest);
        }
      } else if (!isSupplierStream && activeOpt.id === 'customer_exchange' && !resolvedClaimNumber) {
        resolvedClaimNumber = supplierClaimService.generateBufferId([...allReports, ...scopedWorkingBatchReports], isTest);
      }

      if (resolvedClaimNumber) {
        setExistingClaimNumber(resolvedClaimNumber);
      }

      const targetsToSave = scopedWorkingBatchReports;
      setUploadProgress(
        isConsolidatedBatch
          ? `Synchronizing ${targetsToSave.length} bundled RMAs (${resolvedClaimNumber || rmaNumber})...`
          : 'Saving pickup verification & generating Letter form...'
      );
      const nowIso = new Date().toISOString();
      const pickedUpAtIso = (!hasPartialBatchSelection && existingPickup.picked_up_at) || nowIso;

      const dbUpdatedList = [];
      const scopedUpdatedList = [];
      for (let idx = 0; idx < targetsToSave.length; idx++) {
        const scopedRep = targetsToSave[idx];
        const fullRep = scopedRep._fullBatchReport || scopedRep;
        const isPartialRep = Boolean(scopedRep._isPartialBatchSelection);
        const selKeys = Array.isArray(scopedRep._selectedItemKeys) ? scopedRep._selectedItemKeys : [];
        const selRefs = Array.isArray(scopedRep._selectedLineRefs) ? scopedRep._selectedLineRefs : [];
        const itemScopeTag = isPartialRep
          ? ` [Per-Item: ${selKeys.length} of ${scopedRep._totalBatchItemsCount} item(s)]`
          : '';

        const repMeta = (scopedRep.ai_document_metadata && typeof scopedRep.ai_document_metadata === 'object')
          ? scopedRep.ai_document_metadata
          : {};
        const repPickup = (repMeta.supplier_pickup && typeof repMeta.supplier_pickup === 'object')
          ? repMeta.supplier_pickup
          : {};

        const pickupPayload = {
          ...repPickup,
          disposition: activeOpt.id,
          disposition_label: activeOpt.title,
          claim_number: resolvedClaimNumber || null,
          consolidated_rma_numbers: batchRmaNumbers,
          ...(isPartialRep ? { item_keys: selKeys, line_refs: selRefs } : {}),
          supplier_name: isSupplierStream ? cleanSupplier : (!isPendingSupplierName(scopedRep.supplier_name) ? scopedRep.supplier_name : ''),
          ...(isSupplierStream ? {} : { customer_name: cleanSupplier }),
          supplier_email_to: cleanEmailTo,
          supplier_email_cc: cleanEmailCc,
          driver_name: driverName.trim(),
          driver_id_type: driverIdType.trim() || "Driver's License (LTO)",
          driver_license_no: driverLicenseNo.trim(),
          truck_plate: truckPlate.trim().toUpperCase(),
          photos: uploadedUrlMap,
          drive_folder_id: currentFolderId || null,
          drive_folder_url: currentFolderUrl || null,
          picked_up_at: (!isPartialRep && repPickup.picked_up_at) || pickedUpAtIso,
          updated_at: nowIso,
          processed_by: cleanProcessedBy
        };

        const nextLocation = isSupplierStream ? 'Supplier Return Area (RTV)' : 'Customer Return Area';
        const updatedRep = await catalogService.saveSimpleSupplierRtvDisposition(fullRep, {
          disposition: activeOpt.id,
          status: 'picked_up',
          warehouse_location: nextLocation,
          supplier_name: isSupplierStream ? cleanSupplier : (scopedRep.supplier_name || cleanSupplier),
          unifyMixedSuppliers: Boolean(confirmUnifySupplier),
          selectedItemKeys: selKeys.length > 0 ? selKeys : undefined,
          selectedLineRefs: selRefs.length > 0 ? selRefs : undefined,
          actorName: cleanProcessedBy,
          inspected_by: cleanProcessedBy,
          clearWorkflowResolution: true,
          google_drive_folder_id: currentFolderId || null,
          google_drive_folder_url: currentFolderUrl || null,
          appendPhotoUrls: newPhotoUrls,
          auditAction: repPickup.picked_up_at && !isPartialRep ? 'PICKUP_DETAILS_UPDATED' : 'SUPPLIER_DRIVER_PICKUP_VERIFIED',
          auditNote: `${repPickup.picked_up_at && !isPartialRep ? 'Updated' : 'Picked up by'} ${driverName.trim()} (Plate ${truckPlate.trim().toUpperCase()}) for "${activeOpt.title}"${resolvedClaimNumber ? ` [${resolvedClaimNumber}]` : ''}${itemScopeTag}${isConsolidatedBatch ? ` (Consolidated Batch: ${batchRmaNumbers.length} RMAs)` : ''} with ${totalSavedPhotosCount} Drive photo(s) archived.`,
          metadataPatch: {
            simple_rtv_disposition: activeOpt.id,
            simple_rtv_label: activeOpt.title,
            simple_rtv_updated_at: pickupPayload.picked_up_at,
            simple_rtv_updated_by: cleanProcessedBy,
            needs_reorder: false,
            supplier_pickup: pickupPayload
          }
        });
        dbUpdatedList.push(updatedRep);

        if (isPartialRep) {
          const scopedFresh = buildScopedBatchReport(updatedRep, new Set(selKeys), allReports) || scopedRep;
          scopedUpdatedList.push({
            ...scopedFresh,
            status: 'picked_up',
            disposition: activeOpt.id,
            warehouse_location: nextLocation,
            ai_document_metadata: {
              ...(scopedFresh.ai_document_metadata || {}),
              simple_rtv_disposition: activeOpt.id,
              simple_rtv_label: activeOpt.title,
              simple_rtv_updated_at: pickupPayload.picked_up_at,
              simple_rtv_updated_by: cleanProcessedBy,
              supplier_pickup: pickupPayload
            }
          });
        } else {
          scopedUpdatedList.push(updatedRep);
        }
      }

      // Persist ONE consolidated Claim record containing STRICTLY the selected items
      if ((shouldPersistSupplierClaim || resolvedClaimNumber) && isSupplierStream && resolvedClaimNumber) {
        const claimItems = [];
        scopedUpdatedList.forEach((rep) => {
          const repRma = rep.rma_number || rep.rmaNumber;
          const repChildren = getReportManifestItems(rep, allReports);
          const lines = repChildren.length > 0 ? repChildren : [rep];
          lines.forEach((it) => {
            const calc = computeItemPiecesAndValue(it, catalogProducts);
            claimItems.push({
              ...it,
              rma_number: repRma,
              supplier_name: cleanSupplier,
              quantity: calc.rawQty || Number(it.quantity) || 1,
              price: calc.recordedUnitPrice,
              price_with_vat: calc.recordedUnitPrice
            });
          });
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
            ? `[TEST_MODE] Sandbox${isConsolidatedBatch ? ' Consolidated' : ''} RTV Claim (${batchRmaNumbers.length} RMAs${hasPartialBatchSelection ? ' — Per-Item Scoped' : ''})`
            : (isConsolidatedBatch ? `Consolidated Claim (${batchRmaNumbers.length} RMAs${hasPartialBatchSelection ? ' — Per-Item Scoped' : ''}): ${batchRmaNumbers.join(', ')}` : (hasPartialBatchSelection ? 'Per-Item Scoped Batch Claim' : '')),
          isTest,
          preserveReportFields: true,
          skipParentNotesTag: hasPartialBatchSelection
        });

        const tag = `[RTV: ${resolvedClaimNumber}]`;
        if (!hasPartialBatchSelection) {
          for (let i = 0; i < scopedUpdatedList.length; i++) {
            const curNotes = String(scopedUpdatedList[i]?.notes || '');
            if (!curNotes.includes(tag)) {
              scopedUpdatedList[i] = {
                ...scopedUpdatedList[i],
                notes: curNotes ? `${curNotes}\n${tag}` : tag
              };
            }
          }
        }
      }

      const isExchangeOutcome =
        activeOpt.id === 'supplier_exchange' ||
        activeOpt.id === 'customer_exchange';
      setUploadProgress(
        isConsolidatedBatch
          ? `Generating consolidated PDF & emailing for ${scopedUpdatedList.length} RMAs...`
          : 'Generating PDF form & dispatching email notification...'
      );
      try {
        await notificationService.sendRmaLifecycleNotification({
          eventType: isExchangeOutcome ? 'pickup_replacement' : 'pickup_debit_claim',
          report: scopedUpdatedList[0],
          reports: scopedUpdatedList,
          allReports,
          catalogProducts,
          actorName: cleanProcessedBy,
          isTestMode: isTest,
          customRecipients: wizardCustomRecipients
        });
      } catch (mailErr) {
        console.warn('Non-blocking error sending pickup notification email:', mailErr);
      }

      setSavedReport(scopedUpdatedList[0]);
      setSavedBatchReports(scopedUpdatedList);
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
  const totalPhotoCount = PICKUP_PHOTO_SLOTS.reduce(
    (sum, s) => sum + (Array.isArray(photoSlots[s.key]) ? photoSlots[s.key].length : 0),
    0
  );
  const newPendingPhotoCount = PICKUP_PHOTO_SLOTS.reduce(
    (sum, s) => sum + (Array.isArray(photoSlots[s.key]) ? photoSlots[s.key].filter((p) => p?.file).length : 0),
    0
  );
  const processedByMissing = !processedBy.trim();
  const chosenOptionObj = optionsList.find((o) => o.id === selectedOption);
  const existingFormLabel = !isSupplierStream
    ? (currentOutcome.formType === 'replacement' ? 'Buffer Replacement Form' : 'Credit Return Form')
    : (currentOutcome.formType === 'replacement' ? 'Replacement Form' : 'Debit Claim Form');
  const activePartySuggestions = isSupplierStream ? supplierSuggestions : customerBranchSuggestions;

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
                  ? 'Step 1 of 2: Choose 4-Choice Outcome (Edit or Update Anytime)'
                  : step === 'pickup'
                    ? (isSupplierStream
                      ? 'Step 2 of 2: Driver Pickup Verification, Supplier Emails & Drive Photos (Max 10/Slot)'
                      : 'Step 2 of 2: Customer Handover Verification, Customer Emails & Drive Photos (Max 10/Slot)')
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

            {/* Interactive Add / Bundle Another RMA to This Pickup */}
            {step !== 'done' && (
              <div className="p-2.5 sm:p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-black text-indigo-950 dark:text-indigo-100 flex items-center flex-wrap gap-1.5">
                    <Plus className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>Add / Bundle Another RMA to This Pickup</span>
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
                    const batchEntry = batchRmaEntries.find((e) => e.rmaKey === num);
                    return (
                      <span
                        key={num || repIdx}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 font-mono text-[11px] font-bold text-indigo-900 dark:text-indigo-100"
                      >
                        <span>{num}</span>
                        {batchEntry && (
                          <span className="px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-200 font-sans text-[10px] font-black">
                            {batchEntry.selectedKeys.length}/{batchEntry.lines.length} items
                          </span>
                        )}
                        {rep.supplier_name && rep.supplier_name !== 'Pending Assignment' && (
                          <span className="font-sans text-[10px] text-slate-500 font-normal">({rep.supplier_name})</span>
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
                          const candLines = getReportManifestItems(cand, allReports);
                          const isCandBatch = candLines.length > 1;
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
                                  {isCandBatch && (
                                    <span className="px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-200 text-[10px] font-black">
                                      Batch ({candLines.length} items — pick per item)
                                    </span>
                                  )}
                                  {!isCandBatch && (cand.code || cand.sku) && (
                                    <span className="font-mono text-[10px] text-slate-500">SKU: {cand.code || cand.sku}</span>
                                  )}
                                  {cand.supplier_name && cand.supplier_name !== 'Pending Assignment' && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                      {cand.supplier_name}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-700 dark:text-slate-300 truncate font-medium">
                                  {isCandBatch
                                    ? candLines.map((it) => it?.name || it?.productName || it?.barcode).filter(Boolean).slice(0, 3).join(', ')
                                    : `${cand.name || cand.barcode} • ${formatQuantityWithPackSize(cand.quantity || 1, cand.unit_name || 'pc', cand.pieces_per_case)}`}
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

                {/* Per-Item Batch Selector (when any RMA in this bundle has 2+ line items) */}
                {batchRmaEntries.length > 0 && (
                  <div
                    data-testid="batch-per-item-selector"
                    className="pt-2 border-t border-indigo-200/80 dark:border-indigo-800/80 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-[11px] font-black uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                        Select Individual Items from Batch RMA(s)
                      </div>
                      <span className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold">
                        Only checked items appear on the form/PDF/email &amp; update status
                      </span>
                    </div>

                    {batchRmaEntries.map((entry) => {
                      const openKeys = entry.lines
                        .map((it, idx) => (!isBatchItemClosed(it, entry.report, idx) ? getReportLineItemKey(it, idx) : null))
                        .filter(Boolean);
                      const allKeys = entry.lines.map((it, idx) => getReportLineItemKey(it, idx));
                      const activeSupNorm = supplierName.trim().toLowerCase();
                      const supMatchKeys = activeSupNorm && !isPendingSupplierName(activeSupNorm)
                        ? entry.lines
                            .map((it, idx) => (
                              String(it?.supplier_name || it?.supplierName || it?.supplier || '').trim().toLowerCase() === activeSupNorm
                                ? getReportLineItemKey(it, idx)
                                : null
                            ))
                            .filter(Boolean)
                        : [];

                      return (
                        <div
                          key={`batch-picker-${entry.rmaKey}`}
                          className="rounded-xl border border-indigo-200 dark:border-indigo-700/80 bg-white dark:bg-slate-900 overflow-hidden"
                        >
                          <div className="px-3 py-2 bg-indigo-50/80 dark:bg-indigo-950/50 border-b border-indigo-100 dark:border-indigo-800/70 flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-black text-xs text-indigo-950 dark:text-indigo-100">
                                {entry.rmaKey}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-black">
                                {entry.selectedKeys.length} of {entry.lines.length} selected
                              </span>
                            </div>
                            <div className="flex items-center gap-1 flex-wrap">
                              {supMatchKeys.length > 0 && supMatchKeys.length < allKeys.length && (
                                <button
                                  type="button"
                                  onClick={() => handleSetBatchItemsSelection(entry.rmaKey, supMatchKeys)}
                                  className="px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-[10px] font-bold cursor-pointer"
                                >
                                  Match {supplierName.trim()} ({supMatchKeys.length})
                                </button>
                              )}
                              {openKeys.length > 0 && openKeys.length < allKeys.length && (
                                <button
                                  type="button"
                                  onClick={() => handleSetBatchItemsSelection(entry.rmaKey, openKeys)}
                                  className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-700 text-[10px] font-bold cursor-pointer"
                                >
                                  Open Only ({openKeys.length})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleSetBatchItemsSelection(entry.rmaKey, allKeys)}
                                className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold cursor-pointer"
                              >
                                All
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetBatchItemsSelection(entry.rmaKey, [])}
                                className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-rose-100 dark:bg-slate-800 text-slate-600 hover:text-rose-700 dark:text-slate-300 text-[10px] font-bold cursor-pointer"
                              >
                                Clear
                              </button>
                            </div>
                          </div>

                          <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {entry.lines.map((it, idx) => {
                              const itemKey = getReportLineItemKey(it, idx);
                              const isChecked = entry.selectedSet.has(itemKey);
                              const itemOutcome = getBatchItemOutcome(it, entry.report, idx);
                              const itemClosed = isBatchItemClosed(it, entry.report, idx);
                              const calc = computeItemPiecesAndValue(it, catalogProducts);
                              const itemSup = String(it?.supplier_name || it?.supplierName || it?.supplier || '').trim();
                              const sku = String(it?.code || it?.sku || '').trim();
                              const itemName = it?.name || it?.productName || it?.product_name || it?.barcode || `Item #${idx + 1}`;

                              return (
                                <label
                                  key={`${entry.rmaKey}-${itemKey}`}
                                  className={`flex items-start gap-2.5 px-3 py-2 cursor-pointer transition-colors ${
                                    isChecked
                                      ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 opacity-75'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleToggleBatchItem(entry.rmaKey, itemKey)}
                                    aria-label={`Include ${itemName} from ${entry.rmaKey}`}
                                    className="mt-0.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-start justify-between gap-2 flex-wrap">
                                      <div className="text-xs font-bold text-slate-900 dark:text-white break-words">
                                        <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1">#{idx + 1}</span>
                                        {itemName}
                                      </div>
                                      <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold shrink-0 ${itemOutcome.badgeColor}`}>
                                        {itemOutcome.shortStatus || itemOutcome.label}
                                        {itemOutcome.claimNumber ? ` • ${itemOutcome.claimNumber}` : ''}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap text-[10.5px] text-slate-600 dark:text-slate-300 font-mono">
                                      {sku && <span>SKU: {sku}</span>}
                                      {it?.barcode && <span>BC: {it.barcode}</span>}
                                      <span className="font-bold text-slate-800 dark:text-slate-100">
                                        {formatQuantityWithPackSize(calc.rawQty, calc.unitName, calc.piecesPerCase)}
                                      </span>
                                      {calc.lineTotal > 0 && (
                                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                          {formatPeso(calc.lineTotal)}
                                        </span>
                                      )}
                                      {itemSup && !isPendingSupplierName(itemSup) && (
                                        <span className="font-sans px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                                          {itemSup}
                                        </span>
                                      )}
                                      {itemClosed && (
                                        <span className="font-sans text-amber-700 dark:text-amber-300 font-bold">
                                          (Already processed)
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {hasPartialBatchSelection && (
                      <div className="px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] font-semibold text-blue-900 dark:text-blue-200">
                        Per-Item Batch Mode active: only the checked item(s) will be placed on the form/PDF/email and have their status updated. Unchecked items in the batch RMA remain untouched.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Single-Supplier Guard Banner when bundled RMAs contain different suppliers */}
            {hasMultipleSuppliersConflict && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-400 dark:border-amber-600 space-y-2">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div>
                      Single-Supplier Guard: Bundled RMAs currently belong to multiple suppliers:{' '}
                      <span className="font-black underline">{distinctSuppliersInBatch.join(', ')}</span>.
                    </div>
                    <p className="font-normal text-[11px] mt-0.5">
                      Debit Claim &amp; Replacement forms must belong to a single supplier. Either filter the table to one supplier first, or confirm unifying all bundled RMAs under <strong>{supplierName || distinctSuppliersInBatch[0]}</strong> below:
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
                      onClick={() => setShowA4Form(true)}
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
                      ✏️ Edit Pickup &amp; Photos
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Item Summary Card */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 flex-wrap">
                  <span>Reported Product / Contents</span>
                  {hasPartialBatchSelection && (
                    <span className="px-1.5 py-0.2 rounded bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-200 text-[9.5px] font-black normal-case">
                      Per-Item Scoped
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {isConsolidatedBatch
                    ? `${activeBatchReports.length} Consolidated RMAs (${batchSummary.items.length} Line Item${batchSummary.items.length > 1 ? 's' : ''})`
                    : isManifest
                      ? `Batch Manifest (${manifestItems.length} SKUs) — ${activeReport.name || rmaNumber}`
                      : (activeReport.name || activeReport.product_name || activeReport.barcode)}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>
                    Qty:{' '}
                    <strong>
                      {isConsolidatedBatch
                        ? `${grandBatchPieces.toLocaleString()} pcs (${formatPeso(grandBatchValue)})`
                        : isManifest
                          ? formatManifestBreakdown(manifestItems, false)
                          : formatQuantityWithPackSize(activeReport.quantity || 1, activeReport.unit_name || 'pc', activeReport.pieces_per_case)}
                    </strong>
                  </span>
                  {(activeReport.expiry_date || activeReport.ai_document_metadata?.expiry_date) && (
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

            {/* Full 4-Step & 10-Calendar-Day Pickup Timeline */}
            {step !== 'pickup' && (
              <FollowUpTimelineCard
                report={activeReport}
                catalogProducts={catalogProducts}
                compact={true}
                isResettingTimeline={isResettingTimeline}
                onResetTimeline={async () => {
                  const targets = workingBatchReports.filter(Boolean);
                  if (targets.length === 0) return;
                  const labelList = targets.map((r) => r.rma_number || r.rmaNumber).filter(Boolean).join(', ');
                  if (
                    typeof window !== 'undefined' &&
                    !window.confirm(`Reset the full 4-step workflow timeline, 10-calendar-day countdown, and disposition/pickup outcome for ${labelList || 'this RMA'} back to Pending?`)
                  ) {
                    return;
                  }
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
                    onSuccess?.(updatedList.length > 1 ? updatedList : updatedList[0]);
                  } catch (err) {
                    setErrorMsg(err?.message || 'Failed resetting timeline to Pending.');
                  } finally {
                    setIsResettingTimeline(false);
                  }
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
            {step === 'choose' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    What do you want to do with this item?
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

                {/* Action Strip once an Option is Selected */}
                {chosenOptionObj && (
                  <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3 animate-fadeIn">
                    <div className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                      Selected: {chosenOptionObj.title}
                    </div>

                    {chosenOptionObj.needsPickupForm ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveSimpleDecision(chosenOptionObj.id, true)}
                          className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>Save Choice Only (Waiting for Driver)</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveSimpleDecision(chosenOptionObj.id, false)}
                          className="px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
                        >
                          <Truck className="w-4 h-4 shrink-0" />
                          <span>
                            {isAlreadyPickedUp
                              ? 'Edit Pickup Details, Emails & Photos →'
                              : 'Driver Is Here — Upload Photos & Print Letter →'}
                          </span>
                        </button>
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
                                {scrapNeedsReorder ? 'YES — Queue for Supplier Re-Order' : 'NO — Write-Off Only'}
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
            )}

            {/* STEP 2: Supplier & Email Recipients + 5 Multi-Photo Categories + AI Driver ID Fill + Generate Letter Form */}
            {step === 'pickup' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <Truck className="w-5 h-5 text-amber-600" />
                        <span>Driver Pickup Verification ({completedPhotoCount}/5 Optional Slots)</span>
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-mono font-black">
                        Total: {totalPhotoCount}/{MAX_TOTAL_PICKUP_PHOTOS} photos (Optional)
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Purpose: <strong className="text-slate-800 dark:text-slate-200">{chosenOptionObj?.title}</strong> • All 5 photo categories are <strong>(Optional)</strong> (max {MAX_PHOTOS_PER_SLOT}/slot, {MAX_TOTAL_PICKUP_PHOTOS} total). Upload ID Front / Truck Plate to auto-fill with AI OCR, or submit directly.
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
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {isSupplierStream
                            ? 'Supplier Email — Main Recipient (To)'
                            : 'Customer / Store Email — Main Recipient (To)'}
                        </span>
                      </label>
                      <input
                        type="email"
                        value={supplierEmailTo}
                        onChange={(e) => setSupplierEmailTo(e.target.value)}
                        placeholder={isSupplierStream ? 'e.g. claims@supplier.com' : 'e.g. branch.manager@customer.com'}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isSupplierStream ? 'Supplier Email — CC(s)' : 'Customer / Store Email — CC(s)'}</span>
                      </label>
                      <input
                        type="text"
                        value={supplierEmailCc}
                        onChange={(e) => setSupplierEmailCc(e.target.value)}
                        placeholder={
                          isSupplierStream
                            ? 'comma-separated (e.g. rep@supplier.com, billing@supplier.com)'
                            : 'comma-separated (e.g. accounting@customer.com)'
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                      />
                    </div>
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
                        extraHint={
                          isSupplierStream
                            ? 'Any Supplier Email To / CC entered above merges cleanly with these base recipients.'
                            : 'Any Customer / Store Email To / CC entered above merges cleanly with these base recipients.'
                        }
                      />
                    </div>
                  )}
                </div>

                {/* OCR Status */}
                {ocrNotice && (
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

                {/* 5 Photo Checklist Grid (Max 10 photos per category / 50 total) */}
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
                          <div className="grid grid-cols-3 gap-1.5">
                            {slotPhotos.map((entry, idx) => (
                              <div
                                key={entry.id || `${slot.key}-${idx}`}
                                className="relative h-20 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 group"
                              >
                                <img
                                  src={entry.previewUrl}
                                  alt={`${slot.title} #${idx + 1}`}
                                  onError={(e) => {
                                    if (!e.currentTarget.dataset.err) {
                                      e.currentTarget.dataset.err = '1';
                                      e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.75'%3E%3Crect width='18' height='18' x='3' y='3' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3C/svg%3E";
                                    }
                                  }}
                                  className="w-full h-full object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemovePhoto(slot.key, entry.id)}
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-950/85 hover:bg-rose-600 text-white flex items-center justify-center shadow transition-colors cursor-pointer"
                                  aria-label={`Remove photo ${idx + 1} from ${slot.title}`}
                                  title="Remove photo"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                                {entry.existingUrl && !entry.file && (
                                  <span className="absolute bottom-0.5 left-0.5 px-1 py-0.5 rounded bg-slate-900/80 text-white text-[8px] font-bold">
                                    Drive
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2 mt-auto">
                          <button
                            type="button"
                            disabled={atSlotLimit}
                            onClick={() => setCameraSlotKey(slot.key)}
                            className={`px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                              atSlotLimit
                                ? 'cursor-not-allowed bg-slate-300 dark:bg-slate-800 text-slate-500 opacity-60'
                                : 'cursor-pointer bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white'
                            }`}
                            title="Open Live Watermarked Camera"
                          >
                            <Camera className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Take Photo</span>
                          </button>

                          <label className={`px-2.5 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                            atSlotLimit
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

                {/* Auto-filled Driver Info, Valid Gov't ID, Truck Plate & Manual Processed By */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      <span>Driver / Representative, Truck &amp; Staff Details (Printed on Letter Form)</span>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      Accepts ANY Valid PH Gov’t or Legal ID
                    </span>
                  </div>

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

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Note: Pickup Date &amp; Time, Driver Contact #, Driver Signature, and Releasing Staff&apos;s Signature stay blank on the printed Letter sheet so both parties can sign &amp; fill physically at handover.
                  </p>
                </div>

                {/* Final Confirm Button */}
                <button
                  type="button"
                  disabled={isSaving || isScanningId || isScanningPlate}
                  onClick={handleCompletePickupAndGenerateForm}
                  className="w-full px-5 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black flex items-center justify-center gap-2 shadow-md transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileCheck2 className="w-5 h-5" />}
                  <span>
                    {isSaving
                      ? (uploadProgress || 'Saving & uploading photos...')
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

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  {isAlreadyPickedUp && (
                    <button
                      type="button"
                      onClick={() => setShowA4Form(true)}
                      className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      <span>Open Letter {existingFormLabel}</span>
                    </button>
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
        onCapture={async (files) => {
          const targetSlot = cameraSlotKey;
          setCameraSlotKey(null);
          if (targetSlot && files?.length) {
            await handleSelectPhotos(targetSlot, files);
          }
        }}
      />
    </>
  );
}
