import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Lock, Plus, Trash2, Trophy, Vote } from 'lucide-react';
import { api } from '../api';
import { formatCountdown, formatMealType, formatShortDate } from '../format';

function tomorrowDateStr() {
  return new Date(Date.now() + 86400000).toISOString().slice(0, 10);
}

export function PollsPage({ token, user, onNotificationsChange }) {
  const isManager = user.role === 'manager';
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [tieChoices, setTieChoices] = useState({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [form, setForm] = useState({
    mealDate: tomorrowDateStr(),
    mealType: 'dinner',
    title: '',
    closesTime: '18:00',
    options: ['', ''],
  });
  const [creating, setCreating] = useState(false);

  const loadPolls = useCallback(async () => {
    try {
      setPolls(await api.getPolls(token));
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to load polls.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPolls();
  }, [loadPolls]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handleCreatePoll = async (event) => {
    event.preventDefault();
    setNotice(null);
    const cleanedOptions = form.options.map((o) => o.trim()).filter(Boolean);
    if (cleanedOptions.length < 2) {
      setNotice({ tone: 'rose', text: 'Please add at least 2 distinct menu options.' });
      return;
    }
    setCreating(true);
    try {
      const closesAtIso = new Date(`${form.mealDate}T${form.closesTime}:00`).toISOString();
      await api.createPoll(token, {
        meal_date: form.mealDate,
        meal_type: form.mealType,
        title: form.title.trim(),
        closes_at: closesAtIso,
        options: cleanedOptions,
      });
      setForm((prev) => ({ ...prev, title: '', options: ['', ''] }));
      setNotice({ tone: 'emerald', text: 'Poll published! All students have been notified.' });
      await loadPolls();
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not create poll.' });
    } finally {
      setCreating(false);
    }
  };

  const handleVote = async (pollId, optionId) => {
    setNotice(null);
    setBusyId(pollId);
    try {
      const updated = await api.votePoll(token, pollId, optionId);
      setPolls((prev) => prev.map((p) => (p.id === pollId ? updated : p)));
      setNotice({ tone: 'emerald', text: 'Your vote has been recorded.' });
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not submit vote.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleClosePoll = async (poll) => {
    setNotice(null);
    setBusyId(poll.id);
    try {
      const picked = tieChoices[poll.id] ? Number(tieChoices[poll.id]) : null;
      const updated = await api.closePoll(token, poll.id, picked);
      setPolls((prev) => prev.map((p) => (p.id === poll.id ? updated : p)));
      setNotice({
        tone: 'emerald',
        text: `Poll closed! Winner applied to menu: ${updated.winning_label}.`,
      });
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not close poll.' });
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

  return (
    <div className={`mx-auto px-4 py-6 ${isManager ? 'max-w-6xl sm:px-6' : 'max-w-3xl'}`}>
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
        Daily Meal Polls
      </h1>
      <p className="mt-0.5 text-sm text-stone-600">
        {isManager
          ? 'Post multiple-choice menu polls for breakfast, lunch, snacks, or dinner and apply the top-voted dish.'
          : 'Vote for what gets cooked next. The option with the most votes wins.'}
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

      {isManager && (
        <form
          onSubmit={handleCreatePoll}
          className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Plus className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            Create Multiple-Choice Poll
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="poll-date" className="block text-xs font-medium text-stone-600">
                Meal Date
              </label>
              <input
                id="poll-date"
                type="date"
                required
                value={form.mealDate}
                onChange={(e) => setForm((p) => ({ ...p, mealDate: e.target.value }))}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="poll-type" className="block text-xs font-medium text-stone-600">
                Meal Slot
              </label>
              <select
                id="poll-type"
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
              <label htmlFor="poll-close" className="block text-xs font-medium text-stone-600">
                Voting Closes At
              </label>
              <input
                id="poll-close"
                type="time"
                required
                value={form.closesTime}
                onChange={(e) => setForm((p) => ({ ...p, closesTime: e.target.value }))}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="mt-3">
            <label htmlFor="poll-title" className="block text-xs font-medium text-stone-600">
              Poll Question / Title
            </label>
            <input
              id="poll-title"
              type="text"
              required
              minLength={3}
              placeholder="What should we cook for tomorrow's dinner?"
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>

          <div className="mt-3 space-y-2">
            <p className="text-xs font-medium text-stone-600">Menu Options (2 to 6)</p>
            {form.options.map((opt, idx) => (
              <div key={idx} className="flex gap-2">
                <input
                  aria-label={`Option ${idx + 1}`}
                  type="text"
                  required
                  placeholder={`Option ${idx + 1} (e.g. Paneer Butter Masala & Naan)`}
                  value={opt}
                  onChange={(e) => updateOption(idx, e.target.value)}
                  className="min-h-[44px] flex-1 rounded-xl border border-stone-200 px-3 text-sm"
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
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 text-stone-500 hover:bg-rose-50 hover:text-rose-700"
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
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-200 px-3 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Option
                </button>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={creating}
                className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {creating ? 'Publishing...' : 'Publish Poll & Notify Students'}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="mt-6 space-y-4">
          <div className="h-48 animate-pulse rounded-2xl border border-stone-200 bg-white" />
        </div>
      ) : polls.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <Vote className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No meal polls posted yet.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {polls.map((poll) => {
            const countdown = formatCountdown(poll.closes_at, nowMs);
            const locked = poll.is_locked || countdown.isLocked;
            const maxVotes = Math.max(...poll.options.map((o) => o.votes), 0);
            return (
              <article
                key={poll.id}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-stone-900">{poll.title}</h2>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider ${
                          poll.status === 'closed'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {poll.status === 'closed' ? 'Closed' : 'Open'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-600">
                      {formatShortDate(poll.meal_date)} · {formatMealType(poll.meal_type)} ·{' '}
                      <span className="tabular-nums font-medium">{poll.total_votes}</span>{' '}
                      {poll.total_votes === 1 ? 'vote' : 'votes'}
                    </p>
                  </div>

                  {poll.status === 'closed' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                      <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                      Winner: {poll.winning_label}
                    </span>
                  ) : locked ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-400">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Voting Closed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider tabular-nums text-amber-600">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {countdown.label}
                    </span>
                  )}
                </div>

                <div className="mt-4 space-y-2.5">
                  {poll.options.map((opt) => {
                    const isMine = poll.my_option_id === opt.id;
                    const isLeader = maxVotes > 0 && opt.votes === maxVotes;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isManager || locked || busyId === poll.id}
                        onClick={() => !isManager && handleVote(poll.id, opt.id)}
                        className={`relative w-full overflow-hidden rounded-xl border p-3.5 text-left transition-colors ${
                          opt.is_winner || isMine
                            ? 'border-emerald-500 bg-emerald-50/30'
                            : 'border-stone-200 bg-white hover:border-stone-300'
                        } ${isManager || locked ? 'cursor-default' : 'min-h-[48px]'}`}
                      >
                        <div
                          aria-hidden="true"
                          className={`absolute inset-y-0 left-0 transition-all ${
                            opt.is_winner || isLeader ? 'bg-emerald-100/70' : 'bg-stone-100/80'
                          }`}
                          style={{ width: `${opt.percentage}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2 text-sm font-medium text-stone-900">
                            {isMine && (
                              <CheckCircle2
                                className="h-4 w-4 shrink-0 text-emerald-600"
                                aria-hidden="true"
                              />
                            )}
                            {opt.is_winner && (
                              <Trophy
                                className="h-4 w-4 shrink-0 text-emerald-700"
                                aria-hidden="true"
                              />
                            )}
                            <span>{opt.label}</span>
                            {poll.status === 'open' && isLeader && (
                              <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                                Most Votes
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-xs font-semibold tabular-nums text-stone-700">
                            {opt.votes} ({opt.percentage}%)
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {isManager && poll.status === 'open' && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
                    {(poll.has_tie || poll.total_votes === 0) ? (
                      <select
                        aria-label="Choose winning dish"
                        value={tieChoices[poll.id] ?? ''}
                        onChange={(e) =>
                          setTieChoices((p) => ({ ...p, [poll.id]: e.target.value }))
                        }
                        className="min-h-[44px] flex-1 rounded-xl border border-amber-300 bg-amber-50 px-3 text-sm text-amber-900"
                      >
                        <option value="">
                          {poll.has_tie
                            ? 'Tie detected — select winning option'
                            : 'No votes yet — pick option to close'}
                        </option>
                        {poll.options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label} ({o.votes} votes)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-xs text-stone-600">
                        Closing will update the {formatMealType(poll.meal_type)} menu with the
                        most-voted option and notify students.
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={busyId === poll.id}
                      onClick={() => handleClosePoll(poll)}
                      className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {busyId === poll.id ? 'Applying...' : 'Close Poll & Apply Winner'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
