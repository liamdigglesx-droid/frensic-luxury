import { useSyncExternalStore } from 'react';
import { chosenLocation, subscribeToLocation } from '@/lib/locations';

// The location store is deliberately small and session-scoped. useSyncExternalStore
// keeps every public view on the same choice, including when another component
// clears it or a visitor chooses a different city from the availability console.
const serverLocation = () => null;

export default function useChosenLocation() {
  return useSyncExternalStore(subscribeToLocation, chosenLocation, serverLocation);
}
