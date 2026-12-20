import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Send, X } from 'lucide-react';
import { api } from '../api';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';
import {
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

export function TransferMealModal({ token, meal, onTransferred, onClose }) {
  const [recipientEmail, setRecipientEmail] = useState('');
  const [purpose, setPurpose] = useState('friend_eating');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await api.createTransfer(token, {
        meal_id: meal.id,
        recipient_email: recipientEmail.trim(),
        purpose,
        note: note.trim() || null,
      });
      setCreated(res);
      onTransferred?.(res);
    } catch (err) {
      setError(err.message || 'Could not transfer meal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.transfer_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="transfer-modal-title"
      maxWidth="max-w-md"
      backdropClassName="bg-stone-950/60"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Last-Minute Meal Transfer
              </p>
              <h2
                id="transfer-modal-title"
                className="pw-heading mt-0.5 text-lg font-bold text-stone-900"
              >
                Pass {formatMealType(meal.meal_type)} to a Friend
              </h2>
              <p className="text-xs text-stone-600">
                {formatShortDate(meal.meal_date)} · {formatTimeWindow(meal.starts_at, meal.ends_at)}
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close transfer modal"
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {created ? (
            <div className="animate-fade-in-up mt-5 text-center">
              <div className="mx-auto inline-flex rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs">
                <QRCodeSVG
                  value={created.transfer_code}
                  size={190}
                  level="M"
                  bgColor="#ffffff"
                  fgColor="#1c1917"
                />
              </div>
              <p className="mt-3 text-sm font-semibold text-emerald-800">
                Transferred to {created.to_user_name}
              </p>
              <p className="mt-0.5 text-xs text-stone-600">
                Code:{' '}
                <span className="font-mono font-semibold text-stone-900">
                  {created.transfer_code}
                </span>
              </p>
              <p className="mt-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
                Your friend has been notified and can scan this code from their{' '}
                <strong>My QR</strong> tab. Your original meal QR is now blocked to prevent double
                use.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  {copied ? (
                    <>
                      <Check className="pw-badge-pop h-4 w-4 text-emerald-600" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy Code
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[42px] flex-1 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <p className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.09] px-3 py-2 text-xs text-amber-800 backdrop-blur-sm">
                Cutoff has passed, so no credit refund is issued — passing your plate ensures freshly
                cooked food is not wasted.
              </p>

              <div>
                <label htmlFor="tr-email" className="block text-sm font-medium text-stone-700">
                  Friend&apos;s PlateWise Email
                </label>
                <input
                  id="tr-email"
                  type="email"
                  required
                  placeholder="e.g. student01@platewise.local"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
                />
              </div>

              <div>
                <p className="block text-sm font-medium text-stone-700">Transfer Reason</p>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={purpose === 'friend_eating'}
                    onClick={() => setPurpose('friend_eating')}
                    className={`pw-press min-h-[40px] rounded-full border px-3 text-xs font-semibold backdrop-blur-md ${
                      purpose === 'friend_eating'
                        ? 'border-stone-900 bg-stone-900 text-white shadow-xs hover:border-emerald-600 hover:bg-emerald-600'
                        : 'border-stone-200/80 bg-white/80 text-stone-600 hover:border-emerald-500/35 hover:bg-emerald-500/12 hover:text-emerald-800'
                    }`}
                  >
                    Friend opted out
                  </button>
                  <button
                    type="button"
                    aria-pressed={purpose === 'friend_guest'}
                    onClick={() => setPurpose('friend_guest')}
                    className={`pw-press min-h-[40px] rounded-full border px-3 text-xs font-semibold backdrop-blur-md ${
                      purpose === 'friend_guest'
                        ? 'border-stone-900 bg-stone-900 text-white shadow-xs hover:border-emerald-600 hover:bg-emerald-600'
                        : 'border-stone-200/80 bg-white/80 text-stone-600 hover:border-emerald-500/35 hover:bg-emerald-500/12 hover:text-emerald-800'
                    }`}
                  >
                    Friend has a guest
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="tr-note" className="block text-sm font-medium text-stone-700">
                  Optional Note
                </label>
                <input
                  id="tr-note"
                  type="text"
                  maxLength={200}
                  placeholder="Going out with lab group, enjoy!"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                >
                  {error}
                </p>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[42px] flex-1 px-4 text-sm font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {submitting ? 'Transferring...' : 'Transfer Meal'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </ModalShell>
  );
}
