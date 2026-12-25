import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw } from 'lucide-react';
import { api, isAbortError } from '../api';
import { formatRupeesFromPaise, getIstDateStr, ROLE_LABELS } from '../format';
import { useToast } from '../context/ToastContext';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from './GlassControls';
import { ListCardsSkeleton } from './Skeletons';

function csvCell(val) {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ManagerMonthlyBillsPanel({ token }) {
  const { showToast } = useToast();
  const curMonth = getIstDateStr(0).slice(0, 7);
  const [month, setMonth] = useState(curMonth);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [error, setError] = useState('');

  const loadBills = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const res = await api.getManagerMonthlyBills(token, month, { signal });
        if (signal?.aborted) return;
        setData(res);
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        setError(err.message || 'Could not load monthly bills.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, month],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadBills(controller.signal);
    return () => controller.abort();
  }, [loadBills]);

  const handleGenerate = async (finalize = false) => {
    setBusy(true);
    try {
      const res = await api.generateManagerMonthlyBills(token, month, finalize);
      setData(res);
      setConfirmFinalize(false);
      showToast({
        tone: 'emerald',
        text: finalize
          ? `Finalized ${res.bills.length} monthly bills for ${month}.`
          : `Recalculated ${res.bills.length} monthly bills for ${month}.`,
      });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not update monthly bills.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const rows = data?.bills || [];
    if (!rows.length) return;
    const header =
      'Month,Student_ID,Name,Role,Block,Room,Attended,Skipped,Missed,Base_Charge_INR,Skip_Credits_INR,Guest_Passes_INR,Special_Meals_INR,Penalties_INR,Canteen_Spend_INR,Net_Payable_INR,Wallet_Balance_INR,Status';
    const lines = rows.map((b) =>
      [
        b.bill_month,
        b.student_id || '',
        b.student_name || '',
        ROLE_LABELS[b.role] || b.role,
        b.hostel_block || '',
        b.room_no || '',
        b.meals_attended_count,
        b.meals_skipped_count,
        b.meals_missed_count,
        (b.gross_meal_charge_paise / 100).toFixed(2),
        (b.skip_credits_paise / 100).toFixed(2),
        (b.guest_passes_paise / 100).toFixed(2),
        (b.special_requests_paise / 100).toFixed(2),
        (b.walkin_penalties_paise / 100).toFixed(2),
        (b.canteen_spend_paise / 100).toFixed(2),
        (b.net_payable_paise / 100).toFixed(2),
        (b.closing_balance_paise / 100).toFixed(2),
        b.status,
      ]
        .map(csvCell)
        .join(','),
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `platewise-monthly-bills-${month}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast({ tone: 'emerald', text: `Exported platewise-monthly-bills-${month}.csv` });
  };

  const sum = data?.summary;
  const bills = data?.bills || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="mgr-bill-month" className="block text-[11px] font-semibold text-stone-600">
              Billing Month (IST)
            </label>
            <input
              id="mgr-bill-month"
              type="month"
              value={month}
              max={curMonth}
              onChange={(e) => {
                setConfirmFinalize(false);
                setMonth(e.target.value || curMonth);
              }}
              className="mt-1 min-h-[38px] rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold tabular-nums text-stone-900"
            />
          </div>
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => handleGenerate(false)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            Sync Bills
          </button>
          {!confirmFinalize ? (
            <button
              type="button"
              disabled={busy || loading || bills.length === 0}
              onClick={() => setConfirmFinalize(true)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Finalize Month
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleGenerate(true)}
                className={`min-h-[38px] px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {busy ? 'Finalizing…' : `Confirm Finalize ${month}`}
              </button>
              <button
                type="button"
                onClick={() => setConfirmFinalize(false)}
                className={`min-h-[38px] px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!bills.length}
          onClick={handleExportCsv}
          className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </button>
      </div>

      <p className="text-xs text-stone-500">
        Every scan at the Mess or Canteen Counter updates attendance and monthly bills automatically. Past months auto-finalize at month-end.
      </p>

      {sum && !loading && !error && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Total Mess Payable
            </p>
            <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
              {formatRupeesFromPaise(sum.total_payable_paise)}
            </p>
            <p className="text-[11px] text-stone-500">
              {sum.hostel_students} hostel {sum.hostel_students === 1 ? 'student' : 'students'}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Attendance (Hostel)
            </p>
            <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
              {sum.total_attended}
            </p>
            <p className="text-[11px] tabular-nums text-stone-500">
              {sum.total_skipped} skipped · {sum.total_missed} missed
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Canteen Spend (DS)
            </p>
            <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
              {formatRupeesFromPaise(sum.total_canteen_spend_paise)}
            </p>
            <p className="text-[11px] text-stone-500">
              {sum.day_scholars} day {sum.day_scholars === 1 ? 'scholar' : 'scholars'}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Finalized Bills
            </p>
            <p className="pw-heading mt-1 text-2xl font-extrabold tabular-nums text-stone-900">
              {sum.finalized_count} / {sum.total_accounts}
            </p>
            <p className="text-[11px] text-stone-500">Month: {month}</p>
          </div>
        </div>
      )}

      {loading ? (
        <ListCardsSkeleton count={3} />
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-700">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => loadBills()}
            className={`mt-3 min-h-[36px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            Retry
          </button>
        </div>
      ) : bills.length === 0 ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          No student or day scholar accounts found for {month}.
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
          {/* Mobile Cards */}
          <ul className="divide-y divide-stone-100 lg:hidden">
            {bills.map((b) => (
              <li key={b.id} className="space-y-2 px-4 py-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-stone-900">{b.student_name}</p>
                    <p className="font-mono text-[11px] text-stone-500">
                      {b.student_id || `USR-${b.user_id}`} · {ROLE_LABELS[b.role] || b.role}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold capitalize ${
                      b.status === 'finalized'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {b.status}
                  </span>
                </div>
                {b.role === 'student' ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-stone-600">
                    <span>
                      Ate {b.meals_attended_count} · Skip {b.meals_skipped_count} · Miss {b.meals_missed_count}
                    </span>
                    <span className="font-bold text-emerald-800">
                      Due: {formatRupeesFromPaise(b.net_payable_paise)}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-stone-600">
                    <span>{b.meals_attended_count} {b.meals_attended_count === 1 ? 'scan' : 'scans'} · Spend {formatRupeesFromPaise(b.canteen_spend_paise)}</span>
                    <span className="font-bold text-stone-800">
                      Bal: {formatRupeesFromPaise(b.closing_balance_paise)}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 bg-stone-50 text-[10px] uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3 text-right">Attended / Skipped</th>
                  <th className="px-3 py-3 text-right">Credits</th>
                  <th className="px-3 py-3 text-right">Extras / Spend</th>
                  <th className="px-3 py-3 text-right">Net Due</th>
                  <th className="px-3 py-3 text-right">Wallet</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 tabular-nums text-stone-700">
                {bills.map((b) => {
                  const extras = b.guest_passes_paise + b.special_requests_paise + b.walkin_penalties_paise;
                  return (
                    <tr key={b.id} className="hover:bg-stone-50/50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-stone-900">{b.student_name}</p>
                        <p className="font-mono text-[11px] text-stone-500">
                          {b.student_id || `USR-${b.user_id}`}
                        </p>
                      </td>
                      <td className="px-3 py-3">{ROLE_LABELS[b.role] || b.role}</td>
                      <td className="px-3 py-3 text-right">
                        {b.role === 'student'
                          ? `${b.meals_attended_count} / ${b.meals_skipped_count}`
                          : `${b.meals_attended_count} scans`}
                      </td>
                      <td className="px-3 py-3 text-right text-emerald-700">
                        {b.role === 'student'
                          ? formatRupeesFromPaise(b.skip_credits_paise + b.compensation_credits_paise)
                          : '—'}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {b.role === 'student'
                          ? formatRupeesFromPaise(extras)
                          : formatRupeesFromPaise(b.canteen_spend_paise)}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-stone-900">
                        {b.role === 'student' ? formatRupeesFromPaise(b.net_payable_paise) : 'Prepaid'}
                      </td>
                      <td className="px-3 py-3 text-right">{formatRupeesFromPaise(b.closing_balance_paise)}</td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold capitalize ${
                            b.status === 'finalized'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
