/**
 * Shared dynamic import loaders so React.lazy() and hover/idle prefetching reuse
 * the exact same chunk promise and eliminate blank RouteLoadingFallback flashes.
 */

const started = new Set();

export const routeLoaders = {
  analytics: () => import('./pages/AnalyticsPage'),
  complaints: () => import('./pages/ComplaintsPage'),
  scanner: () => import('./pages/CounterScanner'),
  dayScholar: () => import('./pages/DayScholarDashboard'),
  login: () => import('./pages/LoginPage'),
  prep: () => import('./pages/ManagerPrepBoard'),
  users: () => import('./pages/ManagerUsersPage'),
  menu: () => import('./pages/MenuManagerPage'),
  notFound: () => import('./pages/NotFoundPage'),
  polls: () => import('./pages/PollsPage'),
  setNewPassword: () => import('./pages/SetNewPasswordPage'),
  requests: () => import('./pages/SpecialRequestsPage'),
  meals: () => import('./pages/StudentDashboard'),
  'weekly-menu': () => import('./pages/WeeklyMenuPage'),
  qr: () => import('./pages/StudentMyQrView'),
  wallet: () => import('./pages/WalletPage'),
};

function runLoader(key) {
  if (!key || started.has(key) || !routeLoaders[key]) return;
  started.add(key);
  routeLoaders[key]().catch(() => {
    started.delete(key);
  });
}

export function prefetchTab(tabId, role) {
  if (role === 'day_scholar' && (tabId === 'pass' || tabId === 'share' || tabId === 'transactions')) {
    runLoader('dayScholar');
    return;
  }
  runLoader(tabId);
}

const ROLE_CORE_PREFETCH = {
  manager: ['prep', 'complaints', 'requests', 'polls', 'menu', 'users'],
  student: ['meals', 'weekly-menu', 'wallet', 'polls', 'requests', 'complaints', 'qr'],
  day_scholar: ['dayScholar'],
};

const ROLE_DEFERRED_PREFETCH = {
  manager: ['analytics', 'scanner'],
  student: [],
  day_scholar: [],
};

export function scheduleRolePrefetch(role) {
  const core = ROLE_CORE_PREFETCH[role] || [];
  const deferred = ROLE_DEFERRED_PREFETCH[role] || [];
  if (!core.length && !deferred.length) return () => {};

  const timers = [];
  const runIdle = (fn, delayMs) => {
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(fn, { timeout: delayMs + 1000 });
      timers.push(() => window.cancelIdleCallback?.(id));
    } else {
      const id = window.setTimeout(fn, delayMs);
      timers.push(() => window.clearTimeout(id));
    }
  };

  runIdle(() => {
    core.forEach((key) => runLoader(key));
  }, 300);

  if (deferred.length) {
    const id = window.setTimeout(() => {
      runIdle(() => {
        deferred.forEach((key) => runLoader(key));
      }, 600);
    }, 2200);
    timers.push(() => window.clearTimeout(id));
  }

  return () => {
    timers.forEach((cancel) => cancel());
  };
}
