import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const routeOf = (hash: string) => hash.replace(/^#\/?/, '').split('?')[0] || 'home';
export function readRoute(): string {
  return routeOf(location.hash);
}

export function href(route: string): string {
  return route === 'home' ? '#/' : '#/' + route;
}

/**
 * Keep the editor mounted while deciding whether to leave. Sidebar/palette actions have
 * already passed the guard. Plain links and browser history changes enter it here.
 */
export function useRoute(guard: (accept: () => void) => boolean): [string, (r: string) => void] {
  const [hash, setHash] = useState(location.hash);
  const position = useRef<number>(history.state?.openkeyPosition ?? 0);
  const commit = useCallback((next: string, index: number) => {
    position.current = index;
    setHash(next);
    window.scrollTo(0, 0);
  }, []);
  useLayoutEffect(() => {
    const mark = (index: number) =>
      history.replaceState({ ...history.state, openkeyPosition: index }, '');
    if (history.state?.openkeyPosition === undefined) mark(position.current);
    const changed = () => {
      const next = location.hash;
      if (next === hash) return;
      // A new plain hash link creates an unmarked history entry, unlike Back/Forward.
      const index: number = history.state?.openkeyPosition ?? position.current + 1;
      if (history.state?.openkeyPosition === undefined) mark(index);
      const delta = index - position.current;
      let deferred = false;
      const accepted = guard(() => {
        if (deferred && location.hash !== next) history.go(delta);
        commit(next, index);
      });
      if (!accepted) {
        // Undo the traversal without overwriting the destination. A later Back still works.
        deferred = true;
        history.go(-delta);
      }
    };
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  }, [commit, guard, hash]);
  const go = useCallback(
    (route: string) => {
      const next = href(route);
      if (next === location.hash) return;
      const index = position.current + 1;
      history.pushState({ openkeyPosition: index }, '', next);
      commit(next, index);
    },
    [commit],
  );
  return [routeOf(hash), go];
}
