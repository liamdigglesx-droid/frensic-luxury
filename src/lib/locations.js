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
  },
  {
    id: 'uyo',
    name: 'Uyo',
    region: 'Akwa Ibom State',
    tagline: 'Our second home, opening soon. Speak to us about early reservations.',
    available: false,
  },
];

const listeners = new Set();

function read() {
  try { return sessionStorage.getItem(KEY) || null; } catch { return null; }
}

export function chosenLocation() {
  const id = read();
  return LOCATIONS.find(location => location.id === id) || null;
}

export function chooseLocation(id) {
  const location = LOCATIONS.find(item => item.id === id && item.available);
  if (!location) return null;
  try { sessionStorage.setItem(KEY, location.id); } catch { /* private mode */ }
  listeners.forEach(listener => listener());
  return location;
}

export function clearLocation() {
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
  listeners.forEach(listener => listener());
}

export function subscribeToLocation(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
