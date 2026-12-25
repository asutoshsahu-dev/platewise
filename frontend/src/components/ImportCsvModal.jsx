import { useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

const SAMPLE_CSV = `student_id,name,role,phone,initial_password
BCA25-01,Aarav Panda,student,9000000101,Temp@123
BCS25-02,Priya Das,day_scholar,9000000102,Temp@123
BBA25-03,Rohan Mohanty,day_scholar,9000000103,Temp@123
`;

export function ImportCsvModal({ token, onImported, onClose }) {
  const { showToast } = useToast();
  const fileRef = useRef(null);
  const [csvText, setCsvText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'platewise-accounts-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setError('');
    setResult(null);
  };

  const handleImport = async (event) => {
    event.preventDefault();
    setError('');
    if (!csvText.trim()) {
      setError('Upload a CSV file or paste CSV rows below.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.importUsersCsv(token, csvText);
      setResult(res);
      showToast({
        tone: res.created_count > 0 ? 'emerald' : 'amber',
        text: `Imported ${res.created_count} created, ${res.skipped_count} skipped.`,
      });
      if (res.created_count > 0) onImported?.(res);
    } catch (err) {
      setError(err.message || 'CSV import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="import-csv-title"
      maxWidth="max-w-xl"
      panelClassName="max-h-[90vh] overflow-y-auto rounded-3xl border border-stone-200/80 bg-white/95 p-5 shadow-xl backdrop-blur-xl sm:p-6"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-800">
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="import-csv-title" className="pw-heading text-lg font-bold text-stone-900">
                  Import Accounts (CSV)
                </h2>
                <p className="text-xs text-stone-600">
                  Bulk-create Hostel Student &amp; Day Scholar accounts. Students set their own password on first login.
                </p>
              </div>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close CSV import modal"
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleFileChange}
          />

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSample}
              className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download Sample CSV
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Choose CSV File
            </button>
          </div>

          <form onSubmit={handleImport} className="mt-4 space-y-3">
            <div>
              <label htmlFor="csv-textarea" className="block text-xs font-semibold text-stone-700">
                CSV Data (student_id, name, role, phone, initial_password)
              </label>
              <textarea
                id="csv-textarea"
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={SAMPLE_CSV.trim()}
                className="mt-1.5 w-full rounded-2xl border border-stone-200 bg-stone-50/70 p-3 font-mono text-xs text-stone-900 placeholder:text-stone-400 focus:border-emerald-500/50 focus:bg-white focus:outline-none"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            {result && (
              <div
                role="status"
                className="animate-fade-in-up space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-3 font-semibold">
                  <span className="inline-flex items-center gap-1 text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {result.created_count} created
                  </span>
                  <span className={result.skipped_count > 0 ? 'text-amber-800' : 'text-stone-500'}>
                    {result.skipped_count} skipped
                  </span>
                </div>
                {result.skipped?.length > 0 && (
                  <ul className="max-h-32 space-y-1 overflow-y-auto border-t border-stone-200/70 pt-2 text-[11px] text-amber-900">
                    {result.skipped.map((s) => (
                      <li key={`${s.row}-${s.student_id}`}>
                        Row {s.row} {s.student_id ? `(${s.student_id})` : ''}: {s.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={requestClose}
                className={`min-h-[40px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Close
              </button>
              <button
                type="submit"
                disabled={submitting || !csvText.trim()}
                className={`inline-flex min-h-[40px] items-center gap-1.5 px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {submitting ? 'Importing...' : 'Import Accounts'}
              </button>
            </div>
          </form>
        </>
      )}
    </ModalShell>
  );
}
