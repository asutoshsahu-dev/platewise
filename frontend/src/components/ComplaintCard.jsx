import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MessageSquarePlus,
  Phone,
  ShieldAlert,
  Star,
} from 'lucide-react';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_AMBER_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { Collapsible } from './Collapsible';
import {
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_STATUS_META,
  buildComplaintMailto,
  formatTimestamp,
} from '../format';

function statusBadgeClasses(tone) {
  if (tone === 'emerald') {
    return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800 backdrop-blur-sm';
  }
  if (tone === 'rose') {
    return 'border-rose-500/25 bg-rose-500/12 text-rose-700 backdrop-blur-sm';
  }
  return 'border-amber-500/25 bg-amber-500/12 text-amber-800 backdrop-blur-sm';
}

export function ComplaintCard({
  complaint,
  contacts,
  isManager,
  busy,
  onRespond,
  onResolve,
  onEscalate,
}) {
  const [responseText, setResponseText] = useState('');
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [followUpNote, setFollowUpNote] = useState('');
  const [resolutionRating, setResolutionRating] = useState(0);
  const [copied, setCopied] = useState(false);
  const [localError, setLocalError] = useState('');

  const statusMeta = COMPLAINT_STATUS_META[complaint.status] || {
    label: complaint.status,
    tone: 'amber',
  };
  const mailtoHref = buildComplaintMailto(contacts, complaint);
  const isResolved = complaint.status === 'resolved';
  const daysOpen = Number(complaint.days_open ?? 0);
  const slaRemaining = Number(complaint.sla_days_remaining ?? 7);
  const isOverdue = Boolean(complaint.is_overdue || complaint.status === 'escalated_overdue');

  const handleManagerAction = (status) => {
    setLocalError('');
    if (responseText.trim().length < 3) {
      setLocalError('Please enter a brief response (at least 3 characters).');
      return;
    }
    onRespond(complaint.id, { status, manager_response: responseText.trim() });
    setResponseText('');
  };

  const handleFollowUpSubmit = () => {
    setLocalError('');
    if (followUpNote.trim().length < 3) {
      setLocalError('Please add a short note explaining why this is not resolved yet.');
      return;
    }
    onResolve(complaint.id, { action: 'follow_up', note: followUpNote.trim() });
    setFollowUpNote('');
    setFollowUpOpen(false);
  };

  const handleCopyForPortal = async () => {
    const summary = [
      `Complaint #${complaint.id}: ${complaint.title}`,
      `Category: ${COMPLAINT_CATEGORY_LABELS[complaint.category] || complaint.category}`,
      `Severity: ${complaint.severity}`,
      `Description: ${complaint.description}`,
      complaint.manager_response ? `Mess Response: ${complaint.manager_response}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-xs sm:p-6 ${
        isOverdue && !isResolved
          ? 'border-rose-300 ring-1 ring-rose-500/15'
          : 'border-stone-200'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">
              #{complaint.id} · {complaint.title}
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClasses(
                statusMeta.tone,
              )}`}
            >
              {isResolved ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : complaint.status.startsWith('escalated_') ? (
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {statusMeta.label}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
            {isManager && (
              <span className="font-semibold text-stone-800">{complaint.student_name}</span>
            )}
            <span>
              {isManager ? '· ' : ''}
              {COMPLAINT_CATEGORY_LABELS[complaint.category] || complaint.category}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                complaint.severity === 'urgent'
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : complaint.severity === 'high'
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-stone-200 bg-stone-50 text-stone-600'
              }`}
            >
              {complaint.severity}
            </span>
            <span className="tabular-nums text-stone-500">
              · {formatTimestamp(complaint.created_at)}
            </span>
          </div>
        </div>

        {!isResolved && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums backdrop-blur-sm ${
              isOverdue
                ? 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                : slaRemaining <= 2
                  ? 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                  : 'border-stone-200 bg-stone-900/[0.04] text-stone-600'
            }`}
          >
            {isOverdue ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Overdue {daysOpen}d · 7d SLA breached
              </>
            ) : (
              <>
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Open {daysOpen}d · {slaRemaining}d left
              </>
            )}
          </span>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-stone-700">{complaint.description}</p>

      {complaint.manager_response && (
        <div className="mt-3 rounded-xl border border-amber-200/90 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="font-semibold">Mess Manager Update</span>
            <span className="text-[10px] tabular-nums text-amber-800/80">
              {formatTimestamp(complaint.updated_at)}
            </span>
          </div>
          <p className="mt-0.5">{complaint.manager_response}</p>
        </div>
      )}

      {complaint.escalation_note && (
        <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span className="font-semibold">Notes &amp; Escalation:</span> {complaint.escalation_note}
        </div>
      )}

      {Array.isArray(complaint.escalation_logs) && complaint.escalation_logs.length > 0 && (
        <div className="mt-3 rounded-xl border border-stone-200/80 bg-stone-50 px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            Escalation Audit Log
          </p>
          <ul className="mt-1.5 space-y-1">
            {complaint.escalation_logs.map((entry) => (
              <li key={entry.id} className="text-xs text-stone-700">
                <span className="font-medium tabular-nums text-stone-500">
                  {formatTimestamp(entry.created_at)}
                </span>{' '}
                - {entry.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {localError && (
        <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
          {localError}
        </p>
      )}

      {/* Student Controls: Confirm Resolution / Follow Up + Optional Escalation */}
      {!isManager && !isResolved && (
        <div className="mt-5 space-y-4 border-t border-stone-100 pt-5">
          <div className="rounded-xl border border-stone-200/80 bg-stone-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium leading-relaxed text-stone-700">
                Verify the fix before marking Resolved.
              </p>
              <div className="flex items-center gap-1" aria-label="Optional resolution satisfaction rating">
                <span className="text-[11px] text-stone-500">Rate fix:</span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={`Rate fix ${n} out of 5`}
                    onClick={() => setResolutionRating(n)}
                    className={`rounded px-1 text-xs font-bold ${
                      n <= resolutionRating ? 'text-amber-500' : 'text-stone-300 hover:text-amber-400'
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${n <= resolutionRating ? 'fill-amber-400 text-amber-500' : 'text-stone-300'}`}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(complaint.id, {
                    action: 'confirm_resolve',
                    ...(resolutionRating >= 1 ? { resolution_rating: resolutionRating } : {}),
                  })
                }
                className={`inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Confirm &amp; Resolve
              </button>
              <button
                type="button"
                disabled={busy}
                aria-expanded={followUpOpen}
                onClick={() => {
                  setLocalError('');
                  setFollowUpOpen((v) => !v);
                }}
                className={`inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold ${SEMANTIC_AMBER_BTN_CLS}`}
              >
                <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                Not Resolved / Follow Up
              </button>
            </div>
            <Collapsible open={followUpOpen}>
              <div className="mt-2.5 flex flex-col gap-2 pt-0.5 sm:flex-row">
                <input
                  type="text"
                  aria-label={`Follow-up or escalation note for complaint ${complaint.id}`}
                  value={followUpNote}
                  onChange={(e) => setFollowUpNote(e.target.value)}
                  placeholder="Optional note when escalating or explaining what still needs fixing..."
                  className="min-h-[40px] flex-1 rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleFollowUpSubmit}
                  className={`min-h-[40px] shrink-0 whitespace-nowrap px-4 text-xs font-semibold ${SEMANTIC_AMBER_BTN_CLS}`}
                >
                  Submit Follow-Up
                </button>
              </div>
            </Collapsible>
          </div>

          <div className="flex flex-wrap gap-2">
            {complaint.status !== 'escalated_fscw' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onEscalate(complaint.id, {
                    target: 'warden',
                    note: followUpNote.trim() || null,
                  })
                }
                className={`min-h-[38px] px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
              >
                Escalate to Chief Warden
              </button>
            )}
            {contacts?.chief_warden_phone && (
              <a
                href={`tel:${contacts.chief_warden_phone}`}
                className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                Call Warden
              </a>
            )}
            {mailtoHref && (
              <a
                href={mailtoHref}
                className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                Email Warden
              </a>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onEscalate(complaint.id, {
                  target: 'fscw',
                  note: followUpNote.trim() || null,
                })
              }
              className={`min-h-[38px] px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
            >
              Escalate to FS&amp;CW Odisha
            </button>
            <button
              type="button"
              onClick={handleCopyForPortal}
              className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Summary
                </>
              )}
            </button>
            {contacts?.portal_url && (
              <a
                href={contacts.portal_url}
                target="_blank"
                rel="noopener noreferrer"
                title="External government portal link: not auto-submitted by PlateWise"
                className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
              >
                food.odisha.gov.in (External)
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Manager Controls: NO "Mark Resolved": only student can close an issue */}
      {isManager && !isResolved && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <textarea
            aria-label={`Manager response for complaint ${complaint.id}`}
            rows={2}
            value={responseText}
            onChange={(e) => setResponseText(e.target.value)}
            placeholder="Post a follow-up update for the student..."
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-stone-500">
              Only students can mark Resolved.
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleManagerAction('in_review')}
                className={`min-h-[38px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Mark In Progress
              </button>
              <button
                type="button"
                disabled={busy || responseText.trim().length < 3}
                onClick={() => handleManagerAction('action_taken')}
                className={`min-h-[38px] px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                Post Update
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
