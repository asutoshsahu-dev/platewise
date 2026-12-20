const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

let onUnauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorizedHandler = typeof handler === 'function' ? handler : null;
}

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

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
  // Auth
  register: (payload) => apiRequest('/api/auth/register', { method: 'POST', body: payload }),
  login: (payload) => apiRequest('/api/auth/login', { method: 'POST', body: payload }),
  demoLogin: (role) => apiRequest('/api/auth/demo', { method: 'POST', body: { role } }),
  getMe: (token) => apiRequest('/api/auth/me', { token }),
  updateProfile: (token, payload) =>
    apiRequest('/api/auth/me', { method: 'PATCH', token, body: payload }),
  changePassword: (token, payload) =>
    apiRequest('/api/auth/change-password', { method: 'POST', token, body: payload }),

  // Student
  getUpcomingMeals: (token) => apiRequest('/api/meals/upcoming', { token }),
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
  getWallet: (token) => apiRequest('/api/wallet', { token }),
  getGuestPasses: (token) => apiRequest('/api/guest-passes', { token }),
  createGuestPass: (token, mealId, guestName) =>
    apiRequest('/api/guest-passes', {
      method: 'POST',
      token,
      body: { meal_id: mealId, guest_name: guestName },
    }),
  cancelGuestPass: (token, passId) =>
    apiRequest(`/api/guest-passes/${passId}/cancel`, { method: 'POST', token }),

  // Manager
  getManagerMeals: (token, scope = 'upcoming_7') =>
    apiRequest(`/api/manager/meals?scope=${encodeURIComponent(scope)}`, { token }),
  createMeal: (token, payload) =>
    apiRequest('/api/manager/meals', { method: 'POST', token, body: payload }),
  updateMeal: (token, mealId, payload) =>
    apiRequest(`/api/manager/meals/${mealId}`, { method: 'PATCH', token, body: payload }),
  getPrepSummary: (token, mealId) =>
    apiRequest(`/api/manager/prep-summary?meal_id=${encodeURIComponent(mealId)}`, { token }),
  getTodayPrep: (token) => apiRequest('/api/manager/today-prep', { token }),
  getUnresponsiveStudents: (token, mealId) =>
    apiRequest(`/api/manager/meals/${mealId}/unresponsive`, { token }),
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
  getForecast: (token, days = 7) =>
    apiRequest(`/api/manager/forecast?days=${encodeURIComponent(days)}`, { token }),
  logWaste: (token, payload) =>
    apiRequest('/api/manager/waste', { method: 'POST', token, body: payload }),
  getAnalytics: (token) => apiRequest('/api/manager/analytics', { token }),

  // Notifications
  getNotifications: (token) => apiRequest('/api/notifications', { token }),
  markNotificationRead: (token, notifId) =>
    apiRequest(`/api/notifications/${notifId}/read`, { method: 'POST', token }),
  markAllNotificationsRead: (token) =>
    apiRequest('/api/notifications/read-all', { method: 'POST', token }),

  // Real-Time Server Clock, Standard Schedules & Daily Meal Polls
  getServerTime: () => apiRequest('/api/time'),
  getStandardSchedules: () => apiRequest('/api/schedules/standard'),
  getPolls: (token, scope = 'today') =>
    apiRequest(`/api/polls?scope=${encodeURIComponent(scope)}`, { token }),
  createPoll: (token, payload) =>
    apiRequest('/api/manager/polls', { method: 'POST', token, body: payload }),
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

  // Special Meal Requests
  getSpecialRequests: (token) => apiRequest('/api/special-requests', { token }),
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
  getComplaintContacts: (token) => apiRequest('/api/complaints/contacts', { token }),
  updateComplaintContacts: (token, payload) =>
    apiRequest('/api/manager/complaints/contacts', {
      method: 'PATCH',
      token,
      body: payload,
    }),
  getComplaints: (token) => apiRequest('/api/complaints', { token }),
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

  // Strict Charter, Missed-Meal Care & Welfare Summary
  getCharter: () => apiRequest('/api/welfare/charter'),
  getMedicalGuide: () => apiRequest('/api/welfare/medical-guide'),
  getCareRequests: (token) => apiRequest('/api/care-requests', { token }),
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
  getWalletTopups: (token) => apiRequest('/api/wallet/topups', { token }),
  createWalletTopup: (token, payload) =>
    apiRequest('/api/wallet/topups', { method: 'POST', token, body: payload }),
  demoInstantTopup: (token, amountPaise) =>
    apiRequest('/api/wallet/topups/demo-instant', {
      method: 'POST',
      token,
      body: { amount_paise: amountPaise },
    }),
  cancelWalletTopup: (token, topupId) =>
    apiRequest(`/api/wallet/topups/${topupId}/cancel`, { method: 'POST', token }),
  reviewWalletTopup: (token, topupId, payload) =>
    apiRequest(`/api/manager/wallet/topups/${topupId}/review`, {
      method: 'POST',
      token,
      body: payload,
    }),

  // Meal Transfers, Surplus Alerts & Gentle No-Show Nudge
  getTransfers: (token) => apiRequest('/api/transfers', { token }),
  createTransfer: (token, payload) =>
    apiRequest('/api/transfers', { method: 'POST', token, body: payload }),
  cancelTransfer: (token, transferId) =>
    apiRequest(`/api/transfers/${transferId}/cancel`, { method: 'POST', token }),
  getNoShowStats: (token) => apiRequest('/api/student/no-show-stats', { token }),
  getSurplusAlerts: (token, mealId = null) =>
    apiRequest(
      mealId ? `/api/manager/surplus-alerts?meal_id=${encodeURIComponent(mealId)}` : '/api/manager/surplus-alerts',
      { token },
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
