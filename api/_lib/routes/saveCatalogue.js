import { getActor, getAdminClient } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { enforceRateLimit } from '../rateLimit.js';
import { auditRequest, redactChanges } from '../audit.js';
import {
  blockWindow, normaliseForType, summariseCatalogueChange, tableFor,
  uniqueSlug, withPublicationState,
} from '../catalogue.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isoDate = (value, field) => {
  const text = String(value || '');
  if (!DATE.test(text)) throw new ApiError(400, `Choose a valid ${field}.`);
  return text;
};

async function bookedCount(client, table, item) {
  const keys = [item.slug, item.id, item.legacy_id].filter(Boolean);
  const counts = await Promise.all(keys.map(key => client
    .from('bookings')
    .select('id')
    .eq('item_id', key)
    .neq('booking_status', 'cancelled')));
  const failing = counts.find(result => result.error);
  if (failing) throw new ApiError(503, 'Bookings could not be checked.');
  const ids = new Set();
  for (const result of counts) for (const row of result.data || []) ids.add(row.id);
  return ids.size;
}

export default async function handler(req, res) {
  try {
    requireMethod(req);
    const actor = await getActor(req);
    if (!actor.privileged) throw new ApiError(403, 'Staff access required.', 'forbidden');
    // Availability and blackout dates are operational, so staff may change them.
    // Pricing, publishing and deletion change the commercial offer and stay with
    // administrators.
    if (!actor.isAdmin) {
      const requestedAction = String(req.body?.action || 'save');
      if (requestedAction !== 'block' && requestedAction !== 'unblock' && requestedAction !== 'housekeeping') {
        throw new ApiError(403, 'Administrator access required.', 'forbidden');
      }
    }
    await enforceRateLimit(req, 'catalogue-write', 120, 60);

    const body = req.body || {};
    const action = String(body.action || 'save');
    const client = getAdminClient();

    if (action === 'block') {
      const itemType = body.item_type;
      const table = tableFor(itemType);
      const itemId = String(body.item_id || '').trim();
      if (!itemId) throw new ApiError(400, 'Choose an item to block.');
      const { data: item } = UUID.test(itemId)
        ? await client.from(table).select('*').eq('id', itemId).maybeSingle()
        : await client.from(table).select('*').eq('slug', itemId).maybeSingle();
      if (!item) throw new ApiError(404, 'That item no longer exists.');
      const record = blockWindow({ ...body, item_type: itemType });
      const result = await client.from('catalogue_blocks').insert({ ...record, created_by: actor.staff?.email || 'admin' }).select().single();
      if (result.error) throw new ApiError(503, 'The dates could not be blocked.');
      await auditRequest(req, {
        actor,
        action: 'block',
        entity: itemType === 'stay' ? 'Room' : 'Car',
        entityId: item.id,
        summary: summariseCatalogueChange(itemType, 'block', { item_name: item.name }),
        changes: redactChanges(record),
      });
      return res.json({ success: true, block: result.data });
    }

    if (action === 'unblock') {
      const blockId = String(body.id || '');
      if (!UUID.test(blockId)) throw new ApiError(400, 'Choose a block to remove.');
      const { data: existing } = await client.from('catalogue_blocks').select('*').eq('id', blockId).maybeSingle();
      if (!existing) throw new ApiError(404, 'That block no longer exists.');
      const result = await client.from('catalogue_blocks').delete().eq('id', blockId);
      if (result.error) throw new ApiError(503, 'The block could not be removed.');
      await auditRequest(req, {
        actor,
        action: 'unblock',
        entity: existing.item_type === 'stay' ? 'Room' : 'Car',
        entityId: existing.item_id,
        summary: summariseCatalogueChange(existing.item_type, 'unblock', {}),
      });
      return res.json({ success: true });
    }

    if (action === 'extras') {
      const { data: extras, error } = await client
        .from('catalogue_extras')
        .select('*')
        .order('display_order', { ascending: true })
        .limit(200);
      if (error) throw new ApiError(503, 'The extras list is unavailable.');
      return res.json({ extras: extras || [] });
    }

    // ---------------------------------------------------------------- rates --
    if (action === 'rate') {
      const itemType = body.item_type;
      const table = tableFor(itemType);
      const itemId = String(body.item_id || '').trim();
      if (!itemId) throw new ApiError(400, 'Choose an item to price.');
      const { data: item } = UUID.test(itemId)
        ? await client.from(table).select('id,name,slug').eq('id', itemId).maybeSingle()
        : await client.from(table).select('id,name,slug').eq('slug', itemId).maybeSingle();
      if (!item) throw new ApiError(404, 'That listing no longer exists.');

      const startsOn = isoDate(body.starts_on, 'start date');
      const endsOn = isoDate(body.ends_on, 'end date');
      if (endsOn < startsOn) throw new ApiError(400, 'The rate must end on or after it starts.');
      const rate = Number(body.rate);
      if (!Number.isFinite(rate) || rate <= 0) throw new ApiError(400, 'Enter a nightly rate above zero.');

      const record = {
        item_type: itemType,
        item_id: item.slug || item.id,
        starts_on: startsOn,
        ends_on: endsOn,
        rate: Math.round(rate * 100) / 100,
        label: body.label ? String(body.label).slice(0, 120) : null,
      };
      const saved = body.id
        ? await client.from('catalogue_rates').update(record).eq('id', String(body.id)).select().single()
        : await client.from('catalogue_rates').insert(record).select().single();
      if (saved.error) throw new ApiError(503, 'The rate could not be saved.');
      await auditRequest(req, {
        actor,
        action: 'rate',
        entity: itemType === 'stay' ? 'Room' : 'Car',
        entityId: item.id,
        summary: `Rate: ${item.name} · ${startsOn} → ${endsOn} · ₦${Number(record.rate).toLocaleString('en-NG')}`,
        changes: redactChanges(record),
      });
      return res.json({ success: true, rate: saved.data });
    }

    if (action === 'deleteRate') {
      const rateId = String(body.id || '');
      if (!UUID.test(rateId)) throw new ApiError(400, 'Choose a rate to remove.');
      const { data: existing } = await client.from('catalogue_rates').select('*').eq('id', rateId).maybeSingle();
      if (!existing) throw new ApiError(404, 'That rate no longer exists.');
      const removed = await client.from('catalogue_rates').delete().eq('id', rateId);
      if (removed.error) throw new ApiError(503, 'The rate could not be removed.');
      await auditRequest(req, {
        actor,
        action: 'deleteRate',
        entity: existing.item_type === 'stay' ? 'Room' : 'Car',
        entityId: existing.item_id,
        summary: `Rate removed: ${existing.starts_on} → ${existing.ends_on}`,
      });
      return res.json({ success: true });
    }

    // --------------------------------------------------------------- extras --
    if (action === 'extra') {
      const name = String(body.name || '').trim();
      if (!name || name.length > 120) throw new ApiError(400, 'Give the extra a name.');
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) throw new ApiError(400, 'Enter a valid price.');
      const unit = ['per_booking', 'per_night', 'per_day'].includes(body.unit) ? body.unit : 'per_booking';
      const appliesTo = ['stay', 'drive', 'both'].includes(body.applies_to) ? body.applies_to : 'both';
      const maxQty = Math.min(20, Math.max(1, Number(body.max_qty) || 1));
      const record = {
        name: name.slice(0, 120),
        description: body.description ? String(body.description).slice(0, 500) : null,
        price: Math.round(price * 100) / 100,
        unit,
        applies_to: appliesTo,
        max_qty: maxQty,
        active: body.active !== false,
        display_order: Math.max(0, Number(body.display_order) || 0),
      };
      const saved = body.id
        ? await client.from('catalogue_extras').update(record).eq('id', String(body.id)).select().single()
        : await client.from('catalogue_extras').insert(record).select().single();
      if (saved.error) throw new ApiError(503, 'The extra could not be saved.');
      await auditRequest(req, { actor, action: body.id ? 'update' : 'create', entity: 'Extra', entityId: saved.data?.id, summary: `Extra: ${record.name} · ₦${Number(record.price).toLocaleString('en-NG')}` });
      return res.json({ success: true, extra: saved.data });
    }

    if (action === 'deleteExtra') {
      const extraId = String(body.id || '');
      if (!UUID.test(extraId)) throw new ApiError(400, 'Choose an extra to remove.');
      const { data: existing } = await client.from('catalogue_extras').select('*').eq('id', extraId).maybeSingle();
      if (!existing) throw new ApiError(404, 'That extra no longer exists.');
      // Retire rather than delete: existing bookings may reference the id, and
      // the sold price lives on the booking itself.
      const retired = await client.from('catalogue_extras').update({ active: false }).eq('id', extraId).select().single();
      if (retired.error) throw new ApiError(503, 'The extra could not be retired.');
      await auditRequest(req, { actor, action: 'update', entity: 'Extra', entityId: extraId, summary: `Extra retired: ${existing.name}` });
      return res.json({ success: true, extra: retired.data });
    }

    const itemType = body.item_type;
    const table = tableFor(itemType);
    const entity = itemType === 'stay' ? 'Room' : 'Car';
    const id = body.id ? String(body.id) : null;

    if (action === 'delete') {
      if (!id || !UUID.test(id)) throw new ApiError(400, 'Choose an item to delete.');
      const { data: item } = await client.from(table).select('*').eq('id', id).maybeSingle();
      if (!item) throw new ApiError(404, 'That item no longer exists.');
      const booked = await bookedCount(client, table, item);
      if (booked > 0) {
        throw new ApiError(409, `This item has ${booked} reservation${booked === 1 ? '' : 's'}. Archive it instead of deleting it.`, 'has_bookings');
      }
      const result = await client.from(table).delete().eq('id', id);
      if (result.error) throw new ApiError(503, 'The item could not be deleted.');
      await auditRequest(req, { actor, action: 'delete', entity, entityId: id, summary: summariseCatalogueChange(itemType, 'delete', item) });
      return res.json({ success: true });
    }

    if (action === 'status') {
      if (!id || !UUID.test(id)) throw new ApiError(400, 'Choose an item to update.');
      const { data: item } = await client.from(table).select('*').eq('id', id).maybeSingle();
      if (!item) throw new ApiError(404, 'That item no longer exists.');
      const data = withPublicationState(normaliseForType(itemType, { status: body.status }));
      if (!data.status) throw new ApiError(400, 'Choose a valid status.');
      if (data.status === 'published') {
        if (!item.published_at) data.published_at = new Date().toISOString();
        data.archived_at = null;
      }
      if (data.status === 'archived') data.archived_at = new Date().toISOString();
      if (data.status === 'published' && !item.slug) {
        data.slug = await uniqueSlug(client, table, item.name, { id });
      }
      const result = await client.from(table).update(data).eq('id', id).select().single();
      if (result.error) throw new ApiError(503, 'The status could not be changed.');
      await auditRequest(req, { actor, action: 'status', entity, entityId: id, summary: summariseCatalogueChange(itemType, 'status', result.data) });
      return res.json({ success: true, item: result.data });
    }

    if (action === 'housekeeping') {
      if (itemType !== 'stay') throw new ApiError(400, 'Housekeeping applies to apartments only.');
      if (!id || !UUID.test(id)) throw new ApiError(400, 'Choose an apartment to update.');
      const data = normaliseForType(itemType, { housekeeping_status: body.housekeeping_status });
      const result = await client.from(table).update(data).eq('id', id).select().single();
      if (result.error) throw new ApiError(503, 'The status could not be saved.');
      await auditRequest(req, { actor, action: 'housekeeping', entity, entityId: id, summary: `Housekeeping: ${result.data?.name || id} is ${result.data?.housekeeping_status}` });
      return res.json({ success: true, item: result.data });
    }

    if (action !== 'save') throw new ApiError(400, 'Unknown action.');

    const data = withPublicationState(normaliseForType(itemType, body.data || {}));

    if (id) {
      if (!UUID.test(id)) throw new ApiError(400, 'That item reference is not valid.');
      const { data: existing } = await client.from(table).select('*').eq('id', id).maybeSingle();
      if (!existing) throw new ApiError(404, 'That item no longer exists.');
      if (!Object.keys(data).length) throw new ApiError(400, 'Nothing to save.');
      if (data.slug && data.slug !== existing.slug) data.slug = await uniqueSlug(client, table, data.slug, { id });
      if (!data.slug && existing.slug == null && data.status === 'published') {
        data.slug = await uniqueSlug(client, table, data.name || existing.name, { id });
      }
      if (data.status === 'published') {
        if (!existing.published_at) data.published_at = new Date().toISOString();
        // Republishing clears the retirement date; a draft is not an archive.
        data.archived_at = null;
      }
      if (data.status === 'archived') data.archived_at = new Date().toISOString();
      const result = await client.from(table).update(data).eq('id', id).select().single();
      if (result.error) {
        if (result.error.code === '23505') throw new ApiError(409, 'That web address is already in use.');
        throw new ApiError(503, 'The listing could not be saved.');
      }
      await auditRequest(req, {
        actor,
        action: 'update',
        entity,
        entityId: id,
        summary: summariseCatalogueChange(itemType, 'update', result.data),
        changes: redactChanges(data),
      });
      return res.json({ success: true, item: result.data });
    }

    if (!data.name) throw new ApiError(400, 'Enter a name.');
    if (itemType === 'stay' && !data.price_per_night) throw new ApiError(400, 'Enter a nightly rate.');
    if (itemType === 'drive' && !data.price_per_day) throw new ApiError(400, 'Enter a daily rate.');
    data.slug = await uniqueSlug(client, table, data.slug || data.name);
    data.status ||= 'draft';
    data.active = data.status === 'published';
    data.published_at = data.status === 'published' ? new Date().toISOString() : null;

    const result = await client.from(table).insert(data).select().single();
    if (result.error) {
      if (result.error.code === '23505') throw new ApiError(409, 'That web address is already in use.');
      throw new ApiError(503, 'The listing could not be created.');
    }
    await auditRequest(req, { actor, action: 'create', entity, entityId: result.data?.id, summary: summariseCatalogueChange(itemType, 'create', result.data) });
    return res.json({ success: true, item: result.data });
  } catch (error) { return sendError(res, error); }
}
