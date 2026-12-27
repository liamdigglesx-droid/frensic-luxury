import { useMemo, useState } from 'react';
import { AlertTriangle, Plus, RefreshCw, Search } from 'lucide-react';
import useLiveStatus, { useNow } from '@/hooks/useLiveStatus';
import InventoryCard from './InventoryCard';
import InventoryDialog from './InventoryDialog';
import BlockDatesDialog from './BlockDatesDialog';
import AvailabilityCalendar from './AvailabilityCalendar';
import RatesDialog from './RatesDialog';
import { formatLagos, summariseLiveStatus } from '@/lib/availability';
import { base44 } from '@/api/base44Client';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' };

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'available', label: 'Available' },
  { value: 'booked', label: 'Booked' },
  { value: 'occupied', label: 'Unavailable' },
  { value: 'blocked', label: 'Blocked' },
];

/**
 * The shared live board. Apartments and cars differ only in the words and the
 * dialog that edits them, so the board itself is written once.
 */
export default function InventoryBoard({ itemType, title, subtitle, noun, loadLabel }) {
  const [location, setLocation] = useState('abuja');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [blocking, setBlocking] = useState(null);
  const [calendar, setCalendar] = useState(null);
  const [ratingItem, setRatingItem] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');
  const [refreshError, setRefreshError] = useState('');

  const { items, blocks, rates, loading, error, generatedAt, refresh } = useLiveStatus(location);
  const now = useNow(1000);

  const summary = useMemo(() => summariseLiveStatus(items), [items]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(item => {
      if (filter !== 'all' && item.live_status !== filter) return false;
      if (!needle) return true;
      return `${item.name} ${item.slug || ''} ${item.current_guest || ''} ${item.next_guest || ''}`.toLowerCase().includes(needle);
    });
  }, [items, filter, search]);

  const openCreate = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = item => { setEditing(item); setDialogOpen(true); };

  const changeStatus = async (item, status) => {
    setBusyId(item.item_id);
    setNotice('');
    try {
      await base44.functions.invoke('saveCatalogue', { action: 'status', item_type: itemType, id: item.item_id, status });
      setNotice(`${item.name} is now ${status === 'published' ? 'live on the website' : status}.`);
      await refresh();
    } catch (err) {
      setRefreshError(err?.message || 'The status could not be changed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl mb-1" style={{ color: '#F9F9F9' }}>{title}</h1>
          <p className="text-xs tracking-widest uppercase" style={{ color: '#888' }}>{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={refresh}
            className="h-10 px-3 inline-flex items-center gap-2 text-[10px] tracking-[0.16em] uppercase"
            style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#bbb' }}
            title="Refresh now"
          >
            <RefreshCw size={12} /> Refresh
          </button>
          <button
            onClick={openCreate}
            className="h-10 px-4 inline-flex items-center gap-2 text-[10px] tracking-[0.16em] uppercase font-semibold"
            style={{ backgroundColor: GOLD, color: '#050505' }}
          >
            <Plus size={13} /> Add {noun}
          </button>
        </div>
      </div>

      {/* The estate in one line. */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { key: 'available', label: 'Available', tone: '#4ade80' },
          { key: 'booked', label: 'Booked', tone: GOLD },
          { key: 'occupied', label: 'Unavailable', tone: '#f87171' },
          { key: 'blocked', label: 'Blocked', tone: '#94a3b8' },
        ].map(entry => (
          <div key={entry.key} className="p-4" style={CARD}>
            <div className="text-[10px] tracking-[0.2em] uppercase mb-1" style={{ color: '#777' }}>{entry.label}</div>
            <div className="font-serif text-2xl" style={{ color: entry.tone }}>{summary[entry.key] ?? 0}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-48">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: '#666' }} />
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={`Search ${noun}s or guests…`}
            className="w-full h-10 pl-9 pr-4 text-sm bg-transparent outline-none"
            style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9' }}
          />
        </div>
        <select
          value={location}
          onChange={event => setLocation(event.target.value)}
          className="h-10 px-4 text-sm outline-none"
          style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9', backgroundColor: '#0a0a0a' }}
          aria-label="City"
        >
          <option value="abuja">Abuja</option>
          <option value="uyo">Uyo</option>
        </select>
        <div className="flex items-center gap-1">
          {FILTERS.map(entry => (
            <button
              key={entry.value}
              onClick={() => setFilter(entry.value)}
              className="h-10 px-3 text-[10px] tracking-[0.16em] uppercase transition-colors"
              style={{
                color: filter === entry.value ? '#050505' : '#999',
                backgroundColor: filter === entry.value ? GOLD : 'transparent',
                border: `1px solid ${filter === entry.value ? GOLD : 'rgba(255,255,255,0.12)'}`,
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {generatedAt && (
          <span className="text-[10px] tracking-[0.16em] uppercase" style={{ color: '#555' }}>
            Live · {formatLagos(generatedAt)}
          </span>
        )}
      </div>

      {(error || refreshError) && (
        <div className="flex items-start gap-3 p-4 text-xs" style={{ ...CARD, color: '#ff9b9b' }}>
          <AlertTriangle size={14} className="mt-0.5" />
          <div>
            <p>{error || refreshError}</p>
            {error && <p className="mt-1" style={{ color: '#888' }}>{loadLabel}</p>}
          </div>
        </div>
      )}

      {notice && (
        <div className="p-3 text-xs" style={{ ...CARD, color: '#8ee0a3' }}>{notice}</div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-56">
          <div className="w-6 h-6 border-2 border-transparent rounded-full animate-spin" style={{ borderTopColor: GOLD }} />
        </div>
      ) : visible.length === 0 ? (
        <div className="p-12 text-center" style={CARD}>
          <p className="text-sm mb-1" style={{ color: '#ccc' }}>
            {items.length === 0 ? `No ${noun}s in this city yet.` : 'Nothing matches this filter.'}
          </p>
          <p className="text-xs" style={{ color: '#666' }}>
            {items.length === 0 ? `Add the first one and it will appear on the website once published.` : 'Clear the search or pick another state.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visible.map(item => (
            <InventoryCard
              key={item.item_id}
              item={item}
              now={now}
              busy={busyId === item.item_id}
              onEdit={openEdit}
              onBlock={target => setBlocking({ item: target })}
              onCalendar={target => setCalendar(target)}
              onRates={target => setRatingItem(target)}
              onStatusChange={changeStatus}
            />
          ))}
        </div>
      )}

      <InventoryDialog
        open={dialogOpen}
        itemType={itemType}
        item={editing}
        onClose={() => setDialogOpen(false)}
        onSaved={saved => {
          setNotice(saved ? `${saved.name} saved.` : 'Saved.');
          refresh();
        }}
      />

      <BlockDatesDialog
        open={Boolean(blocking)}
        item={blocking?.item || null}
        initialRange={blocking || null}
        itemType={itemType}
        blocks={blocks}
        onClose={() => setBlocking(null)}
        onChanged={refresh}
      />

      <AvailabilityCalendar
        open={Boolean(calendar)}
        item={calendar}
        itemType={itemType}
        onClose={() => setCalendar(null)}
        onBlockRange={range => {
          // A drag on the calendar is a request to block: hand the dates to the
          // dialog so the reason is still recorded.
          const target = calendar;
          setCalendar(null);
          setBlocking({ item: target, from: range.from, to: range.to });
        }}
        onOpenBooking={booking => {
          window.open(`/dashboard/admin/bookings?bookingId=${booking.id}`, '_self');
        }}
      />

      <RatesDialog
        open={Boolean(ratingItem)}
        item={ratingItem}
        itemType={itemType}
        rates={rates}
        onClose={() => setRatingItem(null)}
        onChanged={refresh}
      />
    </div>
  );
}
