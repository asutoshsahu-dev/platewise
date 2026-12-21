import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Info,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
  Vote,
} from 'lucide-react';
import { api } from '../api';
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
import { MealSlotBadge } from '../components/MealCard';
import { PollsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import {
  FALLBACK_STANDARD_SCHEDULES,
  addDaysToDateStr,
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

export function PollsPage({ token, user, onNavigateMeals, onNotificationsChange }) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const createFormRef = useRef(null);
  const [polls, setPolls] = useState([]);
  const [scope, setScope] = useState('today');
  const [schedules, setSchedules] = useState(FALLBACK_STANDARD_SCHEDULES);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [tieChoices, setTieChoices] = useState({});
  const clockOffsetRef = useRef(0);
  const prevBoundaryKeyRef = useRef('');
  const notifiedAutoClosedRef = useRef(new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const tomorrowIst = getIstDateStr(1, nowMs);
  const [form, setForm] = useState({
    mealType: 'breakfast',
    title: '',
    options: ['', ''],
  });
  const [creating, setCreating] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [appliedPollIds, setAppliedPollIds] = useState(() => new Set());

  const loadPolls = useCallback(async () => {
    try {
      const [pollData, scheduleData, timeData] = await Promise.all([
        api.getPolls(token, isManager ? scope : 'today'),
        api.getStandardSchedules().catch(() => FALLBACK_STANDARD_SCHEDULES),
        api.getServerTime().catch(() => null),
      ]);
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
      showToast({ tone: 'rose', text: err.message || 'Failed to load polls.' });
    } finally {
      setLoading(false);
    }
  }, [token, isManager, scope, onNotificationsChange, showToast]);

  useEffect(() => {
    loadPolls();
  }, [loadPolls]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now() + clockOffsetRef.current), 1000);
    const sync = setInterval(() => loadPolls(), 30000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadPolls();
      }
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

  const selectedSpec =
    schedules.find((s) => s.meal_type === form.mealType) || FALLBACK_STANDARD_SCHEDULES[0];
  const selectedMealDate = tomorrowIst;
  const selectedOpenIso = `${addDaysToDateStr(selectedMealDate, selectedSpec.poll_open_day_offset)}T${selectedSpec.poll_open_time}:00+05:30`;
  const selectedCloseIso = `${addDaysToDateStr(selectedMealDate, selectedSpec.poll_close_day_offset)}T${selectedSpec.poll_close_time}:00+05:30`;
  const selectedWindowClosed = new Date(selectedCloseIso).getTime() <= nowMs;

  const handleCreatePoll = async (event) => {
    event.preventDefault();
    const cleanedOptions = form.options.map((o) => o.trim()).filter(Boolean);
    if (cleanedOptions.length < 2) {
      showToast({ tone: 'rose', text: 'Add at least 2 distinct options.' });
      return;
    }
    setCreating(true);
    try {
      await api.createPoll(token, {
        meal_date: selectedMealDate,
        meal_type: form.mealType,
        title: form.title.trim(),
        opens_at: new Date(selectedOpenIso).toISOString(),
        closes_at: new Date(selectedCloseIso).toISOString(),
        options: cleanedOptions,
      });
      setForm((prev) => ({ ...prev, title: '', options: ['', ''] }));
      showToast({ tone: 'emerald', text: 'Poll published! Students notified.' });
      await loadPolls();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not create poll.' });
    } finally {
      setCreating(false);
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

  const handleClosePoll = async (poll) => {
    setBusyId(poll.id);
    try {
      const picked = tieChoices[poll.id] ? Number(tieChoices[poll.id]) : null;
      const updated = await api.closePoll(token, poll.id, picked);
      setPolls((prev) => prev.map((p) => (p.id === poll.id ? updated : p)));
      setAppliedPollIds((prev) => new Set(prev).add(poll.id));
      showToast({ tone: 'emerald', text: `Winner applied: ${updated.winning_label}.` });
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
      setAppliedPollIds((prev) => new Set(prev).add(poll.id));
      showToast({ tone: 'emerald', text: res.message || 'Winner applied to Menu Schedule.' });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not apply winner to menu.' });
    } finally {
      setBusyId(null);
    }
  };

  const updateOption = (index, value) => {
    setForm((prev) => ({
      ...prev,
      options: prev.options.map((item, idx) => (idx === index ? value : item)),
    }));
  };

  const hasOpenPoll = polls.some(
    (p) =>
      p.status !== 'closed' &&
      formatPollCountdown(p.opens_at, p.closes_at, nowMs).state === 'open',
  );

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
            {hasOpenPoll
              ? 'Voting is live · Closes at 10:00 PM IST'
              : "Pick tomorrow's menu · Voting opens nightly, 6:00 PM – 10:00 PM IST"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-stone-200/80 bg-white/80 px-3 text-xs font-semibold tabular-nums text-stone-700 backdrop-blur-md">
            <Clock className="h-3.5 w-3.5 text-stone-500" aria-hidden="true" />
            {formatIstLiveClock(nowMs)}
          </span>
          <button
            type="button"
            onClick={loadPolls}
            aria-label="Refresh polls"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          <InfoModal
            label="Schedule & Rules"
            title="Meal Schedule & Poll Rules (IST)"
            subtitle="Polls open 6:00–10:00 PM IST, one day before."
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-5 text-xs text-stone-700">
                <p className="font-bold uppercase tracking-wider text-stone-900">
                  Eating / Skipping · 4 Days Open
                </p>
                <p className="mt-1.5 leading-relaxed">
                  Open for today + next 3 days until cutoff.
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-5 text-xs text-stone-700">
                <p className="font-bold uppercase tracking-wider text-stone-900">
                  Dish Polls · Eating Students Only
                </p>
                <p className="mt-1.5 leading-relaxed">
                  6–10 PM IST. Skipping removes any open vote.
                </p>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-stone-200">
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
                    <tr key={s.meal_type} className="group transition-colors hover:bg-stone-50/70">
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
        </div>
      </div>

      {isManager && (
        <div className="mt-5">
          <GlassSegmented
            ariaLabel="Filter polls"
            value={scope}
            onChange={setScope}
            size="sm"
            options={[
              { value: 'today', label: "Tonight's Polls" },
              { value: 'all', label: 'All History' },
            ]}
          />
        </div>
      )}

      {/* Subtle How it works guide strip */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
        <button
          type="button"
          aria-expanded={howItWorksOpen}
          onClick={() => setHowItWorksOpen((v) => !v)}
          className="pw-press flex min-h-[40px] w-full items-center justify-between gap-2 px-4 py-2 text-left text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          <span className="flex items-center gap-2">
            <Info className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            How voting works — 6:00 PM to 10:00 PM IST nightly
          </span>
          <ChevronDown
            className={`h-4 w-4 text-stone-400 transition-transform duration-200 ${howItWorksOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <Collapsible open={howItWorksOpen}>
          <div className="grid grid-cols-1 gap-2 border-t border-stone-100 px-4 py-3 text-xs text-stone-600 sm:grid-cols-3">
            <p>
              <strong className="text-stone-800">1. Vote live:</strong> Open 6:00 PM – 10:00 PM IST for tomorrow&apos;s meals.
            </p>
            <p>
              <strong className="text-stone-800">2. Eating only:</strong> Skipping a meal removes your vote from open polls.
            </p>
            <p>
              <strong className="text-stone-800">3. Auto-winner:</strong> Top dish becomes the menu at 10:00 PM (ties decided by manager).
            </p>
          </div>
        </Collapsible>
      </div>

      {/* Primary Poll Cards placed right at the top above the fold */}
      {loading ? (
        <PollsSkeleton />
      ) : polls.length === 0 ? (
        <div className="animate-fade-in-up mt-6 rounded-2xl border border-stone-200 bg-white p-8 text-center sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-stone-500">
            <Vote className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="pw-heading mt-3 text-base font-bold text-stone-900">
            No polls published for tonight yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-stone-600">
            Dish polls for tomorrow&apos;s meals open nightly from{' '}
            <strong className="text-stone-800">6:00 PM – 10:00 PM IST</strong> for students marked
            Eating.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {isManager ? (
              <button
                type="button"
                onClick={() => createFormRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create Tomorrow&apos;s Poll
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
        <div key={scope} className="animate-fade-in-up mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
          {polls.map((poll) => {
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

            return (
              <article
                key={poll.id}
                className={`flex h-full flex-col rounded-2xl border p-4 shadow-xs transition-colors sm:p-6 ${
                  isClosedOrFinalized
                    ? 'border-stone-200/80 bg-stone-50/75 opacity-95'
                    : 'border-stone-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 shrink items-center gap-1">
                    <MealSlotBadge mealType={poll.meal_type} muted={isClosedOrFinalized} compact />
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide backdrop-blur-sm ${
                        isClosedOrFinalized
                          ? SEMANTIC_EXPIRED_CLS
                          : isUpcoming
                            ? 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600'
                            : 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                      }`}
                    >
                      {isClosedOrFinalized ? 'Closed' : isUpcoming ? 'Upcoming' : 'Open'}
                    </span>
                  </div>

                  {isFinalized ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${SEMANTIC_EXPIRED_CLS}`}
                    >
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      {poll.auto_closed ? 'Auto-approved' : 'Finalized'}
                    </span>
                  ) : isTieClosed ? (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/25 bg-amber-500/[0.09] px-2 py-0.5 text-[10px] font-semibold text-amber-800 backdrop-blur-sm">
                      Tie · Manager Pick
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
                          ? 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600'
                          : 'border-amber-500/25 bg-amber-500/12 text-amber-800'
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
                  {poll.title}
                </h2>
                <p className="mt-1 text-xs tabular-nums text-stone-500">
                  For <strong className="text-stone-700">{formatShortDate(poll.meal_date)}</strong>{' '}
                  · {formatIstTimeWindow(poll.serving_starts_at, poll.serving_ends_at)} ·{' '}
                  <strong className="text-stone-700">{poll.total_votes}</strong>{' '}
                  {poll.total_votes === 1 ? 'vote' : 'votes'}
                </p>

                {/* Explicit Poll Timing Bar */}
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
                        ? `Ended · ${formatIstTime(poll.closes_at)} IST`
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

                {winningOption && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-900">
                    <Trophy className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span className="min-w-0 truncate">
                      Winning Dish: <strong className="font-bold">{winningOption.label}</strong>
                    </span>
                  </div>
                )}

                {isSkipping && !isClosedOrFinalized && (
                  <p className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-medium text-rose-800">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Marked Skipping — switch back to Eating to vote.</span>
                  </p>
                )}

                {isZeroVoteClosed && (
                  <p
                    className={`mt-3 inline-flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-semibold ${SEMANTIC_EXPIRED_CLS}`}
                  >
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    No votes · Default menu kept
                  </p>
                )}

                {isTieClosed && (
                  <p className="mt-3 inline-flex items-center gap-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/[0.09] px-3 py-2 text-xs font-semibold text-amber-800 backdrop-blur-sm">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Tie · Manager Pick — top dishes tied at {maxVotes}{' '}
                    {maxVotes === 1 ? 'vote' : 'votes'} each.
                  </p>
                )}

                <div className="mt-4 flex-1 space-y-2">
                  {poll.options.map((opt) => {
                    const isMine = poll.my_option_id === opt.id;
                    const isLeader = maxVotes > 0 && opt.votes === maxVotes;
                    const isClearWinner = isFinalized && opt.is_winner && !isZeroVotes;
                    const isManualZeroWinner = isFinalized && opt.is_winner && isZeroVotes;
                    const isTiedTop = isTieClosed && topOptionIds.has(opt.id);
                    const isMutedClosedOption =
                      isClosedOrFinalized && !isClearWinner && !isManualZeroWinner && !isTiedTop;
                    const pct = Math.max(0, Math.min(100, Number(opt.percentage || 0)));
                    const statText = `${formatVotePct(opt.percentage)}% · ${opt.votes} ${
                      opt.votes === 1 ? 'vote' : 'votes'
                    }`;

                    const optionSurfaceCls = isClosedOrFinalized
                      ? isClearWinner
                        ? 'border-emerald-500/35 bg-emerald-500/[0.08] cursor-not-allowed'
                        : isManualZeroWinner
                          ? 'border-emerald-500/25 bg-emerald-500/[0.05] cursor-not-allowed'
                          : isTiedTop
                            ? 'border-amber-500/30 bg-amber-500/[0.08] cursor-not-allowed'
                            : 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400 cursor-not-allowed opacity-60'
                      : isUpcoming || isSkipping
                        ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400 cursor-not-allowed'
                        : isMine
                          ? 'min-h-[46px] border-emerald-500/40 bg-emerald-50/40 hover:bg-emerald-50/70 active:scale-[0.985]'
                          : 'min-h-[46px] border-stone-200/80 bg-white/85 hover:border-emerald-500/35 hover:bg-emerald-50/40 active:scale-[0.985]';

                    const barFillCls = isClosedOrFinalized
                      ? isClearWinner || isManualZeroWinner
                        ? 'bg-emerald-500/18'
                        : isTiedTop
                          ? 'bg-amber-500/15'
                          : 'bg-stone-900/[0.06]'
                      : isUpcoming || isSkipping
                        ? 'bg-stone-900/[0.05]'
                        : isLeader
                          ? 'bg-emerald-500/15'
                          : 'bg-stone-900/[0.04]';

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={votingDisabled}
                        onClick={() => !isManager && handleVote(poll.id, opt.id)}
                        className={`relative w-full overflow-hidden rounded-2xl border p-3 text-left transition-[transform,border-color,background-color,color] duration-150 ${optionSurfaceCls} ${
                          isManager && !isClosedOrFinalized ? 'cursor-not-allowed' : ''
                        }`}
                      >
                        <div
                          aria-hidden="true"
                          className={`pw-bar-fill absolute inset-0 ${barFillCls}`}
                          style={{ transform: `translate3d(-${100 - pct}%, 0, 0)` }}
                        />
                        <div className="relative flex flex-col gap-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`flex min-w-0 items-center gap-1.5 text-sm ${
                                isClearWinner || isManualZeroWinner
                                  ? 'font-semibold text-stone-900'
                                  : isTiedTop
                                    ? 'font-semibold text-amber-950'
                                    : isMutedClosedOption || isUpcoming || isSkipping
                                      ? 'font-medium text-stone-400'
                                      : 'font-medium text-stone-900'
                              }`}
                            >
                              {isMine && !isClosedOrFinalized && (
                                <CheckCircle2
                                  className="pw-badge-pop h-4 w-4 shrink-0 text-emerald-600"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="min-w-0">{opt.label}</span>
                            </span>
                            <span
                              className={`shrink-0 whitespace-nowrap text-xs tabular-nums ${
                                isClearWinner || isManualZeroWinner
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

                          {(isClearWinner ||
                            isManualZeroWinner ||
                            isTiedTop ||
                            isMine ||
                            (!isClosedOrFinalized && isLeader) ||
                            (isClosedTime && !isTieClosed && !isZeroVotes && isLeader)) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isClearWinner && (
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 backdrop-blur-sm">
                                  <Trophy className="h-3 w-3" aria-hidden="true" />
                                  Winner · Selected for Menu
                                </span>
                              )}
                              {isManualZeroWinner && (
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 backdrop-blur-sm">
                                  <Trophy className="h-3 w-3" aria-hidden="true" />
                                  Manager Pick · Selected for Menu
                                </span>
                              )}
                              {isTiedTop && (
                                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 backdrop-blur-sm">
                                  Tie · Manager Pick
                                </span>
                              )}
                              {isClosedTime && !isTieClosed && !isZeroVotes && isLeader && (
                                <span
                                  className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${SEMANTIC_EXPIRED_CLS}`}
                                >
                                  Finalizing
                                </span>
                              )}
                              {!isClosedOrFinalized && isLeader && (
                                <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  Leading
                                </span>
                              )}
                              {!isClosedOrFinalized && isMine && (
                                <span className="pw-badge-pop shrink-0 whitespace-nowrap rounded-full border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                                  Your vote
                                </span>
                              )}
                              {isClosedOrFinalized && isMine && (
                                <span
                                  className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    isClearWinner
                                      ? 'border border-emerald-500/20 bg-emerald-500/10 text-emerald-800'
                                      : SEMANTIC_EXPIRED_CLS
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

                {isManager && !isFinalized && (
                  <div className="mt-4 flex flex-col gap-2.5 border-t border-stone-100 pt-3">
                    {poll.has_tie || poll.total_votes === 0 ? (
                      <GlassSelect
                        ariaLabel="Choose winning dish"
                        placeholder={
                          poll.has_tie
                            ? 'Tie — select winning dish'
                            : 'No votes — pick dish to close'
                        }
                        value={tieChoices[poll.id] ?? ''}
                        onChange={(val) =>
                          setTieChoices((p) => ({ ...p, [poll.id]: val }))
                        }
                        options={poll.options.map((o) => ({
                          value: String(o.id),
                          label: `${o.label} (${o.votes} votes)`,
                        }))}
                      />
                    ) : (
                      <p className="text-xs leading-relaxed text-stone-500">
                        Auto-approves at close, or apply now.
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={busyId === poll.id}
                      onClick={() => handleClosePoll(poll)}
                      className={`min-h-[42px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                    >
                      {busyId === poll.id ? 'Applying...' : 'Close & Apply Winner'}
                    </button>
                  </div>
                )}

                {isManager && isFinalized && winningOption && (
                  <div className="mt-4 border-t border-stone-200/70 pt-3">
                    <button
                      type="button"
                      disabled={busyId === poll.id}
                      onClick={() => handleApplyWinner(poll)}
                      className={`inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-4 text-xs font-semibold ${
                        appliedPollIds.has(poll.id) ? SEMANTIC_GREEN_BTN_CLS : SEMANTIC_GREEN_SUBMIT_CLS
                      }`}
                    >
                      <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                      {busyId === poll.id
                        ? 'Applying...'
                        : appliedPollIds.has(poll.id)
                          ? 'Applied to Menu · Re-apply'
                          : 'Apply Winner to Menu'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {isManager && (
        <form
          ref={createFormRef}
          onSubmit={handleCreatePoll}
          className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs transition-colors duration-200 hover:border-stone-300"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Plus className="h-4 w-4 text-stone-500" aria-hidden="true" />
              Create Tomorrow&apos;s Poll ({formatShortDate(selectedMealDate)})
            </h2>
            <span className="rounded-full border border-stone-200/80 bg-stone-900/[0.04] px-3 py-1 text-xs font-semibold tabular-nums text-stone-600">
              Tonight 6–10 PM IST
            </span>
          </div>

          <div className="mt-4">
            <p className="text-xs font-medium text-stone-600">Meal Slot</p>
            <GlassChips
              ariaLabel="Poll meal slot"
              options={SLOT_CHIPS}
              value={form.mealType}
              onChange={(val) => setForm((p) => ({ ...p, mealType: val }))}
              className="mt-1.5"
            />
          </div>

          {selectedWindowClosed && (
            <p className="animate-fade-in-up mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              Tonight&apos;s {selectedSpec.display_name} window has already closed.
            </p>
          )}

          <div className="mt-3">
            <label htmlFor="poll-title" className="block text-xs font-medium text-stone-600">
              Question
            </label>
            <input
              id="poll-title"
              type="text"
              required
              minLength={3}
              placeholder={`Tomorrow's ${selectedSpec.display_name} choice`}
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
            />
          </div>

          <div className="mt-3 space-y-2">
            <p className="text-xs font-medium text-stone-600">Options (2–6)</p>
            {form.options.map((opt, idx) => (
              <div key={idx} className="animate-fade-in-up flex gap-2">
                <input
                  aria-label={`Option ${idx + 1}`}
                  type="text"
                  required
                  placeholder={`Option ${idx + 1}`}
                  value={opt}
                  onChange={(e) => updateOption(idx, e.target.value)}
                  className="min-h-[42px] flex-1 rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
                />
                {form.options.length > 2 && (
                  <button
                    type="button"
                    aria-label={`Remove option ${idx + 1}`}
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        options: p.options.filter((_, i) => i !== idx),
                      }))
                    }
                    className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {form.options.length < 6 ? (
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, options: [...p.options, ''] }))}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Option
                </button>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={creating || selectedWindowClosed}
                className={`min-h-[42px] px-5 text-sm font-semibold ${
                  selectedWindowClosed ? SEMANTIC_EXPIRED_BTN_CLS : SEMANTIC_GREEN_SUBMIT_CLS
                }`}
              >
                {creating
                  ? 'Publishing...'
                  : selectedWindowClosed
                    ? 'Closed'
                    : 'Publish Poll'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
