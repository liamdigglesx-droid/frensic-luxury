import crypto from 'node:crypto';
import { getAdminClient } from './supabase.js';
import { clientIp } from './http.js';

// Visitor analytics is deliberately coarse: we count visits, not visitors.
// The hash is salted per day, so the same browser cannot be followed across
// days, and the raw IP never leaves this function.
export function visitorHash(req, day = new Date().toISOString().slice(0, 10)) {
  const secret = process.env.ANALYTICS_SALT || 'frensic-analytics';
  return crypto.createHash('sha256').update(`${secret}:${day}:${clientIp(req)}`).digest('hex').slice(0, 32);
}

export function describeDevice(userAgent = '') {
  const agent = String(userAgent).toLowerCase();
  const device = /ipad|tablet|kindle|playbook|silk/.test(agent)
    ? 'tablet'
    : /mobi|iphone|android|blackberry|iemobile|opera mini/.test(agent) ? 'mobile' : 'desktop';
  const browser = /edg\//.test(agent) ? 'Edge'
    : /opr\/|opera/.test(agent) ? 'Opera'
    : /firefox/.test(agent) ? 'Firefox'
    : /chrome|crios/.test(agent) ? 'Chrome'
    : /safari/.test(agent) ? 'Safari' : 'Other';
  const os = /windows/.test(agent) ? 'Windows'
    : /android/.test(agent) ? 'Android'
    : /iphone|ipad|ipod|ios/.test(agent) ? 'iOS'
    : /mac os/.test(agent) ? 'macOS'
    : /linux/.test(agent) ? 'Linux' : 'Other';
  return { device, browser, os };
}

// Only the host is kept, so a referrer cannot carry a search term or a token.
export function referrerHost(value) {
  if (!value) return null;
  try {
    return new URL(String(value)).hostname.toLowerCase().slice(0, 120) || null;
  } catch { return null; }
}

export function normalisePath(value) {
  const raw = String(value || '/').split('?')[0].split('#')[0];
  if (!raw.startsWith('/')) return '/';
  // Ignore dashboard deep links: staff screens are not guest traffic.
  if (raw.startsWith('/dashboard') || raw.startsWith('/staff')) return '/internal';
  return raw.slice(0, 160);
}

export async function recordVisit(client, { path, referrer, userAgent, country, req }) {
  const { device, browser, os } = describeDevice(userAgent);
  const { error } = await client.rpc('record_analytics_view', {
    p_visitor_hash: visitorHash(req),
    p_path: normalisePath(path),
    p_referrer_host: referrerHost(referrer),
    p_device: device,
    p_browser: browser,
    p_os: os,
    p_country: country ? String(country).slice(0, 8) : null,
  });
  return !error;
}

export async function loadAnalytics(days = 30) {
  const client = getAdminClient();
  const { data, error } = await client.rpc('analytics_summary', { p_days: days });
  if (error) return null;
  return data;
}
