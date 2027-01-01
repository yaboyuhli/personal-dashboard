import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { CalendarActions } from '../../shared/calendar.ts';
import { dueFormat, localMinute, readDue } from '../../shared/dates.ts';
import { useLive } from '../../shared/useLive.ts';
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

type HeldRow = { task: Task; index: number; phase: 'hold' | 'fade' | 'restoring' };

function TaskList({ token, itemId, initialDue, openOnly = false }: { token: string; itemId?: string; initialDue?: string; openOnly?: boolean }) {
  const { data, error: loadError } = useLive<Task[]>(token, manifest.id, 'tasks.list');
  const [held, setHeld] = useState<Map<string, HeldRow>>(() => new Map());
  const [sparking, setSparking] = useState<Set<string>>(() => new Set());
  const [wave, setWave] = useState(0);
  const mounted = useRef(true);
  const leaveTimers = useRef(new Map<string, number[]>());
  const sparkTimers = useRef(new Map<string, number>());
  const waveTimer = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const checkboxes = useRef(new Map<string, HTMLInputElement>());
  const focusedRow = useRef<string | null>(null);
  const prevIds = useRef<string[]>([]);

  const tasks = (() => {
    if (!data) return undefined;
    if (!openOnly) return data;
    const base = data.filter(task => !task.done && !held.has(task.id)).slice(0, 5);
    const ordered = Array.from(held.values()).sort((a, b) => a.index - b.index);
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
    for (const timers of leaveTimers.current.values()) timers.forEach(id => window.clearTimeout(id));
    for (const timer of sparkTimers.current.values()) window.clearTimeout(timer);
    if (waveTimer.current !== null) window.clearTimeout(waveTimer.current);
  }, []);

  useEffect(() => {
    if (!data) return;
    setHeld(current => {
      let changed = false;
      const next = new Map(current);
      for (const [id, entry] of current) {
        const task = data.find(item => item.id === id);
        if (!task || (entry.phase === 'restoring' && !task.done)) {
          next.delete(id);
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [data]);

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

  function clearLeaveTimers(id: string) {
    const timers = leaveTimers.current.get(id);
    if (timers) {
      timers.forEach(timer => window.clearTimeout(timer));
      leaveTimers.current.delete(id);
    }
  }

  function removeHeld(id: string) {
    clearLeaveTimers(id);
    setHeld(current => {
      if (!current.has(id)) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  async function toggle(task: Task, done: boolean) {
    const off = motionOff();
    const shouldWave = done && !off && isDueTodayOrOverdue(task.due_at, Date.now())
      && !(data?.some(other => other.id !== task.id && !other.done && isDueTodayOrOverdue(other.due_at, Date.now())));

    if (!done) {
      clearLeaveTimers(task.id);
      if (openOnly) {
        setHeld(current => {
          const entry = current.get(task.id);
          if (!entry) return current;
          return new Map(current).set(task.id, { ...entry, phase: 'restoring' });
        });
      }
    } else {
      if (!off) {
        const prevSpark = sparkTimers.current.get(task.id);
        if (prevSpark !== undefined) window.clearTimeout(prevSpark);
        setSparking(current => new Set(current).add(task.id));
        sparkTimers.current.set(task.id, window.setTimeout(() => {
          sparkTimers.current.delete(task.id);
          if (!mounted.current) return;
          setSparking(current => {
            if (!current.has(task.id)) return current;
            const next = new Set(current);
            next.delete(task.id);
            return next;
          });
        }, SPARK_MS));
      }

      if (openOnly && !off) {
        clearLeaveTimers(task.id);
        const index = Math.max(0, tasks?.findIndex(item => item.id === task.id) ?? 0);
        setHeld(current => new Map(current).set(task.id, { task, index, phase: 'hold' }));
        const fadeTimer = window.setTimeout(() => {
          if (!mounted.current) return;
          setHeld(current => {
            const entry = current.get(task.id);
            if (!entry || entry.phase !== 'hold') return current;
            return new Map(current).set(task.id, { ...entry, phase: 'fade' });
          });
        }, LEAVE_HOLD_MS);
        const removeTimer = window.setTimeout(() => {
          if (!mounted.current) return;
          removeHeld(task.id);
        }, LEAVE_HOLD_MS + LEAVE_FADE_MS);
        leaveTimers.current.set(task.id, [fadeTimer, removeTimer]);
      }
    }

    const ok = await change('tasks.setDone', { id: task.id, done });
    if (!mounted.current) return;
    if (!ok) {
      removeHeld(task.id);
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
        <label>{en.optionalDue} <input type="datetime-local" value={due} onChange={event => setDue(event.target.value)} /></label>
        <button className="button-primary" disabled={busy}>{en.add}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loadError && <p role="alert">{en.loadFailed}</p>}
      {!data && !loadError && <p role="status">{en.loading}</p>}
      {tasks?.length === 0 && <p>{openOnly && data?.length ? en.noOpenTasks : en.empty}</p>}
      {Boolean(tasks?.length) && (
        <div className="tasks-list-wrap" data-wave={wave > 0 || undefined}>
          {wave > 0 && <div key={wave} className="tasks-wave" aria-hidden="true" />}
          <ul ref={listRef} className="tasks-list" onBlur={event => {
            if (!listRef.current?.contains(event.relatedTarget as Node | null)) focusedRow.current = null;
          }}>
            {tasks?.map(task => {
              const entry = held.get(task.id);
              const leavingPhase = entry && entry.phase !== 'restoring' ? entry.phase : undefined;
              const checked = entry ? entry.phase !== 'restoring' : task.done;
              return (
                <li
                  key={task.id}
                  className="tasks-item"
                  data-glide-id={task.id}
                  data-done={checked || undefined}
                  data-leaving={leavingPhase}
                  data-sparking={sparking.has(task.id) || undefined}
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
                  {!openOnly && <div className="tasks-details">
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
      <label>{en.editDue} <input ref={input} type="datetime-local" defaultValue={initial} /></label>
      <button disabled={busy}>{en.saveDue}</button>
      {task.due_at && <button type="button" disabled={busy} onClick={() => void update(null)}>{en.removeDue}</button>}
      <button type="button" onClick={close}>{en.cancel}</button>
    </form>
  );
}
