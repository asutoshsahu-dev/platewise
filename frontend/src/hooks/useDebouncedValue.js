import { useEffect, useState } from 'react';

/**
 * Returns a debounced copy of `value` after `delayMs` of inactivity.
 * Keeps text inputs responsive while preventing repeated filtering/requests per keystroke.
 */
export function useDebouncedValue(value, delayMs = 200) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
