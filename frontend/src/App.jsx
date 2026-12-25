import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Building2,
  CalendarDays,
  CalendarRange,
  ChefHat,
  History,
  LayoutDashboard,
  QrCode,
  ScanLine,
  Share2,
  ShieldAlert,
  Users,
  UtensilsCrossed,
  Vote,
  Wallet,
} from 'lucide-react';
import { api, isAbortError } from './api';
import { readCacheData, userCacheKey, writeCache } from './cache';
import { DesktopSidebar } from './components/DesktopSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { useAuth } from './context/AuthContext';
import { useToast } from './context/ToastContext';
import { DEFAULT_TAB, useAppRoute } from './hooks/useAppRoute';
import { prefetchTab, routeLoaders, scheduleRolePrefetch } from './routePrefetch';

const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal })),
);
const MealQrModal = lazy(() =>
  import('./components/MealQrModal').then((m) => ({ default: m.MealQrModal })),
);

const AnalyticsPage = lazy(() =>
  routeLoaders.analytics().then((m) => ({ default: m.AnalyticsPage })),
);
const ComplaintsPage = lazy(() =>
  routeLoaders.complaints().then((m) => ({ default: m.ComplaintsPage })),
);
const CounterScanner = lazy(() =>
  routeLoaders.scanner().then((m) => ({ default: m.CounterScanner })),
);
const DayScholarDashboard = lazy(() =>
  routeLoaders.dayScholar().then((m) => ({ default: m.DayScholarDashboard })),
);
const LoginPage = lazy(() => routeLoaders.login().then((m) => ({ default: m.LoginPage })));
const ManagerPrepBoard = lazy(() =>
  routeLoaders.prep().then((m) => ({ default: m.ManagerPrepBoard })),
);
const ExecutiveDashboardPage = lazy(() =>
  routeLoaders.executive().then((m) => ({ default: m.ExecutiveDashboardPage })),
);
const InventoryPage = lazy(() =>
  routeLoaders.inventory().then((m) => ({ default: m.InventoryPage })),
);
const ManagerUsersPage = lazy(() =>
  routeLoaders.users().then((m) => ({ default: m.ManagerUsersPage })),
);
const MenuManagerPage = lazy(() =>
  routeLoaders.menu().then((m) => ({ default: m.MenuManagerPage })),
);
const NotFoundPage = lazy(() =>
  routeLoaders.notFound().then((m) => ({ default: m.NotFoundPage })),
);
const PollsPage = lazy(() => routeLoaders.polls().then((m) => ({ default: m.PollsPage })));
const SetNewPasswordPage = lazy(() =>
  routeLoaders.setNewPassword().then((m) => ({ default: m.SetNewPasswordPage })),
);
const SpecialRequestsPage = lazy(() =>
  routeLoaders.requests().then((m) => ({ default: m.SpecialRequestsPage })),
);
const StudentDashboard = lazy(() =>
  routeLoaders.meals().then((m) => ({ default: m.StudentDashboard })),
);
const WeeklyMenuPage = lazy(() =>
  routeLoaders['weekly-menu']().then((m) => ({ default: m.WeeklyMenuPage })),
);
const StudentMyQrView = lazy(() =>
  routeLoaders.qr().then((m) => ({ default: m.StudentMyQrView })),
);
const WalletPage = lazy(() => routeLoaders.wallet().then((m) => ({ default: m.WalletPage })));

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      className="mx-auto max-w-5xl space-y-4 px-4 py-8 sm:px-6 lg:px-8"
    >
      <div className="h-8 w-44 animate-pulse rounded-xl bg-stone-200/80" />
      <div className="h-4 w-72 max-w-full animate-pulse rounded-lg bg-stone-200/60" />
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="h-36 animate-pulse rounded-2xl border border-stone-200/70 bg-white" />
        <div className="h-36 animate-pulse rounded-2xl border border-stone-200/70 bg-white" />
      </div>
    </div>
  );
}

export default function App() {
  const { user, token, isAuthenticated, sessionReady, updateUser, logout } = useAuth();
  const { showToast } = useToast();
  const handleBlockedRedirect = useCallback(() => {
    showToast({ tone: 'amber', text: 'Restricted page — redirected to your dashboard.' });
  }, [showToast]);
  const { tab: activeTab, section: activeSection, isNotFound, navigate, setSectionParam } =
    useAppRoute(isAuthenticated && user ? user.role : null, {
      sessionReady,
      onBlockedRedirect: handleBlockedRedirect,
    });
  const [qrModalMeal, setQrModalMeal] = useState(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [mealRefreshKey, setMealRefreshKey] = useState(0);
  const [notifications, setNotifications] = useState(
    () => (token && readCacheData(userCacheKey(token, 'notifications'))) || { unread_count: 0, items: [] },
  );
  const [liveBalancePaise, setLiveBalancePaise] = useState(null);
  const [canteenStatus, setCanteenStatus] = useState(null);

  // Prefetch role route chunks while /api/auth/me verifies or right after mount so tab switches are instant.
  useEffect(() => {
    if (!user?.role) return undefined;
    return scheduleRolePrefetch(user.role);
  }, [user?.role]);

  const handlePrefetchTab = useCallback(
    (tabId) => {
      if (user?.role) prefetchTab(tabId, user.role, token);
    },
    [user?.role, token],
  );

  const notifReqIdRef = useRef(0);
  const balanceReqIdRef = useRef(0);

  const loadNotifications = useCallback(async (signal, force = false) => {
    if (!token) return;
    const reqId = ++notifReqIdRef.current;
    try {
      const data = await api.getNotifications(token, { signal, force });
      if (reqId === notifReqIdRef.current && data) {
        writeCache(userCacheKey(token, 'notifications'), data);
        setNotifications(data);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      // Keep UI functional even if notification polling momentarily fails.
    }
  }, [token]);

  const loadSidebarBalance = useCallback(async (signal) => {
    if (!token || !user || user.role !== 'day_scholar') {
      setCanteenStatus(null);
      if (user?.role === 'manager') setLiveBalancePaise(null);
      return;
    }
    const reqId = ++balanceReqIdRef.current;
    try {
      const pass = await api.getCanteenPass(token, { signal });
      if (reqId === balanceReqIdRef.current && pass) {
        setLiveBalancePaise(pass.balance_paise);
        setCanteenStatus(pass.pass_status);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      // Non-critical sidebar balance prefetch.
    }
  }, [token, user]);

  useEffect(() => {
    if (!token) {
      setNotifications({ unread_count: 0, items: [] });
      setLiveBalancePaise(null);
      setCanteenStatus(null);
      return undefined;
    }
    const controller = new AbortController();
    loadNotifications(controller.signal);
    loadSidebarBalance(controller.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadNotifications(controller.signal, true);
      }
    }, 60000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [token, loadNotifications, loadSidebarBalance]);

  const handleLogout = useCallback(() => {
    setShowAccountModal(false);
    setQrModalMeal(null);
    window.history.replaceState(null, '', '/login');
    logout();
  }, [logout]);

  const handleMarkNotifRead = useCallback(
    async (notifId) => {
      const prevSnap = notifications;
      const nextItems = (prevSnap.items || []).map((n) =>
        n.id === notifId ? { ...n, is_read: true } : n,
      );
      const nextUnread = Math.max(
        0,
        Number(prevSnap.unread_count || 0) -
          ((prevSnap.items || []).some((n) => n.id === notifId && !n.is_read) ? 1 : 0),
      );
      const optimistic = { ...prevSnap, items: nextItems, unread_count: nextUnread };
      writeCache(userCacheKey(token, 'notifications'), optimistic);
      setNotifications(optimistic);
      try {
        await api.markNotificationRead(token, notifId);
      } catch {
        writeCache(userCacheKey(token, 'notifications'), prevSnap);
        setNotifications(prevSnap);
        showToast({ tone: 'rose', text: 'Could not mark notification read.' });
      }
    },
    [token, notifications, showToast],
  );

  const handleMarkAllNotifRead = useCallback(async () => {
    const prevSnap = notifications;
    const optimistic = {
      ...prevSnap,
      unread_count: 0,
      items: (prevSnap.items || []).map((n) => ({ ...n, is_read: true })),
    };
    writeCache(userCacheKey(token, 'notifications'), optimistic);
    setNotifications(optimistic);
    try {
      await api.markAllNotificationsRead(token);
      showToast({ tone: 'stone', text: 'All notifications marked read.' });
    } catch {
      writeCache(userCacheKey(token, 'notifications'), prevSnap);
      setNotifications(prevSnap);
      showToast({ tone: 'rose', text: 'Could not mark all notifications read.' });
    }
  }, [token, notifications, showToast]);

  const handleClearAllNotif = useCallback(async () => {
    const prevSnap = notifications;
    const cleared = { unread_count: 0, items: [] };
    writeCache(userCacheKey(token, 'notifications'), cleared);
    setNotifications(cleared);
    try {
      await api.clearAllNotifications(token);
      showToast({ tone: 'stone', text: 'Notifications cleared.' });
    } catch {
      writeCache(userCacheKey(token, 'notifications'), prevSnap);
      setNotifications(prevSnap);
      showToast({ tone: 'rose', text: 'Could not clear notifications.' });
    }
  }, [token, notifications, showToast]);

  const handleConfirmMealFromBell = useCallback(
    async (mealId, nextStatus, notifId) => {
      try {
        const res = await api.setPreference(token, mealId, nextStatus);
        if (notifId) {
          await api.markNotificationRead(token, notifId).catch(() => {});
        }
        setLiveBalancePaise(res.balance_paise);
        showToast({
          tone: 'emerald',
          text:
            nextStatus === 'skipped' && res.delta_paise > 0
              ? `Meal skipped. +₹${(res.delta_paise / 100).toFixed(2)} credited.`
              : 'Confirmed — your plate is reserved.',
        });
        setMealRefreshKey((k) => k + 1);
        await loadNotifications();
        navigate('meals');
      } catch (err) {
        showToast({
          tone: 'rose',
          text: err.message || 'Could not update meal status.',
        });
        navigate('meals');
      }
    },
    [token, loadNotifications, showToast, navigate],
  );

  const isManager = user?.role === 'manager';
  const isDean = user?.role === 'dean';
  const isDayScholar = user?.role === 'day_scholar';

  const navConfig = useMemo(() => {
    const items = notifications.items || [];
    const unreadMealCount = items.filter(
      (n) => !n.is_read && n.notif_type === 'meal_confirmation_nudge',
    ).length;
    const unreadPrepCount = items.filter(
      (n) => !n.is_read && n.notif_type === 'surplus_alert_sent',
    ).length;
    const unreadTransferCount = items.filter(
      (n) =>
        !n.is_read &&
        (n.notif_type === 'meal_transfer_received' || n.notif_type === 'meal_transfer_cancelled'),
    ).length;
    const unreadPollCount = items.filter(
      (n) => !n.is_read && n.notif_type.startsWith('poll_'),
    ).length;
    const unreadRequestCount = items.filter(
      (n) =>
        !n.is_read &&
        (n.notif_type.startsWith('special_request_') ||
          (isManager && n.notif_type === 'wallet_topup_requested')),
    ).length;
    const unreadWalletCount = items.filter(
      (n) =>
        !n.is_read &&
        (n.notif_type === 'wallet_topup_approved' || n.notif_type === 'wallet_topup_rejected'),
    ).length;
    const unreadCanteenCount = items.filter(
      (n) => !n.is_read && n.notif_type.startsWith('canteen_'),
    ).length;
    const unreadComplaintCount = items.filter(
      (n) =>
        !n.is_read &&
        (n.notif_type.startsWith('complaint_') ||
          n.notif_type.startsWith('care_request_') ||
          n.notif_type === 'student_unwell_skip'),
    ).length;

    if (isDean) {
      const executive = {
        id: 'executive',
        label: 'Executive',
        navLabel: 'Executive View',
        shortLabel: 'Overview',
        title: 'Executive Dashboard',
        subtitle: 'Read-only institutional summary for Dean & Principal',
        icon: Building2,
      };
      return {
        all: [executive],
        groups: [{ label: 'Institutional', items: [executive] }],
        mobilePrimary: [executive],
        mobileOverflow: [],
      };
    }

    if (isManager) {
      const prep = {
        id: 'prep',
        label: 'Prep',
        navLabel: 'Prep Board',
        shortLabel: 'Prep',
        title: 'Kitchen Prep Board',
        subtitle: 'Live headcounts, student confirmations, and surplus rescue',
        icon: LayoutDashboard,
        badge: unreadPrepCount,
      };
      const scanner = {
        id: 'scanner',
        label: 'Scanner',
        navLabel: 'QR Scanner',
        shortLabel: 'Scan',
        title: 'Counter QR Scanner',
        subtitle: 'Verify hostel meal QRs, guest passes, and canteen passes',
        icon: ScanLine,
      };
      const polls = {
        id: 'polls',
        label: 'Polls',
        navLabel: 'Dish Polls',
        shortLabel: 'Polls',
        title: 'Dish Choice Polls',
        subtitle: "Manage tomorrow's menu voting and tie-breaks",
        icon: Vote,
        badge: unreadPollCount,
      };
      const requests = {
        id: 'requests',
        label: 'Requests',
        navLabel: 'Requests & Top-Ups',
        shortLabel: 'Requests',
        title: 'Special Requests & Top-Ups',
        subtitle: 'Approve custom dishes and verify student wallet top-ups',
        icon: ChefHat,
        badge: unreadRequestCount,
      };
      const complaints = {
        id: 'complaints',
        label: 'Complaints',
        navLabel: 'Complaints & Care',
        shortLabel: 'Issues',
        title: 'Complaints & Student Care',
        subtitle: '7-day SLA tracking, care referrals, and escalation contacts',
        icon: ShieldAlert,
        badge: unreadComplaintCount,
      };
      const analytics = {
        id: 'analytics',
        label: 'Analytics',
        navLabel: 'Analytics',
        shortLabel: 'Stats',
        title: 'Forecast & Waste Analytics',
        subtitle: 'Demand forecast, no-show buffers, and waste logs',
        icon: BarChart3,
      };
      const menu = {
        id: 'menu',
        label: 'Menu',
        navLabel: 'Menu Schedule',
        shortLabel: 'Menu',
        title: 'Menu Manager',
        subtitle: 'Publish and update 7-day menus, cutoffs, and tags',
        icon: UtensilsCrossed,
      };
      const executive = {
        id: 'executive',
        label: 'Executive',
        navLabel: 'Executive View',
        shortLabel: 'Dean View',
        title: 'Executive Dashboard',
        subtitle: 'Non-PII institutional overview, calculator, and walkthrough',
        icon: Building2,
      };
      const inventory = {
        id: 'inventory',
        label: 'Inventory',
        navLabel: 'Inventory & Safety',
        shortLabel: 'Stock',
        title: 'Inventory & Food Safety',
        subtitle: 'Stock ledger, smart procurement estimates, hygiene & allergens',
        icon: Boxes,
      };
      const users = {
        id: 'users',
        label: 'Users',
        navLabel: 'Accounts',
        shortLabel: 'Users',
        title: 'Accounts & Provisioning',
        subtitle: 'Create role-locked Hostel Student and Day Scholar accounts',
        icon: Users,
      };
      return {
        all: [prep, scanner, polls, requests, complaints, analytics, executive, inventory, menu, users],
        groups: [
          { label: 'Daily Operations', items: [prep, scanner, inventory] },
          { label: 'Voice & Accountability', items: [polls, requests, complaints] },
          { label: 'Management', items: [analytics, executive, menu, users] },
        ],
        mobilePrimary: [prep, scanner, polls, complaints],
        mobileOverflow: [requests, analytics, executive, inventory, menu, users],
      };
    }

    if (isDayScholar) {
      const pass = {
        id: 'pass',
        label: 'Canteen Pass',
        navLabel: 'Canteen QR Pass',
        shortLabel: 'My Pass',
        title: 'Canteen QR Pass',
        subtitle: 'Scan at the canteen counter and manage your balance',
        icon: QrCode,
      };
      const share = {
        id: 'share',
        label: 'Share Pass',
        navLabel: 'Share Pass',
        shortLabel: 'Share',
        title: 'Share Canteen Pass',
        subtitle: 'Create revocable, spending-capped passes for friends',
        icon: Share2,
      };
      const transactions = {
        id: 'transactions',
        label: 'Transactions',
        navLabel: 'Transactions',
        shortLabel: 'History',
        title: 'Canteen Transactions',
        subtitle: 'Append-only ledger of top-ups and scans',
        icon: History,
        badge: unreadCanteenCount,
      };
      return {
        all: [pass, share, transactions],
        groups: [{ label: 'Canteen', items: [pass, share, transactions] }],
        mobilePrimary: [pass, share, transactions],
        mobileOverflow: [],
      };
    }

    const meals = {
      id: 'meals',
      label: 'Meals',
      navLabel: 'My Meals',
      shortLabel: 'My Meals',
      title: 'My Meals',
      subtitle: 'Meals default to Eating. Flip to Skip before cutoff to earn credit.',
      icon: CalendarDays,
      badge: unreadMealCount,
    };
    const weeklyMenu = {
      id: 'weekly-menu',
      label: 'Weekly Menu',
      navLabel: 'Weekly Menu',
      shortLabel: 'Routine',
      title: 'Weekly Menu',
      subtitle: 'Full Monday–Sunday routine and seasonal presets',
      icon: CalendarRange,
    };
    const qr = {
      id: 'qr',
      label: 'My QR',
      navLabel: 'My Meal QR',
      shortLabel: 'My QR',
      title: 'My Meal QR',
      subtitle: 'Show at the counter or use a transferred pass',
      icon: QrCode,
      badge: unreadTransferCount,
    };
    const wallet = {
      id: 'wallet',
      label: 'Wallet',
      navLabel: 'Wallet & Passes',
      shortLabel: 'Wallet',
      title: 'Wallet & Guest Passes',
      subtitle: 'Credits ledger, top-up requests, and guest QR passes',
      icon: Wallet,
      badge: unreadWalletCount,
    };
    const polls = {
      id: 'polls',
      label: 'Polls',
      navLabel: 'Dish Polls',
      shortLabel: 'Polls',
      title: 'Dish Choice Polls',
      subtitle: "Vote on tomorrow's menu between 6:00 PM and 10:00 PM IST",
      icon: Vote,
      badge: unreadPollCount,
    };
    const requests = {
      id: 'requests',
      label: 'Requests',
      navLabel: 'Special Requests',
      shortLabel: 'Requests',
      title: 'Special Meal Requests',
      subtitle: 'Request custom dishes with auto-refund if unserved',
      icon: ChefHat,
      badge: unreadRequestCount,
    };
    const complaints = {
      id: 'complaints',
      label: 'Complaints',
      navLabel: 'Complaints & Care',
      shortLabel: 'Support',
      title: 'Complaints & Support',
      subtitle: 'Report issues, request sick-care, and reach wardens',
      icon: ShieldAlert,
      badge: unreadComplaintCount,
    };
    return {
      all: [meals, weeklyMenu, polls, requests, complaints, qr, wallet],
      groups: [
        { label: 'Daily Mess', items: [meals, weeklyMenu, wallet] },
        { label: 'Community & Care', items: [polls, requests, complaints] },
      ],
      mobilePrimary: [meals, polls, qr, wallet],
      mobileOverflow: [weeklyMenu, requests, complaints],
    };
  }, [notifications.items, isManager, isDean, isDayScholar]);

  if (!sessionReady) {
    return (
      <div
        role="status"
        aria-label="Verifying session"
        className="flex min-h-screen items-center justify-center bg-stone-50"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-11 w-11 animate-pulse rounded-2xl bg-emerald-600/90 shadow-xs" />
          <p className="text-xs font-medium text-stone-500">Checking your access...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div key="auth-view" className="animate-fade-in-up">
        <Suspense fallback={<RouteLoadingFallback />}>
          <LoginPage />
        </Suspense>
      </div>
    );
  }

  if (user.must_change_password) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <SetNewPasswordPage
          token={token}
          user={user}
          onPasswordUpdated={(freshUser) => updateUser(freshUser)}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  const activeMeta = isNotFound
    ? { id: 'not-found', label: 'Not Found', navLabel: 'Not Found', shortLabel: '404', title: 'Page Not Found' }
    : navConfig.all.find((t) => t.id === activeTab) || navConfig.all[0];

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <DesktopSidebar
        user={user}
        navGroups={navConfig.groups}
        activeTab={activeTab}
        onSelectTab={(tabId) => navigate(tabId)}
        onPrefetchTab={handlePrefetchTab}
        onOpenAccount={() => setShowAccountModal(true)}
        onLogout={handleLogout}
        balancePaise={liveBalancePaise}
        balanceLabel={isDayScholar ? 'Canteen Balance' : 'Credit Balance'}
        balanceTargetTab={isDayScholar ? 'pass' : 'wallet'}
        canteenStatus={canteenStatus}
      />

      <div className="flex min-h-screen flex-col lg:pl-64">
        <Navbar
          user={user}
          activeMeta={activeMeta}
          onNavigate={(tabId, opts) => navigate(tabId, opts)}
          onPrefetchTab={handlePrefetchTab}
          onOpenAccount={() => setShowAccountModal(true)}
          notifications={notifications}
          onMarkNotifRead={handleMarkNotifRead}
          onMarkAllNotifRead={handleMarkAllNotifRead}
          onClearAllNotif={handleClearAllNotif}
          onConfirmMeal={!isManager && !isDean && !isDayScholar ? handleConfirmMealFromBell : undefined}
          balancePaise={liveBalancePaise}
        />

        <main className="flex-1 pb-24 lg:pb-10">
          <ErrorBoundary key={`${user.role}-${isNotFound ? '404' : activeTab}`}>
            <Suspense fallback={<RouteLoadingFallback />}>
              <div key={`${user.role}-${isNotFound ? '404' : activeTab}`} className="animate-fade-in-up">
              {isNotFound ? (
                <NotFoundPage
                  dashboardLabel={
                    isDean
                      ? 'Back to Executive View'
                      : isManager
                        ? 'Back to Prep Board'
                        : isDayScholar
                          ? 'Back to Canteen Pass'
                          : 'Back to Meals'
                  }
                  onGoHome={() => navigate(DEFAULT_TAB[user.role] || 'meals', { replace: true })}
                />
              ) : isDean ? (
                <ExecutiveDashboardPage token={token} user={user} />
              ) : isDayScholar ? (
                <DayScholarDashboard
                  token={token}
                  activeTab={activeTab}
                  onSelectTab={(tabId) => navigate(tabId)}
                  onNotificationsChange={loadNotifications}
                  onBalanceChange={(bal, status) => {
                    setLiveBalancePaise(bal);
                    if (status) setCanteenStatus(status);
                  }}
                />
              ) : !isManager ? (
                <>
                  {activeTab === 'meals' && (
                    <StudentDashboard
                      token={token}
                      onShowQr={setQrModalMeal}
                      onBalanceChange={setLiveBalancePaise}
                      onNavigateWallet={() => navigate('wallet')}
                      onNavigatePolls={() => navigate('polls')}
                      onNavigateRequests={() => navigate('requests')}
                      onNotificationsChange={loadNotifications}
                      mealRefreshKey={mealRefreshKey}
                    />
                  )}
                  {activeTab === 'weekly-menu' && (
                    <WeeklyMenuPage
                      token={token}
                      onNavigatePolls={() => navigate('polls')}
                    />
                  )}
                  {activeTab === 'polls' && (
                    <PollsPage
                      token={token}
                      user={user}
                      onNavigateMeals={() => navigate('meals')}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                  {activeTab === 'requests' && (
                    <SpecialRequestsPage
                      token={token}
                      user={user}
                      sectionParam={activeSection}
                      onSectionChange={setSectionParam}
                      onBalanceChange={setLiveBalancePaise}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                  {activeTab === 'complaints' && (
                    <ComplaintsPage
                      token={token}
                      user={user}
                      sectionParam={activeSection}
                      onSectionChange={setSectionParam}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                  {activeTab === 'qr' && <StudentMyQrView token={token} user={user} />}
                  {activeTab === 'wallet' && (
                    <WalletPage
                      token={token}
                      user={user}
                      onBalanceChange={setLiveBalancePaise}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                </>
              ) : (
                <>
                  {activeTab === 'prep' && <ManagerPrepBoard token={token} user={user} />}
                  {activeTab === 'scanner' && <CounterScanner token={token} />}
                  {activeTab === 'polls' && (
                    <PollsPage
                      token={token}
                      user={user}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                  {activeTab === 'requests' && (
                    <SpecialRequestsPage
                      token={token}
                      user={user}
                      sectionParam={activeSection}
                      onSectionChange={setSectionParam}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                  {activeTab === 'complaints' && (
                    <ComplaintsPage
                      token={token}
                      user={user}
                      sectionParam={activeSection}
                      onSectionChange={setSectionParam}
                      onNotificationsChange={loadNotifications}
                    />
                  )}
                  {activeTab === 'analytics' && (
                    <AnalyticsPage token={token} onNavigatePolls={() => navigate('polls')} />
                  )}
                  {activeTab === 'executive' && (
                    <ExecutiveDashboardPage
                      token={token}
                      user={user}
                      onNavigateTab={(tabId) => navigate(tabId)}
                    />
                  )}
                  {activeTab === 'inventory' && <InventoryPage token={token} user={user} />}
                  {activeTab === 'menu' && <MenuManagerPage token={token} />}
                  {activeTab === 'users' && <ManagerUsersPage token={token} />}
                </>
              )}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <MobileBottomNav
        primaryTabs={navConfig.mobilePrimary}
        overflowTabs={navConfig.mobileOverflow}
        activeTab={activeTab}
        onSelectTab={(tabId) => navigate(tabId)}
        onPrefetchTab={handlePrefetchTab}
        onOpenAccount={() => setShowAccountModal(true)}
        onLogout={handleLogout}
        user={user}
      />

      {qrModalMeal && (
        <Suspense fallback={null}>
          <MealQrModal meal={qrModalMeal} user={user} onClose={() => setQrModalMeal(null)} />
        </Suspense>
      )}
      {showAccountModal && (
        <Suspense fallback={null}>
          <AccountModal
            token={token}
            user={user}
            onUserUpdated={updateUser}
            onLogout={handleLogout}
            onClose={() => setShowAccountModal(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
