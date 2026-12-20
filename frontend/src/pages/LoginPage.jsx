import { useState } from 'react';
import { ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login, register, demoLogin } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('student');
  const [hostelBlock, setHostelBlock] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading('form');
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register({
          name,
          email,
          password,
          role,
          hostel_block: hostelBlock || null,
          room_no: roomNo || null,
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
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`min-h-[40px] rounded-lg text-sm font-medium transition-colors ${
                mode === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`min-h-[40px] rounded-lg text-sm font-medium transition-colors ${
                mode === 'register' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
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
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                  />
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
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@hostel.edu"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-sm font-medium text-stone-700">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 6 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
              />
            </div>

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
