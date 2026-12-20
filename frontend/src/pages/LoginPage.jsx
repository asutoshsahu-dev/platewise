import { useState } from 'react';
import { ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function getUtf8ByteLength(value) {
  return new TextEncoder().encode(value).length;
}

export function LoginPage() {
  const { login, register, demoLogin } = useAuth();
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
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs">
            <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="pw-heading mt-3 text-2xl font-bold tracking-tight text-stone-900">
            PlateWise
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Cut hostel food waste with cutoff-locked opt-outs and an immutable rebate ledger.
          </p>
        </div>

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
          <div className="mb-5 grid grid-cols-2 rounded-xl border border-stone-200 bg-stone-50 p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`min-h-[40px] rounded-lg text-sm font-medium transition-colors ${
                mode === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[40px] rounded-lg text-sm font-medium transition-colors ${
                mode === 'register' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-name" className="block text-sm font-medium text-stone-700">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setFieldErrors((p) => ({ ...p, name: '' }));
                    }}
                    placeholder="Aarav Sharma"
                    aria-invalid={Boolean(fieldErrors.name)}
                    className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 ${
                      fieldErrors.name ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  />
                  {fieldErrors.name && (
                    <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                      {fieldErrors.name}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="auth-role" className="block text-sm font-medium text-stone-700">
                      Role
                    </label>
                    <select
                      id="auth-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-2 text-sm text-stone-900"
                    >
                      <option value="student">Student</option>
                      <option value="manager">Manager</option>
                    </select>
                  </div>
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
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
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
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                    />
                  </div>
                </div>
              </>
            )}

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
                className={`mt-1 min-h-[44px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 ${
                  fieldErrors.email ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200'
                }`}
              />
              {fieldErrors.email && (
                <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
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

            {mode === 'register' && (
              <PasswordInput
                id="auth-confirm-password"
                label="Confirm Password"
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
            )}

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading !== ''}
              className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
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
          className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
            <Sparkles className="h-4 w-4 text-emerald-700" aria-hidden="true" />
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
              className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
            >
              {loading === 'student' ? 'Opening...' : 'Try Demo Student'}
            </button>
            <button
              type="button"
              disabled={loading !== ''}
              onClick={() => handleDemo('manager')}
              className="min-h-[44px] rounded-xl bg-stone-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-stone-800 disabled:opacity-60"
            >
              {loading === 'manager' ? 'Opening...' : 'Try Demo Manager'}
            </button>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-stone-600">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            All wallet balances are stored in integer paise using an append-only ledger.
          </p>
        </section>
      </div>
    </main>
  );
}
