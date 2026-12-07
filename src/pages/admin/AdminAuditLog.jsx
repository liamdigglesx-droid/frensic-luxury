import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Download, Search, ChevronLeft, ChevronRight, UserCog, User } from 'lucide-react';
import { adminAnalytics } from '@/lib/adminInsights';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' };
const PAGE_SIZE = 25;

const ENTITIES = ['', 'Booking', 'Review', 'Room', 'Car', 'ContactMessage', 'User', 'Staff', 'Admin'];

const ACTION_COLORS = {
  create: '#4ade80', update: GOLD, delete: '#ff8f8f',
  export: '#7f8cff', download: '#7f8cff', view: '#8b8b8b',
  login: '#4ade80', logout: '#8b8b8b', verify: '#4ade80',
};

function formatWhen(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-NG', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function AdminAuditLog() {
  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [entity, setEntity] = useState('');
  const [actorKind, setActorKind] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async (nextOffset = offset) => {
    setLoading(true); setError('');
    try {
      const data = await adminAnalytics.audit({
        limit: PAGE_SIZE,
        offset: nextOffset,
        entity: entity || null,
        actorKind: actorKind || null,
        search: search.trim() || null,
      });
      setEntries(data.entries || []);
      setTotal(Number(data.total || 0));
      setOffset(nextOffset);
    } catch (err) {
      setError(err.message || 'The audit log could not be loaded.');
    } finally { setLoading(false); }
  };

  // A filter change always restarts from the first page; keeping a stale offset
  // would show an empty page for a filter that does have matches.
  useEffect(() => { load(0); }, [entity, actorKind]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.floor(offset / PAGE_SIZE) + 1;

  const csv = useMemo(() => entries.map(entry => [
    formatWhen(entry.created_at), entry.actor_kind, entry.actor_email || entry.actor_id || 'server',
    entry.actor_role || '', entry.action, entry.entity || '', entry.entity_id || '', entry.summary || '', entry.ip || '',
  ]), [entries]);

  const download = async () => {
    // Exporting the trail is itself an auditable act.
    adminAnalytics.record({ event: 'export', entity: 'AuditLog', summary: `Exported ${entries.length} audit entries` }).catch(() => {});
    const clean = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows = [['When', 'Actor kind', 'Actor', 'Role', 'Action', 'Entity', 'Entity id', 'Summary', 'IP'].map(clean).join(','),
      ...csv.map(row => row.map(clean).join(','))];
    const blob = new Blob(['\uFEFF', rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `frensic-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] tracking-[0.3em] uppercase mb-2" style={{ color: GOLD }}>Accountability</p>
          <h1 className="font-serif text-4xl" style={{ color: '#F9F9F9' }}>Audit log</h1>
          <p className="text-sm mt-2 max-w-2xl" style={{ color: '#8b8b8b' }}>
            Every change staff or an administrator makes is recorded here. Entries cannot be edited or deleted, not even with the database key.
          </p>
        </div>
        <button
          onClick={download}
          disabled={!entries.length}
          className="flex items-center gap-2 px-4 py-2.5 text-[10px] tracking-[0.2em] uppercase disabled:opacity-40"
          style={{ border: '1px solid rgba(201,168,76,0.4)', color: GOLD }}
        >
          <Download size={13} /> Export page
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 px-3 py-2 flex-1 min-w-[220px]" style={CARD}>
          <Search size={14} style={{ color: '#666' }} />
          <input
            aria-label="Search audit log"
            value={search}
            onChange={event => setSearch(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') load(0); }}
            placeholder="Search descriptions, then press Enter"
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: '#F9F9F9' }}
          />
        </div>
        <select aria-label="Filter by entity" value={entity} onChange={event => setEntity(event.target.value)} className="px-3 py-2.5 text-xs outline-none" style={{ ...CARD, color: '#d0d0d0' }}>
          {ENTITIES.map(value => <option key={value || 'all'} value={value}>{value || 'All entities'}</option>)}
        </select>
        <select aria-label="Filter by actor" value={actorKind} onChange={event => setActorKind(event.target.value)} className="px-3 py-2.5 text-xs outline-none" style={{ ...CARD, color: '#d0d0d0' }}>
          <option value="">Everyone</option>
          <option value="admin">Administrators only</option>
          <option value="staff">Staff only</option>
        </select>
      </div>

      {error && <div className="p-4 text-sm" style={{ border: '1px solid rgba(220,80,80,0.4)', color: '#ff8f8f', backgroundColor: 'rgba(220,80,80,0.06)' }}>{error}</div>}

      <div style={CARD}>
        <div className="grid grid-cols-12 gap-3 px-5 py-3 text-[10px] tracking-[0.18em] uppercase" style={{ color: '#666', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <span className="col-span-3">When</span>
          <span className="col-span-2">Who</span>
          <span className="col-span-2">Action</span>
          <span className="col-span-5">What</span>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><div className="w-7 h-7 border-2 border-transparent rounded-full animate-spin" style={{ borderTopColor: GOLD }} /></div>
        ) : entries.length === 0 ? (
          <div className="py-16 text-center">
            <ShieldCheck size={22} className="mx-auto mb-3" style={{ color: GOLD }} />
            <p className="text-sm" style={{ color: '#8b8b8b' }}>No entries match these filters yet.</p>
          </div>
        ) : entries.map((entry, index) => (
          <motion.div
            key={entry.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: Math.min(index * 0.02, 0.3) }}
            className="grid grid-cols-12 gap-3 px-5 py-4 text-sm items-start"
            style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}
          >
            <div className="col-span-3 text-xs" style={{ color: '#8b8b8b' }}>{formatWhen(entry.created_at)}</div>
            <div className="col-span-2 flex items-center gap-2 text-xs" style={{ color: '#d0d0d0' }}>
              {entry.actor_kind === 'admin' ? <UserCog size={13} style={{ color: GOLD }} /> : <User size={13} style={{ color: '#7f8cff' }} />}
              <span className="truncate" title={entry.actor_email || entry.actor_id || 'server'}>
                {entry.actor_email || (entry.actor_kind === 'admin' ? 'admin' : 'staff')}
              </span>
            </div>
            <div className="col-span-2">
              <span className="text-[10px] tracking-[0.15em] uppercase px-2 py-1" style={{ color: ACTION_COLORS[entry.action] || '#8b8b8b', backgroundColor: 'rgba(255,255,255,0.04)' }}>
                {entry.action}
              </span>
            </div>
            <div className="col-span-5">
              <div style={{ color: '#e8e8e8' }}>{entry.summary || `${entry.entity || 'Record'} ${entry.action}`}</div>
              <div className="text-[11px] mt-1" style={{ color: '#666' }}>
                {[entry.entity, entry.entity_id, entry.ip].filter(Boolean).join(' · ')}
              </div>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs" style={{ color: '#666' }}>
          {total === 0 ? 'No entries' : `${total.toLocaleString()} entries · page ${page} of ${pages}`}
        </span>
        <div className="flex items-center gap-2">
          <button onClick={() => load(Math.max(0, offset - PAGE_SIZE))} disabled={offset === 0 || loading} className="flex items-center gap-1 px-3 py-2 text-[10px] tracking-[0.2em] uppercase disabled:opacity-30" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#a9a9a9' }}>
            <ChevronLeft size={13} /> Newer
          </button>
          <button onClick={() => load(offset + PAGE_SIZE)} disabled={offset + PAGE_SIZE >= total || loading} className="flex items-center gap-1 px-3 py-2 text-[10px] tracking-[0.2em] uppercase disabled:opacity-30" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#a9a9a9' }}>
            Older <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
