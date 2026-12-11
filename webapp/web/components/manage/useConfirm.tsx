'use client';

import { useState } from 'react';
import { Dialog } from '../ui/Dialog';

interface Options {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
}

// Promise-based confirmation in the app's own dialog: `if (await confirm({...})) ...`, then render `dialog`.
export function useConfirm() {
  const [pending, setPending] = useState<(Options & { resolve: (ok: boolean) => void }) | null>(null);

  const confirm = (options: Options) => new Promise<boolean>((resolve) => setPending({ ...options, resolve }));
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  const dialog = pending && (
    <Dialog role="alertdialog" title={pending.title} description={pending.body} onClose={() => close(false)}
      actions={<>
        <button type="button" className="btn btn-quiet" onClick={() => close(false)}>Annuler</button>
        <button type="button" className={`btn btn-primary${pending.danger ? ' btn-danger' : ''}`} autoFocus onClick={() => close(true)}>{pending.action}</button>
      </>}
    />
  );

  return { confirm, dialog };
}
