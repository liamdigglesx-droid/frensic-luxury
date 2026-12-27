import crypto from 'node:crypto';
import { getActor, getAdminClient } from '../supabase.js';
import { ApiError, requireMethod, sendError } from '../http.js';
import { enforceRateLimit } from '../rateLimit.js';
import { tableFor } from '../catalogue.js';

// Photography uploads. The browser never holds a service key: it asks for a
// one-use signed URL, PUTs the file straight to Supabase Storage, and receives
// the public URL back to put on the listing.
const TYPES = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
});
const MAX_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const storageBase = () => (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');

export default async function handler(req, res) {
  try {
    requireMethod(req);
    const actor = await getActor(req);
    if (!actor.privileged) throw new ApiError(403, 'Staff access required.', 'forbidden');
    await enforceRateLimit(req, 'catalogue-media', 60, 3600);

    const body = req.body || {};
    const table = tableFor(body.item_type);
    const itemId = String(body.item_id || '');
    if (!UUID.test(itemId)) throw new ApiError(400, 'Save the listing before adding photographs.');

    const extension = TYPES[body.content_type];
    if (!extension) throw new ApiError(400, 'Upload a JPEG, PNG, WebP or AVIF photograph.');
    const size = Number(body.size);
    if (!Number.isFinite(size) || size < 1 || size > MAX_BYTES) {
      throw new ApiError(400, 'Photographs must be 10MB or smaller.');
    }

    const client = getAdminClient();
    const { data: item } = await client.from(table).select('id,name').eq('id', itemId).maybeSingle();
    if (!item) throw new ApiError(404, 'That listing no longer exists.');

    const folder = body.item_type === 'stay' ? 'apartments' : 'cars';
    const path = `catalogue/${folder}/${itemId}/${crypto.randomUUID()}.${extension}`;
    const { data, error } = await client.storage.from('catalogue-media').createSignedUploadUrl(path);
    if (error || !data?.token) throw new ApiError(503, 'The upload could not be prepared.');

    const base = storageBase();
    return res.json({
      bucket: 'catalogue-media',
      path: data.path || path,
      token: data.token,
      publicUrl: base ? `${base}/storage/v1/object/public/catalogue-media/${data.path || path}` : null,
      itemName: item.name,
    });
  } catch (error) { return sendError(res, error); }
}
