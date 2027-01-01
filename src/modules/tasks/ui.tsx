import { useState, type FormEvent } from 'react';
import { useLive } from '../../shared/useLive.ts';
import type { Task } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';

function sameTasks(previous: Task[], next: Task[]) {
  return previous.length === next.length && previous.every((task, index) => {
    const other = next[index];
    return task.id === other.id && task.title === other.title &&
      task.done === other.done && task.created_at === other.created_at;
  });
}

export default function TasksPage({ token }: { token: string }) {
  const { data: tasks, error: loadError } = useLive(token, manifest.id, 'tasks.list', null, sameTasks);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
      <h1>{en.navigation}</h1>
      <form onSubmit={add}>
        <label>{en.title} <input required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <button disabled={busy}>{en.add}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loadError && <p role="alert">{en.loadFailed}</p>}
      {tasks === undefined && !loadError && <p role="status">{en.loading}</p>}
      {tasks?.length === 0 && <p>{en.empty}</p>}
      {Boolean(tasks?.length) && (
        <ul>
          {tasks?.map(task => (
            <li key={task.id}>
              <label>
                <input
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
