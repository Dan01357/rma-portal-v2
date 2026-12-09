import React, { useState, useEffect } from 'react';
import {
  X,
  Truck,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  Send
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { notificationService } from '../services/notificationService';
import { getRealPhotos } from '../utils/rmaHelpers';
import EmailChipInput from './EmailChipInput';

const DISPATCH_PHOTO_SLOTS = [
  { key: 'driver_license_front', label: 'Driver / Worker Valid ID — Front (Optional, max 10)' },
  { key: 'driver_license_back', label: 'Driver / Worker Valid ID — Back (Optional, max 10)' },
  { key: 'driver_handover', label: 'Dispatched Pickup Team / Driver Photo (Optional, max 10)' },
  { key: 'truck_plate', label: 'Transport Vehicle Plate Number (Optional, max 10)' }
];

const MAX_PHOTOS_PER_SLOT = 10;

async function uploadPhotoFile(file, rmaNumber, slotKey) {
  const formData = new FormData();
  formData.append('photo', file);
  formData.append('rmaNumber', rmaNumber || 'PICKUP');
  formData.append('category', `customer_pickup_${slotKey}`);
  const res = await fetch('/api/upload-photo', { method: 'POST', body: formData });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.url) {
    throw new Error(data?.message || data?.error || 'Photo upload failed.');
  }
  return data.url;
}

export default function CustomerPickupDispatchModal({
  isOpen,
  onClose,
  reports = [],
  isTestMode = false,
  currentUser = null,
  onCompleted = null
}) {
  const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
  const first = list[0] || null;

  const [driverName, setDriverName] = useState('');
  const [driverIdType, setDriverIdType] = useState("Driver's License");
  const [driverLicenseNo, setDriverLicenseNo] = useState('');
  const [truckPlate, setTruckPlate] = useState('');
  const [notes, setNotes] = useState('');
  const [customerEmailTo, setCustomerEmailTo] = useState('');
  const [customerEmailCc, setCustomerEmailCc] = useState('');
  const [photosBySlot, setPhotosBySlot] = useState({
    driver_license_front: [],
    driver_license_back: [],
    driver_handover: [],
    truck_plate: []
  });
  const [uploadingSlot, setUploadingSlot] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setDriverName('');
    setDriverIdType("Driver's License");
    setDriverLicenseNo('');
    setTruckPlate('');
    setNotes('');
    const prefillTo = first?.ae_email || first?.ai_document_metadata?.customer_pickup?.customer_email_to || '';
    setCustomerEmailTo(prefillTo);
    setCustomerEmailCc('');
    setPhotosBySlot({
      driver_license_front: [],
      driver_license_back: [],
      driver_handover: [],
      truck_plate: []
    });
  }, [isOpen, first?.id]);

  if (!isOpen || list.length === 0) return null;

  const intakePhotosCount = list.reduce((acc, r) => acc + getRealPhotos(r.photos).length, 0);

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
        const url = await uploadPhotoFile(f, first?.rma_number, slotKey);
        uploadedUrls.push(url);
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
    if (!driverName.trim()) {
      setErrorMsg('Please enter the dispatched Driver / Pickup Staff name.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const dispatchPayload = {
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

      await notificationService.sendCustomerPickupDispatchEmail({
        reports: updatedReports,
        dispatchInfo: { ...dispatchPayload, pickup_batch_id: pickupBatchId },
        isTestMode: Boolean(isTestMode),
        customerEmailTo,
        customerEmailCc
      }).catch((err) => console.warn('Non-blocking dispatch email error:', err));

      onCompleted?.({ pickupBatchId, updatedReports });
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to dispatch pickup team.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        data-testid="customer-pickup-dispatch-modal"
        className="w-full max-w-3xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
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
                Marks selected RMAs as "Being Picked Up" and emails dispatch proof + customer's initial damage photos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Close Dispatch Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single Scrollable Body */}
        <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Included RMAs Summary */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase text-slate-600 dark:text-slate-300">
                RMAs Included in This Pickup ({list.length})
              </span>
              <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                {intakePhotosCount} customer damage photo{intakePhotosCount === 1 ? '' : 's'} will be attached automatically
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {list.map((r) => (
                <span
                  key={r.id || r.rma_number}
                  className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                >
                  <strong className="font-mono text-blue-700 dark:text-blue-400">{r.rma_number}</strong>
                  {String(r.name || '').trim() ? <> — {String(r.name).trim()}</> : null}{' '}
                  ({r.quantity || 1} {r.unit_name || 'pc'})
                </span>
              ))}
            </div>
          </div>

          {/* Pickup Team Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                Driver / Dispatched Staff Name *
              </label>
              <input
                type="text"
                required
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
                value={truckPlate}
                onChange={(e) => setTruckPlate(e.target.value.toUpperCase())}
                placeholder="e.g. NBC-1234"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                Valid ID Type
              </label>
              <input
                type="text"
                value={driverIdType}
                onChange={(e) => setDriverIdType(e.target.value)}
                placeholder="Driver's License / Company ID / PhilSys"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
              />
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

          {/* Optional Photos (All Optional, Max 10 per Slot) */}
          <div className="space-y-3">
            <div className="text-[11px] font-black uppercase text-slate-600 dark:text-slate-300">
              Pickup Team &amp; Vehicle Proof Photos (All Optional, Max 10 Each)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {DISPATCH_PHOTO_SLOTS.map((slot) => {
                const urls = photosBySlot[slot.key] || [];
                const isUp = uploadingSlot === slot.key;
                return (
                  <div
                    key={slot.key}
                    className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        {slot.label}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-slate-400">
                        {urls.length}/{MAX_PHOTOS_PER_SLOT}
                      </span>
                    </div>
                    {urls.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {urls.map((u, idx) => (
                          <div key={idx} className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-300">
                            <img src={u} alt={`${slot.key} ${idx + 1}`} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => handleRemovePhoto(slot.key, idx)}
                              className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-rose-600 text-white"
                              title="Remove photo"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer">
                      {isUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>{isUp ? 'Uploading...' : 'Upload Photo(s)'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={isUp || urls.length >= MAX_PHOTOS_PER_SLOT}
                        onChange={(e) => {
                          handleSlotFiles(slot.key, e.target.files);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Optional Customer / Counterparty Email Recipients */}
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
  );
}
