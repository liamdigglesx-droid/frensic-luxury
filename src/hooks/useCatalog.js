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

// Only the seed rows that belong to the city being viewed. Before this the
// fallback catalog was Abuja's by definition, so an unopened city would have
// shown Abuja's apartments as its own.
const seedFor = (rows, locationId) => rows.filter(row => (row.location || 'abuja') === locationId);

/**
 * The catalog for one city.
 *
 * Same mechanism for every city: read the rooms and cars that carry this
 * `location`, fall back to the bundled seed for that city when the live catalog
 * is unavailable, and report the error so the page can say so rather than
 * silently show nothing. A city with no inventory yet gets an empty list, which
 * is the truthful answer, not Abuja's rooms relabelled.
 */
export default function useCatalog(locationId = 'abuja') {
  const [rooms, setRooms] = useState(() => seedFor(ROOMS, locationId));
  const [cars, setCars] = useState(() => seedFor(CARS, locationId));
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState('');

  useEffect(() => {
    setRooms(seedFor(ROOMS, locationId));
    setCars(seedFor(CARS, locationId));
    setError('');
    if (!isSupabaseConfigured) { setLoading(false); return undefined; }

    let active = true;
    setLoading(true);
    Promise.all([
      base44.entities.Room.filter({ location: locationId }, 'display_order', 500),
      base44.entities.Car.filter({ location: locationId }, 'display_order', 500),
    ]).then(([roomRows, carRows]) => {
      if (!active) return;
      setRooms(roomRows.length ? roomRows.map(row => normalize(row, 'stay')) : []);
      setCars(carRows.length ? carRows.map(row => normalize(row, 'drive')) : []);
      setError('');
    }).catch(() => {
      // The bundled seed is still a truthful catalogue for a city that has one.
      if (active) setError('Live catalog is unavailable. Please refresh before booking.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [locationId]);

  return { rooms, cars, loading, error };
}
