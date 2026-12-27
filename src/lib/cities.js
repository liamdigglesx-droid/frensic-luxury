// The two cities the business operates in, and how a booking finds its way back
// to one of them.
//
// A booking records the item it is for, not the city it is in: the city lives on
// the apartment or the car. That is the right model — a car can be moved, and an
// apartment does not change address — but it means every admin screen that wants
// to say "Uyo or Abuja" has to join the two. That join happens here, once.
export const CITIES = Object.freeze([
  { value: 'abuja', label: 'Abuja' },
  { value: 'uyo', label: 'Uyo' },
]);

export const CITY_FILTERS = Object.freeze([
  { value: 'all', label: 'Both cities' },
  ...CITIES,
]);

export function cityLabel(value) {
  const match = CITIES.find(city => city.value === String(value || '').toLowerCase());
  return match ? match.label : 'Unassigned';
}

/**
 * An index from every identity an item is known by — slug, row id, legacy id —
 * to the city it sits in, so a booking written years ago still resolves.
 */
export function buildCityIndex(items = []) {
  const index = {};
  for (const item of items) {
    const place = String(item.location || '').toLowerCase();
    if (!place) continue;
    for (const key of [item.slug, item.item_id, item.id, item.legacy_id]) {
      if (key) index[String(key)] = place;
    }
  }
  return index;
}

/** The city a booking belongs to, or null when its listing has been deleted. */
export function bookingCity(booking, index = {}) {
  if (!booking) return null;
  return index[String(booking.item_id || '')] || null;
}
