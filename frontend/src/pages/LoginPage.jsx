import { useState } from 'react';
import {
  CalendarCheck2,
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

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LOGIN_ROLE_OPTIONS = [
  { value: 'student', label: 'Hostel Student', mobileLabel: 'Student' },
  { value: 'day_scholar', label: 'Day Scholar', mobileLabel: 'Day Scholar' },
  { value: 'manager', label: 'Manager', mobileLabel: 'Manager' },
];

const ROLE_PLACEHOLDERS = {
  student: 'student@hostel.edu',
  day_scholar: 'dayscholar@hostel.edu',
  manager: 'manager@hostel.edu',
};

const ROLE_SUBTITLES = {
  student: 'Toggle meals before cutoff, vote on tomorrow’s menu, and track credits.',
  day_scholar: 'Prepaid Canteen QR Pass, top-ups, and revocable friend share codes.',
  manager: 'Live kitchen headcounts, QR check-in scanner, polls, and PDF exports.',
};

const HIGHLIGHTS = [
  {
    icon: CalendarCheck2,
    title: 'Zero-waste meal opt-outs',
    desc: 'Skip before cutoff to earn automatic wallet credits with strict UTC lockouts.',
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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const suggestedRole = detectSuggestedRole(error);

  const switchRole = (nextRole) => {
    setSelectedRole(nextRole);
    setFieldErrors({});
    setError('');
    clearAuthNotice?.();
  };

  const validateForm = () => {
    const nextErrors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
      nextErrors.email = 'Please enter a valid email address.';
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
      await login(email.trim(), password, selectedRole);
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
      <div className="flex min-h-screen flex-col items-center justify-center px-3 py-8 sm:px-6 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-6 text-center lg:text-left">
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

          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-6">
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
                <label htmlFor="auth-email" className="block text-sm font-medium text-stone-700">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setFieldErrors((p) => ({ ...p, email: '' }));
                  }}
                  placeholder={ROLE_PLACEHOLDERS[selectedRole]}
                  aria-invalid={Boolean(fieldErrors.email)}
                  className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3.5 text-sm text-stone-900 transition-colors duration-150 ${
                    fieldErrors.email
                      ? 'border-rose-300 bg-rose-50/30'
                      : 'border-stone-200'
                  }`}
                />
                {fieldErrors.email && (
                  <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                    {fieldErrors.email}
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
                type="submit"
                disabled={loading}
                className={`min-h-[44px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {loading
                  ? 'Signing in...'
                  : `Sign In as ${LOGIN_ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label}`}
              </button>
            </form>

            <div className="mt-5 space-y-1.5 border-t border-stone-100 pt-4 text-center text-xs text-stone-500">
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
        </div>
      </div>
    </main>
  );
}
