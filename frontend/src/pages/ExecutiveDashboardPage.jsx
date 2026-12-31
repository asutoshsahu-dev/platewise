import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  Calculator,
  CalendarRange,
  ClipboardCheck,
  Compass,
  FileDown,
  HeartHandshake,
  Leaf,
  RefreshCw,
  ShieldCheck,
  Star,
  Users,
} from 'lucide-react';
import { api, isAbortError } from '../api';
import { BeforeAfterSection } from '../components/BeforeAfterSection';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { ImpactCalculatorSection } from '../components/ImpactCalculatorSection';
import { ListCardsSkeleton } from '../components/Skeletons';
import { WalkthroughModal } from '../components/WalkthroughModal';
import {
  DEAN_DASHBOARD_PREFS_EVENT,
  loadDeanDashboardPrefs,
  saveDeanDashboardPrefs,
} from '../deanPrefs';
import {
  addDaysToDateStr,
  formatRupeesFromPaise,
  formatTimestamp,
  getIstDateStr,
} from '../format';

const ExportPdfModal = lazy(() =>
  import('../components/ExportPdfModal').then((m) => ({ default: m.ExportPdfModal })),
);

const RANGE_OPTIONS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
];

const VIEW_TABS = [
  { value: 'overview', label: 'Overview', mobileLabel: 'Overview' },
  { value: 'calculator', label: 'Impact Calculator', mobileLabel: 'Calculator' },
  { value: 'comparison', label: 'Before & After', mobileLabel: 'Compare' },
  { value: 'audit', label: 'Audit Log', mobileLabel: 'Audit' },
];

function validateCustomRange(fromStr, toStr) {
  if (!fromStr || !toStr) return 'Select both start and end dates.';
  if (fromStr > toStr) return 'Start date must be on or before end date.';
  const startMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
  const endMs = new Date(`${toStr}T00:00:00+05:30`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'Enter valid IST dates.';
  const spanDays = Math.round((endMs - startMs) / 86400000);
  if (spanDays > 366) return 'Custom range cannot exceed 366 days.';
  return '';
}

export function ExecutiveDashboardPage({ token, user, onNavigateTab }) {
  const isDean = user?.role === 'dean';
  const todayIst = getIstDateStr(0);
  const initialPrefs = isDean ? loadDeanDashboardPrefs(user?.id) : null;

  const [tab, setTab] = useState(() =>
    isDean && initialPrefs?.rememberView ? initialPrefs.lastView : 'overview',
  );
  const [range, setRange] = useState(() =>
    isDean && initialPrefs?.defaultRange ? initialPrefs.defaultRange : 'monthly',
  );
  const [customFrom, setCustomFrom] = useState(() => addDaysToDateStr(todayIst, -13));
  const [customTo, setCustomTo] = useState(() => todayIst);
  const [appliedCustom, setAppliedCustom] = useState(() => ({
    fromDate: addDaysToDateStr(todayIst, -13),
    toDate: todayIst,
  }));
  const [customError, setCustomError] = useState('');

  const [overview, setOverview] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showExportPdf, setShowExportPdf] = useState(false);
  const [showWalkthrough, setShowWalkthrough] = useState(false);

  // Sync live when Dean updates or resets Dashboard Preferences in AccountModal.
  useEffect(() => {
    if (!isDean) return undefined;
    const onPrefsUpdated = (event) => {
      if (event.detail?.userId !== user?.id) return;
      const nextPrefs = event.detail.prefs;
      if (!nextPrefs) return;
      if (event.detail.isReset) {
        setRange(nextPrefs.defaultRange);
        setTab('overview');
        setCustomError('');
        return;
      }
      if (nextPrefs.defaultRange && nextPrefs.defaultRange !== range && range !== 'custom') {
        setRange(nextPrefs.defaultRange);
      }
    };
    window.addEventListener(DEAN_DASHBOARD_PREFS_EVENT, onPrefsUpdated);
    return () => window.removeEventListener(DEAN_DASHBOARD_PREFS_EVENT, onPrefsUpdated);
  }, [isDean, user?.id, range]);

  const handleTabChange = (nextTab) => {
    setTab(nextTab);
    if (isDean) {
      const prefs = loadDeanDashboardPrefs(user?.id);
      if (prefs.rememberView) {
        saveDeanDashboardPrefs(user?.id, { lastView: nextTab }, { broadcast: false });
      }
    }
  };

  const handleRangeChange = (nextRange) => {
    setCustomError('');
    setRange(nextRange);
  };

  const handleApplyCustomRange = (event) => {
    event.preventDefault();
    const errMsg = validateCustomRange(customFrom, customTo);
    if (errMsg) {
      setCustomError(errMsg);
      return;
    }
    setCustomError('');
    setAppliedCustom({ fromDate: customFrom, toDate: customTo });
  };

  const loadData = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const overviewOpts =
          range === 'custom'
            ? { signal, fromDate: appliedCustom.fromDate, toDate: appliedCustom.toDate }
            : { signal };
        const [ov, logs] = await Promise.all([
          api.getExecutiveOverview(token, range, overviewOpts),
          api.getExecutiveAuditLogs(token, 40, { signal }).catch(() => []),
        ]);
        if (signal?.aborted) return;
        setOverview(ov);
        setAuditLogs(Array.isArray(logs) ? logs : []);
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        setError(err.message || 'Could not load executive dashboard.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, range, appliedCustom.fromDate, appliedCustom.toDate],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const k = overview?.kpis;
  const eng = overview?.engagement;
  const blocks = overview?.hostel_comparison || [];
  const pdfFromDate =
    range === 'custom' ? appliedCustom.fromDate : overview?.from_date || addDaysToDateStr(todayIst, -29);
  const pdfToDate = range === 'custom' ? appliedCustom.toDate : overview?.to_date || todayIst;

  const engagementChart = eng
    ? [
        { name: 'Opt-Outs', count: eng.opt_outs },
        { name: 'Poll Votes', count: eng.poll_votes },
        { name: 'Ratings', count: eng.meal_ratings },
        { name: 'Transfers', count: eng.meal_transfers },
        { name: 'Complaints', count: eng.complaints_filed },
        { name: 'Resolved', count: eng.grievances_resolved },
      ]
    : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Executive Dashboard
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Read-only institutional view for Dean &amp; Principal. No personal student records or medical details exposed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <button
            type="button"
            onClick={() => setShowWalkthrough(true)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold sm:px-3.5 ${SEMANTIC_GREEN_BTN_CLS}`}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            Walkthrough
          </button>
          <button
            type="button"
            onClick={() => setShowExportPdf(true)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold sm:px-3.5 ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            Executive PDF
          </button>
          <button
            type="button"
            onClick={() => loadData()}
            aria-label="Refresh executive dashboard"
            className={`inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <GlassSegmented
            ariaLabel="Executive sections"
            size="sm"
            nowrap
            value={tab}
            onChange={handleTabChange}
            options={VIEW_TABS}
          />
        </div>
        {tab === 'overview' && (
          <div className="overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <GlassSegmented
              ariaLabel="Reporting period"
              size="sm"
              nowrap
              value={range}
              onChange={handleRangeChange}
              options={RANGE_OPTIONS}
            />
          </div>
        )}
      </div>

      {tab === 'overview' && range === 'custom' && (
        <form
          onSubmit={handleApplyCustomRange}
          className="mt-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[140px] flex-1 sm:flex-none">
              <label htmlFor="exec-from" className="block text-[11px] font-semibold text-stone-600">
                From Date (IST)
              </label>
              <input
                id="exec-from"
                type="date"
                required
                max={todayIst}
                value={customFrom}
                onChange={(e) => {
                  setCustomFrom(e.target.value);
                  if (customError) setCustomError('');
                }}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs tabular-nums text-stone-900"
              />
            </div>
            <div className="min-w-[140px] flex-1 sm:flex-none">
              <label htmlFor="exec-to" className="block text-[11px] font-semibold text-stone-600">
                To Date (IST)
              </label>
              <input
                id="exec-to"
                type="date"
                required
                max={todayIst}
                value={customTo}
                onChange={(e) => {
                  setCustomTo(e.target.value);
                  if (customError) setCustomError('');
                }}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-stone-200 bg-white px-3 text-xs tabular-nums text-stone-900"
              />
            </div>
            <button
              type="submit"
              className={`inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
              Apply Range
            </button>
          </div>
          {customError && (
            <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
              {customError}
            </p>
          )}
        </form>
      )}

      {tab === 'overview' && overview?.from_date && overview?.to_date && !loading && !error && (
        <p className="mt-3 text-[11px] font-medium tabular-nums text-stone-500">
          Reporting period: <span className="font-semibold text-stone-700">{overview.from_date}</span>{' '}
          to <span className="font-semibold text-stone-700">{overview.to_date}</span> (IST
          {overview.period_days ? ` · ${overview.period_days} ${overview.period_days === 1 ? 'day' : 'days'}` : ''})
        </p>
      )}

      <div key={`${tab}-${range}-${appliedCustom.fromDate}-${appliedCustom.toDate}`} className="animate-fade-in-up mt-4">
        {tab === 'calculator' ? (
          <ImpactCalculatorSection />
        ) : tab === 'comparison' ? (
          <BeforeAfterSection />
        ) : tab === 'audit' ? (
          <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
            <div className="border-b border-stone-200 bg-stone-50 px-5 py-3.5">
              <h2 className="text-sm font-bold text-stone-900">
                Administrative &amp; Financial Audit Trail
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                {isDean
                  ? 'Append-only log of operational actions. Student identifiers are redacted for executive review.'
                  : 'Append-only log of account changes, top-up approvals, inventory edits, and hygiene inspections.'}
              </p>
            </div>
            {auditLogs.length === 0 ? (
              <p className="p-8 text-center text-sm text-stone-500">
                No administrative audit entries recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {auditLogs.map((log) => (
                  <li key={log.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3 text-xs">
                    <div className="min-w-0">
                      <span className="inline-flex rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-700">
                        {String(log.action).replace(/_/g, ' ')}
                      </span>
                      <p className="mt-1 text-stone-800">{log.summary}</p>
                    </div>
                    <div className="shrink-0 text-right text-[11px] tabular-nums text-stone-500">
                      <p className="font-semibold text-stone-700">{log.actor_label}</p>
                      <p>{formatTimestamp(log.created_at)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : loading ? (
          <ListCardsSkeleton count={3} />
        ) : error ? (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-700">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => loadData()}
              className={`mt-3 inline-flex min-h-[36px] items-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Primary Institutional KPIs */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <Users className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Students
                </p>
                <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
                  {k.hostel_students} / {k.day_scholars}
                </p>
                <p className="text-[11px] text-stone-500">Hostel / Day Scholars</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Participation
                </p>
                <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
                  {k.daily_participation_pct}%
                </p>
                <p className="text-[11px] tabular-nums text-stone-500">
                  {k.meals_served} served · {k.meals_skipped} skipped
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <Leaf className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Waste Avoided (est.)
                </p>
                <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
                  {k.estimated_waste_avoided_kg} kg
                </p>
                <p className="text-[11px] tabular-nums text-stone-500">
                  Est. {formatRupeesFromPaise(k.estimated_monthly_savings_paise)}/mo
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <Star className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  Meal Satisfaction
                </p>
                <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
                  {k.avg_meal_rating != null ? `${k.avg_meal_rating} / 5` : 'No data'}
                </p>
                <p className="text-[11px] tabular-nums text-stone-500">
                  {k.total_meal_ratings} verified {k.total_meal_ratings === 1 ? 'rating' : 'ratings'}
                </p>
              </div>
            </section>

            {/* Operational Health Strip */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <p className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Grievances &amp; SLA
                </p>
                <p className="mt-1.5 text-sm font-semibold tabular-nums text-stone-800">
                  {k.active_grievances} active ·{' '}
                  <span className={k.overdue_grievances > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                    {k.overdue_grievances} overdue (7d+)
                  </span>
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {k.resolved_grievances} resolved
                  {k.avg_resolution_rating != null
                    ? ` · ${k.avg_resolution_rating}/5 fix rating`
                    : ''}
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <p className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                  <HeartHandshake className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Food Donations
                </p>
                <p className="mt-1.5 text-sm font-semibold tabular-nums text-stone-800">
                  {k.donation_plates_offered} {k.donation_plates_offered === 1 ? 'plate' : 'plates'} offered ({k.donation_alerts} {k.donation_alerts === 1 ? 'alert' : 'alerts'})
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {k.donation_plates_distributed} marked distributed
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:col-span-2">
                <p className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                  <ClipboardCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Kitchen Hygiene &amp; Stock
                </p>
                <p className="mt-1.5 text-sm font-semibold tabular-nums text-stone-800">
                  {k.hygiene_logs_passed}/{k.hygiene_logs_total} inspections passed
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {k.inventory_low_stock} low stock · {k.inventory_expiring_soon} expiring (≤3d)
                </p>
              </div>
            </section>

            {/* Charts Row */}
            <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
                <h2 className="text-sm font-bold text-stone-900">
                  Student Engagement (Anonymized Totals)
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Participation counts across opt-outs, dish votes, ratings, transfers, and feedback.
                </p>
                <div className="mt-4 h-56">
                  {engagementChart.every((item) => item.count === 0) ? (
                    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/70 px-4 text-center text-xs text-stone-500">
                      No engagement events recorded in this period yet. Opt-outs, poll votes, ratings, and complaints will plot here automatically.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={engagementChart} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="name" interval={0} tick={{ fontSize: 10, fill: '#57534e' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#57534e' }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Events" fill="#059669" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
                      <Building2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                      Hostel Block Comparison
                    </h2>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Aggregated by hostel block (supports single-mess or multi-block rollouts).
                    </p>
                  </div>
                </div>
                {blocks.length === 0 ? (
                  <p className="mt-6 text-center text-xs text-stone-500">No hostel blocks registered yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="whitespace-nowrap py-2 pr-2">Block</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right">Students</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right">Check-ins</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right">Skips</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right">Rating</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 tabular-nums text-stone-700">
                        {blocks.map((b) => (
                          <tr key={b.block}>
                            <td className="py-2.5 pr-2 font-semibold text-stone-900">{b.block}</td>
                            <td className="px-2 py-2.5 text-right">{b.students}</td>
                            <td className="px-2 py-2.5 text-right">{b.checkins}</td>
                            <td className="px-2 py-2.5 text-right">{b.skipped}</td>
                            <td className="px-2 py-2.5 text-right">
                              {b.avg_rating != null ? `${b.avg_rating} / 5` : 'No data'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>

            {/* Transparent Projection Notice */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
              <p>
                <strong>Annual Projected Savings (est.):</strong>{' '}
                {formatRupeesFromPaise(k.estimated_annual_savings_paise)}/yr · {k.savings_methodology}
              </p>
              <button
                type="button"
                onClick={() => handleTabChange('calculator')}
                className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Adjust Assumptions
              </button>
            </div>
          </div>
        )}
      </div>

      {showExportPdf && (
        <Suspense fallback={null}>
          <ExportPdfModal
            token={token}
            defaultReportType="executive_summary"
            deanOnly={isDean}
            initialFromDate={pdfFromDate}
            initialToDate={pdfToDate}
            onClose={() => setShowExportPdf(false)}
          />
        </Suspense>
      )}
      {showWalkthrough && (
        <WalkthroughModal
          onClose={() => setShowWalkthrough(false)}
          onNavigateTab={isDean ? undefined : onNavigateTab}
        />
      )}
    </div>
  );
}
