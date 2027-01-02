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
  ].flatMap(list => list.entries);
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
    const y = rect.top < window.innerHeight * 0.48 ? 'below' : 'above';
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

export function WordOfDay({ entry, actions }: { entry: WelcomeEntry; actions?: ReactNode }) {
  const length = entry.text.length + (entry.original?.length ?? 0);
  const scroll = length > 600;
  const hasMeta = Boolean(entry.author || entry.source || entry.grading || entry.link);
  return <figure className="welcome-word" data-long={length > 300}>
    <blockquote tabIndex={scroll ? 0 : undefined} data-scroll={scroll}
      aria-label={scroll ? t.fullWords : undefined} onClick={scroll ? event => event.stopPropagation() : undefined}>
      {entry.original && <p className="welcome-word-original" dir="auto">{entry.original}</p>}
      <p dir="auto">{entry.text}</p>
    </blockquote>
    {scroll && <small className="welcome-scroll-hint">{t.scrollWords}</small>}
    {(hasMeta || actions) && <div className="welcome-word-footer">
      {hasMeta && <figcaption>
        {[entry.author, entry.source, entry.grading].filter(Boolean).map((value, index) =>
          <bdi key={index}>{index > 0 && ' · '}{value}</bdi>)}
        {entry.link && <bdi className="welcome-source-link">{entry.link}</bdi>}
      </figcaption>}
      {actions}
    </div>}
  </figure>;
}

export function Welcome({ name, token, settings, pages, wordIndex, onDone }: Props) {
  const greetingId = useId();
  const [now, setNow] = useState(() => new Date());
  const [advance, setAdvance] = useState<{ day: string; count: number }>();
  const [fading, setFading] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const leaving = useRef(false);
  const timeout = useRef<number>(undefined);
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
  const entries = chosenWords(settings);
  const daily = settings.words === 'one a day';
  const offset = advance && (!daily || advance.day === localDay) ? advance.count : 0;
  const entry = entries.length
    ? (daily ? wordsOfDay(entries, now, offset) : entries[(wordIndex + offset) % entries.length])
    : undefined;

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
      onDone(destination);
      return;
    }
    setFading(true);
    timeout.current = window.setTimeout(() => onDone(destination), 240);
  }

  const chips = describeChips(settings, pages);
  settings.orbit.forEach(({ kind }, index) => {
    const chip = chips[index];
    if (kind === 'tasks' && tasks.data && !tasks.error) {
      const openToday = tasks.data
        .filter(task => !task.done && task.due_at && shouldWelcome(undefined, new Date(task.due_at)).day === localDay)
        .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''));
      if (openToday.length > 0) {
        chip.value = number.format(openToday.length) + t.openCount;
        chip.detailTitle = chip.label;
        chip.detailLines = openToday.slice(0, 3).map(task => task.title);
      } else {
        chip.value = t.none;
        chip.empty = true;
      }
    }
    if (kind === 'calendar' && calendarReady) {
      if (next) {
        const at = new Date(next.at);
        chip.value = time.format(at) + ' ' + next.title;
        chip.detailTitle = next.title;
        chip.detailLines = [date.format(at) + ' · ' + time.format(at)];
      } else {
        chip.value = t.nothingPlanned;
        chip.empty = true;
      }
    }
    if (kind === 'reminders' && reminders.data && !reminders.error) {
      const due = reminders.data
        .filter(item => !item.done && Date.parse(item.due_at) <= now.getTime())
        .sort((a, b) => a.due_at.localeCompare(b.due_at));
      if (due.length > 0) {
        chip.value = number.format(due.length) + t.dueCount;
        chip.detailTitle = chip.label;
        chip.detailLines = due.slice(0, 3).map(item => item.title);
      } else {
        chip.value = t.none;
        chip.empty = true;
      }
    }
    if (kind === 'notes' && notes.data && !notes.error) {
      const latest = notes.data[0];
      if (latest) {
        chip.value = latest.title;
        chip.detailTitle = latest.title;
        if (chip.destination) chip.destination.itemId = latest.id;
      } else {
        chip.value = t.none;
        chip.empty = true;
      }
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
    {entry && entries.length > 1 && <button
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
        {entry ? <div key={offset} className="welcome-word-swap">
          <WordOfDay entry={entry} actions={wordActions} />
        </div> : <div className="welcome-word-footer">{wordActions}</div>}
      </div>
      <button type="button" className="welcome-open" aria-describedby={greetingId} autoFocus>{t.open}</button>
    </div>
  </div>;
}
