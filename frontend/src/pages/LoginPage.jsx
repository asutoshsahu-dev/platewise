import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api';
import {
  CalendarCheck2,
  Check,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  Lock,
  QrCode,
  ShieldCheck,
  Utensils,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import {
  GlassSegmented,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';

const SHOW_DEMO_LOGIN = import.meta.env.VITE_SHOW_DEMO_LOGIN === 'true';

const LOGIN_ROLE_OPTIONS = [
  { value: 'student', label: 'Hostel Student', mobileLabel: 'Student' },
  { value: 'day_scholar', label: 'Day Scholar', mobileLabel: 'Scholar' },
  { value: 'manager', label: 'Manager', mobileLabel: 'Manager' },
  { value: 'dean', label: 'Dean', mobileLabel: 'Dean' },
];

const ROLE_PLACEHOLDERS = {
  student: 'e.g. BCA25-01 or HS-DEMO-01',
  day_scholar: 'e.g. BCS25-01 or DS-DEMO-01',
  manager: 'e.g. MGR-DEMO-01 or email',
  dean: 'e.g. DEAN-DEMO-01 or email',
};

const ROLE_SUBTITLES = {
  student: 'Toggle meals before cutoff, vote on tomorrow’s menu, and track credits.',
  day_scholar: 'Prepaid Canteen QR Pass, top-ups, and revocable friend share codes.',
  manager: 'Live kitchen headcounts, QR check-in scanner, polls, and PDF exports.',
  dean: 'Read-only institutional dashboard for meal participation, waste, and grievances.',
};

const DEMO_ACCOUNTS = [
  {
    role: 'student',
    tabLabel: 'Hostel',
    mobileLabel: 'Hostel',
    label: 'Hostel Student',
    hint: 'Meals, polls & guest passes',
    id: 'HS-DEMO-01',
    password: 'Hostel@123',
    icon: Utensils,
    iconCls: 'text-emerald-600',
  },
  {
    role: 'day_scholar',
    tabLabel: 'Scholar',
    mobileLabel: 'Scholar',
    label: 'Day Scholar',
    hint: 'Canteen QR & wallet top-up',
    id: 'DS-DEMO-01',
    password: 'Scholar@123',
    icon: QrCode,
    iconCls: 'text-amber-600',
  },
  {
    role: 'manager',
    tabLabel: 'Manager',
    mobileLabel: 'Manager',
    label: 'Mess Manager',
    hint: 'Prep board, scanner & approvals',
    id: 'MGR-DEMO-01',
    password: 'Manager@123',
    icon: ClipboardList,
    iconCls: 'text-emerald-700',
  },
  {
    role: 'dean',
    tabLabel: 'Dean',
    mobileLabel: 'Dean',
    label: 'Dean / Principal',
    hint: 'Executive overview & PDF reports',
    id: 'DEAN-DEMO-01',
    password: 'Dean@123',
    icon: ShieldCheck,
    iconCls: 'text-emerald-600',
  },
];

const HIGHLIGHTS = [
  {
    icon: CalendarCheck2,
    title: 'Zero-waste meal opt-outs',
    desc: 'Skip before cutoff to earn automatic wallet credits with strict IST lockouts.',
  },
  {
    icon: QrCode,
    title: 'Anti-ghosting QR counter',
    desc: 'Instant green, amber, and red verification for hostel meals, guests, and day scholars.',
  },
  {
    icon: Wallet,
    title: 'Append-only paise ledgers',
    desc: 'Every credit, reversal, guest pass, and canteen scan is recorded transparently.',
  },
];

function detectSuggestedRole(errMsg) {
  const text = String(errMsg || '');
  if (/registered as a Day Scholar/i.test(text)) return 'day_scholar';
  if (/registered as a Hostel Student/i.test(text)) return 'student';
  if (/registered as a Manager/i.test(text)) return 'manager';
  if (/registered as a Dean/i.test(text)) return 'dean';
  return null;
}

function DemoAccountsPanel({ onFill }) {
  const [activeRole, setActiveRole] = useState('student');
  const [copiedKey, setCopiedKey] = useState('');
  const [filledRole, setFilledRole] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const trackRef = useRef(null);
  const tabRefs = useRef(new Map());
  const copyTimerRef = useRef(null);
  const fillTimerRef = useRef(null);
  const readyRef = useRef(false);
  const [indicator, setIndicator] = useState({ x: 0, w: 0, ready: false });

  const active = DEMO_ACCOUNTS.find((a) => a.role === activeRole) || DEMO_ACCOUNTS[0];

  const measureIndicator = useCallback(() => {
    const el = tabRefs.current.get(activeRole);
    const track = trackRef.current;
    if (!el || !track) return;
    setIndicator({
      x: el.offsetLeft,
      w: el.offsetWidth,
      ready: readyRef.current,
    });
    if (!readyRef.current) {
      readyRef.current = true;
      requestAnimationFrame(() => {
        setIndicator((prev) => ({ ...prev, ready: true }));
      });
    }
  }, [activeRole]);

  useLayoutEffect(() => {
    measureIndicator();
  }, [measureIndicator]);

  useEffect(() => {
    window.addEventListener('resize', measureIndicator);
    return () => {
      window.removeEventListener('resize', measureIndicator);
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(fillTimerRef.current);
    };
  }, [measureIndicator]);

  const copyValue = async (key, value) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(ta);
      }
    }
    setCopiedKey(key);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(''), 1500);
  };

  const handleFill = () => {
    onFill(active);
    setFilledRole(active.role);
    window.clearTimeout(fillTimerRef.current);
    fillTimerRef.current = window.setTimeout(() => setFilledRole(''), 1500);
  };

  const isFilled = filledRole === active.role;
  const idCopied = copiedKey === `${active.role}-id`;
  const pwCopied = copiedKey === `${active.role}-pw`;

  return (
    <section
      aria-label="Demo Accounts"
      className="mt-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className="pw-heading text-[13px] font-semibold text-stone-900 sm:text-sm">
          Demo Accounts
        </h2>
        <p className="text-xs text-stone-500">Pick a role to preview PlateWise.</p>
      </div>

      {/* 4-Role Segmented Switcher with smooth 180ms GPU sliding indicator */}
      <div
        ref={trackRef}
        role="tablist"
        aria-label="Demo role"
        className="relative mt-3 grid grid-cols-4 rounded-full bg-stone-100 p-1"
      >
        <span
          aria-hidden="true"
          style={{
            width: `${indicator.w}px`,
            transform: `translate3d(${indicator.x}px, 0, 0)`,
          }}
          className={`pointer-events-none absolute bottom-1 left-0 top-1 rounded-full bg-white shadow-xs ${
            indicator.ready
              ? 'transition-[transform,width] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none'
              : ''
          }`}
        />
        {DEMO_ACCOUNTS.map((acct) => {
          const Icon = acct.icon;
          const selected = acct.role === activeRole;
          return (
            <button
              key={acct.role}
              ref={(node) => {
                if (node) tabRefs.current.set(acct.role, node);
                else tabRefs.current.delete(acct.role);
              }}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setActiveRole(acct.role);
                setCopiedKey('');
              }}
              className={`relative z-10 flex min-h-[34px] items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-medium transition-colors duration-[180ms] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-emerald-600 sm:gap-1.5 sm:px-2 sm:text-xs motion-reduce:transition-none ${
                selected ? 'text-stone-900 font-semibold' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Icon
                className={`hidden h-3.5 w-3.5 shrink-0 sm:block ${selected ? acct.iconCls : 'text-stone-400'}`}
                aria-hidden="true"
              />
              <span className="truncate">{acct.tabLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Single Compact Active Role Panel */}
      <div
        key={active.role}
        role="tabpanel"
        className="animate-fade-in-up mt-3.5 space-y-3 motion-reduce:animate-none"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-stone-900">{active.label}</p>
            <p className="mt-0.5 text-xs text-stone-500">{active.hint}</p>
          </div>
          <button
            type="button"
            onClick={handleFill}
            className={`pw-press inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 motion-reduce:transition-none ${
              isFilled
                ? 'bg-emerald-500/15 text-emerald-800'
                : 'bg-stone-100 text-stone-800 hover:bg-emerald-500/15 hover:text-emerald-800'
            }`}
          >
            {isFilled ? (
              <>
                Filled
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              </>
            ) : (
              'Fill Login →'
            )}
          </button>
        </div>

        {/* Sleek Tonal Credential Pills (no nested borders, WCAG-clean sibling buttons) */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            aria-label={`Copy ${active.label} ID`}
            onClick={() => copyValue(`${active.role}-id`, active.id)}
            className="group flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2 text-left transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 motion-reduce:transition-none"
          >
            <div className="min-w-0">
              <span className="block text-[10px] font-medium uppercase tracking-wider text-stone-400">
                ID
              </span>
              <code className="block truncate font-mono text-xs font-semibold text-stone-900">
                {active.id}
              </code>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                idCopied
                  ? 'bg-emerald-500/15 text-emerald-800'
                  : 'text-stone-500 group-hover:bg-white group-hover:text-emerald-800'
              }`}
            >
              {idCopied ? (
                <>
                  Copied
                  <Check className="h-3 w-3" aria-hidden="true" />
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  Copy
                </>
              )}
            </span>
          </button>

          <div className="group flex min-h-[44px] w-full items-center rounded-xl bg-stone-50 pr-1.5 transition-colors hover:bg-stone-100">
            <button
              type="button"
              aria-label={`Copy ${active.label} password`}
              onClick={() => copyValue(`${active.role}-pw`, active.password)}
              className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 rounded-xl px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <div className="min-w-0">
                <span className="block text-[10px] font-medium uppercase tracking-wider text-stone-400">
                  Password
                </span>
                <code className="block truncate font-mono text-xs font-semibold text-stone-900">
                  {showPassword ? active.password : '••••••••••'}
                </code>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors ${
                  pwCopied
                    ? 'bg-emerald-500/15 text-emerald-800'
                    : 'text-stone-500 group-hover:bg-white group-hover:text-emerald-800'
                }`}
              >
                {pwCopied ? (
                  <>
                    Copied
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </>
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </span>
            </button>
            <button
              type="button"
              aria-label={showPassword ? 'Hide demo password' : 'Show demo password'}
              onClick={() => setShowPassword((v) => !v)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-white hover:text-stone-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
              {showPassword ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LoginPage() {
  const { login, authNotice, clearAuthNotice } = useAuth();
  const [selectedRole, setSelectedRole] = useState('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [slowLogin, setSlowLogin] = useState(false);
  const [formHighlighted, setFormHighlighted] = useState(false);
  const formCardRef = useRef(null);
  const submitBtnRef = useRef(null);
  const highlightTimerRef = useRef(null);
  const slowLoginTimerRef = useRef(null);

  useEffect(() => {
    // Silently warm up Vercel Python Lambda + Neon PostgreSQL while user interacts with /login.
    const controller = new AbortController();
    api.warmupServer({ signal: controller.signal });
    return () => {
      controller.abort();
      window.clearTimeout(highlightTimerRef.current);
      window.clearTimeout(slowLoginTimerRef.current);
    };
  }, []);

  const suggestedRole = detectSuggestedRole(error);

  const switchRole = (nextRole) => {
    setSelectedRole(nextRole);
    setFieldErrors({});
    setError('');
    clearAuthNotice?.();
  };

  const handleFillDemo = (account) => {
    setSelectedRole(account.role);
    setIdentifier(account.id);
    setPassword(account.password);
    setFieldErrors({});
    setError('');
    clearAuthNotice?.();
    setFormHighlighted(true);
    window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setFormHighlighted(false), 1200);
    requestAnimationFrame(() => {
      if (window.innerWidth < 1024) {
        formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      submitBtnRef.current?.focus({ preventScroll: window.innerWidth >= 1024 });
    });
  };

  const validateForm = () => {
    const nextErrors = {};
    if (!identifier.trim()) {
      nextErrors.identifier = 'Please enter your ID or email.';
    }
    if (!password) {
      nextErrors.password = 'Please enter your password.';
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!validateForm()) return;

    setLoading(true);
    setSlowLogin(false);
    window.clearTimeout(slowLoginTimerRef.current);
    slowLoginTimerRef.current = window.setTimeout(() => setSlowLogin(true), 3500);
    try {
      await login(identifier.trim(), password, selectedRole);
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      window.clearTimeout(slowLoginTimerRef.current);
      setSlowLogin(false);
      setLoading(false);
    }
  };

  return (
    <main className="pw-safe-top pw-safe-bottom min-h-screen bg-stone-50 lg:grid lg:grid-cols-12">
      {/* Desktop Context Panel */}
      <aside className="hidden flex-col justify-between border-r border-stone-200 bg-white px-10 py-10 lg:col-span-5 lg:flex xl:px-14">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="pw-heading text-lg font-bold tracking-tight text-stone-900">PlateWise</p>
            <p className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
              Hostel Mess &amp; Canteen OS
            </p>
          </div>
        </div>

        <div className="max-w-md space-y-6">
          <div>
            <h2 className="pw-heading text-[clamp(1.75rem,3vw,2.25rem)] font-bold leading-tight tracking-tight text-stone-900">
              Smarter mess counts. Transparent credits. Less food wasted.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-stone-600">
              One clean console connecting hostel residents, day scholars, and kitchen staff with
              real-time cutoffs and verified QR check-ins.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-stone-900">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-stone-600">{item.desc}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="flex items-center gap-1.5 text-xs text-stone-500">
          <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          Invite-only accounts provisioned by your Mess Manager.
        </p>
      </aside>

      {/* Sign-In Form Column */}
      <div className="flex min-h-screen flex-col items-center justify-center px-3 py-6 sm:px-6 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-5 text-center lg:text-left">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs lg:hidden">
              <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="pw-heading mt-3 text-2xl font-bold tracking-tight text-stone-900 lg:mt-0">
              Sign in to PlateWise
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
              {ROLE_SUBTITLES[selectedRole]}
            </p>
          </div>

          <section
            ref={formCardRef}
            className={`rounded-2xl border bg-white p-4 shadow-xs transition-[border-color,box-shadow] duration-200 sm:p-6 motion-reduce:transition-none ${
              formHighlighted
                ? 'border-emerald-400 ring-2 ring-emerald-500/20'
                : 'border-stone-200'
            }`}
          >
            <div className="mb-5">
              <GlassSegmented
                ariaLabel="Account type"
                value={selectedRole}
                onChange={switchRole}
                fullWidth
                nowrap
                size="sm"
                options={LOGIN_ROLE_OPTIONS}
              />
            </div>

            {authNotice && !error && (
              <p
                role="status"
                className="animate-fade-in-up mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800"
              >
                {authNotice}
              </p>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="auth-identifier" className="block text-sm font-medium text-stone-700">
                  ID or Email
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setFieldErrors((p) => ({ ...p, identifier: '' }));
                    if (error) setError('');
                  }}
                  placeholder={ROLE_PLACEHOLDERS[selectedRole]}
                  aria-invalid={Boolean(fieldErrors.identifier)}
                  className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3.5 text-sm text-stone-900 transition-colors duration-150 ${
                    fieldErrors.identifier
                      ? 'border-rose-300 bg-rose-50/30'
                      : 'border-stone-200'
                  }`}
                />
                {fieldErrors.identifier && (
                  <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                    {fieldErrors.identifier}
                  </p>
                )}
              </div>

              <PasswordInput
                id="auth-password"
                label="Password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldErrors((p) => ({ ...p, password: '' }));
                  if (error) setError('');
                }}
                minLength={1}
                autoComplete="current-password"
                error={fieldErrors.password}
              />

              {error && (
                <div
                  role="alert"
                  className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
                >
                  <p>{error}</p>
                  {suggestedRole && (
                    <button
                      type="button"
                      onClick={() => switchRole(suggestedRole)}
                      className="mt-2 inline-flex min-h-[34px] items-center rounded-full border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                    >
                      Switch to{' '}
                      {LOGIN_ROLE_OPTIONS.find((r) => r.value === suggestedRole)?.label} tab
                    </button>
                  )}
                </div>
              )}

              <button
                ref={submitBtnRef}
                type="submit"
                disabled={loading}
                className={`min-h-[44px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {loading
                  ? slowLogin
                    ? 'Connecting to server...'
                    : 'Signing in...'
                  : `Sign In as ${LOGIN_ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label}`}
              </button>
            </form>

            <div className="mt-4 space-y-1.5 border-t border-stone-100 pt-3.5 text-center text-xs text-stone-500">
              <p className="flex items-center justify-center gap-1.5">
                <Lock className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
                Accounts are provisioned by your Mess Manager.
              </p>
              <p className="flex items-center justify-center gap-1.5 text-[11px] lg:hidden">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                Role-locked access &amp; append-only ledgers.
              </p>
            </div>
          </section>

          {SHOW_DEMO_LOGIN && <DemoAccountsPanel onFill={handleFillDemo} />}

          <footer className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-stone-500 lg:justify-start">
            <a href="/privacy.html" className="underline-offset-2 hover:text-stone-900 hover:underline">
              Privacy Policy
            </a>
            <a href="/terms.html" className="underline-offset-2 hover:text-stone-900 hover:underline">
              Terms and Conditions
            </a>
            <span>Copyright 2026 PlateWise</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
