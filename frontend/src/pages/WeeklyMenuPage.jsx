import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, BookOpen, CalendarDays, CalendarRange, ChevronDown, RefreshCw, Vote, X } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import { GLASS_NEUTRAL_BTN_CLS, GlassSegmented } from '../components/GlassControls';
import { MenuSkeleton } from '../components/Skeletons';
import { DayTagBadge } from '../components/StatusPill';
import { useToast } from '../context/ToastContext';
import { formatDietLabel, getIstDateStr } from '../format';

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

function getIstWeekday() {
  const dateStr = getIstDateStr(0);
  const [y, m, d] = dateStr.split('-').map(Number);
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return jsDay === 0 ? 6 : jsDay - 1;
}

function DietIndicators({ text }) {
  if (!text) return null;
  const raw = String(text);
  const pills = [];
  if (/veg/i.test(raw)) pills.push({ key: 'veg', label: 'Veg', dot: 'bg-emerald-600', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' });
  if (/egg/i.test(raw)) pills.push({ key: 'egg', label: 'Egg', dot: 'bg-amber-500', cls: 'border-amber-200 bg-amber-50 text-amber-800' });
  if (/non[- ]?veg/i.test(raw)) pills.push({ key: 'nv', label: 'Non-Veg', dot: 'bg-rose-600', cls: 'border-rose-200 bg-rose-50 text-rose-700' });
  return (
    <>
      {pills.map((p) => (
        <span
          key={p.key}
          className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${p.cls}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} aria-hidden="true" />
          {p.label}
        </span>
      ))}
    </>
  );
}

function StudentPollBadge({ slot, pollDetail = null, isLive, onNavigatePolls }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);

  const updatePos = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const popW = Math.min(264, window.innerWidth - 24);
    const estH = popRef.current?.offsetHeight || 220;
    const margin = 12;
    let left = r.left;
    if (left + popW > window.innerWidth - margin) {
      left = window.innerWidth - margin - popW;
    }
    if (left < margin) left = margin;
    const spaceAbove = r.top - margin;
    const top =
      spaceAbove >= estH + 8 || r.bottom + estH + 8 > window.innerHeight
        ? Math.max(margin, r.top - estH - 8)
        : r.bottom + 8;
    setPos({ top, left, width: popW });
  }, []);

  useLayoutEffect(() => {
    if (!open || isLive) return undefined;
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    return () => cancelAnimationFrame(raf);
  }, [open, isLive, updatePos]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => {
      if (btnRef.current?.contains(e.target) || popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onMove = () => setOpen(false);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open]);

  const title = pollDetail?.title || slot?.default_poll_title || 'Flex Poll Slot';
  const options =
    Array.isArray(pollDetail?.options) && pollDetail.options.length > 0
      ? pollDetail.options
      : Array.isArray(slot?.default_poll_options)
        ? slot.default_poll_options
        : [];

  return (
    <span className="inline-flex">
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          if (isLive && onNavigatePolls) {
            onNavigatePolls();
          } else {
            setOpen((v) => !v);
          }
        }}
        aria-expanded={isLive ? undefined : open}
        className={`pw-press inline-flex min-h-[34px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors sm:min-h-[32px] ${
          isLive
            ? 'border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            : 'border-amber-500/30 bg-amber-50 text-amber-800 hover:bg-amber-100'
        }`}
      >
        <Vote className="h-2.5 w-2.5" aria-hidden="true" />
        {isLive ? 'Vote Live →' : 'Student Poll'}
      </button>

      {!isLive &&
        open &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            aria-label={title}
            style={{
              position: 'fixed',
              top: pos ? `${pos.top}px` : '-9999px',
              left: pos ? `${pos.left}px` : '12px',
              width: pos ? `${pos.width}px` : '256px',
            }}
            className="pw-popover-in-right z-50 rounded-2xl border border-stone-200 bg-white p-3 text-left shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-stone-100 pb-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-stone-900">{title}</p>
                <p className="text-[10px] text-stone-500">Poll closed · Default &amp; candidates</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close poll options"
                className="rounded-full p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              Default Dish
            </p>
            <p className="mt-0.5 text-xs font-medium text-stone-800">{slot?.menu_items}</p>
            {options.length > 0 && (
              <div className="mt-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Candidate Options
                </p>
                <ul className="mt-1 space-y-1">
                  {options.map((opt) => (
                    <li
                      key={opt.label}
                      className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-2 py-1 text-[11px] text-stone-700"
                    >
                      <span className="min-w-0">{opt.label}</span>
                      {opt.diet_tag && (
                        <span className="shrink-0 rounded-full border border-stone-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-stone-600">
                          {formatDietLabel(opt.diet_tag)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {onNavigatePolls && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigatePolls();
                }}
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-xl border border-stone-200 bg-stone-50 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
              >
                Open Dish Polls
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

function SlotCell({ slot, pollDetail = null, isPollOverlay = false, isPollLive = false, onNavigatePolls }) {
  if (!slot) return <span className="text-xs text-stone-400">-</span>;
  const showPoll = Boolean(slot.is_poll_slot || isPollOverlay || isPollLive);
  return (
    <div className="min-w-0">
      <p className="text-xs leading-snug text-stone-800">{slot.menu_items}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <DietIndicators text={slot.dietary_options} />
        {showPoll && (
          <StudentPollBadge
            slot={slot}
            pollDetail={pollDetail}
            isLive={isPollLive}
            onNavigatePolls={onNavigatePolls}
          />
        )}
      </div>
    </div>
  );
}

export function WeeklyMenuPage({ token, onNavigatePolls }) {
  const { showToast } = useToast();
  const cacheKey = userCacheKey(token, 'weekly-menu-routine');
  const initialData = readCacheData(cacheKey);
  const [data, setData] = useState(() => initialData ?? null);
  const [loading, setLoading] = useState(() => initialData === undefined);
  const [modeFilter, setModeFilter] = useState('all');
  const [openDays, setOpenDays] = useState(() => new Set([getIstWeekday()]));

  const loadWeeklyMenu = useCallback(
    async (signal) => {
      try {
        const res = await api.getWeeklyMenu(token, { signal });
        if (signal?.aborted) return;
        writeCache(cacheKey, res);
        setData(res);
        if (typeof res?.today_weekday === 'number') {
          setOpenDays((prev) => (prev.size === 0 ? new Set([res.today_weekday]) : prev));
        }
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

  const todayWeekday =
    typeof data?.today_weekday === 'number' ? data.today_weekday : getIstWeekday();

  const todayOverlayTag = useMemo(() => {
    const overlays = data?.overlays || {};
    const ov = overlays[String(todayWeekday)] || overlays[todayWeekday] || null;
    return ov?.day_tag && ov.day_tag !== 'normal' ? ov.day_tag : null;
  }, [data, todayWeekday]);

  const rows = useMemo(() => {
    if (!data?.regular) return [];
    const overlays = data.overlays || {};
    return data.regular.map((day) => {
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
                  (overlayTag === 'festive_special' ||
                    overlayTag === 'campus_special' ||
                    overlayTag === 'holiday')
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
        isToday: day.weekday === todayWeekday,
        activeTag,
        overlayTag,
        slots: effectiveSlots,
        pollOverlaySlots: new Set(ov?.poll_slots || []),
        activePollSlots: new Set(ov?.active_poll_slots || []),
        pollDetails: ov?.poll_details || {},
      };
    });
  }, [data, modeFilter, todayWeekday]);

  const toggleDay = (weekday) => {
    setOpenDays((prev) => {
      const next = new Set(prev);
      if (next.has(weekday)) next.delete(weekday);
      else next.add(weekday);
      return next;
    });
  };

  const todayOverrideMode =
    todayOverlayTag === 'exam_week'
      ? { mode: 'exam_week', label: 'Exam Week menu active today →', tone: 'amber' }
      : todayOverlayTag
        ? { mode: 'festive_special', label: 'Special menu active today →', tone: 'emerald' }
        : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="pw-heading flex items-center gap-2 text-2xl font-bold tracking-tight text-stone-900">
            <CalendarRange className="h-6 w-6 text-emerald-700" aria-hidden="true" />
            Weekly Menu
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Monday–Sunday routine with live overrides for this week.{' '}
            <span className="font-medium text-stone-500">All times in IST.</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadWeeklyMenu()}
          aria-label="Refresh weekly menu"
          className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <div className="overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <GlassSegmented
            ariaLabel="Filter weekly menu mode"
            value={modeFilter}
            onChange={setModeFilter}
            size="sm"
            nowrap
            options={MODE_OPTIONS}
          />
        </div>

        {modeFilter === 'normal' && todayOverrideMode && (
          <button
            type="button"
            onClick={() => setModeFilter(todayOverrideMode.mode)}
            className={`pw-press inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
              todayOverrideMode.tone === 'amber'
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {todayOverrideMode.label}
          </button>
        )}
      </div>

      {modeFilter === 'festive_special' && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
          Festive / Campus Special preset preview: applies on announced celebration dates with separate Veg and Non-Veg counters.
        </p>
      )}
      {modeFilter === 'exam_week' && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
          Exam Week preset preview: light, steady-energy meals with zero heavy deep-fried items.
        </p>
      )}

      {loading ? (
        <div className="mt-4">
          <MenuSkeleton />
        </div>
      ) : modeFilter === 'festive_special' || modeFilter === 'exam_week' ? (
        <div key={modeFilter} className="animate-fade-in-up mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SLOT_HEADERS.map((sh) => {
            const presetSlot =
              modeFilter === 'exam_week' ? data?.exam_week?.[sh.key] : data?.festive_special?.[sh.key];
            return (
              <div
                key={sh.key}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2">
                  <span className="text-sm font-bold text-stone-900">{sh.label}</span>
                  <span className="text-xs font-medium tabular-nums text-stone-500">{sh.time}</span>
                </div>
                <div className="mt-2.5">
                  <SlotCell slot={presetSlot} onNavigatePolls={onNavigatePolls} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div key={modeFilter} className="animate-fade-in-up mt-4">
          {/* Desktop Monday-Sunday Table (xl+ so tablets never clip Dinner column) */}
          <div className="hidden overflow-visible rounded-2xl border border-stone-200 bg-white shadow-xs xl:block">
            <div className="pw-scrollbar overflow-x-auto overflow-y-visible rounded-2xl">
              <table className="w-full min-w-[820px] table-fixed text-left">
                <thead className="border-b border-stone-200 bg-stone-50">
                  <tr>
                    <th className="w-36 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
                      Day
                    </th>
                    {SLOT_HEADERS.map((sh) => (
                      <th key={sh.key} className="px-3.5 py-2.5">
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
                  {rows.map((row) => {
                    const rowTint = row.isToday
                      ? row.activeTag === 'exam_week'
                        ? 'bg-amber-50/60'
                        : 'bg-emerald-50/55'
                      : row.activeTag === 'exam_week'
                        ? 'bg-amber-50/30'
                        : row.activeTag
                          ? 'bg-emerald-50/30'
                          : 'bg-white';
                    return (
                      <tr
                        key={row.weekday}
                        className={`align-top transition-colors ${rowTint}`}
                      >
                        <td
                          className={`px-3.5 py-2.5 ${
                            row.isToday
                              ? row.activeTag === 'exam_week'
                                ? 'border-l-2 border-l-amber-500'
                                : 'border-l-2 border-l-emerald-600'
                              : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-stone-900">
                              {row.day_name}
                            </span>
                            {row.isToday && (
                              <span className="inline-flex rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                                Today
                              </span>
                            )}
                          </div>
                          {row.activeTag && (
                            <div className="mt-1">
                              <DayTagBadge tag={row.activeTag} />
                            </div>
                          )}
                        </td>
                        {SLOT_HEADERS.map((sh) => (
                          <td key={sh.key} className="px-3.5 py-2.5">
                            <SlotCell
                              slot={row.slots?.[sh.key]}
                              pollDetail={row.pollDetails?.[sh.key] || null}
                              isPollOverlay={row.pollOverlaySlots.has(sh.key)}
                              isPollLive={row.activePollSlots.has(sh.key)}
                              onNavigatePolls={onNavigatePolls}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Collapsible Day Cards (2×2 meal grid on tablet, zero clipping) */}
          <div className="space-y-2.5 xl:hidden">
            {rows.map((row) => {
              const isOpen = openDays.has(row.weekday);
              return (
                <article
                  key={row.weekday}
                  className={`overflow-hidden rounded-2xl border shadow-xs ${
                    row.isToday
                      ? row.activeTag === 'exam_week'
                        ? 'border-amber-300 bg-amber-50/35'
                        : 'border-emerald-300 bg-emerald-50/25'
                      : row.activeTag === 'exam_week'
                        ? 'border-amber-200 bg-white'
                        : row.activeTag
                          ? 'border-emerald-200 bg-white'
                          : 'border-stone-200 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleDay(row.weekday)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-stone-900">{row.day_name}</span>
                      {row.isToday && (
                        <span className="inline-flex rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                          Today
                        </span>
                      )}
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
                    <div className="grid grid-cols-1 divide-y divide-stone-100 border-t border-stone-100 bg-white px-4 pb-3 md:grid-cols-2 md:gap-3 md:divide-y-0 md:pt-3">
                      {SLOT_HEADERS.map((sh) => (
                        <div key={sh.key} className="py-2.5 md:rounded-xl md:border md:border-stone-100 md:bg-stone-50/60 md:p-3">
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
                            pollDetail={row.pollDetails?.[sh.key] || null}
                            isPollOverlay={row.pollOverlaySlots.has(sh.key)}
                            isPollLive={row.activePollSlots.has(sh.key)}
                            onNavigatePolls={onNavigatePolls}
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
