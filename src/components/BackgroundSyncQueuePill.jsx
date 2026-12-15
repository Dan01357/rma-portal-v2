import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mail,
  Camera,
  Database,
  RefreshCw,
  X
} from 'lucide-react';

/**
 * Non-blocking floating background sync queue pill for rapid-fire RMA submissions.
 * Lets warehouse/store users click "Report Another" immediately while photos & alert emails
 * finish uploading sequentially in the background, with 1-click Retry for any failed item.
 */
export default function BackgroundSyncQueuePill({
  jobs = [],
  onRetryJob,
  onRetryAllFailed,
  onDismissCompleted,
  onDismissJob
}) {
  const [expanded, setExpanded] = useState(false);

  if (!Array.isArray(jobs) || jobs.length === 0) return null;

  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'syncing');
  const failedJobs = jobs.filter((j) => j.status === 'failed');
  const doneJobs = jobs.filter((j) => j.status === 'done');
  const savingDbCount = activeJobs.filter((j) => !j.dbSaved).length;

  const hasFailed = failedJobs.length > 0;
  const hasActive = activeJobs.length > 0;

  let pillClasses = 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500/60';
  let pillIcon = <CheckCircle2 className="w-4 h-4 shrink-0" />;
  let pillLabel = `${doneJobs.length} RMA${doneJobs.length === 1 ? '' : 's'} synced & emailed`;

  if (hasFailed) {
    pillClasses = 'bg-rose-600 hover:bg-rose-700 text-white border-rose-500/60';
    pillIcon = <AlertTriangle className="w-4 h-4 shrink-0" />;
    pillLabel = hasActive
      ? `${activeJobs.length} syncing • ${failedJobs.length} need${failedJobs.length === 1 ? 's' : ''} retry`
      : `${failedJobs.length} RMA${failedJobs.length === 1 ? '' : 's'} need${failedJobs.length === 1 ? 's' : ''} retry`;
  } else if (hasActive) {
    pillClasses = 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500/60';
    pillIcon = <Loader2 className="w-4 h-4 shrink-0 animate-spin" />;
    pillLabel = savingDbCount > 0
      ? `Saving ${savingDbCount} RMA${savingDbCount === 1 ? '' : 's'} to database...`
      : `Saved — uploading photos & emails (${activeJobs.length})...`;
  }

  const getPhaseLabel = (job) => {
    if (job.status === 'done') return 'Saved, photos confirmed & email sent';
    if (job.status === 'failed') return job.error || 'Sync failed — tap Retry';
    if (job.phase === 'saving') return 'Saving RMA record to database...';
    if (job.phase === 'queued_media') return 'Saved to DB — waiting to upload photos';
    if (job.phase === 'queued_email') return 'Saved to DB — waiting to send alert email';
    if (job.phase === 'uploading_photos') return 'Saved to DB — uploading & confirming photos...';
    if (job.phase === 'sending_email') return 'Saved to DB — sending alert email...';
    if (job.status === 'queued') return job.dbSaved ? 'Saved to DB — queued for photos & email' : 'Saving RMA record...';
    return 'Syncing...';
  };

  return (
    <div
      className="print:hidden fixed bottom-4 right-4 z-[90] flex flex-col items-end gap-2 max-w-[calc(100vw-2rem)]"
      role="status"
      aria-live="polite"
    >
      {expanded && (
        <div className="w-80 sm:w-96 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Background Sync Queue ({jobs.length})
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                You can keep submitting reports while photos &amp; emails finish.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700"
              aria-label="Collapse sync queue"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {jobs.map((job) => {
              const isJobFailed = job.status === 'failed';
              const isJobDone = job.status === 'done';
              const isJobSyncing = job.status === 'syncing';
              return (
                <div key={job.id} data-testid={`bg-sync-job-${job.rmaNumber}`} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {isJobDone && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      {isJobFailed && <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                      {isJobSyncing && <Loader2 className="w-3.5 h-3.5 text-blue-500 shrink-0 animate-spin" />}
                      {job.status === 'queued' && (
                        <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {job.rmaNumber}
                      </span>
                    </div>
                    {job.itemName && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {job.itemName}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[10px] font-semibold">
                      <span className={`inline-flex items-center gap-1 ${job.dbSaved ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                        <Database className="w-3 h-3" />
                        {job.dbSaved ? 'Saved' : 'DB'}
                      </span>
                      {job.hasPhotos && (
                        <span className={`inline-flex items-center gap-1 ${job.photosSynced ? 'text-emerald-600 dark:text-emerald-400' : isJobFailed && !job.photosSynced ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`}>
                          <Camera className="w-3 h-3" />
                          {job.photosSynced ? 'Photos' : 'Photos'}
                        </span>
                      )}
                      <span className={`inline-flex items-center gap-1 ${job.emailSent ? 'text-emerald-600 dark:text-emerald-400' : isJobFailed && !job.emailSent ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`}>
                        <Mail className="w-3 h-3" />
                        {job.emailSent ? 'Emailed' : 'Email'}
                      </span>
                    </div>
                    <p className={`text-[11px] mt-1 leading-snug break-words ${isJobFailed ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-slate-500 dark:text-slate-400'}`}>
                      {getPhaseLabel(job)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    {isJobFailed && onRetryJob && (
                      <button
                        type="button"
                        onClick={() => onRetryJob(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-sm transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                    {(isJobDone || isJobFailed) && onDismissJob && (
                      <button
                        type="button"
                        onClick={() => onDismissJob(job.id)}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        title="Dismiss"
                        aria-label={`Dismiss ${job.rmaNumber}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {(hasFailed || (doneJobs.length > 0 && !hasActive)) && (
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
              {hasFailed && onRetryAllFailed ? (
                <button
                  type="button"
                  data-testid="bg-sync-retry-all-btn"
                  onClick={onRetryAllFailed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry All ({failedJobs.length})
                </button>
              ) : (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  All uploads &amp; emails finished
                </span>
              )}
              {doneJobs.length > 0 && onDismissCompleted && (
                <button
                  type="button"
                  onClick={onDismissCompleted}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Clear completed
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        data-testid="bg-sync-pill-toggle"
        onClick={() => setExpanded((prev) => !prev)}
        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full border shadow-lg text-xs font-bold transition-all ${pillClasses}`}
      >
        {pillIcon}
        <span>{pillLabel}</span>
        {expanded ? <ChevronDown className="w-3.5 h-3.5 opacity-90" /> : <ChevronUp className="w-3.5 h-3.5 opacity-90" />}
      </button>
    </div>
  );
}
