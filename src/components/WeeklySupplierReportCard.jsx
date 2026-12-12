import React, { useState, useEffect } from 'react';
import {
  CalendarClock,
  Save,
  Send,
  Eye,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  FileSpreadsheet,
  RefreshCw
} from 'lucide-react';
import { notificationService, SETTINGS_SYNC_EVENT } from '../services/notificationService';
import {
  DAY_OF_WEEK_OPTIONS,
  getDayOfWeekLabel
} from '../utils/weeklySupplierReport';
import { formatTime12hFromHhmm } from '../utils/followUpWorkflow';
import { formatDateTimeYmdHm } from '../utils/rmaHelpers';

/**
 * Scheduled Weekly Consolidated Supplier RMA Report Settings & Test Dispatch Card
 * Rendered inside Settings -> Schedules.
 */
export default function WeeklySupplierReportCard({ isTestMode = false }) {
  const [config, setConfig] = useState(() =>
    notificationService.getWeeklySupplierReportConfig(isTestMode)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [previewResult, setPreviewResult] = useState(null);
  const [selectedPreviewSupplier, setSelectedPreviewSupplier] = useState(0);
  const [logsState, setLogsState] = useState({ loading: false, statusSummary: null, logs: [] });

  useEffect(() => {
    setConfig(notificationService.getWeeklySupplierReportConfig(isTestMode));
    setPreviewResult(null);
    setFeedback(null);
  }, [isTestMode]);

  useEffect(() => {
    const onSync = () => {
      setConfig(notificationService.getWeeklySupplierReportConfig(isTestMode));
    };
    window.addEventListener(SETTINGS_SYNC_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(SETTINGS_SYNC_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, [isTestMode]);

  const loadLogs = async () => {
    setLogsState((p) => ({ ...p, loading: true }));
    const res = await notificationService.fetchWeeklySupplierReportLogs();
    setLogsState({
      loading: false,
      statusSummary: res?.statusSummary || null,
      logs: Array.isArray(res?.logs) ? res.logs : []
    });
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const saved = await notificationService.saveWeeklySupplierReportConfig(config, isTestMode);
      setConfig(saved);
      setFeedback({
        type: 'success',
        message: `Saved Weekly Consolidated Supplier Report schedule (${getDayOfWeekLabel(saved.dayOfWeek)} at ${formatTime12hFromHhmm(saved.sendTimePht)} PHT) for ${isTestMode ? 'Test Mode' : 'Live Production'}.`
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed saving weekly supplier report schedule.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRun = async ({ dryRun = false } = {}) => {
    if (!dryRun && !isTestMode) {
      const confirmed = window.confirm(
        'Send the Weekly Consolidated Supplier RMA Report now for Live Production? (External supplier delivery still obeys your External Email Delivery Controls.)'
      );
      if (!confirmed) return;
    }
    setIsRunning(true);
    setFeedback(null);
    try {
      // Persist any unsaved range/day edits first so dry-run & manual send reflect current form
      await notificationService.saveWeeklySupplierReportConfig(config, isTestMode);
      const res = await notificationService.runWeeklySupplierReportNow({
        isTestMode,
        dryRun,
        force: true,
        respectSchedule: false,
        rangeMode: config.rangeMode,
        rollingDays: config.rollingDays,
        startDate: config.rangeMode === 'custom' ? config.customStartDate : '',
        endDate: config.rangeMode === 'custom' ? config.customEndDate : ''
      });
      if (!res?.success) {
        setFeedback({
          type: 'error',
          message: res?.error || res?.message || 'Weekly supplier report execution failed.'
        });
        return;
      }
      if (dryRun) {
        setPreviewResult(res);
        setSelectedPreviewSupplier(0);
        setFeedback({
          type: 'success',
          message: `Preview ready (${res.mode}): ${res.suppliersCount || 0} supplier report(s) grouped for ${res.dateWindow?.periodLabel || ''}. No emails were sent.`
        });
      } else {
        setPreviewResult(res);
        setSelectedPreviewSupplier(0);
        setFeedback({
          type: 'success',
          message: `Dispatched ${res.emailsSent || 0} consolidated supplier report email(s) in ${res.mode} for ${res.dateWindow?.periodLabel || ''}.`
        });
        loadLogs();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed executing weekly supplier report.'
      });
    } finally {
      setIsRunning(false);
    }
  };

  const activePreviewSupplier = previewResult?.suppliers?.[selectedPreviewSupplier] || null;

  return (
    <div
      data-testid="weekly-supplier-report-card"
      className={`p-5 sm:p-6 rounded-3xl shadow-sm space-y-4 text-xs border ${
        isTestMode
          ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/80'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">
                Weekly Consolidated Supplier RMA Report
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                1 Email / Supplier + .xlsx
              </span>
              {isTestMode && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-white">
                  Test Mode Active
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Sends one consolidated lifecycle report per supplier (default: <strong>Every Tuesday at 1:00 PM PHT</strong>, past 7 days) covering items waiting for pickup, resolved claims/replacements, and auto-scrapped items still held at the warehouse.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="preview-weekly-supplier-report-btn"
            disabled={isRunning}
            onClick={() => handleRun({ dryRun: true })}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-black flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
            <span>Preview (Dry Run)</span>
          </button>

          <button
            type="button"
            data-testid={isTestMode ? 'send-test-weekly-supplier-report-btn' : 'send-live-weekly-supplier-report-btn'}
            disabled={isRunning}
            onClick={() => handleRun({ dryRun: false })}
            className={`px-3 py-1.5 rounded-xl text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              isTestMode
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{isTestMode ? 'Send Test Consolidated Report Now' : 'Send Weekly Report Now'}</span>
          </button>

          <button
            type="button"
            data-testid="save-weekly-supplier-report-btn"
            disabled={isSaving}
            onClick={handleSave}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{isSaving ? 'Saving...' : 'Save Schedule'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          data-testid="weekly-supplier-report-feedback"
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

      {/* Schedule Controls Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-[11px] font-black text-slate-700 dark:text-slate-200">
              Auto-Send Weekly
            </span>
            <input
              type="checkbox"
              data-testid="weekly-supplier-report-enabled-toggle"
              checked={config.enabled !== false}
              onChange={(e) => setConfig((p) => ({ ...p, enabled: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
          </label>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1.5">
            {config.enabled !== false
              ? `Runs every ${getDayOfWeekLabel(config.dayOfWeek)} at ${formatTime12hFromHhmm(config.sendTimePht)} PHT`
              : 'Automated weekly dispatch is paused'}
          </p>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
            Day of Week (Asia/Manila)
          </label>
          <select
            data-testid="weekly-supplier-report-day-select"
            value={config.dayOfWeek}
            onChange={(e) => setConfig((p) => ({ ...p, dayOfWeek: Number(e.target.value) }))}
            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
          >
            {DAY_OF_WEEK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
            Send Time (PHT — 24h)
          </label>
          <input
            type="time"
            data-testid="weekly-supplier-report-time-input"
            value={config.sendTimePht || '13:00'}
            onChange={(e) => setConfig((p) => ({ ...p, sendTimePht: e.target.value || '13:00' }))}
            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white"
          />
          <div className="text-[10px] text-slate-500 mt-1">
            Display: {formatTime12hFromHhmm(config.sendTimePht || '13:00')} PHT
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <label className="block text-[11px] font-black text-slate-700 dark:text-slate-200 mb-1">
            Content Date Range
          </label>
          <select
            data-testid="weekly-supplier-report-range-mode"
            value={config.rangeMode || 'rolling_days'}
            onChange={(e) => setConfig((p) => ({ ...p, rangeMode: e.target.value }))}
            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
          >
            <option value="rolling_days">Rolling Days (Default: Past 7 Days)</option>
            <option value="custom">Custom Date Range</option>
          </select>
        </div>
      </div>

      {/* Date Range Details & Content Inclusion Toggles */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
          {config.rangeMode === 'custom' ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Start Date</label>
                <input
                  type="date"
                  data-testid="weekly-supplier-report-start-date"
                  value={config.customStartDate || ''}
                  onChange={(e) => setConfig((p) => ({ ...p, customStartDate: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">End Date</label>
                <input
                  type="date"
                  data-testid="weekly-supplier-report-end-date"
                  value={config.customEndDate || ''}
                  onChange={(e) => setConfig((p) => ({ ...p, customEndDate: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono"
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-black text-slate-700 dark:text-slate-200">Lookback Window:</span>
              {[7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, rollingDays: d }))}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer ${
                    Number(config.rollingDays) === d
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {d}d{d === 7 ? ' (Weekly)' : ''}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={365}
                data-testid="weekly-supplier-report-rolling-days"
                value={config.rollingDays || 7}
                onChange={(e) => setConfig((p) => ({ ...p, rollingDays: Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 7)) }))}
                className="w-20 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono font-bold"
              />
              <span className="text-[11px] text-slate-500">days</span>
            </div>
          )}
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              data-testid="weekly-supplier-report-include-open"
              checked={config.includeAllActivePending !== false}
              onChange={(e) => setConfig((p) => ({ ...p, includeAllActivePending: e.target.checked }))}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600"
            />
            <span className="text-[11px] text-slate-700 dark:text-slate-200">
              <strong>Always include all still-open / awaiting-pickup RMAs</strong> (even if filed earlier than the rolling window)
            </span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              data-testid="weekly-supplier-report-include-autoscrap"
              checked={config.includeAutoScrappedHeldSection !== false}
              onChange={(e) => setConfig((p) => ({ ...p, includeAutoScrappedHeldSection: e.target.checked }))}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600"
            />
            <span className="text-[11px] text-slate-700 dark:text-slate-200">
              <strong>Include Section C for Auto-Scrapped (&gt;10-Day) items</strong> noting physical units are still held at the warehouse and available for pickup (manually scrapped items remain disposed)
            </span>
          </label>
        </div>
      </div>

      {/* Inline Dry-Run / Dispatch Preview Panel */}
      {previewResult && (
        <div
          data-testid="weekly-supplier-report-preview-panel"
          className="p-4 rounded-2xl border-2 border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-black text-indigo-950 dark:text-indigo-200 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
              <span>
                {previewResult.dryRun ? 'Dry-Run Preview' : 'Dispatch Summary'} — {previewResult.suppliersCount || 0} Supplier(s) ({previewResult.dateWindow?.periodLabel})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPreviewResult(null)}
              className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {Array.isArray(previewResult.suppliers) && previewResult.suppliers.length > 0 ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {previewResult.suppliers.map((sup, idx) => (
                  <button
                    key={sup.supplierName}
                    type="button"
                    onClick={() => setSelectedPreviewSupplier(idx)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer ${
                      idx === selectedPreviewSupplier
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {sup.supplierName} ({sup.totalRmas})
                    {sup.externalSuppressed ? ' 🛡️' : ''}
                  </button>
                ))}
              </div>

              {activePreviewSupplier && (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] space-y-1">
                    <div><strong>Subject:</strong> <span className="font-mono">{activePreviewSupplier.subject}</span></div>
                    <div>
                      <strong>Actual SMTP TO:</strong> <span className="font-mono text-emerald-700 dark:text-emerald-300">{(activePreviewSupplier.deliveredTo || []).join(', ') || 'None'}</span>
                      {activePreviewSupplier.deliveredCc?.length > 0 && (
                        <> &nbsp;|&nbsp; <strong>CC:</strong> <span className="font-mono">{activePreviewSupplier.deliveredCc.join(', ')}</span></>
                      )}
                    </div>
                    {activePreviewSupplier.externalSuppressed && (
                      <div className="text-amber-800 dark:text-amber-300 font-bold">
                        🛡️ External Supplier Emails Suppressed (Not Sent): <span className="font-mono">{(activePreviewSupplier.suppressedExternalRecipients || []).join(', ')}</span>
                        {activePreviewSupplier.suppressionReasons?.length > 0 && ` — ${activePreviewSupplier.suppressionReasons.join('; ')}`}
                      </div>
                    )}
                    <div className="text-slate-500">
                      Sections: Waiting Pickup ({activePreviewSupplier.pendingPickupCount}) • Completed/Resolved ({activePreviewSupplier.completedResolvedCount}) • Past 10-Day Held ({activePreviewSupplier.autoScrappedHeldCount}) • Attachment: <span className="font-mono">{activePreviewSupplier.attachmentFilename || 'None'}</span>
                    </div>
                  </div>

                  {activePreviewSupplier.previewHtml && (
                    <iframe
                      title="Weekly Supplier Report Email Preview"
                      srcDoc={activePreviewSupplier.previewHtml}
                      className="w-full h-[460px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white"
                      sandbox=""
                    />
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500">
              No matching Supplier RTV RMAs found in <strong>{previewResult.mode}</strong> for <strong>{previewResult.dateWindow?.periodLabel}</strong>.
            </div>
          )}
        </div>
      )}

      {/* Compact Run Telemetry */}
      {logsState.statusSummary && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div>
            <strong>Last Run:</strong>{' '}
            {logsState.statusSummary.lastRunAt ? formatDateTimeYmdHm(logsState.statusSummary.lastRunAt) : 'Never'} •{' '}
            <span className="font-bold">{logsState.statusSummary.lastMode || '—'}</span> •{' '}
            Status: <span className="font-bold uppercase">{logsState.statusSummary.lastStatus || '—'}</span> •{' '}
            Sent: <strong>{logsState.statusSummary.lastStats?.emailsSent ?? 0}</strong> /{' '}
            {logsState.statusSummary.lastStats?.suppliersGrouped ?? 0} supplier(s)
          </div>
          <button
            type="button"
            onClick={loadLogs}
            disabled={logsState.loading}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${logsState.loading ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        </div>
      )}
    </div>
  );
}
