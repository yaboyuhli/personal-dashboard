import { useLayoutEffect, useState } from 'react';
import type { ErrorCode } from './bridge.ts';

type Snapshot<T> = { token: string; key: string; data?: T; error: ErrorCode | null };

// The last view of each list, so returning to a page shows it at once. Holds one profile session only.
let remembered = { token: '', lists: new Map<string, unknown>() };

function recall(token: string, key: string) {
  return remembered.token === token ? remembered.lists.get(key) : undefined;
}

function remember(token: string, key: string, data: unknown) {
  if (remembered.token !== token) remembered = { token, lists: new Map() };
  remembered.lists.set(key, data);
}

// Operations return plain JSON with a fixed field order, so equal text means equal data.
const equal = (previous: unknown, next: unknown) => JSON.stringify(previous) === JSON.stringify(next);

export function useLive<T>(token: string, moduleId: string, operation: string, input: unknown = null) {
  const inputKey = JSON.stringify(input) ?? 'null';
  const key = `${operation}:${inputKey}`;
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(() =>
    ({ token, key, data: recall(token, key) as T | undefined, error: null }));

  useLayoutEffect(() => {
    let latest = 0;
    let closed = false;
    const payload = JSON.parse(inputKey) as unknown;

    async function load() {
      const request = ++latest;
      const result = await window.dashboard.call(token, operation, payload);
      if (closed || request !== latest) return;
      if (result.ok) remember(token, key, result.value);

      setSnapshot(previous => {
        const current = previous.token === token && previous.key === key ? previous : undefined;
        if (!result.ok) {
          return current?.error === result.code ? current : { token, key, data: current?.data, error: result.code };
        }
        const next = result.value as T;
        if (current?.data !== undefined && equal(current.data, next)) {
          return current.error === null ? current : { ...current, error: null };
        }
        return { token, key, data: next, error: null };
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
  }, [token, moduleId, operation, inputKey, key, attempt]);

  const reload = () => setAttempt(n => n + 1);
  if (snapshot.token === token && snapshot.key === key) return { ...snapshot, reload };
  return { data: recall(token, key) as T | undefined, error: null, reload };
}
