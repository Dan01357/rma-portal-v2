import React, { useState, useEffect } from 'react';
import {
  CalendarClock,
  ArrowRight,
  RefreshCw,
  FileSpreadsheet
} from 'lucide-react';
import { notificationService, SETTINGS_SYNC_EVENT } from '../services/notificationService';
import {
  getDayOfWeekLabel,
  resolveWeeklyReportDateWindow
} from '../utils/weeklySupplierReport';
import { formatTime12hFromHhmm } from '../utils/followUpWorkflow';
import { formatDateTimeYmdHm } from '../utils/rmaHelpers';

/**
 * Lightweight Weekly Consolidated Supplier RMA Report Summary Card
 * Rendered inside System Settings -> Schedules & 10-Day SLA.
 * Full supplier selection, per-supplier overrides, previews, .xlsx downloads,
 * and dispatch controls live in Admin Sidebar -> Supplier RTV -> Supplier Reports.
 */
export default function WeeklySupplierReportCard({
  isTestMode = false,
  onOpenSupplierReports = null
}) {
  const [config, setConfig] = useState(() =>
    notificationService.getWeeklySupplierReportConfig(isTestMode)
  );
  const [logsState, setLogsState] = useState({ loading: false, statusSummary: null });

  useEffect(() => {
    setConfig(notificationService.getWeeklySupplierReportConfig(isTestMode));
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
    const res = await notificationService.fetchWeeklySupplierReportLogs(isTestMode);
    setLogsState({
      loading: false,
      statusSummary: res?.statusSummary || null
    });
  };

  useEffect(() => {
    loadLogs();
  }, [isTestMode]);

  const dateWindow = resolveWeeklyReportDateWindow({ config });
  const overridesCount = Object.keys(config.supplierOverrides || {}).length;
  const excludedCount = Object.values(config.supplierOverrides || {}).filter(
    (o) => o && o.includedInWeekly === false
  ).length;

  return (
    <div
      data-testid="weekly-supplier-report-card"
      className={`p-5 sm:p-6 rounded-3xl shadow-sm space-y-4 text-xs border ${
        isTestMode
          ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/80'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">
                Weekly Supplier RMA Reports
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                  config.enabled !== false
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {config.enabled !== false ? 'Auto-Send Active' : 'Auto-Send Paused'}
              </span>
              {isTestMode && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-white">
                  Test Mode Active
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Operational supplier report selection, per-supplier date range overrides, previews, <span className="font-mono">.xlsx</span> downloads, and manual dispatch now live in <strong>Supplier RTV → Supplier Reports</strong>.
            </p>
          </div>
        </div>

        {onOpenSupplierReports && (
          <button
            type="button"
            data-testid="open-supplier-reports-btn"
            onClick={onOpenSupplierReports}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shrink-0 cursor-pointer shadow-sm"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Open Supplier Reports</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Compact Schedule Summary Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <div className="text-[10px] font-black uppercase text-slate-400">Schedule (PHT)</div>
          <div className="text-xs font-bold text-slate-800 dark:text-white mt-0.5">
            {config.enabled !== false
              ? `Every ${getDayOfWeekLabel(config.dayOfWeek)} at ${formatTime12hFromHhmm(config.sendTimePht)} PHT`
              : 'Paused (Manual dispatch only)'}
          </div>
        </div>
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <div className="text-[10px] font-black uppercase text-slate-400">Default Date Range</div>
          <div className="text-xs font-bold text-slate-800 dark:text-white mt-0.5">
            {dateWindow.rangeMode === 'all_time'
              ? 'All Time (Start to Finish)'
              : dateWindow.rangeMode === 'custom'
                ? `${dateWindow.startDate} → ${dateWindow.endDate}`
                : `Rolling Past ${dateWindow.rollingDays} Day${dateWindow.rollingDays === 1 ? '' : 's'}`}
          </div>
        </div>
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <div className="text-[10px] font-black uppercase text-slate-400">Supplier Overrides</div>
          <div className="text-xs font-bold text-slate-800 dark:text-white mt-0.5">
            {overridesCount === 0
              ? 'All suppliers using global defaults'
              : `${excludedCount} excluded • ${overridesCount} custom override${overridesCount === 1 ? '' : 's'}`}
          </div>
        </div>
      </div>

      {/* Mode-Isolated Run Telemetry Strip */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div>
          <strong>Last {isTestMode ? 'Sandbox' : 'Live'} Run:</strong>{' '}
          {logsState.statusSummary?.lastRunAt ? formatDateTimeYmdHm(logsState.statusSummary.lastRunAt) : 'Never'}
          {logsState.statusSummary?.lastStats && (
            <>
              {' '}• Status: <span className="font-bold uppercase">{logsState.statusSummary.lastStatus || '—'}</span>
              {' '}• Sent: <strong>{logsState.statusSummary.lastStats.emailsSent ?? 0}</strong> /{' '}
              {logsState.statusSummary.lastStats.suppliersGrouped ?? 0} supplier(s)
            </>
          )}
        </div>
        <button
          type="button"
          onClick={loadLogs}
          disabled={logsState.loading}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${logsState.loading ? 'animate-spin' : ''}`} />
          <span>Refresh Run History</span>
        </button>
      </div>
    </div>
  );
}
