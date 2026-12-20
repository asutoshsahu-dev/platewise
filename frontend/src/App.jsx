import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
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
import { api } from './api';
import { AccountModal } from './components/AccountModal';
import { MealQrModal } from './components/MealQrModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { useAuth } from './context/AuthContext';
import { useToast } from './context/ToastContext';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { CounterScanner } from './pages/CounterScanner';
import { DayScholarDashboard } from './pages/DayScholarDashboard';
import { LoginPage } from './pages/LoginPage';
import { ManagerPrepBoard } from './pages/ManagerPrepBoard';
import { ManagerUsersPage } from './pages/ManagerUsersPage';
import { MenuManagerPage } from './pages/MenuManagerPage';
import { PollsPage } from './pages/PollsPage';
import { SpecialRequestsPage } from './pages/SpecialRequestsPage';
import { StudentDashboard } from './pages/StudentDashboard';
import { StudentMyQrView } from './pages/StudentMyQrView';
import { WalletPage } from './pages/WalletPage';

export default function App() {
  const { user, token, isAuthenticated, updateUser, logout } = useAuth();
  const { showToast } = useToast();
  const [studentTab, setStudentTab] = useState('meals');
  const [dayScholarTab, setDayScholarTab] = useState('pass');
  const [managerTab, setManagerTab] = useState('prep');
  const [scannerMealId, setScannerMealId] = useState(null);
  const [qrModalMeal, setQrModalMeal] = useState(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [mealRefreshKey, setMealRefreshKey] = useState(0);
  const [mealBannerNotice, setMealBannerNotice] = useState(null);
  const [notifications, setNotifications] = useState({ unread_count: 0, items: [] });

  const loadNotifications = useCallback(async () => {
    if (!token) return;
    try {
      setNotifications(await api.getNotifications(token));
    } catch {
      // Keep UI functional even if notification polling momentarily fails.
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      setNotifications({ unread_count: 0, items: [] });
      return undefined;
    }
    loadNotifications();
    const timer = setInterval(loadNotifications, 30000);
    return () => clearInterval(timer);
  }, [token, loadNotifications]);

  const handleMarkNotifRead = useCallback(
    async (notifId) => {
      try {
        await api.markNotificationRead(token, notifId);
        await loadNotifications();
      } catch {
        // Ignore transient failure.
      }
    },
    [token, loadNotifications],
  );

  const handleMarkAllNotifRead = useCallback(async () => {
    try {
      await api.markAllNotificationsRead(token);
      await loadNotifications();
      showToast({ tone: 'stone', text: 'All notifications marked read.' });
    } catch {
      // Ignore transient failure.
    }
  }, [token, loadNotifications, showToast]);

  const handleOpenScanner = useCallback((mealId) => {
    setScannerMealId(mealId ?? null);
    setManagerTab('scanner');
  }, []);

  const handleConfirmMealFromBell = useCallback(
    async (mealId, nextStatus, notifId) => {
      try {
        const res = await api.setPreference(token, mealId, nextStatus);
        if (notifId) {
          await api.markNotificationRead(token, notifId).catch(() => {});
        }
        const notice = {
          tone: 'emerald',
          text:
            nextStatus === 'skipped' && res.delta_paise > 0
              ? `Meal skipped. +₹${(res.delta_paise / 100).toFixed(2)} credited.`
              : 'Confirmed — your plate is reserved.',
        };
        setMealBannerNotice(notice);
        showToast(notice);
        setMealRefreshKey((k) => k + 1);
        await loadNotifications();
        setStudentTab('meals');
      } catch (err) {
        const notice = {
          tone: 'rose',
          text: err.message || 'Could not update meal status.',
        };
        setMealBannerNotice(notice);
        showToast(notice);
        setStudentTab('meals');
      }
    },
    [token, loadNotifications, showToast],
  );

  if (!isAuthenticated || !user) {
    return (
      <div key="auth-view" className="animate-fade-in-up">
        <LoginPage />
      </div>
    );
  }

  const unreadMealCount = notifications.items.filter(
    (n) => !n.is_read && n.notif_type === 'meal_confirmation_nudge',
  ).length;
  const unreadPollCount = notifications.items.filter(
    (n) => !n.is_read && n.notif_type.startsWith('poll_'),
  ).length;
  const isManager = user.role === 'manager';
  const isDayScholar = user.role === 'day_scholar';
  const unreadRequestCount = notifications.items.filter(
    (n) =>
      !n.is_read &&
      (n.notif_type.startsWith('special_request_') ||
        (isManager && n.notif_type === 'wallet_topup_requested')),
  ).length;
  const unreadWalletCount = notifications.items.filter(
    (n) =>
      !n.is_read &&
      (n.notif_type === 'wallet_topup_approved' || n.notif_type === 'wallet_topup_rejected'),
  ).length;
  const unreadCanteenCount = notifications.items.filter(
    (n) => !n.is_read && n.notif_type.startsWith('canteen_'),
  ).length;
  const unreadComplaintCount = notifications.items.filter(
    (n) =>
      !n.is_read &&
      (n.notif_type.startsWith('complaint_') ||
        n.notif_type.startsWith('care_request_') ||
        n.notif_type === 'student_unwell_skip'),
  ).length;

  const tabs = isManager
    ? [
        { id: 'prep', label: 'Prep', icon: LayoutDashboard },
        { id: 'scanner', label: 'Scanner', icon: ScanLine },
        { id: 'polls', label: 'Polls', icon: Vote, badge: unreadPollCount },
        { id: 'requests', label: 'Requests', icon: ChefHat, badge: unreadRequestCount },
        { id: 'complaints', label: 'Complaints', icon: ShieldAlert, badge: unreadComplaintCount },
        { id: 'analytics', label: 'Analytics', icon: BarChart3 },
        { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
        { id: 'users', label: 'Users', icon: Users },
      ]
    : isDayScholar
      ? [
          { id: 'pass', label: 'Canteen Pass', icon: QrCode },
          { id: 'share', label: 'Share Pass', icon: Share2 },
          { id: 'transactions', label: 'Transactions', icon: History, badge: unreadCanteenCount },
        ]
      : [
          { id: 'meals', label: 'Meals', icon: CalendarDays, badge: unreadMealCount },
          { id: 'polls', label: 'Polls', icon: Vote, badge: unreadPollCount },
          { id: 'requests', label: 'Requests', icon: ChefHat, badge: unreadRequestCount },
          { id: 'complaints', label: 'Complaints', icon: ShieldAlert, badge: unreadComplaintCount },
          { id: 'qr', label: 'My QR', icon: QrCode },
          { id: 'wallet', label: 'Wallet', icon: Wallet, badge: unreadWalletCount },
        ];

  const activeTab = isManager ? managerTab : isDayScholar ? dayScholarTab : studentTab;
  const onSelectTab = isManager ? setManagerTab : isDayScholar ? setDayScholarTab : setStudentTab;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <Navbar
        user={user}
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onOpenAccount={() => setShowAccountModal(true)}
        onLogout={logout}
        notifications={notifications}
        onMarkNotifRead={handleMarkNotifRead}
        onMarkAllNotifRead={handleMarkAllNotifRead}
        onConfirmMeal={!isManager && !isDayScholar ? handleConfirmMealFromBell : undefined}
      />

      <main className="pb-20 xl:pb-0">
        <div key={`${user.role}-${activeTab}`} className="animate-fade-in-up">
          {isDayScholar ? (
            <DayScholarDashboard
              token={token}
              activeTab={dayScholarTab}
              onNotificationsChange={loadNotifications}
            />
          ) : !isManager ? (
            <>
              {studentTab === 'meals' && (
                <StudentDashboard
                  token={token}
                  onShowQr={setQrModalMeal}
                  onNotificationsChange={loadNotifications}
                  mealRefreshKey={mealRefreshKey}
                  externalNotice={mealBannerNotice}
                  onClearExternalNotice={() => setMealBannerNotice(null)}
                />
              )}
              {studentTab === 'polls' && (
                <PollsPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
              {studentTab === 'requests' && (
                <SpecialRequestsPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
              {studentTab === 'complaints' && (
                <ComplaintsPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
              {studentTab === 'qr' && <StudentMyQrView token={token} />}
              {studentTab === 'wallet' && (
                <WalletPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
            </>
          ) : (
            <>
              {managerTab === 'prep' && (
                <ManagerPrepBoard token={token} onOpenScanner={handleOpenScanner} />
              )}
              {managerTab === 'scanner' && (
                <CounterScanner token={token} initialMealId={scannerMealId} />
              )}
              {managerTab === 'polls' && (
                <PollsPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
              {managerTab === 'requests' && (
                <SpecialRequestsPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
              {managerTab === 'complaints' && (
                <ComplaintsPage
                  token={token}
                  user={user}
                  onNotificationsChange={loadNotifications}
                />
              )}
              {managerTab === 'analytics' && <AnalyticsPage token={token} />}
              {managerTab === 'menu' && <MenuManagerPage token={token} />}
              {managerTab === 'users' && <ManagerUsersPage token={token} />}
            </>
          )}
        </div>
      </main>

      <MobileBottomNav tabs={tabs} activeTab={activeTab} onSelectTab={onSelectTab} />
      {qrModalMeal && <MealQrModal meal={qrModalMeal} onClose={() => setQrModalMeal(null)} />}
      {showAccountModal && (
        <AccountModal
          token={token}
          user={user}
          onUserUpdated={updateUser}
          onClose={() => setShowAccountModal(false)}
        />
      )}
    </div>
  );
}
