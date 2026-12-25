export const DEAN_DASHBOARD_PREFS_EVENT = 'platewise:dean-prefs-updated';

export const ALLOWED_DEAN_DEFAULT_RANGES = ['daily', 'weekly', 'monthly'];
export const ALLOWED_DEAN_VIEWS = ['overview', 'calculator', 'comparison', 'audit'];

export const DEFAULT_DEAN_DASHBOARD_PREFS = {
  defaultRange: 'monthly',
  rememberView: true,
  lastView: 'overview',
};

function storageKey(userId) {
  return `platewise_dean_dashboard_prefs_v1:${userId || 'anon'}`;
}

export function normalizeDeanDashboardPrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    defaultRange: ALLOWED_DEAN_DEFAULT_RANGES.includes(src.defaultRange)
      ? src.defaultRange
      : DEFAULT_DEAN_DASHBOARD_PREFS.defaultRange,
    rememberView:
      typeof src.rememberView === 'boolean'
        ? src.rememberView
        : DEFAULT_DEAN_DASHBOARD_PREFS.rememberView,
    lastView: ALLOWED_DEAN_VIEWS.includes(src.lastView)
      ? src.lastView
      : DEFAULT_DEAN_DASHBOARD_PREFS.lastView,
  };
}

export function loadDeanDashboardPrefs(userId) {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return { ...DEFAULT_DEAN_DASHBOARD_PREFS };
    return normalizeDeanDashboardPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DEAN_DASHBOARD_PREFS };
  }
}

export function saveDeanDashboardPrefs(userId, partial, { broadcast = true } = {}) {
  const merged = normalizeDeanDashboardPrefs({
    ...loadDeanDashboardPrefs(userId),
    ...(partial && typeof partial === 'object' ? partial : {}),
  });
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(merged));
  } catch {
    // Ignore storage quota/privacy-mode errors; caller receives normalized prefs.
  }
  if (broadcast && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(DEAN_DASHBOARD_PREFS_EVENT, {
        detail: { userId, prefs: merged },
      }),
    );
  }
  return merged;
}

export function resetDeanDashboardPrefs(userId) {
  const defaults = { ...DEFAULT_DEAN_DASHBOARD_PREFS };
  try {
    localStorage.removeItem(storageKey(userId));
  } catch {
    // Ignore storage access errors.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(DEAN_DASHBOARD_PREFS_EVENT, {
        detail: { userId, prefs: defaults, isReset: true },
      }),
    );
  }
  return defaults;
}
