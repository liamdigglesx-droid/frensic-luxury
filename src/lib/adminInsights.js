// Admin-only reporting calls. The admin token set at sign-in travels in the
// header the API already trusts, so these endpoints stay closed to the public.
const TOKEN_KEY = 'frensic_admin_token';

async function adminRequest(path, payload) {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const response = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Admin-Token': token } : {}),
    },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: 'The server returned an invalid response.' }; }
  if (!response.ok) {
    const error = Object.assign(new Error(data.error || 'Request failed'), { response: { data, status: response.status } });
    throw error;
  }
  return data;
}

export const adminAnalytics = {
  summary: (days = 30) => adminRequest('analytics', { action: 'summary', days }),
  audit: ({ limit = 50, offset = 0, entity = null, actorKind = null, search = null } = {}) =>
    adminRequest('analytics', { action: 'audit', limit, offset, entity, actorKind, search }),
  record: ({ event = 'view', entity = null, entityId = null, summary = null } = {}) =>
    adminRequest('analytics', { action: 'record', event, entity, entityId, summary }),
};

// The public site reports which page was opened. It never sends an identifier,
// only the path and the referring host.
export function trackPageView(path) {
  if (typeof window === 'undefined') return;
  try {
    fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ action: 'notify', path, referrer: document.referrer || '' }),
    }).catch(() => {});
  } catch { /* analytics must never break the page */ }
}
