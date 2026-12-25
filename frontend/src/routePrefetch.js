import { api } from './api';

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
  inventory: () => import('./pages/InventoryPage'),
  executive: () => import('./pages/ExecutiveDashboardPage'),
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

export function prefetchTab(tabId, role, token = null) {
  if (role === 'day_scholar' && (tabId === 'pass' || tabId === 'share' || tabId === 'transactions')) {
    runLoader('dayScholar');
    if (token) prefetchTabData(tabId, role, token);
    return;
  }
  runLoader(tabId);
  if (token) prefetchTabData(tabId, role, token);
}

export function prefetchTabData(tabId, role, token) {
  if (!token) return;
  const swallow = () => {};
  if (role === 'day_scholar') {
    api.getCanteenPass(token).catch(swallow);
    api.getWalletTopups(token).catch(swallow);
    return;
  }
  if (role === 'manager') {
    if (tabId === 'prep') {
      api.getManagerMeals(token, 'upcoming_7').catch(swallow);
      api.getTodayPrep(token).catch(swallow);
    } else if (tabId === 'polls') {
      api.getPolls(token, 'today').catch(swallow);
    } else if (tabId === 'requests') {
      api.getSpecialRequests(token).catch(swallow);
      api.getWalletTopups(token).catch(swallow);
    } else if (tabId === 'complaints') {
      api.getComplaints(token).catch(swallow);
      api.getComplaintContacts(token).catch(swallow);
    } else if (tabId === 'analytics') {
      api.getForecast(token, 7).catch(swallow);
      api.getAnalytics(token, { days: '30' }).catch(swallow);
    } else if (tabId === 'menu') {
      api.getManagerMeals(token, 'upcoming_7').catch(swallow);
    } else if (tabId === 'users') {
      api.getManagedUsers(token, 'all').catch(swallow);
    }
    return;
  }
  // Hostel student
  if (tabId === 'meals') {
    api.getUpcomingMeals(token).catch(swallow);
    api.getWallet(token).catch(swallow);
  } else if (tabId === 'weekly-menu') {
    api.getWeeklyMenu(token).catch(swallow);
  } else if (tabId === 'wallet') {
    api.getWallet(token).catch(swallow);
    api.getGuestPasses(token).catch(swallow);
    api.getWalletTopups(token).catch(swallow);
  } else if (tabId === 'polls') {
    api.getPolls(token, 'all').catch(swallow);
  } else if (tabId === 'requests') {
    api.getSpecialRequests(token).catch(swallow);
  } else if (tabId === 'complaints') {
    api.getComplaints(token).catch(swallow);
    api.getComplaintContacts(token).catch(swallow);
  }
}

const ROLE_CORE_PREFETCH = {
  manager: ['prep', 'complaints', 'requests', 'polls', 'menu', 'inventory', 'users'],
  dean: ['executive'],
  student: ['meals', 'weekly-menu', 'wallet', 'polls', 'requests', 'complaints', 'qr'],
  day_scholar: ['dayScholar'],
};

const ROLE_DEFERRED_PREFETCH = {
  manager: ['analytics', 'executive', 'scanner'],
  dean: [],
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
