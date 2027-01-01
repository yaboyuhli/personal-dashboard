import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Note, NoteSummary } from './contracts.ts';
import en from './en.ts';

type PendingAction = { type: 'new' } | { type: 'select'; id: string };

export default function NotesPage({ token }: { token: string }) {
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadedNote, setLoadedNote] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const titleId = useId();
  const bodyId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<HTMLElement | null>(null); // a disabled control cannot take focus
  const keepEditingRef = useRef<HTMLButtonElement>(null);

  const dirty = loadedNote
    ? title !== loadedNote.title || body !== loadedNote.body
    : title !== '' || body !== '';

  const loadList = useCallback(async () => {
    const result = await window.dashboard.call(token, 'notes.list', null);
    if (result.ok) setNotes(result.value as NoteSummary[]);
    else setError(en.loadFailed);
  }, [token]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (confirmDelete) cancelDeleteRef.current?.focus();
  }, [confirmDelete]);

  useEffect(() => {
    if (busy) return;
    focusNext.current?.focus();
    focusNext.current = null;
  }, [busy]);

  useEffect(() => {
    if (pendingAction) keepEditingRef.current?.focus();
  }, [pendingAction]);

  const startNew = useCallback(() => {
    setSelectedId(null);
    setLoadedNote(null);
    setTitle('');
    setBody('');
    setError('');
    setStatus('');
    setConfirmDelete(false);
    setPendingAction(null);
    titleRef.current?.focus();
  }, []);

  const openNote = useCallback(async (id: string) => {
    setBusy(true);
    setError('');
    setStatus('');
    setConfirmDelete(false);
    setPendingAction(null);
    const result = await window.dashboard.call(token, 'notes.get', { id });
    if (result.ok) {
      const note = result.value as Note;
      setSelectedId(note.id);
      setLoadedNote(note);
      setTitle(note.title);
      setBody(note.body);
      focusNext.current = titleRef.current;
    } else {
      setError(en.loadFailed);
    }
    setBusy(false);
  }, [token]);

  function requestAction(action: PendingAction) {
    if (action.type === 'select' && action.id === selectedId) return;
    if (dirty) {
      setConfirmDelete(false);
      setPendingAction(action);
      return;
    }
    if (action.type === 'new') startNew();
    else void openNote(action.id);
  }

  function confirmDiscard() {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;
    if (action.type === 'new') startNew();
    else void openNote(action.id);
  }

  function cancelDiscard() {
    setPendingAction(null);
    titleRef.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    setConfirmDelete(false);
    setPendingAction(null);
    const result = loadedNote
      ? await window.dashboard.call(token, 'notes.update', {
        id: loadedNote.id,
        title,
        body,
        updated_at: loadedNote.updated_at,
      })
      : await window.dashboard.call(token, 'notes.add', { title, body });
    if (result.ok) {
      const saved = result.value as Note;
      setSelectedId(saved.id);
      setLoadedNote(saved);
      setTitle(saved.title);
      setBody(saved.body);
      setStatus(en.saved);
      await loadList();
      focusNext.current = titleRef.current;
    } else {
      setError(result.code === 'INVALID_INPUT' ? en.invalid : en.saveFailed);
    }
    setBusy(false);
  }

  async function remove() {
    if (!loadedNote) return;
    setBusy(true);
    setError('');
    setStatus('');
    const result = await window.dashboard.call(token, 'notes.remove', { id: loadedNote.id });
    if (result.ok) {
      setSelectedId(null);
      setLoadedNote(null);
      setTitle('');
      setBody('');
      setConfirmDelete(false);
      setPendingAction(null);
      setStatus(en.deleted);
      await loadList();
      focusNext.current = newButtonRef.current;
    } else {
      setError(en.deleteFailed);
    }
    setBusy(false);
  }

  return (
    <>
      <h1>{en.navigation}</h1>
      <div>
        <button
          ref={newButtonRef}
          type="button"
          disabled={busy}
          onClick={() => requestAction({ type: 'new' })}
        >
          {en.newNote}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {pendingAction && (
        <div role="alertdialog" aria-label={en.unsavedPrompt}>
          <p>{en.unsavedPrompt}</p>
          <button type="button" disabled={busy} onClick={confirmDiscard}>{en.discard}</button>
          <button ref={keepEditingRef} type="button" disabled={busy} onClick={cancelDiscard}>{en.keepEditing}</button>
        </div>
      )}
      <section aria-label={en.listLabel}>
        {notes === null && !error && <p role="status">{en.loading}</p>}
        {notes?.length === 0 && <p>{en.empty}</p>}
        {Boolean(notes?.length) && (
          <ul>
            {notes?.map(note => (
              <li key={note.id}>
                <button
                  type="button"
                  disabled={busy}
                  aria-current={note.id === selectedId ? 'true' : undefined}
                  onClick={() => requestAction({ type: 'select', id: note.id })}
                >
                  <span dir="auto">{note.title}</span>
                  {note.preview && <span dir="auto"> — {note.preview}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label={en.editorLabel}>
        <form onSubmit={event => void save(event)}>
          <div>
            <label htmlFor={titleId}>{en.title}</label>
            <input
              id={titleId}
              ref={titleRef}
              dir="auto"
              required
              maxLength={200}
              disabled={busy}
              value={title}
              onChange={event => setTitle(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={bodyId}>{en.body}</label>
            <textarea
              id={bodyId}
              dir="auto"
              maxLength={20000}
              rows={10}
              disabled={busy}
              value={body}
              onChange={event => setBody(event.target.value)}
            />
          </div>
          <div>
            <button type="submit" disabled={busy}>{en.save}</button>
            {loadedNote && !confirmDelete && (
              <button
                ref={deleteButtonRef}
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingAction(null);
                  setConfirmDelete(true);
                }}
              >
                {en.delete}
              </button>
            )}
          </div>
        </form>
        {loadedNote && confirmDelete && (
          <div role="alertdialog" aria-label={en.confirmDeletePrompt}>
            <p>{en.confirmDeletePrompt}</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
            >
              {en.confirmDelete}
            </button>
            <button
              ref={cancelDeleteRef}
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmDelete(false);
                deleteButtonRef.current?.focus();
              }}
            >
              {en.cancel}
            </button>
          </div>
        )}
      </section>
    </>
  );
}
