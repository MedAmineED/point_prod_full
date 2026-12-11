import { RUN_LABEL } from '@/lib/format';
import type { Meta, RunStatus } from '@/lib/types';

const RUN_TONE: Record<RunStatus, string> = { RUNNING: 'tag-info tag-live', SUCCESS: 'tag-ok', PARTIAL: 'tag-warn', FAILED: 'tag-bad' };

export function PublicationTag({ meta }: { meta: Meta }) {
  if (meta.status === 'PUBLISHED' && meta.changedSincePublish) return <span className="tag tag-warn">Modifié depuis la publication</span>;
  if (meta.status === 'PUBLISHED') return <span className="tag tag-ok">Publié</span>;
  return <span className="tag">Brouillon</span>;
}

export function RunTag({ status }: { status: RunStatus }) {
  return <span className={`tag ${RUN_TONE[status]}`}>{RUN_LABEL[status]}</span>;
}
