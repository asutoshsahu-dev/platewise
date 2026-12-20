export function MobileBottomNav({ tabs, activeTab, onSelectTab }) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 backdrop-blur xl:hidden"
    >
      <div className="mx-auto flex max-w-3xl overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[60px] min-w-[60px] flex-1 shrink-0 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors ${
                active ? 'text-emerald-700' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <span
                className={`relative flex h-7 w-10 items-center justify-center rounded-full ${
                  active ? 'border border-emerald-500/25 bg-emerald-500/15 text-emerald-800' : ''
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.badge > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[9px] font-bold tabular-nums text-white">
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
