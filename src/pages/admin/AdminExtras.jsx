import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, Plus, Save, Sparkles, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { formatMoney } from '@/lib/availability';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' };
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

const UNITS = [
  { value: 'per_booking', label: 'Per booking' },
  { value: 'per_night', label: 'Per night' },
  { value: 'per_day', label: 'Per day' },
];
const APPLIES = [
  { value: 'both', label: 'Stays and cars' },
  { value: 'stay', label: 'Stays only' },
  { value: 'drive', label: 'Cars only' },
];

const emptyDraft = { name: '', description: '', price: '', unit: 'per_booking', applies_to: 'both', max_qty: '1', active: true, display_order: '0' };

/**
 * Add-ons sold alongside a booking. The price here is the price the guest is
 * quoted and charged; a booking keeps its own copy, so editing an extra later
 * never rewrites an old total.
 */
export default function AdminExtras() {
  const [extras, setExtras] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(emptyDraft);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await base44.functions.invoke('saveCatalogue', { action: 'extras' });
      setExtras(response?.data?.extras || []);
      setError('');
    } catch (err) {
      setError(err?.message || 'The extras list is unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const reset = () => { setDraft(emptyDraft); setEditingId(null); };

  const edit = extra => {
    setEditingId(extra.id);
    setDraft({
      name: extra.name || '',
      description: extra.description || '',
      price: String(extra.price ?? ''),
      unit: extra.unit || 'per_booking',
      applies_to: extra.applies_to || 'both',
      max_qty: String(extra.max_qty ?? 1),
      active: extra.active !== false,
      display_order: String(extra.display_order ?? 0),
    });
  };

  const save = async event => {
    event.preventDefault();
    setError('');
    if (!draft.name.trim()) { setError('Give the extra a name.'); return; }
    setBusy(true);
    try {
      await base44.functions.invoke('saveCatalogue', {
        action: 'extra',
        id: editingId || undefined,
        name: draft.name,
        description: draft.description || null,
        price: Number(draft.price) || 0,
        unit: draft.unit,
        applies_to: draft.applies_to,
        max_qty: Number(draft.max_qty) || 1,
        active: Boolean(draft.active),
        display_order: Number(draft.display_order) || 0,
      });
      reset();
      await load();
    } catch (err) {
      setError(err?.message || 'The extra could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (extra, active) => {
    setBusy(true);
    try {
      await base44.functions.invoke('saveCatalogue', {
        action: 'extra',
        id: extra.id,
        name: extra.name,
        description: extra.description,
        price: extra.price,
        unit: extra.unit,
        applies_to: extra.applies_to,
        max_qty: extra.max_qty,
        active,
        display_order: extra.display_order,
      });
      await load();
    } catch (err) {
      setError(err?.message || 'The extra could not be updated.');
    } finally {
      setBusy(false);
    }
  };

  const live = extras.filter(extra => extra.active !== false);
  const retired = extras.filter(extra => extra.active === false);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl mb-1" style={{ color: '#F9F9F9' }}>Extras</h1>
        <p className="text-xs tracking-widest uppercase" style={{ color: '#888' }}>Add-ons sold with a booking</p>
      </div>

      {error && (
        <p role="alert" className="text-xs flex items-start gap-2 p-3" style={{ ...CARD, color: '#ff9b9b' }}>
          <AlertTriangle size={13} className="mt-0.5" /> {error}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <form onSubmit={save} className="p-5 space-y-3 lg:col-span-1" style={CARD}>
          <h2 className="text-[11px] tracking-[0.2em] uppercase flex items-center gap-2" style={{ color: GOLD }}>
            <Sparkles size={12} /> {editingId ? 'Edit extra' : 'New extra'}
          </h2>
          <label className="block">
            <span style={LABEL} className="block mb-1.5">Name</span>
            <input value={draft.name} maxLength={120} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} style={INPUT} placeholder="Airport pickup" />
          </label>
          <label className="block">
            <span style={LABEL} className="block mb-1.5">Description</span>
            <input value={draft.description} maxLength={500} onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} style={INPUT} placeholder="Chauffeured transfer from Abuja airport" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span style={LABEL} className="block mb-1.5">Price (₦)</span>
              <input type="number" min="0" step="0.01" value={draft.price} onChange={event => setDraft(current => ({ ...current, price: event.target.value }))} style={INPUT} placeholder="25000" />
            </label>
            <label className="block">
              <span style={LABEL} className="block mb-1.5">Charged</span>
              <select value={draft.unit} onChange={event => setDraft(current => ({ ...current, unit: event.target.value }))} style={{ ...INPUT, backgroundColor: '#0a0a0a' }}>
                {UNITS.map(unit => <option key={unit.value} value={unit.value}>{unit.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span style={LABEL} className="block mb-1.5">Available for</span>
              <select value={draft.applies_to} onChange={event => setDraft(current => ({ ...current, applies_to: event.target.value }))} style={{ ...INPUT, backgroundColor: '#0a0a0a' }}>
                {APPLIES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span style={LABEL} className="block mb-1.5">Max quantity</span>
              <input type="number" min="1" max="20" value={draft.max_qty} onChange={event => setDraft(current => ({ ...current, max_qty: event.target.value }))} style={INPUT} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: '#ccc' }}>
            <input type="checkbox" checked={Boolean(draft.active)} onChange={event => setDraft(current => ({ ...current, active: event.target.checked }))} style={{ accentColor: GOLD }} />
            Offer this extra on the website
          </label>
          <div className="flex items-center gap-2 pt-1">
            <button type="submit" disabled={busy} className="flex-1 h-10 inline-flex items-center justify-center gap-2 text-[11px] tracking-[0.16em] uppercase font-semibold disabled:opacity-60" style={{ backgroundColor: GOLD, color: '#050505' }}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : editingId ? <Save size={13} /> : <Plus size={13} />}
              {editingId ? 'Save changes' : 'Add extra'}
            </button>
            {editingId && (
              <button type="button" onClick={reset} className="h-10 px-3 text-[11px] tracking-[0.16em] uppercase" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#999' }}>
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="lg:col-span-2 space-y-4">
          <div className="p-5" style={CARD}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[11px] tracking-[0.2em] uppercase" style={{ color: '#888' }}>Offered on the website</h2>
              <span className="text-[10px] tracking-[0.16em] uppercase" style={{ color: '#555' }}>{live.length} live</span>
            </div>
            {loading ? (
              <p className="text-xs flex items-center gap-2" style={{ color: '#888' }}><Loader2 size={12} className="animate-spin" /> Loading…</p>
            ) : live.length === 0 ? (
              <p className="text-xs" style={{ color: '#666' }}>No extras yet. Add one and it appears on the booking page.</p>
            ) : (
              <ul className="space-y-2">
                {live.map(extra => (
                  <li key={extra.id} className="flex items-center justify-between gap-3 px-3 py-2" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div className="min-w-0">
                      <div className="text-sm truncate" style={{ color: '#F9F9F9' }}>{extra.name}</div>
                      <div className="text-[11px]" style={{ color: '#666' }}>
                        {formatMoney(extra.price)} · {UNITS.find(unit => unit.value === extra.unit)?.label || extra.unit} · {APPLIES.find(option => option.value === extra.applies_to)?.label || extra.applies_to}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => edit(extra)} className="h-8 px-2 text-[10px] tracking-[0.14em] uppercase" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ccc' }}>Edit</button>
                      <button type="button" onClick={() => setActive(extra, false)} disabled={busy} className="h-8 px-2 disabled:opacity-50" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#999' }} title="Stop offering this extra">
                        <X size={12} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {retired.length > 0 && (
            <div className="p-5" style={CARD}>
              <h2 className="text-[11px] tracking-[0.2em] uppercase mb-3" style={{ color: '#888' }}>Retired</h2>
              <ul className="space-y-2">
                {retired.map(extra => (
                  <li key={extra.id} className="flex items-center justify-between gap-3 px-3 py-2" style={{ border: '1px solid rgba(255,255,255,0.05)', opacity: 0.7 }}>
                    <div className="min-w-0">
                      <div className="text-sm truncate" style={{ color: '#bbb' }}>{extra.name}</div>
                      <div className="text-[11px]" style={{ color: '#555' }}>{formatMoney(extra.price)}</div>
                    </div>
                    <button type="button" onClick={() => setActive(extra, true)} disabled={busy} className="h-8 px-2 inline-flex items-center gap-1 text-[10px] tracking-[0.14em] uppercase disabled:opacity-50" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#999' }}>
                      <Check size={11} /> Restore
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
