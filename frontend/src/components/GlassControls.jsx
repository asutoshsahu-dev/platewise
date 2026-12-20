import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Info, X } from 'lucide-react';

/**
 * Shared rounded-transparent ("glass") UI primitives:
 * - GlassSegmented: tabs, sub-tabs, and segmented switches
 * - GlassChips: 1-tap toggle chips for fields with <= 4 options
 * - GlassSelect: accessible custom dropdown replacing native OS <select>
 * - InfoModal: compact trigger button + centered modal for secondary rules/timings
 */

export const GLASS_CONTAINER_CLS =
  'rounded-full bg-stone-900/[0.04] backdrop-blur-md border border-stone-200/70 p-1';
export const GLASS_ACTIVE_CLS =
  'rounded-full bg-emerald-500/15 text-emerald-800 border border-emerald-500/25 shadow-xs backdrop-blur-sm';
export const GLASS_INACTIVE_CLS =
  'rounded-full border border-transparent text-stone-600 hover:bg-white/60 hover:text-stone-900 transition';

// Strict Green / Amber / Red / Neutral rounded-transparent semantic tokens
export const SEMANTIC_GREEN_CLS =
  'border border-emerald-500/25 bg-emerald-500/15 text-emerald-800 backdrop-blur-sm';
export const SEMANTIC_GREEN_BTN_CLS =
  'rounded-full border border-emerald-500/25 bg-emerald-500/15 text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50';
export const SEMANTIC_GREEN_SUBMIT_CLS =
  'rounded-full bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60';
export const SEMANTIC_AMBER_CLS =
  'border border-amber-500/25 bg-amber-500/12 text-amber-800 backdrop-blur-sm';
export const SEMANTIC_AMBER_BTN_CLS =
  'rounded-full border border-amber-500/25 bg-amber-500/12 text-amber-800 backdrop-blur-sm transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50';
export const SEMANTIC_RED_CLS =
  'border border-rose-500/25 bg-rose-500/12 text-rose-700 backdrop-blur-sm';
export const SEMANTIC_RED_BTN_CLS =
  'rounded-full border border-rose-500/25 bg-rose-500/12 text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50';
export const SEMANTIC_NEUTRAL_CLS =
  'border border-stone-200/70 bg-stone-900/[0.04] text-stone-600 backdrop-blur-md';
export const SEMANTIC_EXPIRED_CLS =
  'border border-stone-200/80 bg-stone-900/[0.05] text-stone-400 backdrop-blur-sm';
export const SEMANTIC_EXPIRED_BTN_CLS =
  'rounded-full border border-stone-200/80 bg-stone-900/[0.05] text-stone-400 backdrop-blur-sm cursor-not-allowed';
export const SEMANTIC_EXPIRED_CONTAINER_CLS =
  'rounded-full border border-stone-200/80 bg-stone-900/[0.05] text-stone-400 backdrop-blur-sm cursor-not-allowed';

function activeChipToneClass(tone) {
  if (tone === 'amber') {
    return 'rounded-full border border-amber-500/25 bg-amber-500/12 text-amber-800 shadow-xs';
  }
  if (tone === 'rose') {
    return 'rounded-full border border-rose-500/25 bg-rose-500/12 text-rose-700 shadow-xs';
  }
  return 'rounded-full border border-emerald-500/25 bg-emerald-500/15 text-emerald-800 shadow-xs';
}

export function GlassSegmented({
  options,
  value,
  onChange,
  ariaLabel,
  fullWidth = false,
  nowrap = false,
  className = '',
  size = 'md',
}) {
  const heightCls = size === 'sm' ? 'min-h-[36px] px-3 text-xs' : 'min-h-[40px] px-3.5 text-xs sm:text-sm';
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex ${nowrap ? 'flex-nowrap' : 'flex-wrap'} items-center gap-1 ${GLASS_CONTAINER_CLS} ${
        fullWidth ? 'flex w-full' : ''
      } ${className}`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = String(value) === String(opt.value);
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="tab"
            disabled={opt.disabled}
            aria-selected={active}
            onClick={() => !opt.disabled && onChange(opt.value)}
            className={`inline-flex ${heightCls} ${
              fullWidth ? 'flex-1' : 'shrink-0'
            } items-center justify-center gap-1.5 whitespace-nowrap font-semibold transition ${
              opt.disabled
                ? `rounded-full ${SEMANTIC_EXPIRED_CLS} cursor-not-allowed`
                : active
                  ? GLASS_ACTIVE_CLS
                  : GLASS_INACTIVE_CLS
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function GlassChips({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  size = 'md',
  clearLabel = null,
  className = '',
}) {
  const chipPad = size === 'sm' ? 'min-h-[34px] px-2.5 text-[11px]' : 'min-h-[40px] px-3.5 text-xs';
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
    >
      {options.map((opt) => {
        const active = String(value) === String(opt.value);
        return (
          <button
            key={String(opt.value)}
            type="button"
            disabled={disabled || opt.disabled}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex ${chipPad} items-center gap-1.5 whitespace-nowrap font-semibold transition backdrop-blur-md ${
              disabled || opt.disabled
                ? `rounded-full ${SEMANTIC_EXPIRED_CLS} cursor-not-allowed`
                : active
                  ? activeChipToneClass(opt.tone)
                  : 'rounded-full border border-stone-200/70 bg-stone-900/[0.04] text-stone-600 hover:bg-white/70 hover:text-stone-900'
            }`}
          >
            {opt.icon && <opt.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            {opt.label}
          </button>
        );
      })}
      {clearLabel && value ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('')}
          className={`inline-flex ${chipPad} items-center gap-1 whitespace-nowrap rounded-full border border-rose-500/25 bg-rose-500/12 font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20`}
        >
          <X className="h-3 w-3" aria-hidden="true" />
          {clearLabel}
        </button>
      ) : null}
    </div>
  );
}

export function GlassSelect({
  id,
  options,
  value,
  onChange,
  placeholder = 'Select an option',
  ariaLabel,
  disabled = false,
  className = '',
  triggerClassName = '',
}) {
  const autoId = useId();
  const listboxId = `${id || autoId}-listbox`;
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const selectedIndex = options.findIndex((o) => String(o.value) === String(value));
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
      return next;
    });
  };

  const handleSelect = (opt) => {
    onChange(opt.value);
    setOpen(false);
  };

  const handleKeyDown = (event) => {
    if (disabled) return;
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((idx) => (idx + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((idx) => (idx - 1 + options.length) % options.length);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const chosen = options[activeIndex];
      if (chosen) handleSelect(chosen);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-white/75 px-3.5 text-left text-sm font-medium text-stone-900 backdrop-blur-md transition hover:bg-white/95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 ${triggerClassName}`}
      >
        <span className={`truncate ${selected ? 'text-stone-900' : 'text-stone-400'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-stone-500 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          className="absolute left-0 right-0 z-40 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-stone-200/80 bg-white/90 p-1.5 shadow-lg backdrop-blur-xl"
        >
          {options.map((opt, idx) => {
            const isSelected = String(opt.value) === String(value);
            const isActive = idx === activeIndex;
            return (
              <li
                key={String(opt.value)}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelect(opt)}
                className={`flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm transition ${
                  isSelected || isActive
                    ? 'bg-emerald-500/12 font-semibold text-emerald-800'
                    : 'text-stone-700 hover:bg-emerald-500/10 hover:text-emerald-800'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function InfoModal({ label, title, subtitle = null, children, maxWidth = 'max-w-2xl' }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-stone-200/80 bg-white/75 px-3.5 text-xs font-semibold text-stone-700 backdrop-blur-md transition hover:bg-white hover:text-stone-900"
      >
        <Info className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        {label}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            className={`max-h-[88vh] w-full ${maxWidth} overflow-y-auto rounded-3xl border border-stone-200/80 bg-white/95 p-6 shadow-xl backdrop-blur-xl`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="pw-heading text-lg font-bold text-stone-900">{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-stone-600">{subtitle}</p>}
              </div>
              <button
                ref={closeRef}
                type="button"
                aria-label="Close modal"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-stone-200/70 bg-stone-900/[0.04] text-stone-600 transition hover:bg-white hover:text-stone-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-4">{children}</div>
          </div>
        </div>
      )}
    </>
  );
}
