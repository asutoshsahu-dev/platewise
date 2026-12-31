import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  FileDown,
  HeartHandshake,
  Megaphone,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Send,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_AMBER_BTN_CLS,
  SEMANTIC_EXPIRED_BTN_CLS,
  SEMANTIC_EXPIRED_CLS,
  SEMANTIC_EXPIRED_CONTAINER_CLS,
  SEMANTIC_GREEN_BTN_CLS,
} from '../components/GlassControls';
import { Collapsible } from '../components/Collapsible';
import { MealSlotBadge } from '../components/MealCard';

const DonateFoodModal = lazy(() =>
  import('../components/DonateFoodModal').then((m) => ({ default: m.DonateFoodModal })),
);
const ExportPdfModal = lazy(() =>
  import('../components/ExportPdfModal').then((m) => ({ default: m.ExportPdfModal })),
);
import { PrepBoardSkeleton } from '../components/Skeletons';
import { DayTagBadge } from '../components/StatusPill';
import { useToast } from '../context/ToastContext';
import {
  formatIstTime,
  formatMealType,
  formatPlates,
  formatRelativeTimeAgo,
  formatShortDate,
  formatSurplusTarget,
  formatTimeWindow,
  groupMealsByDate,
} from '../format';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useValueChangeFlash } from '../hooks/useValueChangeFlash';

export function ManagerPrepBoard({ token, user = null }) {
  const { showToast } = useToast();
  const boardCacheKey = userCacheKey(token, 'prep-board');
  const initialBoard = readCacheData(boardCacheKey);
  const [meals, setMeals] = useState(() => initialBoard?.meals ?? []);
  const [todaySlots, setTodaySlots] = useState(() => initialBoard?.todaySlots ?? []);
  const [selectedTodayMealId, setSelectedTodayMealId] = useState(() => {
    const slots = initialBoard?.todaySlots ?? [];
    const firstOpen = slots.find((s) => !s.is_locked) ?? slots[slots.length - 1] ?? null;
    return firstOpen?.meal_id ?? null;
  });
  const [unresponsive, setUnresponsive] = useState(() => {
    const slots = initialBoard?.todaySlots ?? [];
    const firstOpen = slots.find((s) => !s.is_locked) ?? slots[slots.length - 1] ?? null;
    return (firstOpen && readCacheData(userCacheKey(token, `unresponsive:${firstOpen.meal_id}`))) || [];
  });
  const [selectedMealId, setSelectedMealId] = useState(() => {
    const slots = initialBoard?.todaySlots ?? [];
    const firstOpen = slots.find((s) => !s.is_locked) ?? slots[slots.length - 1] ?? null;
    return firstOpen?.meal_id ?? initialBoard?.meals?.[0]?.id ?? null;
  });
  const [summary, setSummary] = useState(() => {
    const slots = initialBoard?.todaySlots ?? [];
    const firstOpen = slots.find((s) => !s.is_locked) ?? slots[slots.length - 1] ?? null;
    const mid = firstOpen?.meal_id ?? initialBoard?.meals?.[0]?.id ?? null;
    return (mid && readCacheData(userCacheKey(token, `prep-summary:${mid}`))?.summary) || null;
  });
  const [surplusAlerts, setSurplusAlerts] = useState(() => {
    const slots = initialBoard?.todaySlots ?? [];
    const firstOpen = slots.find((s) => !s.is_locked) ?? slots[slots.length - 1] ?? null;
    const mid = firstOpen?.meal_id ?? initialBoard?.meals?.[0]?.id ?? null;
    return (mid && readCacheData(userCacheKey(token, `prep-summary:${mid}`))?.alerts) || [];
  });
  const [alertTarget, setAlertTarget] = useState('both');
  const [alertPlates, setAlertPlates] = useState('');
  const [alertContactName, setAlertContactName] = useState(user?.name || '');
  const [alertContactPhone, setAlertContactPhone] = useState(user?.phone || '');
  const [alertNote, setAlertNote] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [nudgeDispatchCard, setNudgeDispatchCard] = useState(null);
  const [nudgingKey, setNudgingKey] = useState(null);
  const [markingUserId, setMarkingUserId] = useState(null);
  const [busyAlertId, setBusyAlertId] = useState(null);
  const [copiedMsgKey, setCopiedMsgKey] = useState(null);
  const [loading, setLoading] = useState(() => initialBoard === undefined);
  const [closedNoResponseOpen, setClosedNoResponseOpen] = useState(false);
  const [pendingSearch, setPendingSearch] = useState('');
  const debouncedPendingSearch = useDebouncedValue(pendingSearch, 200);
  const [showAllPending, setShowAllPending] = useState(false);
  const [showExportPdf, setShowExportPdf] = useState(false);
  const [showDonateModal, setShowDonateModal] = useState(false);
  const [defaultPickupGate, setDefaultPickupGate] = useState(
    () => initialBoard?.defaultPickupGate || 'Dining Hall Gate 1',
  );
  const [specialDietCounts, setSpecialDietCounts] = useState(
    () => initialBoard?.specialDietCounts || { fasting: 0, sick: 0 },
  );
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const surplusSectionRef = useRef(null);

  const loadBoard = useCallback(async (signal) => {
    setError('');
    try {
      const [list, slots, contacts, reqs] = await Promise.all([
        api.getManagerMeals(token, 'upcoming_7', { signal }),
        api.getTodayPrep(token, { signal }),
        api.getComplaintContacts(token, { signal }).catch(() => null),
        api.getSpecialRequests(token, { signal }).catch(() => []),
      ]);
      if (signal?.aborted) return;
      setMeals(list);
      setTodaySlots(slots);
      const nextGate = contacts?.default_pickup_gate || 'Dining Hall Gate 1';
      if (contacts?.default_pickup_gate) {
        setDefaultPickupGate(contacts.default_pickup_gate);
      }
      let nextDiet = { fasting: 0, sick: 0 };
      if (Array.isArray(reqs)) {
        const activeReqs = reqs.filter((r) =>
          ['pending_approval', 'awaiting_payment', 'paid', 'preparing', 'prepared'].includes(r.status),
        );
        const fasting = activeReqs.filter((r) => /fast|vrat/i.test(`${r.dish_name} ${r.notes || ''}`)).length;
        const sick = activeReqs.filter((r) => /sick|khichdi|bland|fever|diet/i.test(`${r.dish_name} ${r.notes || ''}`)).length;
        nextDiet = { fasting, sick };
        setSpecialDietCounts(nextDiet);
      }
      writeCache(boardCacheKey, {
        meals: list,
        todaySlots: slots,
        defaultPickupGate: nextGate,
        specialDietCounts: nextDiet,
      });
      setNowMs(Date.now());

      const firstOpenToday = slots.find((s) => !s.is_locked) ?? slots[slots.length - 1] ?? null;
      const defaultTodayId = firstOpenToday?.meal_id ?? null;

      setSelectedTodayMealId((prev) =>
        prev && slots.some((s) => s.meal_id === prev) ? prev : defaultTodayId,
      );

      const fallbackUpcoming = list
        .filter((m) => new Date(m.ends_at).getTime() >= Date.now())
        .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
      const initialMealId = defaultTodayId ?? fallbackUpcoming[0]?.id ?? list[0]?.id ?? null;
      setSelectedMealId((prev) => prev ?? initialMealId);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load kitchen prep board.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, boardCacheKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadBoard(controller.signal);
    return () => controller.abort();
  }, [loadBoard]);

  const loadUnresponsive = useCallback(async (signal) => {
    if (!selectedTodayMealId) {
      setUnresponsive([]);
      return;
    }
    try {
      const rows = await api.getUnresponsiveStudents(token, selectedTodayMealId, { signal });
      if (signal?.aborted) return;
      writeCache(userCacheKey(token, `unresponsive:${selectedTodayMealId}`), rows);
      setUnresponsive(rows);
      setNowMs(Date.now());
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load pending students.');
    }
  }, [token, selectedTodayMealId]);

  const loadSummary = useCallback(async (signal) => {
    if (!selectedMealId) return;
    try {
      const [prep, alerts] = await Promise.all([
        api.getPrepSummary(token, selectedMealId, { signal }),
        api.getSurplusAlerts(token, selectedMealId, { signal }).catch(() => []),
      ]);
      if (signal?.aborted) return;
      writeCache(userCacheKey(token, `prep-summary:${selectedMealId}`), { summary: prep, alerts });
      setSummary(prep);
      setSurplusAlerts(alerts);
      const prepared = prep.confirmed_plates_to_prepare ?? prep.plates_to_cook ?? 0;
      const unclaimedPreparedCount = Math.max(0, prepared - (prep.checked_in_count || 0));
      setAlertPlates((prev) => prev || String(Math.max(1, unclaimedPreparedCount || 1)));
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load kitchen prep summary.');
    }
  }, [token, selectedMealId]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadBoard(), loadUnresponsive(), loadSummary()]);
    showToast({ tone: 'stone', text: 'Prep board refreshed.' });
  }, [loadBoard, loadUnresponsive, loadSummary, showToast]);

  useEffect(() => {
    const controller = new AbortController();
    loadUnresponsive(controller.signal);
    return () => controller.abort();
  }, [loadUnresponsive]);

  useEffect(() => {
    const controller = new AbortController();
    loadSummary(controller.signal);
    return () => controller.abort();
  }, [loadSummary]);

  useEffect(() => {
    const sync = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadBoard();
        loadUnresponsive();
        loadSummary();
      }
    }, 30000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadBoard();
        loadUnresponsive();
        loadSummary();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(sync);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadBoard, loadUnresponsive, loadSummary]);

  const handleSelectTodaySlot = (mealId) => {
    setSelectedTodayMealId(mealId);
    setSelectedMealId(mealId);
    setAlertPlates('');
    setPendingSearch('');
    setShowAllPending(false);
    setNudgeDispatchCard(null);
    setClosedNoResponseOpen(false);
  };

  const handleCopyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgKey(key);
      showToast({ tone: 'emerald', text: 'Message copied to clipboard.' });
      setTimeout(() => setCopiedMsgKey(null), 1800);
    } catch {
      setCopiedMsgKey(null);
    }
  };

  const handleNudge = async (userIds, channel, keyLabel) => {
    if (!selectedTodayMealId || !userIds.length) return;
    setNudgeDispatchCard(null);
    setNudgingKey(keyLabel);
    try {
      const res = await api.nudgeStudents(token, selectedTodayMealId, userIds, channel);
      const first = res.dispatches[0] ?? null;
      if (channel === 'message' && first && res.sent_count === 1) {
        navigator.clipboard?.writeText(first.message_text).catch(() => {});
      }
      if (channel === 'call' && first?.phone) {
        navigator.clipboard?.writeText(first.phone).catch(() => {});
      }

      const cooldownNote =
        res.skipped_cooldown_count > 0
          ? ` (${res.skipped_cooldown_count} skipped: already nudged within 30m)`
          : '';
      const messageText =
        channel === 'call'
          ? `Call logged for ${first?.name || 'student'}${first?.phone ? ` (${first.phone} copied)` : ''}. Tap Dial below to place the call.`
          : res.sent_count === 1 && first
            ? `In-app confirmation sent to ${first.name}. Message copied for SMS/WhatsApp.`
            : `Sent in-app confirmation alerts to ${res.sent_count} students${cooldownNote}.`;
      showToast({ tone: 'emerald', text: messageText });
      if (res.sent_count === 1 && first) {
        setNudgeDispatchCard({ text: messageText, dispatch: first });
      }
      await Promise.all([loadBoard(), loadUnresponsive()]);
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not send confirmation nudge.' });
    } finally {
      setNudgingKey(null);
    }
  };

  const handleQuickMark = async (student, nextStatus) => {
    if (!selectedTodayMealId) return;
    setNudgeDispatchCard(null);
    setMarkingUserId(student.id);
    try {
      const res = await api.markStudentResponse(token, selectedTodayMealId, student.id, nextStatus);
      if (res.prep_slot) {
        setTodaySlots((prev) =>
          prev.map((slot) =>
            slot.meal_id === res.prep_slot.meal_id ? res.prep_slot : slot,
          ),
        );
      }
      setUnresponsive((prev) => prev.filter((row) => row.id !== student.id));
      const creditNote =
        res.delta_paise > 0
          ? ` ₹${(res.delta_paise / 100).toFixed(2)} credited to wallet.`
          : '';
      showToast({
        tone: 'emerald',
        text: `Marked ${student.name} as ${nextStatus === 'eating' ? 'Eating' : 'Skipping'}.${creditNote}`,
      });
      await loadSummary();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not update student response.' });
    } finally {
      setMarkingUserId(null);
    }
  };

  const handleSendSurplus = async (event) => {
    event.preventDefault();
    if (!selectedMealId) return;
    const prepared = summary?.confirmed_plates_to_prepare ?? activeTodaySlot?.plates_to_prepare ?? 0;
    const defaultUnclaimed = Math.max(0, prepared - (summary?.checked_in_count || 0));
    const count = Number(alertPlates || defaultUnclaimed || 0);
    if (!Number.isInteger(count) || count <= 0) {
      showToast({ tone: 'rose', text: 'Enter a positive whole number of surplus plates.' });
      return;
    }
    setSendingAlert(true);
    try {
      await api.createSurplusAlert(token, {
        meal_id: selectedMealId,
        target_group: alertTarget,
        available_plates: count,
        contact_name: alertContactName.trim() || null,
        contact_phone: alertContactPhone.trim() || null,
        pickup_note: alertNote.trim() || null,
      });
      showToast({
        tone: 'emerald',
        text: `Surplus Alert created for ${count} plates. Copy the rescue message below to notify staff/volunteers.`,
      });
      setAlertNote('');
      await loadSummary();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Failed to send surplus alert.' });
    } finally {
      setSendingAlert(false);
    }
  };

  const handleAlertStatus = async (alertId, nextStatus) => {
    if (busyAlertId != null) return;
    setBusyAlertId(alertId);
    try {
      await api.updateSurplusAlert(token, alertId, nextStatus);
      showToast({ tone: 'emerald', text: `Surplus alert marked ${nextStatus}.` });
      await loadSummary();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not update alert status.' });
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleCopyAlert = async (alert) => {
    try {
      await navigator.clipboard.writeText(alert.share_message);
      setCopiedId(alert.id);
      showToast({ tone: 'emerald', text: 'Rescue alert message copied.' });
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const activeTodaySlot =
    todaySlots.find((s) => s.meal_id === selectedTodayMealId) ?? todaySlots[0] ?? null;
  const platesFlash = useValueChangeFlash(activeTodaySlot?.plates_to_prepare);
  const readyStudents = unresponsive.filter((s) => !s.cooldown_active);
  const normalizedPendingQuery = debouncedPendingSearch.trim().toLowerCase();
  const filteredUnresponsive = normalizedPendingQuery
    ? unresponsive.filter((stu) => {
        const hay = `${stu.name || ''} ${stu.student_id || ''} ${stu.hostel_block || ''} ${stu.room_no || ''} ${stu.phone || ''}`.toLowerCase();
        return hay.includes(normalizedPendingQuery);
      })
    : unresponsive;
  const visibleUnresponsive = showAllPending
    ? filteredUnresponsive
    : filteredUnresponsive.slice(0, 5);
  const hiddenPendingCount = Math.max(0, filteredUnresponsive.length - visibleUnresponsive.length);

  const selectedMeal = meals.find((m) => m.id === selectedMealId) ?? null;
  const upcomingMeals = meals
    .filter((m) => new Date(m.ends_at).getTime() >= nowMs)
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const groupedSchedule = groupMealsByDate(upcomingMeals, nowMs);

  const totalGuestsForSlot = activeTodaySlot
    ? activeTodaySlot.active_guest_passes + activeTodaySlot.used_guest_passes
    : 0;

  // Single unified prepared-plate count shared by Prepare banner & Surplus Pool.
  const preparedPlates =
    summary?.confirmed_plates_to_prepare ?? activeTodaySlot?.plates_to_prepare ?? 0;
  const scannedCount = summary?.checked_in_count ?? 0;
  const unclaimedPrepared = Math.max(0, preparedPlates - scannedCount);
  const servedPct =
    preparedPlates > 0 ? Math.min(100, Math.round((scannedCount / preparedPlates) * 100)) : 0;
  const isBeforeServing =
    selectedMeal ? nowMs < new Date(selectedMeal.starts_at).getTime() : false;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Kitchen Prep Board
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Live headcounts, student confirmations, and surplus rescue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDonateModal(true)}
            className="pw-press inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-800 backdrop-blur-md hover:border-emerald-500/40 hover:bg-emerald-500/25"
          >
            <HeartHandshake className="h-4 w-4" aria-hidden="true" />
            Donate Food
          </button>
          <button
            type="button"
            onClick={() => setShowExportPdf(true)}
            className={`inline-flex min-h-[42px] items-center gap-1.5 px-4 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={refreshAll}
            aria-label="Refresh prep board"
            className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="animate-fade-in-up mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {loading ? (
        <PrepBoardSkeleton />
      ) : todaySlots.length === 0 && !summary ? (
        <div className="animate-fade-in-up mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <Utensils className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">
            No meals scheduled yet. Add a meal in the Menu tab to view headcounts.
          </p>
        </div>
      ) : (
        <>
          {/* Top Strip: All 4 of Today's Meals */}
          {todaySlots.length > 0 && (
            <section aria-label="Today's four meal slots" className="mt-6">
              <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
                {todaySlots.map((slot) => {
                  const active = slot.meal_id === activeTodaySlot?.meal_id;
                  return (
                    <button
                      key={slot.meal_id}
                      type="button"
                      onClick={() => handleSelectTodaySlot(slot.meal_id)}
                      aria-pressed={active}
                      className={`pw-press flex h-full flex-col justify-between rounded-2xl border p-3 text-left backdrop-blur-md sm:p-5 ${
                        active
                          ? 'border-emerald-500/60 bg-white ring-2 ring-emerald-500/60 shadow-xs'
                          : slot.is_locked
                            ? 'border-stone-200/80 bg-stone-900/[0.04] text-stone-400 hover:bg-stone-900/[0.07]'
                            : 'border-stone-200/80 bg-white/80 hover:border-stone-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex w-full flex-wrap items-center justify-between gap-1.5">
                        <MealSlotBadge
                          mealType={slot.meal_type}
                          compact
                          muted={slot.is_locked && !active}
                        />
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-sm sm:px-2 ${
                            slot.is_locked
                              ? SEMANTIC_EXPIRED_CLS
                              : 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                          }`}
                        >
                          {slot.is_locked ? 'Closed' : 'Open'}
                        </span>
                      </div>

                      <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="pw-heading text-3xl font-extrabold tabular-nums text-stone-900">
                          {slot.plates_to_prepare}
                        </span>
                        <span className="text-xs font-medium text-stone-600">
                          {slot.plates_to_prepare === 1 ? 'plate' : 'plates'}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[11px] tabular-nums text-stone-500">
                          {slot.confirmed_eating} eat · {slot.confirmed_skipped} skip
                        </span>
                        {slot.not_responded_count > 0 ? (
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                              slot.is_locked
                                ? SEMANTIC_EXPIRED_CLS
                                : 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                            }`}
                          >
                            {slot.not_responded_count} pending
                          </span>
                        ) : (
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              slot.is_locked
                                ? SEMANTIC_EXPIRED_CLS
                                : 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                            }`}
                          >
                            All confirmed
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Selected Today Meal Prep Banner + 4 Breakdown KPIs */}
          {activeTodaySlot && (
            <section
              key={activeTodaySlot.meal_id}
              aria-label="Selected meal live prep summary"
              className="animate-fade-in-up mt-6 space-y-5"
            >
              <div className="relative overflow-hidden rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.09] p-6 backdrop-blur-md">
                {platesFlash.direction && (
                  <div
                    key={platesFlash.key}
                    aria-hidden="true"
                    className={`pw-flash-ring absolute inset-0 rounded-2xl border-2 ${
                      platesFlash.direction === 'up'
                        ? 'pw-flash-up border-emerald-500/60 bg-emerald-500/10'
                        : 'pw-flash-down border-amber-500/60 bg-amber-500/10'
                    }`}
                  />
                )}
                <div className="relative flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="pw-heading text-2xl font-extrabold tabular-nums text-stone-900 sm:text-3xl">
                        Prepare {activeTodaySlot.plates_to_prepare}{' '}
                        {activeTodaySlot.plates_to_prepare === 1 ? 'Plate' : 'Plates'}
                      </h2>
                      {!activeTodaySlot.is_locked && activeTodaySlot.not_responded_count > 0 && (
                        <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/12 px-3 py-1 text-xs font-semibold tabular-nums text-amber-800 backdrop-blur-sm">
                          + {activeTodaySlot.not_responded_count} unconfirmed pending
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-stone-700">
                      <span className="font-semibold">
                        {formatMealType(activeTodaySlot.meal_type)}
                      </span>{' '}
                      · {activeTodaySlot.menu_items}
                    </p>
                    {activeTodaySlot.cooking_formula_note && (
                      <p className="mt-1.5 text-xs font-medium text-emerald-900/80">
                        {activeTodaySlot.cooking_formula_note}
                      </p>
                    )}
                    {activeTodaySlot.dietary_counts && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {[
                          { key: 'veg', label: 'Veg', cls: 'border-emerald-200 bg-white/80 text-emerald-800' },
                          { key: 'non_veg', label: 'Non-Veg', cls: 'border-rose-200 bg-white/80 text-rose-700' },
                          { key: 'eggetarian', label: 'Egg', cls: 'border-amber-200 bg-white/80 text-amber-800' },
                          { key: 'jain', label: 'Jain', cls: 'border-emerald-300 bg-white/80 text-emerald-900' },
                        ]
                          .filter((d) => Number(activeTodaySlot.dietary_counts[d.key] || 0) > 0)
                          .map((d) => (
                            <span
                              key={d.key}
                              className={`rounded-full border px-2 py-0.5 font-semibold tabular-nums ${d.cls}`}
                            >
                              {d.label}: {activeTodaySlot.dietary_counts[d.key]}
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                      Serving Window
                    </p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-stone-900">
                      {formatTimeWindow(activeTodaySlot.starts_at, activeTodaySlot.ends_at)}
                    </p>
                    <p className="text-xs tabular-nums text-stone-600">
                      Cutoff: {formatIstTime(activeTodaySlot.cutoff_at)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-2xl border border-stone-200/80 bg-white/85 p-5 backdrop-blur-sm">
                  <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                    Confirmed Eating
                  </p>
                  <p className="pw-heading mt-1.5 text-3xl font-extrabold tabular-nums text-emerald-800">
                    {activeTodaySlot.confirmed_eating}
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-xs tabular-nums text-stone-500">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    of {activeTodaySlot.total_students} students
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200/80 bg-white/85 p-5 backdrop-blur-sm">
                  <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                    Guest Passes
                  </p>
                  <p className="pw-heading mt-1.5 text-3xl font-extrabold tabular-nums text-stone-900">
                    {activeTodaySlot.active_guest_passes}
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-stone-500">
                    {activeTodaySlot.used_guest_passes > 0
                      ? `+ ${activeTodaySlot.used_guest_passes} already scanned`
                      : `${totalGuestsForSlot} total guest plates`}
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200/80 bg-white/85 p-5 backdrop-blur-sm">
                  <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                    Skipped
                  </p>
                  <p className="pw-heading mt-1.5 text-3xl font-extrabold tabular-nums text-stone-900">
                    {activeTodaySlot.confirmed_skipped}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">Marked skipping</p>
                </div>

                <div
                  className={`rounded-2xl border p-5 backdrop-blur-sm ${
                    activeTodaySlot.is_locked
                      ? 'border-stone-200/80 bg-stone-900/[0.05]'
                      : activeTodaySlot.not_responded_count > 0
                        ? 'border-amber-500/25 bg-amber-500/12'
                        : 'border-stone-200/80 bg-white/85'
                  }`}
                >
                  <p
                    className={`text-xs font-medium uppercase tracking-wider ${
                      activeTodaySlot.is_locked ? 'text-stone-400' : 'text-amber-800'
                    }`}
                  >
                    Not Responded
                  </p>
                  <p
                    className={`pw-heading mt-1.5 text-3xl font-extrabold tabular-nums ${
                      activeTodaySlot.is_locked ? 'text-stone-400' : 'text-amber-800'
                    }`}
                  >
                    {activeTodaySlot.not_responded_count}
                  </p>
                  <p
                    className={`mt-1 text-xs tabular-nums ${
                      activeTodaySlot.is_locked ? 'text-stone-400' : 'text-stone-600'
                    }`}
                  >
                    {activeTodaySlot.is_locked
                      ? 'Closed'
                      : `${readyStudents.length} ready to nudge`}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Unresponsive Students Panel */}
          {activeTodaySlot &&
            (activeTodaySlot.is_locked ? (
              <section
                aria-label="Closed meal no-responses summary"
                className="mt-6 rounded-2xl border border-stone-200/80 bg-white/85 shadow-xs backdrop-blur-md"
              >
                {unresponsive.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 px-5 py-3.5">
                    <p className="text-sm font-medium text-stone-700">
                      All students responded · Cutoff Passed
                    </p>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${SEMANTIC_EXPIRED_CLS}`}
                    >
                      Closed
                    </span>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-expanded={closedNoResponseOpen}
                      onClick={() => setClosedNoResponseOpen((v) => !v)}
                      className="pw-press flex w-full items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-left hover:bg-stone-50/80"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="pw-heading text-sm font-bold tabular-nums text-stone-800 sm:text-base">
                          {unresponsive.length}{' '}
                          {unresponsive.length === 1 ? 'No-Response' : 'No-Responses'} · Cutoff Passed
                        </span>
                        <span
                          className={`hidden shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-semibold sm:inline-flex ${SEMANTIC_EXPIRED_CLS}`}
                        >
                          Closed
                        </span>
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-stone-500 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          closedNoResponseOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    <Collapsible open={closedNoResponseOpen}>
                      <div className="border-t border-stone-200/70 px-5 pb-4 pt-3">
                        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200/70 bg-stone-50/60">
                          {unresponsive.map((stu) => (
                            <li
                              key={stu.id}
                              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                            >
                              <span className="font-semibold text-stone-800">{stu.name}</span>
                              <span className="tabular-nums text-stone-500">
                                {stu.hostel_block || 'Hostel'}
                                {stu.room_no ? ` · Room ${stu.room_no}` : ''}
                                {stu.phone ? ` · ${stu.phone}` : ''}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </Collapsible>
                  </>
                )}
              </section>
            ) : (
            <section
              aria-label="Unresponsive students awaiting confirmation"
              className="mt-6 rounded-2xl border border-stone-200/80 bg-white/85 p-5 shadow-xs backdrop-blur-md"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="pw-heading text-lg font-bold tabular-nums text-stone-900">
                    Awaiting Response ({unresponsive.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-stone-600">
                    Send a short alert, call, or mark verbal answers below.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={readyStudents.length === 0 || nudgingKey === 'bulk'}
                  onClick={() =>
                    handleNudge(
                      readyStudents.map((s) => s.id),
                      'message',
                      'bulk',
                    )
                  }
                  className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap px-4 text-xs font-semibold ${
                    readyStudents.length === 0 ? SEMANTIC_EXPIRED_BTN_CLS : SEMANTIC_GREEN_BTN_CLS
                  }`}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {nudgingKey === 'bulk'
                    ? 'Sending...'
                    : unresponsive.length > 0 && readyStudents.length === 0
                      ? 'All Nudged (30m Cooldown)'
                      : readyStudents.length > 0 && readyStudents.length < unresponsive.length
                        ? `Message All Pending (${readyStudents.length})`
                        : 'Message All Pending'}
                </button>
              </div>

              {nudgeDispatchCard && (
                <div
                  role="status"
                  className="animate-fade-in-up mt-4 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-stone-800 backdrop-blur-sm"
                >
                  <p className="font-semibold">{nudgeDispatchCard.text}</p>
                  {nudgeDispatchCard.dispatch && (
                    <div className="mt-2 space-y-2">
                      <p className="rounded-xl border border-stone-200/80 bg-white px-3 py-2 text-[11px] text-stone-700">
                        {nudgeDispatchCard.dispatch.message_text}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(
                              nudgeDispatchCard.dispatch.message_text,
                              `toast-${nudgeDispatchCard.dispatch.user_id}`,
                            )
                          }
                          className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-[11px] font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                        >
                          {copiedMsgKey === `toast-${nudgeDispatchCard.dispatch.user_id}` ? (
                            <>
                              <Check className="pw-badge-pop h-3 w-3 text-emerald-600" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              Copy Text
                            </>
                          )}
                        </button>
                        {nudgeDispatchCard.dispatch.sms_link && (
                          <a
                            href={nudgeDispatchCard.dispatch.sms_link}
                            className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-[11px] font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                          >
                            <MessageSquare className="h-3 w-3" aria-hidden="true" />
                            Open SMS
                          </a>
                        )}
                        {nudgeDispatchCard.dispatch.whatsapp_link && (
                          <a
                            href={nudgeDispatchCard.dispatch.whatsapp_link}
                            target="_blank"
                            rel="noreferrer"
                            className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-[11px] font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            WhatsApp
                          </a>
                        )}
                        {nudgeDispatchCard.dispatch.tel_link && (
                          <a
                            href={nudgeDispatchCard.dispatch.tel_link}
                            className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-[11px] font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                          >
                            <Phone className="h-3 w-3" aria-hidden="true" />
                            Dial {nudgeDispatchCard.dispatch.phone}
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {unresponsive.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-6 text-center text-sm font-medium text-stone-700">
                  Everyone has responded for {formatMealType(activeTodaySlot.meal_type)}.
                </div>
              ) : (
                <>
                  <div className="relative mt-4">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={pendingSearch}
                      onChange={(e) => {
                        setPendingSearch(e.target.value);
                        setShowAllPending(false);
                      }}
                      placeholder="Search by name, Student ID, or room..."
                      aria-label="Search awaiting response students"
                      className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-stone-50/70 pl-9 pr-9 text-xs text-stone-900 placeholder:text-stone-400 focus:border-emerald-500/50 focus:bg-white focus:outline-none"
                    />
                    {pendingSearch && (
                      <button
                        type="button"
                        onClick={() => setPendingSearch('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 hover:bg-stone-200/70 hover:text-stone-700"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {filteredUnresponsive.length === 0 ? (
                    <p className="mt-3 rounded-xl border border-dashed border-stone-200 bg-stone-50/60 px-4 py-5 text-center text-xs text-stone-500">
                      No pending students match &ldquo;{pendingSearch.trim()}&rdquo;.
                    </p>
                  ) : (
                    <>
                      <ul
                        className={`mt-3 space-y-2.5 ${
                          showAllPending ? 'max-h-[420px] overflow-y-auto pr-1' : ''
                        }`}
                      >
                        {visibleUnresponsive.map((stu) => {
                    const lastLabel = stu.last_nudged_at
                      ? `${stu.last_nudge_channel === 'call' ? 'Called' : 'Messaged'} ${formatRelativeTimeAgo(stu.last_nudged_at, nowMs)}`
                      : 'Not contacted';
                    const isBusy = markingUserId === stu.id;
                    const msgKey = `msg-${stu.id}`;
                    const callKey = `call-${stu.id}`;
                    return (
                      <li
                        key={stu.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/70 bg-stone-50/60 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-stone-900">{stu.name}</p>
                            {stu.student_id && (
                              <span className="rounded-md bg-stone-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-stone-700">
                                {stu.student_id}
                              </span>
                            )}
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums backdrop-blur-sm ${
                                stu.cooldown_active
                                  ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                                  : stu.last_nudged_at
                                    ? 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600'
                                    : 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                              }`}
                            >
                              {lastLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs tabular-nums text-stone-600">
                            {stu.hostel_block || 'Hostel'}
                            {stu.room_no ? ` · Room ${stu.room_no}` : ''}
                            {stu.phone ? ` · ${stu.phone}` : ' · No phone saved'}
                          </p>
                        </div>

                        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                          <button
                            type="button"
                            disabled={
                              activeTodaySlot.is_locked ||
                              stu.cooldown_active ||
                              nudgingKey === msgKey ||
                              isBusy
                            }
                            onClick={() => handleNudge([stu.id], 'message', msgKey)}
                            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold sm:min-h-[36px] ${
                              activeTodaySlot.is_locked || stu.cooldown_active
                                ? SEMANTIC_EXPIRED_BTN_CLS
                                : GLASS_NEUTRAL_BTN_CLS
                            }`}
                          >
                            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                            {nudgingKey === msgKey ? 'Sending...' : 'Message'}
                          </button>

                          <button
                            type="button"
                            disabled={
                              activeTodaySlot.is_locked ||
                              stu.cooldown_active ||
                              !stu.phone ||
                              nudgingKey === callKey ||
                              isBusy
                            }
                            onClick={() => handleNudge([stu.id], 'call', callKey)}
                            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold sm:min-h-[36px] ${
                              activeTodaySlot.is_locked || stu.cooldown_active || !stu.phone
                                ? SEMANTIC_EXPIRED_BTN_CLS
                                : GLASS_NEUTRAL_BTN_CLS
                            }`}
                          >
                            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            {nudgingKey === callKey ? 'Dialing...' : 'Call'}
                          </button>

                          <div
                            role="group"
                            aria-label={`Quick mark ${stu.name}`}
                            className={`col-span-2 inline-flex items-center justify-center gap-0.5 p-0.5 sm:col-span-1 ${
                              activeTodaySlot.is_locked
                                ? SEMANTIC_EXPIRED_CONTAINER_CLS
                                : 'rounded-full border border-stone-200/75 bg-stone-900/[0.04] backdrop-blur-md'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={activeTodaySlot.is_locked || isBusy}
                              onClick={() => handleQuickMark(stu, 'eating')}
                              className={`min-h-[34px] flex-1 whitespace-nowrap rounded-full px-3 text-[11px] font-semibold sm:min-h-[32px] sm:flex-none ${
                                activeTodaySlot.is_locked
                                  ? 'cursor-not-allowed border border-transparent text-stone-400'
                                  : 'pw-press border border-transparent text-stone-700 hover:border-emerald-500/35 hover:bg-emerald-500/15 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50'
                              }`}
                            >
                              Eating
                            </button>
                            <button
                              type="button"
                              disabled={activeTodaySlot.is_locked || isBusy}
                              onClick={() => handleQuickMark(stu, 'skipped')}
                              className={`min-h-[34px] flex-1 whitespace-nowrap rounded-full px-3 text-[11px] font-semibold sm:min-h-[32px] sm:flex-none ${
                                activeTodaySlot.is_locked
                                  ? 'cursor-not-allowed border border-transparent text-stone-400'
                                  : 'pw-press border border-transparent text-stone-700 hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50'
                              }`}
                            >
                              Skip
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                      </ul>

                      {filteredUnresponsive.length > 5 && (
                        <div className="mt-3 flex justify-center">
                          <button
                            type="button"
                            onClick={() => setShowAllPending((v) => !v)}
                            className={`inline-flex min-h-[36px] items-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                          >
                            {showAllPending
                              ? 'Show first 5'
                              : `Show all (${hiddenPendingCount} more)`}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
            ))}

          {/* Live Check-In Progress & Surplus Pool */}
          {summary && (
            <section
              ref={surplusSectionRef}
              className="mt-6 rounded-2xl border border-amber-200/90 bg-white/85 p-5 shadow-xs backdrop-blur-md sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                      <Megaphone
                        className="h-4 w-4 text-amber-600"
                        aria-hidden="true"
                      />
                      Surplus Pool &amp; Rescue Alert (Staff / NGO)
                    </h2>
                    {selectedMeal && !todaySlots.some((s) => s.meal_id === selectedMeal.id) && activeTodaySlot && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMealId(activeTodaySlot.meal_id);
                          setAlertPlates('');
                        }}
                        className={`min-h-[28px] px-2.5 text-[11px] font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                      >
                        Back to Today
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">
                    {selectedMeal
                      ? `${formatShortDate(selectedMeal.meal_date)} · ${formatMealType(selectedMeal.meal_type)} — `
                      : ''}
                    <strong className="tabular-nums text-stone-900">{formatPlates(preparedPlates)}</strong>{' '}
                    prepared
                    {summary.not_responded_count > 0
                      ? ` · ${summary.not_responded_count} unconfirmed`
                      : ' · all confirmed'}
                    {(specialDietCounts.fasting > 0 || specialDietCounts.sick > 0) && (
                      <span className="ml-2 inline-flex flex-wrap gap-1.5">
                        {specialDietCounts.fasting > 0 && (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            {specialDietCounts.fasting} Fasting {specialDietCounts.fasting === 1 ? 'Plate' : 'Plates'}
                          </span>
                        )}
                        {specialDietCounts.sick > 0 && (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            {specialDietCounts.sick} Sick Diet
                          </span>
                        )}
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tabular-nums ${
                    summary.in_last_30_mins
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-stone-200 bg-stone-50 text-stone-700'
                  }`}
                >
                  {summary.in_last_30_mins && (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  )}
                  Unclaimed: {unclaimedPrepared} of {preparedPlates} prepared
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <div
                  className="h-2.5 min-w-[160px] flex-1 overflow-hidden rounded-full bg-stone-100"
                  role="progressbar"
                  aria-valuenow={servedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Live check-in turnout progress"
                >
                  <div
                    className="pw-bar-fill h-full w-full rounded-full bg-emerald-600"
                    style={{ transform: `translate3d(-${100 - servedPct}%, 0, 0)` }}
                  />
                </div>
                <span className="text-xs font-semibold tabular-nums text-stone-600">
                  {scannedCount} / {preparedPlates} scanned
                  {summary.active_transfers_count > 0 || summary.used_transfers_count > 0
                    ? ` · ${summary.active_transfers_count} active / ${summary.used_transfers_count} used transfers`
                    : ''}
                </span>
              </div>

              {isBeforeServing && selectedMeal ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-stone-50/80 px-4 py-3 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    Surplus rescue opens at{' '}
                    <strong className="text-stone-900">
                      {formatIstTime(selectedMeal.starts_at)}
                    </strong>{' '}
                    when serving begins.
                  </span>
                  <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-stone-500">
                    Locked early
                  </span>
                </div>
              ) : (
              <form
                onSubmit={handleSendSurplus}
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
              >
                <div className="sm:col-span-2 lg:col-span-2">
                  <p className="block text-xs font-medium text-stone-600">Notify Group</p>
                  <GlassChips
                    ariaLabel="Surplus alert target group"
                    value={alertTarget}
                    onChange={setAlertTarget}
                    size="sm"
                    options={[
                      { value: 'both', label: 'Staff & NGO', tone: 'amber' },
                      { value: 'staff_guards', label: 'Guards / Staff', tone: 'amber' },
                      { value: 'ngo_volunteers', label: 'NGO Volunteers', tone: 'amber' },
                    ]}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <label htmlFor="surp-plates" className="block text-xs font-medium text-stone-600">
                    Available Plates
                  </label>
                  <input
                    id="surp-plates"
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={alertPlates}
                    onChange={(e) => setAlertPlates(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs tabular-nums transition-colors duration-150 hover:border-stone-300"
                  />
                </div>
                <div>
                  <label htmlFor="surp-name" className="block text-xs font-medium text-stone-600">
                    Contact Name (optional)
                  </label>
                  <input
                    id="surp-name"
                    type="text"
                    maxLength={100}
                    placeholder="Contact name"
                    value={alertContactName}
                    onChange={(e) => setAlertContactName(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs transition-colors duration-150 hover:border-stone-300"
                  />
                </div>
                <div>
                  <label htmlFor="surp-phone" className="block text-xs font-medium text-stone-600">
                    Contact Phone (optional)
                  </label>
                  <input
                    id="surp-phone"
                    type="text"
                    maxLength={30}
                    placeholder="Phone number"
                    value={alertContactPhone}
                    onChange={(e) => setAlertContactPhone(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs transition-colors duration-150 hover:border-stone-300"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={sendingAlert}
                    className={`inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 px-4 text-xs font-semibold ${SEMANTIC_AMBER_BTN_CLS}`}
                  >
                    <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                    {sendingAlert ? 'Sending...' : 'Send Surplus Alert'}
                  </button>
                </div>
                <div className="sm:col-span-2 lg:col-span-6">
                  <label htmlFor="surp-note" className="block text-xs font-medium text-stone-600">
                    Pickup Instructions (optional)
                  </label>
                  <input
                    id="surp-note"
                    type="text"
                    maxLength={500}
                    placeholder="Pickup location & deadline (e.g. Dining Hall Gate 2, bring containers within 30 mins)"
                    value={alertNote}
                    onChange={(e) => setAlertNote(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs transition-colors duration-150 hover:border-stone-300"
                  />
                </div>
              </form>
              )}

              {surplusAlerts.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-stone-100 pt-3">
                  {surplusAlerts.map((al) => (
                    <div
                      key={al.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs transition-colors duration-150 hover:border-stone-300 hover:bg-white"
                    >
                      <div>
                        <span className="font-bold tabular-nums text-stone-900">
                          {formatPlates(al.available_plates)}
                        </span>{' '}
                        ·{' '}
                        <span className="font-semibold uppercase text-stone-700">{al.status}</span>{' '}
                        · {formatSurplusTarget(al.target_group)}
                        {al.pickup_note ? ` — ${al.pickup_note}` : ''}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyAlert(al)}
                          className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-[11px] font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                        >
                          {copiedId === al.id ? (
                            <>
                              <Check className="pw-badge-pop h-3 w-3 text-emerald-700" aria-hidden="true" />
                              Copied Msg
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              Copy Msg
                            </>
                          )}
                        </button>
                        {al.status === 'alerted' && (
                          <button
                            type="button"
                            disabled={busyAlertId === al.id}
                            onClick={() => handleAlertStatus(al.id, 'claimed')}
                            className={`min-h-[32px] px-3 text-[11px] font-semibold ${SEMANTIC_AMBER_BTN_CLS}`}
                          >
                            {busyAlertId === al.id ? 'Updating...' : 'Mark Claimed'}
                          </button>
                        )}
                        {al.status === 'claimed' && (
                          <button
                            type="button"
                            disabled={busyAlertId === al.id}
                            onClick={() => handleAlertStatus(al.id, 'distributed')}
                            className={`min-h-[32px] px-3 text-[11px] font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                          >
                            {busyAlertId === al.id ? 'Updating...' : 'Mark Distributed'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {groupedSchedule.length > 0 && (
            <section className="mt-8 space-y-6">
              <h2 className="text-lg font-semibold text-stone-900">7-Day Schedule</h2>
              {groupedSchedule.map((group) => {
                const dayTag =
                  group.meals.find((m) => m.day_tag === 'exam_week')?.day_tag ??
                  group.meals.find((m) => m.day_tag && m.day_tag !== 'normal')?.day_tag ??
                  null;
                return (
                <div key={group.date} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                        <CalendarDays className="h-4 w-4 text-stone-500" aria-hidden="true" />
                        {group.heading}
                      </h3>
                      {dayTag && <DayTagBadge tag={dayTag} />}
                    </div>
                    <span className="text-xs font-medium tabular-nums text-stone-500">
                      {group.meals.length} {group.meals.length === 1 ? 'meal' : 'meals'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {group.meals.map((m) => {
                      const confirmedCount = m.plates_to_prepare ?? m.confirmed_eating_count ?? 0;
                      const pendingCount = m.not_responded_count ?? 0;
                      const pollLabel =
                        m.poll_status === 'open'
                          ? 'Poll open'
                          : m.poll_status === 'upcoming'
                            ? 'Poll scheduled'
                            : m.poll_status === 'closed'
                              ? 'Poll closed'
                              : null;
                      return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedMealId(m.id);
                          setAlertPlates('');
                          if (todaySlots.some((s) => s.meal_id === m.id)) {
                            setSelectedTodayMealId(m.id);
                          }
                          surplusSectionRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'nearest',
                          });
                        }}
                        className={`pw-press flex h-full flex-col justify-between rounded-2xl border p-4 text-left backdrop-blur-sm ${
                          m.id === selectedMealId
                            ? 'border-emerald-500/60 bg-white ring-2 ring-emerald-500/60 shadow-xs'
                            : m.is_locked
                              ? 'border-stone-200/80 bg-stone-900/[0.04] hover:bg-stone-900/[0.07]'
                              : 'border-stone-200/80 bg-white/80 hover:border-stone-300 hover:bg-white'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <MealSlotBadge
                              mealType={m.meal_type}
                              compact
                              muted={m.is_locked && m.id !== selectedMealId}
                            />
                            {m.is_locked ? (
                              <span
                                className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${SEMANTIC_EXPIRED_CLS}`}
                              >
                                {m.is_ended ? 'Expired' : 'Closed'}
                              </span>
                            ) : (
                              <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                Open
                              </span>
                            )}
                          </div>
                          <p
                            className={`mt-1.5 line-clamp-2 text-xs ${
                              m.is_locked ? 'text-stone-400' : 'text-stone-600'
                            }`}
                          >
                            {m.menu_items}
                          </p>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-stone-200/60 pt-2 text-[11px] tabular-nums">
                          <span className={m.is_locked ? 'text-stone-400' : 'font-medium text-stone-600'}>
                            {confirmedCount} {confirmedCount === 1 ? 'plate' : 'plates'}
                            {m.checked_in_count > 0
                              ? ` · ${m.checked_in_count} served`
                              : pendingCount > 0 && !m.is_locked
                                ? ` · ${pendingCount} pending`
                                : ''}
                          </span>
                          {pollLabel && (
                            <span
                              className={`font-semibold ${
                                m.poll_status === 'open'
                                  ? 'text-emerald-700'
                                  : m.poll_status === 'upcoming'
                                    ? 'text-amber-700'
                                    : 'text-stone-400'
                              }`}
                            >
                              {pollLabel}
                            </span>
                          )}
                        </div>
                      </button>
                      );
                    })}
                  </div>
                </div>
                );
              })}
            </section>
          )}
        </>
      )}
      {showDonateModal && (
        <Suspense fallback={null}>
          <DonateFoodModal
            token={token}
            user={user}
            defaultPickupGate={defaultPickupGate}
            meals={upcomingMeals.length > 0 ? upcomingMeals : meals}
            defaultMealId={selectedMealId ?? activeTodaySlot?.meal_id ?? null}
            defaultPlates={Math.max(1, unclaimedPrepared || preparedPlates || 1)}
            onCreated={() => void loadSummary()}
            onClose={() => setShowDonateModal(false)}
          />
        </Suspense>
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
