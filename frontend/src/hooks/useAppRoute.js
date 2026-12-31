import { useCallback, useEffect, useRef, useState } from 'react';

export const DEFAULT_TAB = {
  student: 'meals',
  day_scholar: 'pass',
  manager: 'prep',
  dean: 'executive',
};

const VALID_TABS = {
  student: ['meals', 'weekly-menu', 'polls', 'requests', 'complaints', 'qr', 'wallet'],
  day_scholar: ['pass', 'share', 'transactions'],
  manager: ['prep', 'scanner', 'polls', 'requests', 'complaints', 'analytics', 'executive', 'inventory', 'menu', 'users'],
  dean: ['executive'],
};

const ROLE_ALIASES = {
  student: { hostel: 'meals', 'hostel-student': 'meals', student: 'meals', home: 'meals' },
  day_scholar: { 'day-scholar': 'pass', dayscholar: 'pass', canteen: 'pass', home: 'pass' },
  manager: { admin: 'prep', manager: 'prep', dashboard: 'prep', home: 'prep', dean: 'executive' },
  dean: { dean: 'executive', principal: 'executive', overview: 'executive', home: 'executive' },
};

const CROSS_ROLE_PREFIXES = {
  student: ['admin', 'manager', 'dean', 'principal', 'executive', 'inventory', 'day-scholar', 'dayscholar', 'canteen', 'prep', 'scanner', 'analytics', 'menu', 'users', 'pass', 'share', 'transactions'],
  day_scholar: ['admin', 'manager', 'dean', 'principal', 'executive', 'inventory', 'hostel', 'hostel-student', 'student', 'prep', 'scanner', 'analytics', 'menu', 'users', 'meals', 'weekly-menu', 'polls', 'requests', 'complaints', 'qr', 'wallet'],
  manager: ['hostel', 'hostel-student', 'student', 'day-scholar', 'dayscholar', 'canteen', 'meals', 'qr', 'wallet', 'pass', 'share', 'transactions'],
  dean: ['admin', 'manager', 'hostel', 'hostel-student', 'student', 'day-scholar', 'dayscholar', 'canteen', 'prep', 'scanner', 'analytics', 'inventory', 'menu', 'users', 'meals', 'weekly-menu', 'polls', 'requests', 'complaints', 'qr', 'wallet', 'pass', 'share', 'transactions'],
};

function parseRoute(role) {
  const defaultTab = DEFAULT_TAB[role] || 'meals';
  const valid = VALID_TABS[role] || VALID_TABS.student;
  const aliases = ROLE_ALIASES[role] || {};
  const forbidden = CROSS_ROLE_PREFIXES[role] || [];

  const fullPath = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  const segments = fullPath ? fullPath.split('/') : [];
  const params = new URLSearchParams(window.location.search || '');
  const section = params.get('section') || '';

  // Root or /login while already authenticated -> redirect straight to own dashboard
  if (segments.length === 0 || (segments.length === 1 && segments[0] === 'login')) {
    return { tab: defaultTab, section: '', isNotFound: false, canonicalUrl: `/${defaultTab}`, blocked: false };
  }

  const head = segments[0];

  // Friendly own-role aliases (e.g. manager going to /admin -> /prep)
  if (segments.length === 1 && aliases[head]) {
    const mapped = aliases[head];
    return { tab: mapped, section: '', isNotFound: false, canonicalUrl: `/${mapped}`, blocked: false };
  }

  // Known authorized tab for this role
  if (segments.length === 1 && valid.includes(head)) {
    const qs = section ? `?section=${encodeURIComponent(section)}` : '';
    return { tab: head, section, isNotFound: false, canonicalUrl: `/${head}${qs}`, blocked: false };
  }

  // Cross-role or protected prefix (e.g. student typing /admin, /manager, /users, /day-scholar)
  if (forbidden.includes(head)) {
    return { tab: defaultTab, section: '', isNotFound: false, canonicalUrl: `/${defaultTab}`, blocked: true };
  }

  // Unknown / invalid path -> safe 404 page
  return { tab: null, section: '', isNotFound: true, canonicalUrl: null, blocked: false };
}

export function useAppRoute(role, { sessionReady = true, onBlockedRedirect } = {}) {
  const scrollPositionsRef = useRef(new Map());
  const [route, setRoute] = useState(() =>
    role
      ? parseRoute(role)
      : { tab: 'meals', section: '', isNotFound: false, canonicalUrl: '/login', blocked: false },
  );

  useEffect(() => {
    if (!sessionReady) return undefined;

    if (!role) {
      if (window.location.pathname !== '/login') {
        window.history.replaceState(null, '', '/login');
      }
      return undefined;
    }

    const sync = () => {
      const next = parseRoute(role);
      setRoute(next);
      if (next.canonicalUrl) {
        const current = `${window.location.pathname}${window.location.search}`;
        if (current !== next.canonicalUrl) {
          window.history.replaceState({ tab: next.tab, section: next.section }, '', next.canonicalUrl);
        }
      }
      if (next.blocked) {
        onBlockedRedirect?.();
      }
    };

    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [role, sessionReady, onBlockedRedirect]);

  const navigate = useCallback(
    (tab, options = {}) => {
      if (!role) return;
      const valid = VALID_TABS[role] || VALID_TABS.student;
      const nextTab = valid.includes(tab) ? tab : DEFAULT_TAB[role];
      const nextSection = typeof options.section === 'string' ? options.section : '';
      const qs = nextSection ? `?section=${encodeURIComponent(nextSection)}` : '';
      const url = `/${nextTab}${qs}`;
      if (route.tab && route.tab !== nextTab) {
        scrollPositionsRef.current.set(route.tab, window.scrollY || 0);
      }
      if (options.replace) {
        window.history.replaceState({ tab: nextTab, section: nextSection }, '', url);
      } else if (`${window.location.pathname}${window.location.search}` !== url) {
        window.history.pushState({ tab: nextTab, section: nextSection }, '', url);
      }
      setRoute({ tab: nextTab, section: nextSection, isNotFound: false, canonicalUrl: url, blocked: false });
      const savedY = scrollPositionsRef.current.get(nextTab) ?? 0;
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: 'auto' });
      });
    },
    [role, route.tab],
  );

  const setSectionParam = useCallback(
    (section) => {
      if (!route.tab) return;
      const nextSection = section || '';
      const qs = nextSection ? `?section=${encodeURIComponent(nextSection)}` : '';
      const url = `/${route.tab}${qs}`;
      window.history.replaceState({ tab: route.tab, section: nextSection }, '', url);
      setRoute((prev) => ({ ...prev, section: nextSection, canonicalUrl: url }));
    },
    [route.tab],
  );

  return {
    tab: route.tab,
    section: route.section,
    isNotFound: route.isNotFound,
    navigate,
    setSectionParam,
  };
}
