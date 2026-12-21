import { useMemo, useState } from 'react';
import { Check, Copy, HeartHandshake, MessageSquare, Share2, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { formatIstTime, formatMealType, formatShortDate } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSelect,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

const RECIPIENT_OPTIONS = [
  {
    id: 'ngo_volunteers',
    label: 'NGO Volunteers',
    targetGroup: 'ngo_volunteers',
    notePrefix: '',
    hint: 'Local food-rescue teams & community kitchens',
  },
  {
    id: 'staff_guards',
    label: 'Workers & Staff',
    targetGroup: 'staff_guards',
    notePrefix: '',
    hint: 'Hostel guards, housekeeping & campus workers',
  },
  {
    id: 'families_in_need',
    label: 'Families in Need',
    targetGroup: 'both',
    notePrefix: 'For nearby families & workers in need. ',
    hint: 'Low-income families, daily workers & NGOs',
  },
];

export function DonateFoodModal({
  token,
  meals = [],
  defaultMealId = null,
  defaultPlates = 1,
  onCreated,
  onClose,
}) {
  const { showToast } = useToast();
  const initialMealId = defaultMealId ?? meals[0]?.id ?? '';
  const [mealId, setMealId] = useState(String(initialMealId));
  const [recipientId, setRecipientId] = useState('families_in_need');
  const [plates, setPlates] = useState(String(Math.max(1, Number(defaultPlates) || 1)));
  const [pickupNote, setPickupNote] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdAlert, setCreatedAlert] = useState(null);
  const [copied, setCopied] = useState(false);

  const selectedMeal = useMemo(
    () => meals.find((m) => String(m.id) === String(mealId)) ?? null,
    [meals, mealId],
  );
  const recipient = RECIPIENT_OPTIONS.find((r) => r.id === recipientId) || RECIPIENT_OPTIONS[0];
  const startsLater =
    selectedMeal && new Date(selectedMeal.starts_at).getTime() > Date.now();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!mealId) {
      setError('Please pick a meal.');
      return;
    }
    const count = Number(plates);
    if (!Number.isInteger(count) || count <= 0 || count > 5000) {
      setError('Enter a whole number of plates between 1 and 5,000.');
      return;
    }
    const combinedNote = `${recipient.notePrefix}${pickupNote.trim()}`.trim() || null;
    setSubmitting(true);
    try {
      const alert = await api.createSurplusAlert(token, {
        meal_id: Number(mealId),
        target_group: recipient.targetGroup,
        available_plates: count,
        contact_name: contactName.trim() || null,
        contact_phone: contactPhone.trim() || null,
        pickup_note: combinedNote,
      });
      setCreatedAlert(alert);
      showToast({
        tone: 'emerald',
        text: `Donation alert ready for ${count} ${count === 1 ? 'plate' : 'plates'}.`,
      });
      onCreated?.(alert);
    } catch (err) {
      setError(err.message || 'Could not post food donation alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!createdAlert?.share_message) return;
    try {
      await navigator.clipboard.writeText(createdAlert.share_message);
      setCopied(true);
      showToast({ tone: 'emerald', text: 'Donation message copied.' });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast({ tone: 'amber', text: 'Select the message below to copy.' });
    }
  };

  const encodedMsg = encodeURIComponent(createdAlert?.share_message || '');

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="donate-food-title"
      maxWidth="max-w-lg"
      panelClassName="max-h-[90vh] overflow-y-auto rounded-3xl border border-stone-200/80 bg-white/95 p-5 shadow-xl backdrop-blur-xl sm:p-6"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-800">
                <HeartHandshake className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="donate-food-title" className="pw-heading text-lg font-bold text-stone-900">
                  Donate Food
                </h2>
                <p className="text-xs text-stone-600">
                  Share extra freshly cooked plates with NGOs, workers, or families in need.
                </p>
              </div>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close donate food modal"
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {createdAlert ? (
            <div className="animate-fade-in-up mt-5 space-y-4">
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4">
                <p className="text-sm font-bold text-emerald-900">
                  Donation alert posted for {createdAlert.available_plates}{' '}
                  {createdAlert.available_plates === 1 ? 'plate' : 'plates'}
                </p>
                <p className="mt-0.5 text-xs text-emerald-800">
                  Send this message to your NGO, worker, or community group for fast pickup.
                </p>
              </div>

              <pre className="whitespace-pre-wrap rounded-2xl border border-stone-200 bg-stone-50 p-3.5 font-sans text-xs leading-relaxed text-stone-800">
                {createdAlert.share_message}
              </pre>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  {copied ? (
                    <>
                      <Check className="pw-badge-pop h-4 w-4 text-emerald-700" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy Message
                    </>
                  )}
                </button>
                <a
                  href={`https://wa.me/?text=${encodedMsg}`}
                  target="_blank"
                  rel="noreferrer"
                  className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  WhatsApp
                </a>
                <a
                  href={`sms:?body=${encodedMsg}`}
                  className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  SMS
                </a>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[40px] px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {meals.length > 0 && (
                <div>
                  <label htmlFor="donate-meal" className="block text-xs font-semibold text-stone-700">
                    Meal Batch
                  </label>
                  <GlassSelect
                    id="donate-meal"
                    ariaLabel="Select meal batch to donate"
                    value={mealId}
                    onChange={(val) => setMealId(val)}
                    options={meals.slice(0, 20).map((m) => ({
                      value: String(m.id),
                      label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)}`,
                    }))}
                    className="mt-1.5"
                  />
                  {startsLater && (
                    <p className="mt-1.5 text-[11px] font-medium text-amber-800">
                      Serving begins at {formatIstTime(selectedMeal.starts_at)} — confirm only if extra food is ready.
                    </p>
                  )}
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-stone-700">Who needs this food?</p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {RECIPIENT_OPTIONS.map((opt) => {
                    const active = opt.id === recipientId;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRecipientId(opt.id)}
                        className={`pw-press rounded-2xl border p-3 text-left transition-colors ${
                          active
                            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-900 shadow-xs'
                            : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        <p className="text-xs font-bold">{opt.label}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-stone-500">{opt.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="donate-plates" className="block text-xs font-semibold text-stone-700">
                    Plates to Donate
                  </label>
                  <input
                    id="donate-plates"
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={plates}
                    onChange={(e) => setPlates(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums text-stone-900"
                  />
                </div>
                <div>
                  <label htmlFor="donate-contact" className="block text-xs font-semibold text-stone-700">
                    Contact Name
                  </label>
                  <input
                    id="donate-contact"
                    type="text"
                    maxLength={100}
                    placeholder="Optional"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
                  />
                </div>
                <div>
                  <label htmlFor="donate-phone" className="block text-xs font-semibold text-stone-700">
                    Phone Number
                  </label>
                  <input
                    id="donate-phone"
                    type="text"
                    maxLength={30}
                    placeholder="Optional"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="donate-note" className="block text-xs font-semibold text-stone-700">
                  Pickup Spot &amp; Time (optional)
                </label>
                <input
                  id="donate-note"
                  type="text"
                  maxLength={400}
                  placeholder="e.g. Dining Hall Gate 1, bring containers before 9:30 PM"
                  value={pickupNote}
                  onChange={(e) => setPickupNote(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
                />
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[42px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !mealId}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  <HeartHandshake className="h-4 w-4" aria-hidden="true" />
                  {submitting ? 'Posting...' : 'Post Donation Alert'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </ModalShell>
  );
}
