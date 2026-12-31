import { STALE_TIMES, cachedFetch, invalidateCache, publicCacheKey, userCacheKey } from './cache';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const DEFAULT_TIMEOUT_MS = 15000;
const PDF_TIMEOUT_MS = 30000;

let onUnauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorizedHandler = typeof handler === 'function' ? handler : null;
}

export function isAbortError(err) {
  return err?.name === 'AbortError' || err?.code === 'ABORT_ERR';
}

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

function sleepWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isTransientStatus(status) {
  return status === 0 || status === 408 || status === 502 || status === 503 || status === 504;
}

export async function apiRequest(
  path,
  { method = 'GET', token, body, signal, timeoutMs = DEFAULT_TIMEOUT_MS, retries = method === 'GET' ? 2 : 0 } = {},
) {
  const attemptOnce = async () => {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

    const validSignal =
      signal && typeof AbortSignal !== 'undefined' && signal instanceof AbortSignal
        ? signal
        : null;
    const onExternalAbort = () => controller.abort();
    if (validSignal) {
      if (validSignal.aborted) {
        if (timeoutId) clearTimeout(timeoutId);
        const abortErr = new DOMException('Request aborted', 'AbortError');
        throw abortErr;
      }
      validSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new ApiError('Request timed out. Please check your connection and retry.', 408);
      }
      if (isAbortError(err)) {
        throw err;
      }
      throw new ApiError('Unable to reach PlateWise server. Please try again.', 0);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (validSignal) validSignal.removeEventListener('abort', onExternalAbort);
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { detail: text };
      }
    }

    if (!response.ok) {
      if (response.status === 401 && token && onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
      const rawDetail =
        (data && typeof data.detail === 'string' && data.detail) ||
        (data && Array.isArray(data.detail) && data.detail[0]?.msg) ||
        `Request failed (${response.status})`;
      const message = rawDetail.replace(/^Value error,\s*/i, '');
      throw new ApiError(message, response.status, data);
    }

    return data;
  };

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await attemptOnce();
    } catch (err) {
      lastErr = err;
      const canRetry =
        attempt < retries &&
        method === 'GET' &&
        !isAbortError(err) &&
        isTransientStatus(err?.status);
      if (!canRetry) throw err;
      const baseMs = 250 * 2 ** attempt;
      const jitterMs = Math.floor(Math.random() * 100);
      await sleepWithSignal(baseMs + jitterMs, signal);
    }
  }
  throw lastErr;
}

export const api = {
  // Auth (public self-signup is disabled; managers provision accounts via /api/manager/users)
  warmupServer: ({ signal } = {}) =>
    apiRequest('/api/time', { timeoutMs: 20000, signal }).catch(() => null),
  login: async (payload) => {
    const attempt = () =>
      apiRequest('/api/auth/login', { method: 'POST', body: payload, timeoutMs: 25000 });
    try {
      return await attempt();
    } catch (err) {
      const transient =
        err?.status === 0 ||
        err?.status === 408 ||
        err?.status === 502 ||
        err?.status === 503 ||
        err?.status === 504;
      if (!transient) throw err;
      await new Promise((resolve) => setTimeout(resolve, 700));
      return attempt();
    }
  },
  getMe: (token, opts = {}) => apiRequest('/api/auth/me', { token, ...opts }),
  updateProfile: (token, payload) =>
    apiRequest('/api/auth/me', { method: 'PATCH', token, body: payload }),
  changePassword: (token, payload) =>
    apiRequest('/api/auth/change-password', { method: 'POST', token, body: payload }),
  logoutAllDevices: (token) =>
    apiRequest('/api/auth/logout-all', { method: 'POST', token }),

  // Student
  getUpcomingMeals: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:meals:upcoming'),
      () => apiRequest('/api/meals/upcoming', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  setPreference: (token, mealId, status, skipReason = null, skipNote = null) =>
    apiRequest(`/api/meals/${mealId}/preference`, {
      method: 'POST',
      token,
      body: {
        status,
        ...(skipReason ? { skip_reason: skipReason } : {}),
        ...(skipNote ? { skip_note: skipNote } : {}),
      },
    }).then((res) => {
      invalidateCache('api:meals:');
      invalidateCache('api:wallet');
      invalidateCache('api:polls:');
      invalidateCache('api:manager:today-prep');
      invalidateCache('student-meals-bundle');
      return res;
    }),
  bulkSkipMeals: (token, mealIds, skipReason = 'going_home', skipNote = null) =>
    apiRequest('/api/meals/bulk-skip', {
      method: 'POST',
      token,
      body: {
        meal_ids: mealIds,
        skip_reason: skipReason,
        ...(skipNote ? { skip_note: skipNote } : {}),
      },
    }).then((res) => {
      invalidateCache('api:meals:');
      invalidateCache('api:wallet');
      invalidateCache('api:polls:');
      invalidateCache('student-meals-bundle');
      return res;
    }),
  getWallet: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:wallet'),
      () => apiRequest('/api/wallet', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  getGuestPasses: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:guest-passes'),
      () => apiRequest('/api/guest-passes', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  createGuestPass: (token, mealId, guestName) =>
    apiRequest('/api/guest-passes', {
      method: 'POST',
      token,
      body: { meal_id: mealId, guest_name: guestName },
    }).then((res) => {
      invalidateCache('api:guest-passes');
      invalidateCache('api:wallet');
      invalidateCache('wallet-page-bundle');
      return res;
    }),
  createGuestPassRange: (token, payload) =>
    apiRequest('/api/guest-passes/range', {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:guest-passes');
      invalidateCache('api:wallet');
      invalidateCache('wallet-page-bundle');
      return res;
    }),
  getWeeklyMenu: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:menu:weekly'),
      () => apiRequest('/api/menu/weekly', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.MENU, force: Boolean(opts.force) },
    ),
  cancelGuestPass: (token, passId) =>
    apiRequest(`/api/guest-passes/${passId}/cancel`, { method: 'POST', token }).then((res) => {
      invalidateCache('api:guest-passes');
      invalidateCache('api:wallet');
      invalidateCache('wallet-page-bundle');
      return res;
    }),

  // Manager
  getManagerMeals: (token, scope = 'upcoming_7', opts = {}) =>
    cachedFetch(
      userCacheKey(token, `api:manager:meals:${scope}`),
      () =>
        apiRequest(`/api/manager/meals?scope=${encodeURIComponent(scope)}`, {
          token,
          timeoutMs: opts.timeoutMs,
        }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  createMeal: (token, payload) =>
    apiRequest('/api/manager/meals', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:manager:meals:');
      invalidateCache('api:manager:today-prep');
      invalidateCache('api:menu:weekly');
      invalidateCache('prep-board');
      return res;
    }),
  updateMeal: (token, mealId, payload) =>
    apiRequest(`/api/manager/meals/${mealId}`, { method: 'PATCH', token, body: payload }).then(
      (res) => {
        invalidateCache('api:manager:meals:');
        invalidateCache('api:manager:today-prep');
        invalidateCache('api:menu:weekly');
        invalidateCache('prep-board');
        return res;
      },
    ),
  applyMenuPreset: (token, payload) =>
    apiRequest('/api/manager/meals/apply-preset', { method: 'POST', token, body: payload }).then(
      (res) => {
        invalidateCache('api:manager:meals:');
        invalidateCache('api:manager:today-prep');
        invalidateCache('api:menu:weekly');
        invalidateCache('prep-board');
        return res;
      },
    ),
  getPrepSummary: (token, mealId, opts = {}) =>
    apiRequest(`/api/manager/prep-summary?meal_id=${encodeURIComponent(mealId)}`, { token, ...opts }),
  getTodayPrep: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:manager:today-prep'),
      () => apiRequest('/api/manager/today-prep', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  getUnresponsiveStudents: (token, mealId, opts = {}) =>
    apiRequest(`/api/manager/meals/${mealId}/unresponsive`, { token, ...opts }),
  nudgeStudents: (token, mealId, userIds, channel = 'message') =>
    apiRequest(`/api/manager/meals/${mealId}/nudge`, {
      method: 'POST',
      token,
      body: { user_ids: userIds, channel },
    }),
  markStudentResponse: (token, mealId, userId, status, skipReason = null, skipNote = null) =>
    apiRequest(`/api/manager/meals/${mealId}/mark-response`, {
      method: 'POST',
      token,
      body: {
        user_id: userId,
        status,
        ...(skipReason ? { skip_reason: skipReason } : {}),
        ...(skipNote ? { skip_note: skipNote } : {}),
      },
    }).then((res) => {
      invalidateCache('api:manager:today-prep');
      invalidateCache('prep-board');
      return res;
    }),
  verifyCheckin: (token, mealId, qrPayload) =>
    apiRequest('/api/manager/checkin/verify', {
      method: 'POST',
      token,
      body: { meal_id: mealId, qr_payload: qrPayload },
    }).then((res) => {
      if (res?.allowed) {
        invalidateCache('api:manager:today-prep');
        invalidateCache('api:manager:meals:');
        invalidateCache('api:manager:users:');
        invalidateCache('api:manager:monthly-bills');
        invalidateCache('api:meals:');
        invalidateCache('api:wallet');
        invalidateCache('prep-board');
        invalidateCache('managed-users');
        invalidateCache('wallet-page-bundle');
        invalidateCache('student-qr-bundle');
      }
      return res;
    }),
  emergencyWalkin: (token, mealId, userId) =>
    apiRequest('/api/manager/checkin/emergency-walkin', {
      method: 'POST',
      token,
      body: { meal_id: mealId, user_id: userId },
    }).then((res) => {
      invalidateCache('api:manager:today-prep');
      invalidateCache('api:manager:meals:');
      invalidateCache('api:manager:users:');
      invalidateCache('api:manager:monthly-bills');
      invalidateCache('api:meals:');
      invalidateCache('api:wallet');
      invalidateCache('prep-board');
      invalidateCache('managed-users');
      invalidateCache('wallet-page-bundle');
      return res;
    }),
  getForecast: (token, days = 7, opts = {}) =>
    cachedFetch(
      userCacheKey(token, `api:manager:forecast:${days}`),
      () =>
        apiRequest(`/api/manager/forecast?days=${encodeURIComponent(days)}`, {
          token,
          timeoutMs: opts.timeoutMs,
        }),
      { ttlMs: STALE_TIMES.ANALYTICS, force: Boolean(opts.force) },
    ),
  logWaste: (token, payload) =>
    apiRequest('/api/manager/waste', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:manager:analytics');
      invalidateCache('analytics-bundle');
      return res;
    }),
  getAnalytics: (token, opts = {}) => {
    const days = opts.days ?? 'all';
    const qs = days && days !== 'all' ? `?days=${encodeURIComponent(days)}` : '';
    return cachedFetch(
      userCacheKey(token, `api:manager:analytics:${days}`),
      () => apiRequest(`/api/manager/analytics${qs}`, { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.ANALYTICS, force: Boolean(opts.force) },
    );
  },

  // Notifications
  getNotifications: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:notifications'),
      () => apiRequest('/api/notifications', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.NOTIFICATIONS, force: Boolean(opts.force) },
    ),
  markNotificationRead: (token, notifId) =>
    apiRequest(`/api/notifications/${notifId}/read`, { method: 'POST', token }).then((res) => {
      invalidateCache('api:notifications');
      return res;
    }),
  markAllNotificationsRead: (token) =>
    apiRequest('/api/notifications/read-all', { method: 'POST', token }).then((res) => {
      invalidateCache('api:notifications');
      return res;
    }),
  clearAllNotifications: (token) =>
    apiRequest('/api/notifications', { method: 'DELETE', token }).then((res) => {
      invalidateCache('api:notifications');
      return res;
    }),

  // Real-Time Server Clock, Standard Schedules & Daily Meal Polls
  getServerTime: ({ force = false } = {}) =>
    cachedFetch(publicCacheKey('server-time'), () => apiRequest('/api/time'), {
      ttlMs: 30000,
      force,
    }),
  getStandardSchedules: () =>
    cachedFetch(
      publicCacheKey('standard-schedules'),
      () => apiRequest('/api/schedules/standard'),
      { ttlMs: 30 * 60 * 1000 },
    ),
  getPolls: (token, scope = 'today', opts = {}) =>
    cachedFetch(
      userCacheKey(token, `api:polls:${scope}`),
      () =>
        apiRequest(`/api/polls?scope=${encodeURIComponent(scope)}`, {
          token,
          timeoutMs: opts.timeoutMs,
        }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  createPoll: (token, payload) =>
    apiRequest('/api/manager/polls', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:polls:');
      invalidateCache('api:menu:weekly');
      invalidateCache('polls:');
      return res;
    }),
  updatePoll: (token, pollId, payload) =>
    apiRequest(`/api/manager/polls/${pollId}`, { method: 'PATCH', token, body: payload }).then(
      (res) => {
        invalidateCache('api:polls:');
        invalidateCache('polls:');
        return res;
      },
    ),
  deletePoll: (token, pollId) =>
    apiRequest(`/api/manager/polls/${pollId}`, { method: 'DELETE', token }).then((res) => {
      invalidateCache('api:polls:');
      invalidateCache('api:menu:weekly');
      invalidateCache('polls:');
      return res;
    }),
  votePoll: (token, pollId, optionId) =>
    apiRequest(`/api/polls/${pollId}/vote`, {
      method: 'POST',
      token,
      body: { option_id: optionId },
    }).then((res) => {
      invalidateCache('api:polls:');
      invalidateCache('polls:');
      return res;
    }),
  closePoll: (token, pollId, winningOptionId = null) =>
    apiRequest(`/api/manager/polls/${pollId}/close`, {
      method: 'POST',
      token,
      body: { winning_option_id: winningOptionId },
    }).then((res) => {
      invalidateCache('api:polls:');
      invalidateCache('api:menu:weekly');
      invalidateCache('polls:');
      return res;
    }),
  applyPollWinner: (token, pollId) =>
    apiRequest(`/api/manager/polls/${pollId}/apply-winner`, {
      method: 'POST',
      token,
    }).then((res) => {
      invalidateCache('api:polls:');
      invalidateCache('api:manager:meals:');
      invalidateCache('api:menu:weekly');
      invalidateCache('polls:');
      return res;
    }),

  // Special Meal Requests
  getSpecialRequests: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:special-requests'),
      () => apiRequest('/api/special-requests', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  createSpecialRequest: (token, payload) =>
    apiRequest('/api/special-requests', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:special-requests');
      return res;
    }),
  cancelSpecialRequest: (token, requestId) =>
    apiRequest(`/api/special-requests/${requestId}/cancel`, { method: 'POST', token }).then(
      (res) => {
        invalidateCache('api:special-requests');
        return res;
      },
    ),
  decideSpecialRequest: (token, requestId, payload) =>
    apiRequest(`/api/manager/special-requests/${requestId}/decision`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:special-requests');
      return res;
    }),
  paySpecialRequest: (token, requestId) =>
    apiRequest(`/api/special-requests/${requestId}/pay`, { method: 'POST', token }).then((res) => {
      invalidateCache('api:special-requests');
      invalidateCache('api:wallet');
      return res;
    }),
  fulfillSpecialRequest: (token, requestId, payload) =>
    apiRequest(`/api/manager/special-requests/${requestId}/fulfill`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:special-requests');
      return res;
    }),

  // Complaints & Escalation
  getComplaintContacts: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:complaints:contacts'),
      () => apiRequest('/api/complaints/contacts', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.MENU, force: Boolean(opts.force) },
    ),
  updateComplaintContacts: (token, payload) =>
    apiRequest('/api/manager/complaints/contacts', {
      method: 'PATCH',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:complaints:contacts');
      return res;
    }),
  getComplaints: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:complaints'),
      () => apiRequest('/api/complaints', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  createComplaint: (token, payload) =>
    apiRequest('/api/complaints', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:complaints');
      return res;
    }),
  respondComplaint: (token, complaintId, payload) =>
    apiRequest(`/api/manager/complaints/${complaintId}/respond`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:complaints');
      return res;
    }),
  escalateComplaint: (token, complaintId, payload) =>
    apiRequest(`/api/complaints/${complaintId}/escalate`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:complaints');
      return res;
    }),
  resolveComplaintByStudent: (token, complaintId, payload) =>
    apiRequest(`/api/complaints/${complaintId}/resolve`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:complaints');
      return res;
    }),

  // Admin / Manager User Provisioning
  getManagedUsers: (token, role = 'all', opts = {}) =>
    cachedFetch(
      userCacheKey(token, `api:manager:users:${role}`),
      () =>
        apiRequest(`/api/manager/users?role=${encodeURIComponent(role)}`, {
          token,
          timeoutMs: opts.timeoutMs,
        }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  provisionUser: (token, payload) =>
    apiRequest('/api/manager/users', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:manager:users:');
      return res;
    }),
  updateManagedUser: (token, userId, payload) =>
    apiRequest(`/api/manager/users/${userId}`, { method: 'PATCH', token, body: payload }).then(
      (res) => {
        invalidateCache('api:manager:users:');
        return res;
      },
    ),
  resetUserPassword: (token, userId, payload) =>
    apiRequest(`/api/manager/users/${userId}/reset-password`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:manager:users:');
      return res;
    }),
  deleteManagedUser: (token, userId) =>
    apiRequest(`/api/manager/users/${userId}`, { method: 'DELETE', token }).then((res) => {
      invalidateCache('api:manager:users:');
      return res;
    }),
  importUsersCsv: (token, csvText) =>
    apiRequest('/api/manager/users/import-csv', {
      method: 'POST',
      token,
      body: { csv_text: csvText },
    }).then((res) => {
      invalidateCache('api:manager:users:');
      return res;
    }),

  // Day Scholar Canteen QR Pass
  getCanteenPass: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:canteen:pass'),
      () => apiRequest('/api/canteen/pass', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  topupCanteen: (token, amountPaise, note = null) =>
    apiRequest('/api/canteen/topup', {
      method: 'POST',
      token,
      body: { amount_paise: amountPaise, ...(note ? { note } : {}) },
    }).then((res) => {
      invalidateCache('api:canteen:pass');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  freezeCanteenPass: (token, frozen) =>
    apiRequest('/api/canteen/freeze', {
      method: 'POST',
      token,
      body: { frozen },
    }).then((res) => {
      invalidateCache('api:canteen:pass');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  rotateCanteenQr: (token) =>
    apiRequest('/api/canteen/rotate-qr', { method: 'POST', token }).then((res) => {
      invalidateCache('api:canteen:pass');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  createCanteenShare: (token, payload) =>
    apiRequest('/api/canteen/shares', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:canteen:pass');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  revokeCanteenShare: (token, shareId) =>
    apiRequest(`/api/canteen/shares/${shareId}/revoke`, { method: 'POST', token }).then((res) => {
      invalidateCache('api:canteen:pass');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  getCanteenTransactions: (token) => apiRequest('/api/canteen/transactions', { token }),
  redeemCanteenQr: (token, payload) =>
    apiRequest('/api/manager/canteen/redeem', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:canteen:pass');
      invalidateCache('api:manager:users:');
      invalidateCache('api:manager:monthly-bills');
      invalidateCache('managed-users');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  getManagerCanteenLedger: (token) => apiRequest('/api/manager/canteen/ledger', { token }),
  getStudentMonthlyBills: (token, opts = {}) =>
    apiRequest('/api/wallet/monthly-bills', { token, ...opts }),
  getCanteenMonthlyBills: (token, opts = {}) =>
    apiRequest('/api/canteen/monthly-bills', { token, ...opts }),
  getManagerMonthlyBills: (token, month = null, opts = {}) => {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    return apiRequest(`/api/manager/monthly-bills${qs}`, { token, ...opts });
  },
  generateManagerMonthlyBills: (token, month = null, finalize = false) => {
    const params = new URLSearchParams();
    if (month) params.set('month', month);
    if (finalize) params.set('finalize', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest(`/api/manager/monthly-bills/generate${qs}`, { method: 'POST', token });
  },

  // Manager PDF Report Export
  exportReportPdf: async (token, reportType, fromDate, toDate) => {
    const query = new URLSearchParams({
      report_type: reportType,
      from_date: fromDate,
      to_date: toDate,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS);
    let response;
    try {
      response = await fetch(`${API_BASE}/api/manager/reports/export-pdf?${query.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'application/pdf',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new ApiError('Report export timed out: please try a shorter date range.', 408);
      }
      throw new ApiError('Unable to export PDF report right now.', 0);
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      if (response.status === 401 && token && onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
      let msg = `Export failed (${response.status})`;
      try {
        const errJson = await response.json();
        if (errJson?.detail) msg = String(errJson.detail);
      } catch {
        // Fallback to status message.
      }
      throw new ApiError(msg, response.status);
    }
    const blob = await response.blob();
    const disp = response.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/i);
    const filename = match?.[1] || `platewise-${reportType}-${fromDate}_to_${toDate}.pdf`;
    return { blob, filename };
  },

  // Strict Charter, Missed-Meal Care & Welfare Summary
  getCharter: () =>
    cachedFetch(publicCacheKey('welfare-charter'), () => apiRequest('/api/welfare/charter'), {
      ttlMs: 30 * 60 * 1000,
    }),
  getMedicalGuide: () =>
    cachedFetch(
      publicCacheKey('welfare-medical-guide'),
      () => apiRequest('/api/welfare/medical-guide'),
      { ttlMs: 30 * 60 * 1000 },
    ),
  getCareRequests: (token, opts = {}) => apiRequest('/api/care-requests', { token, ...opts }),
  createCareRequest: (token, payload) =>
    apiRequest('/api/care-requests', { method: 'POST', token, body: payload }),
  resolveCareRequest: (token, requestId, payload) =>
    apiRequest(`/api/manager/care-requests/${requestId}/resolve`, {
      method: 'POST',
      token,
      body: payload,
    }),
  getWelfareSummary: (token) => apiRequest('/api/manager/welfare/summary', { token }),

  // Wallet Top-Ups (Add Balance)
  getWalletTopups: (token, opts = {}) =>
    cachedFetch(
      userCacheKey(token, 'api:wallet:topups'),
      () => apiRequest('/api/wallet/topups', { token, timeoutMs: opts.timeoutMs }),
      { ttlMs: STALE_TIMES.OPS, force: Boolean(opts.force) },
    ),
  createWalletTopup: (token, payload) =>
    apiRequest('/api/wallet/topups', { method: 'POST', token, body: payload }).then((res) => {
      invalidateCache('api:wallet:topups');
      invalidateCache('wallet-page-bundle');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  cancelWalletTopup: (token, topupId) =>
    apiRequest(`/api/wallet/topups/${topupId}/cancel`, { method: 'POST', token }).then((res) => {
      invalidateCache('api:wallet:topups');
      invalidateCache('wallet-page-bundle');
      invalidateCache('day-scholar-bundle');
      return res;
    }),
  reviewWalletTopup: (token, topupId, payload) =>
    apiRequest(`/api/manager/wallet/topups/${topupId}/review`, {
      method: 'POST',
      token,
      body: payload,
    }).then((res) => {
      invalidateCache('api:wallet:topups');
      invalidateCache('api:wallet');
      return res;
    }),

  // Meal Transfers, Surplus Alerts & Gentle No-Show Nudge
  getTransfers: (token, opts = {}) => apiRequest('/api/transfers', { token, ...opts }),
  createTransfer: (token, payload) =>
    apiRequest('/api/transfers', { method: 'POST', token, body: payload }),
  cancelTransfer: (token, transferId) =>
    apiRequest(`/api/transfers/${transferId}/cancel`, { method: 'POST', token }),
  getNoShowStats: (token, opts = {}) => apiRequest('/api/student/no-show-stats', { token, ...opts }),
  getSurplusAlerts: (token, mealId = null, opts = {}) =>
    apiRequest(
      mealId ? `/api/manager/surplus-alerts?meal_id=${encodeURIComponent(mealId)}` : '/api/manager/surplus-alerts',
      { token, ...opts },
    ),
  createSurplusAlert: (token, payload) =>
    apiRequest('/api/manager/surplus-alerts', { method: 'POST', token, body: payload }),
  updateSurplusAlert: (token, alertId, status) =>
    apiRequest(`/api/manager/surplus-alerts/${alertId}`, {
      method: 'PATCH',
      token,
      body: { status },
    }),

  // Institutional: Meal Ratings, Inventory, Procurement, Food Safety & Dean Executive View
  getMyMealRatings: (token, opts = {}) => apiRequest('/api/meals/ratings/mine', { token, ...opts }),
  rateMeal: (token, mealId, payload) =>
    apiRequest(`/api/meals/${mealId}/rating`, { method: 'POST', token, body: payload }),
  getRatingsSummary: (token, days = 30, opts = {}) =>
    apiRequest(`/api/manager/ratings/summary?days=${encodeURIComponent(days)}`, { token, ...opts }),
  getInventory: (token, opts = {}) => apiRequest('/api/manager/inventory', { token, ...opts }),
  seedStarterInventory: (token) =>
    apiRequest('/api/manager/inventory/seed-starter', { method: 'POST', token }),
  createIngredient: (token, payload) =>
    apiRequest('/api/manager/inventory', { method: 'POST', token, body: payload }),
  updateIngredient: (token, id, payload) =>
    apiRequest(`/api/manager/inventory/${id}`, { method: 'PATCH', token, body: payload }),
  recordInventoryTx: (token, id, payload) =>
    apiRequest(`/api/manager/inventory/${id}/tx`, { method: 'POST', token, body: payload }),
  getInventoryTransactions: (token, limit = 40, opts = {}) =>
    apiRequest(`/api/manager/inventory/transactions?limit=${encodeURIComponent(limit)}`, { token, ...opts }),
  getProcurementSuggestions: (token, days = 3, opts = {}) =>
    apiRequest(`/api/manager/procurement/suggestions?days=${encodeURIComponent(days)}`, { token, ...opts }),
  getHygieneLogs: (token, opts = {}) => apiRequest('/api/manager/hygiene', { token, ...opts }),
  createHygieneLog: (token, payload) =>
    apiRequest('/api/manager/hygiene', { method: 'POST', token, body: payload }),
  getAllergenMatrix: (token, opts = {}) => apiRequest('/api/menu/allergens', { token, ...opts }),
  getExecutiveOverview: (token, range = 'monthly', opts = {}) => {
    const params = new URLSearchParams({ range });
    if (range === 'custom' && opts.fromDate && opts.toDate) {
      params.set('from_date', opts.fromDate);
      params.set('to_date', opts.toDate);
    }
    return apiRequest(`/api/executive/overview?${params.toString()}`, {
      token,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
  },
  getExecutiveAuditLogs: (token, limit = 40, opts = {}) =>
    apiRequest(`/api/executive/audit-logs?limit=${encodeURIComponent(limit)}`, { token, ...opts }),
  getDeanNotificationPrefs: (token, opts = {}) =>
    apiRequest('/api/executive/notification-preferences', { token, ...opts }),
  updateDeanNotificationPrefs: (token, payload) =>
    apiRequest('/api/executive/notification-preferences', {
      method: 'PATCH',
      token,
      body: payload,
    }),
};
