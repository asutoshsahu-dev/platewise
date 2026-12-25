import { ArrowRight, CheckCircle2, ClipboardList, Info } from 'lucide-react';

const COMPARISON_ROWS = [
  { area: 'Meal Attendance', traditional: 'Manual paper meal registers', platewise: 'Digital meal tracking & default-Eating counts' },
  { area: 'Cooking Estimates', traditional: 'Guesswork headcount estimates', platewise: '4-week WMA demand forecasting & no-show buffers' },
  { area: 'Meal Opt-Outs', traditional: 'Unrecorded verbal opt-outs', platewise: 'Time-bound IST cutoffs with automatic skip credits' },
  { area: 'Wallet Accounting', traditional: 'Manual end-of-month rebate math', platewise: 'Append-only integer-paise credit & canteen ledgers' },
  { area: 'Grievance Handling', traditional: 'Verbal complaints with no tracking', platewise: 'Timestamped queue, 24h target & 7-day Warden escalation' },
  { area: 'Dining Verification', traditional: 'Manual roll-call / signature check', platewise: 'Anti-replay QR & compact HMAC pass-code verification' },
  { area: 'Surplus Food', traditional: 'Untracked end-of-meal leftovers', platewise: 'Post-cutoff transfers & food-safety checked donation alerts' },
  { area: 'Reporting', traditional: 'Manual spreadsheet compilation', platewise: 'One-click A4 PDF reports & read-only Dean overview' },
];

export function BeforeAfterSection() {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="pw-heading flex items-center gap-2 text-lg font-bold text-stone-900">
          <ClipboardList className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          Before &amp; After Operational Comparison
        </h2>
        <p className="mt-1 text-xs text-stone-600">
          Workflow comparison between manual campus mess operations and PlateWise.{' '}
          <span className="font-semibold text-amber-800">Illustrative capability comparison — no guaranteed ROI claimed.</span>
        </p>
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
            <tr>
              <th className="w-44 px-5 py-3">Process Area</th>
              <th className="px-5 py-3">Traditional Manual Process</th>
              <th className="w-10 px-2 py-3 text-center" aria-hidden="true" />
              <th className="px-5 py-3 text-emerald-800">PlateWise Workflow</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {COMPARISON_ROWS.map((row) => (
              <tr key={row.area} className="hover:bg-stone-50/60">
                <td className="px-5 py-3.5 text-xs font-bold text-stone-900">{row.area}</td>
                <td className="px-5 py-3.5 text-xs text-stone-600">{row.traditional}</td>
                <td className="px-2 py-3.5 text-center text-stone-300">
                  <ArrowRight className="mx-auto h-4 w-4" aria-hidden="true" />
                </td>
                <td className="px-5 py-3.5">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    {row.platewise}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {COMPARISON_ROWS.map((row) => (
          <article key={row.area} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-stone-500">{row.area}</p>
            <p className="mt-1.5 text-xs text-stone-500 line-through decoration-stone-300">
              {row.traditional}
            </p>
            <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              {row.platewise}
            </p>
          </article>
        ))}
      </div>

      <div className="flex items-start gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs leading-relaxed text-stone-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
        <p>
          Baseline waste percentages, staff hours, and cost reductions vary by campus. Institutions should run a 30-day pilot measurement phase to establish verified before-and-after metrics.
        </p>
      </div>
    </div>
  );
}
