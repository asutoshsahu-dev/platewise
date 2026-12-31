import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Plus, RefreshCw, Save, SlidersHorizontal, Vote, X } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { InlineErrorBanner } from '../components/InlineErrorBanner';
import { MealSlotBadge } from '../components/MealCard';
import { ModalShell } from '../components/ModalShell';
import { MenuSkeleton } from '../components/Skeletons';
import { DayTagBadge } from '../components/StatusPill';
import { useToast } from '../context/ToastContext';
import {
  FALLBACK_STANDARD_SCHEDULES,
  addDaysToDateStr,
  formatCompactDayLabel,
  formatDayTagLabel,
  formatIstTime,
  formatMealType,
  formatRupeesWhole,
  formatShortDate,
  getIstDateStr,
  getMealFormDefaults,
  groupMealsByDate,
  rupeesStringToPaise,
} from '../format';

const PRESET_MODES = [
  { value: 'normal', label: 'Regular Weekly', tone: 'emerald' },
  { value: 'exam_week', label: 'Exam Week', tone: 'amber' },
  { value: 'festive_special', label: 'Festive / Campus Special', tone: 'emerald' },
  { value: 'holiday', label: 'Holiday', tone: 'amber' },
];

const DIET_TAG_CHIPS = [
  { value: 'veg', label: 'Veg' },
  { value: 'egg', label: 'Egg' },
  { value: 'non_veg', label: 'Non-Veg' },
  { value: 'veg_non_veg', label: 'Veg / Non-Veg' },
];

export function MenuManagerPage({ token }) {
  const { showToast } = useToast();
  const menuCacheKey = userCacheKey(token, 'manager-meals:upcoming_7');
  const initialMeals = readCacheData(menuCacheKey);
  const [meals, setMeals] = useState(() => initialMeals ?? []);
  const [schedules, setSchedules] = useState(FALLBACK_STANDARD_SCHEDULES);
  const [loading, setLoading] = useState(() => initialMeals === undefined);
  const [loadError, setLoadError] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [dayFilter, setDayFilter] = useState('all');

  const [presetMode, setPresetMode] = useState('normal');
  const [presetScope, setPresetScope] = useState('day');
  const [presetDate, setPresetDate] = useState(() => getIstDateStr(1));
  const [applyingPreset, setApplyingPreset] = useState(false);

  const [pollModalMeal, setPollModalMeal] = useState(null);
  const [pollDraft, setPollDraft] = useState({
    title: '',
    autoApply: true,
    windowHours: '24',
    options: [
      { label: '', diet_tag: 'veg' },
      { label: '', diet_tag: 'veg' },
      { label: '', diet_tag: 'veg' },
    ],
  });
  const [linkingPoll, setLinkingPoll] = useState(false);

  const [form, setForm] = useState(() => {
    const initialDate = getIstDateStr(1);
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

  const loadMeals = useCallback(
    async (signal) => {
      setLoadError('');
      try {
        const [mealRows, scheduleRows] = await Promise.all([
          api.getManagerMeals(token, 'upcoming_7', { signal }),
          api.getStandardSchedules().catch(() => FALLBACK_STANDARD_SCHEDULES),
        ]);
        if (signal?.aborted) return;
        writeCache(menuCacheKey, mealRows);
        setMeals(mealRows);
        if (mealRows.length === 0) {
          setShowCreateForm(true);
        }
        if (Array.isArray(scheduleRows) && scheduleRows.length === 4) {
          setSchedules(scheduleRows);
        }
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        const msg = err.message || 'Failed to load meals.';
        setLoadError(msg);
        showToast({ tone: 'rose', text: msg });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, showToast, menuCacheKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadMeals(controller.signal);
    return () => controller.abort();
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

  const handleApplyPreset = async () => {
    setApplyingPreset(true);
    try {
      await api.applyMenuPreset(token, {
        mode: presetMode,
        scope: presetScope,
        target_date: presetDate,
      });
      showToast({
        tone: 'emerald',
        text: `Applied ${formatDayTagLabel(presetMode) || 'Regular Weekly'} menu to ${
          presetScope === 'week' ? `7 days from ${formatShortDate(presetDate)}` : formatShortDate(presetDate)
        }.`,
      });
      await loadMeals();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not apply menu preset.' });
    } finally {
      setApplyingPreset(false);
    }
  };

  const handleDayTagChange = async (groupMeals, nextTag) => {
    try {
      await Promise.all(groupMeals.map((m) => api.updateMeal(token, m.id, { day_tag: nextTag })));
      setMeals((prev) =>
        prev.map((m) => (m.meal_date === groupMeals[0].meal_date ? { ...m, day_tag: nextTag } : m)),
      );
      showToast({
        tone: 'emerald',
        text: `Updated ${formatShortDate(groupMeals[0].meal_date)} tag to ${formatDayTagLabel(nextTag) || 'Regular'}.`,
      });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not update day tag.' });
    }
  };

  const openPollLinkModal = (meal) => {
    setPollModalMeal(meal);
    setPollDraft({
      title: `${formatShortDate(meal.meal_date)} ${formatMealType(meal.meal_type)}: Student's Choice`,
      autoApply: true,
      windowHours: '24',
      options: [
        { label: meal.menu_items.split('+')[0]?.trim() || meal.menu_items, diet_tag: 'veg' },
        { label: '', diet_tag: 'veg' },
        { label: '', diet_tag: 'veg_non_veg' },
      ],
    });
  };

  const handleLinkPollSubmit = async (e) => {
    e.preventDefault();
    if (!pollModalMeal) return;
    const validOptions = pollDraft.options
      .map((o) => ({ label: o.label.trim(), diet_tag: o.diet_tag || null }))
      .filter((o) => o.label);
    if (validOptions.length < 2) {
      showToast({ tone: 'rose', text: 'Enter at least 2 poll options.' });
      return;
    }
    setLinkingPoll(true);
    try {
      const openMs = Date.now();
      const isTomorrow = pollModalMeal.meal_date === getIstDateStr(1);
      const spec = schedules.find((s) => s.meal_type === pollModalMeal.meal_type) || FALLBACK_STANDARD_SCHEDULES[2];
      const stdOpenIso = `${addDaysToDateStr(pollModalMeal.meal_date, spec.poll_open_day_offset)}T${spec.poll_open_time}:00+05:30`;
      const stdCloseIso = `${addDaysToDateStr(pollModalMeal.meal_date, spec.poll_close_day_offset)}T${spec.poll_close_time}:00+05:30`;
      const useFlex = !isTomorrow || Number(pollDraft.windowHours) !== 4;

      const payload = useFlex
        ? {
            meal_date: pollModalMeal.meal_date,
            meal_type: pollModalMeal.meal_type,
            title: pollDraft.title.trim(),
            is_flex_slot: true,
            auto_apply_winner: pollDraft.autoApply,
            opens_at: new Date(openMs).toISOString(),
            closes_at: new Date(openMs + Number(pollDraft.windowHours || 24) * 3600000).toISOString(),
            options: validOptions,
          }
        : {
            meal_date: pollModalMeal.meal_date,
            meal_type: pollModalMeal.meal_type,
            title: pollDraft.title.trim(),
            is_flex_slot: false,
            auto_apply_winner: pollDraft.autoApply,
            opens_at: new Date(stdOpenIso).toISOString(),
            closes_at: new Date(stdCloseIso).toISOString(),
            options: validOptions,
          };

      await api.updateMeal(token, pollModalMeal.id, { is_poll_slot: true });
      await api.createPoll(token, payload);
      showToast({ tone: 'emerald', text: 'Poll slot linked and published!' });
      setPollModalMeal(null);
      await loadMeals();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not link poll slot.' });
    } finally {
      setLinkingPoll(false);
    }
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    const creditPaise = rupeesStringToPaise(form.creditRupees);
    const guestPaise = rupeesStringToPaise(form.guestRupees);
    if (!creditPaise || !guestPaise) {
      showToast({ tone: 'rose', text: 'Enter valid rupee amounts (up to 2 decimal places).' });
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
      showToast({ tone: 'emerald', text: 'Meal added to schedule.' });
      setShowCreateForm(false);
      setForm((p) => ({ ...p, menuItems: '', dietaryOptions: '' }));
      await loadMeals();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not create meal.' });
    } finally {
      setSaving(false);
    }
  };

  const grouped = groupMealsByDate(meals);
  const visibleGroups = dayFilter === 'all' ? grouped : grouped.filter((g) => g.date === dayFilter);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Menu Schedule
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Switch Regular, Exam Week, or Festive presets and link weekly Flex Poll Slots.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadMeals()}
            aria-label="Refresh schedule"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showCreateForm ? 'Hide Form' : 'Add Meal'}
          </button>
        </div>
      </div>

      <InlineErrorBanner message={loadError} onRetry={() => loadMeals()} className="mt-4" />

      {/* Preset Mode Switcher (Regular / Exam Week / Festive / Campus Special) */}
      <section className="mt-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <SlidersHorizontal className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Menu Mode Preset Switcher
          </h2>
          <span className="text-xs text-stone-500">
            Odisha + Gen Z balanced menu · Veg always included
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-xs font-medium text-stone-600">Preset Mode</p>
            <GlassChips
              ariaLabel="Menu mode preset"
              value={presetMode}
              onChange={setPresetMode}
              size="sm"
              options={PRESET_MODES}
            />
          </div>
          <div>
            <label htmlFor="preset-date" className="block text-xs font-medium text-stone-600">
              Start / Target Date
            </label>
            <input
              id="preset-date"
              type="date"
              value={presetDate}
              onChange={(e) => setPresetDate(e.target.value)}
              className="mt-1 min-h-[38px] rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-semibold tabular-nums text-stone-900"
            />
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-stone-600">Apply To</p>
            <GlassChips
              ariaLabel="Preset scope"
              value={presetScope}
              onChange={setPresetScope}
              size="sm"
              options={[
                { value: 'day', label: '1 Day' },
                { value: 'week', label: 'Full Week' },
              ]}
            />
          </div>
          <button
            type="button"
            disabled={applyingPreset}
            onClick={handleApplyPreset}
            className={`inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {applyingPreset ? 'Applying…' : 'Apply Preset'}
          </button>
        </div>
      </section>

      <Collapsible open={showCreateForm}>
        <form
          onSubmit={handleCreate}
          className="mt-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6"
        >
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Plus className="h-5 w-5 text-stone-500" aria-hidden="true" />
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
            <div className="sm:col-span-2 lg:col-span-2">
              <p className="block text-xs font-medium text-stone-600">Meal Type</p>
              <GlassChips
                ariaLabel="Meal type"
                value={form.mealType}
                onChange={(val) => applyStandardSlot(form.mealDate, val)}
                options={[
                  { value: 'breakfast', label: 'Breakfast' },
                  { value: 'lunch', label: 'Lunch' },
                  { value: 'snacks', label: 'Snacks' },
                  { value: 'dinner', label: 'Dinner' },
                ]}
                className="mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="m-credit" className="block text-xs font-medium text-stone-600">
                Skip Credit (₹)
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
              <label htmlFor="m-cutoff-date" className="block text-xs font-medium text-stone-600">
                Cutoff Date (IST)
              </label>
              <input
                id="m-cutoff-date"
                type="date"
                required
                value={form.cutoffDate}
                onChange={(e) => setForm((p) => ({ ...p, cutoffDate: e.target.value }))}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="m-cutoff" className="block text-xs font-medium text-stone-600">
                Cutoff Time (IST)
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
                Serving Start / End
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  id="m-start"
                  type="time"
                  required
                  value={form.startsTime}
                  onChange={(e) => setForm((p) => ({ ...p, startsTime: e.target.value }))}
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 px-2 text-xs"
                />
                <input
                  id="m-end"
                  type="time"
                  required
                  value={form.endsTime}
                  onChange={(e) => setForm((p) => ({ ...p, endsTime: e.target.value }))}
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 px-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="block text-xs font-medium text-stone-600">Day Mode Tag</p>
              <GlassChips
                ariaLabel="Calendar day tag"
                value={form.dayTag}
                onChange={(val) => setForm((p) => ({ ...p, dayTag: val }))}
                size="sm"
                options={PRESET_MODES}
                className="mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="m-diet-opts" className="block text-xs font-medium text-stone-600">
                Dietary Tag
              </label>
              <input
                id="m-diet-opts"
                type="text"
                maxLength={120}
                placeholder="e.g. Veg / Egg / Non-Veg"
                value={form.dietaryOptions}
                onChange={(e) => setForm((p) => ({ ...p, dietaryOptions: e.target.value }))}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              aria-label="Menu items"
              type="text"
              required
              placeholder="Steamed Rice, Dalma, Seasonal Bhaja, Curd & Salad"
              value={form.menuItems}
              onChange={(e) => setForm((p) => ({ ...p, menuItems: e.target.value }))}
              className="min-h-[44px] flex-1 rounded-xl border border-stone-200 px-3 text-sm"
            />
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? 'Adding...' : 'Publish Meal'}
            </button>
          </div>
        </form>
      </Collapsible>

      {grouped.length > 1 && (
        <div className="pw-scrollbar mt-5 overflow-x-auto pb-1">
          <GlassChips
            ariaLabel="Filter schedule by day"
            value={dayFilter}
            onChange={setDayFilter}
            size="sm"
            options={[
              { value: 'all', label: `All ${grouped.length} Days` },
              ...grouped.map((g) => ({ value: g.date, label: formatCompactDayLabel(g.date) })),
            ]}
          />
        </div>
      )}

      <section className="mt-5 space-y-5">
        {loading ? (
          <MenuSkeleton />
        ) : visibleGroups.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
            No meals scheduled in the next 7 days. Use the preset switcher above to populate the week.
          </div>
        ) : (
          visibleGroups.map((group) => {
            const groupTag = group.meals.find((m) => m.day_tag && m.day_tag !== 'normal')?.day_tag || 'normal';
            return (
              <div
                key={group.date}
                className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs"
              >
                {/* Mode tag displayed ONCE on Day Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="pw-heading flex items-center gap-2 text-base font-bold text-stone-900">
                      <CalendarDays className="h-4 w-4 text-stone-500" aria-hidden="true" />
                      {group.heading}
                    </h2>
                    <DayTagBadge tag={groupTag} />
                  </div>
                  <GlassChips
                    ariaLabel={`Day mode for ${group.date}`}
                    value={groupTag}
                    onChange={(val) => handleDayTagChange(group.meals, val)}
                    size="sm"
                    options={[
                      { value: 'normal', label: 'Regular', tone: 'emerald' },
                      { value: 'exam_week', label: 'Exam', tone: 'amber' },
                      { value: 'festive_special', label: 'Festive', tone: 'emerald' },
                      { value: 'holiday', label: 'Holiday', tone: 'amber' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
                  {group.meals.map((m) => (
                    <article
                      key={m.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 ${
                        m.is_poll_slot
                          ? 'border-emerald-200 bg-emerald-50/35'
                          : 'border-stone-200 bg-stone-50/40'
                      }`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <MealSlotBadge mealType={m.meal_type} compact />
                            {m.is_poll_slot && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                                <Vote className="h-3 w-3" aria-hidden="true" />
                                Poll Slot
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-semibold tabular-nums text-stone-700">
                            Skip {formatRupeesWhole(m.credit_value_paise)} · Guest{' '}
                            {formatRupeesWhole(m.guest_price_paise)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-medium text-stone-900">{m.menu_items}</p>
                        <p className="mt-1 text-xs text-stone-500">
                          {formatIstTime(m.starts_at)} – {formatIstTime(m.ends_at)} IST · Cutoff:{' '}
                          <span className="font-medium tabular-nums text-stone-700">
                            {formatIstTime(m.cutoff_at)} IST
                          </span>
                          {m.meal_type === 'breakfast' ? ' (prev night)' : ''}
                        </p>
                        {m.dietary_options && (
                          <p className="mt-1 text-xs font-medium text-stone-600">
                            {m.dietary_options}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200/70 pt-2.5">
                        <span className="text-[11px] font-medium tabular-nums text-stone-500">
                          {m.plates_to_prepare ?? 0} confirmed
                          {m.poll_status ? ` · Poll ${m.poll_status}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => openPollLinkModal(m)}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[11px] font-semibold ${
                            m.is_poll_slot ? SEMANTIC_GREEN_BTN_CLS : GLASS_NEUTRAL_BTN_CLS
                          }`}
                        >
                          <Vote className="h-3 w-3" aria-hidden="true" />
                          {m.is_poll_slot ? 'Manage Poll Slot' : 'Link to Dish Poll'}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </section>

      {pollModalMeal && (
        <ModalShell
          onClose={() => setPollModalMeal(null)}
          ariaLabelledBy="link-poll-title"
          maxWidth="max-w-lg"
          panelClassName="pw-scrollbar max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
        >
          {({ requestClose }) => (
            <form onSubmit={handleLinkPollSubmit} className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 id="link-poll-title" className="pw-heading text-lg font-bold text-stone-900">
                    Link to Dish Poll
                  </h2>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {formatShortDate(pollModalMeal.meal_date)} ·{' '}
                    {formatMealType(pollModalMeal.meal_type)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={requestClose}
                  aria-label="Close modal"
                  className={`inline-flex h-9 w-9 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div>
                <label htmlFor="lp-title" className="block text-xs font-medium text-stone-600">
                  Poll Question
                </label>
                <input
                  id="lp-title"
                  type="text"
                  required
                  minLength={3}
                  value={pollDraft.title}
                  onChange={(e) => setPollDraft((p) => ({ ...p, title: e.target.value }))}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-stone-600">Voting Window</p>
                  <GlassChips
                    ariaLabel="Voting duration"
                    size="sm"
                    value={pollDraft.windowHours}
                    onChange={(v) => setPollDraft((p) => ({ ...p, windowHours: v }))}
                    options={[
                      { value: '4', label: '4h Nightly' },
                      { value: '24', label: '24h Flex' },
                      { value: '48', label: '48h Flex' },
                    ]}
                    className="mt-1"
                  />
                </div>
                <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700 sm:mt-5">
                  <input
                    type="checkbox"
                    checked={pollDraft.autoApply}
                    onChange={(e) => setPollDraft((p) => ({ ...p, autoApply: e.target.checked }))}
                    className="h-4 w-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Auto-apply winner to menu
                </label>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-stone-600">Options (2–4)</p>
                {pollDraft.options.map((opt, idx) => (
                  <div key={idx} className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      required={idx < 2}
                      placeholder={`Option ${idx + 1}`}
                      value={opt.label}
                      onChange={(e) =>
                        setPollDraft((p) => ({
                          ...p,
                          options: p.options.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item,
                          ),
                        }))
                      }
                      className="min-h-[40px] flex-1 rounded-xl border border-stone-200 px-3 text-sm"
                    />
                    <select
                      aria-label={`Dietary tag for option ${idx + 1}`}
                      value={opt.diet_tag}
                      onChange={(e) =>
                        setPollDraft((p) => ({
                          ...p,
                          options: p.options.map((item, i) =>
                            i === idx ? { ...item, diet_tag: e.target.value } : item,
                          ),
                        }))
                      }
                      className="min-h-[40px] rounded-xl border border-stone-200 bg-stone-50 px-2 text-xs font-medium text-stone-700"
                    >
                      {DIET_TAG_CHIPS.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[40px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={linkingPoll}
                  className={`min-h-[40px] px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {linkingPoll ? 'Publishing…' : 'Create & Link Poll'}
                </button>
              </div>
            </form>
          )}
        </ModalShell>
      )}
    </div>
  );
}
