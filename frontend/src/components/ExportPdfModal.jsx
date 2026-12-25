import { useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { addDaysToDateStr, getIstDateStr } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

const REPORT_TYPES = [
  {
    value: 'executive_summary',
    title: 'Executive Summary (Dean / Principal)',
    desc: 'Non-PII institutional KPIs, waste avoided (est.), satisfaction, inventory, grievances & donations.',
  },
  {
    value: 'meals_polls',
    title: 'Meal Counts & Poll Summary',
    desc: 'Scheduled slots, headcounts, check-ins, and dish poll winners.',
  },
  {
    value: 'canteen_ledger',
    title: 'Canteen QR Pass & Top-Up Ledger',
    desc: 'Day Scholar top-ups, counter scans, and shared pass redemptions.',
  },
  {
    value: 'issues_sla',
    title: 'Issues & 7-Day Escalation Log',
    desc: 'Complaint queue, age in days, overdue escalations, and student resolutions.',
  },
];

export function ExportPdfModal({
  token,
  onClose,
  defaultReportType = 'meals_polls',
  deanOnly = false,
  initialFromDate = null,
  initialToDate = null,
}) {
  const { showToast } = useToast();
  const visibleReportTypes = deanOnly
    ? REPORT_TYPES.filter((r) => r.value === 'executive_summary')
    : REPORT_TYPES;
  const today = getIstDateStr(0);
  const [reportType, setReportType] = useState(deanOnly ? 'executive_summary' : defaultReportType);
  const [fromDate, setFromDate] = useState(initialFromDate || addDaysToDateStr(today, -14));
  const [toDate, setToDate] = useState(initialToDate || today);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const handleExport = async (event, requestClose) => {
    event.preventDefault();
    setError('');
    if (!fromDate || !toDate) {
      setError('Select both start and end dates.');
      return;
    }
    if (fromDate > toDate) {
      setError('Start date must be on or before end date.');
      return;
    }
    setExporting(true);
    try {
      const { blob, filename } = await api.exportReportPdf(token, reportType, fromDate, toDate);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast({ tone: 'emerald', text: `Downloaded ${filename}` });
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not generate PDF report.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <ModalShell ariaLabel="Export PDF Report" maxWidth="max-w-lg" onClose={onClose}>
      {({ requestClose, closeBtnRef }) => (
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-700">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="pw-heading text-lg font-bold text-stone-900">Export PDF Report</h2>
                <p className="text-xs text-stone-600">
                  Print-ready A4 summary with metrics and formatted tables.
                </p>
              </div>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close export modal"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

      <form onSubmit={(e) => handleExport(e, requestClose)} className="mt-4 space-y-3">
            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Report Type
              </legend>
              <div className="mt-1.5 space-y-1.5">
                {visibleReportTypes.map((opt) => {
                  const active = reportType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setReportType(opt.value)}
                      aria-pressed={active}
                      className={`pw-press w-full rounded-2xl border px-3.5 py-2.5 text-left ${
                        active
                          ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-950 shadow-xs hover:bg-emerald-500/18'
                          : 'border-stone-200/80 bg-white/80 text-stone-800 hover:bg-stone-50'
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                        {opt.title}
                        {active && (
                          <span className="pw-badge-pop rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            Selected
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-xs text-stone-600">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pdf-from" className="block text-xs font-medium text-stone-600">
                  From Date (IST)
                </label>
                <input
                  id="pdf-from"
                  type="date"
                  required
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                />
              </div>
              <div>
                <label htmlFor="pdf-to" className="block text-xs font-medium text-stone-600">
                  To Date (IST)
                </label>
                <input
                  id="pdf-to"
                  type="date"
                  required
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Today', days: 0 },
                { label: 'Last 7 days', days: 6 },
                { label: 'Last 30 days', days: 29 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setFromDate(addDaysToDateStr(today, -preset.days));
                    setToDate(today);
                  }}
                  className={`min-h-[32px] px-3 text-xs font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {error && (
              <p role="alert" className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={exporting}
                onClick={requestClose}
                className={`min-h-[42px] px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={exporting}
                className={`inline-flex min-h-[42px] items-center gap-2 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {exporting ? 'Generating PDF...' : 'Download PDF'}
              </button>
            </div>
          </form>
        </div>
      )}
    </ModalShell>
  );
}
