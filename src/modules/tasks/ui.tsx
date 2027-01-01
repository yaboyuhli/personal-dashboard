import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useLive } from '../../shared/useLive.ts';
import type { WidgetContribution } from '../../window/widget.ts';
import type { Task } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';
import './tasks.css';

const dueFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function localMinute(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function readDue(value: string, setError: (message: string) => void) {
  if (!value) return null;
  const date = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(date.getTime())) {
    setError(en.invalidDue);
    return undefined;
  }
  if (localMinute(date) !== value) {
    setError(en.skippedTime);
    return undefined;
  }
  return date.toISOString();
}

export default function TasksPage({ token, itemId }: { token: string; itemId?: string }) {
  return <><h1>{en.navigation}</h1><TaskList token={token} itemId={itemId} /></>;
}

function TasksWidget({ token }: { token: string }) {
  return <TaskList token={token} openOnly />;
}

export const widgets = [
  { id: 'tasks.next', titleKey: 'nextTasks', size: 'medium', Widget: TasksWidget },
] satisfies WidgetContribution[];

function TaskList({ token, itemId, openOnly = false }: { token: string; itemId?: string; openOnly?: boolean }) {
  const { data, error: loadError } = useLive<Task[]>(token, manifest.id, 'tasks.list');
  const tasks = openOnly ? data?.filter(task => !task.done).slice(0, 5) : data;
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<{ id: string; button: HTMLButtonElement } | null>(null);
  const previousEditor = useRef(editor);
  const target = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const dueId = useId();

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

  async function change(operation: string, input: unknown) {
    setError('');
    const result = await window.dashboard.call(token, operation, input);
    if (!result.ok) {
      setError(result.code === 'INVALID_INPUT' && operation === 'tasks.add' ? en.invalid : en.failed);
    }
    return result.ok;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const due_at = readDue(due, setError);
    if (due_at === undefined) return;
    setBusy(true);
    if (await change('tasks.add', { title, ...(due_at ? { due_at } : {}) })) {
      setTitle(current => current === title ? '' : current);
      setDue(current => current === due ? '' : current);
    }
    setBusy(false);
  }

  return (
    <>
      <form className="tasks-fields" onSubmit={add}>
        <label>{en.title} <input required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>{en.optionalDue} <input type="datetime-local" value={due} onChange={event => setDue(event.target.value)} /></label>
        <button className="button-primary" disabled={busy}>{en.add}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loadError && <p role="alert">{en.loadFailed}</p>}
      {!data && !loadError && <p role="status">{en.loading}</p>}
      {tasks?.length === 0 && <p>{openOnly && data?.length ? en.noOpenTasks : en.empty}</p>}
      {Boolean(tasks?.length) && (
        <ul className="tasks-list">
          {tasks?.map(task => (
            <li key={task.id}>
              <label className="tasks-checkbox">
                <input
                  ref={task.id === itemId ? target : undefined}
                  type="checkbox"
                  checked={task.done}
                  aria-describedby={task.due_at ? `${dueId}-${task.id}` : undefined}
                  onChange={event => void change('tasks.setDone', { id: task.id, done: event.target.checked })}
                /> <span className="tasks-title" id={`${dueId}-title-${task.id}`}>{task.title}</span>
              </label>
              {task.due_at && (
                <div className="tasks-details" id={`${dueId}-${task.id}`}>
                  <time dateTime={task.due_at}>{dueFormat.format(new Date(task.due_at))}</time>
                  {!task.done && Date.parse(task.due_at) <= now && <> <strong>{en.overdue}</strong></>}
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
          ))}
        </ul>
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
    const due = value === initial ? original : readDue(value, setError);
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
