import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  Phone,
  ShieldAlert,
} from 'lucide-react';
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
  onEscalate,
}) {
  const [responseText, setResponseText] = useState(complaint.manager_response || '');
  const [escalationNote, setEscalationNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [localError, setLocalError] = useState('');

  const statusMeta = COMPLAINT_STATUS_META[complaint.status] || {
    label: complaint.status,
    tone: 'amber',
  };
  const mailtoHref = buildComplaintMailto(contacts, complaint);
  const isResolved = complaint.status === 'resolved';

  const handleManagerAction = (status) => {
    setLocalError('');
    if (responseText.trim().length < 3) {
      setLocalError('Please enter a brief response (at least 3 characters).');
      return;
    }
    onRespond(complaint.id, { status, manager_response: responseText.trim() });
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
    <article className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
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
          <p className="mt-0.5 text-xs text-stone-600">
            {isManager ? `${complaint.student_name} · ` : ''}
            {COMPLAINT_CATEGORY_LABELS[complaint.category] || complaint.category} · Severity:{' '}
            <span className="capitalize font-medium">{complaint.severity}</span> ·{' '}
            {formatTimestamp(complaint.created_at)}
          </p>
        </div>

        {complaint.escalation_recommended && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-1 text-xs font-semibold text-amber-800 backdrop-blur-sm">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Unresolved {complaint.hours_open}h · Escalate
          </span>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-stone-700">{complaint.description}</p>

      {complaint.manager_response && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900">
          <span className="font-semibold">Mess Manager Response:</span> {complaint.manager_response}
        </div>
      )}

      {complaint.escalation_note && (
        <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span className="font-semibold">Escalation Note:</span> {complaint.escalation_note}
        </div>
      )}

      {localError && (
        <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
          {localError}
        </p>
      )}

      {!isManager && !isResolved && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <input
            aria-label={`Escalation note for complaint ${complaint.id}`}
            type="text"
            value={escalationNote}
            onChange={(e) => setEscalationNote(e.target.value)}
            placeholder="Optional note when escalating (e.g. Issue still pending after 24h)"
            className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            {complaint.status !== 'escalated_fscw' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onEscalate(complaint.id, {
                    target: 'warden',
                    note: escalationNote.trim() || null,
                  })
                }
                className="min-h-[40px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                Escalate to Chief Warden
              </button>
            )}
            {contacts?.chief_warden_phone && (
              <a
                href={`tel:${contacts.chief_warden_phone}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3.5 text-xs font-semibold text-stone-600 backdrop-blur-md transition hover:bg-white"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                Call Warden
              </a>
            )}
            {mailtoHref && (
              <a
                href={mailtoHref}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3.5 text-xs font-semibold text-stone-600 backdrop-blur-md transition hover:bg-white"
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
                  note: escalationNote.trim() || null,
                })
              }
              className="min-h-[40px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              Escalate to FS&amp;CW Odisha
            </button>
            <button
              type="button"
              onClick={handleCopyForPortal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3.5 text-xs font-semibold text-stone-600 backdrop-blur-md transition hover:bg-white"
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
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20"
              >
                food.odisha.gov.in
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}

      {isManager && !isResolved && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <textarea
            aria-label={`Manager response for complaint ${complaint.id}`}
            rows={2}
            value={responseText}
            onChange={(e) => setResponseText(e.target.value)}
            placeholder="Write action taken or planned resolution..."
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleManagerAction('in_review')}
              className="min-h-[40px] rounded-full border border-amber-500/25 bg-amber-500/12 px-4 text-xs font-semibold text-amber-800 backdrop-blur-sm transition hover:bg-amber-500/20 disabled:opacity-50"
            >
              Mark In Review
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleManagerAction('resolved')}
              className="min-h-[40px] rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              Mark Resolved
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
