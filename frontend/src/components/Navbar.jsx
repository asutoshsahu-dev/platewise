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
                className={`relative inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center gap-1 rounded-xl px-2.5 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.label}
                {tab.badge > 0 && (
                  <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold tabular-nums text-white">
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
          />
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label="Account settings"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-stone-200 bg-white px-2 text-left transition-colors hover:border-stone-300 hover:bg-stone-50"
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
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap items-center justify-center rounded-xl border border-stone-200 bg-white px-3 text-sm font-medium text-stone-600 transition-colors hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="ml-1.5 hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
