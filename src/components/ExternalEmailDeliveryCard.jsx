import React, { useState, useEffect } from 'react';
import { Shield, ToggleLeft, ToggleRight, CheckCircle2, AlertCircle, BookOpen, Building2 } from 'lucide-react';
import { notificationService, SETTINGS_SYNC_EVENT } from '../services/notificationService';
import {
  SUPPLIER_EXTERNAL_EMAIL_TYPES,
  CUSTOMER_EXTERNAL_EMAIL_TYPES
} from '../utils/externalEmailPolicy';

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

  const persistConfig = async (nextConfig, successMessage) => {
    setConfig(nextConfig);
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await notificationService.saveExternalEmailConfig(nextConfig, scopeIsTest);
      setConfig(saved);
      setFeedback({
        type: 'success',
        message: typeof successMessage === 'function' ? successMessage(saved) : successMessage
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

  const handleToggle = async (field) => {
    const nextConfig = {
      ...config,
      [field]: !config[field]
    };
    const label = field === 'supplierExternalEmailsEnabled'
      ? 'External Supplier Emails'
      : 'External Customer Emails';
    await persistConfig(
      nextConfig,
      (saved) => `${label} ${saved[field] ? 'ENABLED' : 'SUPPRESSED (Internal Only)'} for ${scopeIsTest ? 'Test Mode Sandbox' : 'Live Production'}.`
    );
  };

  const handleToggleEmailType = async (partyKind, typeDef) => {
    const mapField = partyKind === 'supplier' ? 'supplierEmailTypes' : 'customerEmailTypes';
    const masterField = partyKind === 'supplier' ? 'supplierExternalEmailsEnabled' : 'customerExternalEmailsEnabled';
    const currentMap = config[mapField] || {};
    const currentOn = typeof currentMap[typeDef.id] === 'boolean'
      ? currentMap[typeDef.id]
      : typeDef.defaultEnabled !== false;
    const nextVal = !currentOn;
    const nextConfig = {
      ...config,
      [mapField]: {
        ...currentMap,
        [typeDef.id]: nextVal
      }
    };
    const scopeLabel = scopeIsTest ? 'Test Mode Sandbox' : 'Live Production';
    const masterLabel = partyKind === 'supplier' ? 'Enable External Supplier Emails' : 'Enable External Customer Emails';
    await persistConfig(
      nextConfig,
      (saved) => {
        const isEnabled = typeof saved[mapField]?.[typeDef.id] === 'boolean'
          ? saved[mapField][typeDef.id]
          : typeDef.defaultEnabled !== false;
        const masterOn = Boolean(saved[masterField]);
        if (isEnabled && !masterOn) {
          return `"${typeDef.label}" set to Enabled for ${scopeLabel}. Turn ON "${masterLabel}" above to activate external delivery.`;
        }
        return `"${typeDef.label}" ${isEnabled ? 'ENABLED for external delivery' : 'SUPPRESSED (Internal Only)'} in ${scopeLabel}.`;
      }
    );
  };

  const handleBulkToggleTypes = async (partyKind, enableAll) => {
    const mapField = partyKind === 'supplier' ? 'supplierEmailTypes' : 'customerEmailTypes';
    const typeDefs = partyKind === 'supplier' ? SUPPLIER_EXTERNAL_EMAIL_TYPES : CUSTOMER_EXTERNAL_EMAIL_TYPES;
    const nextMap = {};
    for (const def of typeDefs) {
      nextMap[def.id] = Boolean(enableAll);
    }
    const nextConfig = {
      ...config,
      [mapField]: nextMap
    };
    const partyLabel = partyKind === 'supplier' ? 'supplier' : 'customer';
    const scopeLabel = scopeIsTest ? 'Test Mode Sandbox' : 'Live Production';
    await persistConfig(
      nextConfig,
      `All ${partyLabel} email types set to ${enableAll ? 'ENABLED' : 'INTERNAL ONLY'} in ${scopeLabel}.`
    );
  };

  const supplierTypesMap = config.supplierEmailTypes || {};
  const customerTypesMap = config.customerEmailTypes || {};
  const isTypeOn = (map, def) => (typeof map[def.id] === 'boolean' ? map[def.id] : def.defaultEnabled !== false);
  const enabledSupplierTypeCount = SUPPLIER_EXTERNAL_EMAIL_TYPES.filter((t) => isTypeOn(supplierTypesMap, t)).length;
  const enabledCustomerTypeCount = CUSTOMER_EXTERNAL_EMAIL_TYPES.filter((t) => isTypeOn(customerTypesMap, t)).length;

  const renderTypeRows = (partyKind, typeDefs, typeMap, masterEnabled) => {
    const enabledCount = partyKind === 'supplier' ? enabledSupplierTypeCount : enabledCustomerTypeCount;
    return (
      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/80 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Per-Email Type Controls ({enabledCount}/{typeDefs.length} ON)
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving || enabledCount === typeDefs.length}
              data-testid={`bulk-enable-${partyKind}-email-types`}
              onClick={() => handleBulkToggleTypes(partyKind, true)}
              className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              All ON
            </button>
            <button
              type="button"
              disabled={saving || enabledCount === 0}
              data-testid={`bulk-disable-${partyKind}-email-types`}
              onClick={() => handleBulkToggleTypes(partyKind, false)}
              className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              All OFF
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {typeDefs.map((typeDef) => {
            const typeOn = isTypeOn(typeMap, typeDef);
            const effectiveActive = masterEnabled && typeOn;
            const badgeText = effectiveActive
              ? 'Enabled'
              : (typeOn && !masterEnabled ? 'Ready (Master OFF)' : 'Internal Only');
            const badgeClass = effectiveActive
              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-700'
              : (typeOn && !masterEnabled
                  ? 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'
                  : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700');

            return (
              <div
                key={typeDef.id}
                className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 transition-colors ${
                  effectiveActive
                    ? 'bg-white dark:bg-slate-900/90 border-slate-200 dark:border-slate-700'
                    : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                      {typeDef.label}
                    </span>
                    <span
                      data-testid={`status-${partyKind}-email-type-${typeDef.id}`}
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase border ${badgeClass}`}
                    >
                      {badgeText}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {typeDef.description}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(typeOn)}
                  aria-label={`Toggle ${typeDef.label}`}
                  data-testid={`toggle-${partyKind}-email-type-${typeDef.id}`}
                  disabled={saving}
                  onClick={() => handleToggleEmailType(partyKind, typeDef)}
                  className={`shrink-0 p-0.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                    typeOn
                      ? (masterEnabled
                          ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700')
                      : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                  }`}
                  title={`Toggle ${typeDef.label}`}
                >
                  {typeOn ? (
                    <ToggleRight className="w-7 h-7" />
                  ) : (
                    <ToggleLeft className="w-7 h-7" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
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
              Master switches controlling whether external emails (and Semaphore SMS fallbacks when a contact has no email and a valid PH mobile #) are delivered to external Supplier or Customer contacts. When OFF, internal recipients still receive every email with a banner listing the intended external addresses and external SMS is blocked (0 credits).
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Global Supplier External Emails Toggle */}
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col justify-between gap-3">
          <div className="space-y-3">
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
                  Master switch for external supplier email &amp; SMS fallback delivery. Turn ON and choose individual notification types below.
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

            {renderTypeRows(
              'supplier',
              SUPPLIER_EXTERNAL_EMAIL_TYPES,
              supplierTypesMap,
              Boolean(config.supplierExternalEmailsEnabled)
            )}
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('supplier_directory')}
              className="self-start inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer pt-1"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Manage per-supplier overrides in Supplier Directory →</span>
            </button>
          )}
        </div>

        {/* Global Customer External Emails Toggle */}
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col justify-between gap-3">
          <div className="space-y-3">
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
                  Master switch for external customer email &amp; SMS fallback delivery. Turn ON and choose individual notification types below.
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

            {renderTypeRows(
              'customer',
              CUSTOMER_EXTERNAL_EMAIL_TYPES,
              customerTypesMap,
              Boolean(config.customerExternalEmailsEnabled)
            )}
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('customer_directory')}
              className="self-start inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer pt-1"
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
