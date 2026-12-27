import { useEffect, useMemo, useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, CalendarCheck, MessageSquare, Bell, Users, Star, KeyRound,
  Menu, X, ChevronRight, Building2, LogOut, ChartNoAxesCombined, ScrollText, Car, Sparkles,
  Search, Command, ExternalLink, ShieldCheck,
} from 'lucide-react';

const GOLD = '#C9A84C';

// Grouped so the panel reads as a product, not a list of screens: the day's
// work first, then the things that describe the business.
const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { path: '/dashboard/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true },
      { path: '/dashboard/admin/analytics', label: 'Visitors', icon: ChartNoAxesCombined },
      { path: '/dashboard/admin/audit', label: 'Audit log', icon: ScrollText },
    ],
  },
  {
    label: 'Catalogue',
    items: [
      { path: '/dashboard/admin/apartments', label: 'Apartments', icon: Building2 },
      { path: '/dashboard/admin/cars', label: 'Cars', icon: Car },
      { path: '/dashboard/admin/extras', label: 'Extras', icon: Sparkles },
    ],
  },
  {
    label: 'Operations',
    items: [
      { path: '/dashboard/admin/bookings', label: 'Bookings', icon: CalendarCheck },
      { path: '/dashboard/admin/messages', label: 'Messages', icon: MessageSquare },
      { path: '/dashboard/admin/reviews', label: 'Reviews', icon: Star },
      { path: '/dashboard/admin/notifications', label: 'Notifications', icon: Bell },
    ],
  },
  {
    label: 'Administration',
    items: [
      { path: '/dashboard/admin/staff', label: 'Staff', icon: Users },
      { path: '/dashboard/admin/change-password', label: 'Security', icon: KeyRound },
    ],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap(group => group.items);

export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [clock, setClock] = useState(() => new Date());

  const isActive = (item) =>
    item.exact ? location.pathname === item.path : location.pathname.startsWith(item.path);

  const current = ALL_ITEMS.find(isActive) || ALL_ITEMS[0];

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => { setSidebarOpen(false); setPaletteOpen(false); }, [location.pathname]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(open => !open);
      }
      if (event.key === 'Escape') setPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const signOut = () => {
    sessionStorage.removeItem('frensic_admin_token');
    window.location.href = '/admin';
  };

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return ALL_ITEMS;
    return ALL_ITEMS.filter(item => item.label.toLowerCase().includes(needle));
  }, [query]);

  return (
    <div className="min-h-screen flex" style={{ backgroundColor: '#050505' }}>
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[264px] flex flex-col transition-transform duration-300 md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ backgroundColor: '#080808', borderRight: '1px solid rgba(255,255,255,0.07)' }}
      >
        <div className="flex items-center justify-between px-5 h-20" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <Link to="/dashboard/admin" className="flex items-center gap-3">
            <span className="w-9 h-9 flex items-center justify-center" style={{ border: '1px solid rgba(201,168,76,0.4)', backgroundColor: 'rgba(201,168,76,0.08)' }}>
              <Building2 size={16} style={{ color: GOLD }} />
            </span>
            <span>
              <span className="block font-serif text-base leading-tight" style={{ color: '#F9F9F9' }}>Frensic</span>
              <span className="block text-[9px] tracking-[0.28em] uppercase" style={{ color: GOLD }}>Control room</span>
            </span>
          </Link>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden" style={{ color: '#888' }} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <button
          onClick={() => setPaletteOpen(true)}
          className="mx-3 mt-4 flex items-center gap-2 px-3 h-10 text-xs"
          style={{ border: '1px solid rgba(255,255,255,0.08)', color: '#8b8b8b', backgroundColor: 'rgba(255,255,255,0.02)' }}
        >
          <Search size={13} />
          <span className="flex-1 text-left">Jump to…</span>
          <kbd className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#8b8b8b' }}>
            <Command size={9} />K
          </kbd>
        </button>

        <nav className="flex-1 overflow-y-auto py-5 px-3 space-y-6">
          {NAV_GROUPS.map(group => (
            <div key={group.label}>
              <p className="px-3 mb-2 text-[9px] tracking-[0.3em] uppercase" style={{ color: '#555' }}>{group.label}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className="relative flex items-center gap-3 px-3 py-2.5 text-sm transition-colors"
                      style={{ color: active ? '#F9F9F9' : '#8b8b8b', backgroundColor: active ? 'rgba(201,168,76,0.1)' : 'transparent' }}
                    >
                      {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px]" style={{ backgroundColor: GOLD }} />}
                      <Icon size={15} style={{ color: active ? GOLD : '#6f6f6f' }} />
                      <span className="tracking-wide">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 space-y-1" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
          <a href="/" target="_blank" rel="noreferrer" className="flex items-center gap-3 px-3 py-2.5 text-sm" style={{ color: '#8b8b8b' }}>
            <ExternalLink size={15} /> View site
          </a>
          <button onClick={signOut} className="flex w-full items-center gap-3 px-3 py-2.5 text-sm transition-colors" style={{ color: '#8b8b8b' }}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </aside>

      {sidebarOpen && <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setSidebarOpen(false)} />}

      <div className="flex-1 md:ml-[264px] flex flex-col min-h-screen">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 px-5 md:px-8 h-20" style={{ backgroundColor: 'rgba(8,8,8,0.92)', borderBottom: '1px solid rgba(255,255,255,0.07)', backdropFilter: 'blur(14px)' }}>
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setSidebarOpen(true)} className="md:hidden" style={{ color: '#888' }} aria-label="Open menu">
              <Menu size={20} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] tracking-[0.2em] uppercase" style={{ color: '#666' }}>
                <span>Admin</span>
                <ChevronRight size={11} />
                <span style={{ color: GOLD }}>{current.label}</span>
              </div>
              <h2 className="font-serif text-lg truncate" style={{ color: '#F9F9F9' }}>{current.label}</h2>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden sm:block text-[10px] tracking-[0.18em] uppercase" style={{ color: '#666' }}>
              {clock.toLocaleDateString('en-NG', { weekday: 'short', day: '2-digit', month: 'short' })} · {clock.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}
            </span>
            <span className="hidden md:flex items-center gap-2 px-3 py-1.5 text-[10px] tracking-[0.18em] uppercase" style={{ border: '1px solid rgba(74,222,128,0.3)', color: '#4ade80', backgroundColor: 'rgba(74,222,128,0.07)' }}>
              <ShieldCheck size={12} /> Secure session
            </span>
          </div>
        </header>

        <main className="flex-1 p-5 md:p-8">
          <Outlet />
        </main>
      </div>

      {paletteOpen && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[14vh] px-4" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }} onClick={() => setPaletteOpen(false)}>
          <div className="w-full max-w-lg" style={{ backgroundColor: '#0b0b0b', border: '1px solid rgba(255,255,255,0.12)' }} onClick={event => event.stopPropagation()}>
            <div className="flex items-center gap-3 px-4 h-14" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
              <Search size={15} style={{ color: GOLD }} />
              <input
                autoFocus
                aria-label="Search admin sections"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Search sections…"
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: '#F9F9F9' }}
              />
              <kbd className="text-[10px] px-1.5 py-0.5" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#8b8b8b' }}>esc</kbd>
            </div>
            <ul className="max-h-72 overflow-y-auto py-2">
              {matches.length === 0 && <li className="px-4 py-6 text-sm text-center" style={{ color: '#666' }}>Nothing matches “{query}”.</li>}
              {matches.map(item => {
                const Icon = item.icon;
                return (
                  <li key={item.path}>
                    <button
                      onClick={() => navigate(item.path)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-sm text-left"
                      style={{ color: '#d0d0d0' }}
                      onMouseEnter={event => { event.currentTarget.style.backgroundColor = 'rgba(201,168,76,0.08)'; }}
                      onMouseLeave={event => { event.currentTarget.style.backgroundColor = 'transparent'; }}
                    >
                      <Icon size={15} style={{ color: GOLD }} /> {item.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
