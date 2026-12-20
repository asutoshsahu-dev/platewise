import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CalendarDays, Check, Copy } from 'lucide-react';
import { api } from '../api';
import { formatMealType, formatShortDate, formatTimeWindow } from '../format';

export function StudentMyQrView({ token }) {
  const [meals, setMeals] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getUpcomingMeals(token)
      .then((data) => {
        if (!active) return;
        setMeals(data);
        setSelectedId(data[0]?.id ?? null);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load meal QR codes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const selected = meals.find((m) => m.id === selectedId) ?? meals[0] ?? null;

  const handleCopy = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.qr_token);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 pb-24 md:pb-10">
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">My Meal QR</h1>
      <p className="mt-0.5 text-sm text-stone-600">
        Show this signed token at the mess counter during serving hours.
      </p>

      {loading ? (
        <div className="mt-6 h-80 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      ) : error ? (
        <p
          role="alert"
          className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          {error}
        </p>
      ) : !selected ? (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No upcoming meals available for check-in.</p>
        </div>
      ) : (
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
          <label htmlFor="qr-meal-select" className="block text-sm font-medium text-stone-700">
            Select Meal
          </label>
          <select
            id="qr-meal-select"
            value={selected.id}
            onChange={(e) => {
              setSelectedId(Number(e.target.value));
              setCopied(false);
            }}
            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
          >
            {meals.map((m) => (
              <option key={m.id} value={m.id}>
                {formatShortDate(m.meal_date)} · {formatMealType(m.meal_type)} (
                {m.status === 'skipped' ? 'Opted Out' : 'Eating'})
              </option>
            ))}
          </select>

          <div className="mt-6 flex flex-col items-center rounded-2xl border border-stone-200 bg-stone-50 p-6">
            <div className="rounded-xl bg-white p-4 shadow-xs">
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
              className={`mt-1 text-sm font-medium ${
                selected.status === 'skipped' ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {selected.status === 'skipped'
                ? 'You opted out of this meal — counter scan will block entry.'
                : 'Confirmed eating — ready to scan at the counter.'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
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
    </div>
  );
}
