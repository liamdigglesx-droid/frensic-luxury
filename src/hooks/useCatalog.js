import { useEffect, useState } from 'react';
import { ROOMS, CARS } from '@/lib/constants';
import { base44 } from '@/api/base44Client';
import { isSupabaseConfigured } from '@/lib/supabase';

const normalize = (row, type) => ({
  ...row,
  id: row.slug || row.legacy_id || row.id,
  db_id: row.id,
  price_per_night: type === 'stay' ? Number(row.price_per_night) : undefined,
  price_per_day: type === 'drive' ? Number(row.price_per_day) : undefined,
});

// Only the seed rows that belong to the city being viewed. There is no
// implicit Abuja fallback: an unchosen location has an empty catalog.
const seedFor = (rows, locationId) => rows.filter(row => (row.location || 'abuja') === locationId);

const catalogFor = locationId => ({
  locationId: locationId || null,
  rooms: locationId ? seedFor(ROOMS, locationId) : [],
  cars: locationId ? seedFor(CARS, locationId) : [],
});

/**
 * The catalog for one explicitly chosen city.
 *
 * The state carries its location key. During the render immediately after a
 * city change, the old rows are not returned under the new city's name: the
 * hook returns that city's own seed (or an empty list) until its request lands.
 */
export default function useCatalog(locationId) {
  const key = locationId || null;
  const [state, setState] = useState(() => catalogFor(key));
  const [loading, setLoading] = useState(Boolean(key && isSupabaseConfigured));
  const [error, setError] = useState('');
  const current = state.locationId === key ? state : catalogFor(key);
  const isCurrent = state.locationId === key;

  useEffect(() => {
    setState(catalogFor(key));
    setError('');
    if (!key || !isSupabaseConfigured) {
      setLoading(false);
      return undefined;
    }

    let active = true;
    setLoading(true);
    Promise.all([
      base44.entities.Room.filter({ location: key }, 'display_order', 500),
      base44.entities.Car.filter({ location: key }, 'display_order', 500),
    ]).then(([roomRows, carRows]) => {
      if (!active) return;
      setState({
        locationId: key,
        rooms: roomRows.length ? roomRows.map(row => normalize(row, 'stay')) : [],
        cars: carRows.length ? carRows.map(row => normalize(row, 'drive')) : [],
      });
      setError('');
    }).catch(() => {
      // The bundled seed is still a truthful catalogue for a city that has one.
      if (active) setError('Live catalog is unavailable. Please refresh before booking.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [key]);

  return {
    rooms: current.rooms,
    cars: current.cars,
    loading: isCurrent ? loading : Boolean(key && isSupabaseConfigured),
    error: isCurrent ? error : '',
  };
}
