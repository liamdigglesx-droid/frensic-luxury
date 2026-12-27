import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { formatMoney } from '@/lib/availability';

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
const LABEL = { color: '#888', fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase' };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Seasonal pricing for one item. A row says "these nights cost this much, and
 * here is why" — which is how an operator thinks about Christmas week, not how
 * a rate calendar thinks about it.
 */
export default function RatesDialog({ open, item, itemType, rates = [], onClose, onChanged }) {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => ({ label: '', starts_on: today(), ends_on: addDays(today(), 6), rate: '' }));

  const itemId = item?.slug || item?.item_id || item?.id || null;

  const existing = useMemo(
    () => (rates || []).filter(row => row.item_type === itemType && (row.item_id === item?.slug || row.item_id === item?.item_id || row.item_id === item?.id)),
    [rates, itemType, item],
  );

  useEffect(() => {
    if (!open) return;
    setRows(existing);
    setError('');
    setBusy(false);
    setForm({ label: '', starts_on: today(), ends_on: addDays(today(), 6), rate: '' });
  }, [open, item, existing]);

  if (!open || !item) return null;

  const baseRate = Number(item.price) || 0;

  const submit = async event => {
    event.preventDefault();
    setError('');
    const rate = Number(form.rate);
    if (!rate || rate <= 0) { setError('Enter a nightly rate above zero.'); return; }
    if (form.ends_on < form.starts_on) { setError('The rate must end on or after it starts.'); return; }
    setBusy(true);
    try {
      await base44.functions.invoke('saveCatalogue', {
        action: 'rate',
        item_type: itemType,
        item_id: itemId,
        starts_on: form.starts_on,
        ends_on: form.ends_on,
        rate,
        label: form.label || null,
      });
      await onChanged?.();
      setForm({ label: '', starts_on: today(), ends_on: addDays(today(), 6), rate: '' });
    } catch (err) {
      setError(err?.message || 'The rate could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async row => {
    setBusy(true);
    setError('');
    try {
      await base44.functions.invoke('saveCatalogue', { action: 'deleteRate', id: row.id });
      await onChanged?.();
    } catch (err) {
      setError(err?.message || 'The rate could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ backgroundColor: 'rgba(0,0,0,0.8)' }} role="dialog" aria-modal="true">
      <div className="w-full max-w-lg" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.1)' }}>
        <header className="flex items-start justify-between gap-4 p-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <h2 className="font-serif text-xl" style={{ color: '#F9F9F9' }}>Seasonal rates</h2>
            <p className="text-[11px] tracking-[0.18em] uppercase mt-1" style={{ color: '#777' }}>
              {item.name} · base {formatMoney(baseRate)}/{itemType === 'stay' ? 'night' : 'day'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5" style={{ color: '#888' }} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="p-6 space-y-5">
          {error && (
            <p role="alert" className="text-xs px-3 py-2" style={{ color: '#ff9b9b', backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>{error}</p>
          )}

          <form onSubmit={submit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span style={LABEL} className="block mb-1.5">From</span>
                <input type="date" value={form.starts_on} min={today()} onChange={event => setForm(current => ({ ...current, starts_on: event.target.value, ends_on: current.ends_on < event.target.value ? event.target.value : current.ends_on }))} style={INPUT} />
              </label>
              <label className="block">
                <span style={LABEL} className="block mb-1.5">To (inclusive)</span>
                <input type="date" value={form.ends_on} min={form.starts_on} onChange={event => setForm(current => ({ ...current, ends_on: event.target.value }))} style={INPUT} />
              </label>
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Rate (₦)</span>
                <input type="number" min="1" step="0.01" value={form.rate} placeholder={String(baseRate)} onChange={event => setForm(current => ({ ...current, rate: event.target.value }))} style={INPUT} />
              </label>
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Why</span>
                <input type="text" maxLength={120} value={form.label} placeholder="Christmas week" onChange={event => setForm(current => ({ ...current, label: event.target.value }))} style={INPUT} />
              </label>
            </div>
            <button type="submit" disabled={busy} className="h-10 w-full inline-flex items-center justify-center gap-2 text-[11px] tracking-[0.18em] uppercase font-semibold disabled:opacity-60" style={{ backgroundColor: GOLD, color: '#050505' }}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              Add this rate
            </button>
          </form>

          <div>
            <h3 style={LABEL} className="mb-2">Set for this item</h3>
            {rows.length === 0 ? (
              <p className="text-xs" style={{ color: '#666' }}>Every night is currently priced at the base rate.</p>
            ) : (
              <ul className="space-y-2">
                {rows.map(row => (
                  <li key={row.id} className="flex items-center justify-between gap-3 px-3 py-2" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div className="min-w-0">
                      <div className="text-xs" style={{ color: '#ddd' }}>
                        {row.starts_on} → {row.ends_on}
                        <span style={{ color: GOLD }}> · {formatMoney(row.rate)}</span>
                      </div>
                      <div className="text-[11px] truncate" style={{ color: '#666' }}>{row.label || 'Seasonal rate'}</div>
                    </div>
                    <button type="button" onClick={() => remove(row)} disabled={busy} className="p-1.5 disabled:opacity-50" style={{ color: '#f87171' }} aria-label="Remove rate">
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[10px] mt-3" style={{ color: '#555' }}>
              When two ranges overlap, the one that starts later wins — so a Christmas week beats a whole-month rate without any ordering rules.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
