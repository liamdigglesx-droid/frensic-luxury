const KEY = 'frensic_location';

// Every place we operate, in the order they are offered.
//
// A city carries all of its own details — address, phone, map, opening hours,
// and whether it can take a booking — so nothing about a city is hard-coded
// into a page. Switching a city on is a matter of filling in this object and
// setting `bookable: true`; no component needs to change.
//
// `bookable` is the important flag: `available` means we can show the city and
// describe its services, `bookable` means we can take a reservation and quote a
// price. Uyo is the first without being the second, because its rates are not
// confirmed.
//
// TO SWITCH UYO ON, three edits and no code:
//   1. fill in `opening` (or delete it) and set `bookable: true` below;
//   2. add Uyo photographs to `gallery` if they should replace the Abuja ones;
//   3. insert the rooms and cars rows with `location = 'uyo'` (the SQL constraint
//      already accepts 'uyo').
// The catalog, the city page, the booking flow, the address, the map and the
// footer all read from this object, so nothing else needs touching.
export const LOCATIONS = [
  {
    id: 'abuja',
    name: 'Abuja',
    region: 'Federal Capital Territory',
    tagline: 'Serviced apartments and chauffeur-driven cars across the capital.',
    address: {
      short: 'Durumi, Abuja',
      full: 'Durumi, Abuja, Federal Capital Territory, Nigeria',
      street: 'Durumi',
      area: 'Durumi',
      city: 'Abuja',
      state: 'Federal Capital Territory',
      landmark: 'Durumi, off Ahmadu Bello Way, Abuja',
    },
    phone: ['+234 704 600 7419', '+234 803 706 8065'],
    email: 'info@frensicluxuryapartment.com.ng',
    hours: 'Reception answers from 7am to 10pm, every day.',
    mapQuery: 'Durumi, Abuja',
    // Off by default: the coordinates were never verified. Set them and the
    // embedded map stops guessing.
    coordinates: null,
    available: true,
    bookable: true,
    // A live city has nothing to announce and supplies its own photographs
    // through the shared gallery, so both are explicit rather than missing.
    opening: null,
    gallery: [],
  },
  {
    id: 'uyo',
    name: 'Uyo',
    region: 'Akwa Ibom State',
    tagline: 'Our second home. Apartments and cars, taking bookings before we open.',
    address: {
      short: 'Nung Akpan Street, Uyo',
      full: 'Nung Akpan Street, off Abak Road flyover, by Stadium Road, adjacent Church of Christ, Abak Road, Uyo, Akwa Ibom State, Nigeria',
      street: 'Nung Akpan Street',
      area: 'Nung Akpan Street, off Abak Road',
      city: 'Uyo',
      state: 'Akwa Ibom State',
      landmark: 'Adjacent Church of Christ, Abak Road, by the Stadium Road flyover',
    },
    phone: ['+234 803 706 8065'],
    email: 'info@frensicluxuryapartment.com.ng',
    // Opening hours are not fixed yet. Said plainly rather than guessed.
    hours: 'Call before you visit — opening hours to be confirmed.',
    mapQuery: 'Nung Akpan Street, Abak Road, Uyo, Akwa Ibom State',
    coordinates: null,
    available: true,
    bookable: false,
    stage: 'Opening soon',
    // Shown on the city page while `bookable` is false. Empty strings are
    // simply not rendered, so filling these in later needs no code change.
    opening: {
      headline: 'Opening soon',
      note: 'The apartments are being furnished and the cars are on order. The address is confirmed; the rates and the photographs are not, and we will publish them here as soon as they are.',
      firstStays: 'Dates to be announced',
      rates: 'On request',
    },
    // The city's own photographs, in the order they should be shown. The first
    // is the building itself, photographed at Nung Akpan Street: it is the
    // first thing a visitor to Uyo sees, and the only honest answer to "what
    // does the place look like". Add the interiors to this list as they are
    // taken, and every page that shows Uyo picks them up.
    gallery: ['/gallery/uyo-front.jpg'],
    // The caption and description for each of those photographs, keyed by file.
    // A picture is described here rather than in the component so the wording
    // can be corrected without touching any layout.
    galleryAlt: {
      '/gallery/uyo-front.jpg': {
        caption: 'The building at Nung Akpan Street',
        alt: 'The four-storey Frensic Luxury Apartments building in Uyo, painted pale blue and yellow with a curved blue-glass stair tower and the name standing in letters down the facade',
      },
    },
  },
];

// Look a city up by id, tolerating a route that carries something else.
export function locationById(id) {
  return LOCATIONS.find(location => location.id === id) || null;
}

// The opening notice for a city that is not taking bookings yet. Always returns
// the same shape, so a page can read it without null checks.
export function locationOpening(location) {
  const opening = location?.opening;
  return {
    headline: opening?.headline || '',
    note: opening?.note || '',
    firstStays: opening?.firstStays || '',
    rates: opening?.rates || '',
  };
}

// A city's own photographs, if it has supplied any.
export function locationGallery(location) {
  return Array.isArray(location?.gallery) ? location.gallery : [];
}

// How to describe one of a city's photographs. Falls back to a plain, true
// description rather than leaving an empty alt: a photograph nobody can see is
// still a photograph that has to be described.
export function locationPhotoAlt(location, src) {
  const described = location?.galleryAlt?.[src];
  if (described) return described;
  return { caption: `Frensic ${location?.name || ''}`.trim(), alt: `A Frensic apartment in ${location?.name || 'Nigeria'}` };
}

// The nearest landmark, for the visitor who knows the road but not the number.
export function locationLandmark(location) {
  return location?.address?.landmark || location?.landmark || '';
}

// The address, formatted for the page that needs it. Returns an empty string
// rather than "undefined" when a city has not supplied one.
export function locationAddress(location) {
  return location?.address?.full || '';
}

// A Google Maps embed URL for a city, built from its own address. When verified
// coordinates exist they win; otherwise the query is used, which is accurate
// enough for a street address. No coordinates are invented.
export function locationMapUrl(location) {
  if (!location) return '';
  if (location.coordinates) {
    const { lat, lng } = location.coordinates;
    return `https://www.google.com/maps?q=${lat},${lng}&z=17&output=embed`;
  }
  const query = location.mapQuery || locationAddress(location);
  return `https://www.google.com/maps?q=${encodeURIComponent(query)}&z=16&output=embed`;
}

function read() {
  try { return sessionStorage.getItem(KEY) || null; } catch { return null; }
}

// The gate must never be able to trap a visitor. If storage is unavailable
// (private mode, an embedded webview, cookies blocked) the choice is kept in
// memory for the session instead, so a visitor who picks a location still gets
// the site rather than being returned to the welcome screen on every render.
let inMemory = null;
const listeners = new Set();

export function chosenLocation() {
  const id = read() || inMemory;
  return locationById(id);
}

export function chooseLocation(id) {
  const location = LOCATIONS.find(item => item.id === id && item.available);
  if (!location) return null;
  inMemory = location.id;
  try { sessionStorage.setItem(KEY, location.id); } catch { /* private mode */ }
  listeners.forEach(listener => listener());
  return location;
}

export function clearLocation() {
  inMemory = null;
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
  listeners.forEach(listener => listener());
}

export function subscribeToLocation(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
