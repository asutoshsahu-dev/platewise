import { LogOut, UtensilsCrossed } from 'lucide-react';

export function Navbar({ user, tabs, activeTab, onSelectTab, onLogout }) {
  return (
    <header className="sticky top-0 z-30 h-16 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div
        className={`mx-auto flex h-full items-center justify-between gap-4 px-4 sm:px-6 ${
          user.role === 'manager' ? 'max-w-6xl' : 'max-w-3xl'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <span className="pw-heading block text-base font-bold tracking-tight text-stone-900">
              PlateWise
            </span>
            <span className="block text-[11px] font-medium uppercase tracking-wider text-stone-500">
              {user.role === 'manager' ? 'Kitchen Console' : 'Student Mess'}
            </span>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-sm font-medium leading-tight text-stone-900">{user.name}</p>
            <p className="text-xs text-stone-500">
              {user.hostel_block || (user.role === 'manager' ? 'Main Mess' : 'Resident')}
              {user.room_no ? ` · ${user.room_no}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white px-3 text-sm font-medium text-stone-600 transition-colors hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="ml-1.5 hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
