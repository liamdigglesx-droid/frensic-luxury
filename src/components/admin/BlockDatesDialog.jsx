import { useEffect, useState } from 'react';
import { CalendarOff, Loader2, Trash2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';

const GOLD = '#C9A84C';
const INPUT = {
  backgroundColor: 'transparent',
  border: '1px solid rgba(255,255,255,0.12)',
  color: '#F9F9F9',
  height: 40,
  padding: '0 12px',
  fontSize: 13,
  width: '100%',
  outline: 'none',
};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());

/**
 * Blackout dates. This is how an apartment goes off the market for maintenance
 * or private use without inventing a fake booking, and the booking engine reads
 * the same rows, so a blocked night cannot be sold.
 */
export default function BlockDatesDialog({ open, item, itemType, blocks = [], initialRange = null, onClose, onChanged }) {
  const [startsOn, setStartsOn] = useState(today());
  const [endsOn, setEndsOn] = useState(today());
  const [reason, setReason] = useState('Maintenance');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // A drag on the calendar opens this dialog with the range already filled in;
  // the reason is still an operator decision, so it is never pre-blocked.
  useEffect(() => {
    if (open) {
      setStartsOn(initialRange?.from || today());
      setEndsOn(initialRange?.to || initialRange?.from || today());
      setReason('Maintenance');
      setError('');
      setBusy(false);
    }
  }, [open, item, initialRange]);

  if (!open || !item) return null;

  const itemId = item.slug || item.item_id;
  const existing = (blocks || []).filter(block => block.item_type === itemType && (block.item_id === item.slug || block.item_id === item.item_id));

  const submit = async event => {
    event.preventDefault();
    setError('');
    if (!startsOn) { setError('Choose the first blocked date.'); return; }
    if (endsOn < startsOn) { setError('The block must end on or after it starts.'); return; }
    setBusy(true);
    try {
      await base44.functions.invoke('saveCatalogue', {
        action: 'block',
        item_type: itemType,
        item_id: itemId,
        starts_on: startsOn,
        ends_on: endsOn,
        reason,
      });
      await onChanged?.();
      onClose();
    } catch (err) {
      setError(err?.message || 'Those dates could not be blocked.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async block => {
    setBusy(true);
    setError('');
    try {
      await base44.functions.invoke('saveCatalogue', { action: 'unblock', id: block.id });
      await onChanged?.();
    } catch (err) {
      setError(err?.message || 'The block could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ backgroundColor: 'rgba(0,0,0,0.78)' }} role="dialog" aria-modal="true">
      <form onSubmit={submit} className="w-full max-w-lg" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.1)' }}>
        <header className="flex items-start justify-between gap-4 p-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <h2 className="font-serif text-xl" style={{ color: '#F9F9F9' }}>Block dates</h2>
            <p className="text-[11px] tracking-[0.18em] uppercase mt-1" style={{ color: '#777' }}>{item.name}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5" style={{ color: '#888' }} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="p-6 space-y-4">
          {error && (
            <p role="alert" className="text-xs px-3 py-2" style={{ color: '#ff9b9b', backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>{error}</p>
          )}
          <p className="text-xs leading-relaxed" style={{ color: '#888' }}>
            A blocked night cannot be booked on the website and shows as blocked on this board. Use it for maintenance, servicing or private use.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[10px] tracking-[0.18em] uppercase mb-1.5" style={{ color: '#888' }}>From</span>
              <input type="date" value={startsOn} min={today()} onChange={event => { setStartsOn(event.target.value); if (endsOn < event.target.value) setEndsOn(event.target.value); }} style={INPUT} />
            </label>
            <label className="block">
              <span className="block text-[10px] tracking-[0.18em] uppercase mb-1.5" style={{ color: '#888' }}>To (inclusive)</span>
              <input type="date" value={endsOn} min={startsOn} onChange={event => setEndsOn(event.target.value)} style={INPUT} />
            </label>
          </div>
          <label className="block">
            <span className="block text-[10px] tracking-[0.18em] uppercase mb-1.5" style={{ color: '#888' }}>Reason</span>
            <input type="text" value={reason} maxLength={300} onChange={event => setReason(event.target.value)} style={INPUT} placeholder="Maintenance" />
          </label>

          {existing.length > 0 && (
            <div className="pt-2">
              <h3 className="text-[10px] tracking-[0.18em] uppercase mb-2" style={{ color: GOLD }}>Already blocked</h3>
              <ul className="space-y-2">
                {existing.map(block => (
                  <li key={block.id} className="flex items-center justify-between gap-3 px-3 py-2" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div className="min-w-0">
                      <div className="text-xs" style={{ color: '#ddd' }}>{block.starts_on} → {block.ends_on}</div>
                      <div className="text-[11px] truncate" style={{ color: '#666' }}>{block.reason || 'Blocked'}</div>
                    </div>
                    <button type="button" onClick={() => remove(block)} disabled={busy} className="p-1.5 disabled:opacity-50" style={{ color: '#f87171' }} aria-label="Remove block">
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {existing.length === 0 && (
            <p className="text-[11px] flex items-center gap-2" style={{ color: '#555' }}>
              <CalendarOff size={12} /> Nothing blocked in the future.
            </p>
          )}
          <p className="text-[10px]" style={{ color: '#444' }}>
            Dates use Africa/Lagos. The item becomes bookable again the day after the last blocked date.
          </p>
        </div>

        <footer className="flex items-center justify-end gap-3 p-6" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <button type="button" onClick={onClose} className="h-10 px-4 text-[11px] tracking-[0.18em] uppercase" style={{ color: '#888', border: '1px solid rgba(255,255,255,0.12)' }}>Close</button>
          <button type="submit" disabled={busy} className="h-10 px-5 inline-flex items-center gap-2 text-[11px] tracking-[0.18em] uppercase font-semibold disabled:opacity-60" style={{ backgroundColor: GOLD, color: '#050505' }}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <CalendarOff size={13} />}
            {busy ? 'Blocking…' : 'Block these dates'}
          </button>
        </footer>
      </form>
    </div>
  );
}
