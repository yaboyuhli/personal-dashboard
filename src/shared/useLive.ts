import { useLayoutEffect, useState } from 'react';
import type { ErrorCode } from './bridge.ts';

type Snapshot<T> = { token: string; data?: T; error: ErrorCode | null };

// Keep input and the equality function stable between renders.
export function useLive<T>(
  token: string, moduleId: string, operation: string, input: unknown,
  equal: (previous: T, next: T) => boolean,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>();

  useLayoutEffect(() => {
    let latest = 0;
    let closed = false;

    async function load() {
      const request = ++latest;
      const result = await window.dashboard.call(token, operation, input);
      if (closed || request !== latest) return;

      setSnapshot(previous => {
        const current = previous?.token === token ? previous : undefined;
        if (!result.ok) {
          return current?.error === result.code ? current : { token, data: current?.data, error: result.code };
        }
        const next = result.value as T;
        if (current?.data !== undefined && equal(current.data, next)) {
          return current.error === null ? current : { ...current, error: null };
        }
        return { token, data: next, error: null };
      });
    }

    const unsubscribe = window.dashboard.onDataChanged(id => {
      if (id === moduleId) void load();
    });
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void load();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    void load();
    return () => {
      closed = true;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [token, moduleId, operation, input, equal]);

  return snapshot?.token === token ? snapshot : { data: undefined, error: null };
}
