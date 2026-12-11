'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityViewNav } from '@/components/ActivityViewNav';
import { AgentsDrawer } from '@/components/AgentsDrawer';
import { CorrectionDialog } from '@/components/CorrectionDialog';
import { KpiDialog } from '@/components/KpiDialog';
import { PointProdTable } from '@/components/PointProdTable';
import { Scoreboard } from '@/components/Scoreboard';
import { PublicationTag, RunTag } from '@/components/StatusTag';
import { nextLabel, timesList } from '@/lib/publishing';
import { TeamCompare } from '@/components/TeamCompare';
import { Dialog, EmptyState, Icon, Loader, PageHeader, SearchField, SkeletonBoard, SkeletonRows } from '@/components/ui';
import { useActivities } from '@/lib/activity-context';
import { api } from '@/lib/api';
import { downloadCsv, pointProdCsv, pointProdFileName } from '@/lib/csv';
import { ago, dateTime, dayLong, todayIso } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { HistoryDay, Kpi, PointProd, Row } from '@/lib/types';

const TITLE = { live: 'Brouillon', published: 'Point prod publié', default: 'Point prod' } as const;

export function ActivityPointProd({ mode }: { mode?: 'live' | 'published' }) {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const date = search.get('date') || todayIso();
  // A new activity/day/view must reset histories, dialogs and outstanding callbacks together.
  return <ActivityPointProdContent key={`${slug}/${date}/${mode ?? 'default'}`} mode={mode} />;
}

function ActivityPointProdContent({ mode }: { mode?: 'live' | 'published' }) {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { me, toast } = useSession();
  const { current: overview } = useActivities();
  const today = todayIso();
  const date = search.get('date') || today;

  const [loaded, setData] = useState<PointProd | null>(null);
  const data = loaded && loaded.activity.slug === slug && loaded.date === date && (!mode || loaded.mode === mode) ? loaded : null;
  const [history, setHistory] = useState<HistoryDay[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmingPublish, setConfirmingPublish] = useState(false);
  const [correcting, setCorrecting] = useState<Row | null>(null);
  const [editingKpi, setEditingKpi] = useState<Kpi | null>(null);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [opened, setOpened] = useState(false);
  const [, tick] = useState(0);
  const request = useRef<AbortController | null>(null);
  const publishPending = useRef(false);
  const publishButton = useRef<HTMLButtonElement>(null);
  const modeQuery = mode ? `&mode=${mode}` : '';
  const historyUrl = `/activities/${slug}/point-prod/history${mode ? `?mode=${mode}` : ''}`;
  const pagePath = `/activities/${slug}${mode === 'live' ? '/draft' : mode === 'published' ? '/published' : ''}`;

  // Whatever closed the confirmation, the publish button gets the focus back.
  useEffect(() => {
    if (!confirmingPublish) return;
    return () => publishButton.current?.focus();
  }, [confirmingPublish]);

  const load = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    api<PointProd>(`/activities/${slug}/point-prod?date=${date}${modeQuery}`, { signal: controller.signal })
      .then((d) => {
        if (controller.signal.aborted) return;
        setData(d);
        setError(null);
      })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    api<HistoryDay[]>(historyUrl, { signal: controller.signal }).then((days) => {
      if (!controller.signal.aborted) setHistory(days);
    }).catch(() => {});
  }, [slug, date, modeQuery, historyUrl]);

  useEffect(() => {
    setError(null);
    setHistory([]);
    setOpened(false);
    setTeamId(null);
    setConfirmingPublish(false);
    load();
    return () => request.current?.abort();
  }, [load]);
  // Live view: refresh every minute so a robot run shows up without reloading.
  useEffect(() => {
    const timer = setInterval(() => {
      tick((n) => n + 1);
      if (date === today) load();
    }, 60_000);
    return () => clearInterval(timer);
  }, [load, date, today]);

  const pickDay = (day: string) => router.push(day === today ? pagePath : `${pagePath}?date=${day}`);
  const rights = me?.permissions?.[slug];
  const canPublish = data?.mode === 'live' && Boolean(rights?.canPublish);
  const canCorrect = mode !== 'published' && Boolean(rights?.canCorrect);
  const canManageAgents = mode !== 'published' && Boolean(rights?.canEditAgents);
  // Rows are corrected only on activities with editable columns (B2B has none: its figures come from the call log).
  const canCorrectRows = canCorrect && Boolean(data?.columns.some((c) => c.editable));
  // A team leader's rights stop at their teams; without a team here they reach the whole activity.
  const myTeamIds = me?.teams.filter((t) => t.activity.slug === slug).map((t) => t.id) ?? [];
  const live = data?.mode === 'live';

  // A team leader lands on their own team, then moves freely to the others or the whole activity.
  useEffect(() => {
    if (opened || !data) return;
    setOpened(true);
    const mine = data.teams.find((t) => myTeamIds.includes(t.id));
    if (mine && data.teams.length > 1) setTeamId(mine.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, opened]);

  function copyPublicLink() {
    const url = `${window.location.origin}/p/${slug}`;
    navigator.clipboard?.writeText(url).then(() => toast('Lien public copié'), () => toast(url));
  }

  async function publish() {
    if (!data || !confirmingPublish || publishPending.current) return;
    publishPending.current = true;
    const again = data.meta.status === 'PUBLISHED';
    setPublishing(true);
    try {
      setData(await api<PointProd>(`/activities/${slug}/point-prod/${date}/publish`, { method: 'POST' }));
      setConfirmingPublish(false);
      toast(again ? 'Point prod republié' : 'Point prod publié');
      api<HistoryDay[]>(historyUrl).then(setHistory).catch(() => {});
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      publishPending.current = false;
      setPublishing(false);
    }
  }

  const republish = data?.meta.status === 'PUBLISHED';
  const publicationDialog = confirmingPublish && (
    <Dialog
      role="alertdialog"
      locked={publishing}
      title={`${republish ? 'Republier' : 'Publier'} le point prod du ${dayLong(date)} ?`}
      description="Il sera visible sur le lien public de l’activité et les destinataires choisis recevront l’email."
      onClose={() => setConfirmingPublish(false)}
      actions={<>
        <button type="button" className="btn btn-quiet" disabled={publishing} onClick={() => setConfirmingPublish(false)}>Annuler</button>
        <button type="button" className="btn btn-primary" autoFocus disabled={publishing} aria-busy={publishing || undefined} onClick={publish}>
          {publishing ? <Loader size={16} /> : <Icon name="publish" size={16} />}
          {publishing ? 'Publication…' : republish ? 'Republier' : 'Publier'}
        </button>
      </>}
    />
  );

  // The activity name is known from the context before the point prod itself arrives.
  const activityName = data?.activity.name ?? (overview?.slug === slug ? overview.name : undefined);
  const testMode = data?.activity.testMode ?? (overview?.slug === slug ? overview.testMode : false);
  const eyebrow = activityName && (
    <span className="cluster">
      {activityName}
      {testMode && <span className="tag tag-warn">Mode test</span>}
    </span>
  );
  const title = TITLE[mode ?? 'default'];
  const nav = <ActivityViewNav slug={slug} date={date} current={mode === 'live' ? 'draft' : 'published'} />;

  if (error) {
    return (
      <>
        {publicationDialog}
        <PageHeader eyebrow={eyebrow} title={title} description={dayLong(date)} />
        {nav}
        <EmptyState framed tone="error" icon="warning" title="Ce point prod ne peut pas s’afficher" action={<button type="button" className="btn" onClick={load}>Réessayer</button>}>
          {error}
        </EmptyState>
      </>
    );
  }
  if (!data) {
    return (
      <>
        {publicationDialog}
        <PageHeader eyebrow={eyebrow} title={title} description={`Chargement du point prod du ${dayLong(date)}…`} />
        {nav}
        <SkeletonBoard />
        <section className="panel" aria-busy="true">
          <SkeletonRows rows={6} columns={5} />
        </section>
      </>
    );
  }

  const { meta } = data;
  // A team picked before a move or a new publication may no longer be in the data.
  const selectedTeam = data.teams.find((t) => t.id === teamId) ?? null;
  const rows = selectedTeam ? data.rows.filter((r) => r.teamId === selectedTeam.id) : data.rows;
  const status = (
    <>
      <PublicationTag meta={meta} />
      {live && meta.lastRun && <RunTag status={meta.lastRun.status} />}
      <span>
        {meta.lastDataAt ? `Données reçues ${ago(meta.lastDataAt)}` : 'Aucune donnée reçue pour ce jour'}
      </span>
    </>
  );
  const automatic = meta.publishing?.mode === 'SCHEDULED'
    ? `Publication automatique du lundi au samedi à ${timesList(meta.publishing.times)}${meta.publishing.next ? ` (prochaine ${nextLabel(meta.publishing.next, today)})` : ''}.`
    : meta.publishing?.mode === 'AUTO' ? 'Publication automatique du lundi au samedi, après chaque passage du robot qui change les chiffres.' : null;
  const description = live
    ? canPublish
      ? automatic ? `Données en direct. ${automatic} Vous pouvez aussi publier vous-même.` : 'Données en direct. Vérifiez-les, puis publiez pour les rendre visibles à tous.'
      : canCorrect
        ? `Données en direct. Corrigez les chiffres : ils seront visibles à tous après la publication.${automatic ? ` ${automatic}` : ''}`
        : 'Données en direct, avant publication. Consultation en lecture seule.'
    : meta.publishedAt
      ? meta.publishedAutomatically ? `Publié automatiquement le ${dateTime(meta.publishedAt)}.` : `Publié par ${meta.publishedBy ?? 'un admin'} le ${dateTime(meta.publishedAt)}.`
      : automatic ? `Pas encore publié. ${automatic}` : 'Vous verrez ce jour dès qu’un admin l’aura publié.';

  return (
    <>
      {publicationDialog}
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={<>
          {data.available && rows.length > 0 && (
            <button
              type="button"
              className="btn"
              title={selectedTeam ? `Exporter les agents de ${selectedTeam.name}` : 'Exporter tous les agents affichés'}
              onClick={() => {
                downloadCsv(pointProdCsv(data, rows, selectedTeam?.totals ?? data.totals), pointProdFileName(data, selectedTeam?.name));
                toast('Export CSV téléchargé');
              }}
            >
              <Icon name="download" size={16} />
              Exporter CSV
            </button>
          )}
          {data.activity.publicEnabled && (
            <button type="button" className="btn" onClick={copyPublicLink}>
              <Icon name="link" size={16} />
              Copier le lien public
            </button>
          )}
          {canManageAgents && (
            <button type="button" className="btn" onClick={() => setAgentsOpen(true)}>
              <Icon name="users" size={16} />
              Gérer les agents
            </button>
          )}
          {canPublish && (
            <button ref={publishButton} type="button" className="btn btn-primary" onClick={() => setConfirmingPublish(true)} disabled={publishing || confirmingPublish || date > today} aria-busy={publishing || undefined}>
              {publishing ? <Loader size={16} /> : <Icon name="publish" size={16} />}
              {publishing ? 'Publication…' : meta.status === 'PUBLISHED' ? 'Republier' : 'Publier'}
            </button>
          )}
        </>}
      />

      {nav}

      <Scoreboard
        kpiLayout="strip"
        date={date}
        subtitle={live && meta.publishedAt ? `publié${meta.publishedAutomatically ? ' automatiquement' : ''} le ${dateTime(meta.publishedAt)}` : undefined}
        status={status}
        columns={data.columns}
        totals={selectedTeam?.totals ?? data.totals}
        teamName={selectedTeam?.name}
        kpis={data.kpis}
        history={history}
        onPickDay={pickDay}
        maxDay={today}
        onEditKpi={canCorrect && live && !myTeamIds.length ? setEditingKpi : undefined}
      />

      {data.teams.length > 1 && (
        <TeamCompare columns={data.columns} teams={data.teams} myTeamIds={myTeamIds} selected={selectedTeam?.id ?? null} onSelect={setTeamId} />
      )}

      <section className="panel" aria-label="Point prod par agent">
        <div className="panel-head">
          <div>
            <h2>{rows.length} agent{rows.length > 1 ? 's' : ''}{selectedTeam ? ` · ${selectedTeam.name}` : ''}</h2>
            {canCorrectRows && data.available && <p>Corrigez un agent depuis sa ligne ; la valeur corrigée reste en place même si le robot repasse.</p>}
          </div>
          <SearchField value={query} onChange={setQuery} placeholder="Rechercher un agent" />
        </div>
        {data.available && data.rows.length > 0 ? (
          <PointProdTable
            columns={data.columns}
            rows={rows}
            totals={selectedTeam?.totals ?? data.totals}
            query={query}
            showTeam={data.teams.length > 1}
            corrections={data.corrections}
            onCorrect={canCorrectRows ? setCorrecting : undefined}
            correctable={myTeamIds.length ? (row) => myTeamIds.includes(row.teamId) : undefined}
          />
        ) : data.available ? (
          <EmptyState
            icon="users"
            title="Aucun agent actif"
            action={canManageAgents && <button type="button" className="btn" onClick={() => setAgentsOpen(true)}>Gérer les agents</button>}
          >
            {canManageAgents ? 'Activez des agents dans « Gérer les agents » ou attendez la prochaine extraction.' : 'Les agents apparaîtront après la prochaine extraction.'}
          </EmptyState>
        ) : (
          <EmptyState icon="published" title="Pas encore publié">
            Le point prod du {dayLong(date)} apparaîtra ici quand un admin l’aura publié.
          </EmptyState>
        )}
      </section>

      {correcting && (
        <CorrectionDialog
          slug={slug}
          date={date}
          row={correcting}
          columns={data.columns}
          correction={data.corrections?.[correcting.agentId]}
          onClose={() => setCorrecting(null)}
          onSaved={(next) => {
            setData(next);
            setCorrecting(null);
            api<HistoryDay[]>(historyUrl).then(setHistory).catch(() => {});
          }}
        />
      )}

      {editingKpi && (
        <KpiDialog
          slug={slug}
          date={date}
          kpi={editingKpi}
          onClose={() => setEditingKpi(null)}
          onSaved={(next) => {
            setData(next);
            setEditingKpi(null);
          }}
        />
      )}

      {agentsOpen && <AgentsDrawer slug={slug} activityName={data.activity.name} onClose={() => setAgentsOpen(false)} onChanged={load} />}
    </>
  );
}
