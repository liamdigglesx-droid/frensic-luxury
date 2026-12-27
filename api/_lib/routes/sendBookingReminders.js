import { getActor, getAdminClient } from '../supabase.js';
import { ApiError, sendError } from '../http.js';
import { safeEqual } from '../admin.js';
import { isEmailConfigured, sendMail } from '../mail.js';
import { REMINDER_KINDS, reminderHtml, reminderMarker, reminderRecipients, reminderSubject } from '../reminders.js';

// The reminder sweep. Vercel Cron (or any scheduler) calls this; an
// administrator can also run it by hand from the panel to catch up.
//
// It is deliberately safe to call repeatedly: each reminder kind has its own
// "sent at" column and is only claimed once, so a sweep that runs every hour
// cannot spam a guest with the same email.
export default async function handler(req, res) {
  try {
    const method = req.method || 'POST';
    const scheduled = cronRequest(req);
    // Authenticate before discouraging the verb: an unauthorised GET is a
    // permission problem, not a formatting one, and should read as 403.
    const actor = scheduled ? { privileged: true, isAdmin: true } : await getActor(req);
    if (!scheduled && !actor.isAdmin) throw new ApiError(403, 'Administrator access required.', 'forbidden');
    if (!scheduled && method !== 'POST') throw new ApiError(405, 'Method not allowed', 'method_not_allowed');

    const body = req.body || {};
    const dryRun = body.dryRun === true || req.query?.dryRun === 'true';
    const kinds = Array.isArray(body.kinds) && body.kinds.length
      ? body.kinds.filter(kind => REMINDER_KINDS.includes(kind))
      : REMINDER_KINDS;
    if (!kinds.length) throw new ApiError(400, 'Choose at least one reminder to send.');

    const client = getAdminClient();
    const { data: due, error } = await client.rpc('booking_reminders_due', { p_now: new Date().toISOString() });
    if (error) throw new ApiError(503, 'The reminder queue is temporarily unavailable.');

    const queue = (due || []).filter(item => kinds.includes(item.reminder_kind));
    if (dryRun) {
      return res.json({
        dryRun: true,
        emailConfigured: isEmailConfigured(),
        due: queue.map(item => ({
          bookingId: item.booking_id,
          kind: item.reminder_kind,
          dueAt: item.due_at,
          guestEmail: item.guest_email,
          guestName: item.guest_name,
          itemName: item.item_name,
          bookingReference: item.booking_reference,
        })),
      });
    }

    if (!isEmailConfigured()) throw new ApiError(503, 'Email delivery is not configured.', 'email_unconfigured');

    const admins = await reminderRecipients(client);
    const summary = { checked: queue.length, sent: 0, skipped: 0, failed: 0, completed: 0, reminders: [] };

    for (const item of queue) {
      const marker = reminderMarker(item.reminder_kind);
      if (!marker) { summary.skipped += 1; continue; }

      const { data: booking } = await client.from('bookings').select('*').eq('id', item.booking_id).single();
      // Already handled, or the booking changed since the queue was built.
      if (!booking || booking[marker]) { summary.skipped += 1; continue; }

      const guestEmail = String(booking.guest_email || '').trim().toLowerCase();
      let guestDelivered = false;

      if (guestEmail.includes('@')) {
        try {
          await sendMail({
            to: guestEmail,
            subject: reminderSubject(item.reminder_kind, booking, 'guest'),
            html: reminderHtml(item.reminder_kind, booking, 'guest'),
          });
          guestDelivered = true;
        } catch (error) {
          console.error('[reminders] guest', item.reminder_kind, error?.code || error?.message);
        }
      }

      let adminDelivered = 0;
      for (const email of admins) {
        if (email === guestEmail) { adminDelivered += 1; continue; }
        try {
          await sendMail({
            to: email,
            subject: reminderSubject(item.reminder_kind, booking, 'admin'),
            html: reminderHtml(item.reminder_kind, booking, 'admin'),
          });
          adminDelivered += 1;
        } catch (error) {
          console.error('[reminders] admin', item.reminder_kind, error?.code || error?.message);
        }
      }

      if (!guestDelivered && adminDelivered === 0) {
        // Nothing went out: leave the marker clear so the next sweep retries.
        summary.failed += 1;
        continue;
      }

      const now = new Date().toISOString();
      const patch = { [marker]: now };

      // A stay whose checkout has passed is finished. Recording it here keeps
      // the apartment's "Unavailable" countdown from running past its own end.
      if (item.reminder_kind === 'checkout' && ['confirmed', 'checked_in'].includes(booking.booking_status)) {
        patch.booking_status = 'completed';
        patch.checked_out_at = booking.checked_out_at || now;
        summary.completed += 1;
      }

      const claim = await client.from('bookings').update(patch).eq('id', booking.id).is(marker, null).select();
      if (claim.error) {
        summary.failed += 1;
        continue;
      }
      if (!claim.data?.length) { summary.skipped += 1; continue; }

      summary.sent += 1;
      summary.reminders.push({
        bookingId: booking.id,
        kind: item.reminder_kind,
        guest: guestEmail,
        admins: adminDelivered,
        reference: booking.booking_reference,
      });
    }

    return res.json({ success: true, ...summary });
  } catch (error) { return sendError(res, error); }
}

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET` once that variable is
// configured, which is the only proof worth trusting: the `x-vercel-cron`
// header can be set by anyone. That header is accepted only when no secret
// exists yet, so a fresh deployment can still be scheduled before the secret is
// added — never as a way around one.
function cronRequest(req) {
  const secret = process.env.REMINDER_CRON_SECRET || process.env.CRON_SECRET;
  const provided = req.headers?.['x-reminder-secret']
    || req.query?.secret
    || req.body?.secret
    || (String(req.headers?.authorization || '').startsWith('Bearer ') ? String(req.headers.authorization).slice(7) : '');

  if (secret) return Boolean(provided) && safeEqual(String(provided), String(secret));
  return Boolean(req.headers?.['x-vercel-cron']);
}
