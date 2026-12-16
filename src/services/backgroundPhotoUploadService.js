import { stampWatermarkOnImage, isFileWatermarked } from '../utils/cameraWatermark';

/**
 * Singleton background photo upload manager for post-close resilient uploads
 * (e.g., Instant Confirm Warehouse Arrival).
 *
 * Guarantees:
 * - Never blocks modal close or operator workflow.
 * - All binaries upload exclusively via Google Drive (/api/upload-photo via uploadFn).
 * - Patches only the target record(s)' photo field when uploads complete (no full refetch/polling).
 * - Holds the complete modal email payload until ALL photos succeed (or operator retries/dismisses),
 *   ensuring zero details or photos are omitted from the arrival email.
 */
class BackgroundPhotoUploadService {
  constructor() {
    this.jobs = [];
    this.listeners = new Set();
    this.autoDismissTimers = new Map();
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot() {
    return this.jobs.map((j) => ({
      id: j.id,
      label: j.label,
      totalCount: j.totalCount,
      completedCount: j.completedCount,
      failedCount: j.failedTasks.length,
      status: j.status, // 'uploading' | 'patching' | 'emailing' | 'completed' | 'failed'
      error: j.error,
      emailSent: j.emailSent
    }));
  }

  emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try { fn(snap); } catch {}
    });
  }

  /**
   * Enqueues a detached background upload job after a modal has already closed.
   */
  enqueueJob({
    label = 'Warehouse Arrival Photos',
    existingUrls = [],
    pendingTasks = [],
    getStampOptions = null,
    uploadFn,
    onPatchFn, // async (allUploadedUrls) => patchedReports
    onEmailFn = null // async (allUploadedUrls, patchedReports) => void
  }) {
    const jobId = `bg-upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const job = {
      id: jobId,
      label,
      existingUrls: Array.isArray(existingUrls) ? [...existingUrls] : [],
      uploadedUrls: Array.isArray(existingUrls) ? [...existingUrls] : [],
      pendingTasks: Array.isArray(pendingTasks) ? pendingTasks : [],
      failedTasks: [],
      totalCount: (Array.isArray(pendingTasks) ? pendingTasks.length : 0),
      completedCount: 0,
      status: 'uploading',
      error: '',
      emailSent: false,
      patchedReports: null,
      getStampOptions,
      uploadFn,
      onPatchFn,
      onEmailFn
    };

    this.jobs = [...this.jobs, job];
    this.emit();
    this._runJob(job);
    return jobId;
  }

  async _uploadSingleTask(job, task) {
    // 1. Reuse in-flight promise started before modal closed if available
    if (task.inFlightPromise) {
      try {
        const res = await task.inFlightPromise;
        if (res && res.status === 'uploaded' && res.remoteUrl) {
          return res.remoteUrl;
        }
      } catch {
        // Fall through to fresh upload attempt
      }
    }

    let fileToUpload = task.file || task.rawFile;
    if (!fileToUpload) {
      throw new Error('Missing photo file for background upload.');
    }

    if (!isFileWatermarked(fileToUpload) && job.getStampOptions) {
      const opts = job.getStampOptions(task.slotKey, task) || {};
      if (opts !== false) {
        fileToUpload = await stampWatermarkOnImage(fileToUpload, opts);
      }
    }

    // Attempt upload with 1 automatic transient retry before marking failed
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await job.uploadFn(fileToUpload, task);
        const url = typeof res === 'string' ? res : res?.url;
        if (url && typeof url === 'string') {
          return url;
        }
        throw new Error('Photo upload did not return a valid URL.');
      } catch (err) {
        lastErr = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 900));
        }
      }
    }
    throw lastErr || new Error('Background photo upload failed.');
  }

  async _runJob(job, tasksToRun = null) {
    const queue = Array.isArray(tasksToRun) ? [...tasksToRun] : [...job.pendingTasks];
    job.status = 'uploading';
    job.error = '';
    job.failedTasks = [];
    this.emit();

    const newlyUploaded = [];
    const CONCURRENCY = 3;
    let cursor = 0;

    const worker = async () => {
      while (cursor < queue.length) {
        const idx = cursor;
        cursor += 1;
        const task = queue[idx];
        try {
          const url = await this._uploadSingleTask(job, task);
          newlyUploaded.push(url);
          if (!job.uploadedUrls.includes(url)) {
            job.uploadedUrls.push(url);
          }
          job.completedCount += 1;
          // Revoke detached preview URL now that remote URL is uploaded
          if (task.previewUrl && String(task.previewUrl).startsWith('blob:')) {
            try { URL.revokeObjectURL(task.previewUrl); } catch {}
          }
          this.emit();
        } catch (err) {
          job.failedTasks.push({ ...task, inFlightPromise: null, error: err?.message || 'Upload failed' });
          this.emit();
        }
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(1, queue.length)) }, () => worker());
    await Promise.all(workers);

    // Patch the single record with whatever succeeded so far (zero data loss)
    if (newlyUploaded.length > 0 && typeof job.onPatchFn === 'function') {
      job.status = 'patching';
      this.emit();
      try {
        const patched = await job.onPatchFn(job.uploadedUrls, newlyUploaded);
        if (patched) job.patchedReports = patched;
      } catch (patchErr) {
        console.warn('[BackgroundPhotoUploadService] Photo patch warning:', patchErr?.message || patchErr);
      }
    }

    // If any photos failed, pause before sending email so user can Retry and include ALL photos
    if (job.failedTasks.length > 0) {
      job.status = 'failed';
      job.error = `${job.failedTasks.length} of ${job.totalCount} photo(s) failed to upload.`;
      this.emit();
      return;
    }

    // All photos uploaded & patched — now send the complete arrival email with ALL photos & details
    if (typeof job.onEmailFn === 'function' && !job.emailSent) {
      job.status = 'emailing';
      this.emit();
      try {
        await job.onEmailFn(job.uploadedUrls, job.patchedReports);
        job.emailSent = true;
      } catch (emailErr) {
        console.warn('[BackgroundPhotoUploadService] Non-blocking email warning:', emailErr?.message || emailErr);
      }
    }

    job.status = 'completed';
    this.emit();

    const timer = setTimeout(() => {
      this._removeJob(job.id);
    }, 4500);
    this.autoDismissTimers.set(job.id, timer);
  }

  retryJob(jobId) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || job.failedTasks.length === 0) return;
    const retryList = [...job.failedTasks];
    this._runJob(job, retryList);
  }

  async dismissJob(jobId, { sendEmailWithoutFailed = true } = {}) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return;

    // Revoke any remaining detached preview URLs
    job.failedTasks.forEach((t) => {
      if (t.previewUrl && String(t.previewUrl).startsWith('blob:')) {
        try { URL.revokeObjectURL(t.previewUrl); } catch {}
      }
    });

    // If dismissed while failed and email hasn't been sent yet, dispatch email with uploaded URLs so notification isn't lost
    if (sendEmailWithoutFailed && !job.emailSent && typeof job.onEmailFn === 'function') {
      job.emailSent = true;
      job.onEmailFn(job.uploadedUrls, job.patchedReports).catch((err) => {
        console.warn('[BackgroundPhotoUploadService] Dismiss fallback email warning:', err?.message || err);
      });
    }

    this._removeJob(jobId);
  }

  _removeJob(jobId) {
    const timer = this.autoDismissTimers.get(jobId);
    if (timer) {
      clearTimeout(timer);
      this.autoDismissTimers.delete(jobId);
    }
    this.jobs = this.jobs.filter((j) => j.id !== jobId);
    this.emit();
  }
}

export const backgroundPhotoUploadService = new BackgroundPhotoUploadService();
