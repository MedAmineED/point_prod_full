'use client';

import { useEffect, useId, useRef } from 'react';
import { Icon } from './Icon';

interface Props {
  title: React.ReactNode;
  /** One sentence under the title. */
  description?: React.ReactNode;
  children?: React.ReactNode;
  /** Buttons, right aligned. */
  actions?: React.ReactNode;
  onClose: () => void;
  /** Escape and the scrim do nothing while a request is in flight. */
  locked?: boolean;
  role?: 'dialog' | 'alertdialog';
  /** Submitting the dialog as a form: the actions hold the submit button. */
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void;
  size?: 'm' | 'l';
  labelledBy?: string;
}

// The one modal of the app: centred card, scrim, focus kept inside, Escape to close.
export function Dialog({ title, description, children, actions, onClose, locked, role = 'dialog', onSubmit, size = 'm', labelledBy }: Props) {
  const generated = useId();
  const titleId = labelledBy ?? `dialog-title-${generated}`;
  const card = useRef<HTMLElement>(null) as React.RefObject<HTMLFormElement & HTMLDivElement>;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () => Array.from(card.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])') ?? []);
    if (!card.current?.contains(document.activeElement)) (card.current?.querySelector<HTMLElement>('[autofocus]') ?? focusable()[0])?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!locked) onClose();
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return event.preventDefault();
      const first = items[0];
      const last = items[items.length - 1];
      const inside = card.current?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !inside)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !inside)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (previous?.isConnected) previous.focus();
    };
  }, [locked, onClose]);

  const content = (
    <>
      <div className="dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} disabled={locked} aria-label="Fermer"><Icon name="close" /></button>
      </div>
      {children && <div className="dialog-body">{children}</div>}
      {actions && <div className="dialog-actions">{actions}</div>}
    </>
  );
  return (
    <div className="dialog" role={role} aria-modal="true" aria-labelledby={titleId}>
      <div className="scrim" onClick={() => { if (!locked) onClose(); }} />
      {onSubmit
        ? <form ref={card} className="dialog-card" data-size={size} onSubmit={onSubmit}>{content}</form>
        : <div ref={card} className="dialog-card" data-size={size}>{content}</div>}
    </div>
  );
}
