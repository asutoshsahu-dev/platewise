import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, RefreshCw, Sparkles, Vote } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import { GLASS_NEUTRAL_BTN_CLS, GlassSegmented } from '../components/GlassControls';
import { MenuSkeleton } from '../components/Skeletons';
import { DayTagBadge } from '../components/StatusPill';
import { useToast } from '../context/ToastContext';

const SLOT_HEADERS = [
  { key: 'breakfast', label: 'Breakfast', time: '7:30–9:30 am' },
  { key: 'lunch', label: 'Lunch', time: '12:30–2:30 pm' },
  { key: 'snacks', label: 'Evening Snacks', time: '5:00–6:00 pm' },
  { key: 'dinner', label: 'Dinner', time: '8:00–10:00 pm' },
];

const MODE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'normal', label: 'Regular' },
  { value: 'festive_special', label: 'Special / Festive', tone: 'emerald' },
  { value: 'exam_week', label: 'Exam Week', tone: 'amber' },
];

function DietIndicators({ text }) {
  if (!text) return null;
  const raw = String(text);
  const pills = [];
  if (/veg/i.test(raw)) pills.push({ key: 'veg', label: 'Veg', dot: 'bg-emerald-600', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' });
  if (/egg/i.test(raw)) pills.push({ key: 'egg', label: 'Egg', dot: 'bg-amber-500', cls: 'border-amber-200 bg-amber-50 text-amber-800' });
  if (/non[- ]?veg/i.test(raw)) pills.push({ key: 'nv', label: 'Non-Veg', dot: 'bg-rose-600', cls: 'border-rose-200 bg-rose-50 text-rose-700' });
  return (
    <span className="mt-1.5 inline-flex flex-wrap items-center gap-1">
      {pills.map((p) => (
        <span
          key={p.key}
          className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${p.cls}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} aria-hidden="true" />
          {p.label}
        </span>
      ))}
    </span>
  );
}

function SlotCell({ slot, isPollOverlay = false }) {
  if (!slot) return <span className="text-xs text-stone-400">—</span>;
  const showPoll = Boolean(slot.is_poll_slot || isPollOverlay);
  return (
    <div className="min-w-0">
      <p className="text-xs leading-relaxed text-stone-800">{slot.menu_items}</p>
      <div className="flex flex-wrap items-center gap-1">
        <DietIndicators text={slot.dietary_options} />
        {showPoll && (
          <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            <Vote className="h-2.5 w-2.5" aria-hidden="true" />
            Student Poll
          </span>
        )}
      </div>
    </div>
  );
}

export function WeeklyMenuPage({ token }) {
  const { showToast } = useToast();
  const cacheKey = userCacheKey(token, 'weekly-menu-routine');
  const initialData = readCacheData(cacheKey);
  const [data, setData] = useState(() => initialData ?? null);
  const [loading, setLoading] = useState(() => initialData === undefined);
  const [modeFilter, setModeFilter] = useState('all');
  const [openDays, setOpenDays] = useState(() => {
    // Expand today's weekday on mobile by default (JS 0=Sun -> Python 0=Mon)
    const jsDay = new Date().getDay();
    const pyWeekday = jsDay === 0 ? 6 : jsDay - 1;
    return new Set([pyWeekday]);
  });

  const loadWeeklyMenu = useCallback(
    async (signal) => {
      try {
        const res = await api.getWeeklyMenu(token, { signal });
        if (signal?.aborted) return;
        writeCache(cacheKey, res);
        setData(res);
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        showToast({ tone: 'rose', text: err.message || 'Could not load weekly menu.' });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, cacheKey, showToast],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadWeeklyMenu(controller.signal);
    return () => controller.abort();
  }, [loadWeeklyMenu]);

  const rows = useMemo(() => {
    if (!data?.regular) return [];
    const overlays = data.overlays || {};
    return data.regular
      .map((day) => {
        const ov = overlays[String(day.weekday)] || overlays[day.weekday] || null;
        const overlayTag = ov?.day_tag && ov.day_tag !== 'normal' ? ov.day_tag : null;
        const effectiveSlots =
          modeFilter === 'exam_week'
            ? data.exam_week
            : modeFilter === 'festive_special'
              ? data.festive_special
              : modeFilter === 'all' && overlayTag === 'exam_week'
                ? data.exam_week
                : modeFilter === 'all' &&
                    (overlayTag === 'festive_special' || overlayTag === 'campus_special' || overlayTag === 'holiday')
                  ? data.festive_special
                  : day.slots;
        const activeTag =
          modeFilter === 'exam_week'
            ? 'exam_week'
            : modeFilter === 'festive_special'
              ? 'festive_special'
              : modeFilter === 'normal'
                ? null
                : overlayTag;
        return {
          ...day,
          activeTag,
          overlayTag,
          slots: effectiveSlots,
          pollOverlaySlots: new Set(ov?.poll_slots || []),
        };
      })
      .filter((row) => {
        if (modeFilter === 'festive_special') return row.weekday === 4 || row.weekday === 6 || Boolean(row.overlayTag);
        return true;
      });
  }, [data, modeFilter]);

  const toggleDay = (weekday) => {
    setOpenDays((prev) => {
      const next = new Set(prev);
      if (next.has(weekday)) next.delete(weekday);
      else next.add(weekday);
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="pw-heading flex items-center gap-2 text-2xl font-bold tracking-tight text-stone-900">
            <CalendarRange className="h-6 w-6 text-emerald-700" aria-hidden="true" />
            Weekly Menu
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Full Monday–Sunday hostel routine. Switch modes to preview Exam Week or Festive menus.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadWeeklyMenu()}
          aria-label="Refresh weekly menu"
          className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <GlassSegmented
          ariaLabel="Filter weekly menu mode"
          value={modeFilter}
          onChange={setModeFilter}
          size="sm"
          nowrap
          options={MODE_OPTIONS}
        />
      </div>

      {modeFilter === 'festive_special' && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
          Festive / Campus Special menus apply on announced celebration dates with separate Veg and Non-Veg counters.
        </p>
      )}
      {modeFilter === 'exam_week' && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
          Exam Week Mode serves light, steady-energy meals with zero heavy deep-fried items.
        </p>
      )}

      {loading ? (
        <div className="mt-5">
          <MenuSkeleton />
        </div>
      ) : modeFilter === 'festive_special' || modeFilter === 'exam_week' ? (
        <div className="animate-fade-in-up mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SLOT_HEADERS.map((sh) => {
            const presetSlot =
              modeFilter === 'exam_week' ? data?.exam_week?.[sh.key] : data?.festive_special?.[sh.key];
            return (
              <div
                key={sh.key}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                  <span className="text-sm font-bold text-stone-900">{sh.label}</span>
                  <span className="text-xs font-medium tabular-nums text-stone-500">{sh.time}</span>
                </div>
                <div className="mt-3">
                  <SlotCell slot={presetSlot} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div key={modeFilter} className="animate-fade-in-up mt-5">
          {/* Desktop Monday-Sunday Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs md:block">
            <div className="pw-scrollbar overflow-x-auto">
              <table className="w-full min-w-[820px] table-fixed text-left">
                <thead className="border-b border-stone-200 bg-stone-50">
                  <tr>
                    <th className="w-36 px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-stone-500">
                      Day
                    </th>
                    {SLOT_HEADERS.map((sh) => (
                      <th key={sh.key} className="px-4 py-3">
                        <span className="block text-[11px] font-bold uppercase tracking-wider text-stone-700">
                          {sh.label}
                        </span>
                        <span className="mt-0.5 block text-[11px] font-medium tabular-nums text-stone-500">
                          {sh.time}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((row) => (
                    <tr
                      key={row.weekday}
                      className={`align-top ${
                        row.activeTag === 'exam_week'
                          ? 'bg-amber-50/35'
                          : row.activeTag
                            ? 'bg-emerald-50/35'
                            : 'bg-white'
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <span className="block text-sm font-bold text-stone-900">
                          {row.day_name}
                        </span>
                        {row.activeTag && (
                          <div className="mt-1">
                            <DayTagBadge tag={row.activeTag} />
                          </div>
                        )}
                      </td>
                      {SLOT_HEADERS.map((sh) => (
                        <td key={sh.key} className="px-4 py-3.5">
                          <SlotCell
                            slot={row.slots?.[sh.key]}
                            isPollOverlay={row.pollOverlaySlots.has(sh.key)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Collapsible Day Cards (zero horizontal overflow) */}
          <div className="space-y-3 md:hidden">
            {rows.map((row) => {
              const isOpen = openDays.has(row.weekday);
              return (
                <article
                  key={row.weekday}
                  className={`overflow-hidden rounded-2xl border bg-white shadow-xs ${
                    row.activeTag === 'exam_week'
                      ? 'border-amber-200'
                      : row.activeTag
                        ? 'border-emerald-200'
                        : 'border-stone-200'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleDay(row.weekday)}
                    className="flex min-h-[52px] w-full items-center justify-between gap-2 px-4 py-3 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-stone-900">{row.day_name}</span>
                      {row.activeTag && <DayTagBadge tag={row.activeTag} />}
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-stone-400 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  <Collapsible open={isOpen}>
                    <div className="divide-y divide-stone-100 border-t border-stone-100 px-4 pb-3">
                      {SLOT_HEADERS.map((sh) => (
                        <div key={sh.key} className="py-3">
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-stone-600">
                              {sh.label}
                            </span>
                            <span className="text-[11px] font-medium tabular-nums text-stone-400">
                              {sh.time}
                            </span>
                          </div>
                          <SlotCell
                            slot={row.slots?.[sh.key]}
                            isPollOverlay={row.pollOverlaySlots.has(sh.key)}
                          />
                        </div>
                      ))}
                    </div>
                  </Collapsible>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
