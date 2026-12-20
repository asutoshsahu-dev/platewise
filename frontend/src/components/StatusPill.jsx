export function DayTagBadge({ tag }) {
  if (!tag || tag === 'normal') return null;
  const label = tag === 'exam_week' ? 'Exam Week' : 'Holiday';
  return (
    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider text-amber-800">
      {label}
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
