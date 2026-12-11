'use client';

import { isAdminRole } from '@/lib/roles';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useRef } from 'react';
import { AccessTab } from '@/components/manage/AccessTab';
import { ActivitiesTab } from '@/components/manage/ActivitiesTab';
import { TeamsTab } from '@/components/manage/TeamsTab';
import { EloquantTab } from '@/components/manage/EloquantTab';
import { useConfirm } from '@/components/manage/useConfirm';
import { PageHeader, SkeletonRows } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useActivities } from '@/lib/activity-context';

type Tab = 'activities' | 'teams' | 'access' | 'eloquant';

const TABS: { key: Tab; label: string }[] = [
  { key: 'activities', label: 'Activités' },
  { key: 'teams', label: 'Équipes' },
  { key: 'access', label: 'Responsables et droits' },
  { key: 'eloquant', label: 'Identifiants Eloquant' },
];

const DESCRIPTION = 'Activités, équipes, droits et identifiants des sources.';

function Loading() {
  return (
    <>
      <PageHeader title="Gestion" description={DESCRIPTION} />
      <section className="panel">
        <SkeletonRows rows={3} columns={4} />
      </section>
    </>
  );
}

function ManagePage() {
  const { me } = useSession();
  const { current } = useActivities();
  const router = useRouter();
  const search = useSearchParams();
  const { confirm, dialog } = useConfirm();
  const dirty = useRef(false);
  const onDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  const full = isAdminRole(me?.role) || me?.role === 'SUPERADMIN';
  // A responsable with the right only manages teams.
  const tabs = full ? TABS : TABS.filter((t) => t.key === 'teams');
  const tab = tabs.find((t) => t.key === search.get('tab'))?.key ?? tabs[0].key;
  const activity = search.get('activity') ?? (tab === 'teams' && current && me?.permissions[current.slug]?.canManageTeams ? current.slug : null);

  async function go(next: Tab, slug: string | null = activity) {
    if (dirty.current && next !== tab) {
      const ok = await confirm({ title: 'Abandonner les modifications ?', body: 'Les droits en cours de modification ne sont pas enregistrés.', action: 'Abandonner', danger: true });
      if (!ok) return;
      dirty.current = false;
    }
    router.replace(`/manage?tab=${next}${slug ? `&activity=${slug}` : ''}`, { scroll: false });
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.findIndex((t) => t.key === tab) + step + tabs.length) % tabs.length];
    go(next.key);
    document.getElementById(`tab-${next.key}`)?.focus();
  }

  if (!me) return <Loading />;

  return (
    <>
      <PageHeader title="Gestion" description={DESCRIPTION} />
      {tabs.length > 1 && (
        <div className="tabs" role="tablist" aria-label="Gestion" onKeyDown={onKeyDown}>
          {tabs.map((t) => (
            <button key={t.key} id={`tab-${t.key}`} type="button" role="tab" className="tab" aria-selected={t.key === tab} aria-controls="manage-panel" tabIndex={t.key === tab ? 0 : -1} onClick={() => go(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div id="manage-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'activities' && <ActivitiesTab onOpen={(next, slug) => go(next, slug)} />}
        {tab === 'teams' && <TeamsTab key={activity ?? 'default'} activity={activity} onActivity={(slug) => go('teams', slug)} onOpenAccess={full ? (slug) => go('access', slug) : undefined} />}
        {tab === 'access' && <AccessTab activity={activity} onActivity={(slug) => router.replace(`/manage?tab=access${slug ? `&activity=${slug}` : ''}`, { scroll: false })} onDirty={onDirty} />}
        {tab === 'eloquant' && <EloquantTab activity={activity} onActivity={(slug) => go('eloquant', slug)} />}
      </div>
      {dialog}
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ManagePage />
    </Suspense>
  );
}
