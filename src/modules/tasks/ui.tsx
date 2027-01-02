import { DateField } from '../../window/date-field.tsx';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { CalendarActions } from '../../shared/calendar.ts';
import { dueFormat, localMinute, readDue } from '../../shared/dates.ts';
import { useLive } from '../../shared/useLive.ts';
import { createTaskTickController, type TaskTickController } from '../../window/alive.ts';
import { EmptyState } from '../../window/empty-state.tsx';
import { motionOff, useGlide } from '../../window/useGlide.ts';
import { useUnsaved } from '../../window/unsaved.ts';
import type { WidgetContribution } from '../../window/widget.ts';
import type { Task } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';
import './tasks.css';

const LEAVE_HOLD_MS = 450;
const LEAVE_FADE_MS = 200;
const SPARK_MS = 420;
const WAVE_MS = 900;

function isDueTodayOrOverdue(dueAt: string | null, nowMs: number): boolean {
  if (!dueAt) return false;
  const endOfToday = new Date(nowMs);
  endOfToday.setHours(23, 59, 59, 999);
  return Date.parse(dueAt) <= endOfToday.getTime();
}

export const calendarAdd = en.add;
export const calendarActions = {
  add: (title, due_at) => ({ operation: 'tasks.add', input: { title, due_at } }),
  move: ({ id }, due_at) => ({ operation: 'tasks.setDue', input: { id, due_at } }),
  complete: ({ id }) => ({ operation: 'tasks.setDone', input: { id, done: true } }),
  reopen: ({ id }) => ({ operation: 'tasks.setDone', input: { id, done: false } }),
} satisfies CalendarActions;

export default function TasksPage({ token, itemId, initialDue }: { token: string; itemId?: string; initialDue?: string }) {
  return <><h1>{en.navigation}</h1><TaskList token={token} itemId={itemId} initialDue={initialDue} /></>;
}

function TasksWidget({ token }: { token: string }) {
  return <TaskList token={token} openOnly />;
}

export const widgets = [
  { id: 'tasks.next', titleKey: 'nextTasks', size: 'medium', Widget: TasksWidget },
] satisfies WidgetContribution[];

type HeldRow = { task: Task; index: number };

function TaskList({ token, itemId, initialDue, openOnly = false }: { token: string; itemId?: string; initialDue?: string; openOnly?: boolean }) {
  const { data, error: loadError } = useLive<Task[]>(token, manifest.id, 'tasks.list');
  const dataRef = useRef(data);
  dataRef.current = data;
  const [, setTickVersion] = useState(0);
  const heldRows = useRef(new Map<string, HeldRow>());
  const [wave, setWave] = useState(0);
  const mounted = useRef(true);
  const waveTimer = useRef<number | null>(null);
  const tickCtrlRef = useRef<TaskTickController | null>(null);
  if (!tickCtrlRef.current) {
    tickCtrlRef.current = createTaskTickController({
      sparkMs: SPARK_MS,
      holdMs: LEAVE_HOLD_MS,
      fadeMs: LEAVE_FADE_MS,
      openOnly,
      motionOff,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: id => window.clearTimeout(id),
      onChange: () => {
        if (mounted.current) setTickVersion(v => v + 1);
      },
    });
  }
  const tickCtrl = tickCtrlRef.current;
  const listRef = useRef<HTMLUListElement>(null);
  const checkboxes = useRef(new Map<string, HTMLInputElement>());
  const focusedRow = useRef<string | null>(null);
  const prevIds = useRef<string[]>([]);

  const tasks = (() => {
    if (!data) return undefined;
    if (!openOnly) return data;
    const activeHeld: HeldRow[] = [];
    for (const [id, entry] of heldRows.current) {
      if (tickCtrl.heldPhase(id)) activeHeld.push(entry);
      else heldRows.current.delete(id);
    }
    const heldIds = new Set(activeHeld.map(e => e.task.id));
    const base = data.filter(task => !task.done && !heldIds.has(task.id)).slice(0, 5);
    const ordered = activeHeld.sort((a, b) => a.index - b.index);
    for (const entry of ordered) {
      base.splice(Math.min(entry.index, base.length), 0, entry.task);
    }
    return base;
  })();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(initialDue ?? '');
  const [draftDue, setDraftDue] = useState(initialDue ?? '');
  useUnsaved(title !== '' || due !== draftDue);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<{ id: string; button: HTMLButtonElement } | null>(null);
  const previousEditor = useRef(editor);
  const draftTitle = useRef<HTMLInputElement>(null);
  const target = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const dueId = useId();

  useGlide(listRef, [tasks?.map(task => task.id).join(',') ?? '']);

  useEffect(() => () => {
    mounted.current = false;
    tickCtrl.dispose();
    if (waveTimer.current !== null) window.clearTimeout(waveTimer.current);
  }, [tickCtrl]);

  useEffect(() => {
    if (!data) return;
    for (const [id] of heldRows.current) {
      const task = data.find(item => item.id === id);
      if (!task || (tickCtrl.heldPhase(id) === 'restoring' && !task.done)) {
        heldRows.current.delete(id);
        tickCtrl.clear(id);
      }
    }
  }, [data, tickCtrl]);

  useLayoutEffect(() => {
    if (initialDue) draftTitle.current?.focus();
  }, [initialDue]);

  useLayoutEffect(() => {
    if (!editor) previousEditor.current?.button.focus();
    previousEditor.current = editor;
  }, [editor]);

  useEffect(() => {
    const deadlines = data?.flatMap(task => !task.done && task.due_at ? [Date.parse(task.due_at)] : []) ?? [];
    if (!deadlines.length) return;
    let timer: number;
    function update() {
      const current = Date.now();
      setNow(current);
      const next = deadlines.find(deadline => deadline > current);
      timer = window.setTimeout(update, Math.min(60_000, (next ?? Infinity) - current));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [data]);

  useLayoutEffect(() => {
    if (!target.current || focused.current) return;
    focused.current = true;
    target.current.scrollIntoView({ block: 'nearest' });
    target.current.focus({ preventScroll: true });
  }, [tasks]);

  useLayoutEffect(() => {
    const ids = tasks?.map(task => task.id) ?? [];
    const lastFocused = focusedRow.current;
    if (lastFocused && !ids.includes(lastFocused)) {
      focusedRow.current = null;
      if (!document.activeElement || document.activeElement === document.body) {
        const oldIndex = prevIds.current.indexOf(lastFocused);
        const nextId = prevIds.current.slice(oldIndex + 1).find(id => ids.includes(id))
          ?? prevIds.current.slice(0, Math.max(0, oldIndex)).reverse().find(id => ids.includes(id));
        (nextId ? checkboxes.current.get(nextId) : draftTitle.current)?.focus();
      }
    }
    prevIds.current = ids;
  }, [tasks]);

  async function toggle(task: Task, done: boolean) {
    const off = motionOff();
    const seq = tickCtrl.begin(task.id);
    const shouldWave = done && !off && isDueTodayOrOverdue(task.due_at, Date.now())
      && !(data?.some(other => other.id !== task.id && !other.done && isDueTodayOrOverdue(other.due_at, Date.now())));

    if (!done) {
      tickCtrl.untick(task.id);
    } else {
      if (openOnly && !off) {
        const index = Math.max(0, tasks?.findIndex(item => item.id === task.id) ?? 0);
        heldRows.current.set(task.id, { task, index });
      }
      tickCtrl.tick(task.id);
    }

    const ok = await change('tasks.setDone', { id: task.id, done });
    if (!mounted.current) return;
    const currentTask = dataRef.current?.find(item => item.id === task.id);
    const openInData = !currentTask || !currentTask.done;
    const latest = tickCtrl.settle(task.id, seq, ok, done, openInData);
    if (!latest) return;
    if (!ok || (!done && openInData)) {
      heldRows.current.delete(task.id);
      return;
    }

    if (shouldWave) {
      if (waveTimer.current !== null) window.clearTimeout(waveTimer.current);
      setWave(current => current + 1);
      waveTimer.current = window.setTimeout(() => {
        waveTimer.current = null;
        if (mounted.current) setWave(0);
      }, WAVE_MS);
    }
  }

  async function change(operation: string, input: unknown) {
    setError('');
    const result = await window.dashboard.call(token, operation, input);
    if (!mounted.current) return false;
    if (!result.ok) {
      setError(result.code === 'INVALID_INPUT' && operation === 'tasks.add' ? en.invalid : en.failed);
    }
    return result.ok;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const due_at = readDue(due, setError, en);
    if (due_at === undefined) return;
    setBusy(true);
    const ok = await change('tasks.add', { title, ...(due_at ? { due_at } : {}) });
    if (!mounted.current) return;
    if (ok) {
      setTitle(current => current === title ? '' : current);
      setDue(current => current === due ? '' : current);
      setDraftDue('');
    }
    setBusy(false);
  }

  return (
    <>
      <form className="tasks-fields" onSubmit={add}>
        <label>{en.title} <input ref={draftTitle} required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <DateField label={en.optionalDue} value={due} onValueChange={setDue} />
        <button className="button-primary" disabled={busy}>{en.add}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loadError && <p role="alert">{en.loadFailed}</p>}
      {!data && !loadError && <p role="status">{en.loading}</p>}
      {tasks?.length === 0 && <EmptyState icon="list-check" title={openOnly && data?.length ? en.noOpenTasks : en.empty} compact={openOnly} />}
      {Boolean(tasks?.length) && (
        <div className="tasks-list-wrap" data-wave={wave > 0 || undefined}>
          {wave > 0 && <div key={wave} className="tasks-wave" aria-hidden="true" />}
          <ul ref={listRef} className="tasks-list alive-list" onBlur={event => {
            if (!listRef.current?.contains(event.relatedTarget as Node | null)) focusedRow.current = null;
          }}>
            {tasks?.map(task => {
              const phase = tickCtrl.heldPhase(task.id);
              const leavingPhase = phase && phase !== 'restoring' ? phase : undefined;
              const checked = phase ? phase !== 'restoring' : task.done;
              return (
                <li
                  key={task.id}
                  className="tasks-item"
                  data-glide-id={task.id}
                  data-done={checked || undefined}
                  data-leaving={leavingPhase}
                  data-sparking={tickCtrl.isSparking(task.id) || undefined}
                  onFocus={() => { focusedRow.current = task.id; }}
                >
                  <label className="tasks-checkbox">
                    <input
                      ref={el => {
                        if (el) checkboxes.current.set(task.id, el);
                        else checkboxes.current.delete(task.id);
                        if (task.id === itemId) target.current = el;
                      }}
                      type="checkbox"
                      checked={checked}
                      aria-describedby={task.due_at ? `${dueId}-${task.id}` : undefined}
                      onChange={event => void toggle(task, event.target.checked)}
                    /> <span className="tasks-title" id={`${dueId}-title-${task.id}`}><span className="tasks-title-text">{task.title}</span></span>
                  </label>
                  {task.due_at && (
                    <div className="tasks-details" id={`${dueId}-${task.id}`}>
                      <time dateTime={task.due_at}>{dueFormat.format(new Date(task.due_at))}</time>
                      {!checked && Date.parse(task.due_at) <= now && <> <strong>{en.overdue}</strong></>}
                    </div>
                  )}
                  {!openOnly && <div className="tasks-details alive-row-action">
                    <button
                      type="button"
                      className="tasks-date-button"
                      id={`${dueId}-button-${task.id}`}
                      aria-labelledby={`${dueId}-button-${task.id} ${dueId}-title-${task.id}`}
                      aria-expanded={editor?.id === task.id}
                      onClick={event => {
                        if (editor?.id === task.id) {
                          setEditor(null);
                          return;
                        }
                        setError('');
                        setEditor({ id: task.id, button: event.currentTarget });
                      }}
                    >{task.due_at ? en.changeDate : en.addDate}</button>
                    {editor?.id === task.id && <DueEditor
                      task={task}
                      save={due_at => change('tasks.setDue', { id: task.id, due_at })}
                      setError={setError}
                      close={() => setEditor(current => current === editor ? null : current)}
                    />}
                  </div>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

function DueEditor({ task, save, setError, close }: {
  task: Task;
  save: (due: string | null) => Promise<boolean>;
  setError: (message: string) => void;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [original] = useState(task.due_at);
  const initial = original ? localMinute(new Date(original)) : '';

  useLayoutEffect(() => input.current?.focus(), []);

  async function update(due: string | null) {
    if (busy) return;
    setBusy(true);
    if (await save(due)) close();
    setBusy(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.current) return;
    const value = input.current.value;
    const due = value === initial ? original : readDue(value, setError, en);
    if (due !== undefined) void update(due);
  }

  return (
    <form className="tasks-fields tasks-editor" aria-label={task.title} onSubmit={submit} onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
      <DateField label={en.editDue} ref={input} defaultValue={initial} />
      <button disabled={busy}>{en.saveDue}</button>
      {task.due_at && <button type="button" disabled={busy} onClick={() => void update(null)}>{en.removeDue}</button>}
      <button type="button" onClick={close}>{en.cancel}</button>
    </form>
  );
}
