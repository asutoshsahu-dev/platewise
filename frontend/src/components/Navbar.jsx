import { LogOut, UserCircle2, UtensilsCrossed } from 'lucide-react';
import { NotificationBell } from './NotificationBell';

export function Navbar({
  user,
  tabs,
  activeTab,
  onSelectTab,
  onOpenAccount,
  onLogout,
  notifications,
  onMarkNotifRead,
  onMarkAllNotifRead,
  onConfirmMeal,
}) {
  return (
    <header className="sticky top-0 z-30 h-16 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div
        className={`mx-auto flex h-full items-center justify-between gap-2 px-4 sm:px-6 ${
          user.role === 'manager' ? 'max-w-7xl' : 'max-w-5xl'
        }`}
      >
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="shrink-0 whitespace-nowrap">
            <span className="pw-heading block text-base font-bold tracking-tight text-stone-900">
              PlateWise
            </span>
            <span className="block text-[11px] font-medium uppercase tracking-wider text-stone-500">
              {user.role === 'manager' ? 'Kitchen Console' : 'Student Mess'}
            </span>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="hidden shrink-0 items-center gap-1 xl:flex">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1 rounded-full px-3 text-[13px] font-medium transition ${
                  active
                    ? 'border border-emerald-500/25 bg-emerald-500/15 text-emerald-800 shadow-xs backdrop-blur-sm'
                    : 'border border-transparent text-stone-600 hover:bg-stone-900/[0.04] hover:text-stone-900'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.label}
                {tab.badge > 0 && (
                  <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/15 px-1.5 text-[10px] font-bold tabular-nums text-amber-800">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <NotificationBell
            unreadCount={notifications?.unread_count ?? 0}
            items={notifications?.items ?? []}
            onMarkRead={onMarkNotifRead}
            onMarkAllRead={onMarkAllNotifRead}
            onNavigate={onSelectTab}
            onConfirmMeal={onConfirmMeal}
          />
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label="Account settings"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-stone-200/80 bg-white/75 px-2.5 text-left backdrop-blur-md transition hover:bg-white"
          >
            <UserCircle2 className="h-5 w-5 shrink-0 text-stone-600" aria-hidden="true" />
            <span className="hidden 2xl:block">
              <span className="block text-sm font-medium leading-tight text-stone-900">
                {user.name}
              </span>
              <span className="block text-xs text-stone-500">
                {user.hostel_block || (user.role === 'manager' ? 'Main Mess' : 'Resident')}
                {user.room_no ? ` · ${user.room_no}` : ''}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center rounded-full border border-rose-500/25 bg-rose-500/12 px-3 text-sm font-semibold text-rose-700 backdrop-blur-md transition hover:bg-rose-500/20"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="ml-1.5 hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
