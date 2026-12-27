import { getActor, getAdminClient } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { eachNight } from '../pricing.js';
import { tableFor } from '../catalogue.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// One item's month, for the availability calendar: the reservations that touch
// it and the blackouts around them. Reading a month at a time keeps the payload
// small and the calendar honest about what is actually booked.
export default async function handler(req, res) {
  try {
    requireMethod(req);
    const actor = await getActor(req);
    if (!actor.privileged) throw new ApiError(403, 'Staff access required.', 'forbidden');

    const body = req.body || {};
    const table = tableFor(body.item_type);
    const itemId = String(body.item_id || '');
    const from = String(body.from || '');
    const to = String(body.to || '');
    if (!DATE.test(from) || !DATE.test(to)) throw new ApiError(400, 'Choose a month to look at.');
    if (to <= from) throw new ApiError(400, 'The range ends before it starts.');
    if (eachNight(from, to).length > 62) throw new ApiError(400, 'Look at one or two months at a time.');

    const client = getAdminClient();
    const { data: item } = UUID.test(itemId)
      ? await client.from(table).select('*').eq('id', itemId).maybeSingle()
      : await client.from(table).select('*').eq('slug', itemId).maybeSingle();
    if (!item) throw new ApiError(404, 'That listing no longer exists.');

    // Bookings are stored against the canonical slug, but an older row may still
    // carry the row id or a legacy id.
    const keys = [...new Set([item.slug, item.id, item.legacy_id].filter(Boolean).map(String))];
    const results = await Promise.all(keys.map(key => client
      .from('bookings')
      .select('*')
      .eq('item_id', key)
      .lt('start_date', to)
      .gt('end_date', from)
      .order('start_date', { ascending: true })
      .limit(200)));
    const failing = results.find(result => result.error);
    if (failing) throw new ApiError(503, 'The calendar is temporarily unavailable.');

    const seen = new Set();
    const bookings = [];
    for (const result of results) {
      for (const row of result.data || []) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        bookings.push({
          id: row.id,
          reference: row.booking_reference || row.payment_reference || null,
          guestName: row.guest_name || null,
          guestEmail: row.guest_email || null,
          startDate: row.start_date,
          endDate: row.end_date,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          bookingStatus: row.booking_status,
          paymentStatus: row.payment_status,
          totalAmount: Number(row.total_amount) || 0,
          checkedInAt: row.checked_in_at,
        });
      }
    }
    bookings.sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));

    const { data: blocks } = await client
      .from('catalogue_blocks')
      .select('*')
      .eq('item_id', item.slug || item.id)
      .lt('starts_on', to)
      .gt('ends_on', from)
      .limit(100);

    return res.json({
      item: {
        id: item.id,
        slug: item.slug,
        name: item.name,
        itemType: body.item_type,
        location: item.location,
        checkInTime: item.check_in_time || null,
        checkOutTime: item.check_out_time || null,
        price: Number(body.item_type === 'stay' ? item.price_per_night : item.price_per_day) || 0,
        status: item.status,
        active: item.active,
      },
      from,
      to,
      bookings,
      blocks: (blocks || []).map(block => ({
        id: block.id,
        startsOn: block.starts_on,
        endsOn: block.ends_on,
        reason: block.reason,
      })),
    });
  } catch (error) { return sendError(res, error); }
}
