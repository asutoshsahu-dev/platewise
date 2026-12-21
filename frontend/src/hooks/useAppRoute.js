import { useCallback, useEffect, useState } from 'react';

const DEFAULT_TAB = {
  student: 'meals',
  day_scholar: 'pass',
  manager: 'prep',
};

const VALID_TABS = {
  student: ['meals', 'polls', 'requests', 'complaints', 'qr', 'wallet'],
  day_scholar: ['pass', 'share', 'transactions'],
  manager: ['prep', 'scanner', 'polls', 'requests', 'complaints', 'analytics', 'menu', 'users'],
};

function parseRoute(role) {
  const defaultTab = DEFAULT_TAB[role] || 'meals';
  const valid = VALID_TABS[role] || VALID_TABS.student;
  const rawPath = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  const tab = valid.includes(rawPath) ? rawPath : defaultTab;
  const params = new URLSearchParams(window.location.search || '');
  const section = params.get('section') || '';
  return { tab, section };
}

export function useAppRoute(role) {
  const [route, setRoute] = useState(() => (role ? parseRoute(role) : { tab: 'meals', section: '' }));

  useEffect(() => {
    if (!role) return undefined;
    const synced = parseRoute(role);
    setRoute(synced);

    const expectedPath = `/${synced.tab}`;
    if (window.location.pathname !== expectedPath) {
      const qs = synced.section ? `?section=${encodeURIComponent(synced.section)}` : '';
      window.history.replaceState({ tab: synced.tab, section: synced.section }, '', `${expectedPath}${qs}`);
    }

    const onPopState = () => {
      setRoute(parseRoute(role));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [role]);

  const navigate = useCallback(
    (tab, options = {}) => {
      if (!role) return;
      const valid = VALID_TABS[role] || VALID_TABS.student;
      const nextTab = valid.includes(tab) ? tab : DEFAULT_TAB[role];
      const nextSection = typeof options.section === 'string' ? options.section : '';
      const qs = nextSection ? `?section=${encodeURIComponent(nextSection)}` : '';
      const url = `/${nextTab}${qs}`;
      if (options.replace) {
        window.history.replaceState({ tab: nextTab, section: nextSection }, '', url);
      } else if (`${window.location.pathname}${window.location.search}` !== url) {
        window.history.pushState({ tab: nextTab, section: nextSection }, '', url);
      }
      setRoute({ tab: nextTab, section: nextSection });
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [role],
  );

  const setSectionParam = useCallback(
    (section) => {
      const nextSection = section || '';
      const qs = nextSection ? `?section=${encodeURIComponent(nextSection)}` : '';
      const url = `${window.location.pathname}${qs}`;
      window.history.replaceState({ tab: route.tab, section: nextSection }, '', url);
      setRoute((prev) => ({ ...prev, section: nextSection }));
    },
    [route.tab],
  );

  return { tab: route.tab, section: route.section, navigate, setSectionParam };
}
