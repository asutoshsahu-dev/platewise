import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileDown, Leaf, RefreshCw, TrendingDown, Vote } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';

const ExportPdfModal = lazy(() =>
  import('../components/ExportPdfModal').then((m) => ({ default: m.ExportPdfModal })),
);
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  GlassSelect,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { AnalyticsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import { formatMealType, formatRupeesFromPaise, formatShortDate, getIstDateStr } from '../format';

const RANGE_OPTIONS = [
  { value: '7', label: '7 Days' },
  { value: '30', label: '30 Days' },
  { value: 'all', label: 'All Time' },
];

const WASTE_REASON_CHIPS = ['Rainy evening', 'Exam week', 'Low turnout', 'Taste issue'];

export function AnalyticsPage({ token, onNavigatePolls }) {
  const { showToast } = useToast();
  const [range, setRange] = useState('30');
  const [appliedBuffers, setAppliedBuffers] = useState(() => new Set());
  const analyticsKey = userCacheKey(token, `analytics-bundle:${range}`);
  const initialBundle = readCacheData(analyticsKey);
  const [forecast, setForecast] = useState(() => initialBundle?.forecast ?? []);
  const [analytics, setAnalytics] = useState(() => initialBundle?.analytics ?? null);
  const [ratingsSummary, setRatingsSummary] = useState(() => initialBundle?.ratingsSummary ?? null);
  const [meals, setMeals] = useState(() => initialBundle?.meals ?? []);
  const [loading, setLoading] = useState(() => initialBundle === undefined);
  const [error, setError] = useState('');
  const [wasteForm, setWasteForm] = useState({ mealId: '', cookedKg: '', leftoverKg: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [showExportPdf, setShowExportPdf] = useState(false);

  const loadAll = useCallback(async (signal, force = false) => {
    setError('');
    try {
      const [fc, an, mealList, rt] = await Promise.all([
        api.getForecast(token, 7, { signal, force }),
        api.getAnalytics(token, { signal, days: range, force }),
        api.getManagerMeals(token, 'all', { signal, force }),
        api.getRatingsSummary(token, range === 'all' ? 90 : Number(range), { signal }).catch(() => null),
      ]);
      if (signal?.aborted) return;
      const sortedPastFirst = [...mealList].sort((a, b) => {
        const now = Date.now();
        const aPast = new Date(a.ends_at).getTime() <= now ? 0 : 1;
        const bPast = new Date(b.ends_at).getTime() <= now ? 0 : 1;
        if (aPast !== bPast) return aPast - bPast;
        return new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime();
      });
      writeCache(analyticsKey, { forecast: fc, analytics: an, meals: sortedPastFirst, ratingsSummary: rt });
      setForecast(fc);
      setAnalytics(an);
      setRatingsSummary(rt);
      setMeals(sortedPastFirst);
      setWasteForm((prev) => ({
        ...prev,
        mealId: prev.mealId || String(sortedPastFirst[0]?.id ?? ''),
      }));
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load analytics.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, analyticsKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const handleLogWaste = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api.logWaste(token, {
        meal_id: Number(wasteForm.mealId),
        cooked_kg: Number(wasteForm.cookedKg),
        leftover_kg: Number(wasteForm.leftoverKg),
        notes: wasteForm.notes.trim() || null,
      });
      showToast({ tone: 'emerald', text: 'Post-meal waste logged successfully.' });
      setWasteForm((prev) => ({ ...prev, cookedKg: '', leftoverKg: '', notes: '' }));
      await loadAll();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not log waste.' });
    } finally {
      setSaving(false);
    }
  };

  const todayIst = getIstDateStr(0);
  const istHm = new Date().toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const [istH, istM] = istHm.split(':').map(Number);
  const nowIstMins = (istH || 0) * 60 + (istM || 0);
  const slotEndMinsIst = { breakfast: 9 * 60 + 30, lunch: 14 * 60 + 30, snacks: 18 * 60, dinner: 22 * 60 };
  const upcomingForecast = forecast.filter((item) => {
    if (item.meal_date > todayIst) return true;
    if (item.meal_date < todayIst) return false;
    const endMins = slotEndMinsIst[item.meal_type] ?? 22 * 60;
    return nowIstMins < endMins;
  });
  const forecastData = upcomingForecast.slice(0, 12).map((item) => ({
    label: `${formatShortDate(item.meal_date).split(',')[0]} ${item.meal_type[0].toUpperCase()}`,
    estimated: item.estimated_plates,
    capacity: item.full_capacity,
    pct: item.predicted_turnout_pct,
  }));
  const maxCapacity = upcomingForecast[0]?.full_capacity || forecast[0]?.full_capacity || 0;

  const cutoffDateStr = range === 'all' ? '' : getIstDateStr(-Number(range));
  const filteredWasteRows = (analytics?.waste_trend || []).filter((w) =>
    cutoffDateStr ? w.meal_date >= cutoffDateStr : true,
  );
  const wasteData = filteredWasteRows.slice(-20).map((item) => ({
    label: `${item.meal_date.slice(5)} ${item.meal_type[0].toUpperCase()}`,
    wastePct: item.waste_pct,
  }));

  const cookedVal = Number(wasteForm.cookedKg);
  const leftoverVal = Number(wasteForm.leftoverKg);
  const liveWastePct =
    wasteForm.cookedKg !== '' && wasteForm.leftoverKg !== '' && cookedVal > 0 && leftoverVal >= 0
      ? Math.round((leftoverVal / cookedVal) * 1000) / 10
      : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Forecast &amp; Waste Analytics
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Demand forecast, no-show buffers, and post-meal waste trends.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassSegmented
            ariaLabel="Analytics date range"
            size="sm"
            value={range}
            onChange={setRange}
            options={RANGE_OPTIONS}
          />
          <button
            type="button"
            onClick={() => setShowExportPdf(true)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={async () => {
              await loadAll();
              showToast({ tone: 'stone', text: 'Analytics refreshed.' });
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="animate-fade-in-up mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}

      {loading ? (
        <AnalyticsSkeleton />
      ) : (
        <>
          <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500">
                <Leaf
                  className="h-3.5 w-3.5 text-emerald-600"
                  aria-hidden="true"
                />
                Food Waste Prevented
              </p>
              <p className="pw-heading mt-2 text-3xl font-extrabold tabular-nums text-stone-900">
                {analytics?.estimated_food_saved_kg ?? 0} kg
              </p>
              <p className="mt-1 text-xs text-stone-600">
                From {analytics?.total_skipped_meals ?? 0} skipped meals (est. 0.35 kg/meal)
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                Student Rebates Saved
              </p>
              <p className="pw-heading mt-2 text-3xl font-extrabold tabular-nums text-emerald-700">
                {formatRupeesFromPaise(analytics?.total_rebates_paise ?? 0)}
              </p>
              <p className="mt-1 text-xs text-stone-600">Net opt-out credits minus reversals</p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:col-span-2">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500">
                <TrendingDown
                  className="h-3.5 w-3.5 text-amber-600"
                  aria-hidden="true"
                />
                Logged Meals Tracked
              </p>
              <p className="pw-heading mt-2 text-3xl font-extrabold tabular-nums text-stone-900">
                {filteredWasteRows.length}
              </p>
              <p className="mt-1 text-xs text-stone-600">Post-meal cooked vs leftover records</p>
            </div>
          </section>

          <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6">
              <h2 className="text-lg font-semibold text-stone-900">7-Day Demand Forecast</h2>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Predicted plates vs. full hostel capacity.
              </p>
              <div className="mt-4 h-64">
                {forecastData.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-sm text-stone-500">
                    No upcoming meals found in the next 7 days.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={forecastData}
                      margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#57534e' }} />
                      <YAxis
                        domain={[0, maxCapacity > 0 ? Math.max(maxCapacity + 1, Math.ceil(maxCapacity * 1.3)) : 'auto']}
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#57534e' }}
                      />
                      <Tooltip />
                      {maxCapacity > 0 && (
                        <ReferenceLine
                          y={maxCapacity}
                          stroke="#78716c"
                          strokeDasharray="4 4"
                          label={{
                            value: 'Capacity',
                            position: 'top',
                            fontSize: 10,
                            fill: '#57534e',
                          }}
                        />
                      )}
                      <Bar
                        dataKey="estimated"
                        name="Predicted Plates"
                        fill="#059669"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6">
              <h2 className="text-lg font-semibold text-stone-900">Food Waste Trend (%)</h2>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Leftover weight share of cooked food.
              </p>
              <div className="mt-4 h-64">
                {wasteData.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-sm text-stone-500">
                    Log a completed meal below to start tracking waste trends.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={wasteData}
                      margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="wasteFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#d97706" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#d97706" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#57534e' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#57534e' }} unit="%" />
                      <Tooltip />
                      <ReferenceLine
                        y={5}
                        stroke="#059669"
                        strokeDasharray="5 4"
                        label={{
                          value: '5% Target',
                          position: 'insideTopRight',
                          fontSize: 11,
                          fill: '#047857',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="wastePct"
                        name="Waste %"
                        stroke="#d97706"
                        strokeWidth={2}
                        fill="url(#wasteFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </section>

          {/* Smart No-Show Buffer Suggestions */}
          {upcomingForecast.length > 0 && (
            <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
              <div className="border-b border-stone-200 bg-stone-50 px-6 py-4">
                <h2 className="text-base font-bold text-stone-900">
                  Smart No-Show Buffer
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">
                  Auto-trims upcoming prep using recent QR no-show rates (capped at 20%).
                </p>
              </div>
              {/* Mobile Stacked Buffer Cards */}
              <ul className="divide-y divide-stone-100 md:hidden">
                {upcomingForecast.slice(0, 8).map((item) => {
                  const applied = appliedBuffers.has(item.meal_id);
                  return (
                  <li key={`bm-${item.meal_id}`} className="space-y-1.5 px-4 py-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-stone-900">
                        {formatShortDate(item.meal_date)} · {formatMealType(item.meal_type)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedBuffers((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.meal_id)) next.delete(item.meal_id);
                            else next.add(item.meal_id);
                            return next;
                          });
                        }}
                        className={`min-h-[36px] px-3 text-xs font-semibold ${
                          applied ? SEMANTIC_GREEN_BTN_CLS : GLASS_NEUTRAL_BTN_CLS
                        }`}
                      >
                        {applied ? 'Active' : 'Apply to Prep'}
                      </button>
                    </div>
                    <p className="tabular-nums text-stone-700">
                      Booked <strong>{item.booked_baseline_plates}</strong> → Safe Prep{' '}
                      <strong>{item.safe_prep_plates}</strong> plates · {item.historical_no_show_pct}% no-show
                    </p>
                  </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-100 text-[11px] uppercase tracking-wider text-stone-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Meal</th>
                      <th className="px-4 py-2.5 font-semibold">Avg No-Show</th>
                      <th className="px-4 py-2.5 font-semibold">Buffer Trim</th>
                      <th className="px-4 py-2.5 font-semibold">Booked → Safe Prep</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Prep Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-stone-700">
                    {upcomingForecast.slice(0, 8).map((item) => {
                      const applied = appliedBuffers.has(item.meal_id);
                      return (
                      <tr key={item.meal_id}>
                        <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-stone-900">
                          {formatShortDate(item.meal_date)} · {formatMealType(item.meal_type)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                          {item.historical_no_show_pct}%
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                              item.recommended_buffer_pct > 0
                                ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                                : 'border-stone-200 bg-stone-100 text-stone-600'
                            }`}
                          >
                            {item.recommended_buffer_pct > 0
                              ? `-${item.recommended_buffer_pct}%`
                              : '0%'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-medium tabular-nums text-stone-900">
                          {item.booked_baseline_plates} → {item.safe_prep_plates} plates
                          {item.plates_saved_by_buffer > 0 && (
                            <span className="ml-1 text-emerald-700">
                              (save {item.plates_saved_by_buffer})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedBuffers((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.meal_id)) next.delete(item.meal_id);
                                else next.add(item.meal_id);
                                return next;
                              });
                              showToast({
                                tone: 'emerald',
                                text: applied
                                  ? 'Removed buffer from prep view.'
                                  : `Buffer applied to ${formatMealType(item.meal_type)}.`,
                              });
                            }}
                            className={`min-h-[36px] whitespace-nowrap px-3 text-[11px] font-semibold ${
                              applied ? SEMANTIC_GREEN_BTN_CLS : GLASS_NEUTRAL_BTN_CLS
                            }`}
                          >
                            {applied ? 'Active' : 'Apply to Prep'}
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Actual vs Booked Demand, Waste by Slot & Real Meal Ratings */}
          <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h2 className="text-base font-bold text-stone-900">
                Actual vs Booked Turnout
              </h2>
              <p className="mt-0.5 text-xs text-stone-600">
                Avg no-show rate:{' '}
                <strong className="tabular-nums text-stone-900">
                  {analytics?.avg_no_show_pct ?? 0}%
                </strong>
                {analytics?.waste_by_meal_type?.length
                  ? ` · Waste by slot: ${analytics.waste_by_meal_type.map((w) => `${formatMealType(w.meal_type)} ${w.avg_waste_pct}%`).join(' | ')}`
                  : ''}
              </p>
              <div className="mt-3 h-52">
                {!(analytics?.actual_vs_predicted?.length) ? (
                  <p className="flex h-full items-center justify-center text-xs text-stone-500">
                    Completed meal check-ins will appear here automatically.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.actual_vs_predicted.map((item) => ({
                        label: `${item.meal_date.slice(5)} ${item.meal_type[0].toUpperCase()}`,
                        Booked: item.booked_plates,
                        Served: item.checked_in_plates,
                      }))}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#57534e' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#57534e' }} />
                      <Tooltip />
                      <Bar dataKey="Booked" fill="#d6d3d1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Served" fill="#059669" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-stone-900">
                    Student Meal Satisfaction (Verified Only)
                  </h2>
                  <p className="mt-0.5 text-xs text-stone-600">
                    {ratingsSummary?.total_ratings
                      ? `Avg ${ratingsSummary.avg_overall}/5 across ${ratingsSummary.total_ratings} anonymous ratings`
                      : 'No verified ratings submitted yet: unlocks after QR check-in.'}
                  </p>
                </div>
              </div>
              {ratingsSummary?.low_rated_dishes?.length > 0 ? (
                <ul className="mt-3 divide-y divide-stone-100 text-xs">
                  {ratingsSummary.low_rated_dishes.map((d) => (
                    <li key={`${d.meal_type}-${d.menu_items}`} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-stone-900">{d.menu_items}</p>
                        <p className="text-[11px] text-stone-500">
                          {formatMealType(d.meal_type)} · {d.avg_rating}/5 ({d.count})
                        </p>
                      </div>
                      {onNavigatePolls && (
                        <button
                          type="button"
                          onClick={onNavigatePolls}
                          className="inline-flex min-h-[34px] shrink-0 items-center rounded-full px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 hover:underline"
                        >
                          Suggest Poll →
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-6 text-center text-xs text-stone-500">
                  {ratingsSummary?.total_ratings
                    ? 'No low-rated dishes flagged below 3.5/5.'
                    : 'Ratings appear here once students rate checked-in meals.'}
                </p>
              )}
            </div>
          </section>

          <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h2 className="text-lg font-semibold text-stone-900">Top Most-Skipped Meals</h2>
              {analytics?.top_skipped_meals.length ? (
                <ul className="mt-3 divide-y divide-stone-100">
                  {analytics.top_skipped_meals.map((item) => (
                    <li
                      key={item.meal_id}
                      className="flex items-start justify-between gap-3 py-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-stone-900">
                          {formatShortDate(item.meal_date)} · {formatMealType(item.meal_type)}
                        </p>
                        <p className="text-xs text-stone-600">{item.menu_items}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <span className="rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-amber-800">
                          {item.skipped_count} skipped
                          {maxCapacity > 0
                            ? ` · ${Math.round((item.skipped_count / maxCapacity) * 100)}%`
                            : ''}
                        </span>
                        {onNavigatePolls && (
                          <button
                            type="button"
                            onClick={onNavigatePolls}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 hover:underline"
                          >
                            <Vote className="h-3 w-3" aria-hidden="true" />
                            Run Poll →
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-stone-600">No skipped meal data recorded yet.</p>
              )}
            </div>

            <form
              onSubmit={handleLogWaste}
              className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs transition-colors duration-200 hover:border-stone-300"
            >
              <h2 className="text-lg font-semibold text-stone-900">Log Post-Meal Waste</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="waste-meal" className="block text-sm font-medium text-stone-700">
                    Meal
                  </label>
                  <GlassSelect
                    id="waste-meal"
                    ariaLabel="Meal for waste log"
                    value={String(wasteForm.mealId ?? '')}
                    onChange={(val) => setWasteForm((p) => ({ ...p, mealId: val }))}
                    options={meals.slice(0, 40).map((m) => ({
                      value: String(m.id),
                      label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)}${
                        new Date(m.ends_at).getTime() <= Date.now() ? '' : ' (upcoming)'
                      }`,
                    }))}
                    className="mt-1"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cooked-kg" className="block text-sm font-medium text-stone-700">
                      Cooked (kg)
                    </label>
                    <input
                      id="cooked-kg"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={wasteForm.cookedKg}
                      onChange={(e) => setWasteForm((p) => ({ ...p, cookedKg: e.target.value }))}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900 transition-colors duration-150 hover:border-stone-300"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="leftover-kg"
                      className="block text-sm font-medium text-stone-700"
                    >
                      Leftover (kg)
                    </label>
                    <input
                      id="leftover-kg"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={wasteForm.leftoverKg}
                      onChange={(e) => setWasteForm((p) => ({ ...p, leftoverKg: e.target.value }))}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900 transition-colors duration-150 hover:border-stone-300"
                    />
                  </div>
                </div>
                {liveWastePct !== null && (
                  <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                    <span className="font-medium text-stone-600">Calculated Waste %</span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-bold tabular-nums ${
                        liveWastePct < 5
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : liveWastePct <= 10
                            ? 'border-amber-300 bg-amber-50 text-amber-800'
                            : 'border-rose-300 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {liveWastePct}% {liveWastePct < 5 ? '· On Target' : liveWastePct <= 10 ? '· Watch' : '· High'}
                    </span>
                  </div>
                )}
                <div>
                  <label htmlFor="waste-notes" className="block text-sm font-medium text-stone-700">
                    Reason / Notes
                  </label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {WASTE_REASON_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setWasteForm((p) => ({ ...p, notes: chip }))}
                        className={`inline-flex min-h-[34px] items-center rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                          wasteForm.notes === chip
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                  <input
                    id="waste-notes"
                    type="text"
                    value={wasteForm.notes}
                    onChange={(e) => setWasteForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Or write a short reason..."
                    className="mt-2 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving || !wasteForm.mealId}
                  className={`min-h-[44px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {saving ? 'Saving...' : 'Save Waste Log'}
                </button>
              </div>
            </form>
          </section>
        </>
      )}
      {showExportPdf && (
        <Suspense fallback={null}>
          <ExportPdfModal
            token={token}
            defaultReportType="meals_polls"
            onClose={() => setShowExportPdf(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
