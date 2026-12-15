const BASE = '/api';

// "Sudo mode": downloading/restoring a backup, managing users and creating
// API tokens answer 403 { code: 'reauth_required' } until the password was
// re-entered on this session in the last 10 minutes. The admin shell
// registers a handler (ReauthDialog in components/AdminUI.jsx) that asks for
// it and resolves true once confirmed, false when cancelled; the request is
// then retried once. Without a handler (public form pages) the 403 stands.
let reauthHandler = null;
let pendingReauth = null;

export function setReauthHandler(handler) {
  reauthHandler = handler;
}

// Concurrent requests share one prompt.
function askForReauth() {
  if (!reauthHandler) return Promise.resolve(false);
  if (!pendingReauth) {
    pendingReauth = Promise.resolve()
      .then(() => reauthHandler())
      .catch(() => false)
      .finally(() => { pendingReauth = null; });
  }
  return pendingReauth;
}

async function needsReauth(res) {
  if (res.status !== 403 || !reauthHandler) return false;
  try {
    return (await res.clone().json()).code === 'reauth_required';
  } catch {
    return false;
  }
}

export const REAUTH_CANCELLED_MESSAGE = 'Cancelled: this action needs your password, so nothing was done.';

async function fetchWithReauth(url, init) {
  const res = await fetch(url, init);
  if (!(await needsReauth(res))) return res;
  if (!(await askForReauth())) {
    const err = new Error(REAUTH_CANCELLED_MESSAGE);
    err.status = 403;
    err.code = 'reauth_cancelled';
    throw err;
  }
  return fetch(url, init);
}

function submissionQuery(params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  return query.toString();
}

async function request(path, options = {}) {
  const res = await fetchWithReauth(`${BASE}${path}`, {
    credentials: 'include',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  if (res.status === 401 && !path.includes('/auth/')) {
    window.location.replace('/login');
    throw new Error('Session expired');
  }
  const text = await res.text();
  if (!text) {
    if (!res.ok) throw new Error('Request failed');
    return;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON response');
  }
  if (!res.ok) {
    // Keep the server's machine-readable details (e.g. a calon slot that was
    // taken meanwhile: code + fieldId) for callers that react to them.
    const err = new Error(data.error || 'Request failed');
    err.status = res.status;
    err.code = data.code;
    err.fieldId = data.fieldId;
    throw err;
  }
  return data;
}

export const api = {
  // Resolves to { user } or, for two-factor accounts on a new browser,
  // { twoFactorRequired, challenge, email } — then call verifyLogin().
  login: (email, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  verifyLogin: (challenge, code, remember) => request('/auth/login/verify', { method: 'POST', body: JSON.stringify({ challenge, code, remember }) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),

  // Own account: password, two-factor login, sessions, remembered browsers
  getAccount: () => request('/auth/account'),
  changePassword: (currentPassword, newPassword) => request('/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  startTwoFactor: (password) => request('/auth/2fa/start', { method: 'POST', body: JSON.stringify({ password }) }),
  confirmTwoFactor: (challenge, code) => request('/auth/2fa/confirm', { method: 'POST', body: JSON.stringify({ challenge, code }) }),
  disableTwoFactor: (password) => request('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password }) }),
  revokeSession: (id) => request(`/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => request('/auth/sessions/revoke-others', { method: 'POST' }),
  forgetDevice: (id) => request(`/auth/devices/${id}`, { method: 'DELETE' }),
  // Sudo mode: unlocks the guarded admin actions for 10 minutes on this session.
  confirmPassword: (password) => request('/auth/confirm-password', { method: 'POST', body: JSON.stringify({ password }) }),

  getForms: () => request('/forms'),
  getForm: (id) => request(`/forms/${id}`),
  createForm: (data) => request('/forms', { method: 'POST', body: JSON.stringify(data) }),
  updateForm: (id, data) => request(`/forms/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  cloneForm: (id) => request(`/forms/${id}/clone`, { method: 'POST' }),
  deleteForm: (id) => request(`/forms/${id}`, { method: 'DELETE' }),
  testCalonConnection: (id, data) => request(`/forms/${id}/calon-test`, { method: 'POST', body: JSON.stringify(data) }),

  // `filters`: { utm_source, utm_medium, utm_campaign, google_ads_click } — empty values are left out.
  getSubmissions: (formId, page = 1, filters = {}) => request(`/submissions/${formId}?${submissionQuery({ page, ...filters })}`),
  getSubmissionFilters: (formId, status = 'ok') => request(`/submissions/${formId}/filters${status === 'spam' ? '?status=spam' : ''}`),
  getSubmissionIntegrations: (formId, submissionId) => request(`/submissions/${formId}/${submissionId}/integrations`),
  deleteSubmission: (formId, submissionId) => request(`/submissions/${formId}/${submissionId}`, { method: 'DELETE' }),
  releaseSubmission: (formId, submissionId) => request(`/submissions/${formId}/${submissionId}/release`, { method: 'POST' }),
  exportSubmissions: (formId, filters = {}) => {
    const query = submissionQuery(filters);
    return `${BASE}/submissions/${formId}/export${query ? `?${query}` : ''}`;
  },

  getIntegrations: (formId) => request(`/integrations/${formId}`),
  createIntegration: (formId, data) => request(`/integrations/${formId}`, { method: 'POST', body: JSON.stringify(data) }),
  updateIntegration: (formId, id, data) => request(`/integrations/${formId}/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteIntegration: (formId, id) => request(`/integrations/${formId}/${id}`, { method: 'DELETE' }),
  testIntegration: (formId, id) => request(`/integrations/${formId}/${id}/test`, { method: 'POST' }),
  getDeliveries: (formId) => request(`/integrations/${formId}/deliveries`),
  retryDelivery: (formId, deliveryId) => request(`/integrations/${formId}/deliveries/${deliveryId}/retry`, { method: 'POST' }),

  // API tokens (read-only programmatic access, e.g. the lodgely connector)
  getApiTokens: () => request('/auth/tokens'),
  createApiToken: (name) => request('/auth/tokens', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteApiToken: (id) => request(`/auth/tokens/${id}`, { method: 'DELETE' }),

  // User management (admin)
  getUsers: () => request('/auth/users'),
  createUser: (data) => request('/auth/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id, data) => request(`/auth/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteUser: (id) => request(`/auth/users/${id}`, { method: 'DELETE' }),
  revokeUserSessions: (id) => request(`/auth/users/${id}/revoke-sessions`, { method: 'POST' }),

  // Analytics
  getAnalyticsOverview: (days = 30) => request(`/analytics/overview?days=${days}`),
  // params: { from, to, compareFrom?, compareTo? } (UTC days, inclusive)
  getAnalyticsDetail: (formId, params) => request(`/analytics/${formId}?${new URLSearchParams(params)}`),

  getSettings: () => request('/settings'),
  updateSettings: (key, value) => request(`/settings/${key}`, { method: 'PUT', body: JSON.stringify(value) }),

  // Outgoing system mail (admin only; SMTP_* env wins over the UI)
  getMailStatus: () => request('/admin/mail'),
  // { host, port, secure, requireTLS, user, password?, from, skipVerify? };
  // an omitted password keeps the stored one, '' removes it.
  saveMailSettings: (data) => request('/admin/mail', { method: 'PUT', body: JSON.stringify(data) }),
  deleteMailSettings: () => request('/admin/mail', { method: 'DELETE' }),
  sendTestMail: () => request('/admin/mail/test', { method: 'POST' }),

  // Backup & restore (admin only)
  getBackupInfo: () => request('/admin/backup/info'),
  downloadBackup: async () => {
    const res = await fetchWithReauth(`${BASE}/admin/backup`, { credentials: 'include' });
    if (!res.ok) {
      let message = 'Backup download failed';
      try { message = (await res.json()).error || message; } catch { /* non-JSON */ }
      throw new Error(message);
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/);
    return { blob: await res.blob(), filename: match ? match[1] : 'openflow-backup.json' };
  },
  restoreBackup: (backup) => request('/admin/restore', { method: 'POST', body: JSON.stringify(backup) }),

  getPublicForm: (slug) => request(`/public/form/${slug}`),
  // `spam` = { startToken, hp }: the spam filter's start token (from the form
  // load) and the honeypot input's value (FormRenderer.jsx).
  submitForm: (slug, data, tracking, spam = {}) => request(`/public/form/${slug}/submit`, {
    method: 'POST',
    body: JSON.stringify({ data, tracking, startToken: spam.startToken, hp: spam.hp }),
  }),
};
