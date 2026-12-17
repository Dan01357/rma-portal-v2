import React, { useEffect, useState } from 'react';
import { 
  Clock, 
  Tag, 
  Receipt, 
  User,
  Truck,
  Box,
  Layers,
  Mail,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { formatFourChoiceOutcome, formatDateTimeYmdHm, doesCreditMemoLinkReport, resolveReorderStatus } from '../utils/rmaHelpers';
import { catalogService } from '../services/catalogService';

export default function RMATimelineAudit({ 
  report, 
  creditMemosList = [] 
}) {
  const [lazyAuditTrail, setLazyAuditTrail] = useState(null);

  useEffect(() => {
    setLazyAuditTrail(null);
    if (!report?.id || report.audit_trail !== undefined) return;

    let cancelled = false;
    catalogService.getReportHeavyDetails(report.id).then((details) => {
      if (!cancelled && details && Array.isArray(details.audit_trail)) {
        setLazyAuditTrail(details.audit_trail);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [report?.id, report?.audit_trail]);

  if (!report) return null;

  const outcome = formatFourChoiceOutcome(report);
  const reorderInfo = resolveReorderStatus(report);
  const pickup = report.ai_document_metadata?.supplier_pickup || {};

  // Find linked credit memo if any
  const linkedCM = creditMemosList.find(cm => doesCreditMemoLinkReport(cm, report));

  // Synthesize chronological milestones
  const events = [];

  // Milestone 1: Dock Receiving / Scan
  events.push({
    id: 'intake',
    title: 'Received & Logged at Dock',
    timestamp: report.created_at,
    actor: report.reported_by || report.reporter_name || 'Reporter',
    icon: Box,
    color: 'bg-blue-500 text-white',
    details: `Product: ${report.name} • Barcode: ${report.barcode} • Qty: ${report.quantity || 1} ${report.unit_name || 'pc'}`,
    badge: 'STAGE 1: INTAKE'
  });

  // Milestone 2: SKU Catalog Assignment
  if (report.code || report.sku) {
    events.push({
      id: 'sku',
      title: `SKU Assigned: ${report.code || report.sku}`,
      timestamp: report.updated_at || report.created_at,
      actor: report.inspected_by || 'Admin / Quick Process',
      icon: Tag,
      color: 'bg-indigo-500 text-white',
      details: report.rma_type === 'supplier_outbound'
        ? `Matched to catalog • Supplier: ${report.supplier_name || 'Pending Assignment'} • Unit Price: ₱${Number(report.price || 0).toFixed(2)}`
        : `Matched to catalog • Unit Price: ₱${Number(report.price || 0).toFixed(2)}`,
      badge: 'STAGE 2: CATALOG'
    });
  }

  // Milestone 3: 4-Choice Outcome & Driver Pickup
  if (outcome.hasDecision) {
    events.push({
      id: 'four_choice',
      title: outcome.label,
      timestamp: outcome.timestamp || report.inspected_at || report.updated_at || report.created_at,
      actor: pickup.processed_by || report.ai_document_metadata?.simple_rtv_updated_by || report.inspected_by || 'Warehouse Staff',
      icon: outcome.isPickedUp ? Truck : Layers,
      color: outcome.isPickedUp ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-white',
      details: outcome.isPickedUp
        ? `Driver: ${pickup.driver_name || 'N/A'} • Plate: ${pickup.truck_plate || 'N/A'}${outcome.claimNumber ? ` • Claim: ${outcome.claimNumber}` : ''}`
        : `Supplier: ${pickup.supplier_name || report.supplier_name || 'Pending Assignment'}`,
      badge: 'STAGE 3: 4-CHOICE OUTCOME'
    });
  }

  // Parallel Milestone: Replacement PO / Reorder Tracking (independent from 4-Choice & 10-day SLA)
  if (reorderInfo.isReordered) {
    const reorderParts = [
      reorderInfo.poNumber ? `PO #: ${reorderInfo.poNumber}` : null,
      reorderInfo.notes || null,
      `4-Choice / 10-Day SLA remains independent`
    ].filter(Boolean);
    events.push({
      id: 'reorder_status',
      title: reorderInfo.poNumber ? `Replacement Reordered (PO #${reorderInfo.poNumber})` : 'Replacement Reordered',
      timestamp: reorderInfo.reorderedAt || report.updated_at || report.created_at,
      actor: reorderInfo.reorderedBy || 'Purchasing / Admin',
      icon: Box,
      color: 'bg-emerald-600 text-white',
      details: reorderParts.join(' • '),
      badge: 'REORDER STATUS: REORDERED'
    });
  }

  // Milestone 4: Finance Credit Memo Issuance
  if (linkedCM) {
    events.push({
      id: 'credit_memo',
      title: `Credit Memo Issued: #${linkedCM.credit_memo_number}`,
      timestamp: linkedCM.credit_issued_at || linkedCM.created_at,
      actor: linkedCM.credit_issued_by || 'Finance Lead',
      icon: Receipt,
      color: 'bg-emerald-500 text-white',
      details: `Approved Credit Amount: ₱${Number(linkedCM.credit_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} • Pull-Out Ref: ${linkedCM.pull_out_ref}`,
      badge: 'STAGE 4: FINANCE'
    });
  }

  // Follow-up & Closure Audit Trail Milestones (10-Day SLA reminders, IMAP edits, auto-dispose, manual close)
  const resolvedAuditTrail = Array.isArray(report.audit_trail)
    ? report.audit_trail
    : (Array.isArray(lazyAuditTrail) ? lazyAuditTrail : []);
  const auditEntries = resolvedAuditTrail;
  auditEntries.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const action = String(entry.action || '').toUpperCase();
    if (action === 'FOLLOWUP_EMAIL_SENT') {
      events.push({
        id: `followup_${idx}_${entry.timestamp || ''}`,
        title: 'Step 2 — 10-Day Pickup Window Notice Sent',
        timestamp: entry.timestamp || report.updated_at,
        actor: entry.actor || '10-Day SLA Milestone Scheduler',
        icon: Mail,
        color: 'bg-amber-600 text-white',
        details: entry.note || 'Step 2 10-day pickup window notice dispatched',
        badge: 'FOLLOWUP_EMAIL_SENT'
      });
    } else if (action === 'AUTO_DISPOSED_AFTER_10_DAYS') {
      events.push({
        id: `autodisp_${idx}_${entry.timestamp || ''}`,
        title: 'Auto-Scrapped After 10 Calendar Days',
        timestamp: entry.timestamp || report.updated_at,
        actor: entry.actor || '10-Day SLA Milestone Scheduler',
        icon: AlertTriangle,
        color: 'bg-rose-600 text-white',
        details: entry.note || '10-day SLA expired without pickup; moved to Disposal / Scrap Area',
        badge: 'AUTO_DISPOSED_AFTER_10_DAYS'
      });
    } else if (action === 'FOLLOWUP_CASE_CLOSED' || action === 'FOLLOWUP_SUPPLIER_CLOSED') {
      events.push({
        id: `closed_${idx}_${entry.timestamp || ''}`,
        title: action === 'FOLLOWUP_SUPPLIER_CLOSED' ? 'Supplier Follow-Up Case Closed' : 'RMA Case Closed',
        timestamp: entry.timestamp || report.updated_at,
        actor: entry.actor || 'Admin',
        icon: CheckCircle2,
        color: 'bg-emerald-600 text-white',
        details: entry.note || 'Follow-up SLA closed',
        badge: action
      });
    } else if (action === 'INITIAL_RMA_EMAIL_SENT' || action === 'INITIAL_RMA_EMAIL_RESENT') {
      events.push({
        id: `init_email_${idx}_${entry.timestamp || ''}`,
        title: action === 'INITIAL_RMA_EMAIL_RESENT'
          ? 'Initial RMA Alert Email Manually Resent'
          : 'Initial RMA Alert Email Sent',
        timestamp: entry.timestamp || report.updated_at,
        actor: entry.actor || (action === 'INITIAL_RMA_EMAIL_RESENT' ? 'Admin' : 'Automated New RMA Alert'),
        icon: Mail,
        color: action === 'INITIAL_RMA_EMAIL_RESENT' ? 'bg-indigo-600 text-white' : 'bg-blue-600 text-white',
        details: entry.note || entry.notes || 'Initial RMA alert email dispatched',
        badge: action
      });
    } else if (action === 'INITIAL_RMA_EMAIL_FAILED' || action === 'INITIAL_RMA_EMAIL_RESEND_FAILED') {
      events.push({
        id: `init_email_fail_${idx}_${entry.timestamp || ''}`,
        title: action === 'INITIAL_RMA_EMAIL_RESEND_FAILED'
          ? 'Manual Initial RMA Email Resend Failed'
          : 'Initial RMA Alert Email Delivery Failed',
        timestamp: entry.timestamp || report.updated_at,
        actor: entry.actor || (action === 'INITIAL_RMA_EMAIL_RESEND_FAILED' ? 'Admin' : 'Automated New RMA Alert'),
        icon: AlertTriangle,
        color: 'bg-rose-600 text-white',
        details: entry.note || entry.notes || entry.error || 'Initial RMA alert email delivery failed',
        badge: action
      });
    }
  });

  events.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between pb-1">
        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-blue-600" />
          RMA Audit Trail & Lifecycle Timeline
        </h4>
        <span className="text-[10px] font-bold text-slate-500">
          {events.length} Milestones Recorded
        </span>
      </div>

      <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
        {events.map((evt, idx) => {
          const IconComp = evt.icon;
          const formattedDate = evt.timestamp 
            ? `${formatDateTimeYmdHm(evt.timestamp)} PHT`
            : 'Recent';

          return (
            <div key={evt.id || idx} className="relative group">
              {/* Dot Icon */}
              <div className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-xs font-black shadow-xs ${evt.color}`}>
                <IconComp className="w-2.5 h-2.5" />
              </div>

              {/* Event Content */}
              <div className="p-3 bg-slate-50 dark:bg-slate-850 border border-slate-200/80 dark:border-slate-800 rounded-xl space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-md bg-slate-200/60 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300">
                    {evt.badge}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {formattedDate}
                  </span>
                </div>

                <div className="text-xs font-black text-slate-900 dark:text-white">
                  {evt.title}
                </div>

                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  {evt.details}
                </div>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 pt-0.5 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center gap-1 font-medium">
                  <User className="w-3 h-3" />
                  <span>Actor: <strong>{evt.actor}</strong></span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
