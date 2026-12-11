'use client';

import Link from 'next/link';
import { useActivities } from '@/lib/activity-context';
import { useSession } from '@/lib/session';

export function ActivityViewNav({ slug, date, current }: { slug: string; date: string; current: 'draft' | 'published' | 'sales' | 'b2b' }) {
  const { me } = useSession();
  const { activities } = useActivities();
  if (!me?.canViewDrafts && !me?.canViewSales) return null;
  // B2B only: its sales checked against the agents' call log.
  const b2b = Boolean(activities?.find((a) => a.slug === slug)?.features?.includes('b2b'));
  const pages = [
    ...(me.canViewDrafts ? [{ path: 'draft', label: 'Brouillon' }] : []),
    { path: 'published', label: 'Point prod publié' },
    ...(me.canViewSales ? [{ path: 'sales', label: 'Liste des ventes' }] : []),
    ...((me.canViewSales || me.canManageSales) && b2b ? [{ path: 'b2b', label: 'Ventes vs fichier' }] : []),
  ];
  return (
    <nav className="tabs" aria-label="Vues de l’activité">
      {pages.map((page) => (
        <Link key={page.path} className="tab" href={`/activities/${encodeURIComponent(slug)}/${page.path}?date=${encodeURIComponent(date)}`} aria-current={current === page.path ? 'page' : undefined}>
          {page.label}
        </Link>
      ))}
    </nav>
  );
}
