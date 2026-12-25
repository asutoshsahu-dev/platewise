import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const EXIT_MS = 160;

/**
 * Shared accessible modal wrapper with smooth GPU backdrop fade + panel slide/scale on open & close.
 * Pass children as a render function `({ requestClose, closeBtnRef }) => ...` so internal
 * close/cancel buttons trigger the exit animation before unmounting.
 */
export function ModalShell({
  onClose,
  ariaLabel,
  ariaLabelledBy,
  maxWidth = 'max-w-md',
  backdropClassName = 'bg-stone-950/55',
  panelClassName = 'max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl',
  children,
}) {
  const [closing, setClosing] = useState(false);
  const closeBtnRef = useRef(null);
  const panelRef = useRef(null);
  const closingRef = useRef(false);
  const timerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timerRef.current = window.setTimeout(() => {
      onCloseRef.current?.();
    }, EXIT_MS);
  }, []);

  useEffect(() => {
    const previouslyFocused =
      typeof document !== 'undefined' ? document.activeElement : null;
    closeBtnRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        requestClose();
        return;
      }
      if (event.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [requestClose]);

  const dialog = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-xs ${backdropClassName} ${
        closing ? 'pw-modal-backdrop-out' : 'pw-modal-backdrop-in'
      }`}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        className={`w-full ${maxWidth} ${panelClassName} ${
          closing ? 'pw-modal-panel-out' : 'pw-modal-panel-in'
        }`}
      >
        {typeof children === 'function' ? children({ requestClose, closeBtnRef }) : children}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}
