import React, { useState, useEffect } from 'react';
import {
  X,
  XCircle,
  Upload,
  AlertTriangle,
  Loader2,
  Trash2,
  Send,
  Camera
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { notificationService } from '../services/notificationService';
import { getCustomerBranchKey } from '../utils/rmaHelpers';
import EmailChipInput from './EmailChipInput';
import CameraCaptureModal from './CameraCaptureModal';

const PRESET_REJECTION_REASONS = [
  'Item not purchased from our company / Invalid SI or DR',
  'Expired beyond allowable return window',
  'Customer-induced damage / Improper storage',
  'Incomplete / Missing units or tampered packaging',
  'Item does not match reported SKU / Barcode',
  'Other (specify below)'
];

const MAX_PROOF_PHOTOS = 10;

async function uploadRejectProof(file, rmaNumber) {
  const url = await catalogService.uploadPhoto(
    file,
    rmaNumber || 'REJECT',
    'customer_claim_rejected',
    { rmaType: 'customer_inbound' }
  );
  if (!url || typeof url !== 'string') {
    throw new Error('Photo upload failed.');
  }
  return url;
}

export default function CustomerRejectClaimModal({
  isOpen,
  onClose,
  reports = [],
  isTestMode = false,
  currentUser = null,
  onCompleted = null
}) {
  const list = (Array.isArray(reports) ? reports : [reports]).filter(Boolean);
  const first = list[0] || null;

  const [presetReason, setPresetReason] = useState(PRESET_REJECTION_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [notes, setNotes] = useState('');
  const [proofPhotos, setProofPhotos] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [customerEmailTo, setCustomerEmailTo] = useState('');
  const [customerEmailCc, setCustomerEmailCc] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setPresetReason(PRESET_REJECTION_REASONS[0]);
    setCustomReason('');
    setNotes('');
    setProofPhotos([]);
    setCustomerEmailTo(first?.ai_document_metadata?.customer_pickup?.customer_email_to || first?.ae_email || '');
    setCustomerEmailCc(first?.ai_document_metadata?.customer_pickup?.customer_email_cc || '');
  }, [isOpen, first?.id]);

  if (!isOpen || list.length === 0) return null;

  const effectiveReason = presetReason.startsWith('Other') ? customReason.trim() : presetReason;

  const uniqueCustomerBranches = Array.from(
    new Set(list.map((r) => getCustomerBranchKey(r)).filter(Boolean))
  );
  const hasMixedCustomers = list.length > 1 && uniqueCustomerBranches.length > 1;

  const handlePhotoUpload = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    const remaining = MAX_PROOF_PHOTOS - proofPhotos.length;
    if (remaining <= 0) {
      setErrorMsg(`Maximum ${MAX_PROOF_PHOTOS} proof photos allowed.`);
      return;
    }
    setIsUploading(true);
    setErrorMsg('');
    try {
      const urls = [];
      for (const f of files.slice(0, remaining)) {
        const u = await uploadRejectProof(f, first?.rma_number);
        urls.push(u);
      }
      setProofPhotos((prev) => [...prev, ...urls]);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed uploading proof photo.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (hasMixedCustomers) {
      setErrorMsg('Cannot reject RMAs from multiple customers/branches in one email. Please select RMAs from the same customer/branch.');
      return;
    }
    if (!effectiveReason) {
      setErrorMsg('Please enter the reason why this claim is being rejected.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const updatedReports = await catalogService.rejectCustomerClaimBatch(
        list,
        {
          rejectionReason: effectiveReason,
          notes,
          proofPhotos,
          customerEmailTo,
          customerEmailCc
        },
        { currentUser }
      );

      await notificationService.sendCustomerClaimRejectedEmail({
        reports: updatedReports,
        rejectionReason: effectiveReason,
        notes,
        proofPhotos,
        isTestMode: Boolean(isTestMode),
        customerEmailTo,
        customerEmailCc
      }).catch((err) => console.warn('Non-blocking reject claim email error:', err));

      onCompleted?.(updatedReports);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed rejecting claim.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
        onClick={onClose}
      >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        data-testid="customer-reject-claim-modal"
        className="w-full max-w-2xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="px-5 py-4 bg-rose-800 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-white/15 shrink-0">
              <XCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black leading-snug">
                Reject Claim ({list.length} RMA{list.length > 1 ? 's' : ''})
              </h3>
              <p className="text-[11px] text-rose-100 leading-snug">
                Marks selected RMAs as Rejected and sends an email notification with the rejection reason.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Close Reject Claim Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single Scrollable Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {hasMixedCustomers && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Selected RMAs belong to multiple customers/branches. Please reject RMAs for one customer/branch at a time so each customer only receives their own rejection email.</span>
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Included RMAs */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="text-[10px] font-black uppercase text-slate-500">
              RMAs Included in Rejection ({list.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {list.map((r) => (
                <span
                  key={r.id || r.rma_number}
                  className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                >
                  <strong className="font-mono text-rose-700 dark:text-rose-400">{r.rma_number}</strong>
                  {String(r.name || '').trim() ? <> — {String(r.name).trim()}</> : null}
                </span>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              Rejection Reason *
            </label>
            <select
              value={presetReason}
              onChange={(e) => setPresetReason(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
            >
              {PRESET_REJECTION_REASONS.map((reason) => (
                <option key={reason} value={reason}>{reason}</option>
              ))}
            </select>
          </div>

          {presetReason.startsWith('Other') && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                Specify Custom Rejection Reason *
              </label>
              <input
                type="text"
                required
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Enter exact reason for rejecting this claim..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              Additional Explanation / Details (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Provide helpful details for the customer & finance team..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          {/* Optional Proof Photos */}
          <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Inspection Proof Photos (Optional, Max 10)
              </span>
              <span className="text-[10px] font-mono text-slate-500">{proofPhotos.length}/{MAX_PROOF_PHOTOS}</span>
            </div>
            {proofPhotos.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {proofPhotos.map((u, idx) => (
                  <div key={idx} className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-300">
                    <img src={u} alt={`Proof ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setProofPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-rose-600 text-white"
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
                disabled={isUploading || proofPhotos.length >= MAX_PROOF_PHOTOS}
                onClick={() => setIsCameraOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Timestamp Camera</span>
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer">
                {isUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{isUploading ? 'Uploading...' : 'Upload Photo(s)'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={isUploading || proofPhotos.length >= MAX_PROOF_PHOTOS}
                  onChange={(e) => {
                    handlePhotoUpload(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <EmailChipInput
              label="Customer / Store Email — Main (To) (Optional)"
              value={customerEmailTo}
              onChange={setCustomerEmailTo}
              placeholder="store.manager@customer.com"
              emptyText="Internal recipients always receive this email."
              accent="slate"
              testId="reject-customer-email-to"
            />
            <EmailChipInput
              label="Customer / Store Email — CC (Optional)"
              value={customerEmailCc}
              onChange={setCustomerEmailCc}
              placeholder="accounting@customer.com"
              emptyText="No CC recipients."
              accent="slate"
              testId="reject-customer-email-cc"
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
            disabled={isSubmitting || isUploading || hasMixedCustomers}
            data-testid="confirm-reject-claim-btn"
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-sm cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{isSubmitting ? 'Rejecting...' : 'Confirm Reject Claim & Send Email'}</span>
          </button>
        </div>
      </form>
      </div>
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Timestamp Camera — Rejection Inspection Proof"
        subtitle="Stamps live PHT date/time & inspector tag"
        tagName={currentUser?.name || 'Warehouse Inspection'}
        onCapture={(files) => {
          setIsCameraOpen(false);
          if (files) handlePhotoUpload(Array.isArray(files) ? files : [files]);
        }}
      />
    </>
  );
}
