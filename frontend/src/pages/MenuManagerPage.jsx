import { useCallback, useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { api } from '../api';
import { DayTagBadge, OccasionBadge } from '../components/StatusPill';
import {
  OCCASION_TAG_OPTIONS,
  formatMealType,
  formatRupeesFromPaise,
  formatShortDate,
  rupeesStringToPaise,
} from '../format';

function defaultDate() {
  return new Date(Date.now() + 86400000).toISOString().slice(0, 10);
}

export function MenuManagerPage({ token }) {
  const [meals, setMeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState({
    mealDate: defaultDate(),
    mealType: 'lunch',
    menuItems: '',
    creditRupees: '45',
    guestRupees: '60',
    dayTag: 'normal',
    occasionTag: 'none',
    occasionLabel: '',
    dietaryOptions: '',
    startsTime: '12:30',
    endsTime: '14:30',
    cutoffTime: '10:30',
  });
  const [saving, setSaving] = useState(false);

  const loadMeals = useCallback(async () => {
    try {
      setMeals(await api.getManagerMeals(token));
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to load meals.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadMeals();
  }, [loadMeals]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setNotice(null);
    const creditPaise = rupeesStringToPaise(form.creditRupees);
    const guestPaise = rupeesStringToPaise(form.guestRupees);
    if (!creditPaise || !guestPaise) {
      setNotice({ tone: 'rose', text: 'Enter valid rupee amounts (up to 2 decimal places).' });
      return;
    }
    setSaving(true);
    try {
      const toIsoUtc = (dateStr, timeStr) => new Date(`${dateStr}T${timeStr}:00`).toISOString();
      await api.createMeal(token, {
        meal_date: form.mealDate,
        meal_type: form.mealType,
        menu_items: form.menuItems.trim(),
        starts_at: toIsoUtc(form.mealDate, form.startsTime),
        ends_at: toIsoUtc(form.mealDate, form.endsTime),
        cutoff_at: toIsoUtc(form.mealDate, form.cutoffTime),
        credit_value_paise: creditPaise,
        guest_price_paise: guestPaise,
        day_tag: form.dayTag,
        occasion_tag: form.occasionTag,
        occasion_label: form.occasionLabel.trim() || null,
        dietary_options: form.dietaryOptions.trim() || null,
      });
      setNotice({ tone: 'emerald', text: 'Meal added to schedule.' });
      setForm((p) => ({
        ...p,
        menuItems: '',
        occasionTag: 'none',
        occasionLabel: '',
        dietaryOptions: '',
      }));
      await loadMeals();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not create meal.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTagUpdate = async (mealId, nextTag) => {
    setNotice(null);
    try {
      const updated = await api.updateMeal(token, mealId, { day_tag: nextTag });
      setMeals((prev) => prev.map((m) => (m.id === mealId ? updated : m)));
      setNotice({ tone: 'emerald', text: `Updated calendar tag to ${nextTag}.` });
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to update meal.' });
    }
  };

  const handleOccasionUpdate = async (mealId, nextOccasion) => {
    setNotice(null);
    try {
      const updated = await api.updateMeal(token, mealId, { occasion_tag: nextOccasion });
      setMeals((prev) => prev.map((m) => (m.id === mealId ? updated : m)));
      setNotice({ tone: 'emerald', text: 'Updated occasion tag.' });
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to update occasion tag.' });
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">Menu Manager</h1>
      <p className="mt-0.5 text-sm text-stone-600">
        7-day schedule (Today + next 6 days). Publish regular or multi-religion festival meals,
        dietary options, and calendar flags.
      </p>

      {notice && (
        <p
          role={notice.tone === 'rose' ? 'alert' : 'status'}
          className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {notice.text}
        </p>
      )}

      <form
        onSubmit={handleCreate}
        className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
      >
        <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
          <Plus className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          Add Meal to Schedule
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="m-date" className="block text-xs font-medium text-stone-600">
              Date
            </label>
            <input
              id="m-date"
              type="date"
              required
              value={form.mealDate}
              onChange={(e) => setForm((p) => ({ ...p, mealDate: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="m-type" className="block text-xs font-medium text-stone-600">
              Meal Type
            </label>
            <select
              id="m-type"
              value={form.mealType}
              onChange={(e) => setForm((p) => ({ ...p, mealType: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
            >
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="snacks">Snacks</option>
              <option value="dinner">Dinner</option>
            </select>
          </div>
          <div>
            <label htmlFor="m-credit" className="block text-xs font-medium text-stone-600">
              Rebate Credit (₹)
            </label>
            <input
              id="m-credit"
              type="text"
              required
              value={form.creditRupees}
              onChange={(e) => setForm((p) => ({ ...p, creditRupees: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="m-guest" className="block text-xs font-medium text-stone-600">
              Guest Price (₹)
            </label>
            <input
              id="m-guest"
              type="text"
              required
              value={form.guestRupees}
              onChange={(e) => setForm((p) => ({ ...p, guestRupees: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="m-cutoff" className="block text-xs font-medium text-stone-600">
              Cutoff Time
            </label>
            <input
              id="m-cutoff"
              type="time"
              required
              value={form.cutoffTime}
              onChange={(e) => setForm((p) => ({ ...p, cutoffTime: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="m-start" className="block text-xs font-medium text-stone-600">
              Serving Start
            </label>
            <input
              id="m-start"
              type="time"
              required
              value={form.startsTime}
              onChange={(e) => setForm((p) => ({ ...p, startsTime: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="m-end" className="block text-xs font-medium text-stone-600">
              Serving End
            </label>
            <input
              id="m-end"
              type="time"
              required
              value={form.endsTime}
              onChange={(e) => setForm((p) => ({ ...p, endsTime: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="m-tag" className="block text-xs font-medium text-stone-600">
              Calendar Flag
            </label>
            <select
              id="m-tag"
              value={form.dayTag}
              onChange={(e) => setForm((p) => ({ ...p, dayTag: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
            >
              <option value="normal">Normal</option>
              <option value="exam_week">Exam Week</option>
              <option value="holiday">Holiday</option>
            </select>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="m-occasion" className="block text-xs font-medium text-stone-600">
              Multi-Religion / Occasion Tag
            </label>
            <select
              id="m-occasion"
              value={form.occasionTag}
              onChange={(e) => setForm((p) => ({ ...p, occasionTag: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
            >
              {OCCASION_TAG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="m-occ-label" className="block text-xs font-medium text-stone-600">
              Occasion Label (optional)
            </label>
            <input
              id="m-occ-label"
              type="text"
              maxLength={100}
              placeholder="e.g. Eid Special / Gurpurab Langar"
              value={form.occasionLabel}
              onChange={(e) => setForm((p) => ({ ...p, occasionLabel: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="m-diet-opts" className="block text-xs font-medium text-stone-600">
              Dietary Options (optional)
            </label>
            <input
              id="m-diet-opts"
              type="text"
              maxLength={120}
              placeholder="e.g. Veg · Jain · Halal · Sattvic"
              value={form.dietaryOptions}
              onChange={(e) => setForm((p) => ({ ...p, dietaryOptions: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            aria-label="Menu items"
            type="text"
            required
            placeholder="Paneer Butter Masala, Dal Tadka, 4 Roti, Jeera Rice"
            value={form.menuItems}
            onChange={(e) => setForm((p) => ({ ...p, menuItems: e.target.value }))}
            className="min-h-[44px] flex-1 rounded-xl border border-stone-200 px-3 text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? 'Adding...' : 'Publish Meal'}
          </button>
        </div>
      </form>

      <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs font-medium uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-4 py-3">Meal</th>
                <th className="px-4 py-3">Menu</th>
                <th className="px-4 py-3 text-right">Rebate / Guest</th>
                <th className="px-4 py-3">Calendar Flag</th>
                <th className="px-4 py-3">Occasion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-stone-500">
                    Loading schedule...
                  </td>
                </tr>
              ) : (
                meals.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-stone-900">
                      {formatShortDate(m.meal_date)} · {formatMealType(m.meal_type)}
                    </td>
                    <td className="px-4 py-3 text-stone-600">
                      {m.menu_items}
                      {m.dietary_options && (
                        <p className="mt-0.5 text-xs text-emerald-700">{m.dietary_options}</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-stone-700">
                      {formatRupeesFromPaise(m.credit_value_paise)} /{' '}
                      {formatRupeesFromPaise(m.guest_price_paise)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Calendar tag for ${m.meal_date} ${m.meal_type}`}
                          value={m.day_tag}
                          onChange={(e) => handleTagUpdate(m.id, e.target.value)}
                          className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2 text-xs"
                        >
                          <option value="normal">normal</option>
                          <option value="exam_week">exam_week</option>
                          <option value="holiday">holiday</option>
                        </select>
                        <DayTagBadge tag={m.day_tag} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={`Occasion tag for ${m.meal_date} ${m.meal_type}`}
                          value={m.occasion_tag || 'none'}
                          onChange={(e) => handleOccasionUpdate(m.id, e.target.value)}
                          className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2 text-xs"
                        >
                          {OCCASION_TAG_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <OccasionBadge tag={m.occasion_tag} label={m.occasion_label} />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
