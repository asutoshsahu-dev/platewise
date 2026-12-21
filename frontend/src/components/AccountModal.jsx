import { useEffect, useState } from 'react';
import { Leaf, LogOut, Save, UserCircle2, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { DIET_PREFERENCE_OPTIONS, ROLE_LABELS } from '../format';
import { GlassChips, SEMANTIC_GREEN_SUBMIT_CLS, SEMANTIC_RED_BTN_CLS } from './GlassControls';
import { ModalShell } from './ModalShell';
import { PasswordInput } from './PasswordInput';

export function AccountModal({ token, user, onUserUpdated, onLogout, onClose }) {
  const { showToast } = useToast();
  const [name, setName] = useState(user.name || '');
  const [hostelBlock, setHostelBlock] = useState(user.hostel_block || '');
  const [roomNo, setRoomNo] = useState(user.room_no || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [dietPreference, setDietPreference] = useState(user.diet_preference || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdNotice, setPwdNotice] = useState(null);
  const [noShowStats, setNoShowStats] = useState(null);

  useEffect(() => {
    if (user.role !== 'student') return undefined;
    let active = true;
    api
      .getNoShowStats(token)
      .then((data) => {
        if (active) setNoShowStats(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, user.role]);

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    setProfileNotice(null);
    if (!name.trim()) {
      setProfileNotice({ tone: 'rose', text: 'Name cannot be blank.' });
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await api.updateProfile(token, {
        name: name.trim(),
        hostel_block: hostelBlock.trim() || null,
        room_no: roomNo.trim() || null,
        phone: phone.trim() || null,
        diet_preference: dietPreference || null,
      });
      onUserUpdated(updated);
      setProfileNotice({ tone: 'emerald', text: 'Profile updated successfully.' });
      showToast({ tone: 'emerald', text: 'Profile updated successfully.' });
    } catch (err) {
      setProfileNotice({ tone: 'rose', text: err.message || 'Could not update profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const pwdMismatch =
    confirmNewPassword.length > 0 && confirmNewPassword !== newPassword
      ? 'New passwords do not match.'
      : '';
  const pwdMatch =
    !pwdMismatch &&
    confirmNewPassword.length > 0 &&
    newPassword.length >= 6 &&
    confirmNewPassword === newPassword
      ? 'Passwords match.'
      : '';

  const handleChangePassword = async (event) => {
    event.preventDefault();
    setPwdNotice(null);
    if (newPassword.length < 6) {
      setPwdNotice({ tone: 'rose', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwdNotice({ tone: 'rose', text: 'New passwords do not match.' });
      return;
    }
    setSavingPwd(true);
    try {
      await api.changePassword(token, {
        current_password: currentPassword,
        new_password: newPassword,
        confirm_new_password: confirmNewPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwdNotice({ tone: 'emerald', text: 'Password updated successfully.' });
      showToast({ tone: 'emerald', text: 'Password updated successfully.' });
    } catch (err) {
      setPwdNotice({ tone: 'rose', text: err.message || 'Could not change password.' });
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="account-modal-title"
      maxWidth="max-w-md"
      backdropClassName="bg-stone-950/60"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <UserCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Account Settings
              </p>
              <h2
                id="account-modal-title"
                className="pw-heading mt-0.5 text-lg font-bold text-stone-900"
              >
                {user.name}
              </h2>
              <p className="text-xs text-stone-600">
                {user.email} ·{' '}
                <span className="font-medium text-stone-800">
                  {ROLE_LABELS[user.role] || user.role}
                </span>
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close account modal"
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${SEMANTIC_RED_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {user.role === 'student' && noShowStats && (
            <div className="animate-fade-in-up mt-4 flex items-center gap-2 rounded-full border border-stone-200/80 bg-stone-50 px-3.5 py-2 text-xs text-stone-700">
              <Leaf className="h-3.5 w-3.5 shrink-0 text-stone-500" aria-hidden="true" />
              <span className="tabular-nums">
                <strong>{noShowStats.no_show_count}</strong> missed{' '}
                {noShowStats.no_show_count === 1 ? 'meal' : 'meals'} this month · ~
                <strong>{noShowStats.estimated_waste_kg} kg</strong> food waste
              </span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="acc-name" className="block text-sm font-medium text-stone-700">
                Full Name
              </label>
              <input
                id="acc-name"
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
              />
            </div>

            {user.role === 'student' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="acc-block" className="block text-sm font-medium text-stone-700">
                    Hostel Block
                  </label>
                  <input
                    id="acc-block"
                    type="text"
                    maxLength={30}
                    value={hostelBlock}
                    onChange={(e) => setHostelBlock(e.target.value)}
                    placeholder="Block A"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="acc-room" className="block text-sm font-medium text-stone-700">
                    Room No
                  </label>
                  <input
                    id="acc-room"
                    type="text"
                    maxLength={20}
                    value={roomNo}
                    onChange={(e) => setRoomNo(e.target.value)}
                    placeholder="204"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="acc-phone" className="block text-sm font-medium text-stone-700">
                Phone Number
              </label>
              <input
                id="acc-phone"
                type="tel"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
              />
            </div>

            <div>
              <p className="block text-sm font-medium text-stone-700">Dietary Preference</p>
              <GlassChips
                ariaLabel="Dietary preference"
                value={dietPreference}
                onChange={setDietPreference}
                clearLabel="Clear"
                options={DIET_PREFERENCE_OPTIONS.filter((opt) => opt.value).map((opt) => ({
                  value: opt.value,
                  label: opt.value === 'jain' ? 'Jain' : opt.label,
                }))}
                className="mt-2"
              />
            </div>

            {profileNotice && (
              <p
                role={profileNotice.tone === 'rose' ? 'alert' : 'status'}
                className={`animate-fade-in-up rounded-xl border px-3 py-2 text-xs font-medium ${
                  profileNotice.tone === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {profileNotice.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {savingProfile ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </form>

          <div className="mt-6 border-t border-stone-200 pt-5">
            <h3 className="text-sm font-semibold text-stone-900">Change Password</h3>
            <form onSubmit={handleChangePassword} noValidate className="mt-3 space-y-3">
                <PasswordInput
                  id="acc-cur-pwd"
                  label="Current Password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <PasswordInput
                  id="acc-new-pwd"
                  label="New Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={6}
                  autoComplete="new-password"
                />
                <PasswordInput
                  id="acc-conf-pwd"
                  label="Confirm New Password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  minLength={6}
                  autoComplete="new-password"
                  error={pwdMismatch}
                  success={pwdMatch}
                />
                {pwdNotice && (
                  <p
                    role={pwdNotice.tone === 'rose' ? 'alert' : 'status'}
                    className={`animate-fade-in-up rounded-xl border px-3 py-2 text-xs font-medium ${
                      pwdNotice.tone === 'emerald'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    {pwdNotice.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={savingPwd}
                  className={`min-h-[44px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  {savingPwd ? 'Updating...' : 'Update Password'}
                </button>
              </form>
          </div>

          {onLogout && (
            <div className="mt-5 border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  requestClose();
                  onLogout();
                }}
                className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_RED_BTN_CLS}`}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
}
