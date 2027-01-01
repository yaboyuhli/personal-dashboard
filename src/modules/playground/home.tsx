import { Component, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { useLive } from '../../shared/useLive.ts';
import type { LiveWidgetsResult } from '../../window/widget.ts';
import type { HomeRecipe, WidgetEntry } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';
import type { Recipe, Scalar } from './recipe.ts';
import { localDay, startState } from './values.ts';
import { RecipeView } from './view.tsx';

export class WidgetErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (this.state.failed) return <p role="alert" className="pg-error">{en.widgetError}</p>;
    return this.props.children;
  }
}

export function useToday(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(prev => (localDay(prev) === localDay(current) ? prev : current));
      const nextMidnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1).getTime();
      timer = window.setTimeout(schedule, Math.max(1000, nextMidnight - current.getTime() + 1000));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return now;
}

// Per-widget serialized save queue across unmounts so returning to Home never brings back older kept state.
const saveChains = new Map<string, Promise<void>>();
const pendingKept = new Map<string, Record<string, Scalar>>();

function enqueueKeepState(
  token: string,
  id: string,
  state: Record<string, Scalar>,
  onDone?: (ok: boolean, saved: Record<string, Scalar>) => void,
) {
  const key = `${token}:${id}`;
  pendingKept.set(key, state);
  const previous = saveChains.get(key) ?? Promise.resolve();
  const next = previous.then(async () => {
    const result = await window.dashboard.call(token, 'playground.keep_state', { id, state });
    if (pendingKept.get(key) === state) pendingKept.delete(key);
    onDone?.(result.ok, state);
  });
  saveChains.set(key, next);
  return next;
}

function keptValues(recipe: Recipe, state: Record<string, Scalar>): Record<string, Scalar> {
  const kept: Record<string, Scalar> = {};
  for (const item of recipe.state) {
    if (item.keep && item.id in state) kept[item.id] = state[item.id];
  }
  return kept;
}

function PlaygroundHomeWidget({ token, item }: { token: string; item: HomeRecipe }) {
  const key = `${token}:${item.id}`;
  const { data: entries, error: loadError } = useLive<WidgetEntry[]>(token, manifest.id, 'playground.entries', { id: item.id });
  const [state, setState] = useState<Record<string, Scalar>>(() =>
    startState(item.recipe, pendingKept.get(key) ?? item.state));
  const now = useToday();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const initialKept = keptValues(item.recipe, startState(item.recipe, pendingKept.get(key) ?? item.state));
  const latestKeptRef = useRef<Record<string, Scalar>>(initialKept);
  const savedKeptTextRef = useRef(JSON.stringify(initialKept));
  const userChangedRef = useRef(new Set<string>());
  const dirtyRef = useRef(false);
  const timerRef = useRef<number>(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Merge fresh kept values from playground.home for fields the user has not changed since.
  useEffect(() => {
    if (pendingKept.has(key)) return;
    const fresh = startState(item.recipe, item.state);
    setState(current => {
      const next = { ...startState(item.recipe, current) };
      for (const def of item.recipe.state) {
        if (def.keep && !userChangedRef.current.has(def.id)) {
          next[def.id] = fresh[def.id];
        }
      }
      return next;
    });
    const kept = keptValues(item.recipe, fresh);
    if (userChangedRef.current.size === 0) {
      latestKeptRef.current = kept;
      savedKeptTextRef.current = JSON.stringify(kept);
    }
  }, [item.recipe, item.state, key]);

  const flush = useCallback(() => {
    if (!dirtyRef.current) return;
    const toSave = latestKeptRef.current;
    const text = JSON.stringify(toSave);
    if (text === savedKeptTextRef.current) {
      dirtyRef.current = false;
      return;
    }
    dirtyRef.current = false;
    void enqueueKeepState(token, item.id, toSave, (ok, saved) => {
      if (!mountedRef.current) return;
      if (ok) {
        savedKeptTextRef.current = JSON.stringify(saved);
        for (const [field, val] of Object.entries(saved)) {
          if (latestKeptRef.current[field] === val) userChangedRef.current.delete(field);
        }
      } else {
        setError(en.saveFailed);
      }
    });
  }, [token, item.id]);

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    flush();
  }, [flush]);

  const handleState = useCallback((next: Record<string, Scalar>) => {
    setState(next);
    const kept = keptValues(item.recipe, next);
    let changed = false;
    for (const def of item.recipe.state) {
      if (def.keep && kept[def.id] !== latestKeptRef.current[def.id]) {
        userChangedRef.current.add(def.id);
        changed = true;
      }
    }
    if (changed) {
      latestKeptRef.current = kept;
      dirtyRef.current = true;
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(flush, 400);
    }
  }, [item.recipe, flush]);

  const runMutation = useCallback(async (operation: string, input: unknown) => {
    setBusy(true);
    setError('');
    const result = await window.dashboard.call(token, operation, input);
    setBusy(false);
    if (!result.ok) {
      setError(en.saveFailed);
      return false;
    }
    return true;
  }, [token]);

  const handleAdd = useCallback((collection: string, values: Record<string, Scalar>) =>
    runMutation('playground.add_entry', { id: item.id, collection, values }), [item.id, runMutation]);

  const handleEdit = useCallback((entryId: string, values: Record<string, Scalar>) =>
    runMutation('playground.edit_entry', { id: item.id, entry: entryId, values }), [item.id, runMutation]);

  const handleRemove = useCallback((entryId: string) =>
    runMutation('playground.remove_entry', { id: item.id, entry: entryId }), [item.id, runMutation]);

  return (
    <WidgetErrorBoundary key={item.id}>
      <div className="pg-home-widget">
        {(loadError || error) && <p role="alert" className="pg-error">{error || en.loadFailed}</p>}
        <RecipeView
          recipe={item.recipe}
          entries={entries ?? []}
          state={state}
          now={now}
          busy={busy}
          onState={handleState}
          onAdd={handleAdd}
          onEdit={handleEdit}
          onRemove={handleRemove}
        />
      </div>
    </WidgetErrorBoundary>
  );
}

export function usePlaygroundWidgets(token: string): LiveWidgetsResult {
  const { data, error } = useLive<HomeRecipe[]>(token, manifest.id, 'playground.home');
  const itemsRef = useRef(new Map<string, HomeRecipe>());
  const componentsRef = useRef(new Map<string, ComponentType<{ token: string }>>());

  const widgets = useMemo(() => {
    const items = data ?? [];
    const nextItems = new Map<string, HomeRecipe>();
    for (const item of items) nextItems.set(item.id, item);
    itemsRef.current = nextItems;

    return items.map(item => {
      let Widget = componentsRef.current.get(item.id);
      if (!Widget) {
        const widgetId = item.id;
        Widget = function PlaygroundWidget({ token: widgetToken }: { token: string }) {
          const current = itemsRef.current.get(widgetId);
          if (!current) return null;
          return <PlaygroundHomeWidget token={widgetToken} item={current} />;
        };
        componentsRef.current.set(item.id, Widget);
      }
      return {
        id: `playground.${item.id}`,
        title: item.recipe.title,
        icon: item.recipe.icon,
        size: item.recipe.size,
        Widget,
      };
    });
  }, [data]);

  const status = data !== undefined ? 'ready' : error ? 'error' : 'loading';
  return { widgets, status };
}
