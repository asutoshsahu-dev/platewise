import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calculator, Info, RotateCcw } from 'lucide-react';
import { GLASS_NEUTRAL_BTN_CLS } from './GlassControls';

const DEFAULTS = {
  population: 400,
  mealCost: 40,
  participationPct: 88,
  optOutPct: 12,
  noShowPct: 6,
  operationalDays: 26,
  plateWeightKg: 0.45,
  unclaimedWasteKg: 0.35,
  mealsPerDay: 4,
};

function fmtRs(val) {
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

export function ImpactCalculatorSection() {
  const [inputs, setInputs] = useState(DEFAULTS);

  const setField = (key, value) => {
    setInputs((prev) => ({ ...prev, [key]: Number(value) }));
  };

  const results = useMemo(() => {
    const {
      population,
      mealCost,
      participationPct,
      optOutPct,
      noShowPct,
      operationalDays,
      plateWeightKg,
      unclaimedWasteKg,
      mealsPerDay,
    } = inputs;

    const dailyScheduled = population * mealsPerDay;
    const traditionalCooked = dailyScheduled * (participationPct / 100);
    // Without digital opt-outs, kitchens cook for full traditional attendance and absorb opt-out + no-show waste.
    const traditionalWastePlates = traditionalCooked * ((optOutPct + noShowPct) / 100);
    const traditionalWasteKgDay = traditionalWastePlates * unclaimedWasteKg;

    // With PlateWise time-bound opt-outs, opted-out plates are excluded before cooking (assuming conservative 75% capture).
    const optOutsPreventedDay = dailyScheduled * (optOutPct / 100) * 0.75;
    // Residual no-shows trimmed conservatively by ~50% via Smart Buffer (non-guaranteed estimate).
    const noShowsTrimmedDay = traditionalCooked * (noShowPct / 100) * 0.5;
    const platesSavedDay = optOutsPreventedDay + noShowsTrimmedDay;
    const platesSavedMonth = platesSavedDay * operationalDays;

    const monthlySavings = platesSavedMonth * mealCost;
    const annualSavings = monthlySavings * 12;
    const wasteAvoidedKgMonth = platesSavedMonth * plateWeightKg;
    const plateWiseWasteKgDay = Math.max(0, traditionalWasteKgDay - platesSavedDay * unclaimedWasteKg);
    const wasteReductionPct =
      traditionalWasteKgDay > 0
        ? Math.min(95, ((traditionalWasteKgDay - plateWiseWasteKgDay) / traditionalWasteKgDay) * 100)
        : 0;

    return {
      platesSavedDay,
      platesSavedMonth,
      monthlySavings,
      annualSavings,
      wasteAvoidedKgMonth,
      wasteReductionPct,
      chartData: [
        {
          metric: 'Daily Waste (kg)',
          Traditional: Math.round(traditionalWasteKgDay * 10) / 10,
          'PlateWise (est.)': Math.round(plateWiseWasteKgDay * 10) / 10,
        },
        {
          metric: 'Monthly Waste (kg)',
          Traditional: Math.round(traditionalWasteKgDay * operationalDays),
          'PlateWise (est.)': Math.round(plateWiseWasteKgDay * operationalDays),
        },
      ],
    };
  }, [inputs]);

  const sliders = [
    { key: 'population', label: 'Hostel Population', min: 50, max: 2000, step: 10, suffix: ' students' },
    { key: 'mealCost', label: 'Avg Cost per Plate', min: 20, max: 120, step: 5, prefix: '₹' },
    { key: 'participationPct', label: 'Meal Participation', min: 50, max: 100, step: 1, suffix: '%' },
    { key: 'optOutPct', label: 'Advance Opt-Out Rate', min: 0, max: 40, step: 1, suffix: '%' },
    { key: 'noShowPct', label: 'Baseline No-Show Rate', min: 0, max: 25, step: 1, suffix: '%' },
    { key: 'operationalDays', label: 'Operational Days / Month', min: 15, max: 31, step: 1, suffix: ' days' },
    { key: 'plateWeightKg', label: 'Avg Food Qty / Plate', min: 0.2, max: 0.9, step: 0.05, suffix: ' kg' },
    { key: 'unclaimedWasteKg', label: 'Waste / Unclaimed Plate', min: 0.15, max: 0.7, step: 0.05, suffix: ' kg' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="pw-heading flex items-center gap-2 text-lg font-bold text-stone-900">
            <Calculator className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            Food Waste Impact Calculator
          </h2>
          <p className="mt-1 text-xs text-stone-600">
            Model illustrative monthly and annual projections.{' '}
            <span className="font-semibold text-amber-800">All outputs are estimates, not audited savings.</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setInputs(DEFAULTS)}
          className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Adjustable Inputs */}
        <div className="grid grid-cols-1 gap-3.5 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:grid-cols-2 lg:col-span-5">
          {sliders.map((s) => (
            <label key={s.key} className="block text-xs">
              <div className="flex items-center justify-between gap-2 font-medium text-stone-700">
                <span>{s.label}</span>
                <span className="shrink-0 whitespace-nowrap font-bold tabular-nums text-emerald-800">
                  {s.prefix || ''}
                  {inputs[s.key]}
                  {s.suffix || ''}
                </span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={inputs[s.key]}
                onChange={(e) => setField(s.key, e.target.value)}
                className="mt-1.5 h-2 w-full cursor-pointer accent-emerald-600"
              />
            </label>
          ))}
        </div>

        {/* Results + Before/After Chart */}
        <div className="space-y-4 lg:col-span-7">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Daily Saved (est.)
              </p>
              <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
                {Math.round(results.platesSavedDay)}
              </p>
              <p className="text-[11px] text-stone-500">plates / day</p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Monthly Saved (est.)
              </p>
              <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
                {fmtRs(results.monthlySavings)}
              </p>
              <p className="text-[11px] tabular-nums text-stone-500">
                ~{Math.round(results.platesSavedMonth).toLocaleString('en-IN')} plates
              </p>
            </div>
            <div className="col-span-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs sm:col-span-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                Annual Projection
              </p>
              <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-emerald-900">
                {fmtRs(results.annualSavings)}
              </p>
              <p className="text-[11px] tabular-nums text-emerald-800">
                est. {results.wasteReductionPct.toFixed(0)}% waste cut
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-stone-900">Before vs After Estimate (kg)</h3>
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">
                Est. {Math.round(results.wasteAvoidedKgMonth).toLocaleString('en-IN')} kg avoided / mo
              </span>
            </div>
            <div className="mt-3 h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={results.chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#57534e' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#57534e' }} />
                  <Tooltip />
                  <Bar dataKey="Traditional" fill="#d6d3d1" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="PlateWise (est.)" fill="#059669" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-950">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              <strong>Methodology &amp; Assumptions:</strong> Conservative scenario assuming 75% of advance opt-outs reduce cooked batches and 50% of baseline no-shows are offset via buffer trimming. Results are <strong>simulated estimates for proposal review</strong> and must be calibrated against measured mess logs before quoting institutional savings.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
