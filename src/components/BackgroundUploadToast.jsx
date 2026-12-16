import React, { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, AlertTriangle, RotateCcw, X, CloudUpload } from 'lucide-react';
import { backgroundPhotoUploadService } from '../services/backgroundPhotoUploadService';

/**
 * Global non-blocking floating toast for detached background photo uploads
 * (e.g., Instant Confirm Warehouse Arrival). Stays visible after modals close.
 */
export default function BackgroundUploadToast() {
  const [jobs, setJobs] = useState(() => backgroundPhotoUploadService.getSnapshot());

  useEffect(() => {
    return backgroundPhotoUploadService.subscribe(setJobs);
  }, []);

  if (!jobs.length) return null;

  return (
    <div
      data-testid="background-upload-toast-container"
      className="fixed bottom-4 right-4 z-[180] flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm pointer-events-none"
      aria-live="polite"
    >
      {jobs.map((job) => {
        const isFailed = job.status === 'failed';
        const isCompleted = job.status === 'completed';
        const isBusy = !isFailed && !isCompleted;

        return (
          <div
            key={job.id}
            data-testid={`background-upload-toast-${job.status}`}
            className={`pointer-events-auto rounded-2xl border shadow-xl px-3.5 py-3 text-xs backdrop-blur-md transition-all ${
              isFailed
                ? 'bg-rose-50/95 dark:bg-rose-950/95 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100'
                : isCompleted
                  ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100'
                  : 'bg-slate-900/95 border-slate-700 text-white'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 shrink-0">
                {isBusy && <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />}
                {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                {isFailed && <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-black leading-snug flex items-center gap-1.5">
                  <CloudUpload className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{job.label}</span>
                </div>

                {job.status === 'uploading' && (
                  <p className="text-[11px] text-slate-300 leading-snug">
                    Uploading {job.completedCount}/{job.totalCount} photo{job.totalCount === 1 ? '' : 's'} to Google Drive in background...
                  </p>
                )}
                {job.status === 'patching' && (
                  <p className="text-[11px] text-slate-300 leading-snug">
                    Attaching {job.totalCount} photo{job.totalCount === 1 ? '' : 's'} to RMA record...
                  </p>
                )}
                {job.status === 'emailing' && (
                  <p className="text-[11px] text-slate-300 leading-snug">
                    Sending complete arrival email with all {job.totalCount} photo{job.totalCount === 1 ? '' : 's'}...
                  </p>
                )}
                {isCompleted && (
                  <p className="text-[11px] font-semibold leading-snug">
                    All {job.totalCount} photo{job.totalCount === 1 ? '' : 's'} attached &amp; arrival email sent.
                  </p>
                )}
                {isFailed && (
                  <>
                    <p className="text-[11px] font-semibold leading-snug">
                      {job.error || `${job.failedCount} photo(s) failed to upload.`} Retry to attach all photos &amp; send email.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        data-testid="background-upload-retry-btn"
                        onClick={() => backgroundPhotoUploadService.retryJob(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black shadow-2xs cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Retry Upload</span>
                      </button>
                      <button
                        type="button"
                        data-testid="background-upload-dismiss-btn"
                        onClick={() => backgroundPhotoUploadService.dismissJob(job.id, { sendEmailWithoutFailed: true })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-[11px] font-bold cursor-pointer"
                      >
                        <span>Send Without Failed</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {!isBusy && (
                <button
                  type="button"
                  onClick={() => backgroundPhotoUploadService.dismissJob(job.id, { sendEmailWithoutFailed: isFailed })}
                  className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
