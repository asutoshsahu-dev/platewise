import { useState } from 'react';
import { LogOut, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { api } from '../api';
import { GLASS_NEUTRAL_BTN_CLS, SEMANTIC_GREEN_SUBMIT_CLS } from '../components/GlassControls';
import { PasswordInput } from '../components/PasswordInput';
import { useToast } from '../context/ToastContext';

export function SetNewPasswordPage({ token, user, onPasswordUpdated, onLogout }) {
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!currentPassword) {
      setError('Enter the temporary password given by your admin.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Choose a new password with at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    if (currentPassword === newPassword) {
      setError('Your new password must be different from the temporary password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.changePassword(token, {
        current_password: currentPassword,
        new_password: newPassword,
        confirm_new_password: confirmPassword,
      });
      showToast({ tone: 'emerald', text: 'Password updated! Welcome to PlateWise.' });
      onPasswordUpdated?.(res?.user || { ...user, must_change_password: false });
    } catch (err) {
      setError(err.message || 'Could not update password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-stone-50 px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
              First Login Security
            </p>
            <h1 className="pw-heading text-xl font-bold text-stone-900">Set Your New Password</h1>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-stone-600">
          Hi <strong className="text-stone-900">{user?.name}</strong>
          {user?.student_id ? (
            <>
              {' '}
              (<span className="font-mono text-xs font-semibold text-stone-700">{user.student_id}</span>)
            </>
          ) : null}
          . Replace your temporary password to unlock your account.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <PasswordInput
            id="first-curr-pw"
            label="Temporary Password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Enter current temporary password"
            autoComplete="current-password"
            required
          />
          <PasswordInput
            id="first-new-pw"
            label="New Password (min 6 characters)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Create a strong password"
            autoComplete="new-password"
            required
          />
          <PasswordInput
            id="first-conf-pw"
            label="Confirm New Password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your new password"
            autoComplete="new-password"
            required
          />

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Saving password...' : 'Save Password & Continue'}
          </button>
        </form>

        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={onLogout}
            className={`inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
