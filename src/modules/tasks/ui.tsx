import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useLive } from '../../shared/useLive.ts';
import type { WidgetContribution } from '../../window/widget.ts';
import type { Task } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = useRef<HTMLInputElement>(null);
  const focused = useRef(false);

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
      setError(result.code === 'INVALID_INPUT' ? en.invalid : en.failed);
    }
    return result.ok;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    if (await change('tasks.add', { title })) {
      setTitle(current => current === title ? '' : current);
    }
    setBusy(false);
  }

  return (
    <>
      <form onSubmit={add}>
        <label>{en.title} <input required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <button className="button-primary" disabled={busy}>{en.add}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loadError && <p role="alert">{en.loadFailed}</p>}
      {!data && !loadError && <p role="status">{en.loading}</p>}
      {tasks?.length === 0 && <p>{openOnly && data?.length ? en.noOpenTasks : en.empty}</p>}
      {Boolean(tasks?.length) && (
        <ul className="checkbox-list">
          {tasks?.map(task => (
            <li key={task.id}>
              <label>
                <input
                  ref={task.id === itemId ? target : undefined}
                  type="checkbox"
                  checked={task.done}
                  onChange={event => void change('tasks.setDone', { id: task.id, done: event.target.checked })}
                /> {task.title}
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
