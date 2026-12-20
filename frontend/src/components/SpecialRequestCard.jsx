import { useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  RotateCcw,
  XOctagon,
} from 'lucide-react';
import {
  REQUEST_STATUS_META,
  formatMealType,
  formatRupeesFromPaise,
  formatShortDate,
  rupeesStringToPaise,
  toTitleCase,
} from '../format';

function statusClasses(tone) {
  if (tone === 'emerald') {
    return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800 backdrop-blur-sm';
  }
  if (tone === 'amber') {
    return 'border-amber-500/25 bg-amber-500/12 text-amber-800 backdrop-blur-sm';
  }
  if (tone === 'rose') {
    return 'border-rose-500/25 bg-rose-500/12 text-rose-700 backdrop-blur-sm';
  }
  return 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600 backdrop-blur-sm';
}

function StatusIcon({ status }) {
  if (status === 'prepared' || status === 'paid') return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (status === 'preparing') return <ChefHat className="h-3.5 w-3.5" />;
  if (status === 'awaiting_payment') return <CreditCard className="h-3.5 w-3.5" />;
  if (status === 'refunded') return <RotateCcw className="h-3.5 w-3.5" />;
  if (status === 'rejected' || status === 'cancelled') return <XOctagon className="h-3.5 w-3.5" />;
  return <Clock className="h-3.5 w-3.5" />;
}

export function SpecialRequestCard({
  req,
  isManager,
  walletBalance,
  busy,
  onPay,
  onCancel,
  onDecide,
  onFulfill,
}) {
  const [priceInput, setPriceInput] = useState('80');
  const [managerNote, setManagerNote] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState('');

  const meta = REQUEST_STATUS_META[req.status] || { label: req.status, tone: 'stone' };
  const cannotAfford =
    req.status === 'awaiting_payment' &&
    req.price_paise != null &&
    walletBalance != null &&
    walletBalance < req.price_paise;

  const handleAccept = () => {
    setLocalError('');
    const paise = rupeesStringToPaise(priceInput);
    if (!paise) {
      setLocalError('Enter a valid price in rupees (e.g. 80 or 75.50).');
      return;
    }
    onDecide(req.id, {
      decision: 'accept',
      price_paise: paise,
      manager_note: managerNote.trim() || null,
    });
  };

  const handleReject = () => {
    setLocalError('');
    if (!reason.trim()) {
      setLocalError('Please provide a reason before declining this request.');
      return;
    }
    onDecide(req.id, { decision: 'reject', reason: reason.trim() });
  };

  const handleNotPrepared = () => {
    setLocalError('');
    if (!reason.trim()) {
      setLocalError('Please explain why the meal was not prepared to process the refund.');
      return;
    }
    onFulfill(req.id, { action: 'not_prepared', reason: reason.trim() });
  };

  return (
    <article className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">
              {toTitleCase(req.dish_name)}
            </h3>
            <span
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusClasses(
                meta.tone,
              )}`}
            >
              <StatusIcon status={req.status} />
              {meta.label}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-600">
            {isManager ? `${req.student_name} · ` : ''}
            {formatShortDate(req.meal_date)} · {formatMealType(req.meal_type)}
          </p>
        </div>
        {req.price_paise != null && (
          <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-3 py-1 text-sm font-bold tabular-nums text-emerald-800 backdrop-blur-sm">
            {formatRupeesFromPaise(req.price_paise)}
          </span>
        )}
      </div>

      {req.notes && <p className="mt-2.5 text-sm text-stone-600">Note: {req.notes}</p>}
      {req.manager_note &&
        !(
          ['paid', 'preparing', 'prepared', 'refunded'].includes(req.status) &&
          /pay to confirm/i.test(req.manager_note)
        ) && (
          <p className="mt-1.5 text-xs text-stone-600">Kitchen note: {req.manager_note}</p>
        )}
      {req.rejection_reason && (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          Declined reason: {req.rejection_reason}
        </p>
      )}
      {req.not_prepared_reason && (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          Not prepared — {req.not_prepared_reason}.{' '}
          {req.price_paise != null && (
            <span className="font-bold">
              Refunded {formatRupeesFromPaise(req.price_paise)} to wallet.
            </span>
          )}
        </p>
      )}
      {localError && (
        <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
          {localError}
        </p>
      )}

      {!isManager && req.status === 'awaiting_payment' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
          {cannotAfford ? (
            <p className="text-xs font-medium text-rose-700">
              Insufficient wallet credits ({formatRupeesFromPaise(walletBalance)} available). Skip
              a meal first to earn credits.
            </p>
          ) : (
            <p className="text-xs text-stone-600">
              Approved by manager — pay now to start kitchen preparation.
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancel(req.id)}
              className="min-h-[40px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || cannotAfford}
              onClick={() => onPay(req.id)}
              className="min-h-[40px] rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              Pay {formatRupeesFromPaise(req.price_paise)}
            </button>
          </div>
        </div>
      )}

      {!isManager && req.status === 'pending_approval' && (
        <div className="mt-3 flex justify-end border-t border-stone-100 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onCancel(req.id)}
            className="min-h-[38px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
          >
            Cancel Request
          </button>
        </div>
      )}

      {isManager && req.status === 'pending_approval' && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              aria-label={`Price in rupees for ${req.dish_name}`}
              type="text"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="Price (₹), e.g. 80"
              className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
            />
            <input
              aria-label={`Kitchen note for ${req.dish_name}`}
              type="text"
              value={managerNote}
              onChange={(e) => setManagerNote(e.target.value)}
              placeholder="Optional note on approval"
              className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <input
            aria-label={`Rejection reason for ${req.dish_name}`}
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (required only if declining)"
            className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleReject}
              className="min-h-[40px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              Decline
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleAccept}
              className="min-h-[40px] rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              Accept &amp; Request Payment
            </button>
          </div>
        </div>
      )}

      {isManager && (req.status === 'paid' || req.status === 'preparing') && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <input
            aria-label={`Why not prepared for ${req.dish_name}`}
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason if meal cannot be prepared (required for refund)"
            className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleNotPrepared}
              className="min-h-[40px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              Not Prepared &amp; Refund
            </button>
            {req.status === 'paid' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onFulfill(req.id, { action: 'preparing' })}
                className="min-h-[40px] rounded-full border border-amber-500/25 bg-amber-500/12 px-4 text-xs font-semibold text-amber-800 backdrop-blur-sm transition hover:bg-amber-500/20 disabled:opacity-50"
              >
                Start Preparing
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onFulfill(req.id, { action: 'prepared' })}
              className="min-h-[40px] rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              Mark Prepared
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
