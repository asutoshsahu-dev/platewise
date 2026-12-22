import { cachedFetch, publicCacheKey } from './cache';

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

export async function apiRequest(
  path,
  { method = 'GET', token, body, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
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
      throw new ApiError('Request timed out — please check your connection and retry.', 408);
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
}

export const api = {
  // Auth (public self-signup is disabled; managers provision accounts via /api/manager/users)
  login: (payload) => apiRequest('/api/auth/login', { method: 'POST', body: payload }),
  getMe: (token, opts = {}) => apiRequest('/api/auth/me', { token, ...opts }),
  updateProfile: (token, payload) =>
    apiRequest('/api/auth/me', { method: 'PATCH', token, body: payload }),
  changePassword: (token, payload) =>
    apiRequest('/api/auth/change-password', { method: 'POST', token, body: payload }),
  logoutAllDevices: (token) =>
    apiRequest('/api/auth/logout-all', { method: 'POST', token }),

  // Student
  getUpcomingMeals: (token, opts = {}) => apiRequest('/api/meals/upcoming', { token, ...opts }),
  setPreference: (token, mealId, status, skipReason = null, skipNote = null) =>
    apiRequest(`/api/meals/${mealId}/preference`, {
      method: 'POST',
      token,
      body: {
        status,
        ...(skipReason ? { skip_reason: skipReason } : {}),
        ...(skipNote ? { skip_note: skipNote } : {}),
      },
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
    }),
  getWallet: (token, opts = {}) => apiRequest('/api/wallet', { token, ...opts }),
  getGuestPasses: (token, opts = {}) => apiRequest('/api/guest-passes', { token, ...opts }),
  createGuestPass: (token, mealId, guestName) =>
    apiRequest('/api/guest-passes', {
      method: 'POST',
      token,
      body: { meal_id: mealId, guest_name: guestName },
    }),
  createGuestPassRange: (token, payload) =>
    apiRequest('/api/guest-passes/range', {
      method: 'POST',
      token,
      body: payload,
    }),
  getWeeklyMenu: (token, opts = {}) => apiRequest('/api/menu/weekly', { token, ...opts }),
  cancelGuestPass: (token, passId) =>
    apiRequest(`/api/guest-passes/${passId}/cancel`, { method: 'POST', token }),

  // Manager
  getManagerMeals: (token, scope = 'upcoming_7', opts = {}) =>
    apiRequest(`/api/manager/meals?scope=${encodeURIComponent(scope)}`, { token, ...opts }),
  createMeal: (token, payload) =>
    apiRequest('/api/manager/meals', { method: 'POST', token, body: payload }),
  updateMeal: (token, mealId, payload) =>
    apiRequest(`/api/manager/meals/${mealId}`, { method: 'PATCH', token, body: payload }),
  applyMenuPreset: (token, payload) =>
    apiRequest('/api/manager/meals/apply-preset', { method: 'POST', token, body: payload }),
  getPrepSummary: (token, mealId, opts = {}) =>
    apiRequest(`/api/manager/prep-summary?meal_id=${encodeURIComponent(mealId)}`, { token, ...opts }),
  getTodayPrep: (token, opts = {}) => apiRequest('/api/manager/today-prep', { token, ...opts }),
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
    }),
  verifyCheckin: (token, mealId, qrPayload) =>
    apiRequest('/api/manager/checkin/verify', {
      method: 'POST',
      token,
      body: { meal_id: mealId, qr_payload: qrPayload },
    }),
  emergencyWalkin: (token, mealId, userId) =>
    apiRequest('/api/manager/checkin/emergency-walkin', {
      method: 'POST',
      token,
      body: { meal_id: mealId, user_id: userId },
    }),
  getForecast: (token, days = 7, opts = {}) =>
    apiRequest(`/api/manager/forecast?days=${encodeURIComponent(days)}`, { token, ...opts }),
  logWaste: (token, payload) =>
    apiRequest('/api/manager/waste', { method: 'POST', token, body: payload }),
  getAnalytics: (token, opts = {}) => apiRequest('/api/manager/analytics', { token, ...opts }),

  // Notifications
  getNotifications: (token, opts = {}) => apiRequest('/api/notifications', { token, ...opts }),
  markNotificationRead: (token, notifId) =>
    apiRequest(`/api/notifications/${notifId}/read`, { method: 'POST', token }),
  markAllNotificationsRead: (token) =>
    apiRequest('/api/notifications/read-all', { method: 'POST', token }),
  clearAllNotifications: (token) =>
    apiRequest('/api/notifications', { method: 'DELETE', token }),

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
    apiRequest(`/api/polls?scope=${encodeURIComponent(scope)}`, { token, ...opts }),
  createPoll: (token, payload) =>
    apiRequest('/api/manager/polls', { method: 'POST', token, body: payload }),
  updatePoll: (token, pollId, payload) =>
    apiRequest(`/api/manager/polls/${pollId}`, { method: 'PATCH', token, body: payload }),
  deletePoll: (token, pollId) =>
    apiRequest(`/api/manager/polls/${pollId}`, { method: 'DELETE', token }),
  votePoll: (token, pollId, optionId) =>
    apiRequest(`/api/polls/${pollId}/vote`, {
      method: 'POST',
      token,
      body: { option_id: optionId },
    }),
  closePoll: (token, pollId, winningOptionId = null) =>
    apiRequest(`/api/manager/polls/${pollId}/close`, {
      method: 'POST',
      token,
      body: { winning_option_id: winningOptionId },
    }),
  applyPollWinner: (token, pollId) =>
    apiRequest(`/api/manager/polls/${pollId}/apply-winner`, {
      method: 'POST',
      token,
    }),

  // Special Meal Requests
  getSpecialRequests: (token, opts = {}) => apiRequest('/api/special-requests', { token, ...opts }),
  createSpecialRequest: (token, payload) =>
    apiRequest('/api/special-requests', { method: 'POST', token, body: payload }),
  cancelSpecialRequest: (token, requestId) =>
    apiRequest(`/api/special-requests/${requestId}/cancel`, { method: 'POST', token }),
  decideSpecialRequest: (token, requestId, payload) =>
    apiRequest(`/api/manager/special-requests/${requestId}/decision`, {
      method: 'POST',
      token,
      body: payload,
    }),
  paySpecialRequest: (token, requestId) =>
    apiRequest(`/api/special-requests/${requestId}/pay`, { method: 'POST', token }),
  fulfillSpecialRequest: (token, requestId, payload) =>
    apiRequest(`/api/manager/special-requests/${requestId}/fulfill`, {
      method: 'POST',
      token,
      body: payload,
    }),

  // Complaints & Escalation
  getComplaintContacts: (token, opts = {}) =>
    apiRequest('/api/complaints/contacts', { token, ...opts }),
  updateComplaintContacts: (token, payload) =>
    apiRequest('/api/manager/complaints/contacts', {
      method: 'PATCH',
      token,
      body: payload,
    }),
  getComplaints: (token, opts = {}) => apiRequest('/api/complaints', { token, ...opts }),
  createComplaint: (token, payload) =>
    apiRequest('/api/complaints', { method: 'POST', token, body: payload }),
  respondComplaint: (token, complaintId, payload) =>
    apiRequest(`/api/manager/complaints/${complaintId}/respond`, {
      method: 'POST',
      token,
      body: payload,
    }),
  escalateComplaint: (token, complaintId, payload) =>
    apiRequest(`/api/complaints/${complaintId}/escalate`, {
      method: 'POST',
      token,
      body: payload,
    }),
  resolveComplaintByStudent: (token, complaintId, payload) =>
    apiRequest(`/api/complaints/${complaintId}/resolve`, {
      method: 'POST',
      token,
      body: payload,
    }),

  // Admin / Manager User Provisioning
  getManagedUsers: (token, role = 'all', opts = {}) =>
    apiRequest(`/api/manager/users?role=${encodeURIComponent(role)}`, { token, ...opts }),
  provisionUser: (token, payload) =>
    apiRequest('/api/manager/users', { method: 'POST', token, body: payload }),
  updateManagedUser: (token, userId, payload) =>
    apiRequest(`/api/manager/users/${userId}`, { method: 'PATCH', token, body: payload }),
  resetUserPassword: (token, userId, payload) =>
    apiRequest(`/api/manager/users/${userId}/reset-password`, {
      method: 'POST',
      token,
      body: payload,
    }),
  deleteManagedUser: (token, userId) =>
    apiRequest(`/api/manager/users/${userId}`, { method: 'DELETE', token }),
  importUsersCsv: (token, csvText) =>
    apiRequest('/api/manager/users/import-csv', {
      method: 'POST',
      token,
      body: { csv_text: csvText },
    }),

  // Day Scholar Canteen QR Pass
  getCanteenPass: (token, opts = {}) => apiRequest('/api/canteen/pass', { token, ...opts }),
  topupCanteen: (token, amountPaise, note = null) =>
    apiRequest('/api/canteen/topup', {
      method: 'POST',
      token,
      body: { amount_paise: amountPaise, ...(note ? { note } : {}) },
    }),
  freezeCanteenPass: (token, frozen) =>
    apiRequest('/api/canteen/freeze', {
      method: 'POST',
      token,
      body: { frozen },
    }),
  rotateCanteenQr: (token) => apiRequest('/api/canteen/rotate-qr', { method: 'POST', token }),
  createCanteenShare: (token, payload) =>
    apiRequest('/api/canteen/shares', { method: 'POST', token, body: payload }),
  revokeCanteenShare: (token, shareId) =>
    apiRequest(`/api/canteen/shares/${shareId}/revoke`, { method: 'POST', token }),
  getCanteenTransactions: (token) => apiRequest('/api/canteen/transactions', { token }),
  redeemCanteenQr: (token, payload) =>
    apiRequest('/api/manager/canteen/redeem', { method: 'POST', token, body: payload }),
  getManagerCanteenLedger: (token) => apiRequest('/api/manager/canteen/ledger', { token }),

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
        throw new ApiError('Report export timed out — please try a shorter date range.', 408);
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
  getWalletTopups: (token, opts = {}) => apiRequest('/api/wallet/topups', { token, ...opts }),
  createWalletTopup: (token, payload) =>
    apiRequest('/api/wallet/topups', { method: 'POST', token, body: payload }),
  cancelWalletTopup: (token, topupId) =>
    apiRequest(`/api/wallet/topups/${topupId}/cancel`, { method: 'POST', token }),
  reviewWalletTopup: (token, topupId, payload) =>
    apiRequest(`/api/manager/wallet/topups/${topupId}/review`, {
      method: 'POST',
      token,
      body: payload,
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
};
