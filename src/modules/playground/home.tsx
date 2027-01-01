import { Component, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { useLive } from '../../shared/useLive.ts';
import type { LiveWidget } from '../../window/widget.ts';
import type { HomeRecipe, WidgetEntry } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';
import type { Recipe, Scalar } from './recipe.ts';
import { startState } from './values.ts';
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

function keptValues(recipe: Recipe, state: Record<string, Scalar>): Record<string, Scalar> {
  const kept: Record<string, Scalar> = {};
  for (const item of recipe.state) {
    if (item.keep && item.id in state) kept[item.id] = state[item.id];
  }
  return kept;
}

function PlaygroundHomeWidget({ token, item }: { token: string; item: HomeRecipe }) {
  const { data: entries, error: loadError } = useLive<WidgetEntry[]>(token, manifest.id, 'playground.entries', { id: item.id });
  const [state, setState] = useState<Record<string, Scalar>>(() => startState(item.recipe, item.state));
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const initialKept = keptValues(item.recipe, startState(item.recipe, item.state));
  const latestKeptRef = useRef<Record<string, Scalar>>(initialKept);
  const savedKeptTextRef = useRef(JSON.stringify(initialKept));
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<number>(0);

  useEffect(() => {
    setState(current => startState(item.recipe, current));
  }, [item.recipe]);

  useEffect(() => {
    function update() {
      if (document.visibilityState === 'visible') setNow(new Date());
    }
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  const flush = useCallback(async () => {
    if (!dirtyRef.current || savingRef.current) return;
    const toSave = latestKeptRef.current;
    const text = JSON.stringify(toSave);
    if (text === savedKeptTextRef.current) {
      dirtyRef.current = false;
      return;
    }
    savingRef.current = true;
    dirtyRef.current = false;
    const result = await window.dashboard.call(token, 'playground.keep_state', { id: item.id, state: toSave });
    savingRef.current = false;
    if (result.ok) savedKeptTextRef.current = text;
    else setError(en.saveFailed);
    if (dirtyRef.current) void flush();
  }, [token, item.id]);

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    if (dirtyRef.current) void flush();
  }, [flush]);

  const handleState = useCallback((next: Record<string, Scalar>) => {
    setState(next);
    const kept = keptValues(item.recipe, next);
    const text = JSON.stringify(kept);
    if (text !== JSON.stringify(latestKeptRef.current)) {
      latestKeptRef.current = kept;
      dirtyRef.current = true;
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => void flush(), 400);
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

export function usePlaygroundWidgets(token: string): readonly LiveWidget[] {
  const { data } = useLive<HomeRecipe[]>(token, manifest.id, 'playground.home');
  const itemsRef = useRef(new Map<string, HomeRecipe>());
  const componentsRef = useRef(new Map<string, ComponentType<{ token: string }>>());

  return useMemo(() => {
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
}
