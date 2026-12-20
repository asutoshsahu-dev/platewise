import { useCallback, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  QrCode,
  ScanLine,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { MealQrModal } from './components/MealQrModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { useAuth } from './context/AuthContext';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { CounterScanner } from './pages/CounterScanner';
import { LoginPage } from './pages/LoginPage';
import { ManagerPrepBoard } from './pages/ManagerPrepBoard';
import { MenuManagerPage } from './pages/MenuManagerPage';
import { StudentDashboard } from './pages/StudentDashboard';
import { StudentMyQrView } from './pages/StudentMyQrView';
import { WalletPage } from './pages/WalletPage';

const STUDENT_TABS = [
  { id: 'meals', label: 'My Meals', icon: CalendarDays },
  { id: 'qr', label: 'My QR', icon: QrCode },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
];

const MANAGER_TABS = [
  { id: 'prep', label: 'Prep Board', icon: LayoutDashboard },
  { id: 'scanner', label: 'QR Scanner', icon: ScanLine },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
];

export default function App() {
  const { user, token, isAuthenticated, logout } = useAuth();
  const [studentTab, setStudentTab] = useState('meals');
  const [managerTab, setManagerTab] = useState('prep');
  const [scannerMealId, setScannerMealId] = useState(null);
  const [qrModalMeal, setQrModalMeal] = useState(null);

  const handleOpenScanner = useCallback((mealId) => {
    setScannerMealId(mealId ?? null);
    setManagerTab('scanner');
  }, []);

  if (!isAuthenticated || !user) {
    return <LoginPage />;
  }

  const isManager = user.role === 'manager';
  const tabs = isManager ? MANAGER_TABS : STUDENT_TABS;
  const activeTab = isManager ? managerTab : studentTab;
  const onSelectTab = isManager ? setManagerTab : setStudentTab;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <Navbar
        user={user}
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onLogout={logout}
      />

      <main className="pb-16 md:pb-0">
        {!isManager ? (
          <>
            {studentTab === 'meals' && (
              <StudentDashboard token={token} onShowQr={setQrModalMeal} />
            )}
            {studentTab === 'qr' && <StudentMyQrView token={token} />}
            {studentTab === 'wallet' && <WalletPage token={token} />}
          </>
        ) : (
          <>
            {managerTab === 'prep' && (
              <ManagerPrepBoard token={token} onOpenScanner={handleOpenScanner} />
            )}
            {managerTab === 'scanner' && (
              <CounterScanner token={token} initialMealId={scannerMealId} />
            )}
            {managerTab === 'analytics' && <AnalyticsPage token={token} />}
            {managerTab === 'menu' && <MenuManagerPage token={token} />}
          </>
        )}
      </main>

      <MobileBottomNav tabs={tabs} activeTab={activeTab} onSelectTab={onSelectTab} />
      {qrModalMeal && <MealQrModal meal={qrModalMeal} onClose={() => setQrModalMeal(null)} />}
    </div>
  );
}
