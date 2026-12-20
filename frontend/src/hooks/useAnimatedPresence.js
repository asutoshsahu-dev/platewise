import { useEffect, useState } from 'react';

/**
 * Delays unmounting so popovers/dropdowns can play a crisp exit animation.
 */
export function useAnimatedPresence(isOpen, exitDurationMs = 150) {
  const [mounted, setMounted] = useState(isOpen);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      setExiting(false);
      return undefined;
    }
    if (!mounted) return undefined;
    setExiting(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setExiting(false);
    }, exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [isOpen, mounted, exitDurationMs]);

  return { mounted, phase: exiting ? 'exit' : 'enter' };
}
