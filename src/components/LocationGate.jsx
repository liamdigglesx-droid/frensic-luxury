import { Navigate, useLocation } from 'react-router-dom';
import useChosenLocation from '@/hooks/useChosenLocation';
import { LocationRequired } from './LocationAccess';

const CITY_ROUTES = { '/abuja': 'abuja', '/uyo': 'uyo' };
const CATALOG_ROUTES = new Set(['/rooms', '/cars', '/book']);

/**
 * Keep inventory and booking behind the same explicit location choice. The
 * guard lives around the public outlet rather than being copied into each
 * page, so a direct URL cannot bypass it and a catalog component is never
 * mounted (and never fetched) while the visitor is still undecided.
 */
export default function LocationGate({ children }) {
  const routerLocation = useLocation();
  const site = useChosenLocation();
  const pathname = routerLocation.pathname.replace(/\/+$/, '') || '/';
  const cityId = CITY_ROUTES[pathname];
  const requiresLocation = Boolean(cityId) || CATALOG_ROUTES.has(pathname);

  if (!requiresLocation) return children;

  const returnTo = `${pathname}${routerLocation.search}`;
  if (!site) return <LocationRequired returnTo={returnTo} />;

  // A city URL is not a way to smuggle another city's inventory into the
  // session. If the visitor chose Uyo and then opens /abuja, return them to
  // the city they actually chose.
  if (cityId && site.id !== cityId) return <Navigate to={`/${site.id}`} replace />;

  return children;
}
