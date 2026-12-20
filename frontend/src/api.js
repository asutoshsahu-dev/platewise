const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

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
    const message =
      (data && typeof data.detail === 'string' && data.detail) ||
      (data && Array.isArray(data.detail) && data.detail[0]?.msg) ||
      `Request failed (${response.status})`;
    throw new ApiError(message, response.status, data);
  }

  return data;
}

export const api = {
  // Auth
  register: (payload) => apiRequest('/api/auth/register', { method: 'POST', body: payload }),
  login: (payload) => apiRequest('/api/auth/login', { method: 'POST', body: payload }),
  demoLogin: (role) => apiRequest('/api/auth/demo', { method: 'POST', body: { role } }),

  // Student
  getUpcomingMeals: (token) => apiRequest('/api/meals/upcoming', { token }),
  setPreference: (token, mealId, status) =>
    apiRequest(`/api/meals/${mealId}/preference`, {
      method: 'POST',
      token,
      body: { status },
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
  getManagerMeals: (token) => apiRequest('/api/manager/meals', { token }),
  createMeal: (token, payload) =>
    apiRequest('/api/manager/meals', { method: 'POST', token, body: payload }),
  updateMeal: (token, mealId, payload) =>
    apiRequest(`/api/manager/meals/${mealId}`, { method: 'PATCH', token, body: payload }),
  getPrepSummary: (token, mealId) =>
    apiRequest(`/api/manager/prep-summary?meal_id=${encodeURIComponent(mealId)}`, { token }),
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
};
