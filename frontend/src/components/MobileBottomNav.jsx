export function MobileBottomNav({ tabs, activeTab, onSelectTab }) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200/80 bg-white/95 backdrop-blur-md xl:hidden"
    >
      <div className="mx-auto flex max-w-3xl overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`pw-press relative flex min-h-[60px] min-w-[58px] flex-1 shrink-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[9.5px] font-medium ${
                active ? 'font-semibold text-emerald-800' : 'text-stone-500 hover:text-stone-900'
              }`}
            >
              <span
                className={`relative flex h-7 w-10 items-center justify-center rounded-full border ${
                  active
                    ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                    : 'border-transparent'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.badge > 0 && (
                  <span
                    key={tab.badge}
                    className="pw-badge-pop absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[9px] font-bold tabular-nums text-white"
                  >
                    {tab.badge}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
