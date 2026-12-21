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
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="shrink-0 whitespace-nowrap">
            <span className="pw-heading block text-base font-bold tracking-tight text-stone-900">
              PlateWise
            </span>
            <span className="block text-[11px] font-medium uppercase tracking-wider text-stone-500">
              {user.role === 'manager'
                ? 'Kitchen Console'
                : user.role === 'day_scholar'
                  ? 'Canteen Pass'
                  : 'Student Mess'}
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
                data-active={active ? 'true' : 'false'}
                onClick={() => onSelectTab(tab.id)}
                className={`pw-press relative inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border px-3 text-[13px] ${
                  active
                    ? 'border-emerald-500/25 bg-emerald-500/15 font-semibold text-emerald-800 shadow-xs backdrop-blur-sm hover:bg-emerald-500/20'
                    : 'border-transparent bg-transparent font-medium text-stone-600 hover:bg-stone-100/80 hover:text-stone-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-emerald-700' : 'text-stone-500'}`}
                  aria-hidden="true"
                />
                {tab.label}
                {tab.badge > 0 && (
                  <span
                    key={tab.badge}
                    className="pw-badge-pop ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-amber-200/80 bg-amber-50 px-1.5 text-[10px] font-bold tabular-nums text-amber-800"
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
            className="pw-press inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-stone-200/80 bg-white/80 px-2.5 text-left backdrop-blur-md hover:border-emerald-500/30 hover:bg-emerald-500/[0.08]"
          >
            <UserCircle2
              className="h-5 w-5 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <span className="hidden 2xl:block">
              <span className="block text-sm font-medium leading-tight text-stone-900">
                {user.name}
              </span>
              <span className="block text-xs text-stone-500">
                {user.role === 'manager'
                  ? user.student_id || 'Main Mess'
                  : user.role === 'day_scholar'
                    ? user.student_id || 'Day Scholar'
                    : `${user.hostel_block || 'Resident'}${user.room_no ? ` · ${user.room_no}` : ''}`}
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
