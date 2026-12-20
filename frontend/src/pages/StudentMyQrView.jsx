import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CalendarDays, Check, Copy, Send } from 'lucide-react';
import { api } from '../api';
import {
  GlassSelect,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { QrCardSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';

export function StudentMyQrView({ token }) {
  const { showToast } = useToast();
  const [meals, setMeals] = useState([]);
  const [transfers, setTransfers] = useState({ sent: [], received: [] });
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [cancellingId, setCancellingId] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [upcoming, trData] = await Promise.all([
        api.getUpcomingMeals(token),
        api.getTransfers(token).catch(() => ({ sent: [], received: [] })),
      ]);
      setMeals(upcoming);
      setTransfers(trData);
      setSelectedId((prev) => prev ?? upcoming[0]?.id ?? null);
    } catch (err) {
      setError(err.message || 'Failed to load meal QR codes.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadAll();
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

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 pb-24 xl:pb-10">
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">My Meal QR</h1>
      <p className="mt-0.5 text-sm text-stone-600">
        Show this QR at the counter—or scan a friend&apos;s pass.
      </p>

      {loading ? (
        <QrCardSkeleton />
      ) : error ? (
        <p
          role="alert"
          className="animate-fade-in-up mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          {error}
        </p>
      ) : !selected ? (
        <div className="animate-fade-in-up mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No upcoming meals available for check-in.</p>
        </div>
      ) : (
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs transition-colors duration-200 hover:border-stone-300">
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
            <div
              className={`rounded-xl bg-white p-4 shadow-xs transition-opacity duration-200 ${
                selected.is_ended ? 'opacity-50 grayscale' : ''
              }`}
            >
              <QRCodeSVG
                value={selected.qr_token}
                size={220}
                level="M"
                bgColor="#ffffff"
                fgColor="#1c1917"
              />
            </div>
            <p className="mt-4 text-base font-semibold text-stone-900">
              {formatMealType(selected.meal_type)} ·{' '}
              {formatTimeWindow(selected.starts_at, selected.ends_at)}
            </p>
            <p
              className={`mt-1 text-center text-sm font-medium ${
                selected.is_ended
                  ? 'text-stone-400'
                  : selected.status === 'skipped' || selected.active_transfer_code
                    ? 'text-rose-700'
                    : 'text-emerald-700'
              }`}
            >
              {selected.is_ended
                ? 'Expired — this meal serving window has ended.'
                : selected.active_transfer_code
                  ? `Meal transferred to ${selected.active_transfer_to_name || 'a friend'} — your original QR is blocked.`
                  : selected.status === 'skipped'
                    ? 'You opted out of this meal — counter scan will block entry.'
                    : 'Confirmed eating — ready to scan at the counter.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleCopy(selected.qr_token, 'main')}
            className={`mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
          >
            {copiedKey === 'main' ? (
              <>
                <Check className="pw-badge-pop h-4 w-4 text-emerald-600" aria-hidden="true" />
                Copied token
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copy QR token
              </>
            )}
          </button>
        </section>
      )}

      {(transfers.received.length > 0 || transfers.sent.length > 0) && (
        <section className="mt-6 space-y-4">
          {transfers.received.length > 0 && (
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs transition-colors duration-200 hover:border-emerald-500/30">
              <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                <Send className="h-4 w-4 text-stone-500" aria-hidden="true" />
                Meal Passes Received from Friends
              </h2>
              <div className="mt-3 space-y-3">
                {transfers.received.map((tr) => (
                  <article
                    key={tr.id}
                    className="group flex flex-col items-center gap-4 rounded-xl border border-stone-200 bg-stone-50 p-4 transition-colors duration-200 hover:border-emerald-500/30 sm:flex-row sm:items-start"
                  >
                    <div className="rounded-lg bg-white p-2 shadow-xs">
                      <QRCodeSVG
                        value={tr.transfer_code}
                        size={112}
                        level="M"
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
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase backdrop-blur-sm transition-colors duration-200 ${
                            tr.status === 'active'
                              ? 'border-stone-200/80 bg-stone-900/[0.04] text-stone-700 group-hover:border-emerald-500/25 group-hover:bg-emerald-500/15 group-hover:text-emerald-800'
                              : tr.status === 'cancelled'
                                ? 'border-stone-200/80 bg-stone-900/[0.04] text-stone-600 group-hover:border-rose-500/25 group-hover:bg-rose-500/12 group-hover:text-rose-700'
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
                        className={`px-3 py-1 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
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
  );
}
