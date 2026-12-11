'use client';

import { isAdminRole } from '@/lib/roles';
import { motion } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { accentOf, monogram } from '@/lib/accent';
import { api } from '@/lib/api';
import { ROLE_LABEL, timeOf } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useActivities } from '@/lib/activity-context';
import type { ActivityOverview, RunStatus } from '@/lib/types';
import { ActivityTestNotice } from './ActivityTestNotice';
import { ThemeToggle } from './ThemeToggle';
import { Icon, type IconName } from './ui/Icon';
import { PageTransition } from './ui/PageTransition';

const initials = (name: string) => name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');

const RUN_WORD: Record<RunStatus, string> = { RUNNING: 'Extraction en cours', SUCCESS: 'Extraction réussie', PARTIAL: 'Extraction partielle', FAILED: 'Extraction en échec' };

/** The robot's last word on an activity, for the line under its name in the rail. */
function robotLine(activity: ActivityOverview) {
  const run = activity.today.meta.lastRun;
  if (!run) return { status: undefined, text: 'Pas encore d’extraction' };
  return { status: run.status, text: `${RUN_WORD[run.status]}, ${timeOf(run.finishedAt)}` };
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const { activities, current } = useActivities();
  const [menuOpen, setMenuOpen] = useState(false);
  const pending = Boolean(me?.mustChangePassword);
  const slugs = activities?.map((activity) => activity.slug) ?? [];

  // A temporary password must be replaced before anything else (the API enforces it too).
  useEffect(() => {
    if (pending && pathname !== '/account') router.replace('/account');
  }, [pending, pathname, router]);

  // The phone menu closes on every navigation.
  useEffect(() => { setMenuOpen(false); }, [pathname, search]);

  const activityOnScreen = !pending && (pathname === '/' || pathname.startsWith('/activities/') || (pathname === '/runs' && search.get('activity') === current?.slug));

  const link = (href: string, label: string, icon: IconName, sub?: boolean) => {
    const [path, query] = href.split('?');
    const matchesActivity = path !== '/runs' || new URLSearchParams(query).get('activity') === search.get('activity');
    const active = pathname === path && matchesActivity;
    return (
      <Link key={href} className={sub ? 'rail-link rail-sublink' : 'rail-link'} href={href} aria-current={active ? 'page' : undefined}>
        {active && <motion.span className="rail-pill" layoutId={sub ? 'rail-sub' : 'rail-pill'} transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
        <Icon name={icon} size={sub ? 15 : 17} />
        <span>{label}</span>
      </Link>
    );
  };

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  }

  const canSeeRuns = Boolean(me?.canViewRuns);
  const canAdminister = isAdminRole(me?.role) || me?.role === 'SUPERADMIN';
  const canManageTeams = Object.values(me?.permissions ?? {}).some((rights) => rights.canManageTeams);

  return (
    <div className="shell" data-menu-open={menuOpen || undefined}>
      <ActivityTestNotice activity={activityOnScreen ? current : null} />

      <header className="topbar">
        <Link href="/" className="brand" aria-label="Point Prod, tableau de bord">
          <img src="/brand/lbh-mark.png" alt="" width={32} height={32} />
          <span className="brand-mark">Point<span>Prod</span></span>
        </Link>
        <button type="button" className="icon-btn" aria-expanded={menuOpen} aria-controls="rail" aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'} onClick={() => setMenuOpen((open) => !open)}>
          <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
        </button>
      </header>
      {menuOpen && <div className="scrim rail-scrim" onClick={() => setMenuOpen(false)} />}

      <aside className="rail" id="rail">
        <Link href="/" className="rail-brand" aria-label="Point Prod, live by Hope, tableau de bord">
          <img src="/brand/lbh-mark.png" alt="" width={36} height={36} />
          <span>
            <span className="brand-mark">Point<span>Prod</span></span>
            <span className="rail-brand-sub">live by Hope</span>
          </span>
        </Link>

        <nav aria-label="Navigation" className="rail-nav">
          {link('/', 'Tableau de bord', 'dashboard')}
        </nav>

        <nav aria-label="Activités" className="rail-section">
          <div className="rail-group"><span>Activités</span>{activities && <b>{activities.length}</b>}</div>
          {activities === null && <div className="rail-placeholder" aria-hidden><span /><span /></div>}
          {activities?.map((activity) => {
            const selected = current?.slug === activity.slug;
            const base = `/activities/${encodeURIComponent(activity.slug)}`;
            const robot = robotLine(activity);
            return (
              <div key={activity.slug} className="rail-activity" data-accent={accentOf(activity.slug, slugs)} data-selected={selected || undefined}>
                <Link className="rail-activity-choice" href={`/?activity=${encodeURIComponent(activity.slug)}`} aria-current={selected && pathname === '/' ? 'page' : undefined} aria-expanded={selected}>
                  <span className="rail-tile" aria-hidden>{monogram(activity.name)}</span>
                  <span className="rail-activity-text">
                    <span className="rail-activity-name">
                      {activity.name}
                      {activity.testMode && <span className="rail-badge" title="Mode test">Test</span>}
                    </span>
                    <span className="rail-activity-run" data-status={robot.status}>{robot.text}</span>
                  </span>
                </Link>
                {selected && (
                  <motion.div className="rail-activity-views" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.2, 1] }}>
                    {me?.canViewDrafts && link(`${base}/draft`, 'Brouillon', 'draft', true)}
                    {link(`${base}${me?.canViewDrafts ? '/published' : ''}`, me?.canViewDrafts ? 'Point prod publié' : 'Point prod', 'published', true)}
                    {(me?.canViewSales || me?.canManageSales) && link(`${base}/sales`, me?.canManageSales ? 'Ventes' : 'Liste des ventes', 'sales', true)}
                    {(me?.canViewSales || me?.canManageSales) && activity.features?.includes('b2b') && link(`${base}/b2b`, 'Ventes vs fichier', 'layers', true)}
                    {canSeeRuns && link(`/runs?activity=${encodeURIComponent(activity.slug)}`, 'Extractions', 'runs', true)}
                  </motion.div>
                )}
              </div>
            );
          })}
        </nav>

        {(canAdminister || canManageTeams || canSeeRuns || me?.canViewJournal) && (
          <nav aria-label="Administration" className="rail-section">
            <div className="rail-group"><span>Pilotage</span></div>
            {canSeeRuns && link('/runs', 'Toutes les extractions', 'runs')}
            {(canAdminister || canManageTeams) && link('/manage', 'Gestion', 'manage')}
            {canAdminister && link('/notifications', 'Notifications', 'bell')}
            {me?.canViewJournal && link('/journal', 'Journal', 'layers')}
            {me?.role === 'SUPERADMIN' && link('/users', 'Utilisateurs', 'users')}
          </nav>
        )}

        <div className="rail-foot">
          <Link className="rail-user" href="/account" aria-current={pathname === '/account' ? 'page' : undefined}>
            <span className="avatar" aria-hidden>{me ? initials(me.name) : ''}</span>
            <span className="rail-user-text">
              <strong>{me?.name ?? ' '}</strong>
              <span>{me ? `${ROLE_LABEL[me.role]}, ${me.matricule}` : ' '}</span>
            </span>
          </Link>
          <ThemeToggle />
          <button type="button" className="icon-btn" onClick={logout} title="Se déconnecter" aria-label="Se déconnecter"><Icon name="logout" /></button>
        </div>
      </aside>

      <main className="main" data-accent={activityOnScreen && current ? accentOf(current.slug, slugs) : undefined}>
        <PageTransition>{children}</PageTransition>
      </main>
    </div>
  );
}
