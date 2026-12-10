import { useSyncExternalStore } from 'react';

/** True while the CSS media query matches; updates on window resize. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Below this window width the app switches to its compact layout: the
 *  project sidebar becomes an icon rail and page gutters tighten. Keep in
 *  sync with the `max-[1119px]:` variants used alongside it. */
export const COMPACT_QUERY = '(max-width: 1119px)';
