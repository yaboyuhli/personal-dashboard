import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { useLive } from '../../shared/useLive.ts';
import type { LiveWidgetsResult } from '../../window/widget.ts';
import { reuseSourceResult, selectSourceSnapshot, type SourceResult, type SourceSnapshot } from '../../shared/sources.ts';
import type { HomeRecipe, WidgetEntry } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';
import { fillSources, type Part, type Recipe, type Scalar } from './recipe.ts';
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

export function sourceNames(recipe?: Recipe) {
  return recipe?.data.flatMap(item => 'source' in item ? [item.source] : []) ?? [];
}

export function useSources(token: string, names: string[], now: Date) {
  const key = [...new Set(names)].sort().join(',');
  const day = localDay(now);
  const [snapshot, setSnapshot] = useState<{ token: string; key: string; results: Map<string, SourceResult | null> }>();
  useEffect(() => {
    if (!key) return;
    const ids = key.split(',');
    let active = true;
    const versions = new Map<string, number>();
    const refresh = async (id: string) => {
      const version = (versions.get(id) ?? 0) + 1;
      versions.set(id, version);
      const result = await window.dashboard.sources(token, [id]);
      if (!active || versions.get(id) !== version) return;
      setSnapshot(previous => {
        const current = previous?.token === token && previous.key === key ? previous : undefined;
        const before = current?.results.get(id);
        const next = reuseSourceResult(before, result.ok ? result.value[0] : null);
        if (current && before === next) return current;
        const results = new Map(current?.results);
        results.set(id, next);
        return { token, key, results };
      });
    };
    const unsubscribe = window.dashboard.onDataChanged(id => {
      if (ids.includes(id)) void refresh(id);
    });
    ids.forEach(id => void refresh(id));
    return () => { active = false; unsubscribe(); };
  }, [token, key, day]);
  return snapshot?.token === token && snapshot.key === key ? snapshot.results : undefined;
}

function hasListEmptyText(part: Part): boolean {
  if (part.part === 'list') return !!part.empty;
  return (part.part === 'row' || part.part === 'column') && part.parts.some(hasListEmptyText);
}

export function useSourceDisplay(recipe: Recipe | undefined, rows: SourceSnapshot | undefined) {
  return useMemo(() => {
    const names = sourceNames(recipe);
    const info = [...new Set(names)].flatMap(id => rows?.get(id) ?? []);
    const entries = recipe?.data.flatMap(item => 'source' in item
      ? (rows?.get(item.source)?.rows ?? []).map(({ id, values }, index) => ({
          id: `${item.id}:${id}`, collection: item.id, values, created_at: new Date(-index * 1000).toISOString(),
        }))
      : []) ?? [];
    return {
      recipe: recipe && fillSources(recipe, info), entries, info,
      loading: names.some(id => !rows?.has(id)),
      empty: !!recipe && names.length > 0 && !hasListEmptyText(recipe.view) &&
        names.every(id => rows?.get(id)?.rows?.length === 0),
      failed: [...new Set(names)].filter(id => rows?.has(id) && !rows.get(id)?.rows).map(id => ({
        id, name: rows?.get(id)?.name,
      })),
    };
  }, [recipe, rows]);
}

// Per-widget serialized save queue across unmounts so saves and timer completions never drop or reorder.
const saveChains = new Map<string, Promise<void>>();
const pendingKept = new Map<string, Record<string, Scalar>>();

function enqueueWork<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = saveChains.get(key) ?? Promise.resolve();
  const next = previous.then(work, work);
  saveChains.set(key, next.then(() => {}, () => {}));
  return next;
}

function enqueueKeepState(
  token: string,
  id: string,
  state: Record<string, Scalar>,
  onDone?: (ok: boolean, saved: Record<string, Scalar>) => void,
) {
  const key = `${token}:${id}`;
  pendingKept.set(key, state);
  return enqueueWork(key, async () => {
    const result = await window.dashboard.call(token, 'playground.keep_state', { id, state });
    if (pendingKept.get(key) === state) pendingKept.delete(key);
    onDone?.(result.ok, state);
  });
}

function keptValues(recipe: Recipe, state: Record<string, Scalar>): Record<string, Scalar> {
  const kept: Record<string, Scalar> = {};
  for (const item of recipe.state) {
    if (item.keep && item.id in state) kept[item.id] = state[item.id];
  }
  return kept;
}

const PlaygroundHomeWidget = memo(function PlaygroundHomeWidget({ token, item, rows }: { token: string; item: HomeRecipe; rows: SourceSnapshot | undefined }) {
  const display = useSourceDisplay(item.recipe, rows);
  const key = `${token}:${item.id}`;
  const { data: entries, error: loadError } = useLive<WidgetEntry[]>(token, manifest.id, 'playground.entries', { id: item.id });
  const [state, setState] = useState<Record<string, Scalar>>(() =>
    startState(item.recipe, pendingKept.get(key) ?? item.state));
  const now = useToday();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const initialKept = keptValues(item.recipe, startState(item.recipe, pendingKept.get(key) ?? item.state));
  const latestKeptRef = useRef<Record<string, Scalar>>(initialKept);
  const queuedKeptTextRef = useRef(JSON.stringify(initialKept));
  const prevRecipeTextRef = useRef(JSON.stringify(item.recipe));
  const userChangedRef = useRef(new Set<string>());
  const dirtyRef = useRef(false);
  const timerRef = useRef<number>(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Only reset non-kept state on a new recipe; on a refresh, only update untouched kept fields.
  useEffect(() => {
    const recipeText = JSON.stringify(item.recipe);
    const recipeChanged = recipeText !== prevRecipeTextRef.current;
    prevRecipeTextRef.current = recipeText;

    if (pendingKept.has(key) && !recipeChanged) return;
    const fresh = startState(item.recipe, pendingKept.get(key) ?? item.state);
    setState(current => {
      if (recipeChanged) {
        const next = { ...fresh };
        for (const def of item.recipe.state) {
          if (def.keep && userChangedRef.current.has(def.id) && def.id in current) {
            next[def.id] = current[def.id];
          }
        }
        return next;
      }
      let changed = false;
      const next = { ...current };
      for (const def of item.recipe.state) {
        if (def.keep && !userChangedRef.current.has(def.id) && next[def.id] !== fresh[def.id]) {
          next[def.id] = fresh[def.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
    if (!pendingKept.has(key) && userChangedRef.current.size === 0) {
      const kept = keptValues(item.recipe, fresh);
      latestKeptRef.current = kept;
      queuedKeptTextRef.current = JSON.stringify(kept);
    }
  }, [item.recipe, item.state, key]);

  const flush = useCallback(() => {
    if (!dirtyRef.current) return;
    const toSave = latestKeptRef.current;
    const text = JSON.stringify(toSave);
    if (text === queuedKeptTextRef.current) {
      dirtyRef.current = false;
      return;
    }
    dirtyRef.current = false;
    queuedKeptTextRef.current = text;
    void enqueueKeepState(token, item.id, toSave, (ok, saved) => {
      if (!mountedRef.current) return;
      if (ok) {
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
    if (mountedRef.current) {
      setBusy(true);
      setError('');
    }
    const result = await enqueueWork(key, () => window.dashboard.call(token, operation, input));
    if (mountedRef.current) {
      setBusy(false);
      if (!result.ok) setError(en.saveFailed);
    }
    return result.ok;
  }, [token, key]);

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
        {display.loading ? <p role="status">{en.loading}</p> : <>
          {display.empty && <p className="pg-note">{en.widgetDataEmpty}</p>}
          {display.failed.map(({ id, name }) => <p role="status" key={id}>{name ? en.widgetReadFailed.replace('{name}', () => name) : en.widgetDataUnavailable}</p>)}
          <RecipeView
            recipe={display.recipe!}
            entries={[...(entries ?? []), ...display.entries]}
            state={state}
            now={now}
            busy={busy}
            onState={handleState}
            onAdd={handleAdd}
            onEdit={handleEdit}
            onRemove={handleRemove}
          />
        </>}
      </div>
    </WidgetErrorBoundary>
  );
});

export function usePlaygroundWidgets(token: string): LiveWidgetsResult {
  const { data, error, reload } = useLive<HomeRecipe[]>(token, manifest.id, 'playground.home');
  const now = useToday();
  const rows = useSources(token, (data ?? []).flatMap(item => sourceNames(item.recipe)), now);
  const currentToken = useRef(token);
  const selections = useRef(new Map<string, SourceSnapshot>());
  const itemsRef = useRef(new Map<string, HomeRecipe>());
  const componentsRef = useRef(new Map<string, ComponentType<{ token: string }>>());

  const widgets = useMemo(() => {
    const items = data ?? [];
    const nextItems = new Map<string, HomeRecipe>();
    for (const item of items) nextItems.set(item.id, item);
    itemsRef.current = nextItems;
    const previous = currentToken.current === token ? selections.current : undefined;
    currentToken.current = token;
    const next = new Map<string, SourceSnapshot>();
    for (const item of items) {
      const selected = selectSourceSnapshot(sourceNames(item.recipe), rows, previous?.get(item.id));
      if (selected) next.set(item.id, selected);
    }
    selections.current = next;

    return items.map(item => {
      let Widget = componentsRef.current.get(item.id);
      if (!Widget) {
        const widgetId = item.id;
        Widget = function PlaygroundWidget({ token: widgetToken }: { token: string }) {
          const current = itemsRef.current.get(widgetId);
          if (!current || widgetToken !== currentToken.current) return null;
          return <PlaygroundHomeWidget token={widgetToken} item={current} rows={selections.current.get(widgetId)} />;
        };
        componentsRef.current.set(item.id, Widget);
      }
      return {
        id: `playground.${item.id}`,
        title: item.recipe.title,
        icon: item.recipe.icon,
        size: item.recipe.size,
        ...(item.recipe.frame === 'none' ? { card: false as const, titleDefault: false as const } : {}),
        Widget,
      };
    });
  }, [data, rows, token]);

  const status = data !== undefined ? 'ready' : error ? 'error' : 'loading';
  return { widgets, status, retry: reload };
}
