'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';
import type { Me } from './types';
import { useHydrated } from './use-hydrated';

interface Session {
  me: Me | null;
  toast: (message: string, tone?: 'ok' | 'bad') => void;
}

const SessionContext = createContext<Session>({ me: null, toast: () => {} });

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'bad' } | null>(null);

  useEffect(() => {
    api<Me>('/auth/me').then(setMe).catch(() => {});
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 3200);
    return () => clearTimeout(timer);
  }, [message]);

  const toast = useCallback((text: string, tone: 'ok' | 'bad' = 'ok') => setMessage({ text, tone }), []);

  return (
    <SessionContext.Provider value={{ me, toast }}>
      {children}
      {message && (
        <div className="toast" role="status" data-tone={message.tone}>
          {message.text}
        </div>
      )}
    </SessionContext.Provider>
  );
}

/**
 * The session is only known in the browser. Pages inside a Suspense boundary can hydrate after
 * it has loaded, so until hydration is over every consumer sees the signed-out state the server
 * rendered; the real session shows right after, without a hydration mismatch.
 */
export function useSession(): Session {
  const session = useContext(SessionContext);
  const hydrated = useHydrated();
  return hydrated ? session : { ...session, me: null };
}
