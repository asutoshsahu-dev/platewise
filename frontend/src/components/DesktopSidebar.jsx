import { LogOut, UserCircle2, UtensilsCrossed, Wallet } from 'lucide-react';
import { formatRupeesFromPaise } from '../format';

export function DesktopSidebar({
  user,
  navGroups,
  activeTab,
  onSelectTab,
  onPrefetchTab,
  onOpenAccount,
  onLogout,
  balancePaise = null,
  balanceLabel = 'Wallet Balance',
  balanceTargetTab = 'wallet',
  canteenStatus = null,
}) {
  const roleSubtitle =
    user.role === 'dean'
      ? 'Executive View'
      : user.role === 'manager'
        ? 'Kitchen Console'
        : user.role === 'day_scholar'
          ? 'Canteen Pass'
          : 'Student Mess';

  const accountSubtitle =
    user.role === 'dean'
      ? 'Dean / Principal'
      : user.role === 'manager'
        ? user.student_id || 'Main Mess'
        : user.role === 'day_scholar'
          ? user.student_id || 'Day Scholar'
          : `${user.hostel_block || 'Hostel Student'}${user.room_no ? ` · Rm ${user.room_no}` : ''}`;

  const statusDotCls =
    canteenStatus === 'frozen' || canteenStatus === 'empty'
      ? 'bg-rose-500'
      : canteenStatus === 'low_balance'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <aside
      aria-label="Sidebar navigation"
      className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-stone-200 bg-white lg:flex"
    >
      <button
        type="button"
        onClick={() =>
          onSelectTab?.(
            user.role === 'dean'
              ? 'executive'
              : user.role === 'manager'
                ? 'prep'
                : user.role === 'day_scholar'
                  ? 'pass'
                  : 'meals',
          )
        }
        aria-label="Go to PlateWise home"
        className="flex h-16 w-full shrink-0 items-center gap-3 border-b border-stone-100 px-5 text-left"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
          <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <span className="pw-heading block truncate text-base font-bold tracking-tight text-stone-900">
            PlateWise
          </span>
          <span className="block truncate text-[11px] font-medium uppercase tracking-wider text-stone-500">
            {roleSubtitle}
          </span>
        </div>
      </button>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4">
        <div className="space-y-5">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        onMouseEnter={() => onPrefetchTab?.(item.id)}
                        onFocus={() => onPrefetchTab?.(item.id)}
                        onClick={() => onSelectTab(item.id)}
                        className={`pw-press flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors ${
                          active
                            ? 'bg-emerald-50 font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200/80'
                            : 'font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-emerald-700' : 'text-stone-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate">{item.navLabel || item.label}</span>
                        {item.badge > 0 && (
                          <span
                            key={item.badge}
                            className="pw-badge-pop inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-600 px-1.5 text-[10px] font-bold tabular-nums text-white"
                          >
                            {item.badge > 9 ? '9+' : item.badge}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      <div className="shrink-0 space-y-2.5 border-t border-stone-200/80 p-3">
        {user.role === 'day_scholar' && activeTab !== 'pass' && balancePaise != null && (
          <button
            type="button"
            onClick={() => onSelectTab(balanceTargetTab)}
            className="pw-press flex w-full items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-left hover:border-emerald-300 hover:bg-emerald-50/50"
          >
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500">
                {user.role === 'day_scholar' ? (
                  <span className={`h-2 w-2 rounded-full ${statusDotCls}`} aria-hidden="true" />
                ) : (
                  <Wallet className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                )}
                <span className="truncate">{balanceLabel}</span>
              </p>
              <p className="pw-heading mt-0.5 text-base font-bold tabular-nums text-stone-900">
                {formatRupeesFromPaise(balancePaise)}
              </p>
            </div>
            <span className="shrink-0 text-[11px] font-semibold text-emerald-700">View</span>
          </button>
        )}

        <div className="flex items-center gap-1.5 rounded-xl border border-stone-200/80 bg-white p-1.5">
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label="Open account settings"
            className="pw-press flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-stone-50"
          >
            <UserCircle2 className="h-8 w-8 shrink-0 text-emerald-700" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight text-stone-900">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-stone-500">{accountSubtitle}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title="Sign out"
            className="pw-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-rose-500/12 hover:text-rose-700 hover:ring-1 hover:ring-inset hover:ring-rose-500/20"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
