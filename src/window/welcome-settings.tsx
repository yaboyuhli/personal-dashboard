import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { iconNames, type IconName } from '../shared/icons.ts';
import {
  liveChips, pasteWelcomeWords, welcomeModes, welcomeSchema, wordKinds, wordListSchema, wordModes, wordsOfDay,
  type WelcomeChip, type WelcomeEntry, type WelcomeList, type WelcomeSettings,
} from '../shared/welcome-day.ts';
import { useUnsaved } from './unsaved.ts';
import { chosenWords, describeChips, Orbit, WordOfDay, type WelcomePage } from './welcome.tsx';
import { chipLabels, welcomeSettingsText as t, welcomeText } from './welcome-text.ts';
import { welcomeWords } from './welcome-words.ts';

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
    <button type="button" aria-label={t.moveEarlier(name)} disabled={index === 0} onClick={() => change(-1)}>{t.earlier}</button>
    <button type="button" aria-label={t.moveLater(name)} disabled={index === count - 1} onClick={() => change(1)}>{t.later}</button>
    <button type="button" aria-label={t.removeNamed(name)} onClick={remove}>{t.remove}</button>
  </div>;
}

function ListEditor({ list, update }: { list: WelcomeList; update: (next: WelcomeList) => void }) {
  const [entryIndex, setEntryIndex] = useState(0);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  useUnsaved(!!paste.trim());
  const entry = list.entries[entryIndex];

  function add(entries: WelcomeEntry[], fromPaste = false) {
    const next = { ...list, entries: [...list.entries, ...entries] };
    if (fromPaste) {
      const checked = wordListSchema.safeParse(next);
      if (!checked.success) {
        setError(checked.error.issues[0].message);
        return;
      }
    }
    setEntryIndex(list.entries.length);
    update(next);
    setPaste('');
    setError('');
  }

  function changeEntry(next: WelcomeEntry) {
    update({ ...list, entries: replace(list.entries, entryIndex, next) });
  }

  return <>
    <label>{t.listName}<input maxLength={80} value={list.name} onChange={event => update({ ...list, name: event.target.value })} /></label>
    <label>{t.kind}<select value={list.kind} onChange={event => {
      const kind = event.target.value as WelcomeList['kind'];
      update({ ...list, kind, entries: kind === 'hadith' ? list.entries :
        list.entries.map(({ grading: _grading, ...word }) => word) });
    }}>{wordKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
    <label>{t.entry}<select value={entry ? entryIndex : ''} onChange={event => setEntryIndex(Number(event.target.value))}>
      {!entry && <option value="">{t.noEntry}</option>}
      {list.entries.map((word, index) => <option key={index} value={index}>{word.text.slice(0, 70) || t.newEntry}</option>)}
    </select></label>
    <button type="button" disabled={list.entries.length >= 500} onClick={() => add([{ text: '' }])}>{t.addEntry}</button>
    {entry && <fieldset>
      <legend>{t.editEntry}</legend>
      <label>{t.text}<textarea dir="auto" maxLength={12000} value={entry.text}
        onChange={event => changeEntry({ ...entry, text: event.target.value })} /></label>
      <label>{t.author}<input dir="auto" maxLength={240} value={entry.author ?? ''}
        onChange={event => changeEntry({ ...entry, author: event.target.value })} /></label>
      <label>{list.kind === 'hadith' ? t.requiredSource : t.source}<input dir="auto" maxLength={1000} value={entry.source ?? ''}
        onChange={event => changeEntry({ ...entry, source: event.target.value })} /></label>
      {list.kind === 'hadith' && <label>{t.grading}<input dir="auto" maxLength={240} value={entry.grading ?? ''}
        onChange={event => changeEntry({ ...entry, grading: event.target.value })} /></label>}
      <Order name="entry" index={entryIndex} count={list.entries.length} change={offset => {
        update({ ...list, entries: move(list.entries, entryIndex, offset) });
        setEntryIndex(entryIndex + offset);
      }} remove={() => {
        update({ ...list, entries: without(list.entries, entryIndex) });
        setEntryIndex(Math.max(0, Math.min(entryIndex, list.entries.length - 2)));
      }} />
    </fieldset>}
    <label>{t.pasteLabel}
      <textarea value={paste} maxLength={256 * 1024} onChange={event => { setPaste(event.target.value); setError(''); }} />
    </label>
    <button type="button" disabled={!paste.trim() || list.entries.length >= 500}
      onClick={() => add(pasteWelcomeWords(paste), true)}>{t.addPasted}</button>
    {error && <p role="alert">{error}</p>}
  </>;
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
  const [listIndex, setListIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const wordsHeading = useRef<HTMLLegendElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  useUnsaved(dirty);
  useLayoutEffect(() => {
    if (focusWords) wordsHeading.current?.focus();
  }, [focusWords]);
  const entries = chosenWords(draft);
  const now = new Date();
  const preview = draft.words === 'one a day' ? wordsOfDay(entries, now) : entries[0];
  const list = draft.lists[listIndex];

  function update(next: WelcomeSettings) {
    setDraft(next);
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

  return <section aria-labelledby="welcome-settings-heading" className="welcome-editor">
    <h2 id="welcome-settings-heading">{welcomeText.title}</h2>
    <div className="welcome-preview" role="region" aria-label={t.preview}>
      <Orbit name={name} now={now} chips={describeChips(draft, pages)} preview />
      {preview && <WordOfDay entry={preview} />}
    </div>
    <form onSubmit={event => void save(event)}>
      <fieldset disabled={disabled || saving}>
        <legend>{t.form}</legend>
        <label>{t.frequency}<select value={draft.mode} onChange={event => update({ ...draft, mode: event.target.value as WelcomeSettings['mode'] })}>
          {welcomeModes.map(mode => <option key={mode}>{mode}</option>)}
        </select></label>
        <fieldset>
          <legend>{t.orbit}</legend>
          {draft.orbit.map((chip, index) => {
            const change = (next: WelcomeChip) => update({ ...draft, orbit: replace(draft.orbit, index, next) });
            return <fieldset key={index}>
              <legend>{t.chip(index + 1)}</legend>
              <label>{t.chipType}<select value={chip.kind} onChange={event => change(defaultChip(event.target.value as WelcomeChip['kind']))}>
                {liveChips.map(kind => <option key={kind} value={kind}>{chipLabels[kind].label}</option>)}
                <option value="page">{t.pageChoice}</option><option value="custom">{t.customChoice}</option>
              </select></label>
              {chip.kind === 'page' && <label>{t.page}<select value={chip.page} onChange={event => change({ ...chip, page: event.target.value })}>
                {!pages.some(page => page.id === chip.page) && <option value={chip.page}>{chip.page}</option>}
                {pages.map(page => <option key={page.id} value={page.id}>{page.label}</option>)}
              </select></label>}
              {chip.kind === 'custom' && <>
                <label>{t.shortWords}<input dir="auto" maxLength={40} value={chip.text} onChange={event => change({ ...chip, text: event.target.value })} /></label>
                <label>{t.icon}<select value={chip.icon} onChange={event => change({ ...chip, icon: event.target.value as IconName })}>
                  {iconNames.map(icon => <option key={icon}>{icon}</option>)}
                </select></label>
              </>}
              <Order name={t.chipName(index + 1)} index={index} count={draft.orbit.length}
                change={offset => update({ ...draft, orbit: move(draft.orbit, index, offset) })}
                remove={() => update({ ...draft, orbit: without(draft.orbit, index) })} />
            </fieldset>;
          })}
          <button type="button" disabled={draft.orbit.length >= 8}
            onClick={() => update({ ...draft, orbit: [...draft.orbit, { kind: 'date' }] })}>{t.addChip}</button>
        </fieldset>
        <fieldset>
          <legend ref={wordsHeading} tabIndex={-1}>{t.words}</legend>
          <label>{t.wordFrequency}<select value={draft.words} onChange={event => update({ ...draft, words: event.target.value as WelcomeSettings['words'] })}>
            {wordModes.map(mode => <option key={mode}>{mode}</option>)}
          </select></label>
          {welcomeWords.filter(list => list.enabled).map(list => <label key={list.name}>
            <input type="checkbox" checked={!draft.hiddenBuiltIns.includes(list.name)} onChange={event => update({
              ...draft, hiddenBuiltIns: event.target.checked ? draft.hiddenBuiltIns.filter(name => name !== list.name) :
                [...draft.hiddenBuiltIns, list.name],
            })} /> {t.useList(list.name)}
          </label>)}
          {draft.lists.map((list, index) => <label key={index}>
            <input type="checkbox" checked={list.enabled} onChange={event => update({
              ...draft, lists: replace(draft.lists, index, { ...list, enabled: event.target.checked }),
            })} /> {t.useList(list.name || t.unnamedList)}
          </label>)}
          <label>{t.editList}<select value={list ? listIndex : ''} onChange={event => setListIndex(Number(event.target.value))}>
            {!list && <option value="">{t.noList}</option>}
            {draft.lists.map(({ name }, index) => <option value={index} key={index}>{name || t.unnamedList}</option>)}
          </select></label>
          <button type="button" disabled={draft.lists.length >= 30} onClick={() => {
            setListIndex(draft.lists.length);
            update({ ...draft, lists: [...draft.lists, { name: t.newList, kind: 'quote', enabled: true, entries: [] }] });
          }}>{t.addList}</button>
          {list && <>
            <ListEditor key={listIndex} list={list} update={next => update({ ...draft, lists: replace(draft.lists, listIndex, next) })} />
            <button type="button" onClick={() => {
              update({ ...draft, lists: without(draft.lists, listIndex) });
              setListIndex(Math.max(0, listIndex - 1));
            }}>{t.removeList}</button>
          </>}
        </fieldset>
        <button type="submit" className="button-primary" disabled={!dirty}>{t.save}</button>
      </fieldset>
    </form>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
