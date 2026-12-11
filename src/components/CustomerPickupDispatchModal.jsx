import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Truck,
  Upload,
  Camera,
  MapPin,
  Building2,
  User,
  Mail,
  Check,
  Search,
  AlertTriangle,
  Loader2,
  Trash2,
  Send,
  BookmarkPlus,
  Eye
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { notificationService } from '../services/notificationService';
import {
  customerDirectoryService,
  CUSTOMER_DIRECTORY_EVENT,
  normalizeCustomerKey
} from '../services/customerDirectoryService';
import { getRealPhotos, getGpsAddressDisplay } from '../utils/rmaHelpers';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import EmailChipInput from './EmailChipInput';
import CameraCaptureModal from './CameraCaptureModal';
import ImageLightboxModal from './ImageLightboxModal';

const DISPATCH_PHOTO_SLOTS = [
  { key: 'driver_license_front', label: 'Driver / Worker Valid ID — Front', shortLabel: 'ID Front' },
  { key: 'driver_license_back', label: 'Driver / Worker Valid ID — Back', shortLabel: 'ID Back' },
  { key: 'driver_handover', label: 'Dispatched Pickup Team / Driver Photo', shortLabel: 'Team / Driver' },
  { key: 'truck_plate', label: 'Transport Vehicle Plate Number', shortLabel: 'Vehicle Plate' }
];

const MAX_PHOTOS_PER_SLOT = 10;

export default function CustomerPickupDispatchModal({
  isOpen,
  onClose,
  reports = [],
  isTestMode = false,
  currentUser = null,
  onCompleted = null
}) {
  const isDesktopMd = useIsDesktopMd();
  const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
  const first = list[0] || null;

  // Customer Directory state for Pickup Destination selector
  const [directoryList, setDirectoryList] = useState(() =>
    customerDirectoryService.getCachedDirectory({ isTestMode: Boolean(isTestMode) })
  );
  const [destinationDropdownOpen, setDestinationDropdownOpen] = useState(false);
  const destinationWrapperRef = useRef(null);

  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [destinationName, setDestinationName] = useState('');
  const [destinationAddress, setDestinationAddress] = useState('');
  const [destinationContactPerson, setDestinationContactPerson] = useState('');
  const [destinationContactEmail, setDestinationContactEmail] = useState('');
  const [saveToDirectory, setSaveToDirectory] = useState(true);

  // Driver & Vehicle fields
  const [driverName, setDriverName] = useState('');
  const [driverIdType, setDriverIdType] = useState("Driver's License");
  const [driverLicenseNo, setDriverLicenseNo] = useState('');
  const [truckPlate, setTruckPlate] = useState('');
  const [notes, setNotes] = useState('');
  const [customerEmailTo, setCustomerEmailTo] = useState('');
  const [customerEmailCc, setCustomerEmailCc] = useState('');

  // Photo slots, Timestamp Camera & Lightbox preview
  const [photosBySlot, setPhotosBySlot] = useState({
    driver_license_front: [],
    driver_license_back: [],
    driver_handover: [],
    truck_plate: []
  });
  const [uploadingSlot, setUploadingSlot] = useState('');
  const [cameraSlotKey, setCameraSlotKey] = useState(null);
  const [lightboxState, setLightboxState] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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
    if (!destinationDropdownOpen) return undefined;
    const handleClickOutside = (e) => {
      if (destinationWrapperRef.current && !destinationWrapperRef.current.contains(e.target)) {
        setDestinationDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [destinationDropdownOpen]);

  // Reset & auto-prefill modal state when opened
  useEffect(() => {
    if (!isOpen) return;
    const modeFlag = Boolean(isTestMode);
    const prevPickup = first?.ai_document_metadata?.customer_pickup || {};
    const initialBranchName = String(
      prevPickup.destination_name || first?.store_branch || first?.reporter_name || ''
    ).trim();

    const matchedCustomer = initialBranchName
      ? customerDirectoryService.findByCustomerName(initialBranchName, { isTestMode: modeFlag })
      : null;

    setErrorMsg('');
    setDestinationDropdownOpen(false);
    setCameraSlotKey(null);
    setLightboxState(null);
    setDriverName(prevPickup.driver_name || '');
    setDriverIdType(prevPickup.driver_id_type || "Driver's License");
    setDriverLicenseNo(prevPickup.driver_license_no || '');
    setTruckPlate(prevPickup.truck_plate || '');
    setNotes(prevPickup.notes || '');

    if (matchedCustomer) {
      setSelectedCustomerId(matchedCustomer.id || '');
      setDestinationName(matchedCustomer.customer_name || initialBranchName);
      setDestinationAddress(prevPickup.destination_address || matchedCustomer.pickup_address || '');
      setDestinationContactPerson(
        prevPickup.destination_contact_person || matchedCustomer.contact_person || ''
      );
      const resolveLegacyContactEmail = (val) => {
        const s = String(val || '').trim();
        return s.includes('@') ? s : '';
      };
      setDestinationContactEmail(
        prevPickup.destination_contact_email ||
          matchedCustomer.contact_email ||
          resolveLegacyContactEmail(prevPickup.destination_contact_phone) ||
          resolveLegacyContactEmail(matchedCustomer.contact_phone) ||
          ''
      );
      setCustomerEmailTo(
        prevPickup.customer_email_to || matchedCustomer.email_to || first?.ae_email || ''
      );
      setCustomerEmailCc(prevPickup.customer_email_cc || matchedCustomer.email_cc || '');
      setSaveToDirectory(false);
    } else {
      setSelectedCustomerId('');
      setDestinationName(initialBranchName);
      setDestinationAddress(prevPickup.destination_address || '');
      setDestinationContactPerson(prevPickup.destination_contact_person || '');
      const legacyEmail = String(prevPickup.destination_contact_phone || '').trim();
      setDestinationContactEmail(
        prevPickup.destination_contact_email || (legacyEmail.includes('@') ? legacyEmail : '')
      );
      setCustomerEmailTo(prevPickup.customer_email_to || first?.ae_email || '');
      setCustomerEmailCc(prevPickup.customer_email_cc || '');
      setSaveToDirectory(true);
    }

    setPhotosBySlot({
      driver_license_front: [],
      driver_license_back: [],
      driver_handover: [],
      truck_plate: []
    });
  }, [isOpen, first?.id, isTestMode]);

  const matchingCustomers = useMemo(() => {
    const q = destinationName.trim().toLowerCase();
    if (!q) return directoryList;
    return directoryList.filter((c) => {
      return (
        String(c.customer_name || '').toLowerCase().includes(q) ||
        String(c.pickup_address || '').toLowerCase().includes(q) ||
        String(c.contact_person || '').toLowerCase().includes(q)
      );
    });
  }, [directoryList, destinationName]);

  if (!isOpen || list.length === 0) return null;

  const intakePhotosCount = list.reduce((acc, r) => acc + getRealPhotos(r.photos).length, 0);
  const totalExpectedQty = list.reduce((acc, r) => acc + Number(r.quantity || r.total_quantity || 1), 0);

  const handleSelectDirectoryCustomer = (cust) => {
    if (!cust) return;
    setSelectedCustomerId(cust.id || '');
    setDestinationName(cust.customer_name || '');
    setDestinationAddress(cust.pickup_address || '');
    setDestinationContactPerson(cust.contact_person || '');
    const legacyPhone = String(cust.contact_phone || '').trim();
    setDestinationContactEmail(cust.contact_email || (legacyPhone.includes('@') ? legacyPhone : ''));
    if (cust.email_to) {
      setCustomerEmailTo(cust.email_to);
    }
    if (cust.email_cc) {
      setCustomerEmailCc(cust.email_cc);
    }
    setSaveToDirectory(false);
    setDestinationDropdownOpen(false);
  };

  const handleSlotFiles = async (slotKey, fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    const current = photosBySlot[slotKey] || [];
    const remaining = MAX_PHOTOS_PER_SLOT - current.length;
    if (remaining <= 0) {
      setErrorMsg(`Maximum ${MAX_PHOTOS_PER_SLOT} photos allowed per category.`);
      return;
    }
    setUploadingSlot(slotKey);
    setErrorMsg('');
    try {
      const uploadedUrls = [];
      for (const f of files.slice(0, remaining)) {
        const url = await catalogService.uploadPhoto(
          f,
          first?.rma_number || 'PICKUP',
          `customer_pickup_${slotKey}`,
          {
            rmaType: 'customer_inbound',
            customerName: destinationName.trim() || first?.store_branch || null,
            storeBranch: first?.store_branch || null
          }
        );
        if (url && typeof url === 'string') {
          uploadedUrls.push(url);
        } else {
          throw new Error('Photo upload did not return a valid image URL.');
        }
      }
      setPhotosBySlot((prev) => ({
        ...prev,
        [slotKey]: [...(prev[slotKey] || []), ...uploadedUrls]
      }));
    } catch (err) {
      setErrorMsg(err?.message || 'Failed uploading photo.');
    } finally {
      setUploadingSlot('');
    }
  };

  const handleRemovePhoto = (slotKey, idx) => {
    setPhotosBySlot((prev) => ({
      ...prev,
      [slotKey]: (prev[slotKey] || []).filter((_, i) => i !== idx)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!destinationName.trim()) {
      setErrorMsg('Please enter or select the Pickup Destination Company / Store / Organization.');
      return;
    }
    if (!destinationAddress.trim()) {
      setErrorMsg('Please enter the exact Pickup Address / Destination Location for the driver.');
      return;
    }
    if (!driverName.trim()) {
      setErrorMsg('Please enter the dispatched Driver / Pickup Staff name.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      let resolvedCustomerDirId = selectedCustomerId || '';

      // Quick-save or update Customer Directory if requested
      if (saveToDirectory) {
        try {
          const savedRes = await customerDirectoryService.upsertFromDispatch(
            {
              customer_name: destinationName.trim(),
              pickup_address: destinationAddress.trim(),
              contact_person: destinationContactPerson.trim(),
              contact_email: destinationContactEmail.trim(),
              customer_email_to: customerEmailTo,
              customer_email_cc: customerEmailCc
            },
            { isTestMode: Boolean(isTestMode) }
          );
          if (savedRes?.saved?.id) {
            resolvedCustomerDirId = savedRes.saved.id;
          }
        } catch (dirErr) {
          console.warn('[CustomerPickupDispatchModal] Non-blocking directory save warning:', dirErr?.message || dirErr);
        }
      }

      const dispatchPayload = {
        destination_name: destinationName.trim(),
        destination_address: destinationAddress.trim(),
        destination_contact_person: destinationContactPerson.trim(),
        destination_contact_email: destinationContactEmail.trim(),
        customer_directory_id: resolvedCustomerDirId,
        driver_name: driverName.trim(),
        driver_id_type: driverIdType.trim(),
        driver_license_no: driverLicenseNo.trim(),
        truck_plate: truckPlate.trim(),
        notes: notes.trim(),
        customer_email_to: customerEmailTo,
        customer_email_cc: customerEmailCc,
        photos: photosBySlot,
        dispatched_by: currentUser?.name || currentUser?.email || 'Admin'
      };

      const { pickupBatchId, updatedReports } = await catalogService.dispatchCustomerPickupBatch(
        list,
        dispatchPayload,
        { isTestMode: Boolean(isTestMode), currentUser }
      );

      await notificationService
        .sendCustomerPickupDispatchEmail({
          reports: updatedReports,
          dispatchInfo: { ...dispatchPayload, pickup_batch_id: pickupBatchId },
          isTestMode: Boolean(isTestMode),
          customerEmailTo,
          customerEmailCc
        })
        .catch((err) => console.warn('Non-blocking dispatch email error:', err));

      onCompleted?.({ pickupBatchId, updatedReports });
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to dispatch pickup team.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeCameraSlot = DISPATCH_PHOTO_SLOTS.find((s) => s.key === cameraSlotKey);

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
                <h3 className="text-sm sm:text-base font-black leading-snug">
                  Dispatch Pickup Team ({list.length} RMA{list.length > 1 ? 's' : ''})
                </h3>
                <p className="text-[11px] text-blue-100 leading-snug">
                  Assign pickup destination &amp; driver, capture timestamped proof photos, and notify the customer &amp; internal team.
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
            {errorMsg && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 1. Structured RMAs Breakdown (Clean Table on Desktop, Cards on Mobile) */}
            <div
              data-testid="dispatch-items-section"
              className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-slate-100/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  RMAs Included in This Pickup ({list.length} item{list.length === 1 ? '' : 's'} • {totalExpectedQty} total qty)
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-[10px] font-bold">
                  {intakePhotosCount} customer damage photo{intakePhotosCount === 1 ? '' : 's'} attached automatically
                </span>
              </div>

              {isDesktopMd ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse" data-testid="dispatch-items-table">
                    <thead className="bg-white dark:bg-slate-900 text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 whitespace-nowrap">RMA #</th>
                        <th className="py-2 px-3 min-w-[200px]">Product Name &amp; SKU</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Qty &amp; Unit</th>
                        <th className="py-2 px-3 min-w-[140px]">Return Reason</th>
                        <th className="py-2 px-3 min-w-[130px]">Store / Branch</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 bg-white dark:bg-slate-950">
                      {list.map((r) => {
                        const skuText = String(r.code || r.sku || r.barcode || 'N/A').trim();
                        const qty = r.quantity || r.total_quantity || 1;
                        const unit = r.unit_name || 'pc';
                        return (
                          <tr key={r.id || r.rma_number} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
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
                              {r.store_branch || r.reporter_name || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-3 space-y-2" data-testid="dispatch-items-mobile-cards">
                  {list.map((r) => {
                    const skuText = String(r.code || r.sku || r.barcode || 'N/A').trim();
                    const qty = r.quantity || r.total_quantity || 1;
                    const unit = r.unit_name || 'pc';
                    return (
                      <div
                        key={`mob-${r.id || r.rma_number}`}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-black text-[11px] text-blue-700 dark:text-blue-400">
                            {r.rma_number}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono font-black text-[11px] text-slate-800 dark:text-slate-200">
                            {qty} {unit}
                          </span>
                        </div>
                        <div className="font-bold text-xs text-slate-900 dark:text-white break-words">
                          {String(r.name || 'Unnamed Item').trim()}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">SKU: {skuText}</span>
                          <span>Reason: {r.reason || 'Damaged / Defective'}</span>
                          <span>Branch: {r.store_branch || r.reporter_name || '—'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Pickup Destination Section (Backed by Customer Directory) */}
            <div
              data-testid="dispatch-destination-section"
              className="p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/80 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-sky-900 dark:text-sky-200">
                  <MapPin className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>Pickup Destination (Where the Driver Is Going)</span>
                </div>
                <span className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300">
                  {directoryList.length} saved in {isTestMode ? 'Sandbox' : 'Live'} Customer Directory
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Searchable Customer Directory Selector / Manual Override */}
                <div className="sm:col-span-2 relative" ref={destinationWrapperRef}>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Destination Company / Store / Organization *
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      data-testid="dispatch-destination-name-input"
                      value={destinationName}
                      onFocus={() => setDestinationDropdownOpen(true)}
                      onChange={(e) => {
                        setDestinationName(e.target.value);
                        setSelectedCustomerId('');
                        setSaveToDirectory(true);
                        setDestinationDropdownOpen(true);
                      }}
                      placeholder="Search Customer Directory or type Company / Store / Organization name..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>

                  {destinationDropdownOpen && matchingCustomers.length > 0 && (
                    <div
                      data-testid="dispatch-destination-dropdown"
                      className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-40 overflow-hidden"
                    >
                      <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center justify-between">
                        <span>Saved Customer Directory</span>
                        <span>{matchingCustomers.length} match{matchingCustomers.length === 1 ? '' : 'es'}</span>
                      </div>
                      <div className="p-1.5 divide-y divide-slate-100 dark:divide-slate-800/80">
                        {matchingCustomers.slice(0, 6).map((cust) => {
                          const isSelected =
                            selectedCustomerId === cust.id ||
                            normalizeCustomerKey(cust.customer_name) === normalizeCustomerKey(destinationName);
                          return (
                            <button
                              key={cust.id || cust.customer_name}
                              type="button"
                              onClick={() => handleSelectDirectoryCustomer(cust)}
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
                                {(cust.email_to || cust.contact_person) && (
                                  <div className="text-[10px] text-slate-400 pl-5 flex flex-wrap gap-x-2">
                                    {cust.contact_person && <span>Contact: {cust.contact_person}</span>}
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
                    data-testid="dispatch-destination-address-input"
                    value={destinationAddress}
                    onChange={(e) => {
                      setDestinationAddress(e.target.value);
                      setSaveToDirectory(true);
                    }}
                    placeholder="e.g. 123 Ayala Ave., Brgy. Bel-Air, Makati City (Receiving Dock B)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Optional Site Contact Person & Phone */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Site Contact Person (Optional)
                  </label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      data-testid="dispatch-destination-contact-input"
                      value={destinationContactPerson}
                      onChange={(e) => setDestinationContactPerson(e.target.value)}
                      placeholder="e.g. Maria Santos (Store Supervisor)"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Site Contact Email (Optional)
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="email"
                      data-testid="dispatch-destination-email-input"
                      value={destinationContactEmail}
                      onChange={(e) => setDestinationContactEmail(e.target.value)}
                      placeholder="e.g. maria.santos@customer.com"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold"
                    />
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-sky-900 dark:text-sky-200 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={saveToDirectory}
                  onChange={(e) => setSaveToDirectory(e.target.checked)}
                  className="rounded border-sky-400 text-sky-600 focus:ring-sky-500"
                />
                <BookmarkPlus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Save / update this customer destination &amp; emails in Customer Directory</span>
              </label>
            </div>

            {/* 3. Pickup Team & Vehicle Details */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Dispatched Driver &amp; Vehicle Details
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
                  const urls = photosBySlot[slot.key] || [];
                  const isUp = uploadingSlot === slot.key;
                  const atLimit = urls.length >= MAX_PHOTOS_PER_SLOT;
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
                          {urls.length}/{MAX_PHOTOS_PER_SLOT}
                        </span>
                      </div>

                      {urls.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {urls.map((u, idx) => (
                            <div
                              key={`${slot.key}-${idx}`}
                              className="group relative w-16 h-16 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxState({
                                    images: urls,
                                    initialIndex: idx,
                                    title: slot.label,
                                    subtitle: `${destinationName || first?.store_branch || 'Customer Pickup'} • Photo ${idx + 1} of ${urls.length}`
                                  })
                                }
                                className="w-full h-full block cursor-pointer relative"
                                title="Click to preview photo"
                              >
                                <img
                                  src={u}
                                  alt={`${slot.shortLabel} ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/35 transition-colors flex items-center justify-center">
                                  <Eye className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemovePhoto(slot.key, idx)}
                                className="absolute top-0.5 right-0.5 p-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow cursor-pointer"
                                title="Remove photo"
                                aria-label={`Remove ${slot.shortLabel} photo ${idx + 1}`}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isUp || atLimit}
                          data-testid={`dispatch-camera-btn-${slot.key}`}
                          onClick={() => setCameraSlotKey(slot.key)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Timestamp Camera</span>
                        </button>

                        <label
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 ${
                            isUp || atLimit ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                          }`}
                        >
                          {isUp ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{isUp ? 'Uploading...' : 'Upload Photo(s)'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            data-testid={`dispatch-upload-input-${slot.key}`}
                            disabled={isUp || atLimit}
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

            {/* 5. Customer / Counterparty Email Recipients */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <EmailChipInput
                label="Customer / Store Email — Main (To) (Optional)"
                value={customerEmailTo}
                onChange={setCustomerEmailTo}
                placeholder="store.manager@customer.com"
                emptyText="Internal recipients always receive this email."
                accent="blue"
                testId="dispatch-customer-email-to"
              />
              <EmailChipInput
                label="Customer / Store Email — CC (Optional)"
                value={customerEmailCc}
                onChange={setCustomerEmailCc}
                placeholder="accounting@customer.com"
                emptyText="No CC recipients."
                accent="slate"
                testId="dispatch-customer-email-cc"
              />
            </div>

            {/* 6. Dispatch Notes */}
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
              disabled={isSubmitting || Boolean(uploadingSlot)}
              data-testid="confirm-dispatch-pickup-btn"
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{isSubmitting ? 'Dispatching...' : 'Dispatch Pickup Team & Send Email'}</span>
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
          address: getGpsAddressDisplay(first) || destinationAddress || '',
          addressParts: first?.ai_document_metadata?.gps_address || null,
          addressLines: first?.ai_document_metadata?.gps_address?.lines || [],
          latitude: first?.gps_latitude ?? first?.ai_document_metadata?.gps_latitude ?? null,
          longitude: first?.gps_longitude ?? first?.ai_document_metadata?.gps_longitude ?? null
        }}
        tagName={driverName.trim() || currentUser?.name || 'Dispatch Staff'}
        multiple={true}
        onCapture={async (files) => {
          const targetSlot = cameraSlotKey;
          setCameraSlotKey(null);
          if (targetSlot && files?.length) {
            await handleSlotFiles(targetSlot, files);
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
