import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, HeartHandshake, MessageSquare, Share2, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { formatIstTime, formatMealType, formatPlates, formatShortDate } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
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
    hint: 'Registered food-rescue teams & community kitchens',
  },
  {
    id: 'staff_guards',
    label: 'Workers & Staff',
    hint: 'Campus security, housekeeping & mess support staff',
  },
  {
    id: 'families_in_need',
    label: 'Families in Need',
    hint: 'Nearby households & daily-wage families',
  },
];

const FOOD_TYPE_OPTIONS = [
  { value: 'Veg', label: 'Veg', tone: 'emerald' },
  { value: 'Non-Veg', label: 'Non-Veg', tone: 'rose' },
  { value: 'Mixed', label: 'Mixed', tone: 'amber' },
];

function inferFoodType(meal) {
  const txt = `${meal?.dietary_options || ''} ${meal?.menu_items || ''}`.toLowerCase();
  const hasNonVeg = /chicken|fish|mutton|non-veg|non veg|egg/.test(txt);
  const hasVeg = /veg|paneer|dal|rice|pulao|khichdi|phulka|poha|chuda|idli/.test(txt);
  if (hasNonVeg && hasVeg) return 'Mixed';
  if (hasNonVeg) return 'Non-Veg';
  return 'Veg';
}

export function DonateFoodModal({
  token,
  user = null,
  defaultPickupGate = 'Dining Hall Gate 1',
  meals = [],
  defaultMealId = null,
  defaultPlates = 1,
  onCreated,
  onClose,
}) {
  const { showToast } = useToast();
  const initialMealId = defaultMealId ?? meals[0]?.id ?? '';
  const [mealId, setMealId] = useState(String(initialMealId));
  const [foodType, setFoodType] = useState(() =>
    inferFoodType(meals.find((m) => String(m.id) === String(initialMealId))),
  );
  const [selectedRecipients, setSelectedRecipients] = useState(['ngo_volunteers', 'families_in_need']);
  const [plates, setPlates] = useState(String(Math.max(1, Number(defaultPlates) || 1)));
  const [pickupSpot, setPickupSpot] = useState(defaultPickupGate || 'Dining Hall Gate 1');
  const [pickupBefore, setPickupBefore] = useState('10:30 PM IST');
  const [contactName, setContactName] = useState(user?.name || '');
  const [contactPhone, setContactPhone] = useState(user?.phone || '');
  const [foodSafetyChecked, setFoodSafetyChecked] = useState(false);
  const [handoverNote, setHandoverNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdAlert, setCreatedAlert] = useState(null);
  const [customShareMsg, setCustomShareMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedMeal = useMemo(
    () => meals.find((m) => String(m.id) === String(mealId)) ?? null,
    [meals, mealId],
  );

  useEffect(() => {
    if (selectedMeal) {
      setFoodType(inferFoodType(selectedMeal));
      setPickupBefore(`${formatIstTime(selectedMeal.ends_at)} IST`);
    }
  }, [selectedMeal]);

  useEffect(() => {
    if (defaultPickupGate) setPickupSpot(defaultPickupGate);
  }, [defaultPickupGate]);

  const startsLater =
    selectedMeal && new Date(selectedMeal.starts_at).getTime() > Date.now();

  const toggleRecipient = (id) => {
    setSelectedRecipients((prev) => {
      if (prev.includes(id)) {
        return prev.length === 1 ? prev : prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const deriveTargetGroup = () => {
    const hasNgo =
      selectedRecipients.includes('ngo_volunteers') || selectedRecipients.includes('families_in_need');
    const hasStaff = selectedRecipients.includes('staff_guards');
    if (hasNgo && hasStaff) return 'both';
    if (hasStaff) return 'staff_guards';
    if (selectedRecipients.includes('families_in_need') && selectedRecipients.length === 1) return 'both';
    return 'ngo_volunteers';
  };

  const bumpPlates = (delta) => {
    setPlates((prev) => String(Math.max(1, Math.min(5000, (Number(prev) || 0) + delta))));
  };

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
    const audienceNames = RECIPIENT_OPTIONS.filter((r) => selectedRecipients.includes(r.id))
      .map((r) => r.label)
      .join(', ');
    const combinedNote = [
      `Food type: ${foodType}.`,
      `For: ${audienceNames}.`,
      pickupSpot.trim() ? `Pickup spot: ${pickupSpot.trim()}.` : '',
      pickupBefore.trim() ? `Pickup before: ${pickupBefore.trim()}.` : '',
    ]
      .filter(Boolean)
      .join(' ');

    setSubmitting(true);
    try {
      const alert = await api.createSurplusAlert(token, {
        meal_id: Number(mealId),
        target_group: deriveTargetGroup(),
        available_plates: count,
        contact_name: contactName.trim() || null,
        contact_phone: contactPhone.trim() || null,
        pickup_note: combinedNote,
        food_safety_checked: Boolean(foodSafetyChecked),
        handover_note: handoverNote.trim() || null,
      });
      const richMsg = [
        `[PlateWise Food Donation] ${formatPlates(count)} available (${foodType})`,
        selectedMeal
          ? `Meal: ${formatMealType(selectedMeal.meal_type)} (${formatShortDate(selectedMeal.meal_date)}) — ${selectedMeal.menu_items}`
          : '',
        `For: ${audienceNames}`,
        `Pickup Gate: ${pickupSpot.trim() || defaultPickupGate}`,
        `Pickup Before: ${pickupBefore.trim()}`,
        contactName.trim() || contactPhone.trim()
          ? `Contact: ${[contactName.trim(), contactPhone.trim()].filter(Boolean).join(' · ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      setCreatedAlert(alert);
      setCustomShareMsg(richMsg);
      showToast({
        tone: 'emerald',
        text: `Donation alert ready for ${formatPlates(count)}.`,
      });
      onCreated?.(alert);
    } catch (err) {
      setError(err.message || 'Could not post food donation alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const shareText = customShareMsg || createdAlert?.share_message || '';
  const handleCopy = async () => {
    if (!shareText) return;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      showToast({ tone: 'emerald', text: 'Donation message copied.' });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast({ tone: 'amber', text: 'Select the message below to copy.' });
    }
  };

  const encodedMsg = encodeURIComponent(shareText);

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="donate-food-title"
      maxWidth="max-w-lg"
      panelClassName="pw-scrollbar max-h-[90vh] overflow-y-auto rounded-3xl border border-stone-200 bg-white p-5 shadow-xl sm:p-6"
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
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {createdAlert ? (
            <div className="animate-fade-in-up mt-5 space-y-4">
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4">
                <p className="text-sm font-bold text-emerald-900">
                  Donation alert posted for {formatPlates(createdAlert.available_plates)} ({foodType})
                </p>
                <p className="mt-0.5 text-xs text-emerald-800">
                  Share directly to coordinate fast pickup before {pickupBefore}.
                </p>
              </div>

              <pre className="whitespace-pre-wrap rounded-2xl border border-stone-200 bg-stone-50 p-3.5 font-sans text-xs leading-relaxed text-stone-800">
                {shareText}
              </pre>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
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
                  Share via WhatsApp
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
                <p className="mb-1.5 text-xs font-semibold text-stone-700">Food Type</p>
                <GlassChips
                  ariaLabel="Food type tag"
                  size="sm"
                  value={foodType}
                  onChange={setFoodType}
                  options={FOOD_TYPE_OPTIONS}
                />
              </div>

              <div>
                <p className="text-xs font-semibold text-stone-700">
                  Recipient Groups (select one or more)
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {RECIPIENT_OPTIONS.map((opt) => {
                    const active = selectedRecipients.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleRecipient(opt.id)}
                        className={`pw-press rounded-2xl border p-3 text-left transition-colors ${
                          active
                            ? 'border-emerald-500/40 bg-emerald-50 text-emerald-900'
                            : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <p className="text-xs font-bold">{opt.label}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-stone-500">{opt.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="donate-plates" className="block text-xs font-semibold text-stone-700">
                    Plates to Donate
                  </label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      id="donate-plates"
                      type="number"
                      min={1}
                      max={5000}
                      required
                      value={plates}
                      onChange={(e) => setPlates(e.target.value)}
                      className="min-h-[40px] w-20 rounded-xl border border-stone-200 bg-white px-2.5 text-sm font-bold tabular-nums text-stone-900"
                    />
                    {[5, 10, 20].map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() => bumpPlates(inc)}
                        className={`min-h-[36px] px-2.5 text-xs font-semibold tabular-nums ${GLASS_NEUTRAL_BTN_CLS}`}
                      >
                        +{inc}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="donate-before" className="block text-xs font-semibold text-stone-700">
                    Pickup Before
                  </label>
                  <input
                    id="donate-before"
                    type="text"
                    maxLength={40}
                    value={pickupBefore}
                    onChange={(e) => setPickupBefore(e.target.value)}
                    placeholder="e.g. 10:30 PM IST"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-900"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="donate-spot" className="block text-xs font-semibold text-stone-700">
                  Pickup Spot
                </label>
                <input
                  id="donate-spot"
                  type="text"
                  maxLength={160}
                  value={pickupSpot}
                  onChange={(e) => setPickupSpot(e.target.value)}
                  placeholder="Dining Hall Gate 1"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="donate-contact" className="block text-xs font-semibold text-stone-700">
                    Contact Name
                  </label>
                  <input
                    id="donate-contact"
                    type="text"
                    maxLength={100}
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-900"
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
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs tabular-nums text-stone-900"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                <input
                  type="checkbox"
                  checked={foodSafetyChecked}
                  onChange={(e) => setFoodSafetyChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <strong>Food Safety Handover Verified:</strong> Food is freshly cooked, covered cleanly, held at safe temperature, and safe to consume before {pickupBefore}.
                </span>
              </label>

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
