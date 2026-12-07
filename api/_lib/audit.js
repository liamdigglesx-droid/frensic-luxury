import { getActor, getAdminClient } from './supabase.js';
import { clientIp } from './http.js';

// An audit entry must never break the action it is describing, so failures are
// reported to the server log and swallowed. The trail is best-effort by design;
// the alternative is losing the password change because the log insert failed.
export async function writeAudit(actor, entry) {
  try {
    const client = getAdminClient();
    const values = {
      actor_id: actor?.staff?.id || null,
      actor_email: actor?.staff?.email || null,
      actor_role: actor?.staff?.role || (actor?.admin ? 'admin' : null),
      actor_kind: actor?.admin ? 'admin' : 'staff',
      action: String(entry.action || 'update').slice(0, 60),
      entity: entry.entity ? String(entry.entity).slice(0, 40) : null,
      entity_id: entry.entityId ? String(entry.entityId).slice(0, 80) : null,
      summary: entry.summary ? String(entry.summary).slice(0, 300) : null,
      changes: entry.changes ?? null,
      ip: entry.ip ? String(entry.ip).slice(0, 60) : null,
    };
    const { error } = await client.from('audit_logs').insert(values);
    if (error) console.error('[audit]', error.message);
    return !error;
  } catch (error) {
    console.error('[audit]', error?.message || error);
    return false;
  }
}

// Convenience for routes: work out who is acting and record the entry in one
// call. Returns the actor so callers do not have to resolve it twice.
export async function auditRequest(req, entry) {
  let actor = entry.actor;
  if (!actor) actor = await getActor(req);
  if (!actor?.privileged) return actor;
  // Service-role inserts are the only writers, so the actor kind is decided here
  // rather than trusted from the request.
  await writeAudit(actor, { ...entry, ip: entry.ip || clientIp(req) });
  return actor;
}

const REDACTED = '[redacted]';
const SECRET_FIELDS = new Set(['password', 'currentPassword', 'newPassword', 'password_hash', 'salt', 'guest_access_hash', 'token', 'sessionToken']);

// Audit records should show what changed without storing new secrets.
export function redactChanges(data) {
  if (!data || typeof data !== 'object') return null;
  const entries = Object.entries(data)
    .slice(0, 30)
    .map(([key, value]) => [key, SECRET_FIELDS.has(key) || /pass|secret|token|hash/i.test(key)
      ? REDACTED
      : (value && typeof value === 'object' ? 'object' : value)]);
  return Object.fromEntries(entries);
}
