import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { formatRupeesFromPaise, rupeesStringToPaise } from '../format';
import { GlassChips, SEMANTIC_GREEN_SUBMIT_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';

const QUICK_AMOUNTS_RUPEES = [100, 200, 500, 1000];
const MESS_UPI_ID = 'platewise.mess@upi';

export function AddBalanceModal({
  currentBalancePaise,
  onClose,
  onRequestTopup,
}) {
  const [amountInput, setAmountInput] = useState('200');
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [referenceNote, setReferenceNote] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const parsedAmountPaise = rupeesStringToPaise(amountInput);
  const validAmount =
    parsedAmountPaise != null && parsedAmountPaise >= 1000 && parsedAmountPaise <= 500000;

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(MESS_UPI_ID);
      setCopiedUpi(true);
      window.setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      setCopiedUpi(false);
    }
  };

  const handleSubmitRequest = async (event, requestClose) => {
    event.preventDefault();
    setError('');
    if (!validAmount) {
      setError('Enter an amount between ₹10 and ₹5,000.');
      return;
    }
    setBusy('request');
    try {
      await onRequestTopup({
        amount_paise: parsedAmountPaise,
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

  const ctaLabel =
    busy === 'request'
      ? 'Submitting...'
      : validAmount
        ? `Request ₹${Math.round(parsedAmountPaise / 100).toLocaleString('en-IN')} Top-Up`
        : 'Submit Request';

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="add-balance-title"
      maxWidth="max-w-md"
      backdropClassName="bg-stone-950/60"
      panelClassName="pw-scrollbar max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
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
              className="pw-press inline-flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => handleSubmitRequest(e, requestClose)} className="mt-4 space-y-4">
            <div>
              <label htmlFor="topup-amount" className="block text-sm font-medium text-stone-700">
                Amount (₹10 – ₹5,000)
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
                      className={`pw-press min-h-[38px] rounded-full border px-3 text-xs font-semibold tabular-nums ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800'
                      }`}
                    >
                      + ₹{amt.toLocaleString('en-IN')}
                    </button>
                  );
                })}
              </div>
              <input
                id="topup-amount"
                type="text"
                inputMode="decimal"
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
                onChange={(next) => {
                  setPaymentMethod(next);
                  setReferenceNote('');
                  setError('');
                }}
                options={[
                  { value: 'upi', label: 'UPI' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'bank_transfer', label: 'Bank Transfer' },
                ]}
                className="mt-2"
              />
            </div>

            {paymentMethod === 'upi' && (
              <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                      Mess UPI ID
                    </p>
                    <p className="font-mono text-sm font-bold text-stone-900">{MESS_UPI_ID}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="pw-press inline-flex min-h-[34px] items-center gap-1 rounded-full border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                  >
                    {copiedUpi ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <div>
                  <label htmlFor="topup-ref" className="block text-xs font-medium text-stone-700">
                    UTR / UPI Reference (12 digits)
                  </label>
                  <input
                    id="topup-ref"
                    type="text"
                    maxLength={160}
                    value={referenceNote}
                    onChange={(e) => setReferenceNote(e.target.value)}
                    placeholder="e.g. 412345678901"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 font-mono text-sm text-stone-900"
                  />
                </div>
              </div>
            )}

            {paymentMethod === 'cash' && (
              <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <p className="text-xs font-medium text-stone-700">
                  Pay at the Mess Counter and keep your slip.
                </p>
                <div>
                  <label htmlFor="topup-ref" className="block text-xs font-medium text-stone-600">
                    Receipt No. (optional)
                  </label>
                  <input
                    id="topup-ref"
                    type="text"
                    maxLength={160}
                    value={referenceNote}
                    onChange={(e) => setReferenceNote(e.target.value)}
                    placeholder="e.g. RCP-1042"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                  />
                </div>
              </div>
            )}

            {paymentMethod === 'bank_transfer' && (
              <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs leading-relaxed text-stone-700">
                  <p className="font-semibold text-stone-900">Bank Transfer (IMPS / NEFT)</p>
                  <p className="mt-0.5">Transfer to the official Hostel Mess Account and enter your bank reference ID below.</p>
                </div>
                <div>
                  <label htmlFor="topup-ref" className="block text-xs font-medium text-stone-700">
                    Transaction Reference ID
                  </label>
                  <input
                    id="topup-ref"
                    type="text"
                    maxLength={160}
                    value={referenceNote}
                    onChange={(e) => setReferenceNote(e.target.value)}
                    placeholder="e.g. IMPS9876543210"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 font-mono text-sm text-stone-900"
                  />
                </div>
              </div>
            )}

            <p className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
              Your wallet balance updates as soon as the Mess Manager verifies your payment.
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
              {ctaLabel}
            </button>
          </form>
        </>
      )}
    </ModalShell>
  );
}
