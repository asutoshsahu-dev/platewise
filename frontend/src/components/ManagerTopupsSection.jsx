import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Wallet, XOctagon } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import {
  TOPUP_METHOD_LABELS,
  TOPUP_STATUS_META,
  formatRupeesFromPaise,
  formatTimestamp,
} from '../format';
import { SEMANTIC_GREEN_BTN_CLS, SEMANTIC_RED_BTN_CLS } from './GlassControls';
import { ListCardsSkeleton } from './Skeletons';

function toneClasses(tone) {
  if (tone === 'emerald') {
    return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800';
  }
  if (tone === 'rose') {
    return 'border-rose-500/25 bg-rose-500/12 text-rose-700';
  }
  if (tone === 'amber') {
    return 'border-amber-500/25 bg-amber-500/12 text-amber-800';
  }
  return 'border-stone-200/80 bg-stone-900/[0.04] text-stone-700';
}

function TopupCard({ item, busy, onReview }) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState('');
  const meta = TOPUP_STATUS_META[item.status] || { label: item.status, tone: 'stone' };
  const isPending = item.status === 'pending';

  const handleReject = () => {
    setLocalError('');
    if (!reason.trim()) {
      setLocalError('Please enter a reason before declining this top-up.');
      return;
    }
    onReview(item.id, { decision: 'reject', reason: reason.trim() });
  };

  return (
    <article className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">{item.student_name}</h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium backdrop-blur-sm ${toneClasses(
                meta.tone,
              )}`}
            >
              {item.status === 'approved' ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : isPending ? (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <XOctagon className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {meta.label}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-600">
            {TOPUP_METHOD_LABELS[item.payment_method] || item.payment_method} ·{' '}
            {formatTimestamp(item.created_at)}
            {item.reference_note ? ` · Ref: ${item.reference_note}` : ''}
          </p>
        </div>

        <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-3 py-1 text-sm font-bold tabular-nums text-emerald-800 backdrop-blur-sm">
          +{formatRupeesFromPaise(item.amount_paise)}
        </span>
      </div>

      {item.rejection_reason && (
        <p className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          Declined reason: {item.rejection_reason}
        </p>
      )}
      {localError && (
        <p role="alert" className="animate-fade-in-up mt-2 text-xs font-medium text-rose-700">
          {localError}
        </p>
      )}

      {isPending && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <input
            aria-label={`Rejection reason for top-up ${item.id}`}
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (required only if declining)"
            className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleReject}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
            >
              Decline
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onReview(item.id, { decision: 'approve' })}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              Verify &amp; Credit {formatRupeesFromPaise(item.amount_paise)}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export function ManagerTopupsSection({ token, onNotificationsChange }) {
  const { showToast } = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const loadTopups = useCallback(async () => {
    try {
      setItems(await api.getWalletTopups(token));
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Failed to load wallet top-ups.' });
    } finally {
      setLoading(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    loadTopups();
  }, [loadTopups]);

  const handleReview = async (id, payload) => {
    setBusyId(id);
    try {
      const res = await api.reviewWalletTopup(token, id, payload);
      showToast({
        tone: 'emerald',
        text:
          payload.decision === 'approve'
            ? `Credited ${res.amount_rupees} to ${res.student_name}'s ledger.`
            : 'Top-up request declined and student notified.',
      });
      await loadTopups();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Review failed.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mt-6 space-y-4">
      {loading ? (
        <ListCardsSkeleton count={2} className="mt-0" />
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <Wallet className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No wallet top-up requests yet.</p>
        </div>
      ) : (
        items.map((item) => (
          <TopupCard
            key={item.id}
            item={item}
            busy={busyId === item.id}
            onReview={handleReview}
          />
        ))
      )}
    </div>
  );
}
