import { displayWord, type SourceWord } from '../shared/word-sources.ts';
import { useWordSources } from './word-sources.tsx';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { NoteSummary } from '../modules/notes/contracts.ts';
import type { Reminder } from '../modules/reminders/contracts.ts';
import type { Task } from '../modules/tasks/contracts.ts';
import type { IconName } from '../shared/icons.ts';
import { useLive } from '../shared/useLive.ts';
import { shouldWelcome, wordsOfDay, type WelcomeEntry, type WelcomeSettings } from '../shared/welcome-day.ts';
import { date, day, number, time, useCalendar } from './calendar-data.tsx';
import { Icon } from './icons.tsx';
import { chipLabels, welcomeText as t } from './welcome-text.ts';
import { welcomeWords } from './welcome-words.ts';
import './welcome.css';

export type WelcomePage = { id: string; label: string; icon: IconName };
type Destination = { page: string; itemId?: string; words?: boolean };
export type Chip = {
  label: string;
  icon: IconName;
  value?: string;
  empty?: boolean;
  detailTitle?: string;
  detailLines?: string[];
  destination?: Destination;
};
type Props = {
  name: string;
  token: string;
  settings: WelcomeSettings;
  pages: readonly WelcomePage[];
  wordIndex: number;
  onDone: (destination?: Destination) => void;
};

export function chosenWords(settings: WelcomeSettings) {
  return [
    ...welcomeWords.filter(list => list.enabled && !settings.hiddenBuiltIns.includes(list.name)),
    ...settings.lists.filter(list => list.enabled),
  ].flatMap(list => list.entries.filter(entry =>
    entry.text.trim() && (list.kind !== 'hadith' || entry.source?.trim()),
  ));
}

export function describeChips(settings: WelcomeSettings, pages: readonly WelcomePage[]): Chip[] {
  return settings.orbit.map(chip => {
    if (chip.kind === 'custom') return { label: chip.text, icon: chip.icon };
    if (chip.kind === 'page') {
      const page = pages.find(item => item.id === chip.page);
      return page ? { label: page.label, icon: page.icon, destination: { page: page.id } } : { label: chip.page, icon: 'home' };
    }
    const descriptor = chipLabels[chip.kind];
    const page = 'page' in descriptor && pages.find(item => item.id === descriptor.page);
    return { label: descriptor.label, icon: descriptor.icon, destination: page ? { page: page.id } : undefined };
  });
}

type Placement = { x: 'start' | 'center' | 'end'; y: 'above' | 'below' };

export function Orbit({ name, now, chips, open, preview, greetingId }: {
  name: string;
  now: Date;
  chips: Chip[];
  open?: (destination: Destination) => void;
  preview?: boolean;
  greetingId?: string;
}) {
  const [placement, setPlacement] = useState<Record<number, Placement>>({});

  function placeDetail(index: number, element: HTMLElement) {
    if (preview) return;
    const rect = element.getBoundingClientRect();
    const roomBelow = window.innerHeight - rect.bottom;
    const y = roomBelow < 180 && rect.top > roomBelow ? 'above' : rect.top < window.innerHeight * 0.48 ? 'below' : 'above';
    const x = rect.left < window.innerWidth * 0.32 ? 'start' : rect.right > window.innerWidth * 0.68 ? 'end' : 'center';
    setPlacement(previous => previous[index]?.x === x && previous[index]?.y === y ? previous : { ...previous, [index]: { x, y } });
  }

  return <div className="welcome-orbit">
    <div className="welcome-ring" aria-hidden="true">
      <div className="welcome-ring-light" />
    </div>
    <div className="welcome-center">
      {preview ? <strong className="welcome-greeting">{t.greeting}, <bdi>{name}</bdi></strong> :
        <h1 id={greetingId} className="welcome-greeting">{t.greeting}, <bdi>{name}</bdi></h1>}
      <p>{date.format(now)}</p>
    </div>
    <ul className="welcome-chips" role="list">
      {chips.map(({ label, icon, value, empty, detailTitle, detailLines, destination }, index) => {
        const hasDetail = !preview && Boolean(detailTitle || (detailLines && detailLines.length > 0));
        const pos = placement[index];
        const body = <>
          <Icon name={icon} />
          <span className="welcome-chip-body">
            {value !== undefined ? <>
              <span className="welcome-chip-value" dir="auto">{value}</span>
              <span className="welcome-chip-name"><bdi>{label}</bdi></span>
            </> : <span className="welcome-chip-only"><bdi>{label}</bdi></span>}
          </span>
          {hasDetail && <div className="welcome-chip-detail" data-place-x={pos?.x ?? 'center'} data-place-y={pos?.y ?? 'below'}>
            {detailTitle && <div className="welcome-chip-detail-title" dir="auto">{detailTitle}</div>}
            {detailLines && detailLines.length > 0 && <ul className="welcome-chip-detail-list">
              {detailLines.map((line, lineIndex) => <li key={lineIndex} dir="auto">{line}</li>)}
            </ul>}
          </div>}
        </>;
        return <li key={index} style={{
          '--phase': `${chips.length ? -72 * index / chips.length : 0}s`,
          '--index': index,
        } as CSSProperties}>
          <div className="welcome-chip-upright">
            <div className="welcome-chip-enter">
              {destination && open ? <button
                type="button"
                className="welcome-chip"
                data-has-value={value !== undefined}
                data-empty={empty || undefined}
                onMouseEnter={event => placeDetail(index, event.currentTarget)}
                onFocus={event => placeDetail(index, event.currentTarget)}
                onClick={event => {
                  event.stopPropagation();
                  open(destination);
                }}
              >{body}</button> : <span
                className="welcome-chip"
                data-has-value={value !== undefined}
                data-empty={empty || undefined}
                tabIndex={hasDetail ? 0 : undefined}
                onMouseEnter={event => placeDetail(index, event.currentTarget)}
                onFocus={event => placeDetail(index, event.currentTarget)}
              >{body}</span>}
            </div>
          </div>
        </li>;
      })}
    </ul>
  </div>;
}

export function WordOfDay({ entry, actions, swapKey }: { entry: WelcomeEntry & Partial<Pick<SourceWord, 'credit' | 'creditLink' | 'show' | 'originalLang'>>; actions?: ReactNode; swapKey?: string | number }) {
  const shown = displayWord(entry);
  const length = (shown.text?.length ?? 0) + (shown.original?.length ?? 0);
  const scroll = length > 600;
  const metaParts = [entry.author, entry.source, entry.grading].filter(Boolean);
  const hasMeta = Boolean(metaParts.length || entry.link || entry.credit);
  return <figure className="welcome-word" data-long={length > 300}>
    <div key={swapKey} className="welcome-word-swap">
      <blockquote tabIndex={scroll ? 0 : undefined} data-scroll={scroll}
        aria-label={scroll ? t.fullWords : undefined} onClick={scroll ? event => event.stopPropagation() : undefined}>
        {shown.original && <p className="welcome-word-original" dir="rtl" lang={shown.originalLang}>{shown.original}</p>}
        {shown.text && <p dir="auto">{shown.text}</p>}
      </blockquote>
      {scroll && <small className="welcome-scroll-hint">{t.scrollWords}</small>}
    </div>
    {(hasMeta || actions) && <div className="welcome-word-footer">
      {hasMeta && <figcaption key={swapKey} className="welcome-word-swap">
        {metaParts.map((value, index) =>
          <bdi key={index}>{index > 0 && ' · '}{value}</bdi>)}
        {entry.credit && <bdi title={entry.creditLink} aria-label={entry.creditLink ? `${entry.credit} (${entry.creditLink})` : entry.credit}>
          {metaParts.length > 0 && ' · '}{entry.credit}
        </bdi>}
        {entry.link && <bdi className="welcome-source-link">{entry.link}</bdi>}
      </figcaption>}
      {actions}
    </div>}
  </figure>;
}

type LiveSnapshot = Pick<Chip, 'value' | 'empty' | 'detailTitle' | 'detailLines'> & { itemId?: string };

function shieldClicks() {
  const shield = document.createElement('div');
  shield.className = 'welcome-shield';
  shield.setAttribute('aria-hidden', 'true');
  document.body.appendChild(shield);
  window.setTimeout(() => shield.remove(), 300);
}

export function Welcome({ name, token, settings, pages, wordIndex, onDone }: Props) {
  const greetingId = useId();
  const { state: { words: liveSourceWords } } = useWordSources(token);
  const openedAt = useRef(Date.now());
  const [shownSources, setShownSources] = useState<SourceWord[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [advance, setAdvance] = useState<{ day: string; count: number }>();
  const [fading, setFading] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const leaving = useRef(false);
  const timeout = useRef<number>(undefined);
  const lastGood = useRef<Partial<Record<'tasks' | 'calendar' | 'reminders' | 'notes', LiveSnapshot>>>({});
  const tasks = useLive<Task[]>(token, 'tasks', 'tasks.list');
  const notes = useLive<NoteSummary[]>(token, 'notes', 'notes.list');
  const reminders = useLive<Reminder[]>(token, 'reminders', 'reminders.list');
  const start = day(now).toISOString();
  const end = day(now, 61).toISOString();
  const calendar = useCalendar(token, start, end, day(now).getTime(), 0);
  const localDay = shouldWelcome(undefined, now).day;
  const calendarReady = !calendar.failed && Boolean(calendar.snapshot) && !calendar.snapshot?.results.incomplete &&
    calendar.snapshot?.start === start && calendar.snapshot?.end === end;
  const next = calendarReady
    ? calendar.snapshot?.results.items.find(item => !item.done && item.at >= now.toISOString())
    : undefined;

  useEffect(() => {
    if (advance !== undefined) return;
    if (Date.now() - openedAt.current > 3000) return;
    setShownSources(liveSourceWords);
  }, [liveSourceWords, advance]);

  const entries = chosenWords(settings);
  const daily = settings.words === 'one a day';
  const offset = advance && (!daily || advance.day === localDay) ? advance.count : 0;
  let entry: (WelcomeEntry & Partial<Pick<SourceWord, 'credit' | 'creditLink'>>) | undefined;
  let totalWords = entries.length;
  if (shownSources.length > 0) {
    const civilDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
    const firstSource = ((civilDay % shownSources.length) + shownSources.length) % shownSources.length;
    const orderedSources = [...shownSources.slice(firstSource), ...shownSources.slice(0, firstSource)];
    const personalEntries = settings.lists.filter(list => list.enabled).flatMap(list => list.entries.filter(item =>
      item.text.trim() && (list.kind !== 'hadith' || item.source?.trim()),
    ));
    const builtInEntries = welcomeWords.filter(list => list.enabled && !settings.hiddenBuiltIns.includes(list.name))
      .flatMap(list => list.entries.filter(item => item.text.trim() && (list.kind !== 'hadith' || item.source?.trim())));
    const combined = [...orderedSources, ...personalEntries, ...builtInEntries];
    totalWords = combined.length;
    entry = combined[offset % combined.length];
  } else if (entries.length) {
    entry = daily ? wordsOfDay(entries, now, offset) : entries[(wordIndex + offset) % entries.length];
  }

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timeout.current);
    };
  }, []);

  function finish(destination?: Destination) {
    if (leaving.current) return;
    leaving.current = true;
    if (document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shieldClicks();
      onDone(destination);
      return;
    }
    setFading(true);
    timeout.current = window.setTimeout(() => {
      shieldClicks();
      onDone(destination);
    }, 240);
  }

  function applyLive(chip: Chip, key: 'tasks' | 'calendar' | 'reminders' | 'notes', fresh?: LiveSnapshot) {
    if (fresh) lastGood.current[key] = fresh;
    const saved = fresh ?? lastGood.current[key];
    if (!saved) return;
    chip.value = saved.value;
    chip.empty = saved.empty;
    chip.detailTitle = saved.detailTitle;
    chip.detailLines = saved.detailLines;
    if (saved.itemId && chip.destination) chip.destination.itemId = saved.itemId;
  }

  const chips = describeChips(settings, pages);
  settings.orbit.forEach(({ kind }, index) => {
    const chip = chips[index];
    if (kind === 'tasks') {
      let fresh: LiveSnapshot | undefined;
      if (tasks.data && !tasks.error) {
        const openToday = tasks.data
          .filter(task => !task.done && task.due_at && shouldWelcome(undefined, new Date(task.due_at)).day === localDay)
          .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''));
        fresh = openToday.length > 0
          ? { value: number.format(openToday.length) + t.openCount, detailTitle: chip.label, detailLines: openToday.slice(0, 3).map(task => task.title) }
          : { value: t.none, empty: true };
      }
      applyLive(chip, 'tasks', fresh);
    }
    if (kind === 'calendar') {
      let fresh: LiveSnapshot | undefined;
      if (calendarReady) {
        if (next) {
          const at = new Date(next.at);
          fresh = { value: time.format(at) + ' ' + next.title, detailTitle: next.title, detailLines: [date.format(at) + ' · ' + time.format(at)] };
        } else {
          fresh = { value: t.nothingPlanned, empty: true };
        }
      }
      applyLive(chip, 'calendar', fresh);
    }
    if (kind === 'reminders') {
      let fresh: LiveSnapshot | undefined;
      if (reminders.data && !reminders.error) {
        const due = reminders.data
          .filter(item => !item.done && Date.parse(item.due_at) <= now.getTime())
          .sort((a, b) => a.due_at.localeCompare(b.due_at));
        fresh = due.length > 0
          ? { value: number.format(due.length) + t.dueCount, detailTitle: chip.label, detailLines: due.slice(0, 3).map(item => item.title) }
          : { value: t.none, empty: true };
      }
      applyLive(chip, 'reminders', fresh);
    }
    if (kind === 'notes') {
      let fresh: LiveSnapshot | undefined;
      if (notes.data && !notes.error) {
        const latest = notes.data[0];
        fresh = latest
          ? { value: latest.title, detailTitle: latest.title, itemId: latest.id }
          : { value: t.none, empty: true };
      }
      applyLive(chip, 'notes', fresh);
    }
    if (kind === 'date') {
      chip.value = date.format(now);
      chip.detailTitle = date.format(now);
    }
    if (kind === 'clock') {
      chip.value = time.format(now);
    }
  });

  const wordActions = <span className="welcome-word-actions">
    {entry && totalWords > 1 && <button
      type="button"
      className="welcome-icon-btn"
      aria-label={t.next}
      title={t.next}
      onClick={event => {
        event.stopPropagation();
        setAdvance({ day: localDay, count: offset + 1 });
      }}
    ><Icon name="chevron-right" /></button>}
    <button
      type="button"
      className="welcome-icon-btn"
      aria-label={entry ? t.editWords : t.addWords}
      title={entry ? t.editWords : t.addWords}
      onClick={event => {
        event.stopPropagation();
        finish({ page: 'settings', words: true });
      }}
    ><Icon name={entry ? 'settings' : 'plus'} /></button>
  </span>;

  return <div
    className="welcome-overlay"
    data-fading={fading}
    data-keyboard={keyboardFocus}
    role="region"
    aria-label={t.title}
    onClick={() => finish()}
    onKeyDown={event => {
      if (!keyboardFocus) setKeyboardFocus(true);
      if (event.key === 'Escape' ||
        ((event.key === 'Enter' || event.key === ' ') && !(event.target as Element).closest('button, a'))) {
        event.preventDefault();
        finish();
      }
    }}
  >
    <div className="welcome-content">
      <Orbit name={name} now={now} chips={chips} open={finish} greetingId={greetingId} />
      <div className="welcome-words-area">
        {entry ? <WordOfDay entry={entry} actions={wordActions} swapKey={`${offset}:${entry.text}`} /> :
          <div className="welcome-word-footer">{wordActions}</div>}
      </div>
      <button type="button" className="welcome-open" aria-describedby={greetingId} autoFocus>{t.open}</button>
    </div>
  </div>;
}
