import { useEffect, useRef, useState } from 'react';

/**
 * Emits a short directional flash state ('up' | 'down' | null) whenever a numeric value changes
 * after its initial non-null observation (e.g. wallet balance credit/debit or live plate counts).
 */
export function useValueChangeFlash(value, durationMs = 740) {
  const prevRef = useRef(undefined);
  const [flash, setFlash] = useState({ direction: null, key: 0 });

  useEffect(() => {
    if (value == null || Number.isNaN(Number(value))) return undefined;
    const numeric = Number(value);
    if (prevRef.current === undefined) {
      prevRef.current = numeric;
      return undefined;
    }
    if (numeric === prevRef.current) return undefined;
    const direction = numeric > prevRef.current ? 'up' : 'down';
    prevRef.current = numeric;
    setFlash((prev) => ({ direction, key: prev.key + 1 }));
    const timer = window.setTimeout(() => {
      setFlash((prev) => ({ ...prev, direction: null }));
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [value, durationMs]);

  return flash;
}
