import { DateField } from '../../window/date-field.tsx';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { CalendarActions } from '../../shared/calendar.ts';
import { dueFormat, localMinute, readDue } from '../../shared/dates.ts';
import { useLive } from '../../shared/useLive.ts';
import { EmptyState } from '../../window/empty-state.tsx';
import { useUnsaved } from '../../window/unsaved.ts';
import type { Reminder } from './contracts.ts';
import en from './en.ts';
import manifest from './manifest.ts';
import './reminders.css';

export const calendarAdd = en.add;
export const calendarActions = {
  add: (title, due_at) => ({ operation: 'reminders.add', input: { title, due_at } }),
  move: ({ id, title }, due_at) => ({ operation: 'reminders.edit', input: { id, title, due_at } }),
  complete: ({ id }) => ({ operation: 'reminders.complete', input: { id } }),

} satisfies CalendarActions;

export default function RemindersPage({ token, itemId, initialDue }: { token: string; itemId?: string; initialDue?: string }) {
  const { data, error: loadError } = useLive<Reminder[]>(token, manifest.id, 'reminders.list');
  const [editing, setEditing] = useState<Reminder>();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(initialDue ?? '');
  const [draftDue, setDraftDue] = useState(initialDue ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const target = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const restore = useRef<string>(undefined);
  const editDue = editing ? localMinute(new Date(editing.due_at)) : '';
  const dirty = title !== (editing?.title ?? '') || due !== (editing ? editDue : draftDue);
  useUnsaved(dirty);

  useLayoutEffect(() => {
    if (initialDue) field.current?.focus();
  }, [initialDue]);

  useLayoutEffect(() => {
    if (opened.current || !target.current) return;
    opened.current = true;
    target.current.focus();
  }, [data]);

  useLayoutEffect(() => {
    if (editing) field.current?.focus();
    else if (restore.current) {
      (document.getElementById(restore.current) ?? field.current)?.focus();
      restore.current = undefined;
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (!editing || !data || data.some(item => item.id === editing.id)) return;
    restore.current = `edit-${editing.id}`;
    setEditing(undefined);
    setError(en.editRemoved);
  }, [data, editing]);

  function reset() {
    restore.current = editing && `edit-${editing.id}`;
    setEditing(undefined);
    setTitle('');
    setDue('');
    setDraftDue('');
    setError('');
  }

  async function change(operation: string, input: unknown, after?: () => void) {
    setError('');
    setBusy(true);
    const result = await window.dashboard.call(token, operation, input);
    if (result.ok) after?.();
    else setError(current => current === en.editRemoved ? current :
      result.code === 'INVALID_INPUT' && after ? en.invalid : en.failed);
    setBusy(false);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const due_at = editing && due === editDue ? editing.due_at : readDue(due, setError, en);
    if (!due_at) {
      if (due_at === null) setError(en.invalidDue);
      return;
    }
    void change(editing ? 'reminders.edit' : 'reminders.add',
      { title, due_at, ...(editing ? { id: editing.id } : {}) }, reset);
  }

  const form = <form className="reminder-fields" onSubmit={save}>
    <label>{en.text}<input ref={field} required maxLength={200} value={title} readOnly={busy}
      onChange={event => setTitle(event.target.value)} /></label>
    <DateField label={en.due} required value={due} readOnly={busy} onValueChange={setDue} />
    <div className="reminder-actions">
      <button className="button-primary" disabled={busy}>{editing ? en.save : en.add}</button>
      {(editing || dirty) && <button type="button" disabled={busy} onClick={reset}>{en.cancel}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </form>;

  return <>
    <h1>{en.navigation}</h1>
    {!editing && form}
    {loadError && <p role="alert">{en.loadFailed}</p>}
    {!data && !loadError && <p role="status">{en.loading}</p>}
    {data?.length === 0 && <EmptyState icon="bell" title={en.empty} />}
    {!!data?.length && <ul className="plain-list reminder-list alive-list">
      {data.map(item => <li key={item.id}>
        <strong dir="auto" id={`reminder-${item.id}`}>{item.title}</strong>
        <div><time dateTime={item.due_at}>{dueFormat.format(new Date(item.due_at))}</time>
          {item.done && <> · {en.completed}</>}
        </div>
        {editing?.id === item.id ? form : <div className="reminder-actions alive-row-action">
          <button ref={item.id === itemId ? target : undefined}
            id={`edit-${item.id}`} aria-labelledby={`edit-${item.id} reminder-${item.id}`}
            aria-disabled={busy || dirty || !!editing} onClick={() => {
              if (busy || dirty || editing) return;
              setEditing(item);
              setTitle(item.title);
              setDue(localMinute(new Date(item.due_at)));
              setError('');
            }}>{en.edit}</button>
          {!item.done && <button disabled={busy || !!editing} id={`complete-${item.id}`}
            aria-labelledby={`complete-${item.id} reminder-${item.id}`}
            onClick={() => void change('reminders.complete', { id: item.id })}>{en.complete}</button>}
          <button disabled={busy || !!editing} id={`delete-${item.id}`}
            aria-labelledby={`delete-${item.id} reminder-${item.id}`}
            onClick={() => void change('reminders.remove', { id: item.id })}>{en.remove}</button>
        </div>}
      </li>)}
    </ul>}
  </>;
}
