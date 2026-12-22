import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Info,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
  Vote,
  X,
} from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  GlassSegmented,
  GlassSelect,
  InfoModal,
  SEMANTIC_EXPIRED_BTN_CLS,
  SEMANTIC_EXPIRED_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { InlineErrorBanner } from '../components/InlineErrorBanner';
import { MealSlotBadge } from '../components/MealCard';
import { ModalShell } from '../components/ModalShell';
import { PollsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import {
  FALLBACK_STANDARD_SCHEDULES,
  addDaysToDateStr,
  formatDietLabel,
  formatIstLiveClock,
  formatIstTime,
  formatIstTimeWindow,
  formatPollCountdown,
  formatShortDate,
  formatVotePct,
  getIstDateStr,
} from '../format';

const SLOT_CHIPS = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'snacks', label: 'Snacks' },
  { value: 'dinner', label: 'Dinner' },
];

const DIET_SELECT_OPTS = [
  { value: '', label: 'Tag (optional)' },
  { value: 'veg', label: 'Veg' },
  { value: 'egg', label: 'Egg' },
  { value: 'non_veg', label: 'Non-Veg' },
  { value: 'veg_egg', label: 'Veg / Egg' },
  { value: 'veg_non_veg', label: 'Veg / Non-Veg' },
];

function inferDietTag(label) {
  const txt = String(label || '').toLowerCase();
  if (/\b(chicken|fish|mutton|prawn|meat|biryani.*chicken)\b/.test(txt)) {
    return /veg|paneer|dal|mushroom/.test(txt) ? 'veg_non_veg' : 'non_veg';
  }
  if (/\b(egg|omelette|anda)\b/.test(txt)) {
    return /veg|paneer|dal|poha|chilla/.test(txt) ? 'veg_egg' : 'egg';
  }
  return 'veg';
}

function DietBadge({ tag, labelText = '' }) {
  const resolved = tag || inferDietTag(labelText);
  if (!resolved) return null;
  const label = formatDietLabel(resolved);
  const dotCls =
    resolved === 'veg'
      ? 'bg-emerald-600'
      : resolved === 'egg' || resolved === 'veg_egg'
        ? 'bg-amber-500'
        : 'bg-rose-600';
  const cls =
    resolved === 'veg'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : resolved === 'egg' || resolved === 'veg_egg'
        ? 'border-amber-200 bg-amber-50 text-amber-800'
        : 'border-rose-200 bg-rose-50 text-rose-700';
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dotCls}`} aria-hidden="true" />
      {label}
    </span>
  );
}

export function PollsPage({ token, user, onNavigateMeals, onNotificationsChange }) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const [scope, setScope] = useState('today');
  const [studentTab, setStudentTab] = useState('live'); // 'live' | 'history'
  const pollsKey = userCacheKey(token, `polls:${isManager ? scope : 'all'}`);
  const initialPolls = readCacheData(pollsKey);
  const [polls, setPolls] = useState(() => initialPolls ?? []);
  const [schedules, setSchedules] = useState(FALLBACK_STANDARD_SCHEDULES);
  const [loading, setLoading] = useState(() => initialPolls === undefined);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [tieChoices, setTieChoices] = useState({});
  const clockOffsetRef = useRef(0);
  const prevBoundaryKeyRef = useRef('');
  const notifiedAutoClosedRef = useRef(new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingPoll, setEditingPoll] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  const makeDefaultForm = useCallback(
    () => ({
      mealDate: getIstDateStr(1, Date.now() + clockOffsetRef.current),
      mealType: 'snacks',
      pollKind: 'slot',
      isFlexSlot: false,
      windowHours: '4',
      autoApplyWinner: true,
      title: '',
      options: [
        { label: '', diet_tag: 'veg' },
        { label: '', diet_tag: 'veg' },
      ],
    }),
    [],
  );
  const [form, setForm] = useState(makeDefaultForm);

  const loadPolls = useCallback(
    async (signal) => {
      setLoadError('');
      try {
        const [pollData, scheduleData, timeData] = await Promise.all([
          api.getPolls(token, isManager ? scope : 'all', { signal }),
          api.getStandardSchedules().catch(() => FALLBACK_STANDARD_SCHEDULES),
          api.getServerTime().catch(() => null),
        ]);
        if (signal?.aborted) return;
        writeCache(pollsKey, pollData);
        const serverIso = timeData?.now_utc || pollData[0]?.server_now || null;
        if (serverIso) {
          const serverMs = new Date(serverIso).getTime();
          if (!Number.isNaN(serverMs)) {
            clockOffsetRef.current = serverMs - Date.now();
            setNowMs(serverMs);
          }
        }
        setPolls(pollData);
        if (Array.isArray(scheduleData) && scheduleData.length === 4) {
          setSchedules(scheduleData);
        }
        let newlyAutoClosed = false;
        for (const p of pollData) {
          if (p.auto_closed && !notifiedAutoClosedRef.current.has(p.id)) {
            notifiedAutoClosedRef.current.add(p.id);
            newlyAutoClosed = true;
          }
        }
        if (newlyAutoClosed) onNotificationsChange?.();
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        const msg = err.message || 'Failed to load polls.';
        setLoadError(msg);
        showToast({ tone: 'rose', text: msg });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, isManager, scope, pollsKey, onNotificationsChange, showToast],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPolls(controller.signal);
    return () => controller.abort();
  }, [loadPolls]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now() + clockOffsetRef.current), 1000);
    const sync = setInterval(() => {
      if (document.visibilityState === 'visible') loadPolls();
    }, 30000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') loadPolls();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(tick);
      clearInterval(sync);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadPolls]);

  useEffect(() => {
    if (!polls.length) return;
    const boundaryKey = polls
      .map((p) => {
        const openHit = nowMs >= new Date(p.opens_at).getTime() ? 1 : 0;
        const closeHit = nowMs >= new Date(p.closes_at).getTime() ? 1 : 0;
        return `${p.id}:${p.status}:${openHit}:${closeHit}`;
      })
      .join('|');
    if (prevBoundaryKeyRef.current && prevBoundaryKeyRef.current !== boundaryKey) {
      prevBoundaryKeyRef.current = boundaryKey;
      loadPolls();
      return;
    }
    prevBoundaryKeyRef.current = boundaryKey;
  }, [nowMs, polls, loadPolls]);

  const sortedPolls = useMemo(() => {
    const list = [...polls];
    list.sort((a, b) => {
      const aClosed = a.status === 'closed' || new Date(a.closes_at).getTime() <= nowMs;
      const bClosed = b.status === 'closed' || new Date(b.closes_at).getTime() <= nowMs;
      if (aClosed !== bClosed) return aClosed ? 1 : -1;
      return new Date(b.opens_at).getTime() - new Date(a.opens_at).getTime();
    });
    return list;
  }, [polls, nowMs]);

  const openCreateModal = () => {
    setEditingPoll(null);
    setForm(makeDefaultForm());
    setCreateOpen(true);
  };

  const openEditModal = (poll) => {
    setEditingPoll(poll);
    setForm({
      mealDate: poll.meal_date,
      mealType: poll.meal_type,
      pollKind: poll.poll_kind || 'slot',
      isFlexSlot: Boolean(poll.is_flex_slot),
      windowHours: String(Math.round(Number(poll.duration_hours || 4))),
      autoApplyWinner: Boolean(poll.auto_apply_winner),
      title: poll.title,
      options: poll.options.map((o) => ({ label: o.label, diet_tag: o.diet_tag || '' })),
    });
    setCreateOpen(true);
  };

  const handleSavePoll = async (event) => {
    event.preventDefault();
    const cleanedOptions = form.options
      .map((o) => ({ label: o.label.trim(), diet_tag: o.diet_tag || null }))
      .filter((o) => o.label);
    if (cleanedOptions.length < 2) {
      showToast({ tone: 'rose', text: 'Add at least 2 distinct options.' });
      return;
    }

    setSaving(true);
    try {
      if (editingPoll) {
        await api.updatePoll(token, editingPoll.id, {
          title: form.title.trim(),
          auto_apply_winner: form.autoApplyWinner,
          ...(editingPoll.total_votes === 0 ? { options: cleanedOptions } : {}),
        });
        showToast({ tone: 'emerald', text: 'Poll updated.' });
      } else {
        const selectedSpec =
          schedules.find((s) => s.meal_type === form.mealType) || FALLBACK_STANDARD_SCHEDULES[0];
        const tomorrowIst = getIstDateStr(1, nowMs);
        const useFlex =
          form.isFlexSlot || form.pollKind === 'weekly_swap' || form.mealDate !== tomorrowIst;
        const stdOpenIso = `${addDaysToDateStr(form.mealDate, selectedSpec.poll_open_day_offset)}T${selectedSpec.poll_open_time}:00+05:30`;
        const stdCloseIso = `${addDaysToDateStr(form.mealDate, selectedSpec.poll_close_day_offset)}T${selectedSpec.poll_close_time}:00+05:30`;

        await api.createPoll(token, {
          meal_date: form.mealDate,
          meal_type: form.mealType,
          title: form.title.trim(),
          poll_kind: form.pollKind,
          is_flex_slot: useFlex,
          auto_apply_winner: form.autoApplyWinner,
          opens_at: useFlex
            ? new Date(nowMs).toISOString()
            : new Date(stdOpenIso).toISOString(),
          closes_at: useFlex
            ? new Date(nowMs + Number(form.windowHours || 24) * 3600000).toISOString()
            : new Date(stdCloseIso).toISOString(),
          options: cleanedOptions,
        });
        showToast({ tone: 'emerald', text: 'Poll published! Students notified.' });
      }
      setCreateOpen(false);
      setEditingPoll(null);
      await loadPolls();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not save poll.' });
    } finally {
      setSaving(false);
    }
  };

  const handleVote = async (pollId, optionId) => {
    setBusyId(pollId);
    try {
      const updated = await api.votePoll(token, pollId, optionId);
      setPolls((prev) => prev.map((p) => (p.id === pollId ? updated : p)));
      showToast({ tone: 'emerald', text: 'Vote recorded.' });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not submit vote.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleClosePoll = async (poll, explicitOptionId = null) => {
    setBusyId(poll.id);
    try {
      const picked =
        explicitOptionId ?? (tieChoices[poll.id] ? Number(tieChoices[poll.id]) : null);
      const updated = await api.closePoll(token, poll.id, picked);
      setPolls((prev) => prev.map((p) => (p.id === poll.id ? updated : p)));
      showToast({ tone: 'emerald', text: `Closed & applied: ${updated.winning_label}.` });
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not close poll.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyWinner = async (poll) => {
    setBusyId(poll.id);
    try {
      const res = await api.applyPollWinner(token, poll.id);
      setPolls((prev) =>
        prev.map((p) => (p.id === poll.id ? { ...p, applied_to_menu: true } : p)),
      );
      showToast({ tone: 'emerald', text: res.message || 'Applied to Menu Schedule.' });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not apply winner to menu.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePoll = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await api.deletePoll(token, deleteTarget.id);
      setPolls((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      showToast({ tone: 'stone', text: 'Poll deleted.' });
      setDeleteTarget(null);
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not delete poll.' });
    } finally {
      setBusyId(null);
    }
  };

  const liveStudentPolls = useMemo(
    () =>
      sortedPolls.filter(
        (p) =>
          p.status !== 'closed' &&
          formatPollCountdown(p.opens_at, p.closes_at, nowMs).state === 'open',
      ),
    [sortedPolls, nowMs],
  );
  const upcomingStudentPolls = useMemo(
    () =>
      sortedPolls.filter(
        (p) =>
          p.status !== 'closed' &&
          formatPollCountdown(p.opens_at, p.closes_at, nowMs).state === 'upcoming',
      ),
    [sortedPolls, nowMs],
  );
  const historyStudentPolls = useMemo(
    () =>
      sortedPolls.filter(
        (p) =>
          p.status === 'closed' ||
          formatPollCountdown(p.opens_at, p.closes_at, nowMs).state === 'closed',
      ),
    [sortedPolls, nowMs],
  );
  const displayedPolls = isManager
    ? sortedPolls
    : studentTab === 'live'
      ? liveStudentPolls
      : historyStudentPolls;

  const hasOpenPoll = liveStudentPolls.length > 0;
  const tomorrowIst = getIstDateStr(1, nowMs);
  const maxFlexDate = getIstDateStr(7, nowMs);

  return (
    <div
      className={`mx-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${isManager ? 'max-w-6xl' : 'max-w-5xl'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Dish Choice Polls
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {isManager
              ? hasOpenPoll
                ? 'Voting is live · Nightly polls run 6:00–10:00 PM IST'
                : 'Schedule nightly polls or 24–48h Flex Slots up to 7 days ahead.'
              : "2–3 special slots each week are decided by student votes. Winning dishes automatically appear on the menu."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-stone-200 bg-white px-3 text-xs font-semibold tabular-nums text-stone-700">
            <Clock className="h-3.5 w-3.5 text-stone-500" aria-hidden="true" />
            {formatIstLiveClock(nowMs)}
          </span>
          <button
            type="button"
            onClick={() => loadPolls()}
            aria-label="Refresh polls"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          <InfoModal
            label="Rules"
            title="Meal Schedule & Poll Rules (IST)"
            subtitle="Nightly polls open 6:00–10:00 PM IST; Flex Slots up to 7 days ahead."
          >
            <div className="overflow-x-auto rounded-2xl border border-stone-200">
              <table className="w-full min-w-[460px] text-left text-xs">
                <thead className="border-b border-stone-100 bg-stone-50 text-[11px] uppercase tracking-wider text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Meal</th>
                    <th className="px-4 py-2.5 font-semibold">Serving Window</th>
                    <th className="px-4 py-2.5 font-semibold">Opt-Out Cutoff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-stone-700">
                  {schedules.map((s) => (
                    <tr key={s.meal_type}>
                      <td className="px-4 py-2.5">
                        <MealSlotBadge mealType={s.meal_type} />
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{s.serving_summary}</td>
                      <td className="px-4 py-2.5 font-medium tabular-nums text-stone-900">
                        {s.cutoff_summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </InfoModal>
          {isManager && (
            <button
              type="button"
              onClick={openCreateModal}
              className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Poll
            </button>
          )}
        </div>
      </div>

      <InlineErrorBanner message={loadError} onRetry={() => loadPolls()} className="mt-4" />

      {isManager ? (
        <div className="mt-4">
          <GlassSegmented
            ariaLabel="Filter polls"
            value={scope}
            onChange={setScope}
            size="sm"
            options={[
              { value: 'today', label: "Tonight's Polls" },
              { value: 'all', label: 'All Polls' },
            ]}
          />
        </div>
      ) : (
        <div className="mt-4">
          <GlassSegmented
            ariaLabel="Dish poll tabs"
            value={studentTab}
            onChange={setStudentTab}
            size="sm"
            options={[
              { value: 'live', label: `Live Polls (${liveStudentPolls.length})`, tone: 'emerald' },
              { value: 'history', label: `History (${historyStudentPolls.length})` },
            ]}
          />
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
        <button
          type="button"
          aria-expanded={howItWorksOpen}
          onClick={() => setHowItWorksOpen((v) => !v)}
          className="pw-press flex min-h-[40px] w-full items-center justify-between gap-2 px-4 py-2 text-left text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          <span className="flex items-center gap-2">
            <Info className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            How voting works — IST windows & winner sync
          </span>
          <ChevronDown
            className={`h-4 w-4 text-stone-400 transition-transform duration-200 ${howItWorksOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <Collapsible open={howItWorksOpen}>
          <div className="grid grid-cols-1 gap-2 border-t border-stone-100 px-4 py-3 text-xs text-stone-600 sm:grid-cols-3">
            <p>
              <strong className="text-stone-800">1. Vote live:</strong> Nightly polls run 6:00–10:00 PM IST; Flex Slots run 24–48h.
            </p>
            <p>
              <strong className="text-stone-800">2. Eating only:</strong> Skipping a meal removes your vote from open polls.
            </p>
            <p>
              <strong className="text-stone-800">3. Ties & fallback:</strong> Ties wait for manager pick; zero-vote polls keep the default menu.
            </p>
          </div>
        </Collapsible>
      </div>

      {loading ? (
        <PollsSkeleton />
      ) : displayedPolls.length === 0 ? (
        <div className="animate-fade-in-up mt-6 rounded-2xl border border-stone-200 bg-white p-8 text-center sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-stone-500">
            <Vote className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="pw-heading mt-3 text-base font-bold text-stone-900">
            {isManager
              ? 'No polls published yet'
              : studentTab === 'live'
                ? 'No live polls right now'
                : 'No past poll results yet'}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-stone-600">
            {isManager
              ? 'Create a nightly dish poll or a weekly Flex Slot poll for students marked Eating.'
              : studentTab === 'live'
                ? upcomingStudentPolls.length > 0
                  ? `${upcomingStudentPolls.length} ${upcomingStudentPolls.length === 1 ? 'poll opens' : 'polls open'} at 6:00 PM IST — check back then to vote.`
                  : 'Check back at 6:00 PM IST when tonight’s voting window opens.'
                : 'Closed and finalized dish polls will appear here.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {isManager ? (
              <button
                type="button"
                onClick={openCreateModal}
                className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create Poll
              </button>
            ) : studentTab === 'live' && historyStudentPolls.length > 0 ? (
              <button
                type="button"
                onClick={() => setStudentTab('history')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                View Past Results →
              </button>
            ) : onNavigateMeals ? (
              <button
                type="button"
                onClick={onNavigateMeals}
                className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                Back to Meals
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div key={isManager ? scope : studentTab} className="animate-fade-in-up mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
          {displayedPolls.map((poll) => {
            const countdown = formatPollCountdown(poll.opens_at, poll.closes_at, nowMs);
            const isFinalized = poll.status === 'closed';
            const isUpcoming = !isFinalized && countdown.state === 'upcoming';
            const isClosedTime = !isFinalized && countdown.state === 'closed';
            const isClosedOrFinalized = isFinalized || isClosedTime;
            const isSkipping = !isManager && Boolean(poll.is_user_skipping);
            const votingDisabled =
              isManager ||
              isFinalized ||
              isUpcoming ||
              isClosedTime ||
              isSkipping ||
              busyId === poll.id;
            const isZeroVotes = poll.total_votes === 0;
            const maxVotes = Math.max(...poll.options.map((o) => o.votes), 0);
            const topOptionIds =
              maxVotes > 0
                ? new Set(poll.options.filter((o) => o.votes === maxVotes).map((o) => o.id))
                : new Set();
            const isTieClosed = isClosedTime && (poll.has_tie || topOptionIds.size > 1);
            const isZeroVoteClosed = isClosedOrFinalized && isZeroVotes && !poll.winning_option_id;
            const openMs = new Date(poll.opens_at).getTime();
            const closeMs = new Date(poll.closes_at).getTime();
            const windowPct =
              closeMs > openMs
                ? Math.max(0, Math.min(100, ((nowMs - openMs) / (closeMs - openMs)) * 100))
                : 100;
            const winningOption =
              isFinalized && poll.winning_option_id
                ? poll.options.find((o) => o.id === poll.winning_option_id) ||
                  poll.options.find((o) => o.is_winner)
                : null;
            const isApplied = Boolean(poll.applied_to_menu);
            const endedText = poll.closed_early
              ? 'Closed Early'
              : `Ended · ${formatIstTime(poll.closes_at)} IST`;

            return (
              <article
                key={poll.id}
                className={`flex h-full flex-col rounded-2xl border p-4 shadow-xs transition-colors sm:p-5 ${
                  isClosedOrFinalized
                    ? 'border-stone-200/80 bg-stone-50/75 opacity-95'
                    : 'border-stone-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 shrink items-center gap-1.5">
                    <MealSlotBadge mealType={poll.meal_type} muted={isClosedOrFinalized} compact />
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        isClosedOrFinalized
                          ? SEMANTIC_EXPIRED_CLS
                          : isUpcoming
                            ? 'border-stone-200 bg-stone-100 text-stone-600'
                            : 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                      }`}
                    >
                      {poll.closed_early
                        ? 'Closed Early'
                        : isClosedOrFinalized
                          ? 'Closed'
                          : isUpcoming
                            ? 'Upcoming'
                            : 'Open'}
                    </span>
                    {poll.poll_kind === 'weekly_swap' && (
                      <span className="rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                        Swap
                      </span>
                    )}
                  </div>

                  {isFinalized ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        poll.applied_to_menu
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                          : SEMANTIC_EXPIRED_CLS
                      }`}
                    >
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      {poll.applied_to_menu
                        ? 'Winner Applied'
                        : poll.closed_early
                          ? 'Closed Early'
                          : 'Closed'}
                    </span>
                  ) : isTieClosed ? (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Tie — Manager Pick Needed
                    </span>
                  ) : isClosedTime ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${SEMANTIC_EXPIRED_CLS}`}
                    >
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Expired
                    </span>
                  ) : (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide tabular-nums ${
                        isUpcoming
                          ? 'border-stone-200 bg-stone-100 text-stone-600'
                          : 'border-amber-500/25 bg-amber-50 text-amber-800'
                      }`}
                    >
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {countdown.label}
                    </span>
                  )}
                </div>

                <h2
                  className={`mt-3 text-base font-bold ${
                    isZeroVoteClosed ? 'text-stone-500' : 'text-stone-900'
                  }`}
                >
                  {/tomorrow/i.test(String(poll.title || '')) && isClosedOrFinalized
                    ? `${formatShortDate(poll.meal_date)} · ${
                        poll.meal_type === 'snacks'
                          ? 'Snacks'
                          : poll.meal_type.charAt(0).toUpperCase() + poll.meal_type.slice(1)
                      } Choice`
                    : poll.title}
                </h2>
                <p className="mt-1 text-xs tabular-nums text-stone-500">
                  For <strong className="text-stone-700">{formatShortDate(poll.meal_date)}</strong>{' '}
                  · {formatIstTimeWindow(poll.serving_starts_at, poll.serving_ends_at)} ·{' '}
                  <strong className="text-stone-700">{poll.total_votes}</strong>{' '}
                  {poll.total_votes === 1 ? 'vote' : 'votes'}
                </p>

                <div className="mt-2.5 rounded-xl border border-stone-200/70 bg-stone-50/80 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium tabular-nums">
                    <span
                      className={
                        isClosedOrFinalized
                          ? 'text-stone-500'
                          : isUpcoming
                            ? 'text-stone-700'
                            : 'text-amber-800'
                      }
                    >
                      {isClosedOrFinalized
                        ? endedText
                        : isUpcoming
                          ? `Opens at ${formatIstTime(poll.opens_at)} IST`
                          : `${countdown.label} · Ends ${formatIstTime(poll.closes_at)} IST`}
                    </span>
                    <span className="text-stone-400">
                      {formatIstTime(poll.opens_at)} – {formatIstTime(poll.closes_at)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-200/70">
                    <div
                      className={`pw-bar-fill h-full w-full rounded-full ${
                        isClosedOrFinalized
                          ? 'bg-stone-400/70'
                          : isUpcoming
                            ? 'bg-stone-300'
                            : 'bg-amber-500'
                      }`}
                      style={{
                        transform: `translate3d(-${100 - (isUpcoming ? 0 : isClosedOrFinalized ? 100 : windowPct)}%, 0, 0)`,
                      }}
                    />
                  </div>
                </div>

                {isSkipping && !isClosedOrFinalized && (
                  <p className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-medium text-rose-800">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Marked Skipping — switch back to Eating to vote.</span>
                  </p>
                )}

                {isZeroVoteClosed && (
                  <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-100 px-3 py-2 text-xs font-medium text-stone-600">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    No votes · Default dish kept ({poll.options[0]?.label || 'Base menu'})
                  </p>
                )}

                {isTieClosed && (
                  <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Tie — Manager Pick Needed ({maxVotes} {maxVotes === 1 ? 'vote' : 'votes'} each)
                  </p>
                )}

                {/* Options List — redundant Winning Dish banner removed, green option bar is the sole winner highlight */}
                <div className="mt-3.5 flex-1 space-y-2">
                  {poll.options.map((opt) => {
                    const isMine = poll.my_option_id === opt.id;
                    const isLeader = maxVotes > 0 && opt.votes === maxVotes;
                    const isClearWinner = isFinalized && opt.is_winner;
                    const isTiedTop = isTieClosed && topOptionIds.has(opt.id);
                    const isMutedClosedOption = isClosedOrFinalized && !isClearWinner && !isTiedTop;
                    const pct = Math.max(0, Math.min(100, Number(opt.percentage || 0)));
                    const statText = `${formatVotePct(opt.percentage)}% · ${opt.votes} ${
                      opt.votes === 1 ? 'vote' : 'votes'
                    }`;

                    const surfaceCls = isClosedOrFinalized
                      ? isClearWinner
                        ? 'border-emerald-500/40 bg-emerald-50/70 cursor-default'
                        : isTiedTop
                          ? 'border-amber-400 bg-amber-50/70 cursor-default'
                          : 'border-stone-200/80 bg-stone-100/70 text-stone-400 cursor-default opacity-65'
                      : isUpcoming || isSkipping
                        ? 'border-stone-200/80 bg-stone-100/70 text-stone-400 cursor-not-allowed'
                        : isMine
                          ? 'min-h-[46px] border-emerald-500/40 bg-emerald-50/40 hover:bg-emerald-50/70'
                          : 'min-h-[46px] border-stone-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/35';

                    const barCls = isClosedOrFinalized
                      ? isClearWinner
                        ? 'bg-emerald-500/20'
                        : isTiedTop
                          ? 'bg-amber-500/18'
                          : 'bg-stone-300/35'
                      : isUpcoming || isSkipping
                        ? 'bg-stone-200/40'
                        : isLeader
                          ? 'bg-emerald-500/15'
                          : 'bg-stone-200/45';

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={votingDisabled}
                        onClick={() => !isManager && handleVote(poll.id, opt.id)}
                        className={`relative w-full overflow-hidden rounded-xl border p-3 text-left transition-colors ${surfaceCls}`}
                      >
                        <div
                          aria-hidden="true"
                          className={`pw-bar-fill absolute inset-0 ${barCls}`}
                          style={{ transform: `translate3d(-${100 - pct}%, 0, 0)` }}
                        />
                        <div className="relative flex flex-col gap-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`flex min-w-0 flex-wrap items-center gap-1.5 text-sm ${
                                isClearWinner
                                  ? 'font-semibold text-emerald-950'
                                  : isTiedTop
                                    ? 'font-semibold text-amber-950'
                                    : isMutedClosedOption || isUpcoming || isSkipping
                                      ? 'font-medium text-stone-400'
                                      : 'font-medium text-stone-900'
                              }`}
                            >
                              {isMine && !isClosedOrFinalized && (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                              )}
                              <span className="min-w-0">{opt.label}</span>
                              <DietBadge tag={opt.diet_tag} labelText={opt.label} />
                            </span>
                            <span
                              className={`shrink-0 whitespace-nowrap text-xs tabular-nums ${
                                isClearWinner
                                  ? 'font-bold text-emerald-800'
                                  : isTiedTop
                                    ? 'font-semibold text-amber-800'
                                    : isMutedClosedOption || isUpcoming || isSkipping
                                      ? 'font-medium text-stone-400'
                                      : 'font-semibold text-stone-700'
                              }`}
                            >
                              {statText}
                            </span>
                          </div>

                          {(isClearWinner || isTiedTop || isMine || (!isClosedOrFinalized && isLeader)) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isClearWinner && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  <Trophy className="h-3 w-3" aria-hidden="true" />
                                  {isApplied ? 'Applied to Menu ✓' : 'Winning Dish'}
                                </span>
                              )}
                              {isTiedTop && (
                                <span className="rounded-full border border-amber-400 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                  Tie · Manager Pick
                                </span>
                              )}
                              {!isClosedOrFinalized && isLeader && (
                                <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  Leading
                                </span>
                              )}
                              {isMine && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    isClosedOrFinalized
                                      ? 'border border-stone-300 bg-stone-100 text-stone-600'
                                      : 'bg-emerald-600 text-white'
                                  }`}
                                >
                                  Your vote
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Manager Actions */}
                {isManager && (
                  <div className="mt-4 space-y-2 border-t border-stone-200/70 pt-3">
                    {!isFinalized && (poll.has_tie || poll.total_votes === 0) && (
                      <GlassSelect
                        ariaLabel="Choose winning dish"
                        placeholder={
                          poll.has_tie
                            ? 'Tie — select winning dish'
                            : 'No votes — pick dish (or Option 1 fallback)'
                        }
                        value={tieChoices[poll.id] ?? ''}
                        onChange={(val) => setTieChoices((p) => ({ ...p, [poll.id]: val }))}
                        options={poll.options.map((o) => ({
                          value: String(o.id),
                          label: `${o.label} (${o.votes} ${o.votes === 1 ? 'vote' : 'votes'})`,
                        }))}
                      />
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {!isFinalized ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === poll.id}
                            onClick={() => handleClosePoll(poll)}
                            className={`flex-1 min-h-[38px] px-3 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                          >
                            {busyId === poll.id ? 'Closing…' : 'Close Now'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(poll)}
                            aria-label="Edit poll"
                            className={`inline-flex min-h-[38px] items-center gap-1 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                        </>
                      ) : winningOption ? (
                        <button
                          type="button"
                          disabled={busyId === poll.id || isApplied}
                          onClick={() => handleApplyWinner(poll)}
                          className={`inline-flex flex-1 min-h-[38px] items-center justify-center gap-1.5 px-3 text-xs font-semibold ${
                            isApplied ? SEMANTIC_EXPIRED_BTN_CLS : SEMANTIC_GREEN_SUBMIT_CLS
                          }`}
                        >
                          <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                          {isApplied
                            ? 'Applied to Menu ✓'
                            : busyId === poll.id
                              ? 'Applying…'
                              : 'Apply Winner to Menu'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === poll.id || !poll.options[0]}
                          onClick={() => handleClosePoll(poll, poll.options[0]?.id)}
                          className={`inline-flex flex-1 min-h-[38px] items-center justify-center gap-1.5 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                        >
                          Keep Default (Option 1)
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(poll)}
                        aria-label="Delete poll"
                        className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Poll Modal */}
      {createOpen && (
        <ModalShell
          onClose={() => {
            setCreateOpen(false);
            setEditingPoll(null);
          }}
          ariaLabelledBy="poll-modal-title"
          maxWidth="max-w-lg"
          panelClassName="pw-scrollbar max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
        >
          {({ requestClose }) => (
            <form onSubmit={handleSavePoll} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 id="poll-modal-title" className="pw-heading text-lg font-bold text-stone-900">
                  {editingPoll ? 'Edit Dish Poll' : 'Create Dish Poll'}
                </h2>
                <button
                  type="button"
                  onClick={requestClose}
                  aria-label="Close modal"
                  className={`inline-flex h-9 w-9 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {!editingPoll && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="pm-date" className="block text-xs font-medium text-stone-600">
                        Target Date (up to 7 days)
                      </label>
                      <input
                        id="pm-date"
                        type="date"
                        min={tomorrowIst}
                        max={maxFlexDate}
                        required
                        value={form.mealDate}
                        onChange={(e) => {
                          const next = e.target.value;
                          setForm((p) => ({
                            ...p,
                            mealDate: next,
                            isFlexSlot: next !== tomorrowIst ? true : p.isFlexSlot,
                            windowHours: next !== tomorrowIst && p.windowHours === '4' ? '24' : p.windowHours,
                          }));
                        }}
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <p className="block text-xs font-medium text-stone-600">Poll Type</p>
                      <GlassChips
                        ariaLabel="Poll type"
                        size="sm"
                        value={form.pollKind}
                        onChange={(v) => setForm((p) => ({ ...p, pollKind: v }))}
                        options={[
                          { value: 'slot', label: 'Meal Slot' },
                          { value: 'weekly_swap', label: 'Weekly Swap' },
                        ]}
                        className="mt-1.5"
                      />
                    </div>
                  </div>

                  <div>
                    <p className="block text-xs font-medium text-stone-600">Meal Slot</p>
                    <GlassChips
                      ariaLabel="Poll meal slot"
                      options={SLOT_CHIPS}
                      value={form.mealType}
                      onChange={(val) => setForm((p) => ({ ...p, mealType: val }))}
                      className="mt-1"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <GlassChips
                      ariaLabel="Voting window length"
                      size="sm"
                      value={form.windowHours}
                      onChange={(v) =>
                        setForm((p) => ({
                          ...p,
                          windowHours: v,
                          isFlexSlot: v !== '4',
                        }))
                      }
                      options={[
                        { value: '4', label: '6–10 PM Nightly' },
                        { value: '24', label: '24h Flex' },
                        { value: '48', label: '48h Flex' },
                      ]}
                    />
                  </div>
                </>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                <input
                  type="checkbox"
                  checked={form.autoApplyWinner}
                  onChange={(e) => setForm((p) => ({ ...p, autoApplyWinner: e.target.checked }))}
                  className="h-4 w-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                />
                Auto-apply winner to Menu Schedule when closed
              </label>

              <div>
                <label htmlFor="pm-title" className="block text-xs font-medium text-stone-600">
                  Poll Question
                </label>
                <input
                  id="pm-title"
                  type="text"
                  required
                  minLength={3}
                  placeholder="Wednesday Evening Snacks — Student's Choice"
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 px-3 text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-stone-600">
                    Options (2–6){editingPoll?.total_votes > 0 ? ' — locked after voting begins' : ''}
                  </p>
                  {(!editingPoll || editingPoll.total_votes === 0) && form.options.length < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          options: [...p.options, { label: '', diet_tag: 'veg' }],
                        }))
                      }
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      + Add Option
                    </button>
                  )}
                </div>
                {form.options.map((opt, idx) => (
                  <div key={idx} className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                    <input
                      aria-label={`Option ${idx + 1}`}
                      type="text"
                      required
                      disabled={editingPoll?.total_votes > 0}
                      placeholder={`Option ${idx + 1}`}
                      value={opt.label}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          options: p.options.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item,
                          ),
                        }))
                      }
                      className="min-h-[40px] flex-1 rounded-xl border border-stone-200 px-3 text-sm disabled:bg-stone-100"
                    />
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={`Dietary tag for option ${idx + 1}`}
                        disabled={editingPoll?.total_votes > 0}
                        value={opt.diet_tag}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            options: p.options.map((item, i) =>
                              i === idx ? { ...item, diet_tag: e.target.value } : item,
                            ),
                          }))
                        }
                        className="min-h-[40px] rounded-xl border border-stone-200 bg-stone-50 px-2 text-xs text-stone-700 disabled:opacity-60"
                      >
                        {DIET_SELECT_OPTS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                      {(!editingPoll || editingPoll.total_votes === 0) && form.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm((p) => ({
                              ...p,
                              options: p.options.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label={`Remove option ${idx + 1}`}
                          className={`inline-flex h-10 w-10 items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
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
                  disabled={saving}
                  className={`min-h-[40px] px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {saving ? 'Saving…' : editingPoll ? 'Save Changes' : 'Publish Poll'}
                </button>
              </div>
            </form>
          )}
        </ModalShell>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <ModalShell onClose={() => setDeleteTarget(null)} ariaLabelledBy="del-poll-title" maxWidth="max-w-sm">
          {({ requestClose }) => (
            <div className="space-y-4">
              <h2 id="del-poll-title" className="pw-heading text-base font-bold text-stone-900">
                Delete this poll?
              </h2>
              <p className="text-sm text-stone-600">
                &ldquo;{deleteTarget.title}&rdquo; and all votes on it will be removed.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[38px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyId === deleteTarget.id}
                  onClick={handleDeletePoll}
                  className={`min-h-[38px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  {busyId === deleteTarget.id ? 'Deleting…' : 'Delete Poll'}
                </button>
              </div>
            </div>
          )}
        </ModalShell>
      )}
    </div>
  );
}
