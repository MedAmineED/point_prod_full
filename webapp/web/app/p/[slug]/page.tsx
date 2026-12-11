'use client';

import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ActivityTestNotice } from '@/components/ActivityTestNotice';
import { Scoreboard } from '@/components/Scoreboard';
import { SplitLists } from '@/components/SplitLists';
import { ThemeToggle } from '@/components/ThemeToggle';
import { EmptyState, SearchField, SkeletonBoard } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dateTime, dayLong, isWideActivity } from '@/lib/format';
import type { PublicPointProd } from '@/lib/types';

// Today's published point prod, without signing in and without any other day. The site's IP
// restriction decides who reaches it. Refreshes itself so a publication shows up on open screens.
export default function PublicPointProdPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<PublicPointProd | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(() => {
    api<PublicPointProd>(`/public/point-prod/${encodeURIComponent(slug)}`)
      .then((next) => {
        setData(next);
        setFailed(false);
      })
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setFailed(true)));
  }, [slug]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="public">
      <ActivityTestNotice activity={data ? { ...data.activity, slug } : null} />
      <div
        className={`public-inner${data?.available ? ' public-board' : ''}`}
        data-split={data?.available && data.teams.length > 1}
        data-wide={Boolean(data?.available && isWideActivity(data.columns))}
      >
        <header className="public-head">
          <div className="public-title">
            <img src="/brand/lbh-mark.png" alt="" width={40} height={40} />
            <div>
              <h1>Point Prod{data ? ` ${data.activity.name}` : ''}</h1>
              {data && <p>{data.publishedAt ? `${dayLong(data.date)}, publié à ${dateTime(data.publishedAt).split(' ').pop()}` : dayLong(data.date)}</p>}
            </div>
          </div>
          <div className="public-tools">
            {data?.available && <SearchField value={query} onChange={setQuery} placeholder="Rechercher un agent" />}
            <ThemeToggle />
          </div>
        </header>

        {missing && <EmptyState framed icon="search" title="Ce point prod n’existe pas">Vérifiez le lien, ou demandez-le à votre responsable.</EmptyState>}
        {failed && !data && !missing && <EmptyState framed tone="error" icon="warning" title="Le point prod ne peut pas s’afficher">Nouvel essai automatique dans une minute.</EmptyState>}
        {!data && !missing && !failed && <SkeletonBoard />}

        {data && !data.available && (
          <EmptyState framed icon="published" title="Pas encore publié">Le point prod du {dayLong(data.date)} apparaîtra ici dès sa publication.</EmptyState>
        )}

        {data?.available && (
          <>
            <Scoreboard date={data.date} columns={data.columns} totals={data.totals} kpis={data.kpis} />
            <SplitLists columns={data.columns} rows={data.rows} totals={data.totals} teams={data.teams} query={query} />
          </>
        )}
      </div>
    </div>
  );
}
