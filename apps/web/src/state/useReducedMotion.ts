import { useSyncExternalStore } from 'react';

const query = () => matchMedia('(prefers-reduced-motion: reduce)');
const subscribe = (changed: () => void) => {
  const q = query();
  q.addEventListener('change', changed);
  return () => q.removeEventListener('change', changed);
};

/** Whether the visitor asks for less motion, also when they change it while the page is open. */
export const useReducedMotion = (): boolean =>
  useSyncExternalStore(subscribe, () => query().matches);
