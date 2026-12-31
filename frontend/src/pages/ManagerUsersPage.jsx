import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FileSpreadsheet,
  KeyRound,
  Lock,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  Snowflake,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import { ManagerMonthlyBillsPanel } from '../components/ManagerMonthlyBillsPanel';

const ImportCsvModal = lazy(() =>
  import('../components/ImportCsvModal').then((m) => ({ default: m.ImportCsvModal })),
);
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  GlassSegmented,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import {
  DeleteUserModal,
  EditUserModal,
  ResetUserPasswordModal,
} from '../components/ManageUserModals';
import { PasswordInput } from '../components/PasswordInput';
import { ListCardsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import {
  ROLE_LABELS,
  formatRupeesFromPaise,
  formatTimestamp,
  rupeesStringToPaise,
} from '../format';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const INITIAL_FORM = {
  studentId: '',
  name: '',
  email: '',
  password: '',
  role: 'student',
  hostelBlock: '',
  roomNo: '',
  phone: '',
  dietPreference: '',
  openingBalance: '0',
};

const ACCOUNT_TYPE_CHIPS = [
  { value: 'student', label: 'Hostel Student', tone: 'emerald' },
  { value: 'day_scholar', label: 'Day Scholar', tone: 'amber' },
];

const DIET_CHIPS = [
  { value: 'veg', label: 'Veg', tone: 'emerald' },
  { value: 'non_veg', label: 'Non-Veg', tone: 'rose' },
  { value: 'eggetarian', label: 'Eggetarian', tone: 'amber' },
  { value: 'jain', label: 'Jain', tone: 'emerald' },
];

const FILTER_OPTIONS = [
  { value: 'all', label: 'All', mobileLabel: 'All' },
  { value: 'student', label: 'Hostel Students', mobileLabel: 'Students' },
  { value: 'day_scholar', label: 'Day Scholars', mobileLabel: 'Scholars' },
  { value: 'manager', label: 'Managers', mobileLabel: 'Managers' },
];

function roleBadgeCls(role) {
  if (role === 'manager') return 'border-stone-300 bg-stone-900/[0.06] text-stone-800';
  if (role === 'day_scholar') return 'border-amber-500/25 bg-amber-500/12 text-amber-800';
  return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800';
}

export function ManagerUsersPage({ token }) {
  const { showToast } = useToast();
  const usersKey = userCacheKey(token, 'managed-users');
  const initialUsers = readCacheData(usersKey);
  const [users, setUsers] = useState(() => initialUsers ?? []);
  const [loading, setLoading] = useState(() => initialUsers === undefined);
  const [section, setSection] = useState('accounts'); // 'accounts' | 'bills'
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [form, setForm] = useState(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [resettingUser, setResettingUser] = useState(null);
  const [deletingUser, setDeletingUser] = useState(null);
  const [openMenuUserId, setOpenMenuUserId] = useState(null);
  const [freezingId, setFreezingId] = useState(null);
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const loadUsers = useCallback(async (signal) => {
    try {
      // Always fetch 'all' once so filter pills display live counts without extra round-trips.
      const list = await api.getManagedUsers(token, 'all', { signal });
      if (signal?.aborted) return;
      writeCache(usersKey, list);
      setUsers(list);
      if (list.length === 0) {
        setShowCreateForm(true);
      }
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      showToast({ tone: 'rose', text: err.message || 'Could not load accounts.' });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, showToast, usersKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadUsers(controller.signal);
    return () => controller.abort();
  }, [loadUsers]);

  const validate = () => {
    const errs = {};
    if (form.studentId.trim().length < 3) {
      errs.studentId = 'Enter a Student ID (min 3 characters).';
    }
    if (!form.name.trim()) {
      errs.name = 'Full name is required.';
    }
    if (!EMAIL_RE.test(form.email.trim())) {
      errs.email = 'Enter a valid email address.';
    }
    if (form.password.length < 6) {
      errs.password = 'Initial password must be at least 6 characters.';
    }
    if (form.role === 'day_scholar' && form.openingBalance.trim() !== '') {
      const paise = rupeesStringToPaise(form.openingBalance);
      if (paise === null || paise < 0 || paise > 500000) {
        errs.openingBalance = 'Enter ₹0 to ₹5,000.';
      }
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    try {
      const openingPaise =
        form.role === 'day_scholar' ? rupeesStringToPaise(form.openingBalance || '0') || 0 : 0;
      const created = await api.provisionUser(token, {
        student_id: form.studentId.trim().toUpperCase(),
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        role: form.role,
        hostel_block: form.role === 'student' ? form.hostelBlock.trim() || null : null,
        room_no: form.role === 'student' ? form.roomNo.trim() || null : null,
        phone: form.phone.trim() || null,
        diet_preference: form.dietPreference || null,
        initial_canteen_balance_paise: openingPaise,
      });
      const plainPassword = form.password;
      setCreatedCredentials({
        name: created.name,
        student_id: created.student_id,
        email: created.email,
        role: created.role,
        password: plainPassword,
      });
      setCopiedCreds(false);
      showToast({
        tone: 'emerald',
        text: `Created ${ROLE_LABELS[created.role] || created.role} account for ${created.name} (${created.student_id}).`,
      });
      setForm({ ...INITIAL_FORM, role: form.role });
      setFieldErrors({});
      setShowCreateForm(false);
      await loadUsers();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not create account.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateUser = async (userId, payload) => {
    const updated = await api.updateManagedUser(token, userId, payload);
    setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    showToast({ tone: 'emerald', text: `Updated details for ${updated.name}.` });
  };

  const handleResetPassword = async (userId, payload) => {
    const target = users.find((u) => u.id === userId);
    const res = await api.resetUserPassword(token, userId, payload);
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, must_change_password: true } : u)),
    );
    if (target) {
      setCreatedCredentials({
        name: target.name,
        student_id: target.student_id,
        email: target.email,
        role: target.role,
        password: payload.new_password,
        isReset: true,
      });
      setCopiedCreds(false);
    }
    showToast({ tone: 'emerald', text: res.message || 'Password updated successfully.' });
  };

  const handleToggleFreeze = async (targetUser) => {
    const prevUsers = users;
    const nextFrozen = !targetUser.canteen_frozen;
    // Optimistic flip with rollback on failure.
    setUsers((prev) =>
      prev.map((u) => (u.id === targetUser.id ? { ...u, canteen_frozen: nextFrozen } : u)),
    );
    setFreezingId(targetUser.id);
    try {
      const updated = await api.updateManagedUser(token, targetUser.id, {
        canteen_frozen: nextFrozen,
      });
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? updated : u)));
      showToast({
        tone: nextFrozen ? 'amber' : 'emerald',
        text: `${targetUser.name} is now ${nextFrozen ? 'Frozen (QR access blocked)' : 'Active'}.`,
      });
    } catch (err) {
      setUsers(prevUsers);
      showToast({ tone: 'rose', text: err.message || 'Could not update account status.' });
    } finally {
      setFreezingId(null);
    }
  };

  const handleDeleteUser = async (userId) => {
    const res = await api.deleteManagedUser(token, userId);
    setUsers((prev) => prev.filter((u) => u.id !== userId));
    showToast({ tone: 'emerald', text: res.message || 'Account deleted.' });
  };

  const roleCounts = useMemo(
    () => ({
      all: users.length,
      student: users.filter((u) => u.role === 'student').length,
      day_scholar: users.filter((u) => u.role === 'day_scholar').length,
      manager: users.filter((u) => u.role === 'manager').length,
    }),
    [users],
  );

  const filterOptionsWithCounts = useMemo(
    () =>
      FILTER_OPTIONS.map((opt) => ({
        value: opt.value,
        label: `${opt.label} (${roleCounts[opt.value] ?? 0})`,
        mobileLabel: `${opt.mobileLabel} (${roleCounts[opt.value] ?? 0})`,
      })),
    [roleCounts],
  );

  const filteredUsers = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.student_id || '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, debouncedSearch]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Accounts &amp; Provisioning
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {section === 'bills'
              ? 'Auto-updated attendance, wallet totals, and month-end bills for every student.'
              : 'Create, edit details, reset passwords, or delete Hostel Student and Day Scholar accounts.'}
          </p>
        </div>
        {section === 'accounts' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadUsers()}
              aria-label="Refresh accounts"
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setShowCsvImport(true)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3.5 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {showCreateForm ? 'Hide Form' : 'Create Account'}
            </button>
          </div>
        )}
      </div>

      <div className="mt-4">
        <GlassSegmented
          ariaLabel="Accounts section"
          size="sm"
          value={section}
          onChange={setSection}
          options={[
            { value: 'accounts', label: 'Accounts' },
            { value: 'bills', label: 'Monthly Bills' },
          ]}
        />
      </div>

      {section === 'bills' ? (
        <div className="animate-fade-in-up mt-5">
          <ManagerMonthlyBillsPanel token={token} />
        </div>
      ) : (
      <>

      {/* Provisioning Form */}
      {createdCredentials && (
        <div
          role="status"
          className="animate-fade-in-up mt-4 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-50/90 p-4 text-sm text-emerald-950"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-bold">
              Account ready: share these login details with {createdCredentials.name}
            </p>
            <p className="font-mono text-xs text-emerald-900">
              {ROLE_LABELS[createdCredentials.role] || createdCredentials.role} · ID:{' '}
              {createdCredentials.student_id} · Email: {createdCredentials.email} · Password:{' '}
              {createdCredentials.password}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const text = `PlateWise Login (${ROLE_LABELS[createdCredentials.role] || createdCredentials.role})\nID: ${createdCredentials.student_id}\nEmail: ${createdCredentials.email}\nPassword: ${createdCredentials.password}\nURL: ${window.location.origin}/login`;
                try {
                  await navigator.clipboard.writeText(text);
                  setCopiedCreds(true);
                  showToast({ tone: 'emerald', text: 'Login credentials copied.' });
                  setTimeout(() => setCopiedCreds(false), 1800);
                } catch {
                  showToast({ tone: 'amber', text: 'Copy manually from the banner.' });
                }
              }}
              className={`inline-flex min-h-[36px] items-center gap-1.5 px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
            >
              {copiedCreds ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Details
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCreatedCredentials(null)}
              aria-label="Dismiss credentials banner"
              className="pw-press inline-flex h-8 w-8 items-center justify-center rounded-full border border-emerald-300/70 bg-white/80 text-emerald-800 hover:bg-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <Collapsible open={showCreateForm}>
      <form
        onSubmit={handleSubmit}
        noValidate
        className="mt-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6"
      >
        <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
          <UserPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          Create Student Account
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
          Invite-only access. Self-signup is disabled.
        </p>

        <div className="mt-4">
          <p className="text-xs font-medium text-stone-600">Account Type</p>
          <GlassChips
            ariaLabel="Provisioned account type"
            options={ACCOUNT_TYPE_CHIPS}
            value={form.role}
            onChange={(val) => {
              setForm((p) => ({ ...p, role: val }));
              setFieldErrors((p) => ({ ...p, openingBalance: '' }));
            }}
            className="mt-1.5"
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="prov-sid" className="block text-xs font-medium text-stone-600">
              Student ID
            </label>
            <input
              id="prov-sid"
              type="text"
              required
              value={form.studentId}
              onChange={(e) => {
                setForm((p) => ({ ...p, studentId: e.target.value }));
                setFieldErrors((p) => ({ ...p, studentId: '' }));
              }}
              placeholder={form.role === 'day_scholar' ? 'BCS25-01 or BBA25-01' : 'BCA25-01'}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm uppercase text-stone-900"
            />
            <p className="mt-1 text-[11px] text-stone-500">Format: BCA25-01, BCS25-01, or BBA25-01</p>
            {fieldErrors.studentId && (
              <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                {fieldErrors.studentId}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="prov-name" className="block text-xs font-medium text-stone-600">
              Full Name
            </label>
            <input
              id="prov-name"
              type="text"
              required
              value={form.name}
              onChange={(e) => {
                setForm((p) => ({ ...p, name: e.target.value }));
                setFieldErrors((p) => ({ ...p, name: '' }));
              }}
              placeholder="Sanya Mishra"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
            />
            {fieldErrors.name && (
              <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                {fieldErrors.name}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="prov-email" className="block text-xs font-medium text-stone-600">
              Email Address
            </label>
            <input
              id="prov-email"
              type="email"
              required
              value={form.email}
              onChange={(e) => {
                setForm((p) => ({ ...p, email: e.target.value }));
                setFieldErrors((p) => ({ ...p, email: '' }));
              }}
              placeholder="sanya@college.edu"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
            />
            {fieldErrors.email && (
              <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div>
            <PasswordInput
              id="prov-password"
              label="Initial Password"
              value={form.password}
              onChange={(e) => {
                setForm((p) => ({ ...p, password: e.target.value }));
                setFieldErrors((p) => ({ ...p, password: '' }));
              }}
              minLength={6}
              autoComplete="new-password"
              error={fieldErrors.password}
            />
          </div>

          <div>
            <label htmlFor="prov-phone" className="block text-xs font-medium text-stone-600">
              Phone (Optional)
            </label>
            <input
              id="prov-phone"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
              placeholder="+91 98200 00000"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
            />
          </div>

          <div key={form.role} className="animate-fade-in-up">
          {form.role === 'student' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="prov-block" className="block text-xs font-medium text-stone-600">
                  Block
                </label>
                <input
                  id="prov-block"
                  type="text"
                  value={form.hostelBlock}
                  onChange={(e) => setForm((p) => ({ ...p, hostelBlock: e.target.value }))}
                  placeholder="Block A"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                />
              </div>
              <div>
                <label htmlFor="prov-room" className="block text-xs font-medium text-stone-600">
                  Room
                </label>
                <input
                  id="prov-room"
                  type="text"
                  value={form.roomNo}
                  onChange={(e) => setForm((p) => ({ ...p, roomNo: e.target.value }))}
                  placeholder="204"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="prov-bal" className="block text-xs font-medium text-stone-600">
                Opening Canteen Balance (₹)
              </label>
              <input
                id="prov-bal"
                type="number"
                min="0"
                max="5000"
                step="1"
                value={form.openingBalance}
                onChange={(e) => {
                  setForm((p) => ({ ...p, openingBalance: e.target.value }));
                  setFieldErrors((p) => ({ ...p, openingBalance: '' }));
                }}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
              />
              {fieldErrors.openingBalance && (
                <p role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
                  {fieldErrors.openingBalance}
                </p>
              )}
            </div>
          )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-stone-600">Dietary Preference (Optional)</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <GlassChips
                ariaLabel="Dietary preference"
                options={DIET_CHIPS}
                value={form.dietPreference}
                onChange={(val) => setForm((p) => ({ ...p, dietPreference: val }))}
              />
              {form.dietPreference && (
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, dietPreference: '' }))}
                  className="pw-press rounded-full border border-stone-200/80 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-700"
                >
                  × Clear
                </button>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className={`min-h-[42px] px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
          >
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </div>
      </form>
      </Collapsible>

      {/* Filter & Search */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <GlassSegmented
            ariaLabel="Filter users by role"
            size="sm"
            nowrap
            value={roleFilter}
            onChange={setRoleFilter}
            options={filterOptionsWithCounts}
          />
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search accounts"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, name, email..."
            className="min-h-[40px] w-full rounded-full border border-stone-200 bg-white pl-9 pr-3.5 text-sm text-stone-900"
          />
        </div>
      </div>

      {/* Directory Table */}
      <div key={roleFilter} className="animate-fade-in-up">
      {loading ? (
        <ListCardsSkeleton count={3} />
      ) : filteredUsers.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <Users className="mx-auto h-9 w-9 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No matching accounts found.</p>
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
          {/* Mobile & Compact Laptop Stacked Directory Cards */}
          <ul className="divide-y divide-stone-100 md:grid md:grid-cols-2 md:divide-y-0 md:gap-px md:bg-stone-100 xl:hidden">
            {filteredUsers.map((u) => (
              <li key={`um-${u.id}`} className="space-y-2.5 bg-white px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-stone-900">{u.name}</p>
                    <p className="truncate text-xs text-stone-500">{u.email}</p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${roleBadgeCls(
                      u.role,
                    )}`}
                  >
                    {ROLE_LABELS[u.role] || u.role}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                  <span className="font-mono font-semibold text-stone-700">
                    {u.student_id || `USR-${u.id}`}
                  </span>
                  <span className="tabular-nums">
                    {u.role === 'day_scholar' ? (
                      <strong className="text-emerald-800">
                        {formatRupeesFromPaise(u.canteen_balance_paise)}
                        {u.canteen_frozen ? ' (Frozen)' : ''}
                      </strong>
                    ) : u.hostel_block ? (
                      `${u.hostel_block}${u.room_no ? ` · ${u.room_no}` : ''}`
                    ) : (
                      '-'
                    )}
                  </span>
                </div>
                {u.role !== 'manager' && u.role !== 'dean' ? (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingUser(u)}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 px-2 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setResettingUser(u)}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 px-2 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      Password
                    </button>
                    <button
                      type="button"
                      disabled={freezingId === u.id}
                      onClick={() => handleToggleFreeze(u)}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 px-2 text-xs font-semibold ${
                        u.canteen_frozen ? SEMANTIC_GREEN_BTN_CLS : GLASS_NEUTRAL_BTN_CLS
                      }`}
                    >
                      <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                      {u.canteen_frozen ? 'Unfreeze' : 'Freeze'}
                    </button>
                  </div>
                ) : (
                  <p className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-stone-400">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Protected manager account
                  </p>
                )}
              </li>
            ))}
          </ul>

          {/* Desktop Directory Table */}
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-3">Student ID</th>
                  <th className="px-4 py-3">Name &amp; Email</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Location / Bal.</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredUsers.map((u) => {
                  const statusMeta = u.canteen_frozen
                    ? { label: 'Frozen', cls: 'border-rose-200 bg-rose-50 text-rose-700' }
                    : u.must_change_password
                      ? { label: 'Reset Pending', cls: 'border-amber-200 bg-amber-50 text-amber-800' }
                      : { label: 'Active', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' };
                  return (
                  <tr key={u.id} className="hover:bg-stone-50/50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-stone-800">
                      {u.student_id || `USR-${u.id}`}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-stone-900">{u.name}</p>
                      <p className="text-xs text-stone-500">{u.email}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${roleBadgeCls(
                          u.role,
                        )}`}
                      >
                        {ROLE_LABELS[u.role] || u.role}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-stone-700">
                      {u.role === 'day_scholar' ? (
                        <span className="font-semibold text-emerald-800">
                          {formatRupeesFromPaise(u.canteen_balance_paise)}
                        </span>
                      ) : u.hostel_block ? (
                        `${u.hostel_block}${u.room_no ? ` · ${u.room_no}` : ''}`
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.cls}`}>
                        {statusMeta.label}
                      </span>
                    </td>
                    <td className="relative whitespace-nowrap px-4 py-3 text-right">
                      {u.role !== 'manager' && u.role !== 'dean' ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingUser(u)}
                            aria-label={`Edit details for ${u.name}`}
                            className={`inline-flex min-h-[34px] items-center gap-1 px-2.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setResettingUser(u)}
                            aria-label={`Reset password for ${u.name}`}
                            className={`inline-flex min-h-[34px] items-center gap-1 px-2.5 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            Password
                          </button>
                          <button
                            type="button"
                            disabled={freezingId === u.id}
                            onClick={() => handleToggleFreeze(u)}
                            aria-label={u.canteen_frozen ? `Unfreeze ${u.name}` : `Freeze ${u.name}`}
                            title={u.canteen_frozen ? 'Unfreeze account' : 'Freeze account'}
                            className={`inline-flex min-h-[34px] items-center gap-1 px-2.5 text-xs font-semibold ${
                              u.canteen_frozen ? SEMANTIC_GREEN_BTN_CLS : GLASS_NEUTRAL_BTN_CLS
                            }`}
                          >
                            <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                            {u.canteen_frozen ? 'Unfreeze' : 'Freeze'}
                          </button>
                          <div className="relative">
                            <button
                              type="button"
                              aria-label={`More actions for ${u.name}`}
                              aria-expanded={openMenuUserId === u.id}
                              onClick={() =>
                                setOpenMenuUserId((cur) => (cur === u.id ? null : u.id))
                              }
                              className={`inline-flex h-[34px] w-[34px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {openMenuUserId === u.id && (
                              <div className="absolute right-0 z-30 mt-1 w-40 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuUserId(null);
                                    setDeletingUser(u);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Delete Account
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-500">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Protected
                        </span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </div>
      </>
      )}

      {showCsvImport && (
        <Suspense fallback={null}>
          <ImportCsvModal
            token={token}
            onImported={() => void loadUsers()}
            onClose={() => setShowCsvImport(false)}
          />
        </Suspense>
      )}
      {editingUser && (
        <EditUserModal
          user={editingUser}
          onSave={handleUpdateUser}
          onClose={() => setEditingUser(null)}
        />
      )}
      {resettingUser && (
        <ResetUserPasswordModal
          user={resettingUser}
          onReset={handleResetPassword}
          onClose={() => setResettingUser(null)}
        />
      )}
      {deletingUser && (
        <DeleteUserModal
          user={deletingUser}
          onConfirm={handleDeleteUser}
          onClose={() => setDeletingUser(null)}
        />
      )}
    </div>
  );
}
