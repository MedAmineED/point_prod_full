'use client';

import Link from 'next/link';
import { useSession } from '@/lib/session';

export function ActivityViewNav({ slug, date, current }: { slug: string; date: string; current: 'draft' | 'published' | 'sales' }) {
  const { me } = useSession();
  if (!me?.canViewDrafts && !me?.canViewSales) return null;
  const pages = [
    ...(me.canViewDrafts ? [{ path: 'draft', label: 'Brouillon' }] : []),
    { path: 'published', label: 'Point prod publié' },
    ...(me.canViewSales ? [{ path: 'sales', label: 'Liste des ventes' }] : []),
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
