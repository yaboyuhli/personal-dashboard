import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Task } from './contracts.ts';
import en from './en.ts';

export default function TasksPage({ token }: { token: string }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const result = await window.dashboard.call(token, 'tasks.list', null);
    if (result.ok) setTasks(result.value as Task[]);
    else setError(en.failed);
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  async function change(operation: string, input: unknown) {
    setBusy(true);
    setError('');
    const result = await window.dashboard.call(token, operation, input);
    if (result.ok) {
      if (operation === 'tasks.add') setTitle('');
      await load();
    } else {
      setError(result.code === 'INVALID_INPUT' ? en.invalid : en.failed);
    }
    setBusy(false);
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change('tasks.add', { title });
  }

  return (
    <>
      <h1>{en.navigation}</h1>
      <form onSubmit={add}>
        <label>{en.title} <input required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <button disabled={busy}>{en.add}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {tasks === null && !error && <p role="status">{en.loading}</p>}
      {tasks?.length === 0 && <p>{en.empty}</p>}
      {Boolean(tasks?.length) && (
        <ul>
          {tasks?.map(task => (
            <li key={task.id}>
              <label>
                <input
                  type="checkbox"
                  checked={task.done}
                  disabled={busy}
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
