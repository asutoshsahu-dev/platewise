import { useState } from 'react';
import { Star, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { formatMealType, formatShortDate } from '../format';
import { GLASS_NEUTRAL_BTN_CLS, SEMANTIC_GREEN_SUBMIT_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';

const CATEGORIES = [
  { key: 'taste', label: 'Taste' },
  { key: 'quality', label: 'Food Quality' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'temperature', label: 'Temperature' },
  { key: 'hygiene', label: 'Hygiene' },
  { key: 'menu_preference', label: 'Menu Preference' },
];

export function RateMealModal({ token, meal, onRated, onClose }) {
  const { showToast } = useToast();
  const [overall, setOverall] = useState(0);
  const [scores, setScores] = useState({});
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e, requestClose) => {
    e.preventDefault();
    if (overall < 1 || overall > 5) {
      setError('Pick an overall star rating (1 to 5).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const payload = {
        rating: overall,
        ...Object.fromEntries(Object.entries(scores).filter(([, v]) => v >= 1 && v <= 5)),
        comment: comment.trim() || null,
      };
      const res = await api.rateMeal(token, meal.id, payload);
      showToast({ tone: 'emerald', text: 'Thanks! Anonymous meal rating saved.' });
      onRated?.(meal.id, res);
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not submit rating.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="rate-meal-title"
      maxWidth="max-w-md"
      panelClassName="pw-scrollbar max-h-[90vh] overflow-y-auto rounded-3xl border border-stone-200 bg-white p-6 shadow-xl"
    >
      {({ requestClose, closeBtnRef }) => (
        <form onSubmit={(e) => handleSubmit(e, requestClose)} className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 id="rate-meal-title" className="pw-heading text-lg font-bold text-stone-900">
                Rate Your Meal
              </h2>
              <p className="text-xs text-stone-500">
                {formatShortDate(meal.meal_date)} · {formatMealType(meal.meal_type)} · Anonymous in reports
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close rating modal"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 text-center">
            <p className="text-xs font-semibold text-stone-700">Overall Experience</p>
            <div className="mt-2 flex justify-center gap-1.5" role="radiogroup" aria-label="Overall rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={overall === star}
                  aria-label={`${star} star${star === 1 ? '' : 's'}`}
                  onClick={() => setOverall(star)}
                  className="pw-press rounded-full p-1"
                >
                  <Star
                    className={`h-8 w-8 transition-colors ${
                      star <= overall ? 'fill-amber-400 text-amber-500' : 'text-stone-300'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-stone-700">Category Ratings (optional)</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {CATEGORIES.map((cat) => (
                <div
                  key={cat.key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2"
                >
                  <span className="text-xs font-medium text-stone-700">{cat.label}</span>
                  <div className="flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-label={`${cat.label} ${n} out of 5`}
                        onClick={() => setScores((p) => ({ ...p, [cat.key]: n }))}
                        className="p-0.5"
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            n <= (scores[cat.key] || 0)
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-stone-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="rating-comment" className="block text-xs font-medium text-stone-700">
              Written Feedback (optional)
            </label>
            <textarea
              id="rating-comment"
              rows={2}
              maxLength={600}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Dalma was fresh, phulka could be warmer..."
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs text-stone-900"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              className={`min-h-[40px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`min-h-[40px] px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              {saving ? 'Submitting...' : 'Submit Rating'}
            </button>
          </div>
        </form>
      )}
    </ModalShell>
  );
}
