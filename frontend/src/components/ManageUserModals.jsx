import { useState } from 'react';
import { AlertTriangle, KeyRound, Pencil, Trash2, X } from 'lucide-react';
import { ROLE_LABELS, formatRupeesFromPaise } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';
import { PasswordInput } from './PasswordInput';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DIET_CHIPS = [
  { value: 'veg', label: 'Veg', tone: 'emerald' },
  { value: 'non_veg', label: 'Non-Veg', tone: 'rose' },
  { value: 'eggetarian', label: 'Eggetarian', tone: 'amber' },
  { value: 'jain', label: 'Jain', tone: 'emerald' },
];

export function EditUserModal({ user, onSave, onClose }) {
  const [form, setForm] = useState({
    role: user.role === 'day_scholar' ? 'day_scholar' : 'student',
    isFrozen: Boolean(user.canteen_frozen),
    name: user.name || '',
    email: user.email || '',
    hostelBlock: user.hostel_block || '',
    roomNo: user.room_no || '',
    phone: user.phone || '',
    dietPreference: user.diet_preference || '',
  });
  const isStudent = form.role === 'student';
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => ({ ...prev, [key]: '' }));
    if (error) setError('');
  };

  const handleSubmit = async (event, requestClose) => {
    event.preventDefault();
    const errs = {};
    if (!form.name.trim()) {
      errs.name = 'Full name is required.';
    }
    if (!EMAIL_RE.test(form.email.trim().toLowerCase())) {
      errs.email = 'Enter a valid email address.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    setError('');
    try {
      await onSave(user.id, {
        role: form.role,
        canteen_frozen: Boolean(form.isFrozen),
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        hostel_block: isStudent ? form.hostelBlock.trim() || null : null,
        room_no: isStudent ? form.roomNo.trim() || null : null,
        phone: form.phone.trim() || null,
        diet_preference: form.dietPreference || null,
      });
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not update account details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell ariaLabelledBy="edit-user-title" maxWidth="max-w-lg" onClose={onClose}>
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="edit-user-title"
                className="pw-heading flex items-center gap-2 text-lg font-bold text-stone-900"
              >
                <Pencil className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Edit Account Details
              </h2>
              <p className="mt-0.5 text-xs text-stone-600">
                {ROLE_LABELS[user.role] || user.role} · ID {user.student_id || `USR-${user.id}`}
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close edit modal"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => handleSubmit(e, requestClose)} noValidate className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-stone-600">Account Type</p>
                <GlassChips
                  ariaLabel="Edit account type"
                  size="sm"
                  value={form.role}
                  onChange={(val) => updateField('role', val)}
                  options={[
                    { value: 'student', label: 'Hostel Student', tone: 'emerald' },
                    { value: 'day_scholar', label: 'Day Scholar', tone: 'amber' },
                  ]}
                  className="mt-1.5"
                />
              </div>
              <div>
                <p className="text-xs font-medium text-stone-600">Account Status</p>
                <GlassChips
                  ariaLabel="Edit account status"
                  size="sm"
                  value={form.isFrozen ? 'frozen' : 'active'}
                  onChange={(val) => updateField('isFrozen', val === 'frozen')}
                  options={[
                    { value: 'active', label: 'Active', tone: 'emerald' },
                    { value: 'frozen', label: 'Frozen', tone: 'rose' },
                  ]}
                  className="mt-1.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="eu-sid" className="block text-xs font-medium text-stone-600">
                  Student ID (Read-Only)
                </label>
                <input
                  id="eu-sid"
                  type="text"
                  readOnly
                  value={user.student_id || `USR-${user.id}`}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-stone-100 px-3 font-mono text-sm font-semibold text-stone-600"
                />
              </div>

              <div>
                <label htmlFor="eu-name" className="block text-xs font-medium text-stone-600">
                  Full Name
                </label>
                <input
                  id="eu-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  className={`mt-1 min-h-[42px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 ${
                    fieldErrors.name ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200'
                  }`}
                />
                {fieldErrors.name && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="eu-email" className="block text-xs font-medium text-stone-600">
                  Email Address
                </label>
                <input
                  id="eu-email"
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  className={`mt-1 min-h-[42px] w-full rounded-xl border bg-white px-3 text-sm text-stone-900 ${
                    fieldErrors.email ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200'
                  }`}
                />
                {fieldErrors.email && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              {isStudent && (
                <>
                  <div>
                    <label htmlFor="eu-block" className="block text-xs font-medium text-stone-600">
                      Hostel Block
                    </label>
                    <input
                      id="eu-block"
                      type="text"
                      placeholder="e.g. Block A"
                      value={form.hostelBlock}
                      onChange={(e) => updateField('hostelBlock', e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="eu-room" className="block text-xs font-medium text-stone-600">
                      Room No.
                    </label>
                    <input
                      id="eu-room"
                      type="text"
                      placeholder="e.g. 204"
                      value={form.roomNo}
                      onChange={(e) => updateField('roomNo', e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label htmlFor="eu-phone" className="block text-xs font-medium text-stone-600">
                  Phone Number (Optional)
                </label>
                <input
                  id="eu-phone"
                  type="tel"
                  placeholder="+91 98765 43210"
                  value={form.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-stone-600">Dietary Preference (Optional)</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <GlassChips
                  ariaLabel="Edit dietary preference"
                  size="sm"
                  options={DIET_CHIPS}
                  value={form.dietPreference}
                  onChange={(val) => updateField('dietPreference', val)}
                />
                {form.dietPreference && (
                  <button
                    type="button"
                    onClick={() => updateField('dietPreference', '')}
                    className="pw-press rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                  >
                    × Clear
                  </button>
                )}
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={requestClose}
                disabled={saving}
                className={`min-h-[42px] px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`min-h-[42px] px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </>
      )}
    </ModalShell>
  );
}

export function ResetUserPasswordModal({ user, onReset, onClose }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event, requestClose) => {
    event.preventDefault();
    setError('');
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      setError('Password must be at most 72 bytes.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      await onReset(user.id, {
        new_password: newPassword,
        confirm_new_password: confirmPassword,
      });
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not reset password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell ariaLabelledBy="reset-pw-title" maxWidth="max-w-md" onClose={onClose}>
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="reset-pw-title"
                className="pw-heading flex items-center gap-2 text-lg font-bold text-stone-900"
              >
                <KeyRound className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Reset Password
              </h2>
              <p className="mt-0.5 truncate text-xs text-stone-600">
                {user.name} · {user.email}
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close password reset modal"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
            Sets a new login password immediately without needing the old one — works even if the
            student previously updated their password.
          </p>

          <form onSubmit={(e) => handleSubmit(e, requestClose)} noValidate className="mt-4 space-y-3.5">
            <PasswordInput
              id="rp-new"
              label="New Password"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="Minimum 6 characters"
              autoComplete="new-password"
              required
              minLength={6}
            />

            <PasswordInput
              id="rp-confirm"
              label="Confirm New Password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              required
              minLength={6}
            />

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={requestClose}
                disabled={saving}
                className={`min-h-[42px] px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`min-h-[42px] px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {saving ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </>
      )}
    </ModalShell>
  );
}

export function DeleteUserModal({ user, onConfirm, onClose }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const balancePaise =
    user.role === 'day_scholar'
      ? Number(user.canteen_balance_paise || 0)
      : Number(user.wallet_balance_paise || 0);
  const hasBalance = balancePaise > 0;

  const handleConfirm = async (requestClose) => {
    if (hasBalance) return;
    setDeleting(true);
    setError('');
    try {
      await onConfirm(user.id);
      requestClose();
    } catch (err) {
      setError(err.message || 'Could not delete account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ModalShell ariaLabelledBy="del-user-title" maxWidth="max-w-md" onClose={onClose}>
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 id="del-user-title" className="pw-heading text-lg font-bold text-stone-900">
                  Delete Account?
                </h2>
                <p className="text-xs text-stone-600">{ROLE_LABELS[user.role] || user.role}</p>
              </div>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close delete confirmation"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-sm">
            <p className="font-semibold text-stone-900">{user.name}</p>
            <p className="text-xs text-stone-600">{user.email}</p>
            <p className="mt-1 font-mono text-xs font-semibold text-stone-700">
              {user.student_id || `USR-${user.id}`} · Balance: {formatRupeesFromPaise(balancePaise)}
            </p>
          </div>

          {hasBalance ? (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
            >
              Deletion blocked: this account has a wallet balance of{' '}
              <strong>{formatRupeesFromPaise(balancePaise)}</strong>. Freeze the account instead or
              settle the balance to ₹0 first.
            </p>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-rose-800">
              This permanently removes the account along with its meal preferences, passes, requests,
              and complaints, and immediately invalidates their login session. This cannot be undone.
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={requestClose}
              disabled={deleting}
              className={`min-h-[42px] px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleConfirm(requestClose)}
              disabled={deleting || hasBalance}
              className="pw-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-rose-600 px-5 text-sm font-semibold text-white shadow-xs hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {deleting ? 'Deleting...' : 'Delete Account'}
            </button>
          </div>
        </>
      )}
    </ModalShell>
  );
}
