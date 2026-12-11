import { Icon, type IconName } from './Icon';

interface Props {
  title: React.ReactNode;
  /** What to do next, in one sentence. */
  children?: React.ReactNode;
  icon?: IconName;
  /** A retry or a link out of the empty screen. */
  action?: React.ReactNode;
  tone?: 'neutral' | 'error';
  /** Standalone on the page (adds the panel frame) instead of inside one. */
  framed?: boolean;
  compact?: boolean;
}

// Empty and error screens say what happened and what to do, in the same frame everywhere.
export function EmptyState({ title, children, icon, action, tone = 'neutral', framed, compact }: Props) {
  return (
    <div className={`empty${framed ? ' panel' : ''}`} data-tone={tone} data-compact={compact || undefined} role={tone === 'error' ? 'alert' : undefined}>
      {icon && <span className="empty-icon"><Icon name={icon} size={22} /></span>}
      <strong>{title}</strong>
      {children && <span>{children}</span>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}
