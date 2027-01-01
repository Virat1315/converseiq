'use client';

import { useMemo, useSyncExternalStore } from 'react';

/**
 * Hash routing for the console.
 *
 * Real Next routes would unmount the Candidates view mid-campaign and take its
 * queue with it. Keeping every view inside one client page, addressed by the
 * URL hash, gives shareable links and a working Back button without that.
 */
export type View = 'overview' | 'campaign' | 'candidates' | 'results' | 'system' | 'guide' | 'candidate';

export interface Route {
  view: View;
  /** Call record id, for the candidate page. */
  id?: string;
}

const TOP_LEVEL: View[] = ['overview', 'campaign', 'candidates', 'results', 'system', 'guide'];

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'candidate' && parts[1]) {
    return { view: 'candidate', id: decodeURIComponent(parts[1]) };
  }
  if (TOP_LEVEL.includes(parts[0] as View)) return { view: parts[0] as View };
  return { view: 'overview' };
}

export function hrefFor(view: View, id?: string): string {
  return id ? `#/${view}/${encodeURIComponent(id)}` : `#/${view}`;
}

export function navigate(view: View, id?: string) {
  window.location.hash = hrefFor(view, id);
}

function subscribe(fn: () => void) {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => ''
  );
  return useMemo(() => parseHash(hash), [hash]);
}
