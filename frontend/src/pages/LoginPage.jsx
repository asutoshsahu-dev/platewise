import { useState } from 'react';
import { ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import { Collapsible } from '../components/Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function getUtf8ByteLength(value) {
  return new TextEncoder().encode(value).length;
}

export function LoginPage() {
  const { login, register, demoLogin, authNotice, clearAuthNotice } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState('student');
  const [hostelBlock, setHostelBlock] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState('');

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setConfirmPassword('');
    setFieldErrors({});
    setError('');
    clearAuthNotice?.();
  };

  const liveConfirmError =
    mode === 'register' && confirmPassword.length > 0 && confirmPassword !== password
      ? 'Passwords do not match.'
      : '';
  const confirmError = fieldErrors.confirmPassword || liveConfirmError;
  const confirmSuccess =
    mode === 'register' &&
    !confirmError &&
    confirmPassword.length > 0 &&
    password.length >= 6 &&
    confirmPassword === password
      ? 'Passwords match.'
      : '';

  const validateForm = () => {
    const nextErrors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (mode === 'register') {
      if (!name.trim()) {
        nextErrors.name = 'Please enter your full name.';
      }
      if (password.length < 6) {
        nextErrors.password = 'Password must be at least 6 characters.';
      } else if (getUtf8ByteLength(password) > 72) {
        nextErrors.password = 'Password must be at most 72 bytes.';
      }
      if (!confirmPassword) {
        nextErrors.confirmPassword = 'Please confirm your password.';
      } else if (confirmPassword !== password) {
        nextErrors.confirmPassword = 'Passwords do not match.';
      }
    } else if (!password) {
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
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register({
          name: name.trim(),
          email: email.trim(),
          password,
          confirm_password: confirmPassword,
          role,
          hostel_block: hostelBlock.trim() || null,
          room_no: roomNo.trim() || null,
        });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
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
      <div className="w-full max-w-md">
        <div className="group mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-900 text-white shadow-xs transition-colors duration-200 group-hover:bg-emerald-600">
            <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="pw-heading mt-3 text-2xl font-bold tracking-tight text-stone-900">
            PlateWise
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Cut hostel food waste with cutoff-locked opt-outs and an immutable rebate ledger.
          </p>
        </div>

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs transition-colors duration-200 hover:border-stone-300">
          <div className="mb-5">
            <GlassSegmented
              ariaLabel="Authentication mode"
              value={mode}
              onChange={switchMode}
              fullWidth
              options={[
                { value: 'login', label: 'Sign In' },
                { value: 'register', label: 'Create Account' },
              ]}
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
            <Collapsible open={mode === 'register'} innerClassName="space-y-3.5">
              <div>
                <label htmlFor="auth-name" className="block text-sm font-medium text-stone-700">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required={mode === 'register'}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setFieldErrors((p) => ({ ...p, name: '' }));
                  }}
                  placeholder="Aarav Sharma"
                  aria-invalid={Boolean(fieldErrors.name)}
                  className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 transition-colors duration-150 ${
                    fieldErrors.name
                      ? 'border-rose-300 bg-rose-50/30'
                      : 'border-stone-200 hover:border-stone-300'
                  }`}
                />
                {fieldErrors.name && (
                  <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
              <div className="space-y-2.5">
                <div>
                  <p className="block text-sm font-medium text-stone-700">Role</p>
                  <GlassSegmented
                    ariaLabel="Select account role"
                    value={role}
                    onChange={setRole}
                    size="sm"
                    fullWidth
                    options={[
                      { value: 'student', label: 'Student' },
                      { value: 'manager', label: 'Manager' },
                    ]}
                    className="mt-1"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="auth-block" className="block text-sm font-medium text-stone-700">
                      Block
                    </label>
                    <input
                      id="auth-block"
                      type="text"
                      value={hostelBlock}
                      onChange={(e) => setHostelBlock(e.target.value)}
                      placeholder="Block A"
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 transition-colors duration-150 hover:border-stone-300"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-room" className="block text-sm font-medium text-stone-700">
                      Room
                    </label>
                    <input
                      id="auth-room"
                      type="text"
                      value={roomNo}
                      onChange={(e) => setRoomNo(e.target.value)}
                      placeholder="204"
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 transition-colors duration-150 hover:border-stone-300"
                    />
                  </div>
                </div>
              </div>
            </Collapsible>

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
                placeholder="you@hostel.edu"
                aria-invalid={Boolean(fieldErrors.email)}
                className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 transition-colors duration-150 ${
                  fieldErrors.email
                    ? 'border-rose-300 bg-rose-50/30'
                    : 'border-stone-200 hover:border-stone-300'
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
                setFieldErrors((p) => ({ ...p, password: '', confirmPassword: '' }));
              }}
              minLength={mode === 'register' ? 6 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              error={fieldErrors.password}
            />

            <Collapsible open={mode === 'register'}>
              <PasswordInput
                id="auth-confirm-password"
                label="Confirm Password"
                required={mode === 'register'}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setFieldErrors((p) => ({ ...p, confirmPassword: '' }));
                }}
                minLength={6}
                autoComplete="new-password"
                error={confirmError}
                success={confirmSuccess}
              />
            </Collapsible>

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
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>
          </form>
        </section>

        <section
          aria-label="Instant Recruiter Demo"
          className="group mt-4 rounded-2xl border border-stone-200/90 bg-white/80 p-5 backdrop-blur-sm transition-colors duration-200 hover:border-emerald-500/30 hover:bg-emerald-500/[0.04]"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <Sparkles
              className="h-4 w-4 text-stone-500 transition-colors duration-200 group-hover:text-emerald-700"
              aria-hidden="true"
            />
            Instant Recruiter Demo
          </div>
          <p className="mt-1 text-xs text-stone-600">
            Explore every student toggle, ledger transaction, QR scanner, and forecast chart in one
            click.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              disabled={loading !== ''}
              onClick={() => handleDemo('student')}
              className={`min-h-[42px] px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              {loading === 'student' ? 'Opening...' : 'Try Demo Student'}
            </button>
            <button
              type="button"
              disabled={loading !== ''}
              onClick={() => handleDemo('manager')}
              className={`min-h-[42px] px-4 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS} hover:border-stone-900 hover:bg-stone-900 hover:text-white`}
            >
              {loading === 'manager' ? 'Opening...' : 'Try Demo Manager'}
            </button>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-stone-600">
            <ShieldCheck
              className="h-3.5 w-3.5 text-stone-500 transition-colors duration-200 group-hover:text-emerald-700"
              aria-hidden="true"
            />
            All wallet balances are stored in integer paise using an append-only ledger.
          </p>
        </section>
      </div>
    </main>
  );
}
