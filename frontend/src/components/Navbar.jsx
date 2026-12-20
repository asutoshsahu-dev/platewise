import { LogOut, UserCircle2, UtensilsCrossed } from 'lucide-react';
import { SEMANTIC_RED_BTN_CLS } from './GlassControls';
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
    <header className="sticky top-0 z-30 h-16 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
      <div
        className={`mx-auto flex h-full items-center justify-between gap-2 px-4 sm:px-6 ${
          user.role === 'manager' ? 'max-w-7xl' : 'max-w-5xl'
        }`}
      >
        <div className="group flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-900 text-white transition-colors duration-200 group-hover:bg-emerald-600">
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
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(tab.id)}
                className={`pw-press group/nav relative inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium ${
                  active
                    ? 'border-stone-300/85 bg-stone-900/[0.06] font-semibold text-stone-900 shadow-xs hover:border-emerald-500/35 hover:bg-emerald-500/12 hover:text-emerald-800'
                    : 'border-transparent text-stone-600 hover:border-emerald-500/25 hover:bg-emerald-500/10 hover:text-emerald-800'
                }`}
              >
                <Icon
                  className={`h-4 w-4 transition-colors duration-150 ${
                    active
                      ? 'text-stone-900 group-hover/nav:text-emerald-700'
                      : 'text-stone-500 group-hover/nav:text-emerald-700'
                  }`}
                  aria-hidden="true"
                />
                {tab.label}
                {tab.badge > 0 && (
                  <span
                    key={tab.badge}
                    className="pw-badge-pop ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-stone-300/80 bg-stone-900 px-1.5 text-[10px] font-bold tabular-nums text-white transition-colors duration-150 group-hover/nav:border-amber-500/35 group-hover/nav:bg-amber-500/15 group-hover/nav:text-amber-800"
                  >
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
            className="pw-press group inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-stone-200/80 bg-white/80 px-2.5 text-left backdrop-blur-md hover:border-emerald-500/35 hover:bg-emerald-500/10"
          >
            <UserCircle2
              className="h-5 w-5 shrink-0 text-stone-600 transition-colors duration-150 group-hover:text-emerald-700"
              aria-hidden="true"
            />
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
            className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center px-3 text-sm font-semibold ${SEMANTIC_RED_BTN_CLS}`}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="ml-1.5 hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
