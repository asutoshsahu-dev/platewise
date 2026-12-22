import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, Clock, Copy, Wallet, X, XOctagon } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { useToast } from '../context/ToastContext';
import {
  ROLE_LABELS,
  TOPUP_METHOD_LABELS,
  TOPUP_STATUS_META,
  formatRupeesFromPaise,
  formatRupeesWhole,
  formatTimestamp,
  getIstDateStr,
} from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';
import { ListCardsSkeleton } from './Skeletons';

const DECLINE_PRESETS = [
  'Payment not received',
  'Invalid UTR',
  'Duplicate request',
  'Wrong amount',
];

function toneClasses(tone) {
  if (tone === 'emerald') return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800';
  if (tone === 'rose') return 'border-rose-500/25 bg-rose-500/12 text-rose-700';
  if (tone === 'amber') return 'border-amber-500/25 bg-amber-500/12 text-amber-800';
  return 'border-stone-200 bg-stone-100 text-stone-600';
}

function TopupCard({ item, busy, onApprove, onOpenDecline }) {
  const [copiedRef, setCopiedRef] = useState(false);
  const meta = TOPUP_STATUS_META[item.status] || { label: item.status, tone: 'stone' };
  const isPending = item.status === 'pending';
  const isApproved = item.status === 'approved';
  const isDeclined = item.status === 'rejected' || item.status === 'cancelled';

  const handleCopyRef = async () => {
    if (!item.reference_note) return;
    try {
      await navigator.clipboard.writeText(item.reference_note);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1600);
    } catch {
      // Clipboard optional.
    }
  };

  return (
    <article className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">{item.student_name}</h3>
            {item.student_code && (
              <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-700">
                {item.student_code}
              </span>
            )}
            {item.student_role && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  item.student_role === 'day_scholar'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {ROLE_LABELS[item.student_role] || item.student_role}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClasses(
                isDeclined ? 'stone' : meta.tone,
              )}`}
            >
              {isApproved ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : isPending ? (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <XOctagon className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {meta.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-600">
            {TOPUP_METHOD_LABELS[item.payment_method] || item.payment_method} ·{' '}
            {formatTimestamp(item.created_at)}
          </p>
          {item.reference_note && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs text-stone-700">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                UTR / Ref
              </span>
              <span className="font-mono font-semibold text-stone-900">{item.reference_note}</span>
              <button
                type="button"
                onClick={handleCopyRef}
                aria-label="Copy UPI reference"
                className="ml-1 inline-flex items-center text-stone-400 hover:text-emerald-700"
              >
                {copiedRef ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>

        <span
          className={`shrink-0 rounded-full border px-3 py-1 text-sm font-bold tabular-nums ${
            isApproved
              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
              : isPending
                ? 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                : 'border-stone-200 bg-stone-100 text-stone-400 line-through'
          }`}
        >
          {isApproved
            ? `+${formatRupeesFromPaise(item.amount_paise)}`
            : formatRupeesFromPaise(item.amount_paise)}
        </span>
      </div>

      {item.rejection_reason && (
        <p className="mt-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
          Declined reason: <strong className="text-stone-800">{item.rejection_reason}</strong>
        </p>
      )}

      {!isPending && item.reviewed_at && (
        <p className="mt-2.5 border-t border-stone-100 pt-2 text-[11px] tabular-nums text-stone-400">
          {isApproved ? 'Approved' : 'Reviewed'} by {item.reviewed_by_label || 'Manager'} ·{' '}
          {formatTimestamp(item.reviewed_at)}
        </p>
      )}

      {isPending && (
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-stone-100 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenDecline(item)}
            className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
          >
            Decline
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onApprove(item.id)}
            className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
          >
            Verify &amp; Credit {formatRupeesWhole(item.amount_paise)}
          </button>
        </div>
      )}
    </article>
  );
}

export function ManagerTopupsSection({ token, onNotificationsChange, onPendingCountChange }) {
  const { showToast } = useToast();
  const topupsKey = userCacheKey(token, 'wallet-topups');
  const initialItems = readCacheData(topupsKey);
  const [items, setItems] = useState(() => initialItems ?? []);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(() => initialItems === undefined);
  const [busyId, setBusyId] = useState(null);
  const [declineTarget, setDeclineTarget] = useState(null);
  const [declinePreset, setDeclinePreset] = useState('');
  const [declineCustom, setDeclineCustom] = useState('');
  const [declineError, setDeclineError] = useState('');

  const loadTopups = useCallback(async (signal) => {
    try {
      const data = await api.getWalletTopups(token, { signal });
      if (signal?.aborted) return;
      writeCache(topupsKey, data);
      setItems(data);
      const pending = data.filter((t) => t.status === 'pending').length;
      onPendingCountChange?.(pending);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      showToast({ tone: 'rose', text: err.message || 'Failed to load wallet top-ups.' });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, showToast, onPendingCountChange, topupsKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadTopups(controller.signal);
    return () => controller.abort();
  }, [loadTopups]);

  const handleReview = async (id, payload) => {
    setBusyId(id);
    try {
      const res = await api.reviewWalletTopup(token, id, payload);
      showToast({
        tone: payload.decision === 'approve' ? 'emerald' : 'stone',
        text:
          payload.decision === 'approve'
            ? `Credited ${res.amount_rupees} to ${res.student_name}.`
            : 'Top-up declined and student notified.',
      });
      setDeclineTarget(null);
      setDeclinePreset('');
      setDeclineCustom('');
      setDeclineError('');
      await loadTopups();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Review failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const todayKey = getIstDateStr(0);
  const summary = useMemo(() => {
    let pending = 0;
    let approvedTodayPaise = 0;
    let declined = 0;
    for (const t of items) {
      if (t.status === 'pending') pending += 1;
      if (t.status === 'rejected' || t.status === 'cancelled') declined += 1;
      if (t.status === 'approved' && t.reviewed_at && getIstDateStr(0, new Date(t.reviewed_at).getTime()) === todayKey) {
        approvedTodayPaise += Number(t.amount_paise || 0);
      }
    }
    return { pending, approvedTodayPaise, declined };
  }, [items, todayKey]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return items;
    if (statusFilter === 'declined') {
      return items.filter((t) => t.status === 'rejected' || t.status === 'cancelled');
    }
    return items.filter((t) => t.status === statusFilter);
  }, [items, statusFilter]);

  const submitDecline = (e) => {
    e.preventDefault();
    const finalReason = (declineCustom.trim() || declinePreset.trim());
    if (!finalReason) {
      setDeclineError('Pick a preset reason or write a short note.');
      return;
    }
    if (declineCustom.trim() && declineCustom.trim().length < 5) {
      setDeclineError('Custom decline note must be at least 5 characters.');
      return;
    }
    setDeclineError('');
    handleReview(declineTarget.id, { decision: 'reject', reason: finalReason });
  };

  return (
    <div className="mt-5 space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">Pending</p>
          <p className="pw-heading mt-0.5 text-2xl font-bold tabular-nums text-amber-900">
            {summary.pending}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
            Approved Today
          </p>
          <p className="pw-heading mt-0.5 text-2xl font-bold tabular-nums text-emerald-900">
            {formatRupeesWhole(summary.approvedTodayPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Declined</p>
          <p className="pw-heading mt-0.5 text-2xl font-bold tabular-nums text-stone-700">
            {summary.declined}
          </p>
        </div>
      </div>

      <GlassChips
        ariaLabel="Filter top-ups by status"
        size="sm"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { value: 'pending', label: `Pending (${summary.pending})`, tone: 'amber' },
          { value: 'approved', label: `Approved (${items.filter((t) => t.status === 'approved').length})`, tone: 'emerald' },
          { value: 'declined', label: `Declined (${summary.declined})` },
          { value: 'all', label: `All (${items.length})` },
        ]}
      />

      {loading ? (
        <ListCardsSkeleton count={2} className="mt-0" />
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <Wallet className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No top-up requests in this view.</p>
        </div>
      ) : (
        filtered.map((item) => (
          <TopupCard
            key={item.id}
            item={item}
            busy={busyId === item.id}
            onApprove={(id) => handleReview(id, { decision: 'approve' })}
            onOpenDecline={(target) => {
              setDeclineTarget(target);
              setDeclinePreset('');
              setDeclineCustom('');
              setDeclineError('');
            }}
          />
        ))
      )}

      {declineTarget && (
        <ModalShell
          onClose={() => setDeclineTarget(null)}
          ariaLabelledBy="decline-topup-title"
          maxWidth="max-w-md"
        >
          {({ requestClose }) => (
            <form onSubmit={submitDecline} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 id="decline-topup-title" className="pw-heading text-base font-bold text-stone-900">
                  Decline Top-Up ({formatRupeesWhole(declineTarget.amount_paise)})
                </h2>
                <button
                  type="button"
                  onClick={requestClose}
                  aria-label="Close modal"
                  className={`inline-flex h-9 w-9 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="text-xs text-stone-600">
                Student: <strong className="text-stone-900">{declineTarget.student_name}</strong>{' '}
                {declineTarget.student_code ? `(${declineTarget.student_code})` : ''}
              </p>

              <div className="flex flex-wrap gap-1.5">
                {DECLINE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setDeclinePreset(preset);
                      setDeclineError('');
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      declinePreset === preset
                        ? 'border-rose-300 bg-rose-50 text-rose-800'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="decline-custom" className="block text-xs font-medium text-stone-600">
                  Or custom note (min 5 characters)
                </label>
                <input
                  id="decline-custom"
                  type="text"
                  value={declineCustom}
                  onChange={(e) => {
                    setDeclineCustom(e.target.value);
                    setDeclineError('');
                  }}
                  placeholder="Explain why payment could not be verified..."
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 px-3 text-sm"
                />
              </div>

              {declineError && (
                <p role="alert" className="text-xs font-medium text-rose-700">
                  {declineError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[38px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === declineTarget.id}
                  className={`min-h-[38px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  {busyId === declineTarget.id ? 'Declining…' : 'Confirm Decline'}
                </button>
              </div>
            </form>
          )}
        </ModalShell>
      )}
    </div>
  );
}
