import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CalendarDays, Check, Copy, RefreshCw, Send } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSelect,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { PassCodeBadge } from '../components/PassCodeBadge';
import { QrCardSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';

function pickDefaultMealId(meals) {
  if (!meals.length) return null;
  const now = Date.now();
  const servingNow = meals.filter(
    (m) => !m.is_ended && new Date(m.starts_at).getTime() <= now && new Date(m.ends_at).getTime() > now,
  );
  const activeEating = servingNow.find((m) => m.status === 'eating' && !m.active_transfer_code);
  if (activeEating) return activeEating.id;
  if (servingNow[0]) return servingNow[0].id;

  const upcoming = meals.filter(
    (m) => !m.is_ended && new Date(m.ends_at).getTime() > now,
  );
  const nextEating = upcoming.find((m) => m.status === 'eating' && !m.active_transfer_code);
  if (nextEating) return nextEating.id;
  return upcoming[0]?.id ?? meals[0].id;
}

export function StudentMyQrView({ token, user }) {
  const { showToast } = useToast();
  const cacheKey = userCacheKey(token, 'student-qr-bundle');
  const initialBundle = readCacheData(cacheKey);
  const [meals, setMeals] = useState(() => initialBundle?.meals ?? []);
  const [transfers, setTransfers] = useState(() => initialBundle?.transfers ?? { sent: [], received: [] });
  const [selectedId, setSelectedId] = useState(() => pickDefaultMealId(initialBundle?.meals ?? []));
  const [loading, setLoading] = useState(() => initialBundle === undefined);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [cancellingId, setCancellingId] = useState(null);

  const loadAll = useCallback(async (signal) => {
    try {
      const [upcoming, trData] = await Promise.all([
        api.getUpcomingMeals(token, { signal }),
        api.getTransfers(token, { signal }).catch(() => ({ sent: [], received: [] })),
      ]);
      if (signal?.aborted) return;
      writeCache(cacheKey, { meals: upcoming, transfers: trData });
      setMeals(upcoming);
      setTransfers(trData);
      setSelectedId((prev) =>
        prev && upcoming.some((m) => m.id === prev) ? prev : pickDefaultMealId(upcoming),
      );
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load meal QR codes.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, cacheKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const selected = meals.find((m) => m.id === selectedId) ?? meals[0] ?? null;

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast({ tone: 'emerald', text: 'Code copied to clipboard.' });
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      setCopiedKey('');
    }
  };

  const handleCancel = async (transferId) => {
    if (cancellingId != null) return;
    setCancellingId(transferId);
    try {
      await api.cancelTransfer(token, transferId);
      showToast({ tone: 'stone', text: 'Transfer cancelled — your QR is active again.' });
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not cancel transfer.');
      showToast({ tone: 'rose', text: err.message || 'Could not cancel transfer.' });
    } finally {
      setCancellingId(null);
    }
  };

  const hasTransfers = transfers.received.length > 0 || transfers.sent.length > 0;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">My Meal QR</h1>
          <p className="mt-1 text-sm text-stone-600">
            Show at the mess counter or scan a friend&apos;s transferred meal pass.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAll()}
          aria-label="Refresh QR codes"
          className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {loading ? (
        <QrCardSkeleton />
      ) : error ? (
        <div
          role="alert"
          className="animate-fade-in-up mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center"
        >
          <p className="text-sm font-medium text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => loadAll()}
            className={`mt-3 inline-flex min-h-[40px] items-center gap-2 px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : !selected ? (
        <div className="animate-fade-in-up mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No upcoming meals available for check-in.</p>
        </div>
      ) : (
        <div className={`mt-6 grid grid-cols-1 gap-6 ${hasTransfers ? 'lg:grid-cols-12' : 'mx-auto max-w-xl'}`}>
        <section className={`rounded-2xl border border-stone-200 bg-white p-6 shadow-xs ${hasTransfers ? 'lg:col-span-5' : ''}`}>
          <label htmlFor="qr-meal-select" className="block text-sm font-medium text-stone-700">
            Select Meal
          </label>
          <GlassSelect
            id="qr-meal-select"
            ariaLabel="Select meal for QR code"
            value={String(selected.id)}
            onChange={(val) => {
              setSelectedId(Number(val));
              setCopiedKey('');
            }}
            options={meals.map((m) => ({
              value: String(m.id),
              label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)} (${
                m.active_transfer_code
                  ? 'Transferred'
                  : m.status === 'skipped'
                    ? 'Opted Out'
                    : 'Eating'
              })`,
            }))}
            className="mt-1.5"
          />

          <div
            key={selected.id}
            className="animate-fade-in-up mt-6 flex flex-col items-center rounded-2xl border border-stone-200 bg-stone-50 p-6"
          >
            {user && (
              <div className="mb-4 flex w-full items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-white px-3.5 py-2.5 text-left">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-stone-900">{user.name}</p>
                  <p className="text-[11px] text-stone-500">Hostel Mess Pass</p>
                </div>
                <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                  {user.student_id || `ID-${user.id}`}
                </span>
              </div>
            )}

            <div
              className={`rounded-xl bg-white p-2 shadow-xs transition-opacity duration-200 ${
                selected.is_ended || selected.has_checked_in || selected.pass_code_used
                  ? 'opacity-50 grayscale'
                  : ''
              }`}
            >
              <QRCodeSVG
                value={selected.pass_code || selected.qr_token}
                size={220}
                level="M"
                includeMargin
                bgColor="#ffffff"
                fgColor="#1c1917"
              />
            </div>

            {selected.pass_code && (
              <PassCodeBadge
                code={selected.pass_code}
                label={
                  selected.has_checked_in || selected.pass_code_used
                    ? '4-Digit Code (Used — Retired)'
                    : '4-Digit Pass Code (One-Time Use)'
                }
                hint={
                  selected.has_checked_in || selected.pass_code_used
                    ? 'Attendance already marked. This code cannot be reused.'
                    : 'Give this unique 4-digit code if the scanner cannot read your QR.'
                }
                muted={selected.is_ended || selected.has_checked_in || selected.pass_code_used}
                className="mt-4"
              />
            )}

            <p className="mt-3 text-base font-semibold text-stone-900">
              {formatMealType(selected.meal_type)} ·{' '}
              {formatTimeWindow(selected.starts_at, selected.ends_at)}
            </p>
            <p
              className={`mt-1 text-center text-sm font-medium ${
                selected.has_checked_in
                  ? 'text-emerald-700'
                  : selected.is_ended
                    ? 'text-stone-400'
                    : selected.status === 'skipped' || selected.active_transfer_code
                      ? 'text-rose-700'
                      : 'text-emerald-700'
              }`}
            >
              {selected.has_checked_in
                ? 'Already eaten — attendance recorded & bill updated.'
                : selected.is_ended
                  ? 'Expired — serving window ended.'
                  : selected.active_transfer_code
                    ? `Transferred to ${selected.active_transfer_to_name || 'a friend'} — original QR blocked.`
                    : selected.status === 'skipped'
                      ? 'Opted out — counter scan blocked.'
                      : 'Confirmed eating — ready to scan.'}
            </p>
          </div>
        </section>

      {hasTransfers && (
        <section className="space-y-6 lg:col-span-7">
          {transfers.received.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs">
              <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                <Send className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Meal Passes Received from Friends
              </h2>
              <div className="mt-3 space-y-3">
                {transfers.received.map((tr) => (
                  <article
                    key={tr.id}
                    className="flex flex-col items-center gap-4 rounded-xl border border-stone-200 bg-stone-50 p-4 sm:flex-row sm:items-start"
                  >
                    <div className="rounded-lg bg-white p-1.5 shadow-xs">
                      <QRCodeSVG
                        value={tr.transfer_code}
                        size={112}
                        level="M"
                        includeMargin
                        bgColor="#ffffff"
                        fgColor="#1c1917"
                      />
                    </div>
                    <div className="min-w-0 flex-1 text-center sm:text-left">
                      <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                        <p className="text-sm font-bold text-stone-900">
                          {formatShortDate(tr.meal_date)} · {formatMealType(tr.meal_type)}
                        </p>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase backdrop-blur-sm ${
                            tr.status === 'active'
                              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                              : tr.status === 'cancelled'
                                ? 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                                : 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
                          }`}
                        >
                          {tr.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-stone-600">
                        From <strong>{tr.from_user_name}</strong> ·{' '}
                        <span className="font-mono font-semibold">{tr.transfer_code}</span>
                      </p>
                      <p className="mt-1 text-xs text-stone-500">{tr.menu_items}</p>
                      {tr.note && (
                        <p className="mt-1 text-xs italic text-stone-600">&ldquo;{tr.note}&rdquo;</p>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(tr.transfer_code, `tr-${tr.id}`)}
                        className={`mt-2 inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                      >
                        {copiedKey === `tr-${tr.id}` ? (
                          <>
                            <Check className="pw-badge-pop h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copy {tr.transfer_code}
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {transfers.sent.length > 0 && (
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h2 className="text-base font-bold text-stone-900">Meals You Transferred</h2>
              <ul className="mt-2 divide-y divide-stone-100">
                {transfers.sent.map((tr) => (
                  <li
                    key={tr.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-stone-900">
                        {formatShortDate(tr.meal_date)} · {formatMealType(tr.meal_type)} →{' '}
                        {tr.to_user_name}
                      </p>
                      <p className="text-stone-500">
                        <span className="font-mono">{tr.transfer_code}</span> · {tr.status}
                      </p>
                    </div>
                    {tr.status === 'active' && (
                      <button
                        type="button"
                        disabled={cancellingId === tr.id}
                        onClick={() => handleCancel(tr.id)}
                        className={`min-h-[38px] px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                      >
                        {cancellingId === tr.id ? 'Cancelling...' : 'Cancel'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
        </div>
      )}
    </div>
  );
}
