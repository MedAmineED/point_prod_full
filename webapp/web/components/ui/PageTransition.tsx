'use client';

import { AnimatePresence, MotionConfig, motion, useIsPresent } from 'motion/react';
import { LayoutRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext, PathParamsContext, SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { usePathname } from 'next/navigation';
import { Suspense, useContext, useRef } from 'react';
import { Loader } from './Loader';

// While a page is on screen it follows the router live (query changes such as ?tab= or ?date=
// must reach it). Only once it starts leaving does it keep the router state it last had, so it
// does not re-render with the next route's values (an empty `slug`) during the exit animation.
function FrozenRouter({ children }: { children: React.ReactNode }) {
  const present = useIsPresent();
  const live = {
    layout: useContext(LayoutRouterContext),
    pathname: useContext(PathnameContext),
    params: useContext(PathParamsContext),
    search: useContext(SearchParamsContext),
  };
  const last = useRef(live);
  if (present) last.current = live;
  const state = last.current;
  return (
    <LayoutRouterContext.Provider value={state.layout}>
      <PathnameContext.Provider value={state.pathname}>
        <PathParamsContext.Provider value={state.params}>
          <SearchParamsContext.Provider value={state.search}>{children}</SearchParamsContext.Provider>
        </PathParamsContext.Provider>
      </PathnameContext.Provider>
    </LayoutRouterContext.Provider>
  );
}

const EASE = [0.2, 0.7, 0.2, 1] as const;

// One orchestrated move between pages: the old content fades, the new one rises into place.
// Reduced motion keeps the swap instant (MotionConfig reads the OS setting).
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={pathname}
          className="route-content"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE } }}
          exit={{ opacity: 0, y: -6, transition: { duration: 0.12, ease: 'easeIn' } }}
        >
          {/* A page still loading its code or data shows the ring here, inside the shell. */}
          <Suspense fallback={<Loader page size={48} label="Chargement de la page…" />}>
            <FrozenRouter>{children}</FrozenRouter>
          </Suspense>
        </motion.div>
      </AnimatePresence>
    </MotionConfig>
  );
}
