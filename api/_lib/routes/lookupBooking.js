import { getAdminClient, publicBooking } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { enforceRateLimit } from '../rateLimit.js';

const REFERENCE = /^[A-Z0-9-]{6,40}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Normalises user typing: "fl 6d029a2d", "FL-6D029A2D " → "FL-6D029A2D".
export function normalizeReference(value) {
  const compact = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = compact.startsWith('FL') ? compact.slice(2) : compact;
  return body.length === 8 ? `FL-${body}` : String(value ?? '').trim().toUpperCase();
}

/**
 * Guest booking lookup.
 *
 * The reference is the secret: it is random, unguessable, and only ever shown to
 * the guest who created the booking. Requiring the email on the booking as well
 * means a leaked screenshot of one reservation does not expose anything else,
 * and the response still never includes another guest's data.
 *
 * Rate limited per IP so the reference space cannot be swept.
 */
export default async function handler(req, res) {
  try {
    requireMethod(req);
    await enforceRateLimit(req, 'booking-lookup', 10, 900);
    const { reference, email } = req.body || {};
    const normalized = normalizeReference(reference);
    const address = String(email ?? '').trim().toLowerCase();
    if (!REFERENCE.test(normalized || '') || normalized.length < 6) {
      throw new ApiError(400, 'Enter the booking reference from your confirmation.', 'reference_required');
    }
    if (!EMAIL.test(address) || address.length > 254) {
      throw new ApiError(400, 'Enter the email address used for the booking.', 'email_required');
    }
    const client = getAdminClient();
    const { data, error } = await client
      .from('bookings')
      .select('*')
      .eq('booking_reference', normalized)
      .maybeSingle();
    if (error) throw new ApiError(503, 'Booking lookup is temporarily unavailable.');
    // One generic message for a wrong reference and a mismatched email: a
    // distinct "email does not match" reply would confirm the reference exists.
    if (!data || String(data.guest_email || '').toLowerCase() !== address) {
      throw new ApiError(404, 'No booking matches that reference and email.', 'booking_not_found');
    }
    return res.json({ booking: publicBooking(data) });
  } catch (error) { return sendError(res, error); }
}
