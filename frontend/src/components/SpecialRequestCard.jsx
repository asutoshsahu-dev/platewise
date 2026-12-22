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
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_AMBER_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

function statusToneClasses(tone) {
  if (tone === 'emerald') {
    return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800';
  }
  if (tone === 'amber') {
    return 'border-amber-500/25 bg-amber-500/12 text-amber-800';
  }
  if (tone === 'rose') {
    return 'border-rose-500/25 bg-rose-500/12 text-rose-700';
  }
  return 'border-stone-200/80 bg-stone-900/[0.04] text-stone-700';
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
  const [confirmCancel, setConfirmCancel] = useState(false);

  const isExpiredUnpaid =
    req.status === 'awaiting_payment' &&
    new Date(`${req.meal_date}T23:59:59+05:30`).getTime() < Date.now();
  const baseMeta = REQUEST_STATUS_META[req.status] || { label: req.status, tone: 'stone' };
  const meta = isExpiredUnpaid
    ? { label: 'Expired · Unpaid', tone: 'stone' }
    : isManager && req.status === 'awaiting_payment'
      ? { label: 'Awaiting Payment', tone: 'amber' }
      : baseMeta;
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
    <article className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">
              {toTitleCase(req.dish_name)}
            </h3>
            <span
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm ${statusToneClasses(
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
          <span className="shrink-0 whitespace-nowrap rounded-full border border-stone-200/80 bg-stone-100 px-3 py-1 text-sm font-bold tabular-nums text-stone-900">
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
        <p role="alert" className="animate-fade-in-up mt-2 text-xs font-medium text-rose-700">
          {localError}
        </p>
      )}

      {!isManager && req.status === 'awaiting_payment' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
          {cannotAfford ? (
            <p className="text-xs font-medium leading-relaxed text-rose-700">
              Low balance ({formatRupeesFromPaise(walletBalance)}). Skip a meal for credits.
            </p>
          ) : (
            <p className="text-xs text-stone-600">Ready to cook once paid.</p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmCancel(true)}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || cannotAfford || isExpiredUnpaid}
              onClick={() => onPay(req.id)}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              {isExpiredUnpaid ? 'Expired' : `Pay ${formatRupeesFromPaise(req.price_paise)}`}
            </button>
          </div>
        </div>
      )}

      {!isManager && req.status === 'pending_approval' && (
        <div className="mt-3 flex justify-end border-t border-stone-100 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmCancel(true)}
            className={`min-h-[38px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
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
              className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm tabular-nums transition-colors duration-150 hover:border-stone-300"
            />
            <input
              aria-label={`Kitchen note for ${req.dish_name}`}
              type="text"
              value={managerNote}
              onChange={(e) => setManagerNote(e.target.value)}
              placeholder="Optional note on approval"
              className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
            />
          </div>
          <input
            aria-label={`Rejection reason for ${req.dish_name}`}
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
              onClick={handleAccept}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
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
            className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleNotPrepared}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
            >
              Not Prepared &amp; Refund
            </button>
            {req.status === 'paid' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onFulfill(req.id, { action: 'preparing' })}
                className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_AMBER_BTN_CLS}`}
              >
                Start Preparing
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onFulfill(req.id, { action: 'prepared' })}
              className={`min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              Mark Prepared
            </button>
          </div>
        </div>
      )}
      {confirmCancel && (
        <ModalShell
          onClose={() => setConfirmCancel(false)}
          ariaLabelledBy={`cancel-req-${req.id}`}
          maxWidth="max-w-sm"
        >
          {({ requestClose }) => (
            <div className="space-y-4">
              <h3 id={`cancel-req-${req.id}`} className="pw-heading text-base font-bold text-stone-900">
                Cancel this request?
              </h3>
              <p className="text-sm text-stone-600">
                &ldquo;{toTitleCase(req.dish_name)}&rdquo; for {formatShortDate(req.meal_date)} will be cancelled.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[38px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Keep
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmCancel(false);
                    onCancel(req.id);
                  }}
                  className={`min-h-[38px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  Cancel Request
                </button>
              </div>
            </div>
          )}
        </ModalShell>
      )}
    </article>
  );
}
