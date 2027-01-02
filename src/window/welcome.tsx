import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import type { NoteSummary } from '../modules/notes/contracts.ts';
import type { Task } from '../modules/tasks/contracts.ts';
import type { IconName } from '../shared/icons.ts';
import type { Reminder } from '../modules/reminders/contracts.ts';
import { useLive } from '../shared/useLive.ts';
import { shouldWelcome, wordsOfDay, type WelcomeEntry, type WelcomeSettings } from '../shared/welcome-day.ts';
import { date, day, number, time, useCalendar } from './calendar-data.tsx';
import { Icon } from './icons.tsx';
import { chipLabels, welcomeText as t } from './welcome-text.ts';
import { welcomeWords } from './welcome-words.ts';
import './welcome.css';

export type WelcomePage = { id: string; label: string; icon: IconName };
type Destination = { page: string; itemId?: string; words?: boolean };
type Chip = { label: string; icon: IconName; detail?: string; destination?: Destination };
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
      const page = pages.find(page => page.id === chip.page);
      return page ? { ...page, destination: { page: page.id } } : { label: chip.page, icon: 'home' };
    }
    const descriptor = chipLabels[chip.kind];
    const page = 'page' in descriptor && pages.find(page => page.id === descriptor.page);
    return { ...descriptor, destination: page ? { page: page.id } : undefined };
  });
}

export function Orbit({ name, now, chips, open, preview, greetingId }: {
  name: string;
  now: Date;
  chips: Chip[];
  open?: (destination: Destination) => void;
  preview?: boolean;
  greetingId?: string;
}) {
  return <div className="welcome-orbit">
    <div className="welcome-ring" aria-hidden="true" />
    <div className="welcome-center">
      {preview ? <strong className="welcome-greeting">{t.greeting}, <bdi>{name}</bdi></strong> :
        <h1 id={greetingId} className="welcome-greeting">{t.greeting}, <bdi>{name}</bdi></h1>}
      <p>{date.format(now)}</p>
    </div>
    <ul className="welcome-chips" role="list">
      {chips.map(({ label, icon, detail, destination }, index) => {
        const content = <><Icon name={icon} /><bdi>{label}</bdi>
          {detail && <span className="welcome-chip-detail" dir="auto">{detail}</span>}</>;
        return <li key={index} style={{ '--phase': `${-72 * index / chips.length}s` } as CSSProperties}>
          <div className="welcome-chip-upright">
            {destination && open ? <button className="welcome-chip" onClick={event => {
              event.stopPropagation();
              open(destination);
            }}>{content}</button> : <span className="welcome-chip" tabIndex={detail ? 0 : undefined}>{content}</span>}
          </div>
        </li>;
      })}
    </ul>
  </div>;
}

export function WordOfDay({ entry }: { entry: WelcomeEntry }) {
  const length = entry.text.length + (entry.original?.length ?? 0);
  const scroll = length > 600;
  return <figure className="welcome-word" data-long={length > 300}>
    <blockquote tabIndex={scroll ? 0 : undefined} data-scroll={scroll}
      aria-label={scroll ? t.fullWords : undefined} onClick={scroll ? event => event.stopPropagation() : undefined}>
      {entry.original && <p dir="auto">{entry.original}</p>}
      <p dir="auto">{entry.text}</p>
    </blockquote>
    {scroll && <small>{t.scrollWords}</small>}
    {(entry.author || entry.source || entry.grading || entry.link) && <figcaption>
      {[entry.author, entry.source, entry.grading].filter(Boolean).map((value, index) =>
        <bdi key={index}>{index > 0 && ' · '}{value}</bdi>)}
      {entry.link && <bdi className="welcome-source-link">{entry.link}</bdi>}
    </figcaption>}
  </figure>;
}

export function Welcome({ name, token, settings, pages, wordIndex, onDone }: Props) {
  const greetingId = useId();
  const [now, setNow] = useState(() => new Date());
  const [advance, setAdvance] = useState<{ day: string; count: number }>();
  const [fading, setFading] = useState(false);
  const leaving = useRef(false);
  const timeout = useRef<number>(undefined);
  const tasks = useLive<Task[]>(token, 'tasks', 'tasks.list');
  const notes = useLive<NoteSummary[]>(token, 'notes', 'notes.list');
  const reminders = useLive<Reminder[]>(token, 'reminders', 'reminders.list');
  const start = day(now).toISOString();
  const end = day(now, 61).toISOString();
  const calendar = useCalendar(token, start, end, day(now).getTime(), 0);
  const localDay = shouldWelcome(undefined, now).day;
  const next = !calendar.failed && !calendar.snapshot?.results.incomplete && calendar.snapshot?.start === start && calendar.snapshot.end === end
    ? calendar.snapshot.results.items.find(item => !item.done && item.at >= now.toISOString()) : undefined;
  const latest = notes.error ? undefined : notes.data?.[0];
  const entries = chosenWords(settings);
  const daily = settings.words === 'one a day';
  const offset = advance && (!daily || advance.day === localDay) ? advance.count : 0;
  const entry = daily ? wordsOfDay(entries, now, offset) : entries[(wordIndex + offset) % entries.length];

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
      chip.detail = number.format(tasks.data.filter(task => !task.done && task.due_at &&
        shouldWelcome(undefined, new Date(task.due_at)).day === localDay).length) + t.openCount;
    }
    if (kind === 'calendar' && next) chip.detail = time.format(new Date(next.at)) + ' · ' + next.title;
    if (kind === 'reminders' && reminders.data && !reminders.error) {
      chip.detail = number.format(reminders.data.filter(item => !item.done && Date.parse(item.due_at) <= now.getTime()).length) + t.dueCount;
    }
    if (kind === 'notes' && latest) {
      chip.detail = latest.title;
      if (chip.destination) chip.destination.itemId = latest.id;
    }
    if (kind === 'date') chip.detail = date.format(now);
    if (kind === 'clock') chip.detail = time.format(now);
  });

  return <div className="welcome-overlay" data-fading={fading} role="region" aria-label={t.title}
    onClick={() => finish()} onKeyDown={event => {
      if (event.key === 'Escape' ||
        ((event.key === 'Enter' || event.key === ' ') && !(event.target as Element).closest('button, a'))) {
        event.preventDefault();
        finish();
      }
    }}>
    <div className="welcome-content">
      <Orbit name={name} now={now} chips={chips} open={finish} greetingId={greetingId} />
      <div className="welcome-words-area">
        {entry && <WordOfDay entry={entry} />}
        <div className="welcome-actions">
          {entry && entries.length > 1 && <button onClick={event => {
            event.stopPropagation();
            setAdvance({ day: localDay, count: offset + 1 });
          }}>{t.next}</button>}
          <button onClick={event => {
            event.stopPropagation();
            finish({ page: 'settings', words: true });
          }}>{entry ? t.editWords : t.addWords}</button>
        </div>
      </div>
      <button className="welcome-open" aria-describedby={greetingId} autoFocus>{t.open}</button>
    </div>
  </div>;
}
