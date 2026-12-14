import type { Notification } from './mail.service';

const TONES = {
  ok: { color: '#1F8A5B', soft: '#E7F4EE', label: 'Terminé' },
  warn: { color: '#B86E00', soft: '#FBF1E0', label: 'Partiel' },
  error: { color: '#C8341B', soft: '#FBEAE6', label: 'Échec' },
  info: { color: '#2B3FF0', soft: '#E9EBFE', label: 'Information' },
};
const LEVELS = { good: TONES.ok, warn: TONES.warn, bad: TONES.error };
const valueColor = (level: keyof typeof LEVELS | null | undefined, fallback: string) => level ? LEVELS[level].color : fallback;
const INK = '#0E1A2B';
const MUTED = '#5F6B7A';
const LINE = '#E3E6EB';
const FONT = 'font-family:Helvetica,Arial,sans-serif';
const SOFT = '#F4F5F7';
/** One readable ranking per row, including clients without responsive CSS support. */
const RANKING_EMAIL_WIDTH = 760;
/** Long stack traces stay in the logs; the email only needs enough to understand the problem. */
const MAX_ERROR = 500;
/** The indicator colors of the web's table, for the column headings of a ranking. */
const TONE_COLORS: Record<string, string> = { teal: '#0B8288', gold: '#B07C10', indigo: '#3F5BD9', plum: '#A3367F', green: '#1D8A54', slate: '#536072' };
/** The name column's share of a ranking's width; each figure column gets one share. */
const NAME_SHARE = 2.8;
/** Narrower than this, figures would wrap or overlap: a small screen scales the email instead. */
const NAME_MIN_WIDTH = 150;
const FIGURE_MIN_WIDTH = 54;

const escape = (s: string | number) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clip = (s: string) => (s.length > MAX_ERROR ? `${s.slice(0, MAX_ERROR)}…` : s);
const sourceDetail = (s: NonNullable<Notification['sources']>[number]) =>
  s.status === 'success' ? `${s.rows ?? 0} ligne${(s.rows ?? 0) > 1 ? 's' : ''}` : clip(s.error ?? 'Erreur inconnue');

const formatSentAt = (now: Date, timeZone: string) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(now);

// Tables and inline styles only: Outlook and Gmail ignore most other CSS.
export function renderHtml(n: Notification, now: Date, timeZone: string): string {
  const tone = TONES[n.tone];
  const sources = (n.sources ?? [])
    .map((s) => {
      const ok = s.status === 'success';
      const color = ok ? TONES.ok.color : TONES.error.color;
      return `<tr>
        <td style="padding:10px 12px 10px 0;border-top:1px solid ${LINE};font-weight:700;text-transform:capitalize;vertical-align:top;white-space:nowrap">${escape(s.name)}</td>
        <td style="padding:10px 12px 10px 0;border-top:1px solid ${LINE};color:${color};font-weight:700;vertical-align:top;white-space:nowrap">${ok ? 'OK' : 'Échec'}</td>
        <td style="padding:10px 0;border-top:1px solid ${LINE};color:${ok ? MUTED : INK};vertical-align:top;word-break:break-word">${escape(sourceDetail(s))}</td>
      </tr>`;
    })
    .join('');
  const facts = n.facts
    .map(([k, v]) => `<tr>
        <td style="padding:9px 0;border-top:1px solid ${LINE};color:${MUTED}">${escape(k)}</td>
        <td align="right" style="padding:9px 0;border-top:1px solid ${LINE};font-weight:700">${escape(v)}</td>
      </tr>`)
    .join('');
  const cards = [
    ...(n.summary ?? []).map(item => ({ ...item, color: valueColor(item.level, INK), soft: SOFT })),
    ...(n.kpis ?? []).map(item => { const tone = item.level ? LEVELS[item.level] : { color: MUTED, soft: '#EEF0F3' }; return { ...item, color: tone.color, soft: tone.soft }; }),
  ];
  const perRow = cards.length > 4 ? 3 : Math.max(cards.length, 1);
  const cardWidth = Math.floor(100 / perRow);
  const cardRows: string[] = [];
  for (let start = 0; start < cards.length; start += perRow) {
    const row = cards.slice(start, start + perRow);
    cardRows.push(`<tr>${row.map((item, i) => `<td width="${cardWidth}%" style="padding:12px 10px;background:${item.soft};vertical-align:top;border-bottom:4px solid #FFFFFF;${i ? 'border-left:4px solid #FFFFFF;' : ''}">
      <div style="font-size:12px;line-height:16px;font-weight:700;color:${MUTED};word-wrap:break-word;overflow-wrap:anywhere">${escape(item.label)}</div>
      <div style="margin-top:4px;font-size:20px;line-height:24px;font-weight:700;color:${item.color};white-space:nowrap">${escape(item.value)}</div>
    </td>`).join('')}${row.length < perRow ? `<td colspan="${perRow - row.length}"></td>` : ''}</tr>`);
  }
  const lists = n.lists ?? [];
  const heading = (text: string) =>
    `<p style="margin:24px 0 8px;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${MUTED}">${text}</p>`;
  const table = (rows: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;color:${INK};${FONT}">${rows}</table>`;

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(n.subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF0F3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF0F3"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${lists.length ? RANKING_EMAIL_WIDTH : 560}px;background:#FFFFFF;border:1px solid ${LINE};${FONT};color:${INK}">
    <tr><td style="background:${INK};padding:16px 24px;font-size:15px;font-weight:700;letter-spacing:1px;color:#FFFFFF;${FONT}">POINT <span style="color:#F2C230">PROD</span></td></tr>
    ${n.label === null ? '' : `<tr><td style="background:${tone.soft};border-bottom:3px solid ${tone.color};padding:10px 24px;font-size:13px;font-weight:700;color:${tone.color};${FONT}">${escape(n.label ?? tone.label)}</td></tr>`}
    <tr><td style="padding:24px 24px ${lists.length ? 0 : 24}px;${FONT}">
      <h1 style="margin:0 0 8px;font-size:22px;line-height:28px;color:${INK}">${escape(n.title)}</h1>
      ${n.lead ? `<p style="margin:0;font-size:15px;line-height:22px;color:#36414F">${escape(clip(n.lead))}</p>` : ''}
      ${n.action ? `<p style="margin:16px 0 0;padding:12px 14px;background:${tone.soft};font-size:14px;line-height:20px;color:${INK}"><strong>À faire :</strong> ${escape(n.action)}</p>` : ''}
      ${cards.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;table-layout:fixed;${FONT}">${cardRows.join('')}</table>` : ''}
      ${lists.length ? `${heading('Classement par TR')}</td></tr>
    <tr><td style="padding:0 18px 8px;${FONT}">${renderLists(lists)}</td></tr>
    <tr><td style="padding:0 24px 24px;${FONT}">` : ''}
      ${sources ? `${heading('Sources')}${table(sources)}` : ''}
      ${facts ? `${heading('Détails')}${table(facts)}` : ''}
      ${n.link ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px"><tr><td style="background:${INK}"><a href="${escape(n.link)}" style="display:inline-block;padding:12px 20px;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;${FONT}">${escape(n.linkLabel ?? 'Ouvrir Point Prod')}</a></td></tr></table>` : ''}
    </td></tr>
    <tr><td style="padding:14px 24px;border-top:1px solid ${LINE};font-size:12px;line-height:18px;color:${MUTED};${FONT}">Email automatique envoyé le ${escape(formatSentAt(now, timeZone))}. Merci de ne pas y répondre.</td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

// Full-width rows avoid narrow parallel rankings in Gmail and Outlook alike.
function renderLists(lists: NonNullable<Notification['lists']>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lists.map((list, i) => `<tr><td style="padding:0 0 18px;vertical-align:top">${renderList(list, i === 0)}</td></tr>`).join('')}</table>`;
}

function renderList(list: NonNullable<Notification['lists']>[number], whole: boolean): string {
  const head = whole ? { background: INK, color: '#FFFFFF', muted: '#C3CAD4' } : { background: SOFT, color: INK, muted: MUTED };
  const { table } = list;
  const count = table.columns.length;
  const totalShare = NAME_SHARE + count - 1;
  const widths = table.columns.map((_, i) => ((i === 0 ? NAME_SHARE : 1) / totalShare * 100).toFixed(2));
  const groups = table.columnGroups ?? [];
  const startsGroup = (index: number) => groups.some((group) => group.first === index);
  // A column's heading and figures share one alignment, as an attribute for old clients and as a style for the others,
  // so every figure sits under its heading; figures never wrap, headings only between words, names anywhere.
  const cell = (text: string, index: number, wrap: 'words' | 'anywhere' | 'never', style: string) => {
    const first = index === 0;
    const wrapping = wrap === 'never' ? 'white-space:nowrap;' : wrap === 'anywhere' ? 'white-space:normal;word-wrap:break-word;overflow-wrap:anywhere;' : 'white-space:normal;';
    return `<td width="${widths[index]}%" align="${first ? 'left' : 'right'}" style="width:${widths[index]}%;text-align:${first ? 'left' : 'right'};padding:8px ${index === count - 1 ? 10 : 5}px 8px ${first ? 10 : 5}px;${wrapping}${startsGroup(index) ? `border-left:1px solid ${LINE};` : ''}${style}">${escape(text)}</td>`;
  };
  // Related columns ("Leads", "Clients") read as one block: a heading across them and a line before each block.
  const groupRow = groups.length
    ? `<tr>${table.columns.map((_, i) => {
        const group = groups.find((g) => g.first === i);
        if (group) return `<td colspan="${group.last - group.first + 1}" align="center" style="padding:8px 5px 3px;text-align:center;font-size:10px;line-height:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;white-space:nowrap;color:${MUTED};border-left:1px solid ${LINE};border-bottom:1px solid ${LINE}">${escape(group.label)}</td>`;
        return groups.some((g) => i > g.first && i <= g.last) ? '' : '<td style="padding:0"></td>';
      }).join('')}</tr>`
    : '';
  const headings = table.columns.map((label, i) => cell(label, i, 'words', `vertical-align:bottom;border-bottom:1px solid ${INK};font-size:11px;line-height:14px;font-weight:700;color:${TONE_COLORS[table.columnTones?.[i] ?? ''] ?? MUTED}`)).join('');
  const rows = table.rows
    .map((row, r) => {
      const quiet = table.quietRows?.includes(r);
      return `<tr>${row.map((c, i) => cell(c, i, i ? 'never' : 'anywhere', `vertical-align:middle;border-bottom:1px solid ${LINE};color:${valueColor(table.cellLevels?.[r]?.[i], quiet ? MUTED : INK)};${i === table.mainColumn && !quiet ? 'font-weight:700;' : ''}`)).join('')}</tr>`;
    })
    .join('');
  const totals = table.totals.map((c, i) => cell(c, i, i ? 'never' : 'anywhere', `vertical-align:middle;background:${SOFT};font-weight:700;color:${valueColor(table.totalLevels?.[i], INK)}`)).join('');
  return `<table class="point-prod-list" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0"><tr><td style="padding:0 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${whole ? INK : LINE};${FONT}">
      <tr><td style="padding:10px;background:${head.background};color:${head.color};${FONT}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="font-size:15px;line-height:20px;font-weight:700;color:${head.color};${FONT}">${escape(list.title)}</td>
          <td align="right" style="font-size:12px;line-height:20px;white-space:nowrap;color:${head.muted};${FONT}">${escape(list.meta)}</td>
        </tr></table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px"><tr>
          ${/* The main indicator closes the line on the right; the others read left to right before it, spaced apart. */ ''}
          ${[...list.stats.filter((stat) => !stat.main), ...list.stats.filter((stat) => stat.main)]
            .map((stat, i) => `<td align="${stat.main ? 'right' : 'left'}" style="white-space:nowrap;vertical-align:bottom;${i ? 'padding-left:16px;' : ''}color:${head.color};${FONT}"><div style="font-size:11px;line-height:14px;color:${head.muted}">${escape(stat.label)}</div><div style="font-size:${stat.main ? 20 : 15}px;line-height:${stat.main ? 22 : 20}px;font-weight:700;color:${valueColor(stat.level, head.color)}">${escape(stat.value)}</div></td>`)
            .join('')}
        </tr></table>
      </td></tr>
      <tr><td style="padding:0">
        <table class="point-prod-ranking" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;border-collapse:collapse;min-width:${NAME_MIN_WIDTH + FIGURE_MIN_WIDTH * (count - 1)}px;font-size:12px;line-height:17px;color:${INK};${FONT}">
          <colgroup>${widths.map(width => `<col width="${width}%" style="width:${width}%">`).join('')}</colgroup>
          ${groupRow}
          <tr>${headings}</tr>
          ${rows}
          <tr>${totals}</tr>
        </table>
      </td></tr>
    </table>
  </td></tr></table>`;
}

/** Same content for mail clients that do not display HTML; it also helps delivery. */
export function renderText(n: Notification, now: Date, timeZone: string): string {
  return [
    n.title,
    ...(n.lead ? ['', clip(n.lead)] : []),
    ...(n.action ? ['', `À faire : ${n.action}`] : []),
    ...(n.sources?.length ? ['', 'Sources :', ...n.sources.map((s) => `- ${s.name} : ${s.status === 'success' ? 'OK' : 'Échec'} (${sourceDetail(s)})`)] : []),
    ...(n.summary?.length ? ['', ...n.summary.map((s) => `${s.label} : ${s.value}`)] : []),
    ...(n.kpis?.length ? ['', ...n.kpis.map((k) => `${k.label} : ${k.value}`)] : []),
    ...(n.lists ?? []).flatMap((l) => ['', `${l.title} (${l.meta})`, l.table.columns.join(' | '), ...l.table.rows.map((r) => r.join(' | ')), l.table.totals.join(' | ')]),
    ...(n.facts.length ? ['', 'Détails :', ...n.facts.map(([k, v]) => `- ${k} : ${v}`)] : []),
    ...(n.link ? ['', n.link] : []),
    '',
    `Email automatique envoyé le ${formatSentAt(now, timeZone)}.`,
  ].join('\n');
}
