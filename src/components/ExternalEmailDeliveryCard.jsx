import React, { useState, useEffect } from 'react';
import { Shield, ToggleLeft, ToggleRight, CheckCircle2, AlertCircle, BookOpen, Building2 } from 'lucide-react';
import { notificationService, SETTINGS_SYNC_EVENT } from '../services/notificationService';

/**
 * Global External Email Delivery Controls Card (Settings -> Email & Recipients).
 * Respects strict Live Production vs. Test Mode Sandbox isolation.
 * Both global toggles default to OFF (false) until explicitly enabled.
 */
export default function ExternalEmailDeliveryCard({
  isTestMode = false,
  onNavigateTab = null
}) {
  const [scopeIsTest, setScopeIsTest] = useState(() => Boolean(isTestMode));
  useEffect(() => {
    setScopeIsTest(Boolean(isTestMode));
  }, [isTestMode]);

  const [config, setConfig] = useState(() =>
    notificationService.getExternalEmailConfig(scopeIsTest)
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    setConfig(notificationService.getExternalEmailConfig(scopeIsTest));
    setFeedback(null);
  }, [scopeIsTest]);

  useEffect(() => {
    const onSync = () => {
      setConfig(notificationService.getExternalEmailConfig(scopeIsTest));
    };
    window.addEventListener(SETTINGS_SYNC_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(SETTINGS_SYNC_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, [scopeIsTest]);

  const handleToggle = async (field) => {
    const nextConfig = {
      ...config,
      [field]: !config[field]
    };
    setConfig(nextConfig);
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await notificationService.saveExternalEmailConfig(nextConfig, scopeIsTest);
      setConfig(saved);
      const label = field === 'supplierExternalEmailsEnabled'
        ? 'External Supplier Emails'
        : 'External Customer Emails';
      setFeedback({
        type: 'success',
        message: `${label} ${saved[field] ? 'ENABLED' : 'SUPPRESSED (Internal Only)'} for ${scopeIsTest ? 'Test Mode Sandbox' : 'Live Production'}.`
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed saving external email delivery setting.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="external-email-controls-card"
      className={`rounded-3xl p-4 sm:p-6 shadow-sm border space-y-4 w-full min-w-0 box-border ${
        scopeIsTest
          ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/80'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                External Email Delivery Controls
              </h2>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                scopeIsTest
                  ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700'
                  : 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-700'
              }`}>
                {scopeIsTest ? 'Test Mode Scope' : 'Live Production Scope'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Master switches controlling whether emails are actually delivered to external Supplier or Customer addresses. When OFF, internal recipients still receive every email with a banner listing the intended external addresses.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            data-testid="ext-email-scope-live"
            onClick={() => setScopeIsTest(false)}
            className={`px-3 py-1 rounded-lg text-[11px] font-black transition-colors cursor-pointer ${
              !scopeIsTest
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Live Mode
          </button>
          <button
            type="button"
            data-testid="ext-email-scope-test"
            onClick={() => setScopeIsTest(true)}
            className={`px-3 py-1 rounded-lg text-[11px] font-black transition-colors cursor-pointer ${
              scopeIsTest
                ? 'bg-amber-500 text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Test Mode
          </button>
        </div>
      </div>

      {feedback && (
        <div
          data-testid="external-email-controls-feedback"
          className={`p-3 rounded-2xl text-xs font-bold border flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Global Supplier External Emails Toggle */}
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black text-slate-900 dark:text-white">
                  Enable External Supplier Emails
                </span>
                <span
                  data-testid="status-external-supplier-emails"
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                    config.supplierExternalEmailsEnabled
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-700'
                      : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700'
                  }`}
                >
                  {config.supplierExternalEmailsEnabled ? 'Enabled' : 'Suppressed — Internal Only'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Controls Driver Pickup (Debit Claim / Replacement), Daily 10-Day Pickup Follow-Ups, Case Closed notices, Supplier Portal Invites, and the Weekly Consolidated Supplier RMA Report.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(config.supplierExternalEmailsEnabled)}
              data-testid="toggle-external-supplier-emails"
              disabled={saving}
              onClick={() => handleToggle('supplierExternalEmailsEnabled')}
              className={`shrink-0 p-1 rounded-xl transition-colors cursor-pointer disabled:opacity-50 ${
                config.supplierExternalEmailsEnabled
                  ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                  : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
              title="Toggle External Supplier Emails"
            >
              {config.supplierExternalEmailsEnabled ? (
                <ToggleRight className="w-9 h-9" />
              ) : (
                <ToggleLeft className="w-9 h-9" />
              )}
            </button>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('supplier_directory')}
              className="self-start inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Manage per-supplier overrides in Supplier Directory →</span>
            </button>
          )}
        </div>

        {/* Global Customer External Emails Toggle */}
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black text-slate-900 dark:text-white">
                  Enable External Customer Emails
                </span>
                <span
                  data-testid="status-external-customer-emails"
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                    config.customerExternalEmailsEnabled
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-700'
                      : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700'
                  }`}
                >
                  {config.customerExternalEmailsEnabled ? 'Enabled' : 'Suppressed — Internal Only'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Controls Customer Pickup Team Dispatched, Warehouse Arrival, Credit Memo / Replacement resolutions, Claim Rejected notices, and Customer Portal Invites.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(config.customerExternalEmailsEnabled)}
              data-testid="toggle-external-customer-emails"
              disabled={saving}
              onClick={() => handleToggle('customerExternalEmailsEnabled')}
              className={`shrink-0 p-1 rounded-xl transition-colors cursor-pointer disabled:opacity-50 ${
                config.customerExternalEmailsEnabled
                  ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                  : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
              title="Toggle External Customer Emails"
            >
              {config.customerExternalEmailsEnabled ? (
                <ToggleRight className="w-9 h-9" />
              ) : (
                <ToggleLeft className="w-9 h-9" />
              )}
            </button>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('customer_directory')}
              className="self-start inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Manage per-customer overrides in Customer Directory →</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
