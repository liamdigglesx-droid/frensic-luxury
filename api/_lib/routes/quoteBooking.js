import { getAdminClient } from '../supabase.js';
import { requireMethod, sendError } from '../http.js';
import { enforceRateLimit } from '../rateLimit.js';
import { findCatalogItem, quoteBooking } from '../bookings.js';
import { availableExtras, eachNight } from '../pricing.js';
import { ApiError } from '../http.js';

// The guest-facing price. The booking page asks this rather than multiplying in
// the browser, so seasonal rates, fees, tax and extras are included before the
// guest sees a number — and the number Paystack opens with is the same one the
// booking was recorded at.
export default async function handler(req, res) {
  try {
    requireMethod(req);
    await enforceRateLimit(req, 'quote', 120, 60);

    const body = req.body || {};
    const bookingType = body.booking_type;
    if (!['stay', 'drive'].includes(bookingType)) throw new ApiError(400, 'Choose a valid booking type.');
    const itemId = String(body.item_id || '').trim();
    if (!itemId) throw new ApiError(400, 'Choose an apartment or vehicle.');

    const nights = eachNight(body.start_date, body.end_date).length;
    const client = getAdminClient();
    const item = await findCatalogItem(client, bookingType, itemId);

    const { quote } = await quoteBooking(client, item, {
      bookingType,
      itemId,
      startDate: body.start_date,
      endDate: body.end_date,
      nights: nights || 0,
      guestsCount: Math.max(1, Number(body.guests_count) || 1),
      chauffeur: bookingType === 'drive' && body.chauffeur === true,
      extras: body.extras,
    });

    return res.json({
      quote,
      extras: await availableExtras(client, bookingType),
    });
  } catch (error) { return sendError(res, error); }
}
