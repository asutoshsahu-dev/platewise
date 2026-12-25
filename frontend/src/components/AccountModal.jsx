import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Leaf, Lock, LogOut, RotateCcw, Save, Shield, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api';
import { invalidateCache } from '../cache';
import { useToast } from '../context/ToastContext';
import {
  DEFAULT_DEAN_DASHBOARD_PREFS,
  loadDeanDashboardPrefs,
  resetDeanDashboardPrefs,
  saveDeanDashboardPrefs,
} from '../deanPrefs';
import { DIET_PREFERENCE_OPTIONS, ROLE_LABELS } from '../format';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassSegmented,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';
import { PasswordInput } from './PasswordInput';

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getDietLabel(val) {
  const match = DIET_PREFERENCE_OPTIONS.find((o) => o.value === val);
  return match?.label || val || 'Not set';
}

const DEAN_NOTIF_ITEMS = [
  {
    key: 'urgent_grievances',
    label: 'Urgent grievance alerts',
    desc: 'Urgent complaints and escalations (no student PII).',
  },
  {
    key: 'overdue_grievances',
    label: 'Overdue grievance alerts',
    desc: 'Issues unresolved past the 7-day SLA.',
  },
  {
    key: 'kitchen_hygiene',
    label: 'Kitchen hygiene alerts',
    desc: 'Inspections marked Attention Needed.',
  },
  {
    key: 'food_safety',
    label: 'Food safety alerts',
    desc: 'Storage temp, water, allergen flags & expiring pantry items.',
  },
  {
    key: 'institutional_updates',
    label: 'Important institutional updates',
    desc: 'Resolved grievances & surplus food donation alerts.',
  },
];

const DEAN_RANGE_OPTIONS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export function AccountModal({ token, user, onUserUpdated, onLogout, onClose }) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const isDean = user.role === 'dean';
  const isStudent = user.role === 'student';

  const [name, setName] = useState(user.name || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [dietPreference, setDietPreference] = useState(user.diet_preference || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState(null);
  const [nextMealCutoffNote, setNextMealCutoffNote] = useState('');

  // Dean device-local dashboard preferences (explicitly labeled as device-local)
  const [initialDeanDashPrefs, setInitialDeanDashPrefs] = useState(() =>
    isDean ? loadDeanDashboardPrefs(user.id) : DEFAULT_DEAN_DASHBOARD_PREFS,
  );
  const [deanDashPrefs, setDeanDashPrefs] = useState(() =>
    isDean ? loadDeanDashboardPrefs(user.id) : DEFAULT_DEAN_DASHBOARD_PREFS,
  );
  const [confirmResetPrefs, setConfirmResetPrefs] = useState(false);

  // Dean server-synced notification preferences
  const [deanNotifLoaded, setDeanNotifLoaded] = useState(false);
  const [deanNotifLoading, setDeanNotifLoading] = useState(isDean);
  const [deanNotifError, setDeanNotifError] = useState('');
  const [initialDeanNotif, setInitialDeanNotif] = useState(null);
  const [deanNotif, setDeanNotif] = useState({
    urgent_grievances: true,
    overdue_grievances: true,
    kitchen_hygiene: true,
    food_safety: true,
    institutional_updates: true,
  });

  // Manager operational settings synced with Complaints & Care / PDF headers / Donate Food modal
  const [opsLoaded, setOpsLoaded] = useState(false);
  const [initialOps, setInitialOps] = useState(null);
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
  const [confirmSignOutAll, setConfirmSignOutAll] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [noShowStats, setNoShowStats] = useState(null);

  const loadDeanNotifPrefs = (signal) => {
    setDeanNotifLoading(true);
    setDeanNotifError('');
    return api
      .getDeanNotificationPrefs(token, { signal })
      .then((data) => {
        if (signal?.aborted || !data) return;
        const normalized = {
          urgent_grievances: data.urgent_grievances !== false,
          overdue_grievances: data.overdue_grievances !== false,
          kitchen_hygiene: data.kitchen_hygiene !== false,
          food_safety: data.food_safety !== false,
          institutional_updates: data.institutional_updates !== false,
        };
        setDeanNotif(normalized);
        setInitialDeanNotif(normalized);
        setDeanNotifLoaded(true);
      })
      .catch((err) => {
        if (signal?.aborted || err?.name === 'AbortError') return;
        setDeanNotifError(err.message || 'Could not load notification preferences.');
      })
      .finally(() => {
        if (!signal?.aborted) setDeanNotifLoading(false);
      });
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (isStudent) {
      api
        .getNoShowStats(token)
        .then((data) => {
          if (active) setNoShowStats(data);
        })
        .catch(() => {});
    }
    if (isDean) {
      loadDeanNotifPrefs(controller.signal);
    }
    if (isManager) {
      api
        .getComplaintContacts(token)
        .then((data) => {
          if (!active || !data) return;
          const loadedOps = {
            mess_name: data.mess_name || 'Main Hostel Mess',
            default_pickup_gate: data.default_pickup_gate || 'Dining Hall Gate 1',
            chief_warden_name: data.chief_warden_name || '',
            chief_warden_phone: data.chief_warden_phone || '',
            chief_warden_email: data.chief_warden_email || '',
            notify_7day_escalations: data.notify_7day_escalations !== false,
            notify_new_complaints: data.notify_new_complaints !== false,
            notify_topup_requests: data.notify_topup_requests !== false,
          };
          setOps(loadedOps);
          setInitialOps(loadedOps);
          setOpsLoaded(true);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, isStudent, isManager, isDean]);

  const isDirty = useMemo(() => {
    if (isDean) {
      if ((name.trim() || '') !== (user.name || '').trim()) return true;
      if ((phone.trim() || '') !== (user.phone || '').trim()) return true;
      if (
        deanDashPrefs.defaultRange !== initialDeanDashPrefs.defaultRange ||
        deanDashPrefs.rememberView !== initialDeanDashPrefs.rememberView
      ) {
        return true;
      }
      if (
        deanNotifLoaded &&
        initialDeanNotif &&
        JSON.stringify(deanNotif) !== JSON.stringify(initialDeanNotif)
      ) {
        return true;
      }
      return false;
    }
    if (isManager) {
      if ((name.trim() || '') !== (user.name || '').trim()) return true;
      if ((phone.trim() || '') !== (user.phone || '').trim()) return true;
      if (opsLoaded && initialOps && JSON.stringify(ops) !== JSON.stringify(initialOps)) return true;
      return false;
    }
    if ((phone.trim() || '') !== (user.phone || '').trim()) return true;
    if ((dietPreference || '') !== (user.diet_preference || '')) return true;
    return false;
  }, [
    isDean,
    isManager,
    name,
    phone,
    dietPreference,
    user,
    opsLoaded,
    initialOps,
    ops,
    deanDashPrefs,
    initialDeanDashPrefs,
    deanNotifLoaded,
    initialDeanNotif,
    deanNotif,
  ]);

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    if (!isDirty) return;
    setProfileNotice(null);
    setNextMealCutoffNote('');
    if ((isManager || isDean) && !name.trim()) {
      setProfileNotice({ tone: 'rose', text: 'Full name cannot be blank.' });
      return;
    }
    const dietChanged = !isManager && !isDean && (dietPreference || '') !== (user.diet_preference || '');
    setSavingProfile(true);
    try {
      if (isDean) {
        const profileChanged =
          (name.trim() || '') !== (user.name || '').trim() ||
          (phone.trim() || '') !== (user.phone || '').trim();
        const notifChanged =
          deanNotifLoaded &&
          initialDeanNotif &&
          JSON.stringify(deanNotif) !== JSON.stringify(initialDeanNotif);
        const dashChanged =
          deanDashPrefs.defaultRange !== initialDeanDashPrefs.defaultRange ||
          deanDashPrefs.rememberView !== initialDeanDashPrefs.rememberView;

        if (profileChanged) {
          const updated = await api.updateProfile(token, {
            name: name.trim(),
            phone: phone.trim() || null,
          });
          onUserUpdated(updated);
        }
        if (notifChanged) {
          const savedNotif = await api.updateDeanNotificationPrefs(token, deanNotif);
          const normalized = {
            urgent_grievances: savedNotif.urgent_grievances !== false,
            overdue_grievances: savedNotif.overdue_grievances !== false,
            kitchen_hygiene: savedNotif.kitchen_hygiene !== false,
            food_safety: savedNotif.food_safety !== false,
            institutional_updates: savedNotif.institutional_updates !== false,
          };
          setDeanNotif(normalized);
          setInitialDeanNotif(normalized);
          invalidateCache('api:notifications');
        }
        if (dashChanged) {
          const savedDash = saveDeanDashboardPrefs(user.id, {
            defaultRange: deanDashPrefs.defaultRange,
            rememberView: deanDashPrefs.rememberView,
            ...(deanDashPrefs.rememberView ? {} : { lastView: 'overview' }),
          });
          setDeanDashPrefs(savedDash);
          setInitialDeanDashPrefs(savedDash);
        }
        const msg = notifChanged
          ? 'Settings saved — notification preferences synced to your account.'
          : dashChanged && !profileChanged
            ? 'Dashboard preferences saved on this device.'
            : 'Institutional settings saved successfully.';
        setProfileNotice({ tone: 'emerald', text: msg });
        showToast({ tone: 'emerald', text: msg });
        return;
      }

      const profilePayload = isManager
        ? { name: name.trim(), phone: phone.trim() || null }
        : { phone: phone.trim() || null, diet_preference: dietPreference || null };

      const updated = await api.updateProfile(token, profilePayload);
      onUserUpdated(updated);
      invalidateCache('prep-board');
      invalidateCache('prep-summary');
      invalidateCache('api:manager:today-prep');
      invalidateCache('api:manager:users:');
      invalidateCache('managed-users');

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
        setInitialOps({ ...ops });
      }

      if (dietChanged && isStudent) {
        const label = getDietLabel(dietPreference);
        const msg = dietPreference
          ? `Preference updated to ${label} — shared with Kitchen Console`
          : 'Dietary preference cleared — shared with Kitchen Console';
        setProfileNotice({ tone: 'emerald', text: msg });
        showToast({ tone: 'emerald', text: msg });
        // If today's current/next meal is past cutoff, inform student it takes effect from next open meal.
        api
          .getUpcomingMeals(token)
          .then((upcoming) => {
            if (Array.isArray(upcoming) && upcoming.some((m) => m.is_locked && !m.is_ended)) {
              setNextMealCutoffNote('Saved — applies starting from the next open meal.');
            }
          })
          .catch(() => {});
      } else {
        setProfileNotice({ tone: 'emerald', text: 'Settings saved successfully.' });
        showToast({ tone: 'emerald', text: 'Settings saved successfully.' });
      }
    } catch (err) {
      setProfileNotice({ tone: 'rose', text: err.message || 'Could not update settings.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleResetDeanPrefs = () => {
    const defaults = resetDeanDashboardPrefs(user.id);
    setDeanDashPrefs(defaults);
    setInitialDeanDashPrefs(defaults);
    setConfirmResetPrefs(false);
    setProfileNotice({
      tone: 'emerald',
      text: 'Dashboard preferences reset to defaults on this device.',
    });
    showToast({ tone: 'stone', text: 'Dashboard preferences reset to defaults.' });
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

  const dietOptions = DIET_PREFERENCE_OPTIONS.filter((opt) => opt.value);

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
          {/* Profile Header with Circular Initials Avatar */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <div
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-base font-extrabold tracking-wide text-white shadow-xs"
              >
                {getInitials(user.name)}
              </div>
              <div className="min-w-0">
                <h2
                  id="account-modal-title"
                  className="pw-heading truncate text-lg font-bold text-stone-900"
                >
                  {user.name}
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  {user.student_id && (
                    <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                      ID: {user.student_id}
                    </span>
                  )}
                  <span className="rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-700">
                    {ROLE_LABELS[user.role] || user.role}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-stone-500">{user.email}</p>
              </div>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close account modal"
              className="pw-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {isStudent && noShowStats && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs text-stone-700">
              <Leaf className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
              <span className="tabular-nums">
                <strong>{noShowStats.no_show_count}</strong> missed{' '}
                {noShowStats.no_show_count === 1 ? 'meal' : 'meals'} this month · ~
                <strong>{noShowStats.estimated_waste_kg} kg</strong> food waste
              </span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
            {/* Institutional Profile for Dean / Principal */}
            {isDean ? (
              <>
                <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                    Profile
                  </p>
                  <div>
                    <label htmlFor="acc-name" className="block text-xs font-medium text-stone-700">
                      Full Name
                    </label>
                    <input
                      id="acc-name"
                      type="text"
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                    />
                  </div>
                  <div className="space-y-3">
                    <div>
                      <span className="block text-xs font-medium text-stone-700">
                        Official Email
                      </span>
                      <p className="mt-1 flex min-h-[42px] items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-medium text-stone-600">
                        <Lock className="h-3 w-3 shrink-0 text-stone-400" aria-hidden="true" />
                        <span className="break-all">{user.email}</span>
                      </p>
                    </div>
                    <div>
                      <span className="block text-xs font-medium text-stone-700">
                        Designation
                      </span>
                      <p className="mt-1 flex min-h-[42px] items-center rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-stone-700">
                        Dean / Principal
                      </p>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="acc-phone" className="block text-xs font-medium text-stone-700">
                      Contact Number
                    </label>
                    <input
                      id="acc-phone"
                      type="tel"
                      maxLength={30}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                    />
                  </div>
                  <p className="flex items-center gap-1.5 border-t border-stone-100 pt-2 text-[11px] text-stone-500">
                    <Lock className="h-3 w-3 shrink-0 text-stone-400" aria-hidden="true" />
                    Official email and designation are managed by institutional administration.
                  </p>
                </div>

                {/* Dashboard Preferences (Device-local) */}
                <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      Dashboard Preferences
                    </p>
                    {!confirmResetPrefs ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResetPrefs(true)}
                        className="pw-press inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Reset
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleResetDeanPrefs}
                          className="pw-press rounded-full border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Confirm Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetPrefs(false)}
                          className="pw-press rounded-full border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-100"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-stone-700">
                      Default Reporting Period
                    </p>
                    <GlassSegmented
                      ariaLabel="Default reporting period"
                      size="sm"
                      fullWidth
                      value={deanDashPrefs.defaultRange}
                      onChange={(val) =>
                        setDeanDashPrefs((prev) => ({ ...prev, defaultRange: val }))
                      }
                      options={DEAN_RANGE_OPTIONS}
                    />
                  </div>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-stone-700">
                    <input
                      type="checkbox"
                      checked={Boolean(deanDashPrefs.rememberView)}
                      onChange={(e) =>
                        setDeanDashPrefs((prev) => ({ ...prev, rememberView: e.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 text-emerald-600 accent-emerald-600 focus:ring-emerald-500"
                    />
                    <span>
                      <span className="block font-semibold text-stone-800">
                        Remember preferred dashboard view
                      </span>
                      <span className="block text-[11px] text-stone-500">
                        Reopen your last-used tab (Overview, Calculator, Compare, or Audit).
                      </span>
                    </span>
                  </label>
                  <p className="text-[11px] text-stone-500">
                    Saved on this device only (browser storage).
                  </p>
                </div>

                {/* Notification Preferences (Server-synced, enforced on alert bell) */}
                <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
                    <Bell className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    Notification Preferences
                  </p>
                  {deanNotifLoading ? (
                    <div className="space-y-2 py-1" role="status" aria-label="Loading preferences">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-stone-200/70" />
                      <div className="h-4 w-2/3 animate-pulse rounded bg-stone-200/70" />
                      <div className="h-4 w-4/5 animate-pulse rounded bg-stone-200/70" />
                    </div>
                  ) : deanNotifError ? (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                    >
                      <span>{deanNotifError}</span>
                      <button
                        type="button"
                        onClick={() => loadDeanNotifPrefs()}
                        className="shrink-0 font-semibold underline"
                      >
                        Retry
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {DEAN_NOTIF_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex cursor-pointer items-start gap-2.5 text-stone-700"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(deanNotif[item.key])}
                            onChange={(e) =>
                              setDeanNotif((prev) => ({ ...prev, [item.key]: e.target.checked }))
                            }
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 text-emerald-600 accent-emerald-600 focus:ring-emerald-500"
                          />
                          <span>
                            <span className="block font-semibold text-stone-800">{item.label}</span>
                            <span className="block text-[11px] text-stone-500">{item.desc}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  <p className="border-t border-stone-100 pt-2 text-[11px] text-stone-500">
                    Synced to your account — filters your in-app alert bell (no student PII included).
                  </p>
                </div>
              </>
            ) : isManager ? (
              <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
                <label htmlFor="acc-name" className="block text-xs font-semibold text-stone-700">
                  Full Name
                </label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3.5">
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <span className="block text-[11px] font-medium text-stone-500">Full Name</span>
                    <span className="mt-0.5 block truncate font-semibold text-stone-900">
                      {user.name}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-stone-500">Student ID</span>
                    <span className="mt-0.5 block font-mono font-semibold text-stone-900">
                      {user.student_id || (
                        <span className="font-sans font-normal text-stone-400">Not assigned</span>
                      )}
                    </span>
                  </div>
                  {isStudent && (
                    <>
                      <div>
                        <span className="block text-[11px] font-medium text-stone-500">
                          Hostel Block
                        </span>
                        <span className="mt-0.5 block font-semibold text-stone-900">
                          {user.hostel_block || (
                            <span className="font-normal text-stone-400">Not assigned</span>
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px] font-medium text-stone-500">
                          Room No
                        </span>
                        <span className="mt-0.5 block font-semibold text-stone-900">
                          {user.room_no || (
                            <span className="font-normal text-stone-400">Not assigned</span>
                          )}
                        </span>
                      </div>
                    </>
                  )}
                </div>
                <p className="mt-3 flex items-center gap-1.5 border-t border-stone-200/70 pt-2 text-[11px] text-stone-500">
                  <Lock className="h-3 w-3 shrink-0 text-stone-400" aria-hidden="true" />
                  Managed by Mess Office.
                </p>
              </div>
            )}

            {/* Contact & Dietary Section (Student / Day Scholar / Manager) */}
            {!isDean && (
              <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Contact &amp; Dietary
                </p>
                <div>
                  <label htmlFor="acc-phone" className="block text-xs font-medium text-stone-700">
                    Phone Number
                  </label>
                  <input
                    id="acc-phone"
                    type="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums"
                  />
                </div>

                {!isManager && (
                  <div>
                    <p className="text-xs font-medium text-stone-700">Dietary Preference</p>
                    <div
                      role="radiogroup"
                      aria-label="Dietary preference"
                      className="mt-2 flex flex-wrap gap-2"
                    >
                      {dietOptions.map((opt) => {
                        const active = dietPreference === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() =>
                              setDietPreference((prev) => (prev === opt.value ? '' : opt.value))
                            }
                            className={`pw-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                              active
                                ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                                : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800'
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                            {opt.value === 'jain' ? 'Jain' : opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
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
              <div
                role={profileNotice.tone === 'rose' ? 'alert' : 'status'}
                className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                  profileNotice.tone === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                <p>{profileNotice.text}</p>
                {nextMealCutoffNote && (
                  <p className="mt-1 text-[11px] font-normal text-emerald-700">
                    {nextMealCutoffNote}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={savingProfile || !isDirty}
              className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {savingProfile ? 'Saving...' : 'Save Settings'}
            </button>
          </form>

          {/* Security Section */}
          <div className="mt-5 rounded-xl border border-stone-200 bg-white p-3.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
              Security — Change Password
            </h3>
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
              {(isManager || isDean) && (
                confirmSignOutAll ? (
                  <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                    <p className="text-xs font-medium text-rose-800">
                      Sign out of all active browsers and devices for this account?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loggingOutAll}
                        onClick={() => handleSignOutAll(requestClose)}
                        className={`inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 px-3 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                      >
                        {loggingOutAll ? 'Signing out…' : 'Confirm Sign Out All'}
                      </button>
                      <button
                        type="button"
                        disabled={loggingOutAll}
                        onClick={() => setConfirmSignOutAll(false)}
                        className={`min-h-[36px] px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={loggingOutAll}
                    onClick={() => setConfirmSignOutAll(true)}
                    className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                  >
                    <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign Out All Devices
                  </button>
                )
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
