import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Plus, Save } from 'lucide-react';
import { api } from '../api';
import { DayTagBadge } from '../components/StatusPill';
import {
  FALLBACK_STANDARD_SCHEDULES,
  formatIstTime,
  formatMealType,
  formatRupeesFromPaise,
  getIstDateStr,
  getMealFormDefaults,
  groupMealsByDate,
  rupeesStringToPaise,
} from '../format';

function defaultDate() {
  return getIstDateStr(1);
}

export function MenuManagerPage({ token }) {
  const [meals, setMeals] = useState([]);
  const [schedules, setSchedules] = useState(FALLBACK_STANDARD_SCHEDULES);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState(() => {
    const initialDate = defaultDate();
    const defs = getMealFormDefaults(initialDate, 'lunch');
    return {
      mealDate: initialDate,
      mealType: 'lunch',
      menuItems: '',
      creditRupees: defs.creditRupees,
      guestRupees: defs.guestRupees,
      dayTag: 'normal',
      dietaryOptions: '',
      startsTime: defs.startsTime,
      endsTime: defs.endsTime,
      cutoffDate: defs.cutoffDate,
      cutoffTime: defs.cutoffTime,
    };
  });
  const [saving, setSaving] = useState(false);

  const loadMeals = useCallback(async () => {
    try {
      const [mealRows, scheduleRows] = await Promise.all([
        api.getManagerMeals(token),
        api.getStandardSchedules().catch(() => FALLBACK_STANDARD_SCHEDULES),
      ]);
      setMeals(mealRows);
      if (Array.isArray(scheduleRows) && scheduleRows.length === 4) {
        setSchedules(scheduleRows);
      }
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to load meals.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadMeals();
  }, [loadMeals]);

  const applyStandardSlot = (nextDate, nextType) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setForm((p) => ({ ...p, mealDate: nextDate, mealType: nextType }));
      return;
    }
    const defs = getMealFormDefaults(nextDate, nextType, schedules);
    setForm((p) => ({
      ...p,
      mealDate: nextDate,
      mealType: nextType,
      startsTime: defs.startsTime,
      endsTime: defs.endsTime,
      cutoffDate: defs.cutoffDate,
      cutoffTime: defs.cutoffTime,
      creditRupees: defs.creditRupees,
      guestRupees: defs.guestRupees,
    }));
  };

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
      const toIsoIst = (dateStr, timeStr) => new Date(`${dateStr}T${timeStr}:00+05:30`).toISOString();
      await api.createMeal(token, {
        meal_date: form.mealDate,
        meal_type: form.mealType,
        menu_items: form.menuItems.trim(),
        starts_at: toIsoIst(form.mealDate, form.startsTime),
        ends_at: toIsoIst(form.mealDate, form.endsTime),
        cutoff_at: toIsoIst(form.cutoffDate, form.cutoffTime),
        credit_value_paise: creditPaise,
        guest_price_paise: guestPaise,
        day_tag: form.dayTag,
        dietary_options: form.dietaryOptions.trim() || null,
      });
      setNotice({ tone: 'emerald', text: 'Meal added to schedule.' });
      setForm((p) => ({
        ...p,
        menuItems: '',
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">Menu Manager</h1>
      <p className="mt-0.5 text-sm text-stone-600">
        7-day schedule (Today + next 6 days). Publish menu items, dietary options, and holiday /
        exam-week tags for the demand forecaster.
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
              onChange={(e) => applyStandardSlot(e.target.value, form.mealType)}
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
              onChange={(e) => applyStandardSlot(form.mealDate, e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
            >
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="snacks">Evening Snacks</option>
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
              Cutoff (IST) {form.mealType === 'breakfast' ? '· Prev night' : '· Same day'}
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

        <div className="mt-3">
          <label htmlFor="m-diet-opts" className="block text-xs font-medium text-stone-600">
            Dietary Options (optional)
          </label>
          <input
            id="m-diet-opts"
            type="text"
            maxLength={120}
            placeholder="e.g. Veg · Non-Veg · Eggetarian · Jain"
            value={form.dietaryOptions}
            onChange={(e) => setForm((p) => ({ ...p, dietaryOptions: e.target.value }))}
            className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
          />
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

      <section className="mt-6 space-y-5">
        {loading ? (
          <div className="h-40 animate-pulse rounded-2xl border border-stone-200 bg-white" />
        ) : meals.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
            No meals scheduled in the next 7 days.
          </div>
        ) : (
          groupMealsByDate(meals).map((group) => (
            <div
              key={group.date}
              className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs"
            >
              <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-4 py-3">
                <h2 className="pw-heading flex items-center gap-2 text-base font-bold text-stone-900">
                  <CalendarDays className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  {group.heading}
                </h2>
                <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-xs font-medium tabular-nums text-stone-600">
                  {group.meals.length} {group.meals.length === 1 ? 'meal' : 'meals'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
                {group.meals.map((m) => (
                  <article
                    key={m.id}
                    className="rounded-xl border border-stone-200 bg-stone-50/40 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold uppercase tracking-wider text-emerald-800">
                        {formatMealType(m.meal_type)}
                      </h3>
                      <span className="text-xs font-semibold tabular-nums text-stone-700">
                        {formatRupeesFromPaise(m.credit_value_paise)} /{' '}
                        {formatRupeesFromPaise(m.guest_price_paise)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-stone-700">{m.menu_items}</p>
                    <p className="mt-1 text-xs text-stone-500">
                      Serving:{' '}
                      <span className="tabular-nums text-stone-700">
                        {formatIstTime(m.starts_at)} – {formatIstTime(m.ends_at)} IST
                      </span>{' '}
                      · Cutoff:{' '}
                      <span className="tabular-nums font-medium text-stone-700">
                        {formatIstTime(m.cutoff_at)} IST
                      </span>
                      {m.meal_type === 'breakfast' ? ' (prev night)' : ''}
                    </p>
                    {m.dietary_options && (
                      <p className="mt-1 text-xs font-medium text-emerald-700">
                        Options: {m.dietary_options}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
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
                  </article>
                ))}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
