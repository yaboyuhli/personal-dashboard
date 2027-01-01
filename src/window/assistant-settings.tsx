import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  assistantNameLimit, assistantSchema, assistantStyles, assistantWishesLimit, type AssistantSettings,
} from '../shared/assistant.ts';
import t from './assistant-text.ts';
import { useUnsaved } from './unsaved.ts';

export function AssistantSettingsSection({ token, value, onSaved, disabled }: {
  token: string;
  value: AssistantSettings;
  onSaved: (next: AssistantSettings) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const baseRef = useRef(value);

  useEffect(() => {
    const base = baseRef.current;
    if (draft.name === base.name && draft.style === base.style && draft.wishes === base.wishes) {
      setDraft(value);
    }
    baseRef.current = value;
  }, [value, draft.name, draft.style, draft.wishes]);

  const dirty = draft.name !== value.name || draft.style !== value.style || draft.wishes !== value.wishes;
  const locked = disabled || saving;
  useUnsaved(dirty);

  function update(next: AssistantSettings) {
    setDraft(next);
    setError('');
    setStatus('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !dirty) return;
    const parsed = assistantSchema.safeParse(draft);
    if (!parsed.success) {
      setError(t.invalid);
      return;
    }
    setSaving(true);
    setError('');
    setStatus('');
    const result = await window.dashboard.saveAssistant(token, parsed.data);
    if (result.ok) {
      setDraft(result.value);
      baseRef.current = result.value;
      onSaved(result.value);
      setStatus(t.saved);
    } else {
      setError(t.saveError);
    }
    setSaving(false);
  }

  return (
    <section aria-labelledby="assistant-settings-heading">
      <h2 id="assistant-settings-heading">{t.title}</h2>
      <form onSubmit={event => void save(event)}>
        <label>
          {t.name}
          <input type="text" required maxLength={assistantNameLimit} disabled={locked} value={draft.name}
            onChange={event => update({ ...draft, name: event.target.value })} />
        </label>
        <label>
          {t.style}
          <select disabled={locked} value={draft.style} onChange={event => {
            const style = assistantStyles.find(option => option === event.target.value);
            if (style) update({ ...draft, style });
          }}>
            {assistantStyles.map(option => <option key={option} value={option}>{t.styles[option]}</option>)}
          </select>
        </label>
        <label>
          {t.wishes}
          <textarea maxLength={assistantWishesLimit} placeholder={t.wishesPlaceholder} disabled={locked}
            value={draft.wishes} onChange={event => update({ ...draft, wishes: event.target.value })} />
        </label>
        <p>{t.privacyNote}</p>
        <button type="submit" className="button-primary" disabled={locked || !dirty}>{t.save}</button>
      </form>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
