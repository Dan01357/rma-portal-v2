import React from 'react';
import { Loader2, CheckCircle2, RotateCcw, Trash2, Eye, Clock } from 'lucide-react';

/**
 * Compact optimistic photo thumbnail grid with per-photo status indicators:
 * Queued / Stamping / Uploading / Uploaded / Failed (with 1-click Retry).
 */
export default function PhotoQueueThumbnails({
  items = [],
  onRemove = null,
  onRetry = null,
  onPreview = null,
  size = 'md', // 'sm' (48px) | 'md' (64px) | 'lg' (80px)
  showIndex = false,
  testIdPrefix = 'photo-queue'
}) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const sizeClass =
    size === 'sm'
      ? 'w-14 h-14'
      : size === 'lg'
        ? 'w-20 h-20'
        : 'w-16 h-16';

  return (
    <div className="flex flex-wrap gap-2" data-testid={`${testIdPrefix}-grid`}>
      {items.map((item, idx) => {
        const src = item.remoteUrl || item.previewUrl || '';
        const status = item.status || 'uploaded';
        const isBusy = status === 'queued' || status === 'stamping' || status === 'uploading';
        const isFailed = status === 'failed';
        const isDone = status === 'uploaded' || status === 'ready';

        return (
          <div
            key={item.id || idx}
            data-testid={`${testIdPrefix}-item-${idx}`}
            data-photo-status={status}
            className={`group relative ${sizeClass} rounded-xl overflow-hidden border bg-slate-100 dark:bg-slate-800 shrink-0 ${
              isFailed
                ? 'border-rose-500 ring-2 ring-rose-500/30'
                : isBusy
                  ? 'border-blue-400 dark:border-blue-500'
                  : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {onPreview && src ? (
              <button
                type="button"
                onClick={() => onPreview(item, idx)}
                className="w-full h-full block cursor-pointer relative"
                title="Click to preview photo"
              >
                <img
                  src={src}
                  alt={`Photo ${idx + 1}`}
                  className={`w-full h-full object-cover ${isBusy ? 'opacity-80' : ''}`}
                />
                <span className="absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/35 transition-colors flex items-center justify-center">
                  <Eye className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </span>
              </button>
            ) : (
              <img
                src={src}
                alt={`Photo ${idx + 1}`}
                className={`w-full h-full object-cover ${isBusy ? 'opacity-80' : ''}`}
              />
            )}

            {/* Optional index badge */}
            {showIndex && (
              <span className="absolute top-0.5 left-0.5 px-1 py-0.2 rounded text-[8px] font-black bg-slate-900/80 text-white pointer-events-none">
                #{idx + 1}
              </span>
            )}

            {/* Status overlays */}
            {status === 'queued' && (
              <div
                title="Queued for upload"
                className="absolute inset-x-0 bottom-0 bg-slate-900/90 text-slate-100 text-[8.5px] leading-none font-black py-1 px-1 flex items-center justify-center gap-0.5 pointer-events-none"
              >
                <Clock className="w-2.5 h-2.5 shrink-0" />
                <span>Queue</span>
              </div>
            )}

            {status === 'stamping' && (
              <div
                title="Stamping timestamp watermark"
                className="absolute inset-x-0 bottom-0 bg-indigo-700/95 text-white text-[8.5px] leading-none font-black py-1 px-1 flex items-center justify-center gap-0.5 pointer-events-none"
              >
                <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                <span>Stamp</span>
              </div>
            )}

            {status === 'uploading' && (
              <div
                title="Uploading to Google Drive"
                className="absolute inset-x-0 bottom-0 bg-blue-700/95 text-white text-[8.5px] leading-none font-black py-1 px-1 flex items-center justify-center gap-0.5 pointer-events-none"
              >
                <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                <span>Saving</span>
              </div>
            )}

            {isDone && !item.isExisting && (
              <span
                className="absolute bottom-0.5 left-0.5 p-0.5 rounded-full bg-emerald-600 text-white shadow pointer-events-none"
                title={status === 'ready' ? 'Stamped & ready' : 'Uploaded'}
              >
                <CheckCircle2 className="w-2.5 h-2.5" />
              </span>
            )}

            {isFailed && (
              <div
                className="absolute inset-0 bg-rose-950/75 flex flex-col items-center justify-center gap-1 p-1"
                title={item.error || 'Upload failed'}
              >
                <span className="text-[8.5px] font-black text-rose-100 uppercase tracking-tight">Failed</span>
                {onRetry && (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-retry-${idx}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRetry(item.id);
                    }}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white text-rose-700 hover:bg-rose-50 text-[9px] font-black shadow cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            {/* Remove button */}
            {onRemove && (
              <button
                type="button"
                data-testid={`${testIdPrefix}-remove-${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(item.id);
                }}
                className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow cursor-pointer z-10"
                title="Remove photo"
                aria-label={`Remove photo ${idx + 1}`}
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
