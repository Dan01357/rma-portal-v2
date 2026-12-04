import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Building2,
  Mail,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Save,
  FlaskConical,
  Loader2,
  ShieldCheck
} from 'lucide-react';
import SupplierInput from './SupplierInput';
import FollowUpTimelineCard from './FollowUpTimelineCard';
import { catalogService } from '../services/catalogService';
import { notificationService } from '../services/notificationService';
import { supplierDirectoryService } from '../services/supplierDirectoryService';
import {
  formatQuantityWithPackSize,
  isTestRecord
} from '../utils/rmaHelpers';
import {
  computeFourStepWorkflow,
  normalizeSupplierGroupKey,
  resolveReportPartyAndEmails,
  isPlaceholderSupplier
} from '../utils/followUpWorkflow';

export default function SupplierFollowUpModal({
  isOpen,
  onClose,
  report,
  catalogProducts = [],
  isTestMode = false,
  currentUser = null,
  onUpdated = null,
  onShowToast = null
}) {
  const [supplierName, setSupplierName] = useState('');
  const [supplierEmailTo, setSupplierEmailTo] = useState('');
  const [supplierEmailCc, setSupplierEmailCc] = useState('');
  const [directoryList, setDirectoryList] = useState([]);
  const [followUpEnabled, setFollowUpEnabled] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const userEditedEmailRef = useRef(false);

  const recordIsTest = useMemo(
    () => Boolean(isTestMode || (report && isTestRecord(report))),
    [isTestMode, report]
  );

  useEffect(() => {
    if (!isOpen || !report) return;
    let active = true;
    userEditedEmailRef.current = false;
    const modeIsTest = Boolean(isTestMode || isTestRecord(report));
    const cachedDir = supplierDirectoryService.getCachedDirectory({ isTestMode: modeIsTest });
    setDirectoryList(Array.isArray(cachedDir) ? cachedDir : []);

    const defaultCfg = notificationService.getDailyFollowUpConfig();
    const party = resolveReportPartyAndEmails(report, catalogProducts, {
      directory: cachedDir
    });
    const wf = computeFourStepWorkflow(report, catalogProducts, {
      directory: cachedDir,
      customerFollowUpDefaultEnabled: defaultCfg.customerFollowUpDefaultEnabled,
      testStepIntervalSeconds: modeIsTest ? defaultCfg.testStepIntervalSeconds : 0
    });
    const cleanSup = isPlaceholderSupplier(party.supplierName) ? '' : party.supplierName;
    const dirMatch = cleanSup ? supplierDirectoryService.findBySupplierName(cleanSup, { isTestMode: modeIsTest }) : null;

    setSupplierName(cleanSup);
    setSupplierEmailTo(party.supplierEmailTo || dirMatch?.email_to || '');
    setSupplierEmailCc(party.supplierEmailCc || dirMatch?.email_cc || '');
    setFollowUpEnabled(Boolean(wf.followUpEnabled));
    setFeedback(null);

    supplierDirectoryService.loadDirectory({ isTestMode: modeIsTest }).then((loadedDir) => {
      if (!active) return;
      if (Array.isArray(loadedDir)) setDirectoryList(loadedDir);
      if (cleanSup && !userEditedEmailRef.current) {
        const freshMatch = supplierDirectoryService.findBySupplierName(cleanSup, { isTestMode: modeIsTest });
        if (freshMatch) {
          setSupplierEmailTo((prev) => prev.trim() ? prev : (freshMatch.email_to || ''));
          setSupplierEmailCc((prev) => prev.trim() ? prev : (freshMatch.email_cc || ''));
        }
      }
    }).catch(() => { });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, report?.id, report?.rma_number, isTestMode]);

  const wfPreview = useMemo(() => {
    if (!report) return null;
    const defaultCfg = notificationService.getDailyFollowUpConfig();
    return computeFourStepWorkflow(
      {
        ...report,
        supplier_name: supplierName.trim() || report.supplier_name,
        supplier_email_to: supplierEmailTo,
        supplier_email_cc: supplierEmailCc,
        ai_document_metadata: {
          ...(report.ai_document_metadata || {}),
          follow_up: {
            ...(report.ai_document_metadata?.follow_up || {}),
            supplier_email_to: supplierEmailTo,
            supplier_email_cc: supplierEmailCc,
            enabled: followUpEnabled
          }
        }
      },
      catalogProducts,
      {
        directory: directoryList,
        supplierName: supplierName.trim(),
        supplierEmailTo: supplierEmailTo.trim(),
        supplierEmailCc: supplierEmailCc.trim(),
        emailCleared: !supplierEmailTo.trim(),
        customerFollowUpDefaultEnabled: defaultCfg.customerFollowUpDefaultEnabled,
        testStepIntervalSeconds: recordIsTest ? defaultCfg.testStepIntervalSeconds : 0
      }
    );
  }, [report, supplierName, supplierEmailTo, supplierEmailCc, followUpEnabled, catalogProducts, directoryList, recordIsTest]);

  if (!isOpen || !report || !wfPreview) return null;

  const actorName = currentUser?.full_name || currentUser?.email || 'Admin';
  const sandboxEmail = notificationService.getTestSandboxEmail();

  const handleSupplierNameChange = (nextVal) => {
    const prevKey = normalizeSupplierGroupKey(supplierName);
    const nextKey = normalizeSupplierGroupKey(nextVal);
    setSupplierName(nextVal);
    const dirMatch = supplierDirectoryService.findBySupplierName(nextVal, { isTestMode: recordIsTest });
    if (dirMatch) {
      if (!userEditedEmailRef.current || prevKey !== nextKey) {
        setSupplierEmailTo(dirMatch.email_to || '');
        setSupplierEmailCc(dirMatch.email_cc || '');
      }
    } else if (prevKey !== nextKey && !userEditedEmailRef.current) {
      setSupplierEmailTo('');
      setSupplierEmailCc('');
    }
  };

  const handleSave = async () => {
    const cleanSup = supplierName.trim();
    if (!cleanSup) {
      setFeedback({ type: 'error', message: 'Please enter a valid Supplier / Vendor Name.' });
      return null;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      const saved = await catalogService.saveSupplierAndFollowUpSettings(report, {
        supplier_name: cleanSup,
        supplier_email_to: supplierEmailTo.trim(),
        supplier_email_cc: supplierEmailCc.trim(),
        followUpEnabled,
        actorName
      });
      if (supplierEmailTo.trim() || supplierEmailCc.trim()) {
        await supplierDirectoryService.upsertFromSubmission(
          {
            supplier_name: cleanSup,
            supplier_email_to: supplierEmailTo.trim(),
            supplier_email_cc: supplierEmailCc.trim()
          },
          { isTestMode: recordIsTest }
        ).catch(() => { });
      }
      setFeedback({
        type: 'success',
        message: supplierEmailTo.trim()
          ? `Saved supplier "${cleanSup}" (${supplierEmailTo.trim()})${followUpEnabled ? ' — follow-up emails will route to supplier + internal team.' : ''}`
          : `Saved supplier "${cleanSup}" (no supplier email yet — internal reminder follow-ups active).`
      });
      onShowToast?.(`Updated supplier & email details for ${report.rma_number}`, 'success');
      onUpdated?.(saved);
      return saved;
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to save supplier & email details.' });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCloseCase = async () => {
    setIsClosing(true);
    setFeedback(null);
    try {
      const saved = await catalogService.closeFollowUpCase(report, {
        markPickedUp: true,
        reason: wfPreview.isSupplierStream ? 'Picked Up — Case Closed' : 'Handover Completed — Case Closed',
        actorName
      });
      setFeedback({
        type: 'success',
        message: `${report.rma_number} marked Picked Up / Case Closed. Countdown stopped.`
      });
      onShowToast?.(`${report.rma_number} Case Closed.`, 'success');
      onUpdated?.(saved);
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to close case.' });
    } finally {
      setIsClosing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-black px-2 py-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200">
                {report.rma_number}
              </span>
              {recordIsTest && (
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                  <FlaskConical className="w-3 h-3" /> TEST ({sandboxEmail})
                </span>
              )}
            </div>
            <h3 className="text-base font-black text-slate-900 dark:text-white mt-1 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Set Supplier &amp; Email Details</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
              {report.name || report.barcode} • {formatQuantityWithPackSize(report.quantity || 1, report.unit_name || 'pc', report.pieces_per_case)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close supplier follow-up modal"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Single-Item Supplier & Email Form */}
          <div>
            <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
              Supplier / Vendor Name *
            </label>
            <SupplierInput
              id="followup-modal-supplier-input"
              name="followUpSupplierName"
              value={supplierName}
              onChange={handleSupplierNameChange}
              placeholder="Search or type vendor / manufacturer (e.g. Mondelez, URC)..."
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                Supplier Email (To)
              </label>
              <input
                type="text"
                aria-label="Supplier Primary Email(s) (TO)"
                value={supplierEmailTo}
                onChange={(e) => {
                  userEditedEmailRef.current = true;
                  setSupplierEmailTo(e.target.value);
                }}
                placeholder="claims@supplier.com, rtv@supplier.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                Supplier Email (CC) (Optional)
              </label>
              <input
                type="text"
                aria-label="Supplier CC Email(s) (Optional)"
                value={supplierEmailCc}
                onChange={(e) => {
                  userEditedEmailRef.current = true;
                  setSupplierEmailCc(e.target.value);
                }}
                placeholder="coordinator@supplier.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {!supplierEmailTo.trim() && (
            <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-900 dark:text-sky-200 flex items-start gap-2">
              <Mail className="w-4 h-4 shrink-0 text-sky-600 mt-0.5" />
              <span>
                <strong>Internal Employees Only (Supplier Email Pending):</strong> Daily follow-ups will still send reminders to your internal team until a Supplier Email (To) is added here or via <code>.xlsx</code> reply.
              </span>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Saved values automatically populate future follow-ups alongside your saved internal recipients, and sync to the Supplier Emails Directory.
          </p>

          {/* 10-Calendar-Day SLA Toggle */}
          <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 cursor-pointer">
            <input
              type="checkbox"
              aria-label="Auto Daily Follow-Up (10-Day SLA)"
              checked={followUpEnabled}
              onChange={(e) => setFollowUpEnabled(e.target.checked)}
              className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
            />
            <div className="space-y-0.5">
              <div className="font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>Auto Daily Follow-Up (10-Day SLA): {followUpEnabled ? 'ON' : 'OFF'}</span>
              </div>
              <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 leading-relaxed">
                Starts a <strong>10-calendar-day pickup countdown</strong> (Asia/Manila). Sends daily pickup reminder emails, stops immediately when Picked Up / Closed, and marks overdue items <strong>Scrapped / Disposed</strong> after Day 10 (notifying internal employees only).
              </p>
            </div>
          </label>

          {/* Full 4-Step & 10-Day Timeline */}
          <FollowUpTimelineCard
            report={report}
            catalogProducts={catalogProducts}
            directory={directoryList}
            workflow={wfPreview}
            compact={true}
          />

          {wfPreview.isExpiredAfter10Days && !wfPreview.isClosed && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 flex items-start gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>
                Overdue ({wfPreview.calendarDay} calendar days elapsed). Running Follow-Up Check will auto-dispose this RMA and notify internal employees only.
              </span>
            </div>
          )}

          {feedback && (
            <div className={`p-3 rounded-2xl border font-bold flex items-center gap-2 ${feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
              }`}>
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{feedback.message}</span>
            </div>
          )}
        </div>

        <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!wfPreview.isClosed && (
              <button
                type="button"
                onClick={handleCloseCase}
                disabled={isClosing || isSaving}
                className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isClosing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>✓ Case Close</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isClosing}
              className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Supplier &amp; Email</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
