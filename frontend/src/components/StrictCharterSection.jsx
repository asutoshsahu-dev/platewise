import { useEffect, useState } from 'react';
import { CheckCircle2, HeartPulse, Scale } from 'lucide-react';
import { api } from '../api';
import { SKIP_REASON_LABELS, formatRupeesFromPaise } from '../format';

export function StrictCharterSection({ token, isManager, charter }) {
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    if (!isManager) return;
    api
      .getWelfareSummary(token)
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [token, isManager]);

  return (
    <div className="mt-6 space-y-6">
      {charter && (
        <>
          <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
              <Scale className="h-5 w-5 text-stone-500" aria-hidden="true" />
              {charter.title}
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
              {charter.rules.map((rule) => (
                <article
                  key={rule.code}
                  className="rounded-xl border border-stone-200 bg-stone-50/70 p-5"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Rule {rule.code}
                  </p>
                  <h3 className="mt-0.5 text-sm font-semibold text-stone-900">{rule.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-stone-700">
                    {rule.requirement}
                  </p>
                  <p className="mt-2 border-t border-stone-200 pt-2 text-xs text-stone-600">
                    <span className="font-semibold text-stone-800">Accountability:</span>{' '}
                    {rule.accountability}
                  </p>
                </article>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-xs">
            <h2 className="flex items-center gap-2 text-base font-semibold text-emerald-900">
              <HeartPulse
                className="h-5 w-5 text-emerald-700"
                aria-hidden="true"
              />
              Sick-Care &amp; Missed-Meal Provisions
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-stone-700">
              {charter.sick_care_provisions.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.09] px-3 py-2 text-xs text-amber-800 backdrop-blur-sm">
              {charter.medical_disclaimer}
            </p>
          </section>
        </>
      )}

      {isManager && summary && (
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-stone-900">
            Student Skip-Reason Insights &amp; Care Totals
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/12 p-3 backdrop-blur-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                Pending Care Requests
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-amber-900">
                {summary.pending_care_requests}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/12 p-3 backdrop-blur-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                Urgent Medical / First-Aid
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-rose-700">
                {summary.urgent_medical_requests}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/15 p-3 backdrop-blur-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                Shortage Compensations
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-800">
                {formatRupeesFromPaise(summary.total_compensated_paise)}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Reasons Students Skipped Meals
            </p>
            {summary.skip_reasons.length === 0 ? (
              <p className="text-xs text-stone-600">No skipped meal reasons recorded yet.</p>
            ) : (
              <ul className="divide-y divide-stone-100 text-sm">
                {summary.skip_reasons.map((item) => (
                  <li
                    key={item.reason}
                    className="flex items-center justify-between py-2 transition-colors duration-150 hover:bg-stone-50/70"
                  >
                    <span className="text-stone-700">
                      {SKIP_REASON_LABELS[item.reason] ||
                        (item.reason === 'unspecified' ? 'Unspecified' : item.reason)}
                    </span>
                    <span className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-stone-800">
                      {item.count}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
