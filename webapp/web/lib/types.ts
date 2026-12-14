export type Role = 'OWNER' | 'SUPERADMIN' | 'ADMIN' | 'RESPONSABLE';
export type RunStatus = 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED';
export type PointProdStatus = 'DRAFT' | 'PUBLISHED';
export type Level = 'good' | 'warn' | 'bad';

export interface Me {
  id: number;
  matricule: string;
  mustChangePassword: boolean;
  name: string;
  email: string;
  role: Role;
  canViewDrafts: boolean;
  /** Owners: the sales list of every activity. A responsable's sales right is in `permissions`. */
  canViewSales: boolean;
  /** Admins remove, reassign and comment on sales. */
  canManageSales?: boolean;
  /** Admins, superadmins and owners read the change journal. */
  canViewJournal?: boolean;
  canViewRuns: boolean;
  teamIds: number[];
  teams: { id: number; name: string; activity: { slug: string; name: string } }[];
  /** By activity slug. */
  permissions: Record<string, Rights>;
}

export interface Rights {
  canEditAgents: boolean;
  canCorrect: boolean;
  canPublish: boolean;
  canManageTeams: boolean;
  /** The activity's sales list, read-only (true for admin roles everywhere). */
  canViewSales: boolean;
  /** Correct the activity's sales like an admin: remove, reassign, comment (includes the list). */
  canManageSales: boolean;
}

export interface Column {
  key: string;
  label: string;
  shortLabel?: string;
  format: 'text' | 'int' | 'percent';
  /** Decimals of a percent column; 1 when absent. */
  decimals?: number;
  hint?: string;
  tone?: 'teal' | 'gold' | 'indigo' | 'plum' | 'green' | 'slate';
  primary?: boolean;
  editable?: boolean;
  tableOnly?: boolean;
  levels?: { minPercent?: number; level: Level }[];
}

export type Values = Record<string, number | string | null>;

export interface Row extends Values {
  agentId: number;
  matricule: string | null;
  name: string;
  email: string | null;
  teamId: number;
  teamName: string;
}

export type PublishMode = 'MANUAL' | 'SCHEDULED' | 'AUTO';

/** How an activity's point prod is published (Gestion → Activités). */
export interface Publishing {
  mode: PublishMode;
  /** "HH:MM", in order; kept when the mode is not SCHEDULED. */
  times: string[];
  /** Days of the week it applies to (1 = Monday … 6 = Saturday). */
  days: number[];
  /** For SCHEDULED: the next publication, later today or on the next production day. */
  next: { date: string; time: string } | null;
}

export interface Meta {
  status: PointProdStatus;
  lastDataAt: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  /** Published by the schedule or after a robot run. */
  publishedAutomatically?: boolean;
  changedSincePublish: boolean;
  publishing?: Publishing;
  lastRun: { status: RunStatus; finishedAt: string; message: string | null } | null;
}

/** An indicator of the whole activity read from an outside source (Grafana, Débordement...). */
export interface Kpi {
  key: string;
  label: string;
  hint?: string;
  /** Where the value comes from, for the caption under it. */
  source?: string;
  /** Decimals shown in the percentage (0 → "48 %", 1 → "25,0 %"). */
  decimals?: number;
  value: number | null;
  level: Level | null;
  capturedAt: string | null;
  /** Typed by an admin instead of read from the source ("by" is hidden on the public page). */
  manual?: { by: string | null; at: string } | null;
}

export interface TeamTotals {
  id: number;
  name: string;
  agents: number;
  totals: Values;
}

export interface Correction {
  values: Record<string, number>;
  computed: Values;
  updatedBy: string;
  updatedAt: string;
}

/** The activity as the point prod views describe it. */
export interface ActivityRef {
  slug: string;
  name: string;
  publicEnabled?: boolean;
  testMode?: boolean;
}

export interface PointProd {
  activity: ActivityRef;
  date: string;
  mode: 'live' | 'published';
  available: boolean;
  columns: Column[];
  rows: Row[];
  corrections?: Record<number, Correction>;
  teams: TeamTotals[];
  totals: Values;
  kpis: Kpi[];
  meta: Meta;
}

export interface HistoryDay {
  date: string;
  status: PointProdStatus | null;
  totals: Values | null;
}

export interface ActivityOverview {
  slug: string;
  name: string;
  description: string | null;
  /** Key of the calculation the activity uses. */
  definition?: string;
  /** Extra data sources the calculation brings (e.g. "debordement"). */
  features?: string[];
  testMode?: boolean;
  agents: number;
  today: { date: string; available: boolean; columns: Column[]; totals: Values; kpis: Kpi[]; meta: Meta; top: Row[] };
  trend: HistoryDay[];
}

export interface Agent {
  id: number;
  matricule: string | null;
  fullName: string;
  email: string | null;
  salesforceName: string | null;
  agentEloquant?: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  deletedAt: string | null;
  team: { id: number; name: string };
  _count: { sales: number };
}

export interface RunSource { name: string; status: string; rows?: number; error?: string }

export interface Run {
  id: number;
  status: RunStatus;
  trigger: string;
  host: string | null;
  startedAt: string;
  finishedAt: string | null;
  salesReceived: number;
  salesInserted: number;
  leadsReceived: number;
  agentsCreated: number;
  message: string | null;
  details: { sources?: RunSource[] } | null;
  activity: { slug: string; name: string };
}

export interface EloquantAgent {
  id: number;
  fullName: string;
  matricule: string | null;
  agentEloquant: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  deletedAt: string | null;
  team: { id: number; name: string };
}

export interface EloquantMappings {
  agents: EloquantAgent[];
  sourceIdentifiers: string[];
}

export interface Sale {
  id: number;
  externalId: string;
  agentName: string;
  agentMatricule: string | null;
  phone: string | null;
  opportunityName: string;
  recordType: string | null;
  offer: string | null;
  provider: string | null;
  stage: string | null;
  saleDate: string;
  isCyber: boolean;
  /** The sale's type as the activity's calculation names it (Cybersécurité, CC, record type...). */
  kind: string;
  /** The agent the sale counts for (an admin may have changed it). */
  agent?: { id: number; fullName: string } | null;
  removedAt?: string | null;
  removedReason?: string | null;
  removedBy?: string | null;
  reassignedAt?: string | null;
  comments?: number;
}

export interface SaleComment {
  id: number;
  text: string;
  createdAt: string;
  user: { name: string };
}

export interface AuditEntry {
  id: number;
  at: string;
  user: { id: number | null; name: string; role: string };
  activity: { slug: string | null; name: string } | null;
  action: string;
  summary: string;
  target: string | null;
  date: string | null;
  method: string;
  path: string;
  outcome: 'ok' | 'error';
  status: number;
  details: Record<string, unknown> | null;
}

export interface AuditPage {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  activities: { slug: string; name: string }[];
  users: { id: number; name: string }[];
  entries: AuditEntry[];
}

export interface SalesPage {
  activity: { slug: string; name: string };
  date: string;
  page: number;
  pageSize: number;
  total: number;
  /** How many of the day's sales an admin took out of the figures. */
  removed?: number;
  totalPages: number;
  /** The reader may remove, reassign and comment on sales. */
  canManage?: boolean;
  /** Agents a sale can be given to (admins only). */
  agents?: { id: number; fullName: string; team: { name: string } }[];
  sales: Sale[];
  /** The day's sales without the filters (absent from an older API). */
  dayTotal?: number;
  /** The filters the API applied. */
  filters?: { q: string | null; agent: number | null; state: 'all' | 'active' | 'removed' };
  /** Agents with sales that day, for the agent filter. */
  dayAgents?: { id: number; fullName: string }[];
}

export interface User {
  id: number;
  matricule: string;
  name: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  active: boolean;
  lastLoginAt: string | null;
  teams: { team: { id: number; name: string; activity: { name: string } } }[];
}

export interface NotificationRecipient {
  id: number;
  email: string;
  /** null means all current and future activities; [] means none. */
  activitySlugs: string[] | null;
  onSuccess: boolean;
  onPartial: boolean;
  onFailure: boolean;
  onPointProd: boolean;
}

export interface Team {
  id: number;
  name: string;
  slug: string;
  activity: { slug: string; name: string };
}

export interface TeamWithAgents {
  id: number;
  name: string;
  /** New agents found by the robot arrive in this team; it cannot be deleted. */
  isDefault: boolean;
  leaders: { id: number; name: string }[];
  agents: { id: number; fullName: string; matricule: string | null; status: 'ACTIVE' | 'INACTIVE' }[];
}

export interface AccessOverview {
  activities: { id: number; slug: string; name: string; teams: { id: number; name: string }[] }[];
  users: {
    id: number;
    matricule: string;
    name: string;
    email: string;
    active: boolean;
    teamIds: number[];
    activities: ({ activityId: number } & Rights)[];
  }[];
}

export interface ManagedActivity {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  definition: string;
  features?: string[];
  active: boolean;
  publicEnabled: boolean;
  testMode?: boolean;
  teams: number;
  agents: number;
  responsables: number;
  /** 0 means the robot has never sent anything for it. */
  runs: number;
  publishing: Publishing;
}

export interface ManageActivities {
  definitions: { key: string; label: string }[];
  activities: ManagedActivity[];
}

export interface PublicPointProd {
  activity: ActivityRef;
  date: string;
  available: boolean;
  publishedAt: string | null;
  columns: Column[];
  rows: (Values & Pick<Row, 'agentId' | 'name' | 'teamId' | 'teamName'>)[];
  totals: Values;
  teams: TeamTotals[];
  kpis: Kpi[];
}

export interface Employee {
  matricule: string;
  fullName: string;
  workName: string | null;
  email: string | null;
  jobTitle: string | null;
  activity: string | null;
}

/** B2B: how a sale was classified with the agents' call log ("Historique Appels – Référence"). */
export type B2bChannel = 'transfer' | 'inbound' | 'unmatched';

export interface B2bSale {
  id: number;
  externalId: string;
  opportunityName: string;
  agentName: string;
  agent: { id: number; fullName: string; matricule: string | null } | null;
  accountId: string | null;
  phone: string | null;
  stage: string | null;
  offer: string | null;
  channel: B2bChannel;
  matchedBy: 'opportunity' | 'account' | 'phone' | null;
  call: { sourceId: string; date: string | null; expert: string | null; transferIn: boolean | null } | null;
}

export interface B2bSalesPage {
  activity: { slug: string; name: string };
  date: string;
  callLog: { available: boolean; rows: number; importedAt: string | null };
  totals: Record<string, number | null>;
  sales: B2bSale[];
}
