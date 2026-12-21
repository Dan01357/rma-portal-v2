import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Truck,
  Upload,
  Camera,
  MapPin,
  Building2,
  User,
  Smartphone,
  Check,
  Search,
  AlertTriangle,
  Loader2,
  Send,
  BookmarkPlus,
  Plus,
  CheckCircle2
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { notificationService } from '../services/notificationService';
import {
  customerDirectoryService,
  CUSTOMER_DIRECTORY_EVENT,
  normalizeCustomerKey
} from '../services/customerDirectoryService';
import {
  normalizePhMobileNumber,
  formatPhMobileDisplay
} from '../utils/smsHelpers';
import {
  getRealPhotos,
  getGpsAddressDisplay,
  getCustomerRmaStage,
  isTestRecord,
  isTrashedRecord
} from '../utils/rmaHelpers';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import { usePhotoUploadQueue } from '../hooks/usePhotoUploadQueue';
import {
  useExternalEmailDeliveryStatus,
  getEffectiveDeliveryState
} from '../utils/emailDeliveryTransparency';
import EmailChipInput from './EmailChipInput';
import CameraCaptureModal from './CameraCaptureModal';
import ImageLightboxModal from './ImageLightboxModal';
import PhotoQueueThumbnails from './PhotoQueueThumbnails';

const DISPATCH_PHOTO_SLOTS = [
  { key: 'driver_license_front', label: 'Driver / Worker Valid ID — Front', shortLabel: 'ID Front' },
  { key: 'driver_license_back', label: 'Driver / Worker Valid ID — Back', shortLabel: 'ID Back' },
  { key: 'driver_handover', label: 'Dispatched Pickup Team / Driver Photo', shortLabel: 'Team / Driver' },
  { key: 'truck_plate', label: 'Transport Vehicle Plate Number', shortLabel: 'Vehicle Plate' }
];

const MAX_PHOTOS_PER_SLOT = 10;

function getReportKey(r) {
  return String(r?.id ?? r?.rma_number ?? '').trim();
}

function resolveLegacyContactPhone(val) {
  const s = String(val || '').trim();
  if (!s || s.includes('@')) return '';
  return normalizePhMobileNumber(s) || s;
}

function resolveLegacyContactEmail(val) {
  const s = String(val || '').trim();
  return s.includes('@') ? s : '';
}

function getReportInitialCustomerName(rep) {
  const prevPickup = rep?.ai_document_metadata?.customer_pickup || {};
  return String(
    prevPickup.destination_name || rep?.store_branch || rep?.reporter_name || ''
  ).trim();
}

function findDirectoryMatch(name, dirList = [], isTestMode = false) {
  const key = normalizeCustomerKey(name);
  if (!key) return null;
  const list = Array.isArray(dirList) && dirList.length > 0
    ? dirList
    : customerDirectoryService.getCachedDirectory({ isTestMode: Boolean(isTestMode) });
  const exact = list.find((c) => normalizeCustomerKey(c.customer_name) === key);
  if (exact) return exact;
  const compact = key.replace(/[^a-z0-9]/g, '');
  if (!compact) return null;
  return (
    list.find((c) => normalizeCustomerKey(c.customer_name).replace(/[^a-z0-9]/g, '') === compact) ||
    null
  );
}

function createStopFromReports(stopReports = [], dirList = [], isTestMode = false, stopSeq = 1) {
  const first = stopReports[0] || {};
  const prevPickup = first?.ai_document_metadata?.customer_pickup || {};
  const initialBranchName = getReportInitialCustomerName(first);
  const matchedCustomer = initialBranchName
    ? findDirectoryMatch(initialBranchName, dirList, isTestMode)
    : null;
  const reportKeys = stopReports.map(getReportKey).filter(Boolean);

  if (matchedCustomer) {
    return {
      stopId: `stop_${Date.now().toString(36)}_${stopSeq}_${Math.random().toString(36).slice(2, 6)}`,
      reportKeys,
      selectedCustomerId: matchedCustomer.id || '',
      destinationName: matchedCustomer.customer_name || initialBranchName,
      destinationAddress: prevPickup.destination_address || matchedCustomer.pickup_address || '',
      destinationContactPerson:
        prevPickup.destination_contact_person || matchedCustomer.contact_person || '',
      destinationContactPhone:
        resolveLegacyContactPhone(prevPickup.destination_contact_phone) ||
        resolveLegacyContactPhone(matchedCustomer.contact_phone) ||
        '',
      customerEmailTo:
        prevPickup.customer_email_to ||
        matchedCustomer.email_to ||
        prevPickup.destination_contact_email ||
        matchedCustomer.contact_email ||
        resolveLegacyContactEmail(prevPickup.destination_contact_phone) ||
        resolveLegacyContactEmail(matchedCustomer.contact_phone) ||
        first?.ae_email ||
        '',
      customerEmailCc: prevPickup.customer_email_cc || matchedCustomer.email_cc || '',
      saveToDirectory: false,
      autoFilledFromDirectory: true
    };
  }

  return {
    stopId: `stop_${Date.now().toString(36)}_${stopSeq}_${Math.random().toString(36).slice(2, 6)}`,
    reportKeys,
    selectedCustomerId: '',
    destinationName: initialBranchName,
    destinationAddress: prevPickup.destination_address || '',
    destinationContactPerson: prevPickup.destination_contact_person || '',
    destinationContactPhone: resolveLegacyContactPhone(prevPickup.destination_contact_phone) || '',
    customerEmailTo:
      prevPickup.customer_email_to ||
      prevPickup.destination_contact_email ||
      resolveLegacyContactEmail(prevPickup.destination_contact_phone) ||
      first?.ae_email ||
      '',
    customerEmailCc: prevPickup.customer_email_cc || '',
    saveToDirectory: true,
    autoFilledFromDirectory: false
  };
}

function groupInitialReportsIntoStops(initialReports = [], dirList = [], isTestMode = false) {
  const grouped = new Map();
  let untitledCounter = 0;

  for (const rep of initialReports) {
    const rawName = getReportInitialCustomerName(rep);
    const normKey = normalizeCustomerKey(rawName) || `__unnamed_${++untitledCounter}`;
    if (!grouped.has(normKey)) {
      grouped.set(normKey, []);
    }
    grouped.get(normKey).push(rep);
  }

  const stops = [];
  let seq = 0;
  for (const [, stopReports] of grouped.entries()) {
    seq += 1;
    stops.push(createStopFromReports(stopReports, dirList, isTestMode, seq));
  }
  return stops;
}

export default function CustomerPickupDispatchModal({
  isOpen,
  onClose,
  reports = [],
  availableReports = [],
  isTestMode = false,
  currentUser = null,
  onCompleted = null
}) {
  const isDesktopMd = useIsDesktopMd();
  const { extConfig: dispatchExtEmailConfig } = useExternalEmailDeliveryStatus(isTestMode);
  const dispatchDeliveryState = getEffectiveDeliveryState(
    dispatchExtEmailConfig,
    'customer',
    'customer_pickup_dispatch'
  );
  const initialList = useMemo(
    () => (Array.isArray(reports) ? reports : [reports]).filter(Boolean),
    [reports]
  );

  // Customer Directory state for Pickup Destination selector
  const [directoryList, setDirectoryList] = useState(() =>
    customerDirectoryService.getCachedDirectory({ isTestMode: Boolean(isTestMode) })
  );

  // Dynamic list of RMAs & per-customer Stops included in this driver dispatch
  const [includedReports, setIncludedReports] = useState([]);
  const [stops, setStops] = useState([]);
  const [openDropdownStopId, setOpenDropdownStopId] = useState(null);
  const stopWrapperRefs = useRef({});

  // Inline "Add RMA Customer Report" picker state
  const [showAddRmaPicker, setShowAddRmaPicker] = useState(false);
  const [addRmaSearch, setAddRmaSearch] = useState('');
  const [showAllPickerMatches, setShowAllPickerMatches] = useState(false);
  const [fallbackPendingReports, setFallbackPendingReports] = useState([]);
  const [isLoadingFallbackRmas, setIsLoadingFallbackRmas] = useState(false);

  // Shared Driver & Vehicle fields (trip-level)
  const [driverName, setDriverName] = useState('');
  const [driverIdType, setDriverIdType] = useState("Driver's License");
  const [driverLicenseNo, setDriverLicenseNo] = useState('');
  const [truckPlate, setTruckPlate] = useState('');
  const [notes, setNotes] = useState('');

  // Photo slots, Timestamp Camera & Lightbox preview
  const [cameraSlotKey, setCameraSlotKey] = useState(null);
  const [lightboxState, setLightboxState] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeList = includedReports.length > 0 ? includedReports : initialList;
  const first = activeList[0] || null;
  const primaryStop = stops[0] || null;

  const photoQueue = usePhotoUploadQueue({
    mode: 'upload',
    concurrency: 3,
    maxPerSlot: MAX_PHOTOS_PER_SLOT,
    maxTotal: MAX_PHOTOS_PER_SLOT * DISPATCH_PHOTO_SLOTS.length,
    getStampOptions: () => ({
      addressText: getGpsAddressDisplay(first) || primaryStop?.destinationAddress || '',
      addressLines: first?.ai_document_metadata?.gps_address?.lines || [],
      tagText: driverName.trim() || currentUser?.name || 'Dispatch Staff'
    }),
    uploadFn: async (file, item) => {
      const url = await catalogService.uploadPhoto(
        file,
        first?.rma_number || 'PICKUP',
        `customer_pickup_${item.slotKey}`,
        {
          rmaType: 'customer_inbound',
          customerName: primaryStop?.destinationName?.trim() || first?.store_branch || null,
          storeBranch: first?.store_branch || null
        }
      );
      if (!url || typeof url !== 'string') {
        throw new Error('Photo upload did not return a valid image URL.');
      }
      return url;
    }
  });

  // Keep directory in sync for current mode (Live vs. Test Mode isolated)
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const modeFlag = Boolean(isTestMode);
    setDirectoryList(customerDirectoryService.getCachedDirectory({ isTestMode: modeFlag }));
    customerDirectoryService
      .loadDirectory({ isTestMode: modeFlag })
      .then((loaded) => {
        if (active && Array.isArray(loaded)) {
          setDirectoryList(loaded);
        }
      })
      .catch(() => {});

    const onDirChange = (e) => {
      const detail = e?.detail;
      if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        if (Boolean(detail.isTestMode) !== modeFlag) return;
        if (Array.isArray(detail.list)) {
          setDirectoryList(detail.list);
          return;
        }
      }
      setDirectoryList(customerDirectoryService.getCachedDirectory({ isTestMode: modeFlag }));
    };
    window.addEventListener(CUSTOMER_DIRECTORY_EVENT, onDirChange);
    return () => {
      active = false;
      window.removeEventListener(CUSTOMER_DIRECTORY_EVENT, onDirChange);
    };
  }, [isOpen, isTestMode]);

  // Close destination dropdown on outside click
  useEffect(() => {
    if (!openDropdownStopId) return undefined;
    const handleClickOutside = (e) => {
      const node = stopWrapperRefs.current[openDropdownStopId];
      if (node && !node.contains(e.target)) {
        setOpenDropdownStopId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdownStopId]);

  const initialSeedKey = useMemo(
    () => initialList.map(getReportKey).join('|'),
    [initialList]
  );

  // Reset & auto-prefill modal state when opened
  useEffect(() => {
    if (!isOpen) return;
    const modeFlag = Boolean(isTestMode);
    const cachedDir = customerDirectoryService.getCachedDirectory({ isTestMode: modeFlag });
    const seedFirst = initialList[0] || null;
    const prevPickup = seedFirst?.ai_document_metadata?.customer_pickup || {};

    setErrorMsg('');
    setOpenDropdownStopId(null);
    setShowAddRmaPicker(false);
    setAddRmaSearch('');
    setShowAllPickerMatches(false);
    setFallbackPendingReports([]);
    setCameraSlotKey(null);
    setLightboxState(null);
    setDriverName(prevPickup.driver_name || '');
    setDriverIdType(prevPickup.driver_id_type || "Driver's License");
    setDriverLicenseNo(prevPickup.driver_license_no || '');
    setTruckPlate(prevPickup.truck_plate || '');
    setNotes(prevPickup.notes || '');

    setIncludedReports(initialList);
    setStops(groupInitialReportsIntoStops(initialList, cachedDir, modeFlag));
    photoQueue.resetQueue([]);
  }, [isOpen, initialSeedKey, isTestMode]);

  // If directory loads asynchronously after open, auto-fill any stop whose name matches and hasn't been manually filled yet
  useEffect(() => {
    if (!isOpen || directoryList.length === 0) return;
    setStops((prevStops) =>
      prevStops.map((stop) => {
        if (stop.selectedCustomerId || stop.destinationAddress.trim()) return stop;
        const matched = findDirectoryMatch(stop.destinationName, directoryList, Boolean(isTestMode));
        if (!matched) return stop;
        return {
          ...stop,
          selectedCustomerId: matched.id || '',
          destinationName: matched.customer_name || stop.destinationName,
          destinationAddress: stop.destinationAddress || matched.pickup_address || '',
          destinationContactPerson: stop.destinationContactPerson || matched.contact_person || '',
          destinationContactPhone:
            stop.destinationContactPhone || resolveLegacyContactPhone(matched.contact_phone) || '',
          customerEmailTo:
            stop.customerEmailTo ||
            matched.email_to ||
            matched.contact_email ||
            resolveLegacyContactEmail(matched.contact_phone) ||
            '',
          customerEmailCc: stop.customerEmailCc || matched.email_cc || '',
          saveToDirectory: false,
          autoFilledFromDirectory: true
        };
      })
    );
  }, [isOpen, directoryList, isTestMode]);

  // Eligible pending Customer Hub RMAs for the "Add RMA Customer Report" picker (strict Live vs. Test isolation)
  const includedKeySet = useMemo(
    () => new Set(activeList.map(getReportKey)),
    [activeList]
  );

  const reportByKey = useMemo(() => {
    const map = new Map();
    activeList.forEach((r) => {
      const k = getReportKey(r);
      if (k) map.set(k, r);
    });
    return map;
  }, [activeList]);

  const stopIndexByReportKey = useMemo(() => {
    const map = new Map();
    stops.forEach((s, idx) => {
      (s.reportKeys || []).forEach((k) => map.set(k, idx));
    });
    return map;
  }, [stops]);

  const candidatePool = useMemo(() => {
    const rawPool = Array.isArray(availableReports) && availableReports.length > 0
      ? availableReports
      : fallbackPendingReports;
    const modeFlag = Boolean(isTestMode);
    return (Array.isArray(rawPool) ? rawPool : []).filter((r) => {
      if (!r || isTrashedRecord(r)) return false;
      if (r.rma_type === 'supplier_outbound') return false;
      if (isTestRecord(r) !== modeFlag) return false;
      const k = getReportKey(r);
      if (!k || includedKeySet.has(k)) return false;
      return getCustomerRmaStage(r) === 'pending';
    });
  }, [availableReports, fallbackPendingReports, isTestMode, includedKeySet]);

  const filteredCandidatePool = useMemo(() => {
    const q = addRmaSearch.trim().toLowerCase();
    if (!q) return candidatePool;
    return candidatePool.filter((r) => {
      return (
        String(r.rma_number || '').toLowerCase().includes(q) ||
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.code || r.sku || '').toLowerCase().includes(q) ||
        String(r.barcode || '').toLowerCase().includes(q) ||
        String(r.store_branch || r.reporter_name || '').toLowerCase().includes(q)
      );
    });
  }, [candidatePool, addRmaSearch]);

  if (!isOpen || activeList.length === 0) return null;

  const isMultiStop = stops.length > 1;
  const intakePhotosCount = activeList.reduce((acc, r) => acc + getRealPhotos(r.photos).length, 0);
  const totalExpectedQty = activeList.reduce(
    (acc, r) => acc + Number(r.quantity || r.total_quantity || 1),
    0
  );

  const handleToggleAddRmaPicker = async () => {
    const nextOpen = !showAddRmaPicker;
    setShowAddRmaPicker(nextOpen);
    setShowAllPickerMatches(false);
    if (
      nextOpen &&
      (!Array.isArray(availableReports) || availableReports.length === 0) &&
      fallbackPendingReports.length === 0 &&
      typeof catalogService.fetchPendingCustomerRmasForDispatch === 'function'
    ) {
      setIsLoadingFallbackRmas(true);
      try {
        const fetched = await catalogService.fetchPendingCustomerRmasForDispatch({
          isTestMode: Boolean(isTestMode),
          limit: 200
        });
        setFallbackPendingReports(Array.isArray(fetched) ? fetched : []);
      } catch (err) {
        console.warn('[CustomerPickupDispatchModal] Fallback RMA fetch warning:', err?.message || err);
      } finally {
        setIsLoadingFallbackRmas(false);
      }
    }
  };

  const handleAddRmaReport = (rep) => {
    const key = getReportKey(rep);
    if (!key || includedKeySet.has(key)) return;
    setIncludedReports((prev) => [...prev, rep]);

    const repName = getReportInitialCustomerName(rep);
    const repCustKey = normalizeCustomerKey(repName);

    setStops((prevStops) => {
      if (repCustKey) {
        const existingIdx = prevStops.findIndex(
          (s) => normalizeCustomerKey(s.destinationName) === repCustKey
        );
        if (existingIdx >= 0) {
          return prevStops.map((s, i) =>
            i === existingIdx ? { ...s, reportKeys: [...s.reportKeys, key] } : s
          );
        }
      }
      const nextStop = createStopFromReports(
        [rep],
        directoryList,
        Boolean(isTestMode),
        prevStops.length + 1
      );
      return [...prevStops, nextStop];
    });
    setErrorMsg('');
  };

  const handleRemoveRmaReport = (rep) => {
    if (activeList.length <= 1) return;
    const key = getReportKey(rep);
    setIncludedReports((prev) => prev.filter((r) => getReportKey(r) !== key));
    setStops((prevStops) =>
      prevStops
        .map((s) => ({
          ...s,
          reportKeys: (s.reportKeys || []).filter((rk) => rk !== key)
        }))
        .filter((s) => s.reportKeys.length > 0)
    );
  };

  const updateStop = (stopId, updater) => {
    setStops((prev) =>
      prev.map((s) => (s.stopId === stopId ? (typeof updater === 'function' ? updater(s) : { ...s, ...updater }) : s))
    );
  };

  const handleSelectDirectoryCustomer = (stopId, cust) => {
    if (!cust) return;
    const legacyPhone = String(cust.contact_phone || '').trim();
    updateStop(stopId, {
      selectedCustomerId: cust.id || '',
      destinationName: cust.customer_name || '',
      destinationAddress: cust.pickup_address || '',
      destinationContactPerson: cust.contact_person || '',
      destinationContactPhone: resolveLegacyContactPhone(legacyPhone),
      customerEmailTo: cust.email_to || cust.contact_email || (legacyPhone.includes('@') ? legacyPhone : ''),
      customerEmailCc: cust.email_cc || '',
      saveToDirectory: false,
      autoFilledFromDirectory: true
    });
    setOpenDropdownStopId(null);
  };

  const handleDestinationNameChange = (stopId, nextValue) => {
    const exactMatch = findDirectoryMatch(nextValue, directoryList, Boolean(isTestMode));
    if (exactMatch && normalizeCustomerKey(exactMatch.customer_name) === normalizeCustomerKey(nextValue)) {
      const legacyPhone = String(exactMatch.contact_phone || '').trim();
      updateStop(stopId, {
        selectedCustomerId: exactMatch.id || '',
        destinationName: nextValue,
        destinationAddress: exactMatch.pickup_address || '',
        destinationContactPerson: exactMatch.contact_person || '',
        destinationContactPhone: resolveLegacyContactPhone(legacyPhone),
        customerEmailTo:
          exactMatch.email_to || exactMatch.contact_email || (legacyPhone.includes('@') ? legacyPhone : ''),
        customerEmailCc: exactMatch.email_cc || '',
        saveToDirectory: false,
        autoFilledFromDirectory: true
      });
    } else {
      updateStop(stopId, {
        destinationName: nextValue,
        selectedCustomerId: '',
        saveToDirectory: true,
        autoFilledFromDirectory: false
      });
    }
    setOpenDropdownStopId(stopId);
  };

  const handleSlotFiles = (slotKey, fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    const { added, skipped } = photoQueue.enqueueFiles(files, slotKey);
    if (added.length === 0 && skipped > 0) {
      setErrorMsg(`Maximum ${MAX_PHOTOS_PER_SLOT} photos allowed per category.`);
    } else if (skipped > 0) {
      setErrorMsg(`Added ${added.length} photo(s). Maximum ${MAX_PHOTOS_PER_SLOT} photos allowed per category.`);
    } else {
      setErrorMsg('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    for (let i = 0; i < stops.length; i += 1) {
      const stop = stops[i];
      const stopPrefix = stops.length > 1 ? `Stop ${i + 1}: ` : '';
      if (!stop.destinationName.trim()) {
        setErrorMsg(`${stopPrefix}Please enter or select the Pickup Destination Company / Store / Organization.`);
        return;
      }
      if (!stop.destinationAddress.trim()) {
        setErrorMsg(`${stopPrefix}Please enter the exact Pickup Address / Destination Location for the driver.`);
        return;
      }
      const rawPhone = String(stop.destinationContactPhone || '').trim();
      if (rawPhone && !normalizePhMobileNumber(rawPhone)) {
        setErrorMsg(`${stopPrefix}Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX), or leave Mobile # blank.`);
        return;
      }
    }
    if (!driverName.trim()) {
      setErrorMsg('Please enter the dispatched Driver / Pickup Staff name.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const settled = await photoQueue.waitForPending();
      const resolvedPhotosBySlot = {
        driver_license_front: [],
        driver_license_back: [],
        driver_handover: [],
        truck_plate: []
      };
      settled.items.forEach((it) => {
        if (it.remoteUrl && resolvedPhotosBySlot[it.slotKey]) {
          resolvedPhotosBySlot[it.slotKey].push(it.remoteUrl);
        }
      });

      // Batched Customer Directory upsert (1 DB read + 1 DB write for all stops requesting save)
      const stopsToSave = stops.filter((s) => s.saveToDirectory);
      let savedDirByKey = new Map();
      if (stopsToSave.length > 0) {
        try {
          const batchRes = await customerDirectoryService.upsertContactsBatch(
            stopsToSave.map((s) => ({
              customer_name: s.destinationName.trim(),
              pickup_address: s.destinationAddress.trim(),
              contact_person: s.destinationContactPerson.trim(),
              contact_phone: normalizePhMobileNumber(s.destinationContactPhone) || '',
              customer_email_to: s.customerEmailTo,
              customer_email_cc: s.customerEmailCc
            })),
            { explicitEdit: false, isTestMode: Boolean(isTestMode) }
          );
          if (batchRes?.savedByKey instanceof Map) {
            savedDirByKey = batchRes.savedByKey;
          }
        } catch (dirErr) {
          console.warn('[CustomerPickupDispatchModal] Non-blocking directory batch save warning:', dirErr?.message || dirErr);
        }
      }

      const normalizedStopsPayload = stops.map((s, idx) => {
        const savedMatch = savedDirByKey.get(normalizeCustomerKey(s.destinationName));
        const stopReports = (s.reportKeys || []).map((k) => reportByKey.get(k)).filter(Boolean);
        return {
          stop_index: idx + 1,
          stop_count: stops.length,
          reportIds: stopReports.map((r) => r.id).filter((id) => id !== undefined && id !== null),
          rmaNumbers: stopReports.map((r) => r.rma_number).filter(Boolean),
          destination_name: s.destinationName.trim(),
          destination_address: s.destinationAddress.trim(),
          destination_contact_person: s.destinationContactPerson.trim(),
          destination_contact_phone: normalizePhMobileNumber(s.destinationContactPhone) || '',
          customer_directory_id: savedMatch?.id || s.selectedCustomerId || '',
          customer_email_to: s.customerEmailTo,
          customer_email_cc: s.customerEmailCc
        };
      });

      const firstStopPayload = normalizedStopsPayload[0] || {};
      const dispatchPayload = {
        destination_name: firstStopPayload.destination_name || '',
        destination_address: firstStopPayload.destination_address || '',
        destination_contact_person: firstStopPayload.destination_contact_person || '',
        destination_contact_phone: firstStopPayload.destination_contact_phone || '',
        customer_directory_id: firstStopPayload.customer_directory_id || '',
        customer_email_to: firstStopPayload.customer_email_to || '',
        customer_email_cc: firstStopPayload.customer_email_cc || '',
        stops: normalizedStopsPayload,
        driver_name: driverName.trim(),
        driver_id_type: driverIdType.trim(),
        driver_license_no: driverLicenseNo.trim(),
        truck_plate: truckPlate.trim(),
        notes: notes.trim(),
        photos: resolvedPhotosBySlot,
        dispatched_by: currentUser?.name || currentUser?.email || 'Admin'
      };

      const { pickupBatchId, updatedReports } = await catalogService.dispatchCustomerPickupBatch(
        activeList,
        dispatchPayload,
        { isTestMode: Boolean(isTestMode), currentUser }
      );

      // Send strictly scoped per-customer emails (zero cross-customer data/recipient leakage)
      const dispatchEmailRes = await notificationService
        .sendCustomerPickupDispatchEmailsByStop({
          reports: updatedReports,
          stops: normalizedStopsPayload,
          dispatchInfo: { ...dispatchPayload, pickup_batch_id: pickupBatchId },
          isTestMode: Boolean(isTestMode)
        })
        .catch((err) => {
          console.warn('Non-blocking dispatch email error:', err);
          return { success: false, error: err?.message || 'Dispatch email failed' };
        });

      const emailWarning = dispatchEmailRes?.success === true
        ? null
        : (dispatchEmailRes?.error || 'Dispatch saved, but email notification did not confirm delivery.');

      onCompleted?.({
        pickupBatchId,
        updatedReports,
        stopCount: normalizedStopsPayload.length,
        ...(emailWarning ? { emailWarning } : {})
      });
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to dispatch pickup team.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeCameraSlot = DISPATCH_PHOTO_SLOTS.find((s) => s.key === cameraSlotKey);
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
          data-testid="customer-pickup-dispatch-modal"
          className="w-full max-w-4xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Sticky Header */}
          <div className="px-5 py-4 bg-blue-900 text-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-xl bg-white/15 shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black leading-snug">
                    Dispatch Pickup Team ({activeList.length} RMA{activeList.length > 1 ? 's' : ''})
                  </h3>
                  {isMultiStop && (
                    <span
                      data-testid="dispatch-multi-stop-badge"
                      className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase"
                    >
                      {stops.length} Customer Stops
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-blue-100 leading-snug">
                  {dispatchDeliveryState.effectiveExternalOn
                    ? (isMultiStop
                        ? `One driver trip across ${stops.length} customer stops — each customer receives a separate, strictly scoped dispatch email.`
                        : 'Assign pickup destination & driver, capture timestamped proof photos, and notify the customer & internal team.')
                    : (isMultiStop
                        ? `One driver trip across ${stops.length} customer stops — External Customer Delivery is OFF (internal team email only).`
                        : 'Assign pickup destination & driver and capture timestamped proof photos (internal team email only).')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
              aria-label="Close Dispatch Modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Single Scrollable Body (No Nested Vertical Scrollbars) */}
          <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
            {!dispatchDeliveryState.effectiveExternalOn && (
              <div
                data-testid="dispatch-internal-only-banner"
                className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 flex items-start gap-2 text-[11px]"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                <span>
                  <strong>Internal Team Only ({dispatchDeliveryState.reason}):</strong> Customer emails &amp; SMS alerts will NOT be sent externally. Internal recipients will still receive the dispatch notice listing intended customer contacts.
                </span>
              </div>
            )}
            {errorMsg && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 1. Structured RMAs Breakdown + "Add RMA Customer Report" */}
            <div
              data-testid="dispatch-items-section"
              className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-slate-100/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
                    RMAs Included in This Pickup ({activeList.length} item{activeList.length === 1 ? '' : 's'} • {totalExpectedQty} total qty)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-[10px] font-bold">
                    {intakePhotosCount} damage photo{intakePhotosCount === 1 ? '' : 's'} attached
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="dispatch-add-rma-btn"
                  onClick={handleToggleAddRmaPicker}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-black transition-colors cursor-pointer ${
                    showAddRmaPicker
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-sky-600 hover:bg-sky-700 text-white shadow-xs'
                  }`}
                >
                  {showAddRmaPicker ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{showAddRmaPicker ? 'Close RMA Picker' : 'Add RMA Customer Report'}</span>
                </button>
              </div>

              {/* Inline Collapsible Eligible Pending Customer RMA Picker (No inner vertical scrollbar) */}
              {showAddRmaPicker && (
                <div
                  data-testid="dispatch-add-rma-picker"
                  className="p-3.5 bg-sky-50/70 dark:bg-sky-950/30 border-b border-sky-200 dark:border-sky-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-sky-950 dark:text-sky-200">
                      Bundle Additional Pending Customer RMAs ({isTestMode ? 'Test Mode' : 'Live Mode'})
                    </span>
                    <span className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300">
                      {filteredCandidatePool.length} eligible pending RMA{filteredCandidatePool.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      data-testid="dispatch-add-rma-search"
                      value={addRmaSearch}
                      onChange={(e) => {
                        setAddRmaSearch(e.target.value);
                        setShowAllPickerMatches(false);
                      }}
                      placeholder="Search by RMA #, customer/store branch, product name, SKU, or barcode..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>

                  {isLoadingFallbackRmas ? (
                    <div className="py-4 text-center text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                      <span>Loading pending Customer Hub RMAs...</span>
                    </div>
                  ) : visiblePickerMatches.length === 0 ? (
                    <div className="py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                      {addRmaSearch.trim()
                        ? `No pending Customer RMAs matching "${addRmaSearch}".`
                        : 'No other pending Customer Hub RMAs available to add in this mode.'}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {visiblePickerMatches.map((cand) => {
                        const candKey = getReportKey(cand);
                        const candBranch = getReportInitialCustomerName(cand) || 'Unassigned Customer';
                        const sameAsExistingStop = stops.some(
                          (s) =>
                            normalizeCustomerKey(s.destinationName) &&
                            normalizeCustomerKey(s.destinationName) === normalizeCustomerKey(candBranch)
                        );
                        return (
                          <div
                            key={`pick-${candKey}`}
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-black text-[11px] text-blue-700 dark:text-blue-400">
                                  {cand.rma_number}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold">
                                  {candBranch}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    sameAsExistingStop
                                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                      : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                  }`}
                                >
                                  {sameAsExistingStop ? 'Same Customer Stop' : 'Adds New Customer Stop'}
                                </span>
                              </div>
                              <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 break-words">
                                {String(cand.name || 'Unnamed Item').trim()} • {cand.quantity || cand.total_quantity || 1} {cand.unit_name || 'pc'}
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid={`dispatch-add-rma-item-${cand.id || cand.rma_number}`}
                              onClick={() => handleAddRmaReport(cand)}
                              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-black shrink-0 cursor-pointer"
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
                          className="w-full py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950 cursor-pointer"
                        >
                          Show all {filteredCandidatePool.length} pending RMAs
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {isDesktopMd ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse" data-testid="dispatch-items-table">
                    <thead className="bg-white dark:bg-slate-900 text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 whitespace-nowrap">RMA #</th>
                        <th className="py-2 px-3 min-w-[200px]">Product Name &amp; SKU</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Qty &amp; Unit</th>
                        <th className="py-2 px-3 min-w-[130px]">Return Reason</th>
                        <th className="py-2 px-3 min-w-[140px]">Customer / Stop</th>
                        {activeList.length > 1 && <th className="py-2 px-2 text-right whitespace-nowrap">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 bg-white dark:bg-slate-950">
                      {activeList.map((r) => {
                        const rKey = getReportKey(r);
                        const skuText = String(r.code || r.sku || r.barcode || 'N/A').trim();
                        const qty = r.quantity || r.total_quantity || 1;
                        const unit = r.unit_name || 'pc';
                        const stopIdx = stopIndexByReportKey.get(rKey) ?? 0;
                        const stopObj = stops[stopIdx];
                        return (
                          <tr key={rKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                            <td className="py-2.5 px-3 font-mono font-black text-[11px] text-blue-700 dark:text-blue-400 whitespace-nowrap align-top">
                              {r.rma_number}
                            </td>
                            <td className="py-2.5 px-3 align-top">
                              <div className="font-bold text-slate-900 dark:text-white leading-snug break-words">
                                {String(r.name || 'Unnamed Item').trim()}
                              </div>
                              <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                SKU: {skuText}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap align-top">
                              {qty} {unit}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-700 dark:text-slate-300 align-top">
                              {r.reason || 'Damaged / Defective'}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] font-semibold text-slate-700 dark:text-slate-300 align-top">
                              <div className="break-words">{stopObj?.destinationName || r.store_branch || r.reporter_name || '—'}</div>
                              {isMultiStop && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 text-[10px] font-black">
                                  Stop {stopIdx + 1}
                                </span>
                              )}
                            </td>
                            {activeList.length > 1 && (
                              <td className="py-2.5 px-2 text-right align-top">
                                <button
                                  type="button"
                                  data-testid={`dispatch-remove-rma-btn-${r.id || r.rma_number}`}
                                  onClick={() => handleRemoveRmaReport(r)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                                  title={`Remove ${r.rma_number} from this dispatch`}
                                >
                                  <X className="w-3.5 h-3.5" />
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
                <div className="p-3 space-y-2" data-testid="dispatch-items-mobile-cards">
                  {activeList.map((r) => {
                    const rKey = getReportKey(r);
                    const skuText = String(r.code || r.sku || r.barcode || 'N/A').trim();
                    const qty = r.quantity || r.total_quantity || 1;
                    const unit = r.unit_name || 'pc';
                    const stopIdx = stopIndexByReportKey.get(rKey) ?? 0;
                    const stopObj = stops[stopIdx];
                    return (
                      <div
                        key={`mob-${rKey}`}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-black text-[11px] text-blue-700 dark:text-blue-400">
                              {r.rma_number}
                            </span>
                            {isMultiStop && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 text-[10px] font-black">
                                Stop {stopIdx + 1}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono font-black text-[11px] text-slate-800 dark:text-slate-200">
                              {qty} {unit}
                            </span>
                            {activeList.length > 1 && (
                              <button
                                type="button"
                                data-testid={`dispatch-remove-rma-btn-${r.id || r.rma_number}`}
                                onClick={() => handleRemoveRmaReport(r)}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                aria-label={`Remove ${r.rma_number}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="font-bold text-xs text-slate-900 dark:text-white break-words">
                          {String(r.name || 'Unnamed Item').trim()}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">SKU: {skuText}</span>
                          <span>Reason: {r.reason || 'Damaged / Defective'}</span>
                          <span>Customer: {stopObj?.destinationName || r.store_branch || r.reporter_name || '—'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Per-Customer Pickup Destination & Email Cards (1 card for single-customer, M numbered stop cards for multi-customer) */}
            <div className="space-y-4">
              {stops.map((stop, stopIdx) => {
                const isFirstStop = stopIdx === 0;
                const stopReports = (stop.reportKeys || []).map((k) => reportByKey.get(k)).filter(Boolean);
                const q = stop.destinationName.trim().toLowerCase();
                const matchingCustomers = !q
                  ? directoryList
                  : directoryList.filter((c) => {
                      return (
                        String(c.customer_name || '').toLowerCase().includes(q) ||
                        String(c.pickup_address || '').toLowerCase().includes(q) ||
                        String(c.contact_person || '').toLowerCase().includes(q)
                      );
                    });
                const normalizedStopPhone = normalizePhMobileNumber(stop.destinationContactPhone);

                return (
                  <div
                    key={stop.stopId}
                    data-testid={isFirstStop ? 'dispatch-destination-section' : `dispatch-stop-card-${stopIdx}`}
                    className="p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/80 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-sky-900 dark:text-sky-200">
                        <MapPin className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>
                          {isMultiStop
                            ? `Customer Stop ${stopIdx + 1} of ${stops.length} (${stopReports.length} RMA${stopReports.length === 1 ? '' : 's'})`
                            : 'Pickup Destination & Customer Emails'}
                        </span>
                        {stop.autoFilledFromDirectory && (
                          <span
                            data-testid={`dispatch-autofill-badge-${stopIdx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold normal-case"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Auto-filled from Directory</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300">
                        {directoryList.length} saved in {isTestMode ? 'Sandbox' : 'Live'} Customer Directory
                      </span>
                    </div>

                    {isMultiStop && stopReports.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <span className="font-bold text-slate-500 dark:text-slate-400">Included RMAs:</span>
                        {stopReports.map((sr) => (
                          <span
                            key={`badge-${sr.id || sr.rma_number}`}
                            className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 font-mono font-bold text-blue-700 dark:text-blue-300"
                          >
                            {sr.rma_number}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Searchable Customer Directory Selector / Auto-Populate on Type */}
                      <div
                        className="sm:col-span-2 relative"
                        ref={(el) => {
                          if (el) stopWrapperRefs.current[stop.stopId] = el;
                        }}
                      >
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Destination Company / Store / Organization *
                        </label>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                          <input
                            type="text"
                            required
                            autoComplete="off"
                            data-testid={
                              isFirstStop
                                ? 'dispatch-destination-name-input'
                                : `dispatch-destination-name-input-${stopIdx}`
                            }
                            value={stop.destinationName}
                            onFocus={() => setOpenDropdownStopId(stop.stopId)}
                            onChange={(e) => handleDestinationNameChange(stop.stopId, e.target.value)}
                            placeholder="Search Customer Directory or type Company / Store / Organization name..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>

                        {openDropdownStopId === stop.stopId && matchingCustomers.length > 0 && (
                          <div
                            data-testid={
                              isFirstStop
                                ? 'dispatch-destination-dropdown'
                                : `dispatch-destination-dropdown-${stopIdx}`
                            }
                            className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-40 overflow-hidden"
                          >
                            <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center justify-between">
                              <span>Saved Customer Directory</span>
                              <span>{matchingCustomers.length} match{matchingCustomers.length === 1 ? '' : 'es'}</span>
                            </div>
                            <div className="p-1.5 divide-y divide-slate-100 dark:divide-slate-800/80">
                              {matchingCustomers.slice(0, 6).map((cust) => {
                                const isSelected =
                                  stop.selectedCustomerId === cust.id ||
                                  normalizeCustomerKey(cust.customer_name) === normalizeCustomerKey(stop.destinationName);
                                return (
                                  <button
                                    key={cust.id || cust.customer_name}
                                    type="button"
                                    onClick={() => handleSelectDirectoryCustomer(stop.stopId, cust)}
                                    className={`w-full text-left px-3 py-2 rounded-xl transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                                      isSelected
                                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200'
                                        : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                                    }`}
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="font-black text-xs flex items-center gap-1.5">
                                        <Building2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                        <span className="break-words">{cust.customer_name}</span>
                                      </div>
                                      {cust.pickup_address && (
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 pl-5 break-words">
                                          {cust.pickup_address}
                                        </div>
                                      )}
                                      {(cust.email_to || cust.contact_person || (cust.contact_phone && !String(cust.contact_phone).includes('@'))) && (
                                        <div className="text-[10px] text-slate-400 pl-5 flex flex-wrap gap-x-2">
                                          {cust.contact_person && <span>Contact: {cust.contact_person}</span>}
                                          {cust.contact_phone && !String(cust.contact_phone).includes('@') && (
                                            <span className="font-mono text-emerald-600 dark:text-emerald-400">
                                              SMS: {formatPhMobileDisplay(cust.contact_phone)}
                                            </span>
                                          )}
                                          {cust.email_to && <span className="font-mono">To: {cust.email_to}</span>}
                                        </div>
                                      )}
                                    </div>
                                    {isSelected && <Check className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Exact Pickup Address */}
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Exact Pickup Address / Destination Location *
                        </label>
                        <input
                          type="text"
                          required
                          data-testid={
                            isFirstStop
                              ? 'dispatch-destination-address-input'
                              : `dispatch-destination-address-input-${stopIdx}`
                          }
                          value={stop.destinationAddress}
                          onChange={(e) =>
                            updateStop(stop.stopId, {
                              destinationAddress: e.target.value,
                              saveToDirectory: true
                            })
                          }
                          placeholder="e.g. 123 Ayala Ave., Brgy. Bel-Air, Makati City (Receiving Dock B)"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      {/* Site Contact Person & Mobile # for SMS */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Site Contact Person (Optional)
                        </label>
                        <div className="relative">
                          <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                          <input
                            type="text"
                            data-testid={
                              isFirstStop
                                ? 'dispatch-destination-contact-input'
                                : `dispatch-destination-contact-input-${stopIdx}`
                            }
                            value={stop.destinationContactPerson}
                            onChange={(e) =>
                              updateStop(stop.stopId, {
                                destinationContactPerson: e.target.value,
                                saveToDirectory: true
                              })
                            }
                            placeholder="e.g. Maria Santos (Store Supervisor)"
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Mobile # for SMS (Optional)
                        </label>
                        <div className="relative">
                          <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                          <input
                            type="tel"
                            data-testid={
                              isFirstStop
                                ? 'dispatch-destination-phone-input'
                                : `dispatch-destination-phone-input-${stopIdx}`
                            }
                            value={stop.destinationContactPhone}
                            onChange={(e) =>
                              updateStop(stop.stopId, {
                                destinationContactPhone: e.target.value,
                                saveToDirectory: true
                              })
                            }
                            placeholder="09171234567 or +639171234567"
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold"
                          />
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                          {dispatchDeliveryState.effectiveExternalOn
                            ? 'Used for 1-credit SMS alert only when no Customer Email is entered.'
                            : 'External SMS is currently blocked (Customer Pickup Dispatch is set to Internal Only in Settings).'}
                        </p>
                      </div>

                      {/* Customer Email To & CC (Scoped strictly to this customer stop) */}
                      <EmailChipInput
                        label="Customer / Store Email — Main (To) (Optional)"
                        value={stop.customerEmailTo}
                        onChange={(nextVal) =>
                          updateStop(stop.stopId, {
                            customerEmailTo: nextVal,
                            saveToDirectory: true
                          })
                        }
                        placeholder="store.manager@customer.com"
                        emptyText="Internal recipients always receive this email."
                        accent="blue"
                        testId={
                          isFirstStop
                            ? 'dispatch-customer-email-to'
                            : `dispatch-customer-email-to-${stopIdx}`
                        }
                      />
                      <EmailChipInput
                        label="Customer / Store Email — CC (Optional)"
                        value={stop.customerEmailCc}
                        onChange={(nextVal) =>
                          updateStop(stop.stopId, {
                            customerEmailCc: nextVal,
                            saveToDirectory: true
                          })
                        }
                        placeholder="accounting@customer.com"
                        emptyText="No CC recipients."
                        accent="slate"
                        testId={
                          isFirstStop
                            ? 'dispatch-customer-email-cc'
                            : `dispatch-customer-email-cc-${stopIdx}`
                        }
                      />

                      {/* Clear SMS Fallback Notice when Customer Email is blank and valid PH Mobile # is entered */}
                      {!String(stop.customerEmailTo || '').trim() && normalizedStopPhone && (
                        <div
                          data-testid={
                            isFirstStop
                              ? 'dispatch-sms-fallback-notice'
                              : `dispatch-sms-fallback-notice-${stopIdx}`
                          }
                          className={`sm:col-span-2 p-2.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2 ${
                            isTestMode
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                          }`}
                        >
                          <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            {isTestMode
                              ? `Test Mode SMS Fallback: No email set for this stop. SMS will route ONLY to your Test Sandbox Phone (or run as a 0-credit dry-run if blank) — ${formatPhMobileDisplay(normalizedStopPhone)} will NEVER be texted in Test Mode.`
                              : `SMS Fallback Active: No customer email set — a 1-credit Semaphore SMS dispatch alert will be sent to ${formatPhMobileDisplay(normalizedStopPhone)}.`}
                          </span>
                        </div>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-sky-900 dark:text-sky-200 cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={stop.saveToDirectory}
                        onChange={(e) =>
                          updateStop(stop.stopId, { saveToDirectory: e.target.checked })
                        }
                        className="rounded border-sky-400 text-sky-600 focus:ring-sky-500"
                      />
                      <BookmarkPlus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>Save / update this customer address &amp; emails in Customer Directory</span>
                    </label>
                  </div>
                );
              })}
            </div>

            {/* 3. Shared Pickup Team & Vehicle Details */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Dispatched Driver &amp; Vehicle Details{isMultiStop ? ' (Shared Across All Stops)' : ''}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Driver / Dispatched Staff Name *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="dispatch-driver-name-input"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="e.g. Juan Dela Cruz"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Transport Vehicle Plate Number
                  </label>
                  <input
                    type="text"
                    data-testid="dispatch-truck-plate-input"
                    value={truckPlate}
                    onChange={(e) => setTruckPlate(e.target.value.toUpperCase())}
                    placeholder="e.g. NBC-1234"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold uppercase placeholder:normal-case"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Valid ID Type
                  </label>
                  <select
                    aria-label="Valid ID Type"
                    value={driverIdType}
                    onChange={(e) => setDriverIdType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold cursor-pointer"
                  >
                    <option value="Driver's License">Driver&apos;s License</option>
                    <option value="Company ID">Company ID</option>
                    <option value="PhilSys / National ID">PhilSys / National ID</option>
                    <option value="UMID / SSS ID">UMID / SSS ID</option>
                    <option value="Passport">Passport</option>
                    <option value="Other Valid ID">Other Valid ID</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Valid ID Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={driverLicenseNo}
                    onChange={(e) => setDriverLicenseNo(e.target.value)}
                    placeholder="ID #"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold"
                  />
                </div>
              </div>
            </div>

            {/* 4. Timestamped Camera & Photo Upload Slots (All Optional, Max 10 per Slot) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Pickup Team &amp; Vehicle Proof Photos (Optional, Max 10 Each)
                </span>
                <span className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Timestamp Camera stamps live PHT date/time &amp; location
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DISPATCH_PHOTO_SLOTS.map((slot) => {
                  const slotItems = photoQueue.getSlotItems(slot.key);
                  const atLimit = slotItems.length >= MAX_PHOTOS_PER_SLOT;
                  return (
                    <div
                      key={slot.key}
                      data-testid={`dispatch-photo-slot-${slot.key}`}
                      className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-snug">
                          {slot.label}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-slate-500 shrink-0">
                          {slotItems.length}/{MAX_PHOTOS_PER_SLOT}
                        </span>
                      </div>

                      <PhotoQueueThumbnails
                        items={slotItems}
                        onRemove={photoQueue.removeItem}
                        onRetry={photoQueue.retryItem}
                        onPreview={(_, idx) =>
                          setLightboxState({
                            images: slotItems.map((it) => it.remoteUrl || it.previewUrl).filter(Boolean),
                            initialIndex: idx,
                            title: slot.label,
                            subtitle: `${primaryStop?.destinationName || first?.store_branch || 'Customer Pickup'} • Photo ${idx + 1} of ${slotItems.length}`
                          })
                        }
                        size="md"
                        testIdPrefix={`dispatch-${slot.key}`}
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={atLimit}
                          data-testid={`dispatch-camera-btn-${slot.key}`}
                          onClick={() => setCameraSlotKey(slot.key)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Timestamp Camera</span>
                        </button>

                        <label
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 ${
                            atLimit ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload Photo(s)</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            data-testid={`dispatch-upload-input-${slot.key}`}
                            disabled={atLimit}
                            onChange={(e) => {
                              handleSlotFiles(slot.key, e.target.files);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 5. Dispatch Notes */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                Dispatch Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Scheduled morning pickup at customer receiving dock."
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
              data-testid="confirm-dispatch-pickup-btn"
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Send className="w-4 h-4 shrink-0" />}
              <span className="sm:hidden">
                {isSubmitting
                  ? (photoQueue.hasPending ? 'Uploading...' : 'Dispatching...')
                  : !dispatchDeliveryState.effectiveExternalOn
                    ? 'Dispatch (Internal Only)'
                    : isMultiStop
                      ? `Dispatch & Email (${stops.length})`
                      : 'Dispatch & Send Email'}
              </span>
              <span className="hidden sm:inline">
                {isSubmitting
                  ? (photoQueue.hasPending ? 'Finishing photo uploads...' : 'Dispatching...')
                  : !dispatchDeliveryState.effectiveExternalOn
                    ? 'Dispatch Pickup Team (Internal Email Only)'
                    : isMultiStop
                      ? `Dispatch Pickup Team & Send ${stops.length} Customer Emails`
                      : 'Dispatch Pickup Team & Send Email'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Live Watermarked Timestamp Camera Modal */}
      <CameraCaptureModal
        isOpen={Boolean(cameraSlotKey)}
        onClose={() => setCameraSlotKey(null)}
        title={`Timestamp Camera — ${activeCameraSlot?.label || 'Dispatch Proof'}`}
        subtitle="Stamps live PHT date/time, street address & dispatcher tag"
        gpsLocation={{
          address: getGpsAddressDisplay(first) || primaryStop?.destinationAddress || '',
          addressParts: first?.ai_document_metadata?.gps_address || null,
          addressLines: first?.ai_document_metadata?.gps_address?.lines || [],
          latitude: first?.gps_latitude ?? first?.ai_document_metadata?.gps_latitude ?? null,
          longitude: first?.gps_longitude ?? first?.ai_document_metadata?.gps_longitude ?? null
        }}
        tagName={driverName.trim() || currentUser?.name || 'Dispatch Staff'}
        multiple={true}
        onCapture={(files) => {
          if (cameraSlotKey && files?.length) {
            handleSlotFiles(cameraSlotKey, files);
          }
        }}
      />

      {/* Lightbox Photo Preview */}
      <ImageLightboxModal
        isOpen={Boolean(lightboxState)}
        images={lightboxState?.images || []}
        initialIndex={lightboxState?.initialIndex || 0}
        title={lightboxState?.title || 'Dispatch Photo'}
        subtitle={lightboxState?.subtitle || ''}
        onClose={() => setLightboxState(null)}
      />
    </>
  );
}
