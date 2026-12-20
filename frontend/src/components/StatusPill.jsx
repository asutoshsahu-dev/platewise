export function DayTagBadge({ tag, muted = false }) {
  if (!tag || tag === 'normal') return null;
  const label = tag === 'exam_week' ? 'Exam Week' : 'Holiday';
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider backdrop-blur-sm transition-colors duration-200 ${
        muted
          ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
          : 'border-stone-200/80 bg-stone-900/[0.04] text-stone-600 group-hover:border-amber-500/30 group-hover:bg-amber-500/12 group-hover:text-amber-800 hover:border-amber-500/30 hover:bg-amber-500/12 hover:text-amber-800'
      }`}
    >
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
