import { useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { formatRupeesFromPaise, rupeesStringToPaise } from '../format';
import { GlassChips } from './GlassControls';

const QUICK_AMOUNTS_RUPEES = [100, 200, 500, 1000];

export function AddBalanceModal({
  isDemo,
  currentBalancePaise,
  onClose,
  onRequestTopup,
  onDemoInstantTopup,
}) {
  const closeBtnRef = useRef(null);
  const [amountInput, setAmountInput] = useState('200');
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [referenceNote, setReferenceNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const parsedPaise = () => {
    const paise = rupeesStringToPaise(amountInput);
    if (!paise || paise < 1000 || paise > 1000000) {
      setError('Enter an amount between ₹10.00 and ₹10,000.00 (up to 2 decimal places).');
      return null;
    }
    return paise;
  };

  const handleSubmitRequest = async (event) => {
    event.preventDefault();
    setError('');
    const paise = parsedPaise();
    if (!paise) return;
    setBusy('request');
    try {
      await onRequestTopup({
        amount_paise: paise,
        payment_method: paymentMethod,
        reference_note: referenceNote.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not submit top-up request.');
    } finally {
      setBusy('');
    }
  };

  const handleDemoInstant = async () => {
    setError('');
    const paise = parsedPaise();
    if (!paise) return;
    if (paise > 500000) {
      setError('Instant demo sandbox top-up is capped at ₹5,000.00.');
      return;
    }
    setBusy('demo');
    try {
      await onDemoInstantTopup(paise);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not add demo balance.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-balance-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="add-balance-title" className="pw-heading text-lg font-bold text-stone-900">
              Add Wallet Balance
            </h2>
            <p className="mt-0.5 text-sm text-stone-600">
              Current balance:{' '}
              <span className="font-semibold tabular-nums text-stone-900">
                {formatRupeesFromPaise(currentBalancePaise)}
              </span>
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close add balance modal"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmitRequest} className="mt-4 space-y-4">
          <div>
            <label htmlFor="topup-amount" className="block text-sm font-medium text-stone-700">
              Amount (₹)
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_AMOUNTS_RUPEES.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setAmountInput(String(amt));
                    setError('');
                  }}
                  className={`min-h-[38px] rounded-full border px-3 text-xs font-semibold tabular-nums backdrop-blur-sm transition ${
                    Number(amountInput) === amt
                      ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                      : 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600 hover:bg-white/70'
                  }`}
                >
                  +₹{amt}
                </button>
              ))}
            </div>
            <input
              id="topup-amount"
              type="text"
              required
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setError('');
              }}
              placeholder="e.g. 200"
              className="mt-2 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums text-stone-900"
            />
          </div>

          <div>
            <p className="block text-sm font-medium text-stone-700">Payment Method</p>
            <GlassChips
              ariaLabel="Payment method"
              value={paymentMethod}
              onChange={setPaymentMethod}
              options={[
                { value: 'upi', label: 'UPI' },
                { value: 'cash', label: 'Cash' },
                { value: 'bank_transfer', label: 'Bank Transfer' },
              ]}
              className="mt-2"
            />
          </div>

          <div>
            <label htmlFor="topup-ref" className="block text-sm font-medium text-stone-700">
              Transaction / UTR / Receipt Reference (optional)
            </label>
            <input
              id="topup-ref"
              type="text"
              maxLength={160}
              value={referenceNote}
              onChange={(e) => setReferenceNote(e.target.value)}
              placeholder="e.g. UPI Ref 412345678901"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm text-stone-900"
            />
          </div>

          <p className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
            Credits are appended to your immutable ledger after the mess manager verifies your
            payment or cash receipt.
          </p>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy !== ''}
            className="min-h-[44px] w-full rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy === 'request'
              ? 'Submitting...'
              : 'Submit Top-Up Request for Verification'}
          </button>

          {isDemo && (
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/12 p-3 backdrop-blur-sm">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Demo Sandbox Mode (No Real Money)
              </p>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={handleDemoInstant}
                className="mt-2 min-h-[42px] w-full rounded-full border border-amber-500/25 bg-amber-500/12 px-4 text-xs font-semibold text-amber-800 backdrop-blur-sm transition hover:bg-amber-500/20 disabled:opacity-60"
              >
                {busy === 'demo' ? 'Crediting...' : `Instant Demo Top-Up (₹${amountInput || '0'})`}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
