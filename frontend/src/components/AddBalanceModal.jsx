import { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { formatRupeesFromPaise, rupeesStringToPaise } from '../format';
import {
  GlassChips,
  SEMANTIC_AMBER_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

const QUICK_AMOUNTS_RUPEES = [100, 200, 500, 1000];

export function AddBalanceModal({
  isDemo,
  currentBalancePaise,
  onClose,
  onRequestTopup,
  onDemoInstantTopup,
}) {
  const [amountInput, setAmountInput] = useState('200');
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [referenceNote, setReferenceNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const parsedPaise = () => {
    const paise = rupeesStringToPaise(amountInput);
    if (!paise || paise < 1000 || paise > 1000000) {
      setError('Enter an amount between ₹10.00 and ₹10,000.00 (up to 2 decimal places).');
      return null;
    }
    return paise;
  };

  const handleSubmitRequest = async (event, requestClose) => {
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
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not submit top-up request.');
    } finally {
      setBusy('');
    }
  };

  const handleDemoInstant = async (requestClose) => {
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
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not add demo balance.');
    } finally {
      setBusy('');
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="add-balance-title"
      maxWidth="max-w-md"
      backdropClassName="bg-stone-950/60"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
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
              onClick={requestClose}
              aria-label="Close add balance modal"
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => handleSubmitRequest(e, requestClose)} className="mt-4 space-y-4">
            <div>
              <label htmlFor="topup-amount" className="block text-sm font-medium text-stone-700">
                Amount (₹)
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_AMOUNTS_RUPEES.map((amt) => {
                  const active = Number(amountInput) === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setAmountInput(String(amt));
                        setError('');
                      }}
                      className={`pw-press min-h-[38px] rounded-full border px-3 text-xs font-semibold tabular-nums backdrop-blur-sm ${
                        active
                          ? 'border-stone-900 bg-stone-900 text-white hover:border-emerald-600 hover:bg-emerald-600'
                          : 'border-stone-200/80 bg-white/80 text-stone-600 hover:border-emerald-500/35 hover:bg-emerald-500/12 hover:text-emerald-800'
                      }`}
                    >
                      +₹{amt}
                    </button>
                  );
                })}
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
                className="mt-2 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums text-stone-900 transition-colors duration-150 hover:border-stone-300"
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
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm text-stone-900 transition-colors duration-150 hover:border-stone-300"
              />
            </div>

            <p className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
              Credits are appended to your immutable ledger after the mess manager verifies your
              payment or cash receipt.
            </p>

            {error && (
              <p
                role="alert"
                className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy !== ''}
              className={`min-h-[44px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              {busy === 'request'
                ? 'Submitting...'
                : 'Submit Top-Up Request for Verification'}
            </button>

            {isDemo && (
              <div className="group rounded-2xl border border-stone-200/80 bg-stone-50 p-3 transition-colors duration-200 hover:border-amber-500/30 hover:bg-amber-500/[0.06]">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 transition-colors duration-200 group-hover:text-amber-800">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Demo Sandbox Mode (No Real Money)
                </p>
                <button
                  type="button"
                  disabled={busy !== ''}
                  onClick={() => handleDemoInstant(requestClose)}
                  className={`mt-2 min-h-[42px] w-full px-4 text-xs font-semibold ${SEMANTIC_AMBER_BTN_CLS}`}
                >
                  {busy === 'demo'
                    ? 'Crediting...'
                    : `Instant Demo Top-Up (₹${amountInput || '0'})`}
                </button>
              </div>
            )}
          </form>
        </>
      )}
    </ModalShell>
  );
}
