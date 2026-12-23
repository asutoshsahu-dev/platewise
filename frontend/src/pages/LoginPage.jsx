import { useRef, useState } from 'react';
import {
  CalendarCheck2,
  Check,
  Copy,
  Lock,
  QrCode,
  ShieldCheck,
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
  { value: 'day_scholar', label: 'Day Scholar', mobileLabel: 'Day Scholar' },
  { value: 'manager', label: 'Manager', mobileLabel: 'Manager' },
];

const ROLE_PLACEHOLDERS = {
  student: 'e.g. HS-DEMO-01 or email',
  day_scholar: 'e.g. DS-DEMO-01 or email',
  manager: 'e.g. MGR-DEMO-01 or email',
};

const ROLE_SUBTITLES = {
  student: 'Toggle meals before cutoff, vote on tomorrow’s menu, and track credits.',
  day_scholar: 'Prepaid Canteen QR Pass, top-ups, and revocable friend share codes.',
  manager: 'Live kitchen headcounts, QR check-in scanner, polls, and PDF exports.',
};

const DEMO_CARDS = [
  {
    role: 'student',
    label: 'Hostel Student',
    hint: 'Meals, Polls & Guest Pass',
    id: 'HS-DEMO-01',
    password: 'Hostel@123',
  },
  {
    role: 'day_scholar',
    label: 'Day Scholar',
    hint: 'Canteen QR & Top-Up',
    id: 'DS-DEMO-01',
    password: 'Scholar@123',
  },
  {
    role: 'manager',
    label: 'Mess Manager',
    hint: 'Prep Board, Scanner & Approvals',
    id: 'MGR-DEMO-01',
    password: 'Manager@123',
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
  return null;
}

export function LoginPage() {
  const { login, authNotice, clearAuthNotice } = useAuth();
  const [selectedRole, setSelectedRole] = useState('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const submitBtnRef = useRef(null);

  const suggestedRole = detectSuggestedRole(error);

  const switchRole = (nextRole) => {
    setSelectedRole(nextRole);
    setFieldErrors({});
    setError('');
    clearAuthNotice?.();
  };

  const handleCopy = async (key, value) => {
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
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? '' : curr));
    }, 1500);
  };

  const handleFillDemo = (card) => {
    setSelectedRole(card.role);
    setIdentifier(card.id);
    setPassword(card.password);
    setFieldErrors({});
    setError('');
    clearAuthNotice?.();
    requestAnimationFrame(() => {
      submitBtnRef.current?.focus({ preventScroll: false });
      submitBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
    try {
      await login(identifier.trim(), password, selectedRole);
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-stone-50 lg:grid lg:grid-cols-12">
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
            <h2 className="pw-heading text-3xl font-bold leading-tight tracking-tight text-stone-900">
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
      <div className="flex min-h-screen flex-col items-center justify-center px-3 py-5 sm:px-6 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-4 text-center lg:text-left">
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

          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="mb-4">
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

            <form onSubmit={handleSubmit} noValidate className="space-y-3">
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
                  spellCheck={false}
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setFieldErrors((p) => ({ ...p, identifier: '' }));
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
                  ? 'Signing in...'
                  : `Sign In as ${LOGIN_ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label}`}
              </button>
            </form>

            <div className="mt-3.5 space-y-1 border-t border-stone-100 pt-3 text-center text-xs text-stone-500">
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

          {SHOW_DEMO_LOGIN && (
            <section
              aria-label="Demo Access (HR / Testing)"
              className="mt-3 rounded-2xl border border-emerald-200/80 bg-white p-3.5 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="pw-heading text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                    Demo Access (HR / Testing)
                  </h2>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    Click Fill to populate credentials above, or copy ID &amp; password.
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  Demo
                </span>
              </div>

              <div className="mt-2.5 space-y-2">
                {DEMO_CARDS.map((card) => {
                  const idKey = `${card.role}-id`;
                  const pwKey = `${card.role}-pw`;
                  return (
                    <div
                      key={card.role}
                      className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 transition-colors hover:border-emerald-300/80"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-stone-900">{card.label}</p>
                          <p className="text-[11px] text-stone-500">{card.hint}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleFillDemo(card)}
                          className="pw-press inline-flex min-h-[30px] shrink-0 items-center rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 text-[11px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-500/25"
                        >
                          Fill
                        </button>
                      </div>

                      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                          <span className="min-w-0 truncate text-[11px] text-stone-500">
                            ID:{' '}
                            <code className="font-mono font-semibold text-stone-900">{card.id}</code>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(idKey, card.id)}
                            aria-label={`Copy ${card.label} ID`}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 hover:bg-stone-100 hover:text-emerald-800"
                          >
                            {copiedKey === idKey ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                          <span className="min-w-0 truncate text-[11px] text-stone-500">
                            PW:{' '}
                            <code className="font-mono font-semibold text-stone-900">
                              {card.password}
                            </code>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(pwKey, card.password)}
                            aria-label={`Copy ${card.label} password`}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 hover:bg-stone-100 hover:text-emerald-800"
                          >
                            {copiedKey === pwKey ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
