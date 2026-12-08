const KEY = 'frensic_location';

// Only locations we can actually deliver are bookable. Uyo is listed but not
// selectable: its address, rates, and photographs are not confirmed yet, and
// inventing them would put wrong prices in front of guests.
export const LOCATIONS = [
  {
    id: 'abuja',
    name: 'Abuja',
    region: 'Federal Capital Territory',
    tagline: 'Serviced apartments and chauffeur-driven cars across the capital.',
    available: true,
    bookable: true,
  },
  {
    id: 'uyo',
    name: 'Uyo',
    region: 'Akwa Ibom State',
    tagline: 'Our second home. Apartments and cars, taking bookings before we open.',
    // Selectable: visitors can look at what Uyo will offer and register their
    // interest. Its prices and address are not confirmed yet, so nothing there
    // is bookable and no rate is shown.
    available: true,
    bookable: false,
    stage: 'Opening soon',
  },
];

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
  return LOCATIONS.find(location => location.id === id) || null;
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
