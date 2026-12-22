import { useEffect, useState } from 'react';
import { Leaf, LogOut, Save, Shield, UserCircle2, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { DIET_PREFERENCE_OPTIONS, ROLE_LABELS } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';
import { PasswordInput } from './PasswordInput';

export function AccountModal({ token, user, onUserUpdated, onLogout, onClose }) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const isStudent = user.role === 'student';

  const [name, setName] = useState(user.name || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [dietPreference, setDietPreference] = useState(user.diet_preference || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState(null);

  // Manager operational settings synced with Complaints & Care / PDF headers / Donate Food modal
  const [opsLoaded, setOpsLoaded] = useState(false);
  const [ops, setOps] = useState({
    mess_name: 'Main Hostel Mess',
    default_pickup_gate: 'Dining Hall Gate 1',
    chief_warden_name: '',
    chief_warden_phone: '',
    chief_warden_email: '',
    notify_7day_escalations: true,
    notify_new_complaints: true,
    notify_topup_requests: true,
  });

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdNotice, setPwdNotice] = useState(null);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [noShowStats, setNoShowStats] = useState(null);

  useEffect(() => {
    let active = true;
    if (isStudent) {
      api
        .getNoShowStats(token)
        .then((data) => {
          if (active) setNoShowStats(data);
        })
        .catch(() => {});
    }
    if (isManager) {
      api
        .getComplaintContacts(token)
        .then((data) => {
          if (!active || !data) return;
          setOps({
            mess_name: data.mess_name || 'Main Hostel Mess',
            default_pickup_gate: data.default_pickup_gate || 'Dining Hall Gate 1',
            chief_warden_name: data.chief_warden_name || '',
            chief_warden_phone: data.chief_warden_phone || '',
            chief_warden_email: data.chief_warden_email || '',
            notify_7day_escalations: data.notify_7day_escalations !== false,
            notify_new_complaints: data.notify_new_complaints !== false,
            notify_topup_requests: data.notify_topup_requests !== false,
          });
          setOpsLoaded(true);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [token, isStudent, isManager]);

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    setProfileNotice(null);
    if (isManager && !name.trim()) {
      setProfileNotice({ tone: 'rose', text: 'Name cannot be blank.' });
      return;
    }
    setSavingProfile(true);
    try {
      const profilePayload = isManager
        ? { name: name.trim(), phone: phone.trim() || null }
        : { phone: phone.trim() || null, diet_preference: dietPreference || null };

      const updated = await api.updateProfile(token, profilePayload);
      onUserUpdated(updated);

      if (isManager && opsLoaded) {
        await api.updateComplaintContacts(token, {
          mess_name: ops.mess_name.trim() || 'Main Hostel Mess',
          default_pickup_gate: ops.default_pickup_gate.trim() || 'Dining Hall Gate 1',
          ...(ops.chief_warden_name.trim() ? { chief_warden_name: ops.chief_warden_name.trim() } : {}),
          chief_warden_phone: ops.chief_warden_phone.trim() || null,
          chief_warden_email: ops.chief_warden_email.trim() || null,
          notify_7day_escalations: Boolean(ops.notify_7day_escalations),
          notify_new_complaints: Boolean(ops.notify_new_complaints),
          notify_topup_requests: Boolean(ops.notify_topup_requests),
        });
      }

      setProfileNotice({ tone: 'emerald', text: 'Settings saved successfully.' });
      showToast({ tone: 'emerald', text: 'Settings saved successfully.' });
    } catch (err) {
      setProfileNotice({ tone: 'rose', text: err.message || 'Could not update settings.' });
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

  const handleSignOutAll = async (requestClose) => {
    setLoggingOutAll(true);
    try {
      await api.logoutAllDevices(token);
      showToast({ tone: 'emerald', text: 'Signed out of all devices.' });
      requestClose();
      onLogout?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not sign out all devices.' });
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="account-modal-title"
      maxWidth="max-w-md"
      backdropClassName="bg-stone-950/60"
      panelClassName="pw-scrollbar max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
    >
      {({ requestClose, closeBtnRef }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <UserCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Account Settings
              </p>
              <h2 id="account-modal-title" className="pw-heading mt-0.5 text-lg font-bold text-stone-900">
                {user.name}
              </h2>
              {user.student_id && (
                <p className="font-mono text-xs font-semibold text-emerald-800">
                  ID: {user.student_id}
                </p>
              )}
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
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {isStudent && noShowStats && (
            <div className="mt-4 flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs text-stone-700">
              <Leaf className="h-3.5 w-3.5 shrink-0 text-stone-500" aria-hidden="true" />
              <span className="tabular-nums">
                <strong>{noShowStats.no_show_count}</strong> missed{' '}
                {noShowStats.no_show_count === 1 ? 'meal' : 'meals'} this month · ~
                <strong>{noShowStats.estimated_waste_kg} kg</strong> food waste
              </span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="mt-5 space-y-3.5">
            {isManager ? (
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
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 px-3 text-sm"
                />
              </div>
            ) : (
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-stone-500">Full Name</span>
                  <span className="font-semibold text-stone-800">{user.name}</span>
                </div>
                {isStudent && (
                  <div className="grid grid-cols-2 gap-2 border-t border-stone-200/70 pt-2 text-xs">
                    <div>
                      <span className="block text-stone-500">Hostel Block</span>
                      <span className="font-semibold text-stone-800">{user.hostel_block || '—'}</span>
                    </div>
                    <div>
                      <span className="block text-stone-500">Room No</span>
                      <span className="font-semibold text-stone-800">{user.room_no || '—'}</span>
                    </div>
                  </div>
                )}
                <p className="border-t border-stone-200/70 pt-1.5 text-[11px] text-stone-500">
                  Ask the Mess Manager to update your name, ID, block, or room.
                </p>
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
                className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 px-3 text-sm tabular-nums"
              />
            </div>

            {!isManager && (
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
            )}

            {isManager && opsLoaded && (
              <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                  <Shield className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Mess Operations &amp; Escalation
                </p>
                <div>
                  <label htmlFor="ops-mess-name" className="block text-xs font-medium text-stone-600">
                    Mess / Canteen Name
                  </label>
                  <input
                    id="ops-mess-name"
                    type="text"
                    maxLength={120}
                    value={ops.mess_name}
                    onChange={(e) => setOps((p) => ({ ...p, mess_name: e.target.value }))}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-200 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ops-gate" className="block text-xs font-medium text-stone-600">
                    Default Pickup Gate
                  </label>
                  <input
                    id="ops-gate"
                    type="text"
                    maxLength={160}
                    value={ops.default_pickup_gate}
                    onChange={(e) => setOps((p) => ({ ...p, default_pickup_gate: e.target.value }))}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-200 bg-white px-3 text-xs"
                  />
                </div>
                <div className="border-t border-stone-200/80 pt-2.5">
                  <p className="text-[11px] font-semibold text-stone-700">
                    Escalation Contact (Chief Warden)
                  </p>
                  <div className="mt-1.5 space-y-2">
                    <input
                      type="text"
                      aria-label="Chief Warden Name"
                      placeholder="Warden name"
                      value={ops.chief_warden_name}
                      onChange={(e) => setOps((p) => ({ ...p, chief_warden_name: e.target.value }))}
                      className="min-h-[36px] w-full rounded-lg border border-stone-200 bg-white px-3 text-xs"
                    />
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="tel"
                        aria-label="Chief Warden Phone"
                        placeholder="Phone"
                        value={ops.chief_warden_phone}
                        onChange={(e) => setOps((p) => ({ ...p, chief_warden_phone: e.target.value }))}
                        className="min-h-[36px] w-full rounded-lg border border-stone-200 bg-white px-3 text-xs"
                      />
                      <input
                        type="email"
                        aria-label="Chief Warden Email"
                        placeholder="Email"
                        value={ops.chief_warden_email}
                        onChange={(e) => setOps((p) => ({ ...p, chief_warden_email: e.target.value }))}
                        className="min-h-[36px] w-full rounded-lg border border-stone-200 bg-white px-3 text-xs"
                      />
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 border-t border-stone-200/80 pt-2.5 text-xs text-stone-700">
                  <p className="text-[11px] font-semibold text-stone-700">Notification Preferences</p>
                  {[
                    { key: 'notify_7day_escalations', label: '7-Day Escalations' },
                    { key: 'notify_new_complaints', label: 'New Complaints' },
                    { key: 'notify_topup_requests', label: 'Top-Up Requests' },
                  ].map((pref) => (
                    <label key={pref.key} className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(ops[pref.key])}
                        onChange={(e) => setOps((p) => ({ ...p, [pref.key]: e.target.checked }))}
                        className="h-4 w-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      {pref.label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {profileNotice && (
              <p
                role={profileNotice.tone === 'rose' ? 'alert' : 'status'}
                className={`rounded-xl border px-3 py-2 text-xs font-medium ${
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
              className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {savingProfile ? 'Saving...' : 'Save Settings'}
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
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${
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
                className={`min-h-[42px] w-full px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {savingPwd ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>

          {onLogout && (
            <div className="mt-5 space-y-2 border-t border-stone-200 pt-4">
              {isManager && (
                <button
                  type="button"
                  disabled={loggingOutAll}
                  onClick={() => handleSignOutAll(requestClose)}
                  className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  {loggingOutAll ? 'Signing out…' : 'Sign Out All Devices'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  requestClose();
                  onLogout();
                }}
                className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_RED_BTN_CLS}`}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
}
