import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X, MapPin, CalendarDays } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { clearLocation } from '@/lib/locations';
import useChosenLocation from '@/hooks/useChosenLocation';

const links = [
  { label: 'Home', path: '/' },
  { label: 'About Us', path: '/about' },
  { label: 'Rooms', path: '/rooms' },
  { label: 'Cars', path: '/cars' },
  { label: 'Reviews', path: '/reviews' },
  { label: 'My Bookings', path: '/my-bookings' },
  { label: 'Contact', path: '/contact' },
];

export default function Navbar({ onCheckAvailability = () => {} }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const site = useChosenLocation();

  // Choosing a city on the home page is reversible: the badge in the navbar
  // sends the visitor back to the choice without clearing their data.

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  // Back to the welcome screen with the choice forgotten, along the router
  // rather than a full page reload: a reload re-fetches the bundle and the
  // public settings before the welcome appears, so the click feels ignored.
  const changeLocation = () => {
    clearLocation();
    setMenuOpen(false);
    navigate('/', { replace: true });
  };

  return (
    <>
      <nav
        className="fixed left-0 right-0 z-50 transition-all duration-500"
        style={{
          // Below the city bar when there is one, flush to the top when there
          // is not. The bar publishes its own height.
          top: 'var(--city-bar-height, 0px)',
          backgroundColor: scrolled ? 'rgba(5,5,5,0.97)' : 'transparent',
          backgroundImage: scrolled ? 'none' : 'linear-gradient(to bottom, rgba(5,5,5,0.72), rgba(5,5,5,0))',
          borderBottom: scrolled ? '1px solid rgba(255,255,255,0.06)' : 'none',
          backdropFilter: scrolled ? 'blur(20px)' : 'none',
        }}
      >
        <div className="flex h-20 items-center justify-between px-5 sm:px-6 lg:h-24 lg:px-12">
          {/* Logo */}
          <Link to="/" className="flex items-center group">
            <img
              src="https://media.base44.com/images/public/6a5537674461cdc7bdad66cf/602d336b8_Untitleddesign1.png"
              alt="Frensic Luxury Apartment"
              className="h-12 w-auto object-contain lg:h-[5.45rem]"
              style={{ filter: 'contrast(1.15) saturate(1.1) drop-shadow(0 0 10px rgba(201,168,76,0.35))' }}
            />
          </Link>

          {/* Location badge: a quiet reminder of which location is chosen, and
              the way back to the welcome screen. */}
          {/* Which city you are looking at, and the way back to the welcome.
              This used to be hidden on a phone, which left the hamburger as the
              only route out of a city — so on a handset the one control the
              visitor needed was the one control they could not see. It is now
              shown everywhere, with a shorter label on the smallest screens. */}
          {site && (
            <button
              type="button"
              onClick={changeLocation}
              className="ml-auto flex items-center gap-1.5 px-2.5 py-2 text-[10px] tracking-[0.18em] uppercase transition-colors md:ml-0 md:gap-2 md:px-3 md:tracking-[0.25em]"
              style={{ border: '1px solid rgba(201,168,76,0.35)', color: '#C9A84C', backgroundColor: 'rgba(201,168,76,0.06)' }}
              title="Change location"
              aria-label={`Change location. Currently viewing ${site.name}.`}
            >
              <MapPin size={12} />
              <span className="hidden sm:inline">{site.name}</span>
              <span className="sm:hidden">Change</span>
            </button>
          )}

          {/* Desktop Links */}
          <div className="hidden lg:flex items-center gap-5 xl:gap-8">
            {links.map(({ label, path }) => (
              <Link
                key={path}
                to={path}
                className="text-sm font-semibold tracking-[0.15em] uppercase transition-colors duration-200"
                style={{ color: location.pathname === path ? '#F9F9F9' : '#C9A84C' }}
                onMouseEnter={e => { e.currentTarget.style.color = '#F9F9F9'; }}
                onMouseLeave={e => { e.currentTarget.style.color = location.pathname === path ? '#F9F9F9' : '#C9A84C'; }}
              >
                {label}
              </Link>
            ))}
          </div>

          {/* CTA + Hamburger */}
          <div className="flex items-center gap-4">
            <div className="hidden lg:flex items-center gap-2">
              <Link
                to="/book"
                className="flex items-center px-4 h-11 text-xs tracking-[0.12em] uppercase font-semibold transition-all duration-200"
                style={{ border: '1px solid rgba(201,168,76,0.45)', color: '#C9A84C' }}
              >
                Book Now
              </Link>
              <button
                type="button"
                onClick={onCheckAvailability}
                aria-label="Check Availability"
                title="Check Availability"
                className="flex items-center gap-2 px-3 h-11 text-xs tracking-[0.12em] uppercase font-semibold transition-all duration-200"
                style={{ backgroundColor: '#C9A84C', color: '#050505' }}
                onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#b8943e'; }}
                onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
              >
                <CalendarDays size={14} /><span className="hidden xl:inline">Check Availability</span>
              </button>
            </div>
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              className="lg:hidden p-2"
              style={{ color: '#F9F9F9' }}
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile Menu */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.25 }}
            className="frensic-mobile-menu fixed inset-0 z-40 flex flex-col"
            style={{ backgroundColor: 'rgba(5,5,5,0.98)', backdropFilter: 'blur(20px)' }}
          >
            <div className="flex flex-col items-center justify-center flex-1 gap-8 px-8">
              {links.map(({ label, path }) => (
                <Link
                  key={path}
                  to={path}
                  className="text-2xl font-serif font-semibold tracking-widest transition-colors"
                  style={{ color: location.pathname === path ? '#F9F9F9' : '#C9A84C' }}
                >
                  {label}
                </Link>
              ))}
              {site && (
                <button
                  type="button"
                  onClick={changeLocation}
                  className="flex items-center gap-2 text-[11px] tracking-[0.25em] uppercase"
                  style={{ color: '#888' }}
                >
                  <MapPin size={12} /> {site.name} — change
                </button>
              )}
              <div className="mt-4 flex w-full max-w-sm gap-3">
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onCheckAvailability(); }}
                  aria-label="Check Availability"
                  className="flex h-14 flex-1 items-center justify-center gap-2 px-2 text-[10px] tracking-[0.08em] uppercase font-medium"
                  style={{ backgroundColor: '#C9A84C', color: '#050505' }}
                >
                  <CalendarDays size={14} /> Check Availability
                </button>
                <Link
                  to="/book"
                  className="flex h-14 flex-1 items-center justify-center px-2 text-[10px] tracking-[0.08em] uppercase font-medium"
                  style={{ border: '1px solid rgba(201,168,76,0.45)', color: '#C9A84C' }}
                >
                  Book Now
                </Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}