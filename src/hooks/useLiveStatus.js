import { useCallback, useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';

/** A ticking clock. One interval per mounted board, not one per card. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * The live board behind the apartments and cars screens.
 *
 * `refreshedAt` is the server's timestamp, kept so the UI can say how fresh the
 * data is; `now` in the components is the browser's, which only ever drives the
 * countdown arithmetic between two server-anchored instants.
 */
export default function useLiveStatus(location) {
  const [items, setItems] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [rates, setRates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generatedAt, setGeneratedAt] = useState(null);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await base44.functions.invoke('catalogueStatus', location ? { location } : {});
      const payload = response?.data || {};
      if (!mounted.current) return;
      setItems(Array.isArray(payload.items) ? payload.items : []);
      setBlocks(Array.isArray(payload.blocks) ? payload.blocks : []);
      setRates(Array.isArray(payload.rates) ? payload.rates : []);
      setGeneratedAt(payload.generatedAt || new Date().toISOString());
      setError('');
    } catch (err) {
      if (!mounted.current) return;
      setError(err?.message || 'Live availability is unavailable right now.');
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [location]);

  useEffect(() => {
    mounted.current = true;
    setLoading(true);
    load();
    const timer = window.setInterval(load, 60_000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  return { items, blocks, rates, loading, error, generatedAt, refresh: load };
}
