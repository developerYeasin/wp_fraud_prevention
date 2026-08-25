const TOKEN_KEY = 'bizscal.token';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode — the session just won't survive a reload */
  }
}

/**
 * Thin fetch wrapper: attaches the JWT, unwraps JSON, and turns any non-2xx
 * into a thrown Error carrying the server's message.
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    signal,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 300) };
  }

  if (!response.ok) {
    if (response.status === 401) setToken('');
    const err = new Error(data?.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.details = data?.details;
    throw err;
  }

  return data;
}

export const money = (amount, currency = 'BDT') =>
  currency === 'USD'
    ? `$${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
    : `৳${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

export const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export function daysUntil(value) {
  if (!value) return null;
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86400000);
}
