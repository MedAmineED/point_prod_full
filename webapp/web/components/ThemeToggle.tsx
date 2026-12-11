'use client';

import { useEffect, useState } from 'react';
import { THEME_KEY } from '@/lib/theme';
import { Icon } from './ui/Icon';

// Light is the default; dark is an opt-in remembered per browser.
export function ThemeToggle({ labelled }: { labelled?: boolean }) {
  const [dark, setDark] = useState(false);

  useEffect(() => setDark(document.documentElement.dataset.theme === 'dark'), []);

  function toggle() {
    const next = !dark;
    setDark(next);
    if (next) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem(THEME_KEY, next ? 'dark' : 'light');
    } catch {}
  }

  const label = dark ? 'Passer en mode clair' : 'Passer en mode sombre';
  return (
    <button type="button" className={labelled ? 'btn btn-quiet' : 'icon-btn'} onClick={toggle} title={label} aria-label={label} aria-pressed={dark}>
      <Icon name={dark ? 'sun' : 'moon'} />
      {labelled && <span>{dark ? 'Mode clair' : 'Mode sombre'}</span>}
    </button>
  );
}
