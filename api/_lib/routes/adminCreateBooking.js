import { getActor, getAdminClient, publicBooking } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { enforceRateLimit } from '../rateLimit.js';
import { auditRequest, redactChanges } from '../audit.js';
import { createBookingRecord } from '../bookings.js';
import { sendBookingEmail } from '../notifications.js';

// A booking the office writes on a guest's behalf: a walk-in at the desk, a
// phone call, a regular who transfers the money directly.
//
// It reuses the same creation path as the website — the same availability check,
// the same pricing engine, the same reference and guest token — so a manual
// booking can never be the one row in the table with a different shape. What it
// adds is the two things only a human at the desk knows: that money has been
// taken, and that this room is therefore committed.
const OFFICE_HOLD_HOURS = 48;

export default async function handler(req, res) {
  try {
    requireMethod(req);
    const actor = await getActor(req);
    if (!actor.privileged) throw new ApiError(403, 'Staff access required.', 'forbidden');
    await enforceRateLimit(req, 'admin-booking', 60, 3600);

    const body = req.body || {};
    const paidNow = body.payment_received === true;
    // Two people are on every office booking: the client it is for, and the
    // person who took it. The dialog sends the name the desk types; a signed-in
    // staff account fills it in if the client is old or the field is blank.
    const bookedByName = String(body.booked_by_name || '').trim().slice(0, 120)
      || String(actor.staff?.full_name || '').trim()
      || actor.staff?.email
      || 'Admin';
    const bookedBy = {
      booked_by_name: bookedByName,
      booked_by_email: actor.staff?.email || null,
      booked_by_id: actor.staff?.id || null,
      booked_by_role: actor.staff ? (actor.staff.role === 'admin' ? 'admin' : 'staff') : 'admin',
    };
    // Recording money as received is an administrator's decision, exactly as it
    // is on the bookings table. Front-desk staff can still take the booking.
    if (paidNow && !actor.isAdmin) throw new ApiError(403, 'Only an administrator can record a payment.', 'forbidden');

    const client = getAdminClient();
    const created = await createBookingRecord(client, {
      ...body,
      payment_method: 'office',
    });

    const now = new Date().toISOString();
    // Paid at the desk: confirmed and blocking immediately. Not paid: the room
    // is held for two days under the normal hold rules, so the board shows it
    // honestly as a pending hold rather than pretending it is a sale.
    const patch = paidNow
      ? {
          ...bookedBy,
          payment_status: 'paid',
          booking_status: 'confirmed',
          hold_expires_at: null,
          transfer_status: null,
          payment_verified_at: now,
          payment_verified_by: actor.staff?.id || 'admin',
        }
      : {
          ...bookedBy,
          booking_status: 'pending',
          hold_expires_at: new Date(Date.now() + OFFICE_HOLD_HOURS * 3600_000).toISOString(),
        };

    const { data: booking, error } = await client.from('bookings').update(patch).eq('id', created.id).select().single();
    if (error) {
      // The booking itself exists; only the payment state failed to stick.
      throw new ApiError(503, 'The booking was saved but its payment status could not be set. Open it on the bookings screen and confirm it there.');
    }

    await auditRequest(req, {
      actor,
      action: 'create',
      entity: 'Booking',
      entityId: booking.id,
      summary: `Manual booking by ${bookedByName} for ${booking.guest_name}: ${booking.item_name} · ${booking.start_date} → ${booking.end_date} · ${paidNow ? 'paid at the desk' : 'payment pending'}`,
      changes: redactChanges({
        booking_reference: booking.booking_reference,
        guest_email: booking.guest_email,
        booked_by_name: bookedByName,
        payment_method: 'office',
        total_amount: booking.total_amount,
      }),
    });

    // A guest who paid deserves the confirmation the website would have sent.
    // An unpaid one is not told anything yet, because nothing is confirmed.
    let emailed = false;
    if (paidNow) {
      try {
        const result = await sendBookingEmail(client, booking, {});
        emailed = !result?.skipped;
      } catch (mailError) {
        console.error('[manual-booking] confirmation email', mailError?.code || mailError?.message);
      }
    }

    return res.status(201).json({
      booking: publicBooking(booking),
      paid: paidNow,
      holdExpiresAt: booking.hold_expires_at,
      emailed,
    });
  } catch (error) { return sendError(res, error); }
}
