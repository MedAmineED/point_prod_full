'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';
import { useSession } from './session';
import type { ActivityOverview } from './types';

interface ActivityContextValue {
  activities: ActivityOverview[] | null;
  current: ActivityOverview | null;
  error: string | null;
  select: (slug: string) => void;
  reload: () => void;
}

const ActivityContext = createContext<ActivityContextValue>({ activities: null, current: null, error: null, select: () => {}, reload: () => {} });

/**
 * One activity context for the dashboard, its navigation and all activity-specific views.
 * The API lists activities oldest first, so the first one is the default of the dashboard;
 * explicit activity links and the remembered choice take precedence elsewhere.
 */
export function ActivityProvider({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const [activities, setActivities] = useState<ActivityOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remembered, setRemembered] = useState<string | null>(null);
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const storageKey = me ? `pointprod:activity:${me.id}` : null;
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!storageKey) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(storageKey); } catch { /* Storage can be unavailable. */ }
    setRemembered(saved);
    setRestoredFor(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (!me || me.mustChangePassword) return;
    const controller = new AbortController();
    setError(null);
    api<ActivityOverview[]>('/activities', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setActivities(data); })
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [me, revision]);

  useEffect(() => {
    window.addEventListener('activities-changed', reload);
    return () => window.removeEventListener('activities-changed', reload);
  }, [reload]);

  const pathSlug = pathname.match(/^\/activities\/([^/]+)/)?.[1];
  let requested = search.get('activity');
  if (pathSlug) {
    try { requested = decodeURIComponent(pathSlug); } catch { requested = pathSlug; }
  }
  const preferenceRestored = Boolean(storageKey && restoredFor === storageKey);
  const defaultActivity = activities?.[0];
  const current = activities?.find((activity) => activity.slug === requested)
    ?? (pathname === '/' ? defaultActivity : preferenceRestored ? activities?.find((activity) => activity.slug === remembered) ?? defaultActivity : null)
    ?? null;

  useEffect(() => {
    if (!current || !storageKey || !preferenceRestored) return;
    setRemembered(current.slug);
    try { localStorage.setItem(storageKey, current.slug); } catch { /* Navigation still works without storage. */ }
  }, [current?.slug, storageKey, preferenceRestored]);

  useEffect(() => {
    if (pathname !== '/' || !current || search.get('activity') === current.slug) return;
    const params = new URLSearchParams(search.toString());
    params.set('activity', current.slug);
    router.replace(`/?${params}`, { scroll: false });
  }, [pathname, current?.slug, search, router]);

  const select = useCallback((slug: string) => {
    if (!activities?.some((activity) => activity.slug === slug)) return;
    router.push(`/?activity=${encodeURIComponent(slug)}`, { scroll: false });
  }, [activities, router]);

  return <ActivityContext.Provider value={{ activities, current, error, select, reload }}>{children}</ActivityContext.Provider>;
}

export const useActivities = () => useContext(ActivityContext);
