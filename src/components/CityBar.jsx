import { useEffect } from 'react';
import { MapPin } from 'lucide-react';

// A thin bar above the hero: which city you are looking at, and the way back to
// the other one. Without it, a visitor who picked the wrong city has no route
// out except the browser's back button.
export default function CityBar({ location, isLive, onSwitch }) {
  // The bar is fixed at the very top of the window, so everything else that is
  // fixed has to start below it. It publishes its own height and the navbar,
  // the mobile menu and the hero all read it: previously the navbar sat at
  // top-0 underneath this bar and its logo was clipped by it.
  useEffect(() => {
    document.documentElement.style.setProperty('--city-bar-height', '2.75rem');
    // removeProperty returns the old value, and a cleanup function must return
    // nothing.
    return () => { document.documentElement.style.removeProperty('--city-bar-height'); };
  }, []);

  return (
    <div
      className="frensic-city-bar fixed inset-x-0 top-0 z-[60] flex items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6"
      style={{ backgroundColor: 'rgba(5,5,5,0.92)', borderBottom: '1px solid rgba(255,255,255,0.07)', backdropFilter: 'blur(12px)' }}
    >
      <span className="flex items-center gap-2" style={{ color: '#b8b8b8' }}>
        <MapPin size={12} style={{ color: '#C9A84C' }} />
        Viewing <strong style={{ color: '#F9F9F9', fontWeight: 600 }}>{location.name}</strong>
        {!isLive && <span style={{ color: '#C9A84C' }}>· opening soon</span>}
      </span>
      <button type="button" onClick={onSwitch} className="underline decoration-dotted underline-offset-4" style={{ color: '#C9A84C' }}>
        Change location
      </button>
    </div>
  );
}
