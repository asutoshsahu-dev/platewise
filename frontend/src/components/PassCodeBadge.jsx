import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useToast } from '../context/ToastContext';

export function PassCodeBadge({
  code,
  label = "4-Digit Pass Code (if QR won't scan)",
  hint = '',
  compact = false,
  muted = false,
  className = '',
}) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  if (!code) return null;
  const isFourDigit = /^\d{4}$/.test(String(code).trim());

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      showToast({ tone: 'emerald', text: `Pass code ${code} copied.` });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast({ tone: 'amber', text: 'Select the pass code manually to copy.' });
    }
  };

  if (compact) {
    return (
      <div
        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
          muted
            ? 'border-stone-200 bg-stone-100/80 text-stone-500'
            : 'border-emerald-200/80 bg-emerald-50/60 text-stone-900'
        } ${className}`}
      >
        <div className="min-w-0">
          {label && (
            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
              {label}
            </p>
          )}
          <p
            className={`truncate font-mono font-extrabold ${
              isFourDigit ? 'text-lg tracking-[0.28em]' : 'text-xs tracking-wider'
            }`}
          >
            {code}
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy pass code ${code}`}
          className="pw-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
        >
          {copied ? (
            <Check className="pw-badge-pop h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-2xl border px-4 py-3 text-center ${
        muted
          ? 'border-stone-200 bg-stone-100/80'
          : 'border-emerald-200/90 bg-white shadow-xs'
      } ${className}`}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">{label}</p>
      <div className="mt-1.5 flex items-center justify-center gap-2">
        <span
          className={`select-all font-mono font-extrabold ${
            isFourDigit
              ? 'text-2xl tracking-[0.34em] sm:text-3xl'
              : 'text-base tracking-widest sm:text-lg'
          } ${muted ? 'text-stone-400 line-through' : 'text-stone-900'}`}
        >
          {code}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy pass code ${code}`}
          className="pw-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2.5 text-[11px] font-semibold text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
        >
          {copied ? (
            <>
              <Check className="pw-badge-pop h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      {hint && <p className="mt-1 text-[11px] text-stone-500">{hint}</p>}
    </div>
  );
}
