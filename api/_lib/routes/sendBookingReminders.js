import crypto from 'node:crypto';
import { getActor, getAdminClient, hashGuestToken } from '../supabase.js';
import { ApiError, sendError } from '../http.js';
import { safeEqual } from '../admin.js';
import { isEmailConfigured, sendMail } from '../mail.js';
import { REMINDER_KINDS, reminderHtml, reminderMarker, reminderRecipients, reminderSubject } from '../reminders.js';
import { REVIEW_KIND, reviewLink, reviewRequestHtml, reviewRequestSubject, siteBase } from '../reviewRequests.js';

// The reminder sweep. Vercel Cron (or any scheduler) calls this; an
// administrator can also run it by hand from the panel to catch up.
//
// It is deliberately safe to call repeatedly: each reminder kind has its own
// "sent at" column and is only claimed once, so a sweep that runs every hour
// cannot spam a guest with the same email.
//
// The same sweep also asks yesterday's guests how their stay was. The review
// request lives here rather than in its own cron because Vercel Hobby allows one
// daily schedule, and one queue an operator can run by hand is easier to trust
// than two.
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
      ? body.kinds.filter(kind => REMINDER_KINDS.includes(kind) || kind === REVIEW_KIND)
      : [...REMINDER_KINDS, REVIEW_KIND];
    if (!kinds.length) throw new ApiError(400, 'Choose at least one reminder to send.');

    const client = getAdminClient();
    const now = new Date().toISOString();
    const { data: due, error } = await client.rpc('booking_reminders_due', { p_now: now });
    if (error) throw new ApiError(503, 'The reminder queue is temporarily unavailable.');

    const queue = (due || []).filter(item => kinds.includes(item.reminder_kind));

    let reviewQueue = [];
    if (kinds.includes(REVIEW_KIND)) {
      const { data: reviews, error: reviewError } = await client.rpc('booking_review_requests_due', { p_now: now });
      // A deployment that has not run the review migration yet still sends the
      // arrival and departure reminders it always did.
      if (reviewError) console.error('[reminders] review queue', reviewError.code || reviewError.message);
      else reviewQueue = reviews || [];
    }

    if (dryRun) {
      return res.json({
        dryRun: true,
        emailConfigured: isEmailConfigured(),
        due: [
          ...queue.map(item => ({
            bookingId: item.booking_id,
            kind: item.reminder_kind,
            dueAt: item.due_at,
            guestEmail: item.guest_email,
            guestName: item.guest_name,
            itemName: item.item_name,
            bookingReference: item.booking_reference,
          })),
          ...reviewQueue.map(item => ({
            bookingId: item.booking_id,
            kind: REVIEW_KIND,
            dueAt: item.due_at,
            guestEmail: item.guest_email,
            guestName: item.guest_name,
            itemName: item.item_name,
            bookingReference: item.booking_reference,
          })),
        ],
      });
    }

    if (!isEmailConfigured()) throw new ApiError(503, 'Email delivery is not configured.', 'email_unconfigured');

    const admins = await reminderRecipients(client);
    const summary = { checked: queue.length + reviewQueue.length, sent: 0, skipped: 0, failed: 0, completed: 0, reviewRequests: 0, reminders: [] };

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

    // ------------------------------------------------------- review requests --
    for (const item of reviewQueue) {
      const { data: booking } = await client.from('bookings').select('*').eq('id', item.booking_id).maybeSingle();
      if (!booking || booking.reminder_review_sent_at) { summary.skipped += 1; continue; }
      const guestEmail = String(booking.guest_email || '').trim().toLowerCase();
      if (!guestEmail.includes('@')) { summary.skipped += 1; continue; }

      // Without a base URL there is no link to put in the email, so the request
      // waits rather than going out broken.
      const base = siteBase();
      if (!base) { summary.failed += 1; continue; }

      const token = crypto.randomBytes(32).toString('base64url');
      const claim = await client
        .from('bookings')
        .update({ reminder_review_sent_at: new Date().toISOString(), review_token_hash: hashGuestToken(token) })
        .eq('id', booking.id)
        .is('reminder_review_sent_at', null)
        .select();
      if (claim.error) { summary.failed += 1; continue; }
      if (!claim.data?.length) { summary.skipped += 1; continue; }

      try {
        await sendMail({
          to: guestEmail,
          subject: reviewRequestSubject(booking),
          html: reviewRequestHtml(booking, reviewLink({ bookingId: booking.id, token, base })),
        });
        summary.sent += 1;
        summary.reviewRequests += 1;
        summary.reminders.push({
          bookingId: booking.id,
          kind: REVIEW_KIND,
          guest: guestEmail,
          admins: 0,
          reference: booking.booking_reference,
        });
      } catch (mailError) {
        // Nothing reached the guest: release the claim so the next sweep retries.
        console.error('[reminders] review request', mailError?.code || mailError?.message);
        await client.from('bookings').update({ reminder_review_sent_at: null, review_token_hash: null }).eq('id', booking.id);
        summary.failed += 1;
      }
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
