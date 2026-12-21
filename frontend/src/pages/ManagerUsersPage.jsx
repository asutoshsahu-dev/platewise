import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, UserPlus, Users } from 'lucide-react';
import { api } from '../api';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  GlassSegmented,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { PasswordInput } from '../components/PasswordInput';
import { ListCardsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import {
  ROLE_LABELS,
  formatRupeesFromPaise,
  formatTimestamp,
  rupeesStringToPaise,
} from '../format';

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
  { value: 'all', label: 'All' },
  { value: 'student', label: 'Hostel Students' },
  { value: 'day_scholar', label: 'Day Scholars' },
  { value: 'manager', label: 'Managers' },
];

function roleBadgeCls(role) {
  if (role === 'manager') return 'border-stone-300 bg-stone-900/[0.06] text-stone-800';
  if (role === 'day_scholar') return 'border-amber-500/25 bg-amber-500/12 text-amber-800';
  return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800';
}

export function ManagerUsersPage({ token }) {
  const { showToast } = useToast();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      const list = await api.getManagedUsers(token, roleFilter);
      setUsers(list);
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not load accounts.' });
    } finally {
      setLoading(false);
    }
  }, [token, roleFilter, showToast]);

  useEffect(() => {
    loadUsers();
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
      showToast({
        tone: 'emerald',
        text: `Created ${ROLE_LABELS[created.role] || created.role} account for ${created.name} (${created.student_id}).`,
      });
      setForm({ ...INITIAL_FORM, role: form.role });
      setFieldErrors({});
      await loadUsers();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not create account.' });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.student_id || '').toLowerCase().includes(q),
    );
  }, [users, search]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Accounts &amp; Provisioning
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
            Create role-locked Hostel Student and Day Scholar accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={loadUsers}
          aria-label="Refresh accounts"
          className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* Provisioning Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs"
      >
        <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
          <UserPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          Create Student Account
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
          Invite-only access — self-signup is disabled.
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
              placeholder={form.role === 'day_scholar' ? 'DS-2026-014' : 'HS-2026-021'}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm uppercase text-stone-900"
            />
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

      {/* Filter & Search */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="overflow-x-auto pb-1">
          <GlassSegmented
            ariaLabel="Filter users by role"
            size="sm"
            nowrap
            value={roleFilter}
            onChange={setRoleFilter}
            options={FILTER_OPTIONS}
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
        <div className="mt-4 overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-xs">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="px-4 py-3">Student ID</th>
                <th className="px-4 py-3">Name &amp; Email</th>
                <th className="px-4 py-3">Account Type</th>
                <th className="px-4 py-3">Location / Canteen Bal.</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredUsers.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-stone-800">
                    {u.student_id || `USR-${u.id}`}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-stone-900">
                      {u.name}
                      {u.is_demo && (
                        <span className="ml-1.5 rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                          Demo
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-stone-500">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${roleBadgeCls(
                        u.role,
                      )}`}
                    >
                      {ROLE_LABELS[u.role] || u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-stone-700">
                    {u.role === 'day_scholar' ? (
                      <span className="font-semibold text-emerald-800">
                        {formatRupeesFromPaise(u.canteen_balance_paise)}
                        {u.canteen_frozen ? ' (Frozen)' : ''}
                      </span>
                    ) : u.hostel_block ? (
                      `${u.hostel_block}${u.room_no ? ` · ${u.room_no}` : ''}`
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-stone-500">
                    {formatTimestamp(u.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  );
}
