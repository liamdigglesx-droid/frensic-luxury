import { ApiError } from './http.js';

// One pricing engine, used by the guest's quote, the admin's preview and the
// booking that is actually recorded. If these ever disagree, a guest is quoted
// one figure and charged another, so they share this file and nothing else.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
const MAX_NIGHTS = 365;

const toMinor = value => Math.round(Number(value || 0) * 100);
const toMajor = value => Math.round(value) / 100;

export function ensureDate(value, field = 'date') {
  if (!DATE.test(String(value || ''))) throw new ApiError(400, `Enter a valid ${field}.`);
  return String(value);
}

/** Every night in a stay: 10th → 12th is the 10th and the 11th. */
export function eachNight(startDate, endDate) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const nights = [];
  for (let cursor = start; cursor < end && nights.length < MAX_NIGHTS; cursor += DAY) {
    nights.push(new Date(cursor).toISOString().slice(0, 10));
  }
  return nights;
}

export async function loadRateOverrides(client, { itemType, itemId }) {
  if (!itemType || !itemId) return [];
  const { data, error } = await client
    .from('catalogue_rates')
    .select('*')
    .eq('item_type', itemType)
    .eq('item_id', itemId);
  // A missing pricing table must not stop a booking; it means base rates.
  if (error) return [];
  return data || [];
}

export async function loadExtras(client) {
  const { data, error } = await client.from('catalogue_extras').select('*').eq('active', true);
  if (error) return [];
  return data || [];
}

/**
 * Which rate applies to each night. A seasonal row wins over the base rate, and
 * when two overlap the later start wins, so a narrower "Christmas week" beats a
 * broader "December" without any ordering rules to remember.
 */
export function nightlyLines({ baseRate, startDate, endDate, overrides = [] }) {
  const sorted = [...overrides].sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)));
  return eachNight(startDate, endDate).map(date => {
    const match = sorted.find(row => String(row.starts_on) <= date && String(row.ends_on) >= date);
    return {
      date,
      rate: match ? Number(match.rate) : Number(baseRate),
      label: match?.label || null,
      seasonal: Boolean(match),
    };
  });
}

/** Group consecutive nights that cost the same, for a readable receipt. */
export function groupNights(lines) {
  const groups = [];
  for (const line of lines) {
    const last = groups.at(-1);
    if (last && last.rate === line.rate) {
      last.nights += 1;
      last.until = line.date;
      continue;
    }
    groups.push({ rate: line.rate, nights: 1, from: line.date, until: line.date, label: line.label });
  }
  return groups;
}

export function resolveExtras(selection, catalogue, { itemType, nights }) {
  if (selection == null) return [];
  if (!Array.isArray(selection)) throw new ApiError(400, 'Extras must be a list.');
  if (selection.length > 10) throw new ApiError(400, 'That is too many extras.');

  const resolved = [];
  for (const entry of selection) {
    const id = typeof entry === 'string' ? entry : entry?.id;
    if (!id) throw new ApiError(400, 'Choose a valid extra.');
    const extra = catalogue.find(row => String(row.id) === String(id));
    if (!extra) throw new ApiError(400, 'One of those extras is no longer available.');
    if (extra.applies_to !== 'both' && extra.applies_to !== itemType) {
      throw new ApiError(400, `${extra.name} is not available for this booking.`);
    }
    const requested = Number(typeof entry === 'string' ? 1 : entry?.qty ?? 1);
    if (!Number.isInteger(requested) || requested < 1) throw new ApiError(400, 'Choose a valid quantity.');
    const qty = Math.min(requested, Number(extra.max_qty) || 1);
    const multiplier = extra.unit === 'per_booking' ? 1 : nights;
    const unitPrice = Number(extra.price) || 0;
    resolved.push({
      id: extra.id,
      name: String(extra.name).slice(0, 120),
      unit: extra.unit,
      qty,
      unitPrice,
      total: toMajor(toMinor(unitPrice) * qty * multiplier),
    });
  }
  return resolved;
}

/**
 * The full breakdown. Every amount is computed in kobo and converted once, so
 * the total a guest sees is the total the payment is checked against.
 */
export async function buildQuote(client, {
  item, itemType, startDate, endDate, chauffeur = false, extras = null,
  chauffeurFallback = 0,
}) {
  if (!item) throw new ApiError(400, 'The selected room or vehicle is unavailable.');
  ensureDate(startDate, 'start date');
  ensureDate(endDate, 'end date');

  const canonicalId = item.slug || item.legacy_id || item.id;
  const nights = eachNight(startDate, endDate).length;
  if (nights < 1) throw new ApiError(400, 'End date must be after start date.');

  const baseRate = Number(itemType === 'stay' ? item.price_per_night : item.price_per_day);
  if (!Number.isFinite(baseRate) || baseRate <= 0) throw new ApiError(503, 'Pricing is unavailable for this option.');

  const overrides = await loadRateOverrides(client, { itemType, itemId: canonicalId });
  const lines = nightlyLines({ baseRate, startDate, endDate, overrides });

  const nightlyMinor = lines.reduce((sum, line) => sum + toMinor(line.rate), 0);
  const cleaningMinor = itemType === 'stay' ? toMinor(item.cleaning_fee) : 0;
  const deliveryMinor = itemType === 'drive' ? toMinor(item.delivery_fee) : 0;

  const configuredChauffeur = Number(item.chauffeur_fee);
  const chauffeurRate = Number.isFinite(configuredChauffeur) && configuredChauffeur > 0
    ? configuredChauffeur
    : Number(chauffeurFallback) || 0;
  const chauffeurMinor = chauffeur && itemType === 'drive' ? toMinor(chauffeurRate) * nights : 0;

  const catalogue = extras?.length ? await loadExtras(client) : [];
  const selectedExtras = resolveExtras(extras, catalogue, { itemType, nights });
  const extrasMinor = selectedExtras.reduce((sum, extra) => sum + toMinor(extra.total), 0);

  const subtotalMinor = nightlyMinor + cleaningMinor + deliveryMinor + chauffeurMinor + extrasMinor;

  const clampPct = value => Math.min(100, Math.max(0, Number(value) || 0));
  const servicePct = clampPct(item.service_fee_pct);
  const vatPct = clampPct(item.vat_pct);
  const serviceMinor = Math.round((subtotalMinor * servicePct) / 100);
  const vatMinor = Math.round(((subtotalMinor + serviceMinor) * vatPct) / 100);
  const totalMinor = subtotalMinor + serviceMinor + vatMinor;

  const nightlyGroups = groupNights(lines);
  const lineItems = [
    ...nightlyGroups.map(group => ({
      kind: 'nightly',
      label: `${group.nights} ${itemType === 'stay' ? (group.nights === 1 ? 'night' : 'nights') : (group.nights === 1 ? 'day' : 'days')} × ₦${Number(group.rate).toLocaleString('en-NG')}${group.label ? ` · ${group.label}` : ''}`,
      amount: toMajor(toMinor(group.rate) * group.nights),
    })),
    ...(cleaningMinor ? [{ kind: 'cleaning', label: 'Cleaning fee', amount: toMajor(cleaningMinor) }] : []),
    ...(deliveryMinor ? [{ kind: 'delivery', label: 'Delivery fee', amount: toMajor(deliveryMinor) }] : []),
    ...(chauffeurMinor ? [{ kind: 'chauffeur', label: `Chauffeur · ${nights} ${nights === 1 ? 'day' : 'days'}`, amount: toMajor(chauffeurMinor) }] : []),
    ...selectedExtras.map(extra => ({
      kind: 'extra',
      label: `${extra.name}${extra.qty > 1 ? ` × ${extra.qty}` : ''}${extra.unit === 'per_night' ? ' per night' : extra.unit === 'per_day' ? ' per day' : ''}`,
      amount: extra.total,
    })),
    ...(serviceMinor ? [{ kind: 'service', label: `Service fee (${servicePct}%)`, amount: toMajor(serviceMinor) }] : []),
    ...(vatMinor ? [{ kind: 'vat', label: `VAT (${vatPct}%)`, amount: toMajor(vatMinor) }] : []),
  ];

  return {
    itemId: canonicalId,
    itemName: item.name,
    itemType,
    startDate,
    endDate,
    nights,
    baseRate,
    averageNightly: toMajor(Math.round(nightlyMinor / nights)),
    nightlyTotal: toMajor(nightlyMinor),
    cleaningFee: toMajor(cleaningMinor),
    deliveryFee: toMajor(deliveryMinor),
    chauffeurFee: toMajor(chauffeurMinor),
    serviceFee: toMajor(serviceMinor),
    serviceFeePct: servicePct,
    vat: toMajor(vatMinor),
    vatPct,
    subtotal: toMajor(subtotalMinor),
    total: toMajor(totalMinor),
    deposit: toMajor(toMinor(item.security_deposit)),
    extras: selectedExtras,
    lineItems,
    nightly: lines,
    seasonal: lines.some(line => line.seasonal),
  };
}

/** The extras a booking can be offered for a given item type. */
export async function availableExtras(client, itemType) {
  const catalogue = await loadExtras(client);
  return catalogue
    .filter(extra => extra.applies_to === 'both' || extra.applies_to === itemType)
    .sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0))
    .map(extra => ({
      id: extra.id,
      name: extra.name,
      description: extra.description,
      price: Number(extra.price) || 0,
      unit: extra.unit,
      maxQty: Number(extra.max_qty) || 1,
    }));
}
