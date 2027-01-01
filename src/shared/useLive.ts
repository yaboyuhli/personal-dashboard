import { useLayoutEffect, useState } from 'react';
import type { ErrorCode } from './bridge.ts';

type Snapshot<T> = { token: string; data?: T; error: ErrorCode | null };

// The last view of each list, so returning to a page shows it at once. Holds one profile session only.
let remembered = { token: '', lists: new Map<string, unknown>() };

function recall(token: string, operation: string) {
  return remembered.token === token ? remembered.lists.get(operation) : undefined;
}

function remember(token: string, operation: string, data: unknown) {
  if (remembered.token !== token) remembered = { token, lists: new Map() };
  remembered.lists.set(operation, data);
}

// Operations return plain JSON with a fixed field order, so equal text means equal data.
const equal = (previous: unknown, next: unknown) => JSON.stringify(previous) === JSON.stringify(next);

export function useLive<T>(token: string, moduleId: string, operation: string) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(() =>
    ({ token, data: recall(token, operation) as T | undefined, error: null }));

  useLayoutEffect(() => {
    let latest = 0;
    let closed = false;

    async function load() {
      const request = ++latest;
      const result = await window.dashboard.call(token, operation, null);
      if (closed || request !== latest) return;
      if (result.ok) remember(token, operation, result.value);

      setSnapshot(previous => {
        const current = previous.token === token ? previous : undefined;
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
  }, [token, moduleId, operation]);

  return snapshot.token === token ? snapshot : { data: undefined, error: null };
}
