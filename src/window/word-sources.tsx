import { useEffect, useId, useRef, useState } from 'react';
import {
  connectionSchema, isArabicConnection, readyWordChoices, wordShowModes,
  type ReadyWordChoice, type WordConnection, type WordNumbers, type WordPreview,
  type WordShow, type WordSourceAction, type WordSourceResult, type WordSourceRow,
} from '../shared/word-sources.ts';
import { shouldWelcome } from '../shared/welcome-day.ts';
import { Icon } from './icons.tsx';
import { openDialogFromTrigger } from './useGlide.ts';
import { WordOfDay } from './welcome.tsx';
import { wordSourcesText as t } from './word-sources-text.ts';

export function decodedAddress(address: string) {
  try { return decodeURIComponent(address); } catch { return address; }
}

export function formatLastText(iso?: string): string {
  if (!iso) return t.neverWorked;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return t.neverWorked;
  const now = new Date();
  const today = shouldWelcome(undefined, now).day;
  const yesterday = shouldWelcome(undefined, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)).day;
  const day = shouldWelcome(undefined, date).day;
  const timeText = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (day === today) return t.lastTextToday(timeText);
  if (day === yesterday) return t.lastTextYesterday(timeText);
  return t.lastTextDate(date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
}

export function useWordSources(token: string) {
  const [state, setState] = useState<WordSourceResult>({ rows: [], draft: null, words: [] });
  const request = useRef(0);
  async function act(action: WordSourceAction): Promise<WordSourceResult | null> {
    const sequence = ++request.current;
    const result = await window.dashboard.wordSource(token, action);
    const latest = sequence === request.current;
    if (result.ok) {
      if (latest) setState(result.value);
      return result.value; // a newer read must not hide the answer from whoever asked
    }
    if (latest) setState(previous => ({ ...previous, problem: t.checkFailed }));
    return null;
  }
  useEffect(() => {
    void act({ type: 'read' });
    const stop = window.dashboard.onDataChanged(id => { if (id === 'word-sources') void act({ type: 'read' }); });
    return () => { request.current++; stop(); };
  }, [token]);
  return { state, act };
}

function AddressSummary({ address, numbers }: { address: string; numbers?: WordNumbers }) {
  const decoded = decodedAddress(address);
  return <div className="word-source-address">
    <p className="word-source-address-line">{decoded}</p>
    {decoded !== address && <p className="word-source-address-line">{t.exactAddress}: {address}</p>}
    {numbers && <p className="word-source-address-line">{t.numbersRange(numbers)}</p>}
  </div>;
}

export function WordApprovalDetails({ operation, input }: { operation: string; input: unknown }) {
  const record = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const connection = operation === 'words.draft' && record.connection && typeof record.connection === 'object'
    ? record.connection as Record<string, unknown>
    : null;
  const address = typeof (connection?.address ?? record.address) === 'string'
    ? String(connection?.address ?? record.address)
    : '';
  const rawNumbers = connection?.numbers ?? record.numbers;
  const numbers = rawNumbers && typeof rawNumbers === 'object' &&
    typeof (rawNumbers as Record<string, unknown>).min === 'number' &&
    typeof (rawNumbers as Record<string, unknown>).max === 'number'
    ? rawNumbers as WordNumbers
    : undefined;
  const name = typeof connection?.name === 'string' ? connection.name : undefined;

  return <div className="word-approval-details">
    <p>{operation === 'words.try' ? t.approvalTry : t.approvalDraft(name)}</p>
    {address && <AddressSummary address={address} numbers={numbers} />}
  </div>;
}

function LanguageControl({ connection, value, disabled, onChange }: {
  connection: WordConnection;
  value: WordShow;
  disabled?: boolean;
  onChange: (show: WordShow) => void;
}) {
  if (!connection.paths.original) return null;
  const arabic = isArabicConnection(connection);
  const labels: Record<WordShow, string> = {
    translation: arabic ? t.english : t.translation,
    original: arabic ? t.arabic : t.original,
    both: t.both,
  };
  return <div className="welcome-segmented" role="group" aria-label={t.language}>
    {wordShowModes.map(mode => <button key={mode} type="button" aria-pressed={value === mode}
      disabled={disabled} onClick={() => onChange(mode)}>{labels[mode]}</button>)}
  </div>;
}

function WordPreviewBody({ preview, show }: { preview: WordPreview; show?: WordShow }) {
  const effectiveShow = show ?? preview.connection.show;
  return <div className="word-preview-body">
    <div className="word-preview-stage">
      <WordOfDay entry={{
        kind: preview.connection.kind,
        ...preview.example,
        ...(effectiveShow ? { show: effectiveShow } : {}),
        ...(isArabicConnection(preview.connection) ? { originalLang: 'ar' } : {}),
      }} />
    </div>
    <p className="word-preview-note">
      {preview.connection.frequency === 'one a day' ? t.askOnceADay : t.askEveryStart}
    </p>
    <AddressSummary address={preview.connection.address} numbers={preview.connection.numbers} />
  </div>;
}

export function WordSourcePreview({ token }: { token: string }) {
  const { state, act } = useWordSources(token);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const draft = state.draft;
  useEffect(() => {
    if (draft && !dialog.current?.open) openDialogFromTrigger(dialog.current);
    if (!draft && dialog.current?.open) dialog.current.close();
  }, [draft]);
  return <dialog ref={dialog} className="word-source-dialog" aria-label={t.previewTitle} aria-labelledby={draft ? titleId : undefined}
    onCancel={event => {
      event.preventDefault();
      if (draft) void act({ type: 'dismiss', id: draft.id });
    }}>
    {draft && <>
      <h2 id={titleId}>{draft.connection.name}</h2>
      <WordPreviewBody preview={draft} />
      {state.problem && <p role="alert">{state.problem}</p>}
      <div className="word-source-dialog-actions">
        <button type="button" onClick={() => void act({ type: 'dismiss', id: draft.id })}>{t.cancel}</button>
        <button type="button" className="button-primary" onClick={() => void act({ type: 'use', id: draft.id })}>{t.useThis}</button>
      </div>
    </>}
  </dialog>;
}

function SourcePickerDialog({ token, open, onClose, act }: {
  token: string;
  open: boolean;
  onClose: () => void;
  act: (action: WordSourceAction) => Promise<WordSourceResult | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const generation = useRef(0);
  const [selected, setSelected] = useState<ReadyWordChoice | null>(null);
  const [sample, setSample] = useState<WordPreview | null>(null);
  const [show, setShow] = useState<WordShow>('both');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [permissionOn, setPermissionOn] = useState<boolean | null>(null);

  useEffect(() => {
    const gen = ++generation.current;
    if (open) {
      openDialogFromTrigger(dialog.current);
      setSelected(null);
      setSample(null);
      setError('');
      setLoading(false);
      void window.dashboard.listPermissions(token).then(result => {
        if (gen === generation.current && result.ok) {
          setPermissionOn(result.value.some(item => item.name === 'words.setup' && item.granted));
        }
      });
    } else if (dialog.current?.open) {
      dialog.current.close();
    }
  }, [open, token]);

  async function fetchSample(choice: ReadyWordChoice, nextShow: WordShow = choice.connection.show ?? 'both') {
    const gen = ++generation.current;
    setSelected(choice);
    setShow(nextShow);
    setLoading(true);
    setError('');
    const connection = choice.connection.paths.original ? { ...choice.connection, show: nextShow } : choice.connection;
    const result = await act({ type: 'sample', connection });
    if (gen !== generation.current) return;
    setLoading(false);
    if (result?.sample) {
      setSample(result.sample);
    } else {
      setSample(null);
      setError(result?.problem || t.checkFailed);
    }
  }

  async function accept() {
    if (!sample) return;
    const gen = ++generation.current;
    setLoading(true);
    const result = await act({
      type: 'use',
      id: sample.id,
      ...(sample.connection.paths.original ? { show } : {}),
    });
    if (gen !== generation.current) return;
    setLoading(false);
    if (result?.problem) {
      setError(result.problem);
    } else {
      onClose();
    }
  }

  function back() {
    generation.current++;
    if (sample) void act({ type: 'dismiss', id: sample.id });
    setSelected(null);
    setSample(null);
    setLoading(false);
    setError('');
  }

  const hadithChoices = readyWordChoices.filter(choice => choice.group === 'hadith');
  const quoteChoices = readyWordChoices.filter(choice => choice.group === 'quotes');

  return <dialog ref={dialog} className="word-source-dialog word-picker-dialog" aria-labelledby={titleId}
    onCancel={event => {
      event.preventDefault();
      if (sample) void act({ type: 'dismiss', id: sample.id });
      onClose();
    }}>
    <h2 id={titleId}>{selected ? selected.title : t.pickerTitle}</h2>

    {!selected && <>
      <div className="word-picker-groups">
        <section className="word-picker-group">
          <h3>{t.groups.hadith}</h3>
          <div className="word-picker-grid">
            {hadithChoices.map(choice => <button key={choice.id} type="button" className="word-picker-card"
              onClick={() => void fetchSample(choice)}>
              <span className="word-picker-card-title">{choice.title}</span>
              <span className="word-picker-card-sub">{choice.subtitle}</span>
              <span className="word-picker-card-line">{choice.line}</span>
            </button>)}
          </div>
        </section>

        <section className="word-picker-group">
          <h3>{t.groups.quotes}</h3>
          <div className="word-picker-grid">
            {quoteChoices.map(choice => <button key={choice.id} type="button" className="word-picker-card"
              onClick={() => void fetchSample(choice)}>
              <span className="word-picker-card-title">{choice.title}</span>
              <span className="word-picker-card-sub">{choice.subtitle}</span>
              <span className="word-picker-card-line">{choice.line}</span>
            </button>)}
          </div>
        </section>
      </div>

      <div className="word-picker-footer">
        <p className="word-picker-assistant-note">{t.wantSomethingElse}</p>
        {permissionOn === false && <p className="word-picker-permission-note">{t.permissionOffNote}</p>}
        <div className="word-source-dialog-actions">
          <button type="button" onClick={() => {
            onClose();
            window.dispatchEvent(new CustomEvent('dashboard:ask-assistant', {
              detail: { text: t.askAssistantPrompt },
            }));
          }}>{t.askAssistantButton}</button>
          <button type="button" onClick={onClose}>{t.close}</button>
        </div>
      </div>
    </>}

    {selected && <>
      {loading && <p role="status" className="word-picker-status">{t.loadingExample}</p>}
      {!loading && sample && <>
        <LanguageControl connection={sample.connection} value={show} onChange={setShow} />
        <WordPreviewBody preview={sample} show={show} />
      </>}
      {!loading && error && <p role="alert">{error}</p>}
      <div className="word-source-dialog-actions">
        <button type="button" disabled={loading} onClick={back}>{t.back}</button>
        {!loading && error && <button type="button" onClick={() => void fetchSample(selected, show)}>{t.tryAgain}</button>}
        {!loading && sample && <>
          <button type="button" onClick={() => void fetchSample(selected, show)}>{t.anotherExample}</button>
          <button type="button" className="button-primary" onClick={() => void accept()}>{t.useThis}</button>
        </>}
      </div>
    </>}
  </dialog>;
}

function SourceRowEditor({ row, disabled, act, onRemoved }: {
  row: WordSourceRow;
  disabled: boolean;
  act: (action: WordSourceAction) => Promise<WordSourceResult | null>;
  onRemoved: () => void;
}) {
  const [name, setName] = useState(row.connection.name);
  const [jsonValue, setJsonValue] = useState(() => JSON.stringify(row.connection, null, 2));
  const savedName = useRef(row.connection.name);
  const savedJson = useRef(JSON.stringify(row.connection, null, 2));
  const nameTouched = useRef(false);
  const jsonTouched = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (row.connection.name !== savedName.current) {
      savedName.current = row.connection.name;
      if (!nameTouched.current) setName(row.connection.name);
    }
    const nextJson = JSON.stringify(row.connection, null, 2);
    if (nextJson !== savedJson.current) {
      savedJson.current = nextJson;
      if (!jsonTouched.current) setJsonValue(nextJson);
    }
  }, [row.connection]);

  const nameChanged = name.trim() !== row.connection.name && name.trim().length > 0;

  async function saveMeta(nextName: string, nextFrequency: WordConnection['frequency'], nextShow?: WordShow) {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    setError('');
    setBusy(true);
    const result = await act({
      type: 'update',
      id: row.id,
      name: trimmed,
      frequency: nextFrequency,
      ...(nextShow !== undefined ? { show: nextShow } : {}),
    });
    setBusy(false);
    if (result?.problem) setError(result.problem);
    else nameTouched.current = false;
  }

  async function refreshNow() {
    setError('');
    setRefreshing(true);
    const result = await act({ type: 'refreshNow', id: row.id });
    setRefreshing(false);
    if (result?.problem) setError(result.problem);
  }

  async function previewJson() {
    setError('');
    let raw: unknown;
    try { raw = JSON.parse(jsonValue); } catch { setError(t.invalidJson); return; }
    const checked = connectionSchema.safeParse(raw);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      const field = issue.path.length ? issue.path.join('.') : 'connection';
      setError(`${field}: ${issue.message}`);
      return;
    }
    setBusy(true);
    const result = await act({ type: 'preview', connection: checked.data, editing: row.id });
    setBusy(false);
    if (result?.problem) setError(result.problem);
    else jsonTouched.current = false;
  }

  return <div className="welcome-list-editor">
    <div className="welcome-list-meta">
      <label>{t.sourceName}<input maxLength={80} value={name} disabled={disabled || busy}
        onChange={event => { nameTouched.current = true; setName(event.target.value); }}
        onBlur={() => { if (nameChanged) void saveMeta(name, row.connection.frequency); }} /></label>
      {nameChanged && <button type="button" disabled={disabled || busy}
        onClick={() => void saveMeta(name, row.connection.frequency)}>{t.saveName}</button>}
    </div>

    <div className="word-source-editor-row">
      <div className="welcome-segmented" role="group" aria-label={t.frequency}>
        <button type="button" aria-pressed={row.connection.frequency === 'one a day'} disabled={disabled || busy}
          onClick={() => void saveMeta(name || row.connection.name, 'one a day')}>{t.onceADay}</button>
        <button type="button" aria-pressed={row.connection.frequency === 'new at every start'} disabled={disabled || busy}
          onClick={() => void saveMeta(name || row.connection.name, 'new at every start')}>{t.everyStart}</button>
      </div>
      <LanguageControl connection={row.connection} value={row.connection.show ?? 'both'} disabled={disabled || busy}
        onChange={nextShow => void saveMeta(name || row.connection.name, row.connection.frequency, nextShow)} />
      <div className="word-source-editor-actions">
        <button type="button" disabled={disabled || refreshing || busy} onClick={() => void refreshNow()}>
          {refreshing ? t.gettingNewText : t.getNewText}
        </button>
        <button type="button" className="welcome-list-remove" disabled={disabled || busy} onClick={() => {
          void act({ type: 'delete', id: row.id });
          onRemoved();
        }}>{t.remove}</button>
      </div>
    </div>

    <details className="word-source-advanced">
      <summary>{t.advanced}</summary>
      <div className="word-source-advanced-body">
        <label>{t.connectionSettings}<textarea rows={12} value={jsonValue} disabled={disabled || busy}
          onChange={event => { jsonTouched.current = true; setJsonValue(event.target.value); }} /></label>
        <p className="welcome-muted">{t.previewNote}</p>
        <button type="button" disabled={disabled || busy} onClick={() => void previewJson()}>{t.previewSource}</button>
      </div>
    </details>

    {error && <p role="alert">{error}</p>}
  </div>;
}

export function WordSourceSettings({ token, disabled }: { token: string; disabled: boolean }) {
  const { state, act } = useWordSources(token);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  return <>
    {state.rows.length > 0 && <div className="welcome-word-lists">
      {state.rows.map(row => {
        const isEditing = editingId === row.id;
        return <div key={row.id} className="welcome-list-block">
          <div className="welcome-list-row">
            <input
              type="checkbox"
              role="switch"
              className="welcome-switch"
              aria-label={t.useSource(row.connection.name)}
              checked={row.enabled}
              disabled={disabled}
              onChange={event => void act({ type: 'toggle', id: row.id, enabled: event.target.checked })}
            />
            <div className="welcome-list-info">
              <span className="welcome-list-name">{row.connection.name}</span>
              <span className="welcome-list-sub">
                {row.connection.credit} · {row.error ? row.error : formatLastText(row.lastWorked)}
              </span>
            </div>
            <button type="button" className="welcome-list-edit-btn" aria-expanded={isEditing} disabled={disabled}
              onClick={() => setEditingId(isEditing ? null : row.id)}>
              {isEditing ? t.done : t.edit}
            </button>
          </div>
          {isEditing && <SourceRowEditor row={row} disabled={disabled} act={act} onRemoved={() => setEditingId(null)} />}
        </div>;
      })}
    </div>}

    <button type="button" disabled={disabled || state.rows.length >= 30} onClick={() => setPickerOpen(true)}>
      <Icon name="plus" />{t.addSource}
    </button>

    <SourcePickerDialog token={token} open={pickerOpen} onClose={() => setPickerOpen(false)} act={act} />
  </>;
}
