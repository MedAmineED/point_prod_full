import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False during server rendering and hydration, true afterwards. Lets a component that depends on
 * client-only state (the session, storage) render exactly what the server rendered until React has
 * attached, instead of a hydration mismatch when that state arrives before a suspended subtree hydrates.
 */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
