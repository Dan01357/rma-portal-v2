import { useEffect, useState } from 'react';
import { notificationService, SETTINGS_SYNC_EVENT } from '../services/notificationService';
import {
  SUPPLIER_EXTERNAL_EMAIL_TYPES,
  CUSTOMER_EXTERNAL_EMAIL_TYPES,
  isExternalEmailTypeEnabled
} from './externalEmailPolicy';

/**
 * Format HH:mm (24h) as 12-hour PHT display string (e.g., "08:00" -> "8:00 AM PHT").
 */
export function formatPhtTime12h(hhmm = '08:00') {
  const raw = String(hhmm || '08:00').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return '8:00 AM PHT';
  const h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix} PHT`;
}

/**
 * Format an ISO date or YYYY-MM-DD in Asia/Manila as short Month Day (e.g., "Dec 22").
 */
export function formatShortManilaDate(input) {
  if (!input) return '';
  try {
    const d = typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)
      ? new Date(`${input}T12:00:00+08:00`)
      : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric'
    }).format(d);
  } catch {
    return '';
  }
}

/**
 * Add N calendar days to a YYYY-MM-DD date string (or ISO timestamp in Asia/Manila).
 */
export function addManilaCalendarDays(isoOrYmd, daysToAdd = 0) {
  if (!isoOrYmd) return null;
  try {
    let baseYmd = '';
    if (typeof isoOrYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd)) {
      baseYmd = isoOrYmd;
    } else {
      const d = new Date(isoOrYmd);
      if (Number.isNaN(d.getTime())) return null;
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Manila',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(d);
      const y = parts.find((p) => p.type === 'year')?.value;
      const mo = parts.find((p) => p.type === 'month')?.value;
      const da = parts.find((p) => p.type === 'day')?.value;
      if (!y || !mo || !da) return null;
      baseYmd = `${y}-${mo}-${da}`;
    }
    const anchor = new Date(`${baseYmd}T12:00:00Z`);
    anchor.setUTCDate(anchor.getUTCDate() + Number(daysToAdd || 0));
    return anchor.toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

/**
 * Pure zero-egress evaluation of whether a specific external email type will
 * actually deliver to external recipients vs. stay Internal Only.
 */
export function getEffectiveDeliveryState(config, partyKind = 'supplier', emailType = '') {
  const safeCfg = config || {};
  const isSupplier = partyKind === 'supplier';
  const masterEnabled = Boolean(
    isSupplier ? safeCfg.supplierExternalEmailsEnabled : safeCfg.customerExternalEmailsEnabled
  );
  const typeEnabled = emailType
    ? isExternalEmailTypeEnabled(safeCfg, partyKind, emailType)
    : masterEnabled;
  const effectiveExternalOn = masterEnabled && typeEnabled;

  const partyLabel = isSupplier ? 'Supplier' : 'Customer';
  let reason = '';
  if (!masterEnabled) {
    reason = `Master External ${partyLabel} Switch is OFF in Settings`;
  } else if (!typeEnabled) {
    reason = 'This email type is set to Internal Only in Settings';
  }

  return {
    masterEnabled,
    typeEnabled,
    effectiveExternalOn,
    shortLabel: effectiveExternalOn ? 'External ON' : 'Internal Only',
    detailLabel: effectiveExternalOn
      ? `External ${partyLabel} + Internal Team`
      : `Internal Team Only (${!masterEnabled ? 'Master OFF' : 'Type OFF'})`,
    reason,
    tone: effectiveExternalOn ? 'emerald' : 'amber'
  };
}

/**
 * Pure zero-egress summary for table hero banners (Supplier Claims & Customer Hub).
 */
export function getPartyDeliverySummary(config, partyKind = 'supplier') {
  const safeCfg = config || {};
  const isSupplier = partyKind === 'supplier';
  const masterEnabled = Boolean(
    isSupplier ? safeCfg.supplierExternalEmailsEnabled : safeCfg.customerExternalEmailsEnabled
  );
  const typeDefs = isSupplier ? SUPPLIER_EXTERNAL_EMAIL_TYPES : CUSTOMER_EXTERNAL_EMAIL_TYPES;
  const enabledCount = typeDefs.filter((t) =>
    isExternalEmailTypeEnabled(safeCfg, partyKind, t.id)
  ).length;

  if (!masterEnabled) {
    return {
      masterEnabled: false,
      enabledCount: 0,
      totalCount: typeDefs.length,
      tone: 'amber',
      badgeText: `External ${isSupplier ? 'Supplier' : 'Customer'} Emails: OFF (Internal Only)`,
      detailText: 'All notifications route to internal staff only (0 external SMS credits).'
    };
  }

  const keyTypes = isSupplier
    ? [
        { id: 'supplier_followup', label: 'Step 2' },
        { id: 'pickup_debit_claim', label: 'Driver Pickup' },
        { id: 'rma_auto_disposed', label: 'Auto-Dispose' }
      ]
    : [
        { id: 'customer_pickup_dispatch', label: 'Dispatch' },
        { id: 'customer_warehouse_arrival', label: 'Arrival' },
        { id: 'customer_credit_memo', label: 'Credit Memo' }
      ];

  const keySummary = keyTypes
    .map((k) => `${k.label}: ${isExternalEmailTypeEnabled(safeCfg, partyKind, k.id) ? 'ON' : 'Internal Only'}`)
    .join(' • ');

  return {
    masterEnabled: true,
    enabledCount,
    totalCount: typeDefs.length,
    tone: enabledCount > 0 ? 'emerald' : 'amber',
    badgeText: `External ${isSupplier ? 'Supplier' : 'Customer'} Emails: ${enabledCount}/${typeDefs.length} ON`,
    detailText: keySummary
  };
}

/**
 * Compute Day-0..Day-10 next-email & Auto-Dispose schedule dates purely from
 * already-loaded workflow (`wf`) and `followUpConfig` (zero extra queries).
 */
export function computeSlaScheduleSummary(wf, followUpConfig = null) {
  if (!wf) return null;
  const cfg = followUpConfig || {};
  const autoEnabled = cfg.autoEnabled !== false;
  const sendTimeLabel = formatPhtTime12h(cfg.autoSendTimePht || '08:00');
  const reportDateYmd = wf?.step1?.dateYmd || (wf?.step1?.dateIso ? addManilaCalendarDays(wf.step1.dateIso, 0) : null);

  const day1Ymd = reportDateYmd ? addManilaCalendarDays(reportDateYmd, 1) : null;
  const day10Ymd = reportDateYmd ? addManilaCalendarDays(reportDateYmd, 10) : null;
  const day11Ymd = reportDateYmd ? addManilaCalendarDays(reportDateYmd, 11) : null;

  const day1Short = formatShortManilaDate(day1Ymd);
  const day10Short = formatShortManilaDate(day10Ymd);
  const day11Short = formatShortManilaDate(day11Ymd);

  const isClosed = Boolean(wf.isClosed);
  const isAutoDisposed = Boolean(wf.isAutoDisposed);
  const step2Sent = Boolean(wf.step2EmailSent);
  const calendarDay = Number(wf.calendarDay || 0);

  let step2Label = '';
  let step2Compact = '';
  if (isClosed) {
    step2Label = step2Sent
      ? `Sent${wf.lastSentPhtDate ? ` (${formatShortManilaDate(wf.lastSentPhtDate) || wf.lastSentPhtDate})` : ''}`
      : 'Closed before Step 2';
    step2Compact = '';
  } else if (!wf.followUpEnabled) {
    step2Label = 'Paused (10-Day SLA OFF)';
    step2Compact = '10-Day SLA OFF';
  } else if (step2Sent) {
    const sentShort = formatShortManilaDate(wf.lastSentPhtDate) || wf.lastSentPhtDate || '';
    step2Label = sentShort ? `Sent ${sentShort} (once)` : 'Sent (once)';
    step2Compact = sentShort ? `Step 2 sent ${sentShort}` : 'Step 2 sent';
  } else if (!autoEnabled) {
    step2Label = 'Manual only (Auto-Send OFF)';
    step2Compact = 'Auto-Send OFF';
  } else if (calendarDay === 0) {
    step2Label = day1Short ? `${day1Short}, ${sendTimeLabel}` : `Day 1 at ${sendTimeLabel}`;
    step2Compact = day1Short ? `Step 2: ${day1Short} ${sendTimeLabel.replace(' PHT', '')}` : `Step 2: Day 1`;
  } else {
    step2Label = `Due today (${sendTimeLabel})`;
    step2Compact = `Step 2 due ${sendTimeLabel.replace(' PHT', '')}`;
  }

  let autoDisposeLabel = '';
  let autoDisposeCompact = '';
  if (isAutoDisposed) {
    autoDisposeLabel = 'Auto-Disposed (>10 days)';
    autoDisposeCompact = 'Auto-Disposed';
  } else if (isClosed) {
    autoDisposeLabel = 'Stopped (Case Closed)';
    autoDisposeCompact = '';
  } else if (!wf.followUpEnabled) {
    autoDisposeLabel = 'Paused (SLA OFF)';
    autoDisposeCompact = '';
  } else if (wf.isExpiredAfter10Days) {
    autoDisposeLabel = `Overdue — pending next check (${sendTimeLabel})`;
    autoDisposeCompact = 'Auto-Dispose overdue';
  } else if (day11Short) {
    autoDisposeLabel = `After ${day10Short} (${day11Short}, ${sendTimeLabel})`;
    autoDisposeCompact = `Auto-Dispose: ${day11Short}`;
  } else {
    autoDisposeLabel = `After Day 10 (${sendTimeLabel})`;
    autoDisposeCompact = 'Auto-Dispose: Day 11';
  }

  return {
    autoEnabled,
    sendTimeLabel,
    day1Short,
    day10Short,
    day11Short,
    step2Label,
    step2Compact,
    autoDisposeLabel,
    autoDisposeCompact
  };
}

/**
 * Zero-egress React hook subscribing to synchronously cached external email delivery
 * settings and 10-day SLA schedule config. Never issues Supabase queries.
 */
export function useExternalEmailDeliveryStatus(isTestMode = false) {
  const [extConfig, setExtConfig] = useState(() =>
    notificationService.getExternalEmailConfig(Boolean(isTestMode))
  );
  const [followUpConfig, setFollowUpConfig] = useState(() =>
    notificationService.getDailyFollowUpConfig()
  );

  useEffect(() => {
    const sync = () => {
      setExtConfig(notificationService.getExternalEmailConfig(Boolean(isTestMode)));
      setFollowUpConfig(notificationService.getDailyFollowUpConfig());
    };
    sync();
    window.addEventListener(SETTINGS_SYNC_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SETTINGS_SYNC_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [isTestMode]);

  return { extConfig, followUpConfig };
}
