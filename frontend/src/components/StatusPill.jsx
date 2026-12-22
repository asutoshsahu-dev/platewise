import { DAY_TAG_META, formatDayTagLabel } from '../format';

export function DayTagBadge({ tag, muted = false }) {
  if (!tag || tag === 'normal') return null;
  const meta = DAY_TAG_META[tag];
  const label = formatDayTagLabel(tag);
  if (!label) return null;
  const isEmerald = meta?.tone === 'emerald';
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider backdrop-blur-sm ${
        muted
          ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
          : isEmerald
            ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-800'
            : 'border-amber-500/25 bg-amber-500/12 text-amber-800'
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
