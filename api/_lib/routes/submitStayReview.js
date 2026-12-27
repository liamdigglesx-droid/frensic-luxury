import { getAdminClient, hashGuestToken } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { enforceRateLimit } from '../rateLimit.js';
import { safeEqual } from '../admin.js';
import { isEmailConfigured, sendMail } from '../mail.js';
import { reminderRecipients } from '../reminders.js';
import { reviewReceivedHtml, reviewReceivedSubject, siteBase } from '../reviewRequests.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The answer to "how was your stay?".
//
// The link in the request email carries a booking id and a random token. Only
// the token's hash is stored, so the link is the credential: it works without a
// login, cannot be guessed from a booking reference, and cannot be replayed into
// a second review for the same stay. The review is stored unpublished and the
// team is emailed the moment it lands, because a one-star review that sits
// unseen for a week is worse than no review at all.
export default async function handler(req, res) {
  try {
    requireMethod(req);
    await enforceRateLimit(req, 'stay-review', 12, 3600);

    const body = req.body || {};
    const bookingId = String(body.bookingId || body.booking_id || '').trim();
    const token = String(body.token || '').trim();
    if (!UUID.test(bookingId)) throw new ApiError(400, 'This review link is incomplete.', 'link_incomplete');
    if (token.length < 20) throw new ApiError(400, 'This review link is incomplete.', 'link_incomplete');

    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ApiError(400, 'Choose a rating from one to five stars.', 'rating_required');

    const headline = String(body.headline || '').trim().slice(0, 120);
    const text = String(body.body || body.comment || '').trim().slice(0, 2000);
    if (text.length < 5) throw new ApiError(400, 'Tell us a little about your stay — a sentence is enough.', 'review_too_short');

    const client = getAdminClient();
    const { data: booking, error } = await client.from('bookings').select('*').eq('id', bookingId).maybeSingle();
    if (error) throw new ApiError(503, 'The review could not be saved right now.', 'review_unavailable');

    // One message for a bad id, a stale token and a booking that never asked for
    // a review: a stranger probing ids learns nothing about which ones exist.
    const hash = booking?.review_token_hash;
    if (!booking || !hash || !safeEqual(hashGuestToken(token), String(hash))) {
      throw new ApiError(403, 'This review link is no longer valid. Reply to the email we sent you and we will help.', 'link_invalid');
    }

    const endsAt = booking.ends_at ? Date.parse(booking.ends_at) : Date.parse(`${booking.end_date}T11:00:00Z`);
    if (Number.isFinite(endsAt) && endsAt > Date.now()) {
      throw new ApiError(400, 'You can review this stay once it has finished.', 'stay_not_finished');
    }

    const { data: existing } = await client.from('reviews').select('id').eq('booking_id', booking.id).maybeSingle();
    if (existing) throw new ApiError(409, 'We already have your review for this stay. Thank you.', 'already_reviewed');

    const guestName = String(body.name || booking.guest_name || '').trim().slice(0, 120) || 'A guest';
    const record = {
      booking_id: booking.id,
      guest_name: guestName,
      guest_title: booking.item_name ? String(booking.item_name).slice(0, 120) : null,
      headline: headline || `${rating} star${rating === 1 ? '' : 's'} at ${booking.item_name || 'Frensic Luxury'}`,
      body: text,
      rating,
      service_type: booking.booking_type === 'drive' ? 'drive' : 'stay',
      status: 'pending',
      display_order: 0,
    };

    const { data: review, error: insertError } = await client.from('reviews').insert(record).select().single();
    if (insertError) {
      // 23505 is the one-review-per-stay index: a double tap, not a failure.
      if (insertError.code === '23505' || String(insertError.message || '').includes('duplicate key')) {
        throw new ApiError(409, 'We already have your review for this stay. Thank you.', 'already_reviewed');
      }
      throw new ApiError(503, 'The review could not be saved right now.', 'review_unavailable');
    }

    // Telling the team must never cost the guest their review: it is already
    // saved, so a mail failure is reported rather than thrown.
    let notified = 0;
    if (isEmailConfigured()) {
      const base = siteBase();
      const adminUrl = base ? `${base}/dashboard/admin/reviews` : null;
      for (const email of await reminderRecipients(client)) {
        try {
          await sendMail({
            to: email,
            subject: reviewReceivedSubject(review, booking),
            html: reviewReceivedHtml(review, booking, { adminUrl }),
          });
          notified += 1;
        } catch (mailError) {
          console.error('[review] admin notification', mailError?.code || mailError?.message);
        }
      }
    }

    return res.status(201).json({
      success: true,
      review: { id: review.id, rating: review.rating, status: review.status, headline: review.headline },
      notified,
    });
  } catch (error) { return sendError(res, error); }
}
