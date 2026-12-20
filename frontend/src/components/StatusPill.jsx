export function DayTagBadge({ tag }) {
  if (!tag || tag === 'normal') return null;
  const label = tag === 'exam_week' ? 'Exam Week' : 'Holiday';
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-800 backdrop-blur-sm">
      {label}
    </span>
  );
}

export function LedgerPill({ txType, meta }) {
  const toneClasses =
    meta.tone === 'emerald'
      ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
      : 'border-rose-500/25 bg-rose-500/12 text-rose-700';
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold backdrop-blur-sm ${toneClasses}`}
      data-tx={txType}
    >
      {meta.label}
    </span>
  );
}
