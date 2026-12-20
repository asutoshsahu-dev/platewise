import { Sparkles } from 'lucide-react';
import { OCCASION_TAG_LABELS } from '../format';

export function DayTagBadge({ tag }) {
  if (!tag || tag === 'normal') return null;
  const label = tag === 'exam_week' ? 'Exam Week' : 'Holiday';
  return (
    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider text-amber-800">
      {label}
    </span>
  );
}

export function OccasionBadge({ tag, label }) {
  if ((!tag || tag === 'none') && !label) return null;
  const text = label || OCCASION_TAG_LABELS[tag] || 'Special Occasion';
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
      <Sparkles className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden="true" />
      {text}
    </span>
  );
}

export function LedgerPill({ txType, meta }) {
  const toneClasses =
    meta.tone === 'emerald'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : 'border-rose-200 bg-rose-50 text-rose-700';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClasses}`}
      data-tx={txType}
    >
      {meta.label}
    </span>
  );
}
