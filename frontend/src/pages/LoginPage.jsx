import { useState } from 'react';
import { Lock, ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import {
  GlassSegmented,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LOGIN_ROLE_OPTIONS = [
  { value: 'student', label: 'Hostel Student' },
  { value: 'day_scholar', label: 'Day Scholar' },
  { value: 'manager', label: 'Manager' },
];

const ROLE_PLACEHOLDERS = {
  student: 'student@hostel.edu',
  day_scholar: 'dayscholar@college.edu',
  manager: 'manager@hostel.edu',
};

const ROLE_SUBTITLES = {
  student: 'Hostel mess meals, dish polls, transfers, and issue tracking.',
  day_scholar: 'Prepaid Canteen QR Pass, top-ups, and revocable share codes.',
  manager: 'Kitchen prep counts, scanners, user provisioning, and PDF reports.',
};

export function LoginPage() {
  const { login, demoLogin, authNotice, clearAuthNotice } = useAuth();
  const [selectedRole, setSelectedRole] = useState('student');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState('');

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

    setLoading('form');
    try {
      await login(email.trim(), password, selectedRole);
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setLoading('');
    }
  };

  const handleDemo = async (demoRole) => {
    setError('');
    setFieldErrors({});
    setLoading(demoRole);
    try {
      await demoLogin(demoRole);
    } catch (err) {
      setError(err.message || 'Could not start demo session.');
    } finally {
      setLoading('');
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-stone-50 px-4 py-10">
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs">
            <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="pw-heading mt-3 text-2xl font-bold tracking-tight text-stone-900">
            PlateWise
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {ROLE_SUBTITLES[selectedRole]}
          </p>
        </div>

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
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
              className="animate-fade-in-up mb-4 rounded-2xl border border-amber-500/25 bg-amber-500/12 px-3.5 py-2.5 text-xs font-semibold text-amber-800 backdrop-blur-sm"
            >
              {authNotice}
            </p>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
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
                className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 transition-colors duration-150 ${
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
              <p
                role="alert"
                className="animate-fade-in-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading !== ''}
              className={`min-h-[44px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              {loading === 'form'
                ? 'Signing in...'
                : `Sign In as ${LOGIN_ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label}`}
            </button>
          </form>

          <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs leading-relaxed text-stone-500">
            <Lock className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
            Accounts are provisioned by your Mess Manager.
          </p>
        </section>

        <section
          aria-label="Instant Demo Access"
          className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 backdrop-blur-sm"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
            <Sparkles className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Instant Demo Access
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
            Explore any role with live seeded data.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              disabled={loading !== ''}
              onClick={() => handleDemo('student')}
              className="pw-press min-h-[40px] rounded-full border border-stone-200/80 bg-white/90 px-3 text-xs font-semibold text-stone-700 shadow-xs hover:border-emerald-600 hover:bg-emerald-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading === 'student' ? 'Opening...' : 'Demo Hostel Student'}
            </button>
            <button
              type="button"
              disabled={loading !== ''}
              onClick={() => handleDemo('day_scholar')}
              className="pw-press min-h-[40px] rounded-full border border-stone-200/80 bg-white/90 px-3 text-xs font-semibold text-stone-700 shadow-xs hover:border-emerald-600 hover:bg-emerald-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading === 'day_scholar' ? 'Opening...' : 'Demo Day Scholar'}
            </button>
            <button
              type="button"
              disabled={loading !== ''}
              onClick={() => handleDemo('manager')}
              className="pw-press min-h-[40px] rounded-full border border-stone-200/80 bg-white/90 px-3 text-xs font-semibold text-stone-700 shadow-xs hover:border-stone-900 hover:bg-stone-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading === 'manager' ? 'Opening...' : 'Demo Manager'}
            </button>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-stone-600">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            Role-locked access &amp; append-only ledgers.
          </p>
        </section>
      </div>
    </main>
  );
}
