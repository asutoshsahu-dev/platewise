import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Info, X } from 'lucide-react';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { ModalShell } from './ModalShell';

/**
 * Shared rounded-transparent ("glass") UI primitives with crisp motion & hover-only color states:
 * - GlassSegmented: tabs, sub-tabs, and segmented switches with a GPU sliding active pill
 * - GlassChips: 1-tap toggle chips (neutral monochrome at rest, semantic tone on hover)
 * - GlassSelect: animated custom dropdown with rotating chevron and hover-only emerald highlight
 * - InfoModal: compact neutral trigger + animated ModalShell dialog
 */

export const GLASS_CONTAINER_CLS =
  'rounded-full bg-stone-900/[0.045] backdrop-blur-md border border-stone-200/75 p-1';
export const GLASS_ACTIVE_CLS =
  'rounded-full bg-white text-stone-900 border border-stone-200/90 shadow-xs hover:border-emerald-500/30 hover:bg-emerald-500/12 hover:text-emerald-800';
export const GLASS_INACTIVE_CLS =
  'rounded-full border border-transparent text-stone-600 hover:bg-white/75 hover:text-stone-900';

// Hover-only semantic action buttons: calm monochrome glass at rest, color blooms on hover/focus-visible
const BASE_GLASS_BTN =
  'pw-press rounded-full border border-stone-200/80 bg-white/80 text-stone-700 backdrop-blur-md disabled:cursor-not-allowed disabled:opacity-50';

export const GLASS_NEUTRAL_BTN_CLS = `${BASE_GLASS_BTN} hover:border-stone-300 hover:bg-white hover:text-stone-900`;

export const SEMANTIC_GREEN_CLS =
  'border border-stone-200/80 bg-stone-900/[0.04] text-stone-700 backdrop-blur-sm';
export const SEMANTIC_GREEN_BTN_CLS = `${BASE_GLASS_BTN} hover:border-emerald-500/35 hover:bg-emerald-500/15 hover:text-emerald-800 focus-visible:border-emerald-500/35 focus-visible:bg-emerald-500/12 focus-visible:text-emerald-800`;
export const SEMANTIC_GREEN_SUBMIT_CLS =
  'pw-press rounded-full border border-stone-900 bg-stone-900 text-white hover:border-emerald-600 hover:bg-emerald-600 hover:text-white focus-visible:border-emerald-600 focus-visible:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-55';

export const SEMANTIC_AMBER_CLS =
  'border border-stone-200/80 bg-stone-900/[0.04] text-stone-700 backdrop-blur-sm';
export const SEMANTIC_AMBER_BTN_CLS = `${BASE_GLASS_BTN} hover:border-amber-500/35 hover:bg-amber-500/14 hover:text-amber-800 focus-visible:border-amber-500/35 focus-visible:bg-amber-500/12 focus-visible:text-amber-800`;

export const SEMANTIC_RED_CLS =
  'border border-stone-200/80 bg-stone-900/[0.04] text-stone-700 backdrop-blur-sm';
export const SEMANTIC_RED_BTN_CLS = `${BASE_GLASS_BTN} hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700 focus-visible:border-rose-500/35 focus-visible:bg-rose-500/12 focus-visible:text-rose-700`;
export const SEMANTIC_RED_SUBMIT_CLS =
  'pw-press rounded-full border border-stone-900 bg-stone-900 text-white hover:border-rose-600 hover:bg-rose-600 hover:text-white focus-visible:border-rose-600 focus-visible:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-55';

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
    return 'rounded-full border border-stone-900 bg-stone-900 text-white shadow-xs hover:border-amber-600 hover:bg-amber-600';
  }
  if (tone === 'rose') {
    return 'rounded-full border border-stone-900 bg-stone-900 text-white shadow-xs hover:border-rose-600 hover:bg-rose-600';
  }
  return 'rounded-full border border-stone-900 bg-stone-900 text-white shadow-xs hover:border-emerald-600 hover:bg-emerald-600';
}

function inactiveChipToneHoverClass(tone) {
  if (tone === 'amber') {
    return 'hover:border-amber-500/35 hover:bg-amber-500/12 hover:text-amber-800';
  }
  if (tone === 'rose') {
    return 'hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700';
  }
  return 'hover:border-emerald-500/35 hover:bg-emerald-500/12 hover:text-emerald-800';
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
  const heightCls =
    size === 'sm' ? 'min-h-[36px] px-3 text-xs' : 'min-h-[40px] px-3.5 text-xs sm:text-sm';
  const containerRef = useRef(null);
  const itemRefs = useRef(new Map());
  const [indicator, setIndicator] = useState({ x: 0, y: 0, w: 0, h: 0, visible: false, ready: false });
  const mountedRef = useRef(false);

  const measure = () => {
    const activeEl = itemRefs.current.get(String(value));
    const container = containerRef.current;
    if (!activeEl || !container) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const next = {
      x: activeEl.offsetLeft,
      y: activeEl.offsetTop,
      w: activeEl.offsetWidth,
      h: activeEl.offsetHeight,
      visible: true,
      ready: mountedRef.current,
    };
    setIndicator(next);
    if (!mountedRef.current) {
      requestAnimationFrame(() => {
        mountedRef.current = true;
      });
    }
  };

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.length, fullWidth, size, nowrap]);

  const activeOpt = options.find((o) => String(o.value) === String(value));
  const activeToneHover =
    activeOpt?.tone === 'rose'
      ? 'hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700'
      : activeOpt?.tone === 'amber'
        ? 'hover:border-amber-500/35 hover:bg-amber-500/12 hover:text-amber-800'
        : 'hover:border-emerald-500/30 hover:bg-emerald-500/12 hover:text-emerald-800';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex ${nowrap ? 'flex-nowrap' : 'flex-wrap'} items-center gap-1 ${GLASS_CONTAINER_CLS} ${
        fullWidth ? 'flex w-full' : ''
      } ${className}`}
    >
      {indicator.visible && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 top-0 rounded-full border border-stone-200/90 bg-white shadow-xs ${
            indicator.ready
              ? 'transition-[transform,width,height,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
              : ''
          }`}
          style={{
            transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
            width: `${indicator.w}px`,
            height: `${indicator.h}px`,
          }}
        />
      )}
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = String(value) === String(opt.value);
        const inactiveHover =
          opt.tone === 'rose'
            ? 'hover:bg-rose-500/10 hover:text-rose-700'
            : opt.tone === 'amber'
              ? 'hover:bg-amber-500/10 hover:text-amber-800'
              : 'hover:bg-emerald-500/10 hover:text-emerald-800';
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              if (el) itemRefs.current.set(String(opt.value), el);
              else itemRefs.current.delete(String(opt.value));
            }}
            type="button"
            role="tab"
            disabled={opt.disabled}
            aria-selected={active}
            onClick={() => !opt.disabled && onChange(opt.value)}
            className={`pw-press relative z-10 inline-flex ${heightCls} ${
              fullWidth ? 'flex-1' : 'shrink-0'
            } items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-transparent font-semibold ${
              opt.disabled
                ? `${SEMANTIC_EXPIRED_CLS} cursor-not-allowed`
                : active
                  ? `text-stone-900 ${activeToneHover}`
                  : `text-stone-600 ${inactiveHover}`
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
            className={`pw-press inline-flex ${chipPad} items-center gap-1.5 whitespace-nowrap font-semibold backdrop-blur-md ${
              disabled || opt.disabled
                ? `rounded-full ${SEMANTIC_EXPIRED_CLS} cursor-not-allowed`
                : active
                  ? activeChipToneClass(opt.tone)
                  : `rounded-full border border-stone-200/80 bg-white/75 text-stone-600 ${inactiveChipToneHoverClass(
                      opt.tone,
                    )}`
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
          className={`inline-flex ${chipPad} items-center gap-1 whitespace-nowrap font-semibold ${SEMANTIC_RED_BTN_CLS}`}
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
  const { mounted, phase } = useAnimatedPresence(open, 145);

  const selectedIndex = options.findIndex((o) => String(o.value) === String(value));
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return undefined;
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
      if (next) setActiveIndex(-1);
      return next;
    });
  };

  const handleSelect = (opt) => {
    onChange(opt.value);
    setOpen(false);
  };

  const handleKeyDown = (event) => {
    if (disabled) return;
    if (
      !open &&
      (event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Enter' ||
        event.key === ' ')
    ) {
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
        className={`pw-press group flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-left text-sm font-medium text-stone-900 backdrop-blur-md hover:border-emerald-500/35 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 ${triggerClassName}`}
      >
        <span className={`truncate ${selected ? 'text-stone-900' : 'text-stone-400'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-stone-500 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:text-emerald-700 ${
            open ? 'rotate-180 text-emerald-700' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {mounted && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          className={`absolute left-0 right-0 z-40 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-stone-200/85 bg-white/95 p-1.5 shadow-lg backdrop-blur-xl ${
            phase === 'exit' ? 'pw-popover-out' : 'pw-popover-in'
          }`}
        >
          {options.map((opt, idx) => {
            const isSelected = String(opt.value) === String(value);
            const isKeyboardActive = idx === activeIndex;
            return (
              <li
                key={String(opt.value)}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(-1)}
                onClick={() => handleSelect(opt)}
                className={`group/opt flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm transition-[background-color,color,transform] duration-150 active:scale-[0.985] ${
                  isKeyboardActive
                    ? 'bg-emerald-500/12 text-emerald-800'
                    : 'text-stone-700 hover:bg-emerald-500/12 hover:text-emerald-800'
                } ${isSelected ? 'font-semibold text-stone-900' : ''}`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check
                    className={`h-4 w-4 shrink-0 transition-colors duration-150 ${
                      isKeyboardActive
                        ? 'text-emerald-700'
                        : 'text-stone-700 group-hover/opt:text-emerald-700'
                    }`}
                    aria-hidden="true"
                  />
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

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`group inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
      >
        <Info
          className="h-3.5 w-3.5 text-stone-500 transition-colors duration-150 group-hover:text-emerald-600"
          aria-hidden="true"
        />
        {label}
      </button>

      {open && (
        <ModalShell
          onClose={() => setOpen(false)}
          ariaLabel={title}
          maxWidth={maxWidth}
          panelClassName="max-h-[88vh] overflow-y-auto rounded-3xl border border-stone-200/80 bg-white/95 p-6 shadow-xl backdrop-blur-xl"
        >
          {({ requestClose, closeBtnRef }) => (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="pw-heading text-lg font-bold text-stone-900">{title}</h2>
                  {subtitle && <p className="mt-0.5 text-xs text-stone-600">{subtitle}</p>}
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  aria-label="Close modal"
                  onClick={requestClose}
                  className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-4">{children}</div>
            </>
          )}
        </ModalShell>
      )}
    </>
  );
}
