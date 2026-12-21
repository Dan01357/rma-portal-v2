import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Building2,
  Mail,
  Smartphone,
  Send,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Save,
  FlaskConical,
  Loader2,
  ShieldCheck,
  Lock
} from 'lucide-react';
import SupplierInput from './SupplierInput';
import EmailChipInput from './EmailChipInput';
import FollowUpTimelineCard from './FollowUpTimelineCard';
import { catalogService } from '../services/catalogService';
import { notificationService } from '../services/notificationService';
import { supplierDirectoryService } from '../services/supplierDirectoryService';
import { customerDirectoryService } from '../services/customerDirectoryService';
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
import {
  normalizePhMobileNumber,
  formatPhMobileDisplay,
  buildRmaSmsTemplate
} from '../utils/smsHelpers';
import { evaluateExternalSmsFallbackPolicy } from '../utils/externalEmailPolicy';
import { getProcessedSupplierDocuments } from '../utils/supplierIntegrity';
import {
  useExternalEmailDeliveryStatus,
  getEffectiveDeliveryState
} from '../utils/emailDeliveryTransparency';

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
  const [isSupplierOverrideUnlocked, setIsSupplierOverrideUnlocked] = useState(false);
  const [showUnlockSupplierConfirm, setShowUnlockSupplierConfirm] = useState(false);
  const processedSupplierGuard = useMemo(() => getProcessedSupplierDocuments(report), [report]);
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [supplierEmailTo, setSupplierEmailTo] = useState('');
  const [supplierEmailCc, setSupplierEmailCc] = useState('');
  const [directoryList, setDirectoryList] = useState([]);
  const [customerDirList, setCustomerDirList] = useState([]);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [followUpEnabled, setFollowUpEnabled] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSendingSms, setIsSendingSms] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [showAdvancedCaseClose, setShowAdvancedCaseClose] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const userEditedEmailRef = useRef(false);

  const isSupplierStream = report?.rma_type === 'supplier_outbound';
  const isSupplierFieldLocked = Boolean(isSupplierStream && processedSupplierGuard.isProtected && !isSupplierOverrideUnlocked);
  const recordIsTest = useMemo(
    () => Boolean(isTestMode || (report && isTestRecord(report))),
    [isTestMode, report]
  );
  const { extConfig: modalExtEmailConfig } = useExternalEmailDeliveryStatus(recordIsTest);
  const modalDeliveryState = getEffectiveDeliveryState(
    modalExtEmailConfig,
    isSupplierStream ? 'supplier' : 'customer',
    isSupplierStream ? 'supplier_followup' : 'customer_pickup_dispatch'
  );

  useEffect(() => {
    if (!isOpen || !report) return;
    let active = true;
    userEditedEmailRef.current = false;
    setIsSupplierOverrideUnlocked(false);
    setShowUnlockSupplierConfirm(false);
    setShowCustomerDropdown(false);
    const modeIsTest = Boolean(isTestMode || isTestRecord(report));
    const reportIsSup = report.rma_type === 'supplier_outbound';

    if (!reportIsSup) {
      // Customer Hub: strictly backed by Customer Directory (never Supplier Directory)
      const cachedCustDir = customerDirectoryService.getCachedDirectory({ isTestMode: modeIsTest });
      setCustomerDirList(Array.isArray(cachedCustDir) ? cachedCustDir : []);
      const meta = report.ai_document_metadata || {};
      const custPu = meta.customer_pickup || {};
      const pu = meta.supplier_pickup || {};
      const initName = String(
        custPu.destination_name ||
        pu.customer_name ||
        (report.store_branch && report.store_branch !== 'Direct Return' ? report.store_branch : '') ||
        report.customer_name ||
        ''
      ).trim();
      const dirMatch = initName ? customerDirectoryService.findByCustomerName(initName, { isTestMode: modeIsTest }) : null;
      setSupplierName(initName);
      setCustomerAddress(custPu.destination_address || pu.customer_address || dirMatch?.pickup_address || '');
      const rawPhone = String(custPu.destination_contact_phone || pu.contact_phone || dirMatch?.contact_phone || '').trim();
      setCustomerPhone(rawPhone.includes('@') ? '' : rawPhone);
      setSupplierEmailTo(pu.customer_email_to || custPu.customer_email_to || custPu.destination_contact_email || dirMatch?.email_to || '');
      setSupplierEmailCc(pu.customer_email_cc || custPu.customer_email_cc || dirMatch?.email_cc || '');
      setFeedback(null);

      customerDirectoryService.loadDirectory({ isTestMode: modeIsTest }).then((loaded) => {
        if (!active) return;
        if (Array.isArray(loaded)) setCustomerDirList(loaded);
        if (initName && !userEditedEmailRef.current) {
          const freshMatch = customerDirectoryService.findByCustomerName(initName, { isTestMode: modeIsTest });
          if (freshMatch) {
            setSupplierEmailTo((prev) => prev.trim() ? prev : (freshMatch.email_to || ''));
            setSupplierEmailCc((prev) => prev.trim() ? prev : (freshMatch.email_cc || ''));
            setCustomerAddress((prev) => prev.trim() ? prev : (freshMatch.pickup_address || ''));
            setCustomerPhone((prev) => prev.trim() ? prev : (freshMatch.contact_phone || ''));
          }
        }
      }).catch(() => { });

      return () => {
        active = false;
      };
    }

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
    setCustomerPhone(
      report?.ai_document_metadata?.follow_up?.supplier_contact_phone ||
      report?.ai_document_metadata?.supplier_pickup?.contact_phone ||
      dirMatch?.contact_phone ||
      ''
    );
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
          setCustomerPhone((prev) => prev.trim() ? prev : (freshMatch.contact_phone || ''));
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

  const filteredCustomerOptions = useMemo(() => {
    if (isSupplierStream) return [];
    const q = supplierName.trim().toLowerCase();
    const list = Array.isArray(customerDirList) ? customerDirList : [];
    if (!q) return list.slice(0, 8);
    return list.filter((c) =>
      String(c.customer_name || '').toLowerCase().includes(q) ||
      String(c.pickup_address || '').toLowerCase().includes(q) ||
      String(c.contact_phone || '').toLowerCase().includes(q) ||
      String(c.email_to || '').toLowerCase().includes(q)
    ).slice(0, 8);
  }, [isSupplierStream, customerDirList, supplierName]);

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
        setCustomerPhone(dirMatch.contact_phone || '');
      }
    } else if (prevKey !== nextKey && !userEditedEmailRef.current) {
      setSupplierEmailTo('');
      setSupplierEmailCc('');
      setCustomerPhone('');
    }
  };

  const handleSelectCustomerDirectoryEntry = (entry) => {
    if (!entry) return;
    setSupplierName(entry.customer_name || '');
    setCustomerAddress(entry.pickup_address || '');
    setCustomerPhone(entry.contact_phone || '');
    setSupplierEmailTo(entry.email_to || '');
    setSupplierEmailCc(entry.email_cc || '');
    userEditedEmailRef.current = false;
    setShowCustomerDropdown(false);
  };

  const handleCustomerNameChange = (nextVal) => {
    const prevKey = normalizeSupplierGroupKey(supplierName);
    const nextKey = normalizeSupplierGroupKey(nextVal);
    setSupplierName(nextVal);
    setShowCustomerDropdown(true);
    const custMatch = customerDirectoryService.findByCustomerName(nextVal, { isTestMode: recordIsTest });
    if (custMatch) {
      if (!userEditedEmailRef.current || prevKey !== nextKey) {
        setCustomerAddress(custMatch.pickup_address || '');
        setCustomerPhone(custMatch.contact_phone || '');
        setSupplierEmailTo(custMatch.email_to || '');
        setSupplierEmailCc(custMatch.email_cc || '');
      }
    } else if (prevKey !== nextKey && !userEditedEmailRef.current) {
      setCustomerAddress('');
      setCustomerPhone('');
      setSupplierEmailTo('');
      setSupplierEmailCc('');
    }
  };

  const handleSave = async () => {
    const cleanParty = supplierName.trim();
    if (!cleanParty) {
      setFeedback({
        type: 'error',
        message: isSupplierStream
          ? 'Please enter a valid Supplier / Vendor Name.'
          : 'Please enter a valid Customer / Store Branch Name.'
      });
      return null;
    }
    const rawPhone = String(customerPhone || '').trim();
    const normalizedPhone = rawPhone ? normalizePhMobileNumber(rawPhone) : '';
    if (rawPhone && !normalizedPhone) {
      setFeedback({
        type: 'error',
        message: 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX), or leave Mobile # blank.'
      });
      return null;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      if (!isSupplierStream) {
        const saved = await catalogService.saveCustomerContactDetails(report, {
          customer_name: cleanParty,
          customer_address: customerAddress.trim(),
          contact_phone: normalizedPhone,
          customer_email_to: supplierEmailTo.trim(),
          customer_email_cc: supplierEmailCc.trim(),
          actorName
        });
        await customerDirectoryService.upsertFromSubmission(
          {
            customer_name: cleanParty,
            pickup_address: customerAddress.trim(),
            contact_phone: normalizedPhone,
            email_to: supplierEmailTo.trim(),
            email_cc: supplierEmailCc.trim()
          },
          { isTestMode: recordIsTest }
        ).catch(() => { });
        setFeedback({
          type: 'success',
          message: supplierEmailTo.trim()
            ? `Saved customer "${cleanParty}" (${supplierEmailTo.trim()}) and synced to Customer Directory.`
            : normalizedPhone
              ? `Saved customer "${cleanParty}" (SMS: ${formatPhMobileDisplay(normalizedPhone)}) and synced to Customer Directory.`
              : `Saved customer "${cleanParty}" to this return and Customer Directory.`
        });
        onShowToast?.(`Updated customer & contact details for ${report.rma_number}`, 'success');
        onUpdated?.(saved);
        return saved;
      }

      const saved = await catalogService.saveSupplierAndFollowUpSettings(report, {
        supplier_name: cleanParty,
        supplier_email_to: supplierEmailTo.trim(),
        supplier_email_cc: supplierEmailCc.trim(),
        supplier_contact_phone: normalizedPhone,
        followUpEnabled,
        actorName
      });
      if (supplierEmailTo.trim() || supplierEmailCc.trim() || normalizedPhone) {
        await supplierDirectoryService.upsertFromSubmission(
          {
            supplier_name: cleanParty,
            supplier_email_to: supplierEmailTo.trim(),
            supplier_email_cc: supplierEmailCc.trim(),
            contact_phone: normalizedPhone
          },
          { isTestMode: recordIsTest }
        ).catch(() => { });
      }
      setFeedback({
        type: 'success',
        message: supplierEmailTo.trim()
          ? `Saved supplier "${cleanParty}" (${supplierEmailTo.trim()})${followUpEnabled ? ' — follow-up emails will route to supplier + internal team.' : ''}`
          : normalizedPhone
            ? `Saved supplier "${cleanParty}" (SMS: ${formatPhMobileDisplay(normalizedPhone)} — no email set).`
            : `Saved supplier "${cleanParty}" (no supplier email yet — internal reminder follow-ups active).`
      });
      if (isSupplierStream && followUpEnabled && !recordIsTest) {
        notificationService.requestDailyFollowUpCatchUp({ isTestMode: false }).catch(() => {});
      }
      onShowToast?.(`Updated supplier & email details for ${report.rma_number}`, 'success');
      onUpdated?.(saved);
      return saved;
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || (isSupplierStream ? 'Failed to save supplier & email details.' : 'Failed to save customer & email details.')
      });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const normalizedPhone = normalizePhMobileNumber(customerPhone);
  const manualSmsPartyType = isSupplierStream ? 'supplier' : 'customer';
  const manualSmsEmailType = isSupplierStream ? 'supplier_followup' : 'customer_pickup_dispatch';
  const manualSmsExternalEmails = [
    ...supplierEmailTo.split(/[,;\s]+/),
    ...supplierEmailCc.split(/[,;\s]+/)
  ].map((e) => e.trim()).filter((e) => e.includes('@'));
  const manualSmsPolicy = evaluateExternalSmsFallbackPolicy({
    partyType: manualSmsPartyType,
    partyName: supplierName.trim() || (isSupplierStream ? report?.supplier_name : report?.store_branch) || '',
    emailType: manualSmsEmailType,
    externalEmails: manualSmsExternalEmails,
    phoneNumber: normalizedPhone,
    globalConfig: notificationService.getExternalEmailConfig(recordIsTest),
    supplierDirectory: notificationService._readCachedSupplierDirectory(recordIsTest),
    customerDirectory: notificationService._readCachedCustomerDirectory(recordIsTest)
  });

  const smsPreviewText = normalizedPhone
    ? buildRmaSmsTemplate(
        isSupplierStream ? 'supplier_followup' : 'status_update',
        {
          rmaNumber: report.rma_number,
          qtySummary: `${report.quantity || 1} ${report.unit_name || 'pc'}`,
          statusLabel: String(report.status || 'Open').replace(/_/g, ' '),
          actionNote: 'Please coordinate with Pingcon RMA team.'
        },
        { isTestMode: recordIsTest }
      )
    : '';

  const handleSendSmsUpdate = async () => {
    if (!normalizedPhone) {
      setFeedback({
        type: 'error',
        message: 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX) to send SMS.'
      });
      return;
    }
    if (!manualSmsPolicy.allowed) {
      setFeedback({
        type: 'error',
        message: manualSmsPolicy.reason || 'External SMS fallback is blocked by delivery policy.'
      });
      return;
    }
    setIsSendingSms(true);
    setFeedback(null);
    try {
      const cleanParty = supplierName.trim();
      if (cleanParty) {
        if (isSupplierStream) {
          supplierDirectoryService.upsertFromSubmission(
            {
              supplier_name: cleanParty,
              supplier_email_to: supplierEmailTo.trim(),
              supplier_email_cc: supplierEmailCc.trim(),
              contact_phone: normalizedPhone
            },
            { isTestMode: recordIsTest }
          ).catch(() => { });
        } else {
          customerDirectoryService.upsertFromSubmission(
            {
              customer_name: cleanParty,
              pickup_address: customerAddress.trim(),
              contact_phone: normalizedPhone,
              email_to: supplierEmailTo.trim(),
              email_cc: supplierEmailCc.trim()
            },
            { isTestMode: recordIsTest }
          ).catch(() => { });
        }
      }
      const res = await notificationService.sendSmsNotification({
        to: normalizedPhone,
        message: smsPreviewText,
        rmaNumber: report.rma_number,
        isTestMode: recordIsTest,
        partyType: manualSmsPartyType,
        partyName: cleanParty || (isSupplierStream ? report?.supplier_name : report?.store_branch) || '',
        emailType: manualSmsEmailType,
        externalEmails: manualSmsExternalEmails
      });
      if (!res?.skipped) {
        await catalogService.appendSmsAuditEntry(report, res, actorName);
      }
      if (res?.skipped) {
        setFeedback({
          type: 'error',
          message: res.reason || 'SMS skipped by External Delivery Controls (0 credits).'
        });
      } else if (res?.dryRun) {
        setFeedback({
          type: 'success',
          message: `Test Mode Dry-Run (0 credits): ${res.reason || 'Sandbox phone is blank.'}`
        });
      } else if (res?.success) {
        setFeedback({
          type: 'success',
          message: `SMS sent to ${formatPhMobileDisplay(res.sentTo || normalizedPhone)} (1 credit, Sender: ${res.senderName || 'Pingcon'}).`
        });
        onShowToast?.(`SMS sent for ${report.rma_number}`, 'success');
      } else {
        setFeedback({
          type: 'error',
          message: res?.error || 'Failed sending SMS update.'
        });
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed sending SMS update.' });
    } finally {
      setIsSendingSms(false);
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
              <span>{isSupplierStream ? 'Set Supplier & Email Details' : 'Edit Customer & Email Details'}</span>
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
          {/* Single-Item Party & Email Form (Supplier Directory vs. Customer Directory) */}
          {isSupplierStream ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Supplier / Vendor Name *
                  </label>
                  {isSupplierFieldLocked && !showUnlockSupplierConfirm && (
                    <button
                      type="button"
                      data-testid="followup-unlock-supplier-btn"
                      onClick={() => setShowUnlockSupplierConfirm(true)}
                      className="text-[10px] font-bold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                    >
                      Unlock to Edit Supplier
                    </button>
                  )}
                </div>
                {processedSupplierGuard.isProtected && (
                  <div className="text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-lg px-2 py-1 flex items-center gap-1">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{isSupplierOverrideUnlocked ? `Unlocked (${processedSupplierGuard.summaryLabel})` : `Locked — ${processedSupplierGuard.summaryLabel}`}</span>
                  </div>
                )}
                {isSupplierFieldLocked && showUnlockSupplierConfirm && (
                  <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-700 space-y-1.5">
                    <p className="text-[10px] font-semibold text-red-800 dark:text-red-200 leading-snug">
                      This RMA already has a processed document ({processedSupplierGuard.summaryLabel}). Changing the supplier can mismatch already-issued PDFs and Supplier Reports.
                    </p>
                    <div className="flex items-center gap-2 justify-end">
                      <button type="button" onClick={() => setShowUnlockSupplierConfirm(false)} className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[10px] font-bold">Cancel</button>
                      <button type="button" onClick={() => { setIsSupplierOverrideUnlocked(true); setShowUnlockSupplierConfirm(false); }} className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">Yes, Unlock</button>
                    </div>
                  </div>
                )}
                {isSupplierFieldLocked ? (
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={supplierName}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-500 cursor-not-allowed"
                  />
                ) : (
                  <SupplierInput
                    id="followup-modal-supplier-input"
                    name="followUpSupplierName"
                    value={supplierName}
                    onChange={handleSupplierNameChange}
                    isTestMode={recordIsTest}
                    placeholder="Search or type vendor / manufacturer (e.g. Mondelez, URC)..."
                    className="w-full"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                  Mobile # for SMS (Optional)
                </label>
                <input
                  type="tel"
                  data-testid="followup-supplier-phone-input"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="09171234567 or +639171234567"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative">
                <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                  Customer / Store Branch Name *
                </label>
                <input
                  id="followup-modal-customer-input"
                  data-testid="followup-customer-name-input"
                  type="text"
                  value={supplierName}
                  onFocus={() => setShowCustomerDropdown(true)}
                  onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 180)}
                  onChange={(e) => handleCustomerNameChange(e.target.value)}
                  placeholder="Search Customer Directory or type customer / store branch..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
                {showCustomerDropdown && filteredCustomerOptions.length > 0 && (
                  <div className="absolute z-30 mt-1 w-full max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCustomerOptions.map((c) => (
                      <button
                        key={c.id || c.customer_name}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectCustomerDirectoryEntry(c);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer"
                      >
                        <div className="font-bold text-slate-900 dark:text-white">{c.customer_name}</div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          {[
                            c.pickup_address,
                            c.email_to,
                            c.contact_phone && !String(c.contact_phone).includes('@')
                              ? `SMS: ${formatPhMobileDisplay(c.contact_phone)}`
                              : ''
                          ].filter(Boolean).join(' • ') || 'Customer Directory'}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1">
                    Customer Address / Branch (Optional)
                  </label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Store / warehouse pickup address"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1">
                    Mobile # for SMS (Optional)
                  </label>
                  <input
                    type="tel"
                    data-testid="followup-customer-phone-input"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="09171234567 or +639171234567"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <EmailChipInput
              label={isSupplierStream ? 'Supplier Email (To)' : 'Customer Email (To)'}
              value={supplierEmailTo}
              onChange={(nextVal) => {
                userEditedEmailRef.current = true;
                setSupplierEmailTo(nextVal);
              }}
              placeholder={isSupplierStream ? 'claims@supplier.com' : 'contact@customer.com'}
              emptyText="No main recipient added yet."
              accent="indigo"
              testId={isSupplierStream ? 'followup-supplier-email-to' : 'followup-customer-email-to'}
            />
            <EmailChipInput
              label={isSupplierStream ? 'Supplier Email (CC) (Optional)' : 'Customer Email (CC) (Optional)'}
              value={supplierEmailCc}
              onChange={(nextVal) => {
                userEditedEmailRef.current = true;
                setSupplierEmailCc(nextVal);
              }}
              placeholder={isSupplierStream ? 'coordinator@supplier.com' : 'branch@customer.com'}
              emptyText="No CC recipients."
              accent="slate"
              testId={isSupplierStream ? 'followup-supplier-email-cc' : 'followup-customer-email-cc'}
            />
          </div>

          {/* Optional 1-Credit SMS Fallback Card (only shown when no Email TO/CC is set and valid PH Mobile # is entered) */}
          {!supplierEmailTo.trim() && !supplierEmailCc.trim() && normalizedPhone && (
            <div
              data-testid="followup-sms-fallback-card"
              className={`p-3 rounded-2xl border space-y-2 ${
                !manualSmsPolicy.allowed
                  ? 'bg-slate-50/90 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  : recordIsTest
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                    : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-[11px] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {manualSmsPolicy.allowed
                      ? `No Email Set — SMS Fallback Ready (${formatPhMobileDisplay(normalizedPhone)})`
                      : `SMS Fallback Blocked (${formatPhMobileDisplay(normalizedPhone)})`}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="followup-send-sms-btn"
                  disabled={isSendingSms || isSaving || !manualSmsPolicy.allowed}
                  onClick={handleSendSmsUpdate}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSendingSms ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{isSendingSms ? 'Sending...' : 'Send SMS Update (1 credit)'}</span>
                </button>
              </div>
              {!manualSmsPolicy.allowed && (
                <div
                  data-testid="followup-sms-blocked-reason"
                  className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300"
                >
                  Blocked by External Delivery Controls: {manualSmsPolicy.reason}
                </div>
              )}
              <div className="p-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700 font-mono text-[10.5px] text-slate-700 dark:text-slate-200 break-words">
                {smsPreviewText}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] opacity-85">
                <span>{smsPreviewText.length}/160 GSM-7 chars • 1 Standard credit • Sender: Pingcon</span>
                {recordIsTest && (
                  <span className="font-bold">
                    Test Mode: routes ONLY to Sandbox Phone (0-credit dry-run if blank).
                  </span>
                )}
              </div>
            </div>
          )}

          {isSupplierStream && !supplierEmailTo.trim() && (
            <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-900 dark:text-sky-200 flex items-start gap-2">
              <Mail className="w-4 h-4 shrink-0 text-sky-600 mt-0.5" />
              <span>
                <strong>Internal Employees Only (Supplier Email Pending):</strong> The Step 2 pickup window notice will still send to your internal team until a Supplier Email (To) is added here or via <code>.xlsx</code> reply.
              </span>
            </div>
          )}

          {supplierEmailTo.trim() && !modalDeliveryState.effectiveExternalOn && (
            <div
              data-testid="followup-modal-internal-only-banner"
              className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-[11px] text-amber-950 dark:text-amber-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                <strong>Internal Team Only ({modalDeliveryState.reason}):</strong> Saving this email updates the directory, but automated {isSupplierStream ? 'Step 2' : 'Customer Dispatch'} notices will only deliver to internal staff until enabled in <strong>System Settings → Email &amp; Recipients</strong>.
              </span>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isSupplierStream
              ? 'Saved values automatically populate future follow-ups alongside your saved internal recipients, and sync to the Supplier Emails Directory.'
              : 'Saved values automatically populate Customer Hub emails and printable Credit Memo / Replacement forms, and sync to the Customer Directory.'}
          </p>

          {/* 10-Calendar-Day SLA Toggle & 4-Step Timeline (Supplier RTV ONLY — never Customer Hub) */}
          {isSupplierStream && (
            <>
              <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="10-Day Pickup Window & Auto-Dispose SLA"
                  checked={followUpEnabled}
                  onChange={(e) => setFollowUpEnabled(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                />
                <div className="space-y-0.5">
                  <div className="font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>10-Day Pickup Window &amp; Auto-Dispose SLA: {followUpEnabled ? 'ON' : 'OFF'}</span>
                  </div>
                  <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 leading-relaxed">
                    Starts a <strong>10-calendar-day pickup countdown</strong> (Asia/Manila). Sends the Step 2 pickup window notice <strong>once</strong> at Day 1 (not repeated daily), stops immediately when Picked Up / Closed, and marks overdue items <strong>Scrapped / Disposed</strong> after Day 10.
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
            </>
          )}

          {!wfPreview.isClosed && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 overflow-hidden">
              <button
                type="button"
                aria-expanded={showAdvancedCaseClose}
                onClick={() => setShowAdvancedCaseClose((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 cursor-pointer"
              >
                <span>Advanced / Manual Case Close</span>
                <span className="text-[10px] font-black uppercase text-slate-500">
                  {showAdvancedCaseClose ? 'Hide' : 'Show'}
                </span>
              </button>
              {showAdvancedCaseClose && (
                <div className="px-3 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 flex-1 min-w-[200px]">
                    Immediately marks this RMA closed and halts any remaining 10-day pickup SLA countdown.
                  </p>
                  <button
                    type="button"
                    onClick={handleCloseCase}
                    disabled={isClosing || isSaving}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {isClosing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>Case Close</span>
                  </button>
                </div>
              )}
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

        <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || isClosing}
            className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{isSupplierStream ? 'Save Supplier & Email' : 'Save Customer & Email'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
