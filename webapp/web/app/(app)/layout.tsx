import { Suspense } from 'react';
import { ActivityProvider } from '@/lib/activity-context';
import { Shell } from '@/components/Shell';
import { Loader } from '@/components/ui';
import { SessionProvider } from '@/lib/session';
import './theme.css';

// Only the first render of the whole app waits here (the shell reads the URL). Page loads after
// that are caught inside the shell (see PageTransition), so the sidebar never disappears.
function AppLoading() {
  return (
    <div className="app-loading">
      <Loader page size={56} label="Ouverture de Point Prod…" />
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <Suspense fallback={<AppLoading />}>
        <ActivityProvider><Shell>{children}</Shell></ActivityProvider>
      </Suspense>
    </SessionProvider>
  );
}
