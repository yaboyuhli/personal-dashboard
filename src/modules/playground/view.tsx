import { DateField } from '../../window/date-field.tsx';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { useAnimatedNumber, usePointerGrid } from '../../window/alive.ts';
import { EmptyState } from '../../window/empty-state.tsx';
import { Icon } from '../../window/icons.tsx';
import { motionOff } from '../../window/useGlide.ts';
import { bodyShapes, muscleNames } from './body.ts';
import type { Action, Collection, Field, Part, PlainColor, DisplayRecipe, Scalar, Shape } from './recipe.ts';
import { weekdays } from './recipe.ts';
import { bodyMarks, colorOf, compare, localDay, runActions, select, daysLeft, daysOf, fieldText, groupsOf, sharesOf, sorted, textOf, valueOf, type Context, type Entries } from './values.ts';
import { viewText } from './view-text.ts';
import { Board, Choice, Clock, ClockProvider, Slider, burst } from './touch.tsx';
import './view.css';

export type RecipeViewProps = {
  recipe: DisplayRecipe;
  entries: Entries;
  state: Record<string, Scalar>;
  now: Date;
  busy?: boolean;
  onState: (next: Record<string, Scalar>) => void;
  onAdd: (collection: string, values: Record<string, Scalar>) => Promise<boolean>;
  onEdit: (entryId: string, values: Record<string, Scalar>) => Promise<boolean>;
  onRemove: (entryId: string) => Promise<boolean>;
};

type ActionsRunner = (actions: readonly Action[], trigger?: Element) => Promise<void>;

export function RecipeView({
  recipe,
  entries,
  state,
  now,
  busy = false,
  onState,
  onAdd,
  onEdit,
  onRemove,
}: RecipeViewProps) {
  const [saving, setSaving] = useState(false);
  const effects = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState({ count: 0, states: [] as string[] });
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  const locked = busy || saving;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const context: Context = useMemo(
    () => ({ recipe, entries, state, now }),
    [recipe, entries, state, now],
  );

  const run: ActionsRunner = async (actions, trigger) => {
    if (locked) return;
    const result = runActions({ ...context, now: new Date() }, actions);
    if (result.picks.length) setReveal(previous => ({ count: previous.count + 1, states: result.picks }));
    if (result.celebrate && trigger && effects.current) burst(effects.current, trigger);
    if (result.state !== context.state) {
      onState(result.state);
    }
    if (result.add.length > 0) {
      setSaving(true);
      try {
        for (const item of result.add) {
          if (!await onAdd(item.collection, item.values)) break; // the message about it stays
        }
      } finally {
        setSaving(false);
      }
    }
  };

  // Timer completions bypass the locked guard and go straight to the widget's save queue.
  const runDone: ActionsRunner = async actions => {
    const result = runActions({ ...context, now: new Date() }, actions);
    if (result.state !== context.state) {
      onState(result.state);
    }
    for (const item of result.add) {
      void onAdd(item.collection, item.values);
    }
  };

  return (
    <div className="rv-root" data-hidden={hidden ? 'true' : undefined}>
      <div ref={effects} className="rv-effects" aria-hidden="true" />
      <ClockProvider view={recipe.view}>
        <PartView
          part={recipe.view}
          context={context}
          reveal={reveal}
          locked={locked}
          onRun={run}
          onDone={runDone}
          onState={onState}
          onAdd={onAdd}
          onEdit={onEdit}
          onRemove={onRemove}
          setSaving={setSaving}
        />
      </ClockProvider>
    </div>
  );
}

type PartProps = {
  part: Part;
  context: Context;
  reveal: { count: number; states: string[] };
  locked: boolean;
  onRun: ActionsRunner;
  onDone: ActionsRunner;
  onState: (next: Record<string, Scalar>) => void;
  onAdd: (collection: string, values: Record<string, Scalar>) => Promise<boolean>;
  onEdit: (entryId: string, values: Record<string, Scalar>) => Promise<boolean>;
  onRemove: (entryId: string) => Promise<boolean>;
  setSaving: (saving: boolean) => void;
};

function PartView(props: PartProps) {
  const { part, context, locked, onRun, onDone, onState, onAdd, onEdit, onRemove, setSaving } = props;

  switch (part.part) {
    case 'row':
    case 'column': {
      if (part.show_if) {
        const cur = context.state[part.show_if.state] ?? null;
        if (!compare(cur, part.show_if.is, part.show_if.than)) return null;
      }
      const cls = `rv-${part.part} rv-gap-${part.gap ?? 'normal'} rv-align-${part.align ?? 'start'}`;
      return (
        <div className={cls}>
          {part.parts.map((child, idx) => (
            <PartView key={idx} {...props} part={child} />
          ))}
        </div>
      );
    }

    case 'text': {
      if (part.when?.some(rule => !compare(valueOf(context, rule.if), rule.is, valueOf(context, rule.than)))) return null;
      const style = part.color ? { color: colorOf(context, part.color) } : undefined;
      const reveal = Array.isArray(part.text) && part.text.some(value => value && typeof value === 'object'
        && 'state' in value && props.reveal.states.includes(value.state));
      return (
        <p className={`rv-text rv-text-${part.style ?? 'body'}`} style={style} dir="auto" aria-live={reveal ? 'polite' : undefined}>
          <span key={reveal ? props.reveal.count : 0} className={reveal ? 'rv-pick-reveal' : undefined}>{textOf(context, part.text)}</span>
        </p>
      );
    }

    case 'icon': {
      const style = part.color ? { color: colorOf(context, part.color) } : undefined;
      return (
        <span className="rv-icon" style={style}>
          <Icon name={part.icon} />
        </span>
      );
    }

    case 'number':
      return <NumberPart part={part} context={context} />;

    case 'progress':
      return <ProgressPart part={part} context={context} />;

    case 'button':
      return (
        <button
          type="button"
          data-variant={part.strong ? 'primary' : undefined}
          disabled={locked}
          onClick={event => void onRun(part.press, event.currentTarget)}
        >
          {part.icon && <Icon name={part.icon} />}
          <span dir="auto">{part.name}</span>
        </button>
      );

    case 'input':
      return <StateInput part={part} context={context} onState={onState} />;
    case 'slider':
      return <Slider key={part.state} part={part} context={context} onState={onState} locked={locked} />;
    case 'choice':
      return <Choice part={part} context={context} onState={onState} locked={locked} />;
    case 'clock':
      return <Clock part={part} />;
    case 'board':
      return <Board part={part} context={context} locked={locked} onEdit={onEdit} onRemove={onRemove} setSaving={setSaving} />;

    case 'form': {
      const col = context.recipe.data.find(c => c.id === part.to);
      if (!col) return null;
      return (
        <EntryForm
          part={part}
          collection={col}
          context={context}
          locked={locked}
          onAdd={onAdd}
          setSaving={setSaving}
        />
      );
    }

    case 'week':
    case 'list':
      return (
        <EntryList
          part={part}
          context={context}
          locked={locked}
          onEdit={onEdit}
          onRemove={onRemove}
          setSaving={setSaving}
        />
      );

    case 'shares':
      return <Shares part={part} context={context} />;

    case 'groups':
      return <Groups part={part} context={context} />;

    case 'days':
      return <Days part={part} context={context} />;

    case 'chart':
      return <EntryChart part={part} context={context} />;

    case 'timer':
      return <TimerPart part={part} onDone={onDone} />;

    case 'drawing':
      return <DrawingPart part={part} context={context} locked={locked} onRun={onRun} />;
    case 'body': {
      const colors = bodyMarks(context, part.marks);
      const pick = part.pick;
      const drawing: Extract<Part, { part: 'drawing' }> = {
        part: 'drawing', width: 220, height: 235,
        name: pick ? part.name : viewText.bodySummary(part.name, [...colors.keys()]),
        shapes: bodyShapes.map(({ muscle, d }) => {
          const canPick = pick !== undefined && muscleNames.includes(muscle);
          const pressed = canPick && context.state[pick] === muscle;
          return {
            shape: 'path', d, fill: colors.get(muscle) ?? 'shade',
            stroke: pressed ? 'text' : 'card', width: pressed ? 1.5 : 0.8,
            ...(canPick ? { name: muscle, press: [{ do: 'set', state: pick, to: muscle }] } : {}),
          };
        }),
      };
      const onPick: ActionsRunner = actions => {
        const [action] = actions;
        return onRun(action?.do === 'set' && context.state[action.state] === action.to
          ? [{ ...action, to: '' }] : actions);
      };
      return <DrawingPart part={drawing} context={context} locked={locked} onRun={onPick} image={!pick} />;
    }
  }
}

function NumberPart({ part, context }: { part: Extract<Part, { part: 'number' }>; context: Context }) {
  const val = valueOf(context, part.value);
  const numeric = typeof val === 'number' && Number.isFinite(val) ? val : null;
  const animated = useAnimatedNumber(numeric);
  const finalFormatted = val === null ? '—' : textOf(context, [val]);
  const displayVal = numeric !== null && animated !== null
    ? (Number.isInteger(numeric) ? Math.round(animated) : animated)
    : val;
  const animatedFormatted = displayVal === null ? '—' : textOf(context, [displayVal]);
  const style = part.color ? { color: colorOf(context, part.color) } : undefined;
  return (
    <div className="rv-number">
      <span className="rv-number-label" dir="auto">{part.name}</span>
      <span className="rv-number-value" style={style}>
        <span className="rv-only-read">{finalFormatted}</span>
        <span aria-hidden="true">{animatedFormatted}</span>
        {part.unit && <span className="rv-unit" dir="auto">{part.unit}</span>}
      </span>
    </div>
  );
}

function ProgressPart({ part, context }: { part: Extract<Part, { part: 'progress' }>; context: Context }) {
  const rawVal = valueOf(context, part.value);
  const rawGoal = valueOf(context, part.goal);
  const numVal = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : 0;
  const goal = typeof rawGoal === 'number' && Number.isFinite(rawGoal) && rawGoal > 0 ? rawGoal : 0;
  const numGoal = part.goal_is_remaining ? numVal + goal : goal;
  const clear = part.clear && (part.goal_is_remaining ? goal === 0 : numGoal === 0) ? part.clear : undefined;
  const ratio = clear ? 1 : numGoal > 0 ? Math.max(0, Math.min(1, numVal / numGoal)) : 0;
  const animVal = useAnimatedNumber(numVal) ?? numVal;
  const animRatio = useAnimatedNumber(ratio * 100) ?? ratio * 100;
  const shownVal = Number.isInteger(numVal) ? Math.round(animVal) : animVal;
  const valText = textOf(context, [numVal]);
  const shownValText = textOf(context, [shownVal]);
  const goalText = textOf(context, [numGoal]);
  const readable = viewText.progressOf(valText, goalText, part.unit);
  const shownReadable = viewText.progressOf(shownValText, goalText, part.unit);
  const accent = part.color ? colorOf(context, part.color) : 'var(--accent)';

  if (part.style === 'ring') {
    const radius = 34;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - ratio);
    return (
      <div className="rv-progress-ring-wrap" data-featured={part.featured || undefined}>
        <svg
          className="rv-progress-ring"
          viewBox="0 0 80 80"
          role="progressbar"
          aria-label={part.name}
          aria-valuemin={0}
          aria-valuemax={clear ? 1 : numGoal}
          aria-valuenow={clear ? 1 : numVal}
          aria-valuetext={clear ?? readable}
        >
          <circle className="rv-progress-ring-track" cx="40" cy="40" r={radius} />
          <circle
            className="rv-progress-ring-fill"
            cx="40"
            cy="40"
            r={radius}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ stroke: clear ? 'var(--text-secondary)' : accent }}
          />
          <text className="rv-progress-ring-text" x="40" y={part.featured && !clear ? 34 : 40} aria-hidden="true">
            {`${Math.round(animRatio)}%`}
          </text>
          {part.featured && !clear && <text className="rv-progress-ring-total" x="40" y="49" aria-hidden="true">
            {viewText.ringTotal(shownValText, goalText)}
          </text>}
        </svg>
        <span className="rv-progress-label" dir="auto">{clear ?? part.name}</span>
      </div>
    );
  }

  return (
    <div className="rv-progress">
      <div className="rv-progress-head">
        <span className="rv-progress-label" dir="auto">{part.name}</span>
        <span className="rv-progress-value" dir="auto">
          <span className="rv-only-read">{readable}</span>
          <span aria-hidden="true">{shownReadable}</span>
        </span>
      </div>
      <div
        className="rv-progress-track"
        role="progressbar"
        aria-label={part.name}
        aria-valuemin={0}
        aria-valuemax={numGoal}
        aria-valuenow={numVal}
        aria-valuetext={readable}
      >
        <div
          className="rv-progress-fill"
          style={{ inlineSize: `${ratio * 100}%`, backgroundColor: accent }}
        />
      </div>
    </div>
  );
}

type TipState = { label: string; value: string; anchor: Element } | null;

const openDialogSelector = 'dialog[open], [role="alertdialog"]';

function ChartTip({ tip, onClose }: { tip: TipState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!tip || !tip.anchor.isConnected || document.querySelector(openDialogSelector)) {
      if (el.matches(':popover-open')) el.hidePopover();
      setPos(null);
      if (tip) onClose();
      return;
    }
    if (!el.matches(':popover-open')) el.showPopover();
    const rect = tip.anchor.getBoundingClientRect();
    const margin = 8;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(margin, Math.min(window.innerWidth - w - margin, left));
    let top = rect.top - h - 6;
    if (top < margin) top = Math.min(window.innerHeight - h - margin, rect.bottom + 6);
    setPos({ left: Math.round(left), top: Math.round(top) });
  }, [tip, onClose]);

  useEffect(() => {
    if (!tip) return;
    const close = () => onClose();
    const observer = new MutationObserver(() => {
      if (!tip.anchor.isConnected || document.querySelector(openDialogSelector)) onClose();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    window.addEventListener('scroll', close, { capture: true, passive: true });
    window.addEventListener('resize', close, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', close);
    };
  }, [tip, onClose]);

  return (
    <div
      ref={ref}
      popover="manual"
      className="rv-tip"
      role="tooltip"
      style={tip && pos ? { left: `${pos.left}px`, top: `${pos.top}px` } : { visibility: 'hidden', left: 0, top: 0 }}
    >
      {tip?.label && <span className="rv-tip-label" dir="auto">{tip.label}</span>}
      {tip && <strong className="rv-tip-value" dir="auto">{tip.value}</strong>}
    </div>
  );
}

function nextIndexForKey(
  key: string,
  current: number | null,
  count: number,
  rtl: boolean,
  verticalStep = 1,
  horizontalStep = 1,
): number | 'close' | null {
  if (key === 'Escape') return 'close';
  if (count <= 0) return null;
  const idx = current ?? 0;
  const dir = rtl ? -1 : 1;
  switch (key) {
    case 'Home': return 0;
    case 'End': return count - 1;
    case 'ArrowRight': return Math.max(0, Math.min(count - 1, idx + dir * horizontalStep));
    case 'ArrowLeft': return Math.max(0, Math.min(count - 1, idx - dir * horizontalStep));
    case 'ArrowDown': return Math.max(0, Math.min(count - 1, idx + verticalStep));
    case 'ArrowUp': return Math.max(0, Math.min(count - 1, idx - verticalStep));
    default: return null;
  }
}

function StateInput({
  part,
  context,
  onState,
}: {
  part: Extract<Part, { part: 'input' }>;
  context: Context;
  onState: (next: Record<string, Scalar>) => void;
}) {
  const id = useId();
  const def = context.recipe.state.find(s => s.id === part.state);
  const current = context.state[part.state];
  const [draft, setDraft] = useState(() => (typeof current === 'number' ? String(current) : ''));

  useEffect(() => {
    if (def?.type !== 'number') return;
    const parsed = Number(draft.trim());
    if (typeof current === 'number' && (draft.trim() === '' || !Number.isFinite(parsed) || parsed !== current)) {
      setDraft(String(current));
    }
  }, [current, def?.type]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!def) return null;

  if (def.type === 'yesno') {
    const checked = Boolean(current);
    return (
      <label className="rv-field rv-field-switch" htmlFor={id}>
        <span className="rv-field-label" dir="auto">{part.name}</span>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={e => onState({ ...context.state, [part.state]: e.target.checked })}
        />
      </label>
    );
  }

  if (def.type === 'number') {
    return (
      <div className="rv-field">
        <label className="rv-field-label" htmlFor={id} dir="auto">{part.name}</label>
        <input
          id={id}
          type="number"
          step="any"
          value={draft}
          onChange={e => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw.trim() === '') return;
            const n = Number(raw);
            if (Number.isFinite(n)) {
              onState({ ...context.state, [part.state]: n });
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="rv-field">
      <label className="rv-field-label" htmlFor={id} dir="auto">{part.name}</label>
      <input
        id={id}
        type="text"
        dir="auto"
        value={typeof current === 'string' ? current : ''}
        onChange={e => onState({ ...context.state, [part.state]: e.target.value })}
      />
    </div>
  );
}

function EntryForm({
  part,
  collection,
  context,
  locked,
  onAdd,
  setSaving,
}: {
  part: Extract<Part, { part: 'form' }>;
  collection: Collection;
  context: Context;
  locked: boolean;
  onAdd: (collection: string, values: Record<string, Scalar>) => Promise<boolean>;
  setSaving: (saving: boolean) => void;
}) {
  const baseId = useId();
  const fields = part.fields
    .map(fid => collection.fields.find(f => f.id === fid))
    .filter((f): f is Field => Boolean(f));

  const emptyDraft = () => {
    const init: Record<string, string | boolean> = {};
    const today = localDay(new Date());
    for (const f of fields) {
      init[f.id] = f.type === 'yesno' ? false : f.type === 'date' ? today : '';
    }
    return init;
  };

  const [values, setValues] = useState<Record<string, string | boolean>>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const touchedDatesRef = useRef(new Set<string>());
  const currentDay = localDay(context.now);

  useEffect(() => {
    setValues(current => {
      let changed = false;
      const next = { ...current };
      for (const f of fields) {
        if (f.type === 'date' && !touchedDatesRef.current.has(f.id) && next[f.id] !== currentDay) {
          next[f.id] = currentDay;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [currentDay]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (locked) return;
    const sent = { ...values };
    const payload: Record<string, Scalar> = {};
    for (const f of fields) {
      const raw = sent[f.id];
      if (f.type === 'yesno') {
        payload[f.id] = Boolean(raw);
      } else if (f.type === 'number') {
        const text = String(raw ?? '').trim();
        if (text === '') {
          if (f.required) { setError(viewText.requiredField(f.name)); return; }
          if (!collection.replace_by) payload[f.id] = null;
        } else {
          const n = Number(text);
          if (!Number.isFinite(n)) { setError(viewText.requiredField(f.name)); return; }
          payload[f.id] = n;
        }
      } else {
        const text = String(raw ?? '').trim();
        if (text === '') {
          if (f.required) { setError(viewText.requiredField(f.name)); return; }
          if (!collection.replace_by) payload[f.id] = null;
        } else {
          payload[f.id] = text;
        }
      }
    }

    if (part.also) {
      const sendContext: Context = { ...context, now: new Date() };
      const today = localDay(sendContext.now);
      for (const [key, expr] of Object.entries(part.also)) {
        let val = valueOf(sendContext, expr);
        const fieldDef = collection.fields.find(f => f.id === key);
        if (fieldDef?.type === 'date' && val === 'today') val = today;
        payload[key] = val;
      }
    }

    setError(null);
    setSaving(true);
    try {
      const ok = await onAdd(part.to, payload);
      if (ok) {
        const fresh = emptyDraft();
        setValues(current => {
          const next = { ...current };
          for (const f of fields) {
            if (current[f.id] === sent[f.id]) {
              next[f.id] = fresh[f.id];
              if (f.type === 'date') touchedDatesRef.current.delete(f.id);
            }
          }
          return next;
        });
      } else {
        setError(viewText.saveFailed);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="rv-form" onSubmit={handleSubmit}>
      {fields.map(field => {
        const inputId = `${baseId}-${field.id}`;
        const val = values[field.id];
        if (field.type === 'yesno') {
          return (
            <label key={field.id} className="rv-field rv-field-switch" htmlFor={inputId}>
              <span className="rv-field-label" dir="auto">{field.name}</span>
              <input
                id={inputId}
                type="checkbox"
                checked={Boolean(val)}
                onChange={e => setValues(prev => ({ ...prev, [field.id]: e.target.checked }))}
              />
            </label>
          );
        }
        if (field.type === 'choice') {
          return (
            <div key={field.id} className="rv-field">
              <label className="rv-field-label" htmlFor={inputId} dir="auto">{field.name}</label>
              <select
                id={inputId}
                required={field.required}
                value={String(val ?? '')}
                onChange={e => setValues(prev => ({ ...prev, [field.id]: e.target.value }))}
              >
                <option value="">{viewText.chooseOption}</option>
                {(field.choices ?? []).map(choice => (
                  <option key={choice} value={choice}>{choice}</option>
                ))}
              </select>
            </div>
          );
        }
        const showUnit = field.unit && field.unit.toLowerCase() !== field.name.toLowerCase();
        return (
          <div key={field.id} className="rv-field">
            <label className="rv-field-label" htmlFor={inputId} dir="auto">
              {showUnit ? `${field.name} (${field.unit})` : field.name}
            </label>
            {field.type === 'date' ? <DateField
              id={inputId}
              type="date"
              required={field.required}
              value={String(val ?? '')}
              onValueChange={value => {
                touchedDatesRef.current.add(field.id);
                setValues(prev => ({ ...prev, [field.id]: value }));
              }}
              onOpen={() => {
                const touched = touchedDatesRef.current.has(field.id);
                return () => { if (!touched) touchedDatesRef.current.delete(field.id); };
              }}
            /> : <input
              id={inputId}
              type={field.type === 'number' ? 'number' : 'text'}
              step={field.type === 'number' ? 'any' : undefined}
              dir={field.type === 'text' ? 'auto' : undefined}
              required={field.required}
              maxLength={field.max_length}
              value={String(val ?? '')}
              onChange={e => setValues(prev => ({ ...prev, [field.id]: e.target.value }))}
            />}
          </div>
        );
      })}
      {error && <p className="rv-form-error" role="alert">{error}</p>}
      <button type="submit" data-variant="primary" disabled={locked}>
        <span dir="auto">{part.button}</span>
      </button>
    </form>
  );
}

const shortListDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

function EntryList({
  part,
  context,
  locked,
  onEdit,
  onRemove,
  setSaving,
}: {
  part: Extract<Part, { part: 'list' | 'week' }>;
  context: Context;
  locked: boolean;
  onEdit: (entryId: string, values: Record<string, Scalar>) => Promise<boolean>;
  onRemove: (entryId: string) => Promise<boolean>;
  setSaving: (saving: boolean) => void;
}) {
  const [shown, setShown] = useState(50);
  const listRef = useRef<HTMLUListElement>(null);
  const emptyRef = useRef<HTMLDivElement>(null);
  const isCardList = part.part === 'list' && (part.style === 'cards' || part.style === 'tiles');
  const removalFocus = useRef<{ removed: HTMLButtonElement; candidates: HTMLButtonElement[] } | null>(null);
  const todayRef = useRef<HTMLLIElement>(null);
  const pendingToday = useRef(false);
  const day = part.part === 'week' ? localDay(context.now) : null;
  let rows = select(context, part.of, part.where);
  const hasWeekEntries = part.part === 'week' && rows.length > 0;
  usePointerGrid(listRef, '.rv-list-item', { disabled: !isCardList || rows.length === 0 });

  function revealToday() {
    const week = listRef.current;
    const today = todayRef.current;
    if (!pendingToday.current || !week || !today || week.matches(':hover, :focus-within')) return;
    pendingToday.current = !hasWeekEntries;
    const top = week.getBoundingClientRect().top + week.clientTop;
    const row = today.getBoundingClientRect();
    if (row.top < top || row.height > week.clientHeight) week.scrollTop += row.top - top;
    else if (row.bottom > top + week.clientHeight) week.scrollTop += row.bottom - top - week.clientHeight;
  }

  useLayoutEffect(() => {
    pendingToday.current = day !== null;
  }, [day]);
  useLayoutEffect(() => {
    revealToday();
  }, [day, hasWeekEntries]);

  useLayoutEffect(() => {
    const focus = removalFocus.current;
    if (!focus || locked || focus.removed.isConnected) return;
    removalFocus.current = null;
    if (document.activeElement !== document.body) return;
    const target = focus.candidates.find(button => button.isConnected && !button.disabled)
      ?? listRef.current ?? emptyRef.current;
    target?.focus();
  });
  const col = context.recipe.data.find(c => c.id === part.of);
  const fieldsById = new Map(col?.fields.map(f => [f.id, f]) ?? []);
  const formatCell = (fieldId: string, raw: Scalar | undefined) => {
    if (raw === undefined || raw === null) return '';
    const field = fieldsById.get(fieldId);
    if (part.part === 'list' && (part.style === 'tiles' || part.style === 'timed') &&
        field?.type === 'date' && typeof raw === 'string') {
      const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + 'T00:00:00' : raw);
      if (!Number.isFinite(date.getTime())) return '';
      if (localDay(date) === localDay(context.now)) return part.style === 'tiles' ? viewText.today : '';
      return shortListDate.format(date);
    }
    const text = typeof raw === 'boolean' ? (raw ? viewText.yes : viewText.no) : fieldText(context, part.of, fieldId, raw);
    return field?.unit && text ? `${text} ${field.unit}` : text;
  };

  const removeButton = (entry: Entries[number], label: string) => part.can_remove && (
    <button
      type="button"
      className="rv-list-remove alive-row-action"
      disabled={locked}
      aria-label={viewText.removeItem(label)}
      onClick={async event => {
        if (locked) return;
        const removed = event.currentTarget;
        const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('.rv-list-remove') ?? []);
        const index = buttons.indexOf(removed);
        const hadFocus = document.activeElement === removed;
        setSaving(true);
        try {
          if (await onRemove(entry.id) && hadFocus) {
            removalFocus.current = { removed, candidates: [...buttons.slice(index + 1), ...buttons.slice(0, index).reverse()] };
          }
        } finally {
          setSaving(false);
        }
      }}
    >
      <Icon name="close" />
    </button>
  );

  const renderEntry = (entry: Entries[number]) => {
    const title = formatCell(part.title, entry.values[part.title]);
    const left = part.part === 'list' && part.days_left ? daysLeft(context, entry.values[part.days_left]) : null;
    const check = part.part === 'list' ? part.check : undefined;
    const checked = check ? Boolean(entry.values[check]) : false;
    return (
      <li key={entry.id} className={isCardList ? 'rv-list-item alive-card' : 'rv-list-item'} data-checked={checked ? 'true' : undefined}>
        {check && (
          <input
            type="checkbox"
            checked={checked}
            disabled={locked}
            aria-label={title}
            onChange={async () => {
              if (locked) return;
              setSaving(true);
              try {
                await onEdit(entry.id, { [check]: !checked });
              } finally {
                setSaving(false);
              }
            }}
          />
        )}
        <div className="rv-list-body">
          <span className="rv-list-title" dir="auto">{title}</span>
          {(part.part !== 'list' || part.style !== 'timed') && part.details && part.details.length > 0 && (
            <div className="rv-list-details">
              {part.details.map(fid => {
                const detail = formatCell(fid, entry.values[fid]);
                return detail ? <span key={fid} dir="auto">{detail}</span> : null;
              })}
            </div>
          )}
        </div>
        {part.part === 'list' && part.style === 'timed' && part.details && (
          <div className="rv-list-details rv-list-time">
            {part.details.map(field => {
              const detail = formatCell(field, entry.values[field]);
              return detail ? <span key={field} dir="auto">{detail}</span> : null;
            })}
          </div>
        )}
        {left !== null && <span className="rv-list-left" data-past={left < 0 || undefined}>{viewText.daysLeft(left)}</span>}
        {removeButton(entry, title)}
      </li>
    );
  };

  if (part.part === 'week') {
    const today = valueOf(context, { today: 'weekday' });
    const weekday = part.weekday;
    return (
      <ul ref={listRef} className="rv-week" aria-label={part.name} tabIndex={0}
        onPointerLeave={revealToday} onBlur={() => requestAnimationFrame(revealToday)}>
        {weekdays.map(day => {
          const groups = new Map<string, Entries[number][]>();
          for (const entry of rows) {
            if (entry.values[weekday] !== day) continue;
            const title = formatCell(part.title, entry.values[part.title]);
            const group = groups.get(title);
            if (group) group.push(entry);
            else groups.set(title, [entry]);
          }
          return (
            <li key={day} ref={day === today ? todayRef : undefined} className="rv-week-day" aria-current={day === today ? 'date' : undefined}>
              <span className="rv-week-label">{day}</span>
              <div className="rv-week-entries">
                {groups.size === 0 && <span className="rv-empty">{viewText.emptyDay}</span>}
                {[...groups].map(([title, entries]) => (
                  <span key={title} className="rv-week-group">
                    <span className="rv-list-title" dir="auto">{title}</span>
                    {entries.map((entry, index) => {
                      const details = part.details?.map(field => formatCell(field, entry.values[field])).filter(Boolean).join(', ');
                      return (
                        <span key={entry.id} className="rv-week-entry">
                          <span dir="auto">{details}{!part.can_remove && details && index < entries.length - 1 ? ',' : ''}</span>
                          {removeButton(entry, [day, title, details].filter(Boolean).join(', '))}
                        </span>
                      );
                    })}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  if (rows.length === 0) return (
    <div ref={emptyRef} tabIndex={-1} className="rv-empty-wrap">
      <EmptyState icon={context.recipe.icon} title={part.empty ?? viewText.emptyList} compact />
    </div>
  );
  if (part.sort) rows = sorted(context, part.of, rows, part.sort);
  else if (part.newest_first) rows = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const hasMore = part.limit === undefined && rows.length > shown;
  const listClass = isCardList
    ? `rv-list rv-list-${part.style}`
    : part.style ? `rv-list rv-list-${part.style} alive-list` : 'rv-list alive-list';
  return (
    <>
      <ul ref={listRef} tabIndex={-1} className={listClass}>{rows.slice(0, part.limit ?? shown).map(renderEntry)}</ul>
      {hasMore && (
        <button type="button" onClick={() => setShown(n => n + 50)}>{viewText.showMore}</button>
      )}
    </>
  );
}

function EntryChart({
  part,
  context,
}: {
  part: Extract<Part, { part: 'chart' }>;
  context: Context;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState>(null);
  const selected = select(context, part.of, part.where);
  const overTime = context.recipe.data.find(({ id }) => id === part.of)?.fields.find(({ id }) => id === part.along)?.type === 'date';
  const rows = overTime
    ? sorted(context, part.of, selected, { by: part.along, order: 'up' }).filter(({ values }) => values[part.along])
    : selected;
  const cap = Math.min(part.limit ?? 100, 100);
  const sliced = rows.slice(-cap);
  const points: { label: string; value: number }[] = [];
  for (const row of sliced) {
    const val = row.values[part.field];
    if (typeof val === 'number' && Number.isFinite(val)) {
      const along = row.values[part.along];
      points.push({ label: along === undefined || along === null ? '' : fieldText(context, part.of, part.along, along), value: val });
    }
  }

  // All hooks come before the early return: entries arrive after the first drawing.
  const svgRef = useRef<SVGSVGElement>(null);
  const hide = useCallback(() => {
    setActive(null);
    setTip(null);
  }, []);
  const show = useCallback((i: number, el: Element | null) => {
    if (!el || !points[i]) return;
    setActive(i);
    setTip({ label: points[i].label, value: textOf(context, [points[i].value]), anchor: el });
  }, [context, points]);

  if (points.length === 0) {
    return (
      <div className="rv-chart">
        <span className="rv-number-label" dir="auto">{part.name}</span>
        <EmptyState icon={context.recipe.icon} title={viewText.noData} compact />
      </div>
    );
  }

  const values = points.map(p => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const summary = points.length === 1
    ? viewText.chartSingle(part.name, points[0].label, textOf(context, [points[0].value]))
    : viewText.chartSummary(part.name, points.length, textOf(context, [min]), textOf(context, [max]));

  if (part.style === 'bars') {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }

  const W = 280;
  const H = 130;
  const padL = 36;
  const padR = 10;
  const padT = 10;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yOf = (v: number) => padT + ((max - v) / (max - min)) * plotH;
  const accent = part.color ? colorOf(context, part.color) : 'var(--accent)';
  const zeroY = yOf(Math.max(min, Math.min(max, 0)));

  const onChartKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = nextIndexForKey(e.key, active, points.length, rtl);
    if (next === null) return;
    e.preventDefault();
    if (next === 'close') {
      hide();
      return;
    }
    const item = svgRef.current?.querySelectorAll<SVGElement>('.rv-chart-item')[next] ?? null;
    show(next, item);
  };

  return (
    <div className="rv-chart" data-has-active={active !== null || undefined} onPointerLeave={hide}>
      <span className="rv-number-label" dir="auto">{part.name}</span>
      <svg
        ref={svgRef}
        className="rv-chart-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={summary}
        tabIndex={0}
        onFocus={() => {
          if (active === null && points.length > 0) {
            const first = svgRef.current?.querySelector<SVGElement>('.rv-chart-item') ?? null;
            show(0, first);
          }
        }}
        onBlur={hide}
        onKeyDown={onChartKey}
      >
        <line className="rv-chart-axis" x1={padL} y1={padT} x2={padL} y2={padT + plotH} />
        <line className="rv-chart-axis" x1={padL} y1={zeroY} x2={W - padR} y2={zeroY} />
        <text className="rv-chart-label" x={padL - 4} y={padT + 4} textAnchor="end">
          {textOf(context, [max])}
        </text>
        <text className="rv-chart-label" x={padL - 4} y={padT + plotH} textAnchor="end">
          {textOf(context, [min])}
        </text>

        {part.style === 'bars' ? (
          points.map((pt, i) => {
            const slot = plotW / points.length;
            const bw = Math.max(4, slot * 0.65);
            const x = padL + i * slot + (slot - bw) / 2;
            const y = yOf(pt.value);
            const top = Math.min(y, zeroY);
            const h = Math.max(1, Math.abs(zeroY - y));
            return (
              <rect
                key={i}
                className="rv-chart-bar rv-chart-item"
                data-active={active === i || undefined}
                x={x} y={top} width={bw} height={h} rx={2} fill={accent}
                onPointerEnter={e => show(i, e.currentTarget)}
              />
            );
          })
        ) : (
          <>
            {points.length > 1 && (
              <polyline
                className="rv-chart-line"
                stroke={accent}
                points={points.map((pt, i) => {
                  const x = padL + (i / (points.length - 1)) * plotW;
                  return `${x},${yOf(pt.value)}`;
                }).join(' ')}
              />
            )}
            {points.map((pt, i) => {
              const x = points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
              return (
                <circle
                  key={i}
                  className="rv-chart-dot rv-chart-item"
                  data-active={active === i || undefined}
                  cx={x} cy={yOf(pt.value)} r={active === i ? 5 : 3.5} fill={accent}
                  onPointerEnter={e => show(i, e.currentTarget)}
                />
              );
            })}
          </>
        )}

        <text className="rv-chart-label" x={padL} y={H - 4} textAnchor="start">
          {points[0].label}
        </text>
        {points.length > 1 && (
          <text className="rv-chart-label" x={W - padR} y={H - 4} textAnchor="end">
            {points[points.length - 1].label}
          </text>
        )}
      </svg>
      <span className="rv-only-read" aria-live="polite" aria-atomic="true">
        {tip ? `${tip.label ? `${tip.label}: ` : ''}${tip.value}` : ''}
      </span>
      <ChartTip tip={tip} onClose={hide} />
    </div>
  );
}

// Clear of each other in the light and the dark mode; every share is also named with its number.
const shareColors = ['#e07a5f', '#3d85c6', '#57a773', '#8d7cc3', '#dfa93b', '#3fa7a7', '#d46a9f', '#8a8f98'] as const;

function Shares({ part, context }: { part: Extract<Part, { part: 'shares' }>; context: Context }) {
  const [active, setActive] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const { total, shares } = sharesOf(context, part, viewText.shareNames);
  const hide = useCallback(() => {
    setActive(null);
    setTip(null);
  }, []);
  if (!shares.length) {
    return (
      <div className="rv-chart">
        <span className="rv-number-label" dir="auto">{part.name}</span>
        <EmptyState icon={context.recipe.icon} title={viewText.noData} compact />
      </div>
    );
  }
  const amount = (value: number) => textOf(context, [value]) + (part.unit ? ' ' + part.unit : '');
  const colors = part.colors ?? shareColors;
  const colorAt = (index: number) => colorOf(context, colors[index % colors.length]);
  const around = 2 * Math.PI * 38;
  const gap = shares.length > 1 ? 1.5 : 0;
  let start = 0;

  const show = (index: number, el: Element | null) => {
    const s = shares[index];
    if (!s || !el) return;
    setActive(index);
    setTip({ label: s.label, value: `${amount(s.value)} · ${Math.round(s.share * 100)}%`, anchor: el });
  };

  const onSharesKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = nextIndexForKey(e.key, active, shares.length, rtl);
    if (next === null) return;
    e.preventDefault();
    if (next === 'close') {
      hide();
      return;
    }
    const item = wrapRef.current?.querySelectorAll<HTMLLIElement>('.rv-shares-list > li')[next] ?? null;
    show(next, item);
  };

  return (
    <div
      ref={wrapRef}
      className="rv-chart"
      data-has-active={active !== null || undefined}
      tabIndex={0}
      aria-label={viewText.shareTotal(part.name, amount(total))}
      onPointerLeave={hide}
      onFocus={() => {
        if (active === null && shares.length > 0) {
          const first = wrapRef.current?.querySelector<HTMLLIElement>('.rv-shares-list > li') ?? null;
          show(0, first);
        }
      }}
      onBlur={hide}
      onKeyDown={onSharesKey}
    >
      <span className="rv-number-label" dir="auto">{part.name}</span>
      <div className="rv-shares">
        <svg className="rv-shares-ring" viewBox="0 0 100 100" aria-hidden="true">
          {shares.map(({ key, share }, index) => {
            const offset = start;
            start += share;
            return (
              <circle
                key={key}
                className="rv-share rv-chart-item"
                data-active={active === index || undefined}
                cx="50" cy="50" r="38" stroke={colorAt(index)}
                strokeDasharray={`${Math.max(0.5, share * around - gap)} ${around}`}
                strokeDashoffset={-offset * around}
                onPointerEnter={e => show(index, e.currentTarget)}
              />
            );
          })}
          <text className="rv-shares-total" x="50" y="50">{textOf(context, [total])}</text>
        </svg>
        <ul className="rv-shares-list">
          {shares.map(({ key, label, value, share }, index) => (
            <li
              key={key}
              className="rv-chart-item"
              data-active={active === index || undefined}
              onPointerEnter={e => show(index, e.currentTarget)}
            >
              <svg className="rv-share-dot" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={colorAt(index)} /></svg>
              <span className="rv-share-name" dir="auto">{label}</span>
              <span className="rv-share-value">{amount(value)} · {Math.round(share * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
      <span className="rv-only-read" aria-live="polite" aria-atomic="true">
        {tip ? `${tip.label}: ${tip.value}` : ''}
      </span>
      <ChartTip tip={tip} onClose={hide} />
    </div>
  );
}

// A colour that could not be told from the card would hide the result.
function clearColor(context: Context, color: PlainColor = 'accent') {
  return colorOf(context, ['card', 'subtle', 'none'].includes(color) ? 'accent' : color);
}

function Groups({ part, context }: { part: Extract<Part, { part: 'groups' }>; context: Context }) {
  const [shown, setShown] = useState(30);
  const [active, setActive] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const groups = groupsOf(context, part, viewText.shareNames.blank);
  const visible = groups.slice(0, shown);
  const most = Math.max(...groups.map(({ value }) => Math.abs(value)));
  const color = clearColor(context, part.color);
  const hide = useCallback(() => {
    setActive(null);
    setTip(null);
  }, []);
  const show = (index: number, el: Element | null) => {
    const g = visible[index];
    if (!g || !el) return;
    const valText = `${textOf(context, [g.value])}${part.unit ? ' ' + part.unit : ''}`;
    setActive(index);
    setTip({ label: g.label, value: valText, anchor: el });
  };
  const onGroupsKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = nextIndexForKey(e.key, active, visible.length, rtl);
    if (next === null) return;
    e.preventDefault();
    if (next === 'close') {
      hide();
      return;
    }
    const item = listRef.current?.querySelectorAll<HTMLLIElement>(':scope > li')[next] ?? null;
    show(next, item);
  };
  return (
    <div className="rv-chart" data-has-active={active !== null || undefined} onPointerLeave={hide}>
      <span className="rv-number-label" dir="auto">{part.name}</span>
      {!groups.length && <EmptyState icon={context.recipe.icon} title={viewText.noData} compact />}
      {visible.length > 0 && (
        <ul
          ref={listRef}
          className="rv-groups"
          tabIndex={0}
          aria-label={part.name}
          onFocus={() => {
            if (active === null && visible.length > 0) {
              const first = listRef.current?.querySelector<HTMLLIElement>(':scope > li') ?? null;
              show(0, first);
            }
          }}
          onBlur={hide}
          onKeyDown={onGroupsKey}
        >
          {visible.map(({ key, label, value }, index) => {
            const valText = `${textOf(context, [value])}${part.unit ? ' ' + part.unit : ''}`;
            return (
              <li
                key={key}
                className="rv-progress rv-chart-item"
                data-active={active === index || undefined}
                onPointerEnter={e => show(index, e.currentTarget)}
              >
                <div className="rv-progress-head">
                  <span className="rv-share-name" dir="auto">{label}</span>
                  <span className="rv-progress-value">{valText}</span>
                </div>
                <div className="rv-progress-track">
                  <div className="rv-progress-fill" style={{
                    inlineSize: `${most > 0 ? Math.abs(value) / most * 100 : 0}%`, backgroundColor: value < 0 ? 'var(--danger)' : color,
                  }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {groups.length > shown && <button type="button" onClick={() => setShown(count => count + 30)}>{viewText.showMore}</button>}
      <span className="rv-only-read" aria-live="polite" aria-atomic="true">
        {tip ? `${tip.label}: ${tip.value}` : ''}
      </span>
      <ChartTip tip={tip} onClose={hide} />
    </div>
  );
}

type DayCellModel = {
  index: number;
  day: string;
  formattedDay: string;
  tipValue: string;
  ariaLabel: string;
  x: number;
  y: number;
  fill?: string;
  slices?: { x: number; width: number; fill: string }[];
};

const DayCell = memo(function DayCell({
  cell,
  isActive,
  onEnter,
}: {
  cell: DayCellModel;
  isActive: boolean;
  onEnter: (index: number, el: Element) => void;
}) {
  if (cell.slices) {
    return (
      <g
        className="rv-chart-item"
        data-active={isActive || undefined}
        data-day-index={cell.index}
        onPointerEnter={e => onEnter(cell.index, e.currentTarget)}
      >
        <title>{cell.ariaLabel}</title>
        {cell.slices.map((s, i) => (
          <rect
            key={i}
            className="rv-day"
            x={s.x}
            y={cell.y}
            width={s.width}
            height="10"
            rx={cell.slices!.length === 1 ? 2.5 : 0}
            style={{ fill: s.fill }}
          />
        ))}
      </g>
    );
  }
  return (
    <rect
      className="rv-day rv-chart-item"
      data-active={isActive || undefined}
      data-day-index={cell.index}
      x={cell.x}
      y={cell.y}
      width="10"
      height="10"
      rx="2.5"
      style={cell.fill ? { fill: cell.fill } : undefined}
      onPointerEnter={e => onEnter(cell.index, e.currentTarget)}
    >
      <title>{cell.ariaLabel}</title>
    </rect>
  );
});

function Days({ part, context }: { part: Extract<Part, { part: 'days' }>; context: Context }) {
  const [active, setActive] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const long = part.weeks > 6; // many weeks run from left to right, a few are read like a calendar

  const { cells, summary, readItems } = useMemo(() => {
    const days = daysOf(context, part);
    const color = clearColor(context, part.color);
    const amount = (value: number) => textOf(context, [value]) + (part.unit ? ' ' + part.unit : '');
    const past = days.filter(({ future }) => !future);
    const sum = part.choices ? part.name : viewText.daysSummary(part.name, past.filter(({ value }) => value).length, past.length);
    const list: DayCellModel[] = [];
    const read: { day: string; label: string }[] = [];

    days.forEach((entry, index) => {
      const { day, future, level, choices, value } = entry;
      if (future) return;
      const week = Math.floor(index / 7) * 12 + 1;
      const weekday = index % 7 * 12 + 1;
      const x = long ? week : weekday;
      const y = long ? weekday : week;
      const detail = choices ? choices.join(', ') : (value ? amount(value) : '');
      const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(day) ? day + 'T00:00:00' : day);
      const formattedDay = Number.isFinite(parsed.getTime()) ? shortListDate.format(parsed) : day;
      const tipValue = detail || viewText.noEntry;
      const ariaLabel = viewText.dayLabel(formattedDay, tipValue);
      if (value) read.push({ day, label: ariaLabel });

      if (part.choices && choices?.length) {
        const palette = part.choices.colors;
        const width = 10 / choices.length;
        list.push({
          index: list.length,
          day,
          formattedDay,
          tipValue,
          ariaLabel,
          x,
          y,
          slices: choices.map((choice, i) => ({
            x: x + i * width,
            width,
            fill: colorOf(context, palette[choice] ?? 'shade'),
          })),
        });
      } else {
        list.push({
          index: list.length,
          day,
          formattedDay,
          tipValue,
          ariaLabel,
          x,
          y,
          fill: level ? `color-mix(in srgb, ${color} ${10 + level * 22.5}%, var(--surface-card))` : undefined,
        });
      }
    });

    return { cells: list, summary: sum, readItems: read };
  }, [context, part, long]);

  const hide = useCallback(() => {
    setActive(null);
    setTip(null);
  }, []);

  const show = useCallback((index: number, el: Element | null) => {
    const cell = cells[index];
    if (!cell || !el) return;
    setActive(index);
    setTip({ label: cell.formattedDay, value: cell.tipValue, anchor: el });
  }, [cells]);

  const onDaysKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = nextIndexForKey(e.key, active, cells.length, rtl, long ? 1 : 7, long ? 7 : 1);
    if (next === null) return;
    e.preventDefault();
    if (next === 'close') {
      hide();
      return;
    }
    const item = svgRef.current?.querySelector<SVGElement>(`[data-day-index="${next}"]`) ?? null;
    show(next, item);
  };

  return (
    <div className="rv-chart" data-has-active={active !== null || undefined} onPointerLeave={hide}>
      <span className="rv-number-label" dir="auto">{part.name}</span>
      <svg
        ref={svgRef}
        className="rv-days"
        viewBox={long ? `0 0 ${part.weeks * 12} 84` : `0 0 84 ${part.weeks * 12}`}
        data-long={long || undefined}
        data-choices={Boolean(part.choices) || undefined}
        role="img"
        aria-label={summary}
        tabIndex={0}
        onFocus={() => {
          if (active === null && cells.length > 0) {
            const first = svgRef.current?.querySelector<SVGElement>('[data-day-index="0"]') ?? null;
            show(0, first);
          }
        }}
        onBlur={hide}
        onKeyDown={onDaysKey}
      >
        {cells.map(cell => (
          <DayCell key={cell.day} cell={cell} isActive={active === cell.index} onEnter={show} />
        ))}
      </svg>
      <ul className="rv-only-read">
        {readItems.map(entry => <li key={entry.day}>{entry.label}</li>)}
      </ul>
      <span className="rv-only-read" aria-live="polite" aria-atomic="true">
        {tip ? `${tip.label}: ${tip.value}` : ''}
      </span>
      <ChartTip tip={tip} onClose={hide} />
    </div>
  );
}

function formatTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function TimerPart({
  part,
  onDone,
}: {
  part: Extract<Part, { part: 'timer' }>;
  onDone: ActionsRunner;
}) {
  const totalMs = part.seconds * 1000;
  const [remainingMs, setRemainingMs] = useState(totalMs);
  const [running, setRunning] = useState(false);
  const endAtRef = useRef<number | null>(null);
  const doneFiredRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!running || endAtRef.current === null) return;
    const tick = () => {
      if (endAtRef.current === null) return;
      const left = Math.max(0, endAtRef.current - Date.now());
      setRemainingMs(left);
      if (left === 0) {
        endAtRef.current = null;
        setRunning(false);
        if (!doneFiredRef.current && part.done) {
          doneFiredRef.current = true;
          void onDoneRef.current(part.done);
        }
      }
    };
    const id = window.setInterval(tick, 200);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running, part.done]);

  const start = () => {
    const base = remainingMs === 0 ? totalMs : remainingMs;
    if (remainingMs === 0) doneFiredRef.current = false;
    endAtRef.current = Date.now() + base;
    setRemainingMs(base);
    setRunning(true);
  };

  const pause = () => {
    const left = endAtRef.current !== null ? Math.max(0, endAtRef.current - Date.now()) : remainingMs;
    endAtRef.current = null;
    setRemainingMs(left);
    setRunning(false);
    if (left === 0 && !doneFiredRef.current && part.done) {
      doneFiredRef.current = true;
      void onDoneRef.current(part.done);
    }
  };

  const reset = () => {
    endAtRef.current = null;
    doneFiredRef.current = false;
    setRunning(false);
    setRemainingMs(totalMs);
  };

  const display = formatTimer(remainingMs / 1000);
  return (
    <div className="rv-timer">
      <span className="rv-number-label" dir="auto">{part.name}</span>
      <span className="rv-timer-readout" role="timer" aria-label={viewText.timerRemaining(part.name, display)}>
        {display}
      </span>
      <div className="rv-timer-controls">
        {running ? (
          <button type="button" onClick={pause}>{viewText.pause}</button>
        ) : (
          <button type="button" data-variant="primary" onClick={start}>{viewText.start}</button>
        )}
        <button type="button" onClick={reset}>{viewText.reset}</button>
      </div>
    </div>
  );
}

function shapePressed(shape: Shape, state: Record<string, Scalar>): boolean | undefined {
  const first = shape.press?.[0];
  if (!first || first.do !== 'set') return undefined;
  if (first.to !== null && typeof first.to === 'object') return undefined;
  return state[first.state] === first.to;
}

function DrawingPart({
  part,
  context,
  locked,
  onRun,
  image,
}: {
  part: Extract<Part, { part: 'drawing' }>;
  context: Context;
  locked: boolean;
  onRun: ActionsRunner;
  image?: boolean;
}) {
  const noMotion = typeof document !== 'undefined' && motionOff();

  return (
    <svg
      className="rv-drawing"
      style={{ '--rv-ratio': part.height / part.width, '--rv-width': `${part.width}px` } as CSSProperties}
      data-press={part.shapes.some(({ press }) => press) || undefined}
      viewBox={`0 0 ${part.width} ${part.height}`}
      role={image ? 'img' : 'group'}
      aria-label={part.name}
    >
      {part.shapes.map((shape, index) => {
        const fill = shape.fill ? colorOf(context, shape.fill) : shape.shape === 'line' ? 'none' : 'none';
        const stroke = shape.stroke ? colorOf(context, shape.stroke) : undefined;
        const motionClass = shape.motion && !noMotion ? ` rv-motion rv-motion-${shape.motion}` : '';
        const interactive = Boolean(shape.press);
        const name = shape.name && textOf(context, shape.name);
        const className = `rv-shape${interactive ? ' rv-shape-btn' : ''}${motionClass}`;
        const onKeyDown = interactive
          ? (e: KeyboardEvent<SVGElement>) => {
              if (e.repeat) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                void onRun(shape.press!, e.currentTarget);
              } else if (e.key === ' ') {
                e.preventDefault();
              }
            }
          : undefined;
        const onKeyUp = interactive
          ? (e: KeyboardEvent<SVGElement>) => {
              if (e.key === ' ') {
                e.preventDefault();
                void onRun(shape.press!, e.currentTarget);
              }
            }
          : undefined;
        const common = {
          className,
          fill,
          stroke,
          strokeWidth: shape.width,
          opacity: shape.opacity,
          ...(interactive
            ? {
                tabIndex: 0,
                role: 'button' as const,
                'aria-label': name,
                'aria-disabled': locked || undefined,
                'aria-pressed': shapePressed(shape, context.state),
                onClick: (event: React.MouseEvent<SVGElement>) => void onRun(shape.press!, event.currentTarget),
                onKeyDown,
                onKeyUp,
              }
            : name
              ? { role: 'img' as const, 'aria-label': name }
              : { 'aria-hidden': true as const }),
        };
        const titleEl = !interactive && name ? <title>{name}</title> : null;

        switch (shape.shape) {
          case 'path':
            return <path key={index} d={shape.d} {...common}>{titleEl}</path>;
          case 'circle':
            return <circle key={index} cx={shape.x} cy={shape.y} r={shape.r} {...common}>{titleEl}</circle>;
          case 'ellipse':
            return <ellipse key={index} cx={shape.x} cy={shape.y} rx={shape.rx} ry={shape.ry} {...common}>{titleEl}</ellipse>;
          case 'box':
            return (
              <rect
                key={index}
                x={shape.x}
                y={shape.y}
                width={shape.w}
                height={shape.h}
                rx={shape.round}
                ry={shape.round}
                {...common}
              >
                {titleEl}
              </rect>
            );
          case 'line':
            return <line key={index} x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} {...common}>{titleEl}</line>;
          case 'words':
            return (
              <text
                key={index}
                x={shape.x}
                y={shape.y}
                fontSize={shape.size}
                textAnchor={shape.anchor}
                fill={shape.fill ? fill : 'var(--text-primary)'}
                stroke={stroke}
                strokeWidth={shape.width}
                opacity={shape.opacity}
                className={className}
                tabIndex={interactive ? 0 : undefined}
                role={interactive ? 'button' : undefined}
                aria-label={name || undefined}
                aria-disabled={interactive ? (locked || undefined) : undefined}
                aria-pressed={interactive ? shapePressed(shape, context.state) : undefined}
                aria-hidden={!interactive && !name ? true : undefined}
                onClick={interactive ? () => void onRun(shape.press!) : undefined}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
              >
                {titleEl}
                {textOf(context, shape.text)}
              </text>
            );
        }
      })}
    </svg>
  );
}
