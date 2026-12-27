import { getActor, getAdminClient } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { CITIES } from '../catalogue.js';

// The admin panel's live board. One call returns every apartment and vehicle
// with its current state and the exact moment that state changes, so the
// countdown in the browser is derived from a single server timestamp rather
// than from a clock the browser guessed at.
export default async function handler(req, res) {
  try {
    requireMethod(req);
    const actor = await getActor(req);
    if (!actor.privileged) throw new ApiError(403, 'Staff access required.', 'forbidden');

    const requested = req.body?.location;
    const location = requested ? String(requested).toLowerCase() : null;
    if (location && !CITIES.includes(location)) throw new ApiError(400, 'Unknown city.');

    const client = getAdminClient();
    const { data, error } = await client.rpc('catalogue_live_status', { p_location: location });
    if (error) throw new ApiError(503, 'Availability is temporarily unavailable.');

    // Upcoming blackouts travel with the board so the panel can show why an
    // apartment is blocked, and offer to lift it, without a second round trip.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
    const { data: blocks } = await client
      .from('catalogue_blocks')
      .select('*')
      .gt('ends_on', today)
      .limit(200);

    // Seasonal rates travel with the board so the rates dialog can open
    // instantly and show what is already set.
    const { data: rates } = await client
      .from('catalogue_rates')
      .select('*')
      .order('starts_on', { ascending: true })
      .limit(500);

    return res.json({
      generatedAt: new Date().toISOString(),
      location,
      items: data || [],
      blocks: blocks || [],
      rates: rates || [],
    });
  } catch (error) { return sendError(res, error); }
}
