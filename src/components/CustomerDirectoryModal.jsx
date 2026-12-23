import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Building2,
  MapPin,
  Mail,
  Smartphone,
  Plus,
  Search,
  Edit3,
  Trash2,
  User,
  Save,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldAlert,
  GitMerge
} from 'lucide-react';
import {
  customerDirectoryService,
  CUSTOMER_DIRECTORY_EVENT
} from '../services/customerDirectoryService';
import ConfirmActionModal from './ConfirmActionModal';
import EntityMergeModal from './EntityMergeModal';
import {
  normalizePhMobileNumber,
  formatPhMobileDisplay
} from '../utils/smsHelpers';
import {
  getExternalEmailConfigStorageKey,
  parseExternalEmailConfig
} from '../utils/externalEmailPolicy';
import { SETTINGS_SYNC_EVENT } from '../services/notificationService';
import { authService } from '../services/authService';
import { formatDateTimeYmdHm } from '../utils/rmaHelpers';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import EmailChipInput from './EmailChipInput';

const EMPTY_FORM = {
  id: '',
  customer_name: '',
  pickup_address: '',
  contact_person: '',
  contact_phone: '',
  email_to: '',
  email_cc: '',
  notes: '',
  email_enabled: true
};

/**
 * Persistent Customer Directory Modal / Embedded Page (Supabase rma_settings -> customer_directory_store).
 * Stores customer/store names, pickup addresses, optional site contacts, and To/CC email recipients
 * with full Live vs. Test Mode storage isolation.
 */
export default function CustomerDirectoryModal({
  isOpen,
  onClose,
  onShowToast = null,
  isEmbeddedPage = false,
  isTestMode = false,
  currentUser = null,
  reports = [],
  creditMemos = [],
  onDataMerged = null
}) {
  const isDesktopMd = useIsDesktopMd();
  const effectiveUser = currentUser || authService.getCurrentUser();
  const isAdminOrSuperAdmin =
    effectiveUser?.role === 'super_admin' || effectiveUser?.role === 'admin';
  const canEditDirectory = isAdminOrSuperAdmin;
  const canDeleteDirectory = isAdminOrSuperAdmin;

  const [scopeIsTest, setScopeIsTest] = useState(() => Boolean(isTestMode));
  useEffect(() => {
    setScopeIsTest(Boolean(isTestMode));
  }, [isTestMode]);
  const modeIsTest = isEmbeddedPage ? scopeIsTest : Boolean(isTestMode);
  const modeIsTestRef = useRef(modeIsTest);
  modeIsTestRef.current = modeIsTest;

  const [contacts, setContacts] = useState(() =>
    customerDirectoryService.getCachedDirectory({ isTestMode: modeIsTest })
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncingBackfill, setIsSyncingBackfill] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [togglingEmailId, setTogglingEmailId] = useState(null);
  const [globalCustomerEmailsEnabled, setGlobalCustomerEmailsEnabled] = useState(() => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem(getExternalEmailConfigStorageKey(modeIsTest)) : null;
      return parseExternalEmailConfig(raw).customerExternalEmailsEnabled;
    } catch {
      return false;
    }
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [feedback, setFeedback] = useState(null);
  const [selectedForMerge, setSelectedForMerge] = useState([]);
  const [showMergeModal, setShowMergeModal] = useState(false);

  useEffect(() => {
    const syncHandler = (e) => {
      const detail = e?.detail;
      if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        if (Boolean(detail.isTestMode) !== modeIsTest) return;
        if (Array.isArray(detail.list)) {
          setContacts(detail.list);
          return;
        }
      } else if (Array.isArray(detail)) {
        setContacts(detail);
        return;
      }
      setContacts(customerDirectoryService.getCachedDirectory({ isTestMode: modeIsTest }));
    };
    window.addEventListener(CUSTOMER_DIRECTORY_EVENT, syncHandler);
    return () => window.removeEventListener(CUSTOMER_DIRECTORY_EVENT, syncHandler);
  }, [modeIsTest]);

  useEffect(() => {
    const syncGlobalExt = () => {
      try {
        const raw = typeof window !== 'undefined' ? localStorage.getItem(getExternalEmailConfigStorageKey(modeIsTest)) : null;
        setGlobalCustomerEmailsEnabled(parseExternalEmailConfig(raw).customerExternalEmailsEnabled);
      } catch {
        setGlobalCustomerEmailsEnabled(false);
      }
    };
    syncGlobalExt();
    window.addEventListener(SETTINGS_SYNC_EVENT, syncGlobalExt);
    window.addEventListener('storage', syncGlobalExt);
    return () => {
      window.removeEventListener(SETTINGS_SYNC_EVENT, syncGlobalExt);
      window.removeEventListener('storage', syncGlobalExt);
    };
  }, [modeIsTest]);

  useEffect(() => {
    if (!isOpen && !isEmbeddedPage) return;
    let active = true;
    setFeedback(null);
    setShowForm(false);
    setForm(EMPTY_FORM);
    setSelectedForMerge([]);
    setShowMergeModal(false);
    setContacts(customerDirectoryService.getCachedDirectory({ isTestMode: modeIsTest }));
    setIsLoading(true);
    customerDirectoryService
      .loadDirectory({ isTestMode: modeIsTest })
      .then((list) => {
        if (active && Array.isArray(list)) {
          setContacts(list);
        }
        return customerDirectoryService.backfillFromReports({ isTestMode: modeIsTest });
      })
      .then((res) => {
        if (active && res && (res.added > 0 || res.updated > 0) && Array.isArray(res.directory)) {
          setContacts(res.directory);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isEmbeddedPage, modeIsTest]);

  const filteredContacts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => {
      return (
        String(c.customer_name || '').toLowerCase().includes(q) ||
        String(c.pickup_address || '').toLowerCase().includes(q) ||
        String(c.contact_person || '').toLowerCase().includes(q) ||
        String(c.contact_email || '').toLowerCase().includes(q) ||
        String(c.contact_phone || '').toLowerCase().includes(q) ||
        String(c.email_to || '').toLowerCase().includes(q) ||
        String(c.email_cc || '').toLowerCase().includes(q) ||
        String(c.notes || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, searchTerm]);

  const handleManualSyncFromReports = async () => {
    setIsSyncingBackfill(true);
    setFeedback(null);
    try {
      const res = await customerDirectoryService.backfillFromReports({ isTestMode: modeIsTest });
      if (Array.isArray(res?.directory)) {
        setContacts(res.directory);
      }
      const msg =
        (res?.added || 0) + (res?.updated || 0) > 0
          ? `Synced ${res.added} new and ${res.updated} updated customer(s) from ${modeIsTest ? 'Test' : 'Live'} RMAs.`
          : `All ${modeIsTest ? 'Test' : 'Live'} Customer RMA contacts are already up to date.`;
      setFeedback({ type: 'success', message: msg });
      onShowToast?.(msg, 'success');
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed syncing customers from RMAs.' });
    } finally {
      setIsSyncingBackfill(false);
    }
  };

  if (!isAdminOrSuperAdmin) return null;
  if (!isOpen && !isEmbeddedPage) return null;

  const handleStartAdd = () => {
    if (!canEditDirectory) return;
    setForm(EMPTY_FORM);
    setFeedback(null);
    setShowForm(true);
  };

  const handleStartEdit = (contact) => {
    if (!canEditDirectory) return;
    const rawPhone = String(contact.contact_phone || '').trim();
    const legacyEmailFromPhone = rawPhone.includes('@') ? rawPhone : '';
    const legacyContactEmail = String(contact.contact_email || '').trim();
    const mergedEmailTo = String(contact.email_to || '').trim() || legacyContactEmail || legacyEmailFromPhone;
    setForm({
      id: contact.id || '',
      customer_name: contact.customer_name || '',
      pickup_address: contact.pickup_address || '',
      contact_person: contact.contact_person || '',
      contact_phone: rawPhone.includes('@') ? '' : rawPhone,
      email_to: mergedEmailTo,
      email_cc: contact.email_cc || '',
      notes: contact.notes || '',
      email_enabled: contact.email_enabled !== false
    });
    setFeedback(null);
    setShowForm(true);
  };

  const handleSaveForm = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!canEditDirectory) {
      setFeedback({ type: 'error', message: 'Read-only access cannot modify customer contacts.' });
      return;
    }
    const cleanName = form.customer_name.trim();
    if (!cleanName) {
      setFeedback({ type: 'error', message: 'Customer / Company / Store Name is required.' });
      return;
    }
    const rawPhone = String(form.contact_phone || '').trim();
    const normalizedPhone = rawPhone ? normalizePhMobileNumber(rawPhone) : '';
    if (rawPhone && !normalizedPhone) {
      setFeedback({
        type: 'error',
        message: 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX), or leave Mobile # blank.'
      });
      return;
    }
    if (!form.pickup_address.trim() && !normalizedPhone && !form.email_to.trim() && !form.email_cc.trim()) {
      setFeedback({
        type: 'error',
        message: 'Enter a Customer Pickup Address, Customer Email, or Mobile # for SMS.'
      });
      return;
    }
    const saveModeIsTest = modeIsTest;
    setIsSaving(true);
    setFeedback(null);
    try {
      const { saved, directory } = await customerDirectoryService.upsertContact(
        {
          ...form,
          contact_email: '',
          contact_phone: normalizedPhone
        },
        {
          explicitEdit: true,
          isTestMode: saveModeIsTest
        }
      );
      if (modeIsTestRef.current === saveModeIsTest) {
        setContacts(directory);
        setShowForm(false);
        setForm(EMPTY_FORM);
        const msg = `Saved "${saved.customer_name}" to ${saveModeIsTest ? 'Sandbox' : 'Live'} Customer Directory.`;
        setFeedback({ type: 'success', message: msg });
        onShowToast?.(msg, 'success');
      }
    } catch (err) {
      if (modeIsTestRef.current === saveModeIsTest) {
        setFeedback({ type: 'error', message: err?.message || 'Failed saving customer contact.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const [pendingDeleteContact, setPendingDeleteContact] = useState(null);

  const handleDelete = (contact) => {
    if (!canDeleteDirectory) {
      setFeedback({ type: 'error', message: 'Only Admin or Super Admin can delete customer contacts.' });
      return;
    }
    setPendingDeleteContact(contact);
  };

  const executeDeleteContact = async () => {
    const contact = pendingDeleteContact;
    if (!contact) return;
    setDeletingId(contact.id || contact.customer_name);
    setFeedback(null);
    try {
      const updatedList = await customerDirectoryService.deleteContact(
        contact.id || contact.customer_name,
        { isTestMode: modeIsTest }
      );
      setContacts(updatedList);
      setPendingDeleteContact(null);
      const msg = `Removed "${contact.customer_name}" from Customer Directory.`;
      setFeedback({ type: 'success', message: msg });
      onShowToast?.(msg, 'success');
    } catch (err) {
      setPendingDeleteContact(null);
      setFeedback({ type: 'error', message: err?.message || 'Failed deleting customer contact.' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleContactEmail = async (contact) => {
    if (!canEditDirectory) return;
    const keyId = contact.id || contact.customer_name;
    const nextEnabled = contact.email_enabled === false;
    setTogglingEmailId(keyId);
    setFeedback(null);
    try {
      const updatedList = await customerDirectoryService.setEmailEnabled(keyId, nextEnabled, {
        isTestMode: modeIsTest
      });
      setContacts(updatedList);
      const msg = nextEnabled
        ? `Enabled external emails for "${contact.customer_name}".`
        : `Suppressed external emails for "${contact.customer_name}" (internal recipients will still receive emails with intended-recipient notice).`;
      setFeedback({ type: 'success', message: msg });
      onShowToast?.(msg, 'success');
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed updating customer email toggle.' });
    } finally {
      setTogglingEmailId(null);
    }
  };

  return (
    <div
      data-testid="customer-directory-page"
      className={
        isEmbeddedPage
          ? 'w-full'
          : 'fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in'
      }
      onClick={isEmbeddedPage ? undefined : onClose}
    >
      <div
        className={
          isEmbeddedPage
            ? 'w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm flex flex-col overflow-hidden'
            : 'w-full max-w-5xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden'
        }
        onClick={isEmbeddedPage ? undefined : (e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={
            isEmbeddedPage
              ? 'px-5 py-4 bg-white dark:bg-slate-900 text-slate-900 dark:text-white flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 shrink-0'
              : 'px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 border-b border-slate-800 shrink-0'
          }
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`p-2 rounded-xl border shrink-0 ${
                isEmbeddedPage
                  ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800'
                  : 'bg-sky-500/20 border-sky-400/40'
              }`}
            >
              <Building2
                className={`w-5 h-5 ${
                  isEmbeddedPage ? 'text-sky-600 dark:text-sky-400' : 'text-sky-300'
                }`}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black tracking-tight truncate">
                  Customer Directory
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    modeIsTest
                      ? 'bg-amber-200 dark:bg-amber-950 text-amber-900 dark:text-amber-300 border border-amber-400'
                      : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300'
                  }`}
                >
                  {modeIsTest ? 'Sandbox Isolated' : 'Live Production'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white text-[10px] font-black font-mono">
                  {contacts.length} Saved Customer{contacts.length === 1 ? '' : 's'}
                </span>
              </div>
              <p
                className={`text-[11px] leading-snug ${
                  isEmbeddedPage ? 'text-slate-500 dark:text-slate-400' : 'text-slate-300'
                }`}
              >
                Stores customer/store pickup destinations, exact addresses, site contacts, Mobile # (SMS), and To / CC emails for Dispatch &amp; Warehouse auto-fill.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isEmbeddedPage && (
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setScopeIsTest(false)}
                  data-testid="customer-dir-scope-live"
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    !scopeIsTest
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Live Mode
                </button>
                <button
                  type="button"
                  onClick={() => setScopeIsTest(true)}
                  data-testid="customer-dir-scope-test"
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    scopeIsTest
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Test Mode
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={handleManualSyncFromReports}
              disabled={isSyncingBackfill}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                isEmbeddedPage
                  ? 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  : 'bg-white/10 hover:bg-white/20 text-white border-white/20'
              }`}
              title="Import existing customer names, addresses, and emails from Customer Hub RMAs in this mode"
            >
              {isSyncingBackfill ? 'Syncing...' : 'Sync Existing RMAs'}
            </button>
            {!isEmbeddedPage && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Customer Directory"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Controls Bar */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search customer/store name, pickup address, contact person, mobile #, or email..."
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {canEditDirectory ? (
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                data-testid="customer-dir-merge-btn"
                onClick={() => setShowMergeModal(true)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border cursor-pointer shrink-0 transition-colors ${
                  selectedForMerge.length >= 2
                    ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-500 shadow-sm'
                    : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                }`}
              >
                <GitMerge className="w-4 h-4" />
                <span>
                  {selectedForMerge.length >= 2
                    ? `Merge Selected (${selectedForMerge.length})`
                    : 'Merge Duplicates'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleStartAdd}
                data-testid="customer-dir-add-btn"
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add Customer Location</span>
              </button>
            </div>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-bold shrink-0">
              Read-Only Access
            </span>
          )}
        </div>

        {/* Body */}
        <div
          className={
            isEmbeddedPage
              ? 'p-5 space-y-4 text-xs'
              : 'p-5 flex-1 overflow-y-auto space-y-4 text-xs'
          }
        >
          {!globalCustomerEmailsEnabled && (
            <div
              data-testid="customer-dir-global-off-banner"
              className="p-3 rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="text-[11px] leading-relaxed">
                <strong className="font-black">Global External Customer Emails is currently OFF</strong> in Settings ({modeIsTest ? 'Test Mode' : 'Live Mode'}). No emails are being sent to external customer addresses right now — internal recipients still receive every email with an <em>Intended External Recipients (Not Sent)</em> notice. Per-customer toggles below take effect once the global switch is enabled.
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3 rounded-2xl border font-bold flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Add / Edit Customer Form */}
          {canEditDirectory && showForm && (
            <form
              onSubmit={handleSaveForm}
              data-testid="customer-dir-form"
              className="p-4 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border-2 border-sky-300 dark:border-sky-700 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-sky-950 dark:text-sky-200 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-sky-600" />
                  <span>{form.id ? 'Edit Customer Destination' : 'New Customer Destination'}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setForm(EMPTY_FORM);
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
                    Customer / Company / Store / Organization Name *
                  </label>
                  <input
                    type="text"
                    data-testid="customer-dir-name-input"
                    value={form.customer_name}
                    onChange={(e) => setForm((p) => ({ ...p, customer_name: e.target.value }))}
                    placeholder="e.g. Savemore Market — Makati Branch, Puregold Cubao"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                    required
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
                    Customer Pickup Address
                  </label>
                  <input
                    type="text"
                    data-testid="customer-dir-address-input"
                    value={form.pickup_address}
                    onChange={(e) => setForm((p) => ({ ...p, pickup_address: e.target.value }))}
                    placeholder="e.g. 123 Ayala Ave., Brgy. Bel-Air, Makati City (Receiving Dock B)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
                    Site Contact Person (Optional)
                  </label>
                  <input
                    type="text"
                    data-testid="customer-dir-contact-person-input"
                    value={form.contact_person}
                    onChange={(e) => setForm((p) => ({ ...p, contact_person: e.target.value }))}
                    placeholder="e.g. Maria Santos (Receiving Supervisor)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
                    Mobile # for SMS (Optional)
                  </label>
                  <input
                    type="tel"
                    data-testid="customer-dir-contact-phone-input"
                    value={form.contact_phone}
                    onChange={(e) => setForm((p) => ({ ...p, contact_phone: e.target.value }))}
                    placeholder="09171234567 or +639171234567"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                    Used for 1-credit SMS alerts only when no Customer Email is set.
                  </p>
                </div>

                <EmailChipInput
                  label="Customer Email — Main (TO)"
                  value={form.email_to}
                  onChange={(nextVal) => setForm((p) => ({ ...p, email_to: nextVal }))}
                  placeholder="store.manager@customer.com"
                  emptyText="No primary customer email added."
                  accent="blue"
                  testId="customer-dir-email-to"
                />

                <EmailChipInput
                  label="Customer Email — CC (Optional)"
                  value={form.email_cc}
                  onChange={(nextVal) => setForm((p) => ({ ...p, email_cc: nextVal }))}
                  placeholder="accounting@customer.com"
                  emptyText="No CC recipients."
                  accent="slate"
                  testId="customer-dir-email-cc"
                />

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
                    Notes / Gate &amp; Dock Instructions (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.notes}
                    onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="e.g. Gate pass required; pickup window 8:00 AM - 3:00 PM"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="customer-dir-email-enabled-toggle"
                      checked={form.email_enabled !== false}
                      onChange={(e) => setForm((p) => ({ ...p, email_enabled: e.target.checked }))}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 dark:text-white">
                        Allow External Email Delivery to this Customer
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        When unchecked, this customer&apos;s emails are excluded from SMTP To/Cc and shown inside the email body as <em>Intended External Recipients (Not Sent)</em>.
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isSaving}
                  data-testid="customer-dir-save-btn"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? 'Saving...' : 'Save to Directory'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Directory List */}
          {isLoading && contacts.length === 0 ? (
            <div className="py-12 text-center text-slate-500 flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-sky-500" />
              <span className="font-bold">Loading customer directory...</span>
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-500 space-y-2">
              <Building2 className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <div className="font-bold text-slate-700 dark:text-slate-300">
                {searchTerm
                  ? `No customers matching "${searchTerm}"`
                  : 'No customer locations saved yet.'}
              </div>
              <p className="text-[11px]">
                Add customer/store destinations above, or quick-save one directly from the Dispatch Pickup Team modal.
              </p>
            </div>
          ) : isDesktopMd ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800 text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    {canEditDirectory && <th className="py-2.5 pl-3 pr-1 w-8" aria-label="Select for merge" />}
                    <th className="py-2.5 px-3 min-w-[170px]">Customer / Store &amp; Contact</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Pickup Address / Destination</th>
                    <th className="py-2.5 px-3 min-w-[170px]">Main Email(s) (TO)</th>
                    <th className="py-2.5 px-3 min-w-[140px]">CC Email(s)</th>
                    <th className="py-2.5 px-3 min-w-[135px] whitespace-nowrap">Mobile # (SMS)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">External Email</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Last Updated</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredContacts.map((c) => {
                    const isMergeChecked = selectedForMerge.includes(c.customer_name);
                    return (
                    <tr
                      key={c.id || c.customer_name}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${isMergeChecked ? 'bg-sky-50/50 dark:bg-sky-950/25' : ''}`}
                    >
                      {canEditDirectory && (
                        <td className="py-2.5 pl-3 pr-1 align-top">
                          <input
                            type="checkbox"
                            data-testid={`customer-dir-select-${c.customer_name}`}
                            checked={isMergeChecked}
                            onChange={() =>
                              setSelectedForMerge((prev) =>
                                prev.includes(c.customer_name)
                                  ? prev.filter((n) => n !== c.customer_name)
                                  : [...prev, c.customer_name]
                              )
                            }
                            aria-label={`Select ${c.customer_name} for merge`}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-black text-slate-900 dark:text-white">
                          {c.customer_name}
                        </div>
                        {Array.isArray(c.aliases) && c.aliases.length > 0 && (
                          <div className="text-[10px] text-amber-700 dark:text-amber-300 font-semibold mt-0.5">
                            Aliases: {c.aliases.join(', ')}
                          </div>
                        )}
                        {c.contact_person && (
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <User className="w-3 h-3 shrink-0" />
                            <span>{c.contact_person}</span>
                          </div>
                        )}
                        {c.notes && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 italic mt-0.5">
                            {c.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-700 dark:text-slate-200 align-top">
                        {c.pickup_address ? (
                          <div className="flex items-start gap-1">
                            <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                            <span className="break-words">{c.pickup_address}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">No address saved</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-blue-700 dark:text-blue-300 align-top break-words">
                        {c.email_to || <span className="text-slate-400 italic">None</span>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 align-top break-words">
                        {c.email_cc || <span className="text-slate-400 italic">None</span>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] align-top whitespace-nowrap">
                        {c.contact_phone && !String(c.contact_phone).includes('@') ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-bold">
                            <Smartphone className="w-3 h-3 shrink-0" />
                            <span>{formatPhMobileDisplay(c.contact_phone)}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">None</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`customer-row-email-toggle-${c.id || c.customer_name}`}
                          disabled={!canEditDirectory || togglingEmailId === (c.id || c.customer_name)}
                          onClick={() => handleToggleContactEmail(c)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors cursor-pointer disabled:opacity-60 ${
                            c.email_enabled !== false
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-100'
                          }`}
                          title={c.email_enabled !== false ? 'Click to suppress external emails for this customer' : 'Click to allow external emails for this customer'}
                        >
                          {togglingEmailId === (c.id || c.customer_name)
                            ? 'Saving...'
                            : (c.email_enabled !== false ? 'Enabled' : 'Suppressed')}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500 align-top whitespace-nowrap">
                        {c.updated_at ? formatDateTimeYmdHm(c.updated_at) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right align-top whitespace-nowrap">
                        {canEditDirectory || canDeleteDirectory ? (
                          <div className="inline-flex items-center gap-1.5">
                            {canEditDirectory && (
                              <button
                                type="button"
                                onClick={() => handleStartEdit(c)}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-sky-100 dark:bg-slate-800 dark:hover:bg-sky-900 text-slate-700 dark:text-slate-200 cursor-pointer"
                                title={`Edit ${c.customer_name}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteDirectory && (
                              <button
                                type="button"
                                disabled={deletingId === (c.id || c.customer_name)}
                                onClick={() => handleDelete(c)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 cursor-pointer disabled:opacity-50"
                                title={`Delete ${c.customer_name}`}
                              >
                                {deletingId === (c.id || c.customer_name) ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400">Read-Only</span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredContacts.map((c) => {
                const isMergeChecked = selectedForMerge.includes(c.customer_name);
                return (
                <div
                  key={`mob-${c.id || c.customer_name}`}
                  className={`p-3.5 rounded-2xl border bg-white dark:bg-slate-900 space-y-2 ${isMergeChecked ? 'border-sky-400 dark:border-sky-600 bg-sky-50/40 dark:bg-sky-950/20' : 'border-slate-200 dark:border-slate-800'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {canEditDirectory && (
                        <input
                          type="checkbox"
                          checked={isMergeChecked}
                          onChange={() =>
                            setSelectedForMerge((prev) =>
                              prev.includes(c.customer_name)
                                ? prev.filter((n) => n !== c.customer_name)
                                : [...prev, c.customer_name]
                            )
                          }
                          aria-label={`Select ${c.customer_name} for merge`}
                          className="mt-1 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-black text-sm text-slate-900 dark:text-white break-words">
                          {c.customer_name}
                        </div>
                        {Array.isArray(c.aliases) && c.aliases.length > 0 && (
                          <div className="text-[10px] text-amber-700 dark:text-amber-300 font-semibold mt-0.5 break-words">
                            Aliases: {c.aliases.join(', ')}
                          </div>
                        )}
                      {(c.contact_person || (c.contact_phone && !String(c.contact_phone).includes('@'))) && (
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                          {c.contact_person && (
                            <span className="inline-flex items-center gap-1">
                              <User className="w-3 h-3 shrink-0" />
                              <span>{c.contact_person}</span>
                            </span>
                          )}
                          {c.contact_phone && !String(c.contact_phone).includes('@') && (
                            <span className="inline-flex items-center gap-1 font-mono text-emerald-700 dark:text-emerald-300">
                              <Smartphone className="w-3 h-3 shrink-0" />
                              <span>SMS: {formatPhMobileDisplay(c.contact_phone)}</span>
                            </span>
                          )}
                        </div>
                      )}
                      </div>
                    </div>
                    {(canEditDirectory || canDeleteDirectory) && (
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        {canEditDirectory && (
                          <button
                            type="button"
                            onClick={() => handleStartEdit(c)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-sky-100 dark:bg-slate-800 dark:hover:bg-sky-900 text-slate-700 dark:text-slate-200 cursor-pointer"
                            title={`Edit ${c.customer_name}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteDirectory && (
                          <button
                            type="button"
                            disabled={deletingId === (c.id || c.customer_name)}
                            onClick={() => handleDelete(c)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 cursor-pointer disabled:opacity-50"
                            title={`Delete ${c.customer_name}`}
                          >
                            {deletingId === (c.id || c.customer_name) ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1 text-[11px]">
                    <div className="flex items-start gap-1 text-slate-700 dark:text-slate-200">
                      <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <span className="break-words">{c.pickup_address || 'No pickup address saved'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5">
                        TO:
                      </span>
                      <span className="font-mono text-blue-700 dark:text-blue-300 break-all">
                        {c.email_to || 'None'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 mr-1.5">
                        CC:
                      </span>
                      <span className="font-mono text-slate-600 dark:text-slate-300 break-all">
                        {c.email_cc || 'None'}
                      </span>
                    </div>
                    {c.notes && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 italic">
                        {c.notes}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] font-mono text-slate-400">
                        Updated: {c.updated_at ? formatDateTimeYmdHm(c.updated_at) : '—'}
                      </span>
                      <button
                        type="button"
                        data-testid={`customer-mob-email-toggle-${c.id || c.customer_name}`}
                        disabled={!canEditDirectory || togglingEmailId === (c.id || c.customer_name)}
                        onClick={() => handleToggleContactEmail(c)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black border cursor-pointer disabled:opacity-60 ${
                          c.email_enabled !== false
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                            : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                        }`}
                      >
                        {c.email_enabled !== false ? 'Email: Enabled' : 'Email: Suppressed'}
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmActionModal
        isOpen={Boolean(pendingDeleteContact)}
        onClose={() => { if (!deletingId) setPendingDeleteContact(null); }}
        onConfirm={executeDeleteContact}
        title="Delete Customer Contact?"
        subtitle={`Removes this contact from the ${modeIsTest ? 'Sandbox' : 'Live'} Customer Directory.`}
        itemName={pendingDeleteContact?.customer_name || ''}
        itemDetails={pendingDeleteContact?.email_to || ''}
        consequenceText="Future customer dispatches and credit memos will no longer auto-fill this contact's email or mobile."
        scopeBadge={modeIsTest
          ? { label: 'SANDBOX DIRECTORY', tone: 'amber' }
          : { label: 'LIVE DIRECTORY', tone: 'emerald' }}
        tone="danger"
        icon="trash"
        confirmLabel="Delete Contact"
        loadingLabel="Deleting..."
        isLoading={Boolean(deletingId)}
      />

      <EntityMergeModal
        isOpen={showMergeModal}
        onClose={() => setShowMergeModal(false)}
        entityType="customer"
        isTestMode={modeIsTest}
        initialSelectedNames={selectedForMerge}
        directory={contacts}
        reports={reports}
        creditMemos={creditMemos}
        currentUser={effectiveUser}
        onMerged={(res) => {
          if (Array.isArray(res?.directory)) {
            setContacts(res.directory);
          }
          setSelectedForMerge([]);
          const msg = `Merged ${res?.sourceNames?.length || 2} customers into "${res?.canonicalName}" — updated ${res?.updatedRmasCount || 0} RMA${res?.updatedRmasCount === 1 ? '' : 's'} and ${res?.updatedCreditMemosCount || 0} Credit Memo${res?.updatedCreditMemosCount === 1 ? '' : 's'}.`;
          setFeedback({ type: 'success', message: msg });
          onShowToast?.(msg, 'success');
          onDataMerged?.(res);
        }}
      />
    </div>
  );
}
