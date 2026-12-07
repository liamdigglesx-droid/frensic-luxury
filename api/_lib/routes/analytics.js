import { getAdminClient, getActor } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { loadAnalytics, recordVisit } from '../analytics.js';
import { enforceRateLimit } from '../rateLimit.js';
import { auditRequest, redactChanges } from '../audit.js';

/**
 * Admin insights: visitor analytics and the audit trail.
 *
 * `action: 'notify'` is the one public action: the site reports a page view.
 * Everything else requires an administrator, because analytics and the audit
 * log describe the business and the people running it.
 */
export default async function handler(req, res) {
  try {
    requireMethod(req);
    const body = req.body || {};
    const action = body.action || 'summary';

    if (action === 'notify') {
      // Cheap ceiling per IP so a single browser cannot inflate the numbers.
      await enforceRateLimit(req, 'analytics-view', 120, 600);
      const client = getAdminClient();
      await recordVisit(client, {
        path: body.path,
        referrer: body.referrer,
        userAgent: req.headers?.['user-agent'],
        country: req.headers?.['x-vercel-ip-country'],
        req,
      });
      // A visit is plumbing, never a user-visible error.
      return res.json({ recorded: true });
    }

    const actor = await getActor(req);
    if (!actor.isAdmin) throw new ApiError(403, 'Administrator access required.', 'forbidden');
    const client = getAdminClient();

    if (action === 'summary') {
      const days = Number(body.days) || 30;
      if (!Number.isInteger(days) || days < 1 || days > 365) throw new ApiError(400, 'Invalid reporting window.');
      const analytics = await loadAnalytics(days);
      const [{ count: auditCount }, recentAudit] = await Promise.all([
        client.from('audit_logs').select('id', { count: 'exact', head: true }),
        client.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(8),
      ]);
      return res.json({
        analytics: analytics || {
          days, views: 0, visitors: 0, today_views: 0, today_visitors: 0,
          mobile_share: 0, daily: [], devices: [], referrers: [], top_pages: [],
        },
        auditCount: Number(auditCount || 0),
        recentAudit: recentAudit.data || [],
      });
    }

    if (action === 'audit') {
      const limit = Math.min(Math.max(Number(body.limit) || 50, 1), 200);
      const offset = Math.max(Number(body.offset) || 0, 0);
      let query = client.from('audit_logs').select('*', { count: 'exact' });
      if (body.entity) query = query.eq('entity', normaliseEntity(body.entity));
      if (body.actorKind) query = query.eq('actor_kind', body.actorKind === 'staff' ? 'staff' : 'admin');
      if (body.search) query = query.ilike('summary', `%${String(body.search).slice(0, 60)}%`);
      const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      if (error) throw new ApiError(503, 'The audit log is temporarily unavailable.');
      return res.json({ entries: data || [], total: Number(count || 0), limit, offset });
    }

    if (action === 'record') {
      // A deliberate staff action that has no natural write of its own, such as
      // exporting guest data or viewing a receipt. Bounded and typed so it
      // cannot become a free-text channel.
      await auditRequest(req, {
        action: normaliseAction(body.event),
        entity: body.entity ? String(body.entity).slice(0, 40) : null,
        entityId: body.entityId ? String(body.entityId).slice(0, 80) : null,
        summary: body.summary ? String(body.summary).slice(0, 300) : null,
        changes: redactChanges(body.changes),
      });
      return res.json({ recorded: true });
    }

    throw new ApiError(400, 'Unknown analytics action.', 'invalid_action');
  } catch (error) { return sendError(res, error); }
}

function normaliseEntity(value) {
  return String(value || '').slice(0, 40);
}

const AUDIT_ACTIONS = new Set(['view', 'export', 'download', 'print', 'login', 'logout', 'verify']);
function normaliseAction(value) {
  return AUDIT_ACTIONS.has(value) ? value : 'view';
}
