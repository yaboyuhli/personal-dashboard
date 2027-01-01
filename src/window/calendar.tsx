import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { modules } from '../generated/window.ts';
import type { CalendarItem, CalendarResults } from '../shared/calendar.ts';
import { localMinute } from '../shared/dates.ts';
import text from './calendar-text.ts';
import './calendar.css';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', calendar: 'gregory' });
const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', calendar: 'gregory' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const number = new Intl.NumberFormat();
type WeekInfo = { firstDay: number };
const locale = new Intl.Locale(date.resolvedOptions().locale) as Intl.Locale & {
  getWeekInfo?(): WeekInfo;
  weekInfo?: WeekInfo;
};
const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
const names = new Map(modules.map(({ manifest }) => [manifest.id, manifest.translations.en.navigation]));
const addPages = modules.filter(module => module.calendarAdd);

function day(value: Date, offset = 0) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate() + offset);
}

function weekStart(value: Date) {
  return day(value, -((value.getDay() - firstDay + 7) % 7));
}

function monthStart(value: Date, offset = 0) {
  return new Date(value.getFullYear(), value.getMonth() + offset, 1);
}

function shiftMonth(value: Date, offset: number) {
  const start = monthStart(value, offset);
  const last = day(monthStart(start, 1), -1).getDate();
  return day(start, Math.min(value.getDate(), last) - 1);
}

type Snapshot = { token: string; start: string; end: string; results: CalendarResults };
let lastCalendar: Snapshot | undefined;

function useCalendar(token: string, start: string, end: string, today: number) {
  const [snapshot, setSnapshot] = useState(() => lastCalendar?.token === token ? lastCalendar : undefined);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    let latest = 0;
    async function refresh() {
      const request = ++latest;
      const result = await window.dashboard.calendar(token, { start, end });
      if (request !== latest) return;
      setFailed(!result.ok);
      if (!result.ok) return;
      const next = { token, start, end, results: result.value };
      lastCalendar = next;
      setSnapshot(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    }
    function shown() {
      if (document.visibilityState === 'visible') void refresh();
    }
    const unsubscribe = window.dashboard.onDataChanged(() => void refresh());
    document.addEventListener('visibilitychange', shown);
    window.addEventListener('focus', shown);
    void refresh();
    return () => {
      latest++;
      unsubscribe();
      document.removeEventListener('visibilitychange', shown);
      window.removeEventListener('focus', shown);
    };
  }, [token, start, end, today]);
  return { snapshot, failed };
}

export function Calendar({ token, choose, add }: {
  token: string;
  choose: (item: CalendarItem) => void;
  add: (moduleId: string, initialDue: string) => void;
}) {
  const [today, setToday] = useState(() => +day(new Date()));
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<'month' | 'week'>('month');
  const focusDay = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const heading = useId();
  const details = useId();
  const current = new Date(cursor);
  const first = weekStart(view === 'month' ? monthStart(current) : current);
  const lastWeek = view === 'month' ? weekStart(day(monthStart(current, 1), -1)) : first;
  const end = day(lastWeek, 7);
  const startIso = first.toISOString();
  const endIso = end.toISOString();
  const { snapshot, failed } = useCalendar(token, startIso, endIso, today);
  const results = snapshot?.results;
  const currentRange = snapshot?.start === startIso && snapshot.end === endIso;
  const byDay = new Map<number, CalendarItem[]>();
  for (const item of results?.items ?? []) {
    const key = +day(new Date(item.at));
    const items = byDay.get(key) ?? [];
    items.push(item);
    byDay.set(key, items);
  }
  const weeks = [];
  for (let start = first; start < end; start = day(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, offset) => day(start, offset)));
  }
  const chosen = new Date(selected);
  const chosenItems = byDay.get(selected) ?? [];
  const title = view === 'month' ? month.format(current) : date.formatRange(first, day(end, -1));

  useLayoutEffect(() => {
    let timer: number;
    function updateDay() {
      clearTimeout(timer);
      const now = new Date();
      setToday(+day(now));
      timer = window.setTimeout(updateDay, Math.min(60_000, +day(now, 1) - +now));
    }
    updateDay();
    document.addEventListener('visibilitychange', updateDay);
    window.addEventListener('focus', updateDay);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateDay);
      window.removeEventListener('focus', updateDay);
    };
  }, []);

  useLayoutEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false;
      focusDay.current?.focus();
    }
  }, [cursor]);

  function select(value: Date) {
    setCursor(+value);
    setSelected(+value);
  }

  function page(offset: number) {
    select(view === 'month' ? shiftMonth(current, offset) : day(current, offset * 7));
  }

  function onKey(event: KeyboardEvent<HTMLButtonElement>, value: Date) {
    const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const offsets: Record<string, number> = { ArrowLeft: -direction, ArrowRight: direction, ArrowUp: -7, ArrowDown: 7 };
    let next: Date;
    if (Object.hasOwn(offsets, event.key)) next = day(value, offsets[event.key]);
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      next = shiftMonth(value, event.key === 'PageUp' ? -1 : 1);
    } else return;
    event.preventDefault();
    moveFocus.current = true;
    setCursor(+next);
  }

  function addOnDay(moduleId: string) {
    const draft = new Date(selected);
    const hour = new Date().getHours();
    draft.setHours(Math.min(hour + 1, 23), hour === 23 ? 59 : 0, 0, 0);
    add(moduleId, localMinute(draft));
  }

  return <>
    <h1>{text.title}</h1>
    <div className="calendar-toolbar">
      <div className="calendar-controls">
        <button aria-pressed={view === 'month'} onClick={() => { setView('month'); setCursor(selected); }}>{text.month}</button>
        <button aria-pressed={view === 'week'} onClick={() => { setView('week'); setCursor(selected); }}>{text.week}</button>
      </div>
      <div className="calendar-controls">
        <button onClick={() => page(-1)}>{text.previous}</button>
        <button onClick={() => page(1)}>{text.next}</button>
        <button onClick={() => select(new Date(today))}>{text.today}</button>
      </div>
    </div>
    <h2 id={heading} aria-live="polite">{title}</h2>
    {failed && <p role="status">{text.failed}</p>}
    {results?.incomplete && <p role="status">{text.incomplete}</p>}
    {results && results.items.length < results.count &&
      <p>{text.showing(number.format(results.items.length), number.format(results.count))}</p>}
    {!currentRange && !failed && <p role="status">{text.loading}</p>}
    <table className="calendar-grid" role="grid" aria-labelledby={heading}>
      <thead role="rowgroup"><tr role="row">{weeks[0].map(value =>
        <th key={+value} scope="col" role="columnheader">{weekday.format(value)}</th>,
      )}</tr></thead>
      <tbody role="rowgroup">{weeks.map(week => <tr role="row" key={+week[0]}>{week.map(value => {
        const stamp = +value;
        const items = byDay.get(stamp) ?? [];
        const label = date.format(value);
        const todayLabel = stamp === today ? text.todayDate(label) : label;
        const count = text.items(items.length, number.format(items.length));
        const countId = `${heading}-count-${stamp}`;
        return <td key={stamp} role="gridcell" aria-selected={stamp === selected}
          data-outside-month={view === 'month' && value.getMonth() !== current.getMonth() || undefined}>
          <button ref={stamp === cursor ? focusDay : undefined} tabIndex={stamp === cursor ? 0 : -1}
            aria-label={todayLabel} aria-describedby={countId} aria-current={stamp === today ? 'date' : undefined}
            onKeyDown={event => onKey(event, value)} onClick={() => select(value)}>
            <span>{number.format(value.getDate())}</span>
            {stamp === today && <strong className="calendar-today">{text.today}</strong>}
            {items.length > 0 && <>
              <span className="calendar-count" aria-hidden="true">{number.format(items.length)}</span>
              <span className="calendar-preview" aria-hidden="true">
                {items.slice(0, 2).map(item => <span key={item.moduleId + ':' + item.id} dir="auto">
                  {item.title}{item.done && <small>{text.completed}</small>}
                </span>)}
                {items.length > 2 && <span>{text.more(number.format(items.length - 2))}</span>}
              </span>
            </>}
          </button>
          <span id={countId} hidden>{count}</span>
        </td>;
      })}</tr>)}</tbody>
    </table>
    {chosen >= first && chosen < end && <section className="calendar-details" aria-labelledby={details}>
      <h2 id={details}>{selected === today ? text.todayDate(date.format(chosen)) : date.format(chosen)}</h2>
      <div className="calendar-controls">
        {addPages.map(({ manifest, calendarAdd }) =>
          <button key={manifest.id} onClick={() => addOnDay(manifest.id)}>{calendarAdd}</button>,
        )}
      </div>
      {currentRange && !chosenItems.length && <p>{text.empty}</p>}
      {!!chosenItems.length && <ul className="plain-list">
        {chosenItems.map(item => <li key={item.moduleId + ':' + item.id}>
          <button className="due-title" onClick={() => choose(item)}><strong dir="auto">{item.title}</strong></button>
          <div className="calendar-item-meta">
            <time dateTime={item.at}>{time.format(new Date(item.at))}</time>
            <span>{names.get(item.moduleId)}</span>
            {item.done && <strong>{text.completed}</strong>}
          </div>
        </li>)}
      </ul>}
    </section>}
  </>;
}
