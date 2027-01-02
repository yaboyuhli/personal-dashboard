import { useWordSources, WordSourceSettings } from './word-sources.tsx';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { iconNames, type IconName } from '../shared/icons.ts';
import {
  liveChips, pasteWelcomeWords, welcomeLimit, welcomeModes, welcomeSchema, wordKinds, wordListSchema, wordModes, wordsOfDay,
  type WelcomeChip, type WelcomeEntry, type WelcomeList, type WelcomeSettings,
} from '../shared/welcome-day.ts';
import { Icon } from './icons.tsx';
import { useUnsaved } from './unsaved.ts';
import { chosenWords, describeChips, Orbit, WordOfDay, type WelcomePage } from './welcome.tsx';
import {
  chipLabels, welcomeModeLabels, welcomeSettingsText as t, welcomeText, wordKindLabels, wordModeLabels,
} from './welcome-text.ts';
import { welcomeWords } from './welcome-words.ts';
import './welcome-settings.css';

function replace<T>(items: T[], index: number, item: T) {
  return items.map((previous, position) => position === index ? item : previous);
}

function without<T>(items: T[], index: number) {
  return items.filter((_, position) => position !== index);
}

function move<T>(items: T[], index: number, offset: number) {
  const next = [...items];
  [next[index], next[index + offset]] = [next[index + offset], next[index]];
  return next;
}

function Order({ name, index, count, change, remove }: {
  name: string; index: number; count: number; change: (offset: number) => void; remove: () => void;
}) {
  return <div className="welcome-order">
    <button type="button" className="welcome-order-btn" aria-label={t.moveEarlier(name)} title={t.earlier}
      disabled={index === 0} onClick={() => change(-1)}><Icon name="chevron-left" /></button>
    <button type="button" className="welcome-order-btn" aria-label={t.moveLater(name)} title={t.later}
      disabled={index === count - 1} onClick={() => change(1)}><Icon name="chevron-right" /></button>
    <button type="button" className="welcome-order-btn" aria-label={t.removeNamed(name)} title={t.remove}
      onClick={remove}><Icon name="close" /></button>
  </div>;
}

function chipIcon(chip: WelcomeChip, pages: readonly WelcomePage[]): IconName {
  if (chip.kind === 'custom') return chip.icon;
  if (chip.kind === 'page') return pages.find(page => page.id === chip.page)?.icon ?? 'home';
  return chipLabels[chip.kind].icon;
}

function firstLine(text: string) {
  const line = text.trim().split(/\r\n?|\n/, 1)[0] ?? '';
  return line.length > 72 ? line.slice(0, 72) + '…' : line;
}

function ListEditor({ list, paste, onPasteChange, checkSize, update, remove }: {
  list: WelcomeList;
  paste: string;
  onPasteChange: (text: string) => void;
  checkSize: (next: WelcomeList) => boolean;
  update: (next: WelcomeList) => void;
  remove: () => void;
}) {
  const [entryIndex, setEntryIndex] = useState<number | null>(list.entries.length ? 0 : null);
  const [showPaste, setShowPaste] = useState(Boolean(paste.trim()));
  const [error, setError] = useState('');
  const activeIndex = entryIndex !== null && entryIndex < list.entries.length ? entryIndex : null;
  const entry = activeIndex !== null ? list.entries[activeIndex] : undefined;
  const full = list.entries.length >= 500;

  function add(entries: WelcomeEntry[], fromPaste = false) {
    const next = { ...list, entries: [...list.entries, ...entries] };
    if (next.entries.length > 500) {
      setError(t.tooManyTexts(next.entries.length));
      return;
    }
    if (fromPaste) {
      if (!checkSize(next)) {
        setError(t.tooLarge);
        return;
      }
      const checked = wordListSchema.safeParse(next);
      if (!checked.success) {
        setError(checked.error.issues[0].message);
        return;
      }
    }
    setEntryIndex(list.entries.length);
    update(next);
    if (fromPaste) {
      onPasteChange('');
      setShowPaste(false);
    }
    setError('');
  }

  function changeEntry(next: WelcomeEntry) {
    if (activeIndex === null) return;
    update({ ...list, entries: replace(list.entries, activeIndex, next) });
  }

  return <div className="welcome-list-editor">
    <div className="welcome-list-meta">
      <label>{t.listName}<input maxLength={80} value={list.name}
        onChange={event => update({ ...list, name: event.target.value })} /></label>
      <label>{t.kind}<select value={list.kind} onChange={event => {
        const kind = event.target.value as WelcomeList['kind'];
        update({
          ...list,
          kind,
          entries: kind === 'hadith' ? list.entries : list.entries.map(({ grading: _grading, ...word }) => word),
        });
      }}>{wordKinds.map(kind => <option key={kind} value={kind}>{wordKindLabels[kind]}</option>)}</select></label>
      <button type="button" className="welcome-list-remove" onClick={remove}>{t.removeList}</button>
    </div>

    <div className="welcome-text-list-head">
      <span className="welcome-sublabel">{t.texts}</span>
      <div className="welcome-text-list-actions">
        <button type="button" disabled={full} onClick={() => add([{ text: '' }])}>
          <Icon name="plus" />{t.addText}
        </button>
        <button type="button" aria-expanded={showPaste} onClick={() => setShowPaste(open => !open)}>
          {t.pasteMany}
        </button>
        {full && <span className="welcome-muted">{t.listFull}</span>}
      </div>
    </div>

    {showPaste && <div className="welcome-paste-box">
      <label>{t.pasteLabel}
        <textarea value={paste} onChange={event => { onPasteChange(event.target.value); setError(''); }} />
      </label>
      <div className="welcome-paste-actions">
        <button type="button" disabled={!paste.trim() || full}
          onClick={() => add(pasteWelcomeWords(paste), true)}>{t.addPasted}</button>
        {full && <span className="welcome-muted">{t.listFull}</span>}
        {error && <p role="alert" className="welcome-paste-error">{error}</p>}
      </div>
    </div>}

    {list.entries.length === 0 ? <p className="welcome-muted">{t.noText}</p> : <ul className="welcome-text-items">
      {list.entries.map((word, index) => <li key={index}>
        <button
          type="button"
          className="welcome-text-item-btn"
          aria-pressed={activeIndex === index}
          onClick={() => setEntryIndex(activeIndex === index ? null : index)}
        >{firstLine(word.text) || t.newText}</button>
      </li>)}
    </ul>}

    {entry && activeIndex !== null && <fieldset className="welcome-text-fields">
      <legend>{t.editText}</legend>
      <label>{t.text}<textarea dir="auto" maxLength={12000} value={entry.text}
        onChange={event => changeEntry({ ...entry, text: event.target.value })} /></label>
      <div className="welcome-text-meta-grid">
        <label>{t.author}<input dir="auto" maxLength={240} value={entry.author ?? ''}
          onChange={event => changeEntry({ ...entry, author: event.target.value })} /></label>
        <label>{list.kind === 'hadith' ? t.requiredSource : t.source}<input dir="auto" maxLength={1000} value={entry.source ?? ''}
          onChange={event => changeEntry({ ...entry, source: event.target.value })} /></label>
        {list.kind === 'hadith' && <label>{t.grading}<input dir="auto" maxLength={240} value={entry.grading ?? ''}
          onChange={event => changeEntry({ ...entry, grading: event.target.value })} /></label>}
      </div>
      <Order name={t.textItemName(activeIndex + 1)} index={activeIndex} count={list.entries.length} change={offset => {
        update({ ...list, entries: move(list.entries, activeIndex, offset) });
        setEntryIndex(activeIndex + offset);
      }} remove={() => {
        update({ ...list, entries: without(list.entries, activeIndex) });
        setEntryIndex(list.entries.length <= 1 ? null : Math.max(0, Math.min(activeIndex, list.entries.length - 2)));
      }} />
    </fieldset>}

    {!showPaste && error && <p role="alert">{error}</p>}
  </div>;
}

export function WelcomeSettingsSection({ value, token, name, pages, onSaved, disabled, focusWords }: {
  value: WelcomeSettings;
  token: string;
  name: string;
  pages: readonly WelcomePage[];
  onSaved: (settings: WelcomeSettings) => void;
  disabled: boolean;
  focusWords: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [editingList, setEditingList] = useState<number | null>(null);
  const [pastes, setPastes] = useState<Record<number, string>>({});
  const [addingItem, setAddingItem] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const wordsHeading = useRef<HTMLLegendElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  const hasPendingPaste = Object.values(pastes).some(text => !!text.trim());
  useUnsaved(dirty || hasPendingPaste);
  useLayoutEffect(() => {
    if (focusWords) wordsHeading.current?.focus();
  }, [focusWords]);
  const entries = chosenWords(draft);
  const now = new Date();
  const preview = useWordSources(token).state.words[0] ?? (draft.words === 'one a day' ? wordsOfDay(entries, now) : entries[0]);

  function update(next: WelcomeSettings) {
    setDraft(next);
    setError('');
    setMessage('');
  }

  function discard() {
    setDraft(value);
    setPastes({});
    setEditingList(null);
    setAddingItem(false);
    setError('');
    setMessage('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || saving || disabled) return;
    const checked = welcomeSchema.safeParse(draft);
    if (!checked.success) {
      setError(checked.error.issues[0].message);
      return;
    }
    setSaving(true);
    try {
      const result = await window.dashboard.saveWelcomeSettings(token, checked.data);
      if (result.ok) {
        setDraft(checked.data);
        onSaved(checked.data);
        setMessage(t.saved);
      } else setError(t.saveError);
    } catch {
      setError(t.saveError);
    } finally {
      setSaving(false);
    }
  }

  function defaultChip(kind: WelcomeChip['kind']): WelcomeChip {
    if (kind === 'page') return { kind, page: pages[0].id };
    if (kind === 'custom') return { kind, text: '', icon: 'sparkles' };
    return { kind };
  }

  function addOrbitItem(item: WelcomeChip) {
    if (draft.orbit.length >= 8) return;
    update({ ...draft, orbit: [...draft.orbit, item] });
    setAddingItem(false);
  }

  return <section aria-labelledby="welcome-settings-heading" className="welcome-editor">
    <h2 id="welcome-settings-heading">{welcomeText.title}</h2>
    <div className="welcome-editor-layout">
      <form className="welcome-editor-form" data-dirty={dirty || undefined} onSubmit={event => void save(event)}>
        <fieldset disabled={disabled || saving} className="welcome-editor-fieldset">
          <legend className="welcome-sr-only">{t.form}</legend>

          <fieldset className="welcome-editor-group">
            <legend>{t.frequency}</legend>
            <div className="welcome-segmented" role="group" aria-label={t.frequency}>
              {welcomeModes.map(mode => <button
                key={mode}
                type="button"
                aria-pressed={draft.mode === mode}
                onClick={() => update({ ...draft, mode })}
              >{welcomeModeLabels[mode]}</button>)}
            </div>
          </fieldset>

          <fieldset className="welcome-editor-group">
            <legend>{t.orbit}</legend>
            <div className="welcome-orbit-rows">
              {draft.orbit.map((chip, index) => {
                const change = (next: WelcomeChip) => update({ ...draft, orbit: replace(draft.orbit, index, next) });
                return <div key={index} className="welcome-orbit-row">
                  <span className="welcome-orbit-row-icon"><Icon name={chipIcon(chip, pages)} /></span>
                  <div className="welcome-orbit-row-fields">
                    <select aria-label={t.itemType} value={chip.kind}
                      onChange={event => change(defaultChip(event.target.value as WelcomeChip['kind']))}>
                      {liveChips.map(kind => <option key={kind} value={kind}>{chipLabels[kind].label}</option>)}
                      <option value="page">{t.pageChoice}</option>
                      <option value="custom">{t.customChoice}</option>
                    </select>
                    {chip.kind === 'page' && <select aria-label={t.page} value={chip.page}
                      onChange={event => change({ ...chip, page: event.target.value })}>
                      {!pages.some(page => page.id === chip.page) && <option value={chip.page}>{chip.page}</option>}
                      {pages.map(page => <option key={page.id} value={page.id}>{page.label}</option>)}
                    </select>}
                    {chip.kind === 'custom' && <>
                      <input aria-label={t.shortWords} placeholder={t.shortWords} dir="auto" maxLength={40} value={chip.text}
                        onChange={event => change({ ...chip, text: event.target.value })} />
                      <select aria-label={t.icon} value={chip.icon}
                        onChange={event => change({ ...chip, icon: event.target.value as IconName })}>
                        {iconNames.map(icon => <option key={icon} value={icon}>{icon}</option>)}
                      </select>
                    </>}
                  </div>
                  <Order name={t.chipName(index + 1)} index={index} count={draft.orbit.length}
                    change={offset => update({ ...draft, orbit: move(draft.orbit, index, offset) })}
                    remove={() => update({ ...draft, orbit: without(draft.orbit, index) })} />
                </div>;
              })}
            </div>

            <div className="welcome-add-wrap">
              <button type="button" disabled={draft.orbit.length >= 8} aria-expanded={addingItem}
                onClick={() => setAddingItem(open => !open)}>
                <Icon name="plus" />{t.addItem}
              </button>
              {addingItem && draft.orbit.length < 8 && <div className="welcome-add-picker">
                <div className="welcome-add-group">
                  <span className="welcome-sublabel">{t.liveValues}</span>
                  <div className="welcome-add-choices">
                    {liveChips.map(kind => <button key={kind} type="button" className="welcome-choice-pill"
                      onClick={() => addOrbitItem({ kind })}>
                      <Icon name={chipLabels[kind].icon} />{chipLabels[kind].label}
                    </button>)}
                  </div>
                </div>
                <div className="welcome-add-group">
                  <span className="welcome-sublabel">{t.pages}</span>
                  <div className="welcome-add-choices">
                    {pages.map(page => <button key={page.id} type="button" className="welcome-choice-pill"
                      onClick={() => addOrbitItem({ kind: 'page', page: page.id })}>
                      <Icon name={page.icon} />{page.label}
                    </button>)}
                  </div>
                </div>
                <div className="welcome-add-group">
                  <span className="welcome-sublabel">{t.customChoice}</span>
                  <div className="welcome-add-choices">
                    <button type="button" className="welcome-choice-pill"
                      onClick={() => addOrbitItem({ kind: 'custom', text: '', icon: 'sparkles' })}>
                      <Icon name="sparkles" />{t.customChoice}
                    </button>
                  </div>
                </div>
              </div>}
            </div>
          </fieldset>

          <fieldset className="welcome-editor-group">
            <legend ref={wordsHeading} tabIndex={-1}>{t.words}</legend>
            <div className="welcome-segmented" role="group" aria-label={t.wordFrequency}>
              {wordModes.map(mode => <button
                key={mode}
                type="button"
                aria-pressed={draft.words === mode}
                onClick={() => update({ ...draft, words: mode })}
              >{wordModeLabels[mode]}</button>)}
            </div>

            <div className="welcome-word-lists">
              {welcomeWords.filter(list => list.enabled).map(list => {
                const enabled = !draft.hiddenBuiltIns.includes(list.name);
                return <div key={list.name} className="welcome-list-row">
                  <input
                    type="checkbox"
                    role="switch"
                    className="welcome-switch"
                    aria-label={t.useList(list.name)}
                    checked={enabled}
                    onChange={event => update({
                      ...draft,
                      hiddenBuiltIns: event.target.checked
                        ? draft.hiddenBuiltIns.filter(item => item !== list.name)
                        : [...draft.hiddenBuiltIns, list.name],
                    })}
                  />
                  <div className="welcome-list-info">
                    <span className="welcome-list-name">{list.name}</span>
                    <span className="welcome-list-sub">{wordKindLabels[list.kind]} · {t.textCount(list.entries.length)}</span>
                  </div>
                </div>;
              })}

              {draft.lists.map((list, index) => {
                const isEditing = editingList === index;
                const displayName = list.name || t.unnamedList;
                return <div key={index} className="welcome-list-block">
                  <div className="welcome-list-row">
                    <input
                      type="checkbox"
                      role="switch"
                      className="welcome-switch"
                      aria-label={t.useList(displayName)}
                      checked={list.enabled}
                      onChange={event => update({
                        ...draft,
                        lists: replace(draft.lists, index, { ...list, enabled: event.target.checked }),
                      })}
                    />
                    <div className="welcome-list-info">
                      <span className="welcome-list-name">{displayName}</span>
                      <span className="welcome-list-sub">{wordKindLabels[list.kind]} · {t.textCount(list.entries.length)}</span>
                    </div>
                    <button type="button" className="welcome-list-edit-btn" aria-expanded={isEditing}
                      onClick={() => setEditingList(isEditing ? null : index)}>
                      {isEditing ? t.doneEditing : t.edit}
                    </button>
                  </div>
                  {isEditing && <ListEditor
                    key={`list-${index}-${draft.lists.length}`}
                    list={list}
                    paste={pastes[index] ?? ''}
                    onPasteChange={text => setPastes(prev => ({ ...prev, [index]: text }))}
                    checkSize={next => new TextEncoder().encode(JSON.stringify({
                      ...draft,
                      lists: replace(draft.lists, index, next),
                    })).length <= welcomeLimit}
                    update={next => update({ ...draft, lists: replace(draft.lists, index, next) })}
                    remove={() => {
                      update({ ...draft, lists: without(draft.lists, index) });
                      setPastes(prev => {
                        const nextPastes: Record<number, string> = {};
                        for (const [key, val] of Object.entries(prev)) {
                          const i = Number(key);
                          if (i < index) nextPastes[i] = val;
                          else if (i > index) nextPastes[i - 1] = val;
                        }
                        return nextPastes;
                      });
                      setEditingList(null);
                    }}
                  />}
                </div>;
              })}
            </div>

            <button type="button" disabled={draft.lists.length >= 30} onClick={() => {
              const nextIndex = draft.lists.length;
              update({ ...draft, lists: [...draft.lists, { name: t.newList, kind: 'quote', enabled: true, entries: [] }] });
              setEditingList(nextIndex);
            }}><Icon name="plus" />{t.addList}</button>
            <WordSourceSettings token={token} disabled={disabled} />
          </fieldset>

          {dirty && <div className="welcome-save-bar">
            <span className="welcome-save-note">{t.unsavedChanges}</span>
            <div className="welcome-save-actions">
              <button type="button" onClick={discard}>{t.discard}</button>
              <button type="submit" className="button-primary">{t.save}</button>
            </div>
          </div>}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </form>

      <aside className="welcome-preview" aria-label={t.preview}>
        <Orbit name={name} now={now} chips={describeChips(draft, pages)} preview />
        {preview && <WordOfDay entry={preview} />}
      </aside>
    </div>
  </section>;
}
