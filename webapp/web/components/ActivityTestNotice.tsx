'use client';

import { useEffect, useRef, useState } from 'react';

interface Props {
  /** The activity shown; nothing is rendered unless it is in test mode. */
  activity: { slug: string; name: string; testMode?: boolean } | null | undefined;
}

// Activities flagged "test mode" by an admin warn once per visit that their figures are not reliable.
// The warning comes back after leaving the activity (or reloading) and never shows for the others.
export function ActivityTestNotice({ activity }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const active = Boolean(activity?.testMode) && dismissedFor !== activity?.slug;

  useEffect(() => {
    if (activity?.testMode === false || !activity) setDismissedFor(null);
  }, [activity?.slug, activity?.testMode]);

  useEffect(() => {
    if (!active) return;
    const modal = dialog.current;
    if (!modal) return;
    const previousFocus = document.activeElement;
    modal.showModal();
    return () => {
      if (modal.open) modal.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [active]);

  if (!active || !activity) return null;
  const dismiss = () => setDismissedFor(activity.slug);

  return (
    <dialog ref={dialog} className="dialog-card test-notice" aria-labelledby="test-notice-title" aria-describedby="test-notice-description" onCancel={dismiss}>
      <span className="tag tag-warn">Mode test</span>
      <h2 id="test-notice-title">{activity.name} est en mode test</h2>
      <p id="test-notice-description">Les données ne sont pas fiables, car cette activité est en mode test.</p>
      <div className="dialog-actions">
        <button type="button" className="btn btn-primary" autoFocus onClick={dismiss}>J’ai compris</button>
      </div>
    </dialog>
  );
}
