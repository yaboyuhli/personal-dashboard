import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { homeColumns, homeRowRem } from '../../shared/home-layout.ts';
import { iconNames, type IconName } from '../../shared/icons.ts';
import { useLive } from '../../shared/useLive.ts';
import { usePointerGrid } from '../../window/alive.ts';
import { Icon } from '../../window/icons.tsx';
import { useUnsaved } from '../../window/unsaved.ts';
import { openDialogFromTrigger } from '../../window/useGlide.ts';
import type { WidgetEntry, WidgetSummary } from './contracts.ts';
import en from './en.ts';
import { examples } from './examples.ts';
import { usePlaygroundWidgets, useToday, sourceNames, useSources, useSourceDisplay, WidgetErrorBoundary } from './home.tsx';
import manifest from './manifest.ts';
import { sameEntryKey, type Recipe, type Scalar } from './recipe.ts';
import { sampleEntries, startState, type Entries } from './values.ts';
import { RecipeView } from './view.tsx';
import './playground.css';

export const useWidgets = usePlaygroundWidgets;

function statusLabel(item: WidgetSummary) {
  if (!item.added) return en.statusDraft;
  return item.changed ? en.statusChanged : en.statusOnHome;
}

function DeleteDialog({ token, widgetId, title, onConfirm, onCancel }: {
  token: string;
  widgetId: string;
  title: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [count, setCount] = useState(0);

  useLayoutEffect(() => {
    const el = dialog.current;
    openDialogFromTrigger(el);
    cancelButton.current?.focus();
    return () => el?.close();
  }, []);

  useEffect(() => {
    let live = true;
    void window.dashboard.call(token, 'playground.entries', { id: widgetId }).then(result => {
      if (!live) return;
      if (result.ok) {
        setCount((result.value as WidgetEntry[]).length);
        setStatus('ready');
      } else {
        setStatus('error');
      }
    });
    return () => { live = false; };
  }, [token, widgetId]);

  const waiting = status === 'loading';
  const body = waiting
    ? en.loadingEntries
    : status === 'error'
      ? `This will permanently delete "${title}" and any saved entries (the number of saved entries is unknown).`
      : `This will permanently delete "${title}" and ${count === 1 ? '1 saved entry' : `${count} saved entries`}.`;

  return (
    <dialog ref={dialog} aria-labelledby="pg-delete-heading" onCancel={event => {
      event.preventDefault();
      onCancel();
    }}>
      <h2 id="pg-delete-heading">{en.deleteHeading}</h2>
      <p>{body}</p>
      <div className="pg-actions">
        <button ref={cancelButton} type="button" onClick={onCancel}>{en.deleteCancel}</button>
        <button type="button" className="button-danger" disabled={waiting} onClick={onConfirm}>
          {en.deleteConfirm}
        </button>
      </div>
    </dialog>
  );
}

function ExampleCards({ creating, onPick }: { creating: boolean; onPick: (recipe: Recipe) => void }) {
  const gridRef = useRef<HTMLUListElement>(null);
  usePointerGrid(gridRef, '.pg-example-card');
  return (
    <ul ref={gridRef} className="plain-list pg-examples-grid">
      {examples.map(example => (
        <li key={example.title}>
          <button type="button" className="pg-example-card alive-card" disabled={creating} onClick={() => onPick(example)}>
            <Icon name={example.icon} />
            <span className="pg-list-title">{example.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function PlaygroundWorkspace({ token, summary, creating, onPickExample, onDirtyChange, onDeleted }: {
  token: string;
  summary: WidgetSummary;
  creating: boolean;
  onPickExample: (recipe: Recipe) => void;
  onDirtyChange: (dirty: boolean) => void;
  onDeleted: () => void;
}) {
  const { data: readData, error: readError } = useLive<{ id: string; recipe: Recipe }>(
    token, manifest.id, 'playground.read', { id: summary.id },
  );
  const { data: savedEntries } = useLive<WidgetEntry[]>(
    token, manifest.id, 'playground.entries', { id: summary.id },
  );
  const recipe = readData?.recipe;
  const recipeKey = recipe ? JSON.stringify(recipe) : '';

  const now = useToday();
  const rows = useSources(token, sourceNames(recipe), now);
  const display = useSourceDisplay(recipe, rows);
  const [mode, setMode] = useState<'sample' | 'saved'>('sample');
  const [localEntries, setLocalEntries] = useState<Entries>([]);
  const [localState, setLocalState] = useState<Record<string, Scalar>>({});
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState<IconName>('target');
  const [width, setWidth] = useState(4);
  const [height, setHeight] = useState(8);
  const [touched, setTouched] = useState<{ title: boolean; icon: boolean; width: boolean; height: boolean }>({
    title: false, icon: false, width: false, height: false,
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const prevRecipeKeyRef = useRef('');
  const touchedRef = useRef(touched);
  touchedRef.current = touched;

  const resetSample = useCallback((nextRecipe: Recipe) => {
    setLocalEntries(sampleEntries(nextRecipe, new Date()));
    setLocalState(startState(nextRecipe, {}));
  }, []);

  const formDirty = !!recipe && (
    (touched.title && title !== recipe.title) ||
    (touched.icon && icon !== recipe.icon) ||
    (!summary.added && ((touched.width && width !== recipe.size.w) || (touched.height && height !== recipe.size.h)))
  );

  useEffect(() => {
    if (!recipe) return;
    const isInitial = prevRecipeKeyRef.current === '';
    const changedExternally = !isInitial && prevRecipeKeyRef.current !== recipeKey;
    prevRecipeKeyRef.current = recipeKey;

    resetSample(recipe);
    const t = touchedRef.current;
    if (!t.title) setTitle(recipe.title);
    if (!t.icon) setIcon(recipe.icon);
    if (!t.width || summary.added) setWidth(recipe.size.w);
    if (!t.height || summary.added) setHeight(recipe.size.h);
    if (changedExternally && (t.title || t.icon || (!summary.added && (t.width || t.height)))) {
      setNotice(en.draftUpdated);
    }
  }, [recipeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!summary.added && mode === 'saved') setMode('sample');
  }, [summary.added, mode]);

  useUnsaved(formDirty);
  useEffect(() => {
    onDirtyChange(formDirty);
    return () => onDirtyChange(false);
  }, [formDirty, onDirtyChange]);

  const handleSampleAdd = useCallback(async (collection: string, values: Record<string, Scalar>) => {
    const entry: WidgetEntry = {
      id: crypto.randomUUID(),
      collection,
      values,
      created_at: new Date().toISOString(),
    };
    const target = recipe?.data.find(({ id }) => id === collection);
    setLocalEntries(current => {
      const match = target && !('source' in target) && current.find(item => item.collection === collection && sameEntryKey(target, item.values, values));
      return match
        ? current.map(item => item === match ? { ...item, values: { ...item.values, ...values } } : item)
        : [...current, entry];
    });
    return true;
  }, [recipe]);

  const handleSampleEdit = useCallback(async (entryId: string, values: Record<string, Scalar>) => {
    const edited = localEntries.find(item => item.id === entryId);
    const target = recipe?.data.find(({ id }) => id === edited?.collection);
    if (edited && target && !('source' in target) && localEntries.some(item => item !== edited && item.collection === edited.collection
      && sameEntryKey(target, item.values, { ...edited.values, ...values }))) return false; // The saved widget refuses this too.
    setLocalEntries(current => current.map(item =>
      item.id === entryId ? { ...item, values: { ...item.values, ...values } } : item));
    return true;
  }, [localEntries, recipe]);

  const handleSampleRemove = useCallback(async (entryId: string) => {
    setLocalEntries(current => current.filter(item => item.id !== entryId));
    return true;
  }, []);

  const readOnlyMutation = useCallback(async () => false, []);

  async function addToDashboard() {
    if (!recipe || busy || formDirty) return;
    setBusy(true);
    setError('');
    setNotice('');
    const result = await window.dashboard.call(token, 'playground.add_to_home', { id: summary.id, recipe });
    setBusy(false);
    if (!result.ok) {
      const latest = await window.dashboard.call(token, 'playground.read', { id: summary.id });
      if (latest.ok && JSON.stringify((latest.value as { recipe: Recipe }).recipe) !== recipeKey) {
        setNotice(en.draftChanged);
      } else {
        setError(en.saveFailed);
      }
    }
  }

  async function undoDraft() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const result = await window.dashboard.call(token, 'playground.undo', { id: summary.id });
    setBusy(false);
    if (!result.ok) setError(en.saveFailed);
    else if (result.value === false) setNotice(en.nothingToUndo);
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recipe || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const next: Recipe = {
      ...recipe,
      title: touched.title ? title.trim() : recipe.title,
      icon: touched.icon ? icon : recipe.icon,
      size: summary.added ? recipe.size : {
        w: touched.width ? Math.max(2, Math.min(12, Math.round(width))) : recipe.size.w,
        h: touched.height ? Math.max(2, Math.min(40, Math.round(height))) : recipe.size.h,
      },
    };
    const result = await window.dashboard.call(token, 'playground.draft', { id: summary.id, recipe: next });
    setBusy(false);
    if (result.ok) setTouched({ title: false, icon: false, width: false, height: false });
    else setError(en.saveFailed);
  }

  async function deleteForever() {
    setConfirmDelete(false);
    setBusy(true);
    setError('');
    const result = await window.dashboard.call(token, 'playground.delete_forever', { id: summary.id });
    setBusy(false);
    if (result.ok) onDeleted();
    else setError(en.saveFailed);
  }

  function askAssistant() {
    if (!recipe) return;
    window.dispatchEvent(new CustomEvent('dashboard:ask-assistant', {
      detail: { text: `${en.askPrefix} "${recipe.title}": ` },
    }));
  }

  if (readError && !recipe) return <p role="alert" className="pg-error">{en.loadFailed}</p>;
  if (!recipe) return <p role="status" className="pg-note">{en.loading}</p>;

  const showingSaved = summary.added && mode === 'saved';
  const previewStyle = {
    '--pg-width': `${(recipe.size.w / homeColumns) * 60}rem`,
    '--pg-height': `calc(${recipe.size.h * homeRowRem}rem - var(--space-5))`,
  } as CSSProperties;

  return (
    <div className="pg-main">
      <div className="pg-stage-header">
        <div className="pg-mode-bar">
          <span className="pg-badge">{showingSaved ? en.savedReadOnly : en.sampleData}</span>
          {!showingSaved && (
            <button type="button" onClick={() => resetSample(recipe)}>{en.startAgain}</button>
          )}
          {summary.added && <>
            <button type="button" aria-pressed={mode === 'sample'} onClick={() => setMode('sample')}>
              {en.sampleData}
            </button>
            <button type="button" aria-pressed={mode === 'saved'} onClick={() => setMode('saved')}>
              {en.savedData}
            </button>
          </>}
        </div>
      </div>

      <div className="pg-preview-wrap">
        <section className="pg-preview-card" data-frame={recipe.frame} style={previewStyle} aria-label={recipe.title}>
          {recipe.frame !== 'none' && (
            <header className="pg-preview-header">
              <Icon name={recipe.icon} />
              <h2>{recipe.title}</h2>
            </header>
          )}
          <div className="pg-preview-scroll">
            {display.loading ? <p role="status">{en.loading}</p> : <>
              {display.empty && <p className="pg-note">{en.widgetDataEmpty}</p>}
              {display.failed.map(({ id, name }) => <p role="status" key={id}>{name ? en.widgetReadFailed.replace('{name}', () => name) : en.widgetDataUnavailable}</p>)}
              <WidgetErrorBoundary key={`${summary.id}:${recipeKey}`}>
                <RecipeView
                  recipe={display.recipe!}
                  entries={[...(showingSaved ? (savedEntries ?? []) : localEntries), ...display.entries]}
                  state={localState}
                  now={now}
                  busy={busy || showingSaved}
                  onState={setLocalState}
                  onAdd={showingSaved ? readOnlyMutation : handleSampleAdd}
                  onEdit={showingSaved ? readOnlyMutation : handleSampleEdit}
                  onRemove={showingSaved ? readOnlyMutation : handleSampleRemove}
                />
              </WidgetErrorBoundary>
            </>}
          </div>
        </section>
      </div>

      {display.info.length > 0 && !display.loading && <p>
        {en.widgetReads.replace('{names}', () => new Intl.ListFormat('en').format(display.info.map(item => item.name.toLowerCase())))}
      </p>}

      <div className="pg-actions">
        <button
          type="button"
          className="button-primary"
          disabled={busy || formDirty || (summary.added && !summary.changed)}
          onClick={() => void addToDashboard()}
        >
          {summary.added ? en.updateOnDashboard : en.addToDashboard}
        </button>
        <button type="button" disabled={busy} onClick={() => void undoDraft()}>{en.undo}</button>
        <button type="button" disabled={busy} onClick={askAssistant}>{en.askAssistant}</button>
        <button type="button" className="pg-quiet-delete" disabled={busy} onClick={() => setConfirmDelete(true)}>
          {en.deleteForGood}
        </button>
      </div>

      {notice && <p role="status" className="pg-note">{notice}</p>}
      {error && <p role="alert" className="pg-error">{error}</p>}

      <details className="pg-details">
        <summary>{en.editDetails}</summary>
        <form className="pg-details-form" onSubmit={event => void saveDetails(event)}>
          <label>
            {en.fieldTitle}
            <input type="text" required minLength={1} maxLength={40} value={title} disabled={busy}
              onChange={event => {
                setTitle(event.target.value);
                setTouched(prev => ({ ...prev, title: true }));
              }} />
          </label>
          <label>
            {en.fieldIcon}
            <select value={icon} disabled={busy} onChange={event => {
              setIcon(event.target.value as IconName);
              setTouched(prev => ({ ...prev, icon: true }));
            }}>
              {iconNames.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          {summary.added ? (
            <p className="pg-note">{en.resizeOnHome}</p>
          ) : <>
            <label>
              {en.fieldWidth}
              <input type="number" required min={2} max={12} value={width} disabled={busy}
                onChange={event => {
                  setWidth(Number(event.target.value));
                  setTouched(prev => ({ ...prev, width: true }));
                }} />
            </label>
            <label>
              {en.fieldHeight}
              <input type="number" required min={2} max={40} value={height} disabled={busy}
                onChange={event => {
                  setHeight(Number(event.target.value));
                  setTouched(prev => ({ ...prev, height: true }));
                }} />
            </label>
          </>}
          <button className="pg-details-submit" disabled={busy || !formDirty}>{en.saveDetails}</button>
        </form>
      </details>

      <section className="pg-examples-section" aria-labelledby="pg-examples-below">
        <h2 id="pg-examples-below">{en.startFromExample}</h2>
        <ExampleCards creating={creating} onPick={onPickExample} />
      </section>

      {confirmDelete && (
        <DeleteDialog
          token={token}
          widgetId={summary.id}
          title={recipe.title}
          onConfirm={() => void deleteForever()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}

export default function PlaygroundPage({ token }: { token: string }) {
  const { data: list, error: listError } = useLive<WidgetSummary[]>(token, manifest.id, 'playground.list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const knownIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    let live = true;
    async function check() {
      const result = await window.dashboard.listPermissions(token);
      if (!live || !result.ok) return;
      setHasPermission(result.value.some(item => item.name === 'playground.build' && item.granted));
    }
    void check();
    function onVisibility() {
      if (document.visibilityState === 'visible') void check();
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [token]);

  useEffect(() => {
    if (!list) return;
    const currentIds = new Set(list.map(item => item.id));
    if (knownIdsRef.current === null) {
      knownIdsRef.current = currentIds;
      if (!selectedId && list.length > 0) setSelectedId(list[0].id);
      return;
    }
    const created = list.find(item => !knownIdsRef.current!.has(item.id));
    knownIdsRef.current = currentIds;
    if (created && !formDirty) {
      setSelectedId(created.id);
    } else if (selectedId && !currentIds.has(selectedId)) {
      setSelectedId(list[0]?.id ?? null);
    }
  }, [list, selectedId, formDirty]);

  async function startFromExample(recipe: Recipe) {
    if (creating) return;
    setCreating(true);
    setError('');
    const result = await window.dashboard.call(token, 'playground.draft', { id: null, recipe });
    setCreating(false);
    if (result.ok) {
      const saved = result.value as { saved: boolean; id?: string };
      if (saved.saved && saved.id) setSelectedId(saved.id);
    } else {
      setError(en.saveFailed);
    }
  }

  const selectedSummary = list?.find(item => item.id === selectedId) ?? null;

  return (
    <div className="pg-page">
      <h1>{en.navigation}</h1>
      {hasPermission === false && (
        <div className="pg-permission-banner" role="status">
          <span>{en.noPermission}</span>
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('dashboard:open-settings'))}>
            {en.openSettings}
          </button>
        </div>
      )}
      {error && <p role="alert" className="pg-error">{error}</p>}
      {listError && <p role="alert" className="pg-error">{en.loadFailed}</p>}
      {!list && !listError && <p role="status" className="pg-note">{en.loading}</p>}

      {list && list.length === 0 && (
        <section className="pg-examples-empty" aria-labelledby="pg-examples-empty-heading">
          <p className="pg-note">{en.emptyList}</p>
          <p>{en.emptyIntro}</p>
          <h2 id="pg-examples-empty-heading">{en.startFromExample}</h2>
          <ExampleCards creating={creating} onPick={recipe => void startFromExample(recipe)} />
        </section>
      )}

      {list && list.length > 0 && (
        <div className="pg-layout">
          <aside className="pg-sidebar" aria-labelledby="pg-my-widgets">
            <h2 id="pg-my-widgets">{en.myWidgets}</h2>
            <ul className="plain-list pg-list alive-list">
              {list.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={item.id === selectedId ? 'true' : undefined}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <Icon name={(iconNames.includes(item.icon as IconName) ? item.icon : 'target') as IconName} />
                    <span className="pg-list-title">{item.title}</span>
                    <span className="pg-badge">{statusLabel(item)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          {selectedSummary ? (
            <PlaygroundWorkspace
              key={selectedSummary.id}
              token={token}
              summary={selectedSummary}
              creating={creating}
              onPickExample={recipe => void startFromExample(recipe)}
              onDirtyChange={setFormDirty}
              onDeleted={() => setSelectedId(null)}
            />
          ) : (
            <p className="pg-note">{en.emptyWorkspace}</p>
          )}
        </div>
      )}
    </div>
  );
}
