import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { trackPageView } from '@/lib/adminInsights';

// One view per path change. Staff screens are excluded on the server, so this
// stays a single unconditional call that is cheap to reason about.
export default function PageViewTracker() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.startsWith('/dashboard') || pathname.startsWith('/staff')) return;
    trackPageView(pathname);
  }, [pathname]);
  return null;
}
