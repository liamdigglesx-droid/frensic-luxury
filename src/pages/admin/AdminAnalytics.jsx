import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  BarChart, Bar, PieChart, Pie, Cell,
} from 'recharts';
import { Eye, Users, Smartphone, CalendarDays, RefreshCw, AlertTriangle } from 'lucide-react';
import { adminAnalytics } from '@/lib/adminInsights';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' };
const PIE_COLORS = ['#C9A84C', '#8a6f2f', '#5c4a20', '#3d3216'];

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
];

function Stat({ icon: Icon, label, value, sub }) {
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="p-5" style={CARD}>
      <div className="flex items-center gap-2 mb-3">
        <Icon size={14} style={{ color: GOLD }} />
        <span className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#8b8b8b' }}>{label}</span>
      </div>
      <div className="font-serif text-3xl" style={{ color: '#F9F9F9' }}>{value}</div>
      {sub && <div className="text-xs mt-1" style={{ color: '#666' }}>{sub}</div>}
    </motion.div>
  );
}

export default function AdminAnalytics() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async (range = days) => {
    setLoading(true); setError('');
    try {
      setData(await adminAnalytics.summary(range));
    } catch (err) {
      setError(err.message || 'Analytics could not be loaded.');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(days); }, [days]);

  const analytics = data?.analytics || {};
  const daily = (analytics.daily || []).map(row => ({ ...row, day: String(row.day).slice(5) }));
  const devices = analytics.devices || [];
  const referrers = analytics.referrers || [];
  const pages = analytics.top_pages || [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] tracking-[0.3em] uppercase mb-2" style={{ color: GOLD }}>Insights</p>
          <h1 className="font-serif text-4xl" style={{ color: '#F9F9F9' }}>Visitors</h1>
          <p className="text-sm mt-2 max-w-xl" style={{ color: '#8b8b8b' }}>
            Counted on our own server, without cookies or third-party scripts. No IP addresses or full web addresses are stored.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {RANGES.map(range => (
            <button
              key={range.days}
              onClick={() => setDays(range.days)}
              className="px-3 py-2 text-[10px] tracking-[0.18em] uppercase transition-colors"
              style={{ border: `1px solid ${days === range.days ? GOLD : 'rgba(255,255,255,0.12)'}`, color: days === range.days ? GOLD : '#8b8b8b', backgroundColor: days === range.days ? 'rgba(201,168,76,0.08)' : 'transparent' }}
            >
              {range.label}
            </button>
          ))}
          <button onClick={() => load(days)} className="p-2" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#8b8b8b' }} aria-label="Refresh analytics">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 text-sm" style={{ border: '1px solid rgba(220,80,80,0.4)', color: '#ff8f8f', backgroundColor: 'rgba(220,80,80,0.06)' }}>
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat icon={Eye} label="Page views" value={loading ? '—' : Number(analytics.views || 0).toLocaleString()} sub={`Last ${days} days`} />
        <Stat icon={Users} label="Visitors" value={loading ? '—' : Number(analytics.visitors || 0).toLocaleString()} sub="Unique browsers per day" />
        <Stat icon={CalendarDays} label="Today" value={loading ? '—' : Number(analytics.today_views || 0).toLocaleString()} sub={`${Number(analytics.today_visitors || 0).toLocaleString()} visitors`} />
        <Stat icon={Smartphone} label="On mobile" value={loading ? '—' : `${Number(analytics.mobile_share || 0)}%`} sub="Share of views" />
      </div>

      <div className="p-6" style={CARD}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="font-serif text-xl" style={{ color: '#F9F9F9' }}>Traffic over time</h2>
          <span className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#666' }}>views / visitors</span>
        </div>
        <div style={{ height: 280 }}>
          {daily.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm" style={{ color: '#666' }}>No visits recorded in this window yet.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={daily} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={GOLD} stopOpacity={0.45} />
                    <stop offset="100%" stopColor={GOLD} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: '#666', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#666', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: '#0b0b0b', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }} labelStyle={{ color: '#F9F9F9' }} />
                <Area type="monotone" dataKey="views" stroke={GOLD} strokeWidth={2} fill="url(#viewsFill)" name="Views" />
                <Area type="monotone" dataKey="visitors" stroke="#7f8cff" strokeWidth={1.5} strokeDasharray="4 4" fill="transparent" name="Visitors" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="p-6 lg:col-span-1" style={CARD}>
          <h2 className="font-serif text-lg mb-4" style={{ color: '#F9F9F9' }}>Devices</h2>
          <div style={{ height: 200 }}>
            {devices.length === 0 ? <div className="h-full flex items-center justify-center text-sm" style={{ color: '#666' }}>No data</div> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={devices} dataKey="views" nameKey="device" innerRadius={48} outerRadius={72} paddingAngle={2}>
                    {devices.map((entry, index) => <Cell key={entry.device} fill={PIE_COLORS[index % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#0b0b0b', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <ul className="mt-2 space-y-1">
            {devices.map((entry, index) => (
              <li key={entry.device} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2" style={{ color: '#a9a9a9' }}>
                  <span className="inline-block w-2 h-2" style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }} />
                  {entry.device}
                </span>
                <span style={{ color: '#F9F9F9' }}>{Number(entry.views).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-6" style={CARD}>
          <h2 className="font-serif text-lg mb-4" style={{ color: '#F9F9F9' }}>Where they came from</h2>
          <div style={{ height: 240 }}>
            {referrers.length === 0 ? <div className="h-full flex items-center justify-center text-sm" style={{ color: '#666' }}>No data</div> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={referrers} layout="vertical" margin={{ left: 8, right: 12 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: '#666', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="referrer" width={110} tick={{ fill: '#a9a9a9', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#0b0b0b', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }} />
                  <Bar dataKey="views" fill={GOLD} radius={[0, 2, 2, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="p-6" style={CARD}>
          <h2 className="font-serif text-lg mb-4" style={{ color: '#F9F9F9' }}>Most viewed pages</h2>
          {pages.length === 0 ? <div className="text-sm" style={{ color: '#666' }}>No data</div> : (
            <ul className="space-y-3">
              {pages.map(page => {
                const max = Math.max(...pages.map(item => item.views), 1);
                return (
                  <li key={page.path}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span style={{ color: '#a9a9a9' }}>{page.path}</span>
                      <span style={{ color: '#F9F9F9' }}>{Number(page.views).toLocaleString()}</span>
                    </div>
                    <div className="h-1 w-full" style={{ backgroundColor: 'rgba(255,255,255,0.06)' }}>
                      <div className="h-1" style={{ width: `${Math.round((page.views / max) * 100)}%`, backgroundColor: GOLD }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
