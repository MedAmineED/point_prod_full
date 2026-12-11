'use client';

import { useEffect, useId } from 'react';
import { Icon } from './Icon';

interface Props {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Filters and actions pinned under the title. */
  tools?: React.ReactNode;
  children: React.ReactNode;
  /** Pinned at the bottom (save / cancel). */
  footer?: React.ReactNode;
  onClose: () => void;
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void;
  width?: 'm' | 'l';
}

// A side panel for lists and forms that keep the page visible behind them.
export function Drawer({ title, description, tools, children, footer, onClose, onSubmit, width = 'm' }: Props) {
  const titleId = `drawer-title-${useId()}`;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const content = (
    <>
      <div className="drawer-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer"><Icon name="close" /></button>
      </div>
      {tools && <div className="drawer-tools">{tools}</div>}
      <div className={`drawer-body${onSubmit ? ' is-form' : ''}`}>{children}</div>
      {footer && <div className="drawer-foot">{footer}</div>}
    </>
  );
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} data-width={width}>
        {onSubmit ? <form className="drawer-inner" onSubmit={onSubmit}>{content}</form> : <div className="drawer-inner">{content}</div>}
      </aside>
    </>
  );
}
