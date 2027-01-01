import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { calendarChangeCurrent, type CalendarCommand, type CalendarItem } from '../shared/calendar.ts';
import { localMinute, onLocalDay, readDue } from '../shared/dates.ts';
import { actions, addPages, date, day, itemKey, month, monthStart, names, nextTime, number, quickPages, time,
  shiftMonth, useCalendar, weekday, weekStart } from './calendar-data.tsx';
import { useCalendarDrag } from './calendar-drag.tsx';
import { DayCell, EventButton, type EventHandlers } from './calendar-grid.tsx';
import { EventPreview, type Preview } from './calendar-preview.tsx';
import { Icon } from './icons.tsx';
import { useUnsaved } from './unsaved.ts';
import text from './calendar-text.ts';
import './calendar.css';

type Change = { before: CalendarItem; after: CalendarItem };
type Notice = { message: string; undo?: { command: CalendarCommand; change: Change } };

export function Calendar({ token, choose, add }: {
  token: string;
  choose: (item: CalendarItem) => void;
  add: (moduleId: string, initialDue: string) => void;
}) {
  const [today, setToday] = useState(() => +day(new Date()));
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<'month' | 'week'>('month');
  const [column, setColumn] = useState<number>();
  const [slide, setSlide] = useState({ step: 0, direction: 1 });
  const [revision, setRevision] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [active, setActive] = useState<string>();
  const [pending, setPending] = useState<Change>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [error, setError] = useState('');
  const [quick, setQuick] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftTime, setDraftTime] = useState(nextTime);
  const [moduleId, setModuleId] = useState(() => quickPages[0]?.manifest.id ??
    addPages[0]?.manifest.id ?? '');
  const focusDay = useRef<HTMLButtonElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const moveFocus = useRef(false);
  const mounted = useRef(false);
  const saving = useRef(false);
  const previewTimer = useRef<number>(undefined);
  const noticeTimer = useRef<number>(undefined);
  const lastChosen = useRef<{ stamp: number; items: CalendarItem[] }>(undefined);
  const heading = useId();
  const details = useId();
  useUnsaved(draft !== '');

  const current = new Date(cursor);
  const first = rangeStart(current);
  const lastWeek = view === 'month' ? weekStart(day(monthStart(current, 1), -1)) : first;
  const end = day(lastWeek, 7);
  const startIso = first.toISOString();
  const endIso = end.toISOString();
  const { snapshot, failed, amend } = useCalendar(token, startIso, endIso, today, revision);
  const results = snapshot?.results;
  const currentRange = snapshot?.start === startIso && snapshot.end === endIso;
  const byDay = new Map<number, CalendarItem[]>();
  const items = results?.items.map(item => pending && itemKey(pending.before) === itemKey(item) ? pending.after : item) ?? [];
  items.sort((a, b) => a.at.localeCompare(b.at));
  for (const item of items) {
    const key = +day(new Date(item.at));
    const group = byDay.get(key) ?? [];
    group.push(item);
    byDay.set(key, group);
  }
  const weeks = [];
  for (let start = first; start < end; start = day(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, offset) => day(start, offset)));
  }
  const chosen = new Date(selected);
  const chosenAt = chosen.toISOString();
  const chosenCovered = snapshot && chosenAt >= snapshot.start && chosenAt < snapshot.end;
  const chosenItems = chosenCovered ? byDay.get(selected) ?? [] :
    lastChosen.current?.stamp === selected ? lastChosen.current.items : [];
  const module = quickPages.find(page => page.manifest.id === moduleId);
  const fullForm = addPages.find(page => page.manifest.id === moduleId);
  const previewItem = preview && results?.items.find(item => itemKey(item) === itemKey(preview.item));
  const undo = notice?.undo;
  const canUndo = undo && (!snapshot || calendarChangeCurrent(snapshot, undo.change.before));
  const title = month.format(current);

  useLayoutEffect(() => {
    if (chosenCovered) lastChosen.current = { stamp: selected, items: chosenItems };
  });

  useLayoutEffect(() => {
    mounted.current = true;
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
      mounted.current = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateDay);
      window.removeEventListener('focus', updateDay);
      clearTimeout(previewTimer.current);
      clearTimeout(noticeTimer.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false;
      focusDay.current?.focus();
    }
  }, [cursor]);

  useLayoutEffect(() => { if (quick) titleField.current?.focus(); }, [quick]);
  useLayoutEffect(() => {
    if (preview && (!preview.anchor.isConnected || !previewItem)) closePreview();
  });

  useLayoutEffect(() => {
    if (undo && !canUndo) setNotice(undefined);
  }, [undo, canUndo]);

  function rangeStart(value: Date) {
    return weekStart(view === 'month' ? monthStart(value) : value);
  }

  function go(value: Date, select: boolean) {
    if (+value !== cursor && document.activeElement === focusDay.current) moveFocus.current = true;
    if (+rangeStart(value) !== +first) {
      setSlide(previous => ({ step: previous.step + 1, direction: +value < cursor ? -1 : 1 }));
      closePreview();
    }
    setCursor(+value);
    if (select) setSelected(+value);
  }

  function page(offset: number) {
    go(view === 'month' ? shiftMonth(current, offset) : day(current, offset * 7), true);
  }

  function changeView(value: 'month' | 'week') {
    if (view === value) return;
    closePreview();
    if (document.activeElement === focusDay.current && cursor !== selected) moveFocus.current = true;
    setView(value);
    setCursor(selected);
  }

  function onDayKey(event: KeyboardEvent<HTMLButtonElement>, value: Date) {
    const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const offsets: Record<string, number> = { ArrowLeft: -direction, ArrowRight: direction, ArrowUp: -7, ArrowDown: 7 };
    let next: Date;
    if (Object.hasOwn(offsets, event.key)) next = day(value, offsets[event.key]);
    else if (event.key === 'Home') next = weekStart(value);
    else if (event.key === 'End') next = day(weekStart(value), 6);
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const offset = event.key === 'PageUp' ? -1 : 1;
      next = shiftMonth(value, offset);
    } else return;
    event.preventDefault();
    moveFocus.current = +next !== cursor;
    go(next, false);
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target as HTMLElement).closest('input, select, textarea, [contenteditable]')) return;
    switch (event.key.toLowerCase()) {
      case 't': go(new Date(today), true); break;
      case 'm': changeView('month'); break;
      case 'w': changeView('week'); break;
      case 'n': openQuick(document.activeElement === focusDay.current ? current : chosen); break;
      default: return;
    }
    event.preventDefault();
  }

  function openQuick(value: Date) {
    if (!quickPages.length) return;
    closePreview();
    go(value, true);
    moveFocus.current = false;
    if (!quick) setDraftTime(nextTime());
    setQuick(true);
    titleField.current?.focus();
  }

  function closePreview(restore = false) {
    if (restore) {
      (preview?.anchor.isConnected ? preview.anchor : focusDay.current)?.focus();
    }
    clearTimeout(previewTimer.current);
    setActive(undefined);
    setPreview(undefined);
  }

  function leavePreview() {
    clearTimeout(previewTimer.current);
    previewTimer.current = window.setTimeout(() => {
      if (!document.activeElement?.closest('.calendar-popover')) closePreview();
    }, 220);
  }

  function enterEvent(item: CalendarItem, anchor: HTMLButtonElement) {
    if (drag.dragging) return;
    clearTimeout(previewTimer.current);
    setActive(itemKey(item));
    if (preview?.anchor === anchor) return;
    previewTimer.current = window.setTimeout(() => setPreview({ item, anchor }), 250);
  }

  function notify(next: Notice) {
    clearTimeout(noticeTimer.current);
    setNotice(next);
    noticeTimer.current = window.setTimeout(() => setNotice(undefined), 8000);
  }

  async function save(command: CalendarCommand, change?: Change, success?: Notice) {
    if (saving.current) return false;
    saving.current = true;
    clearTimeout(noticeTimer.current);
    setNotice(undefined);
    setBusy(true);
    setPending(change);
    setError('');
    let ok = false;
    try {
      const result = await window.dashboard.call(token, command.operation, command.input);
      ok = result.ok;
    } catch {
      ok = false;
    }
    saving.current = false;
    if (!mounted.current) return false;
    setBusy(false);
    setPending(undefined);
    if (ok) {
      if (change) amend(change.after);
      setRevision(value => value + 1);
      if (success) notify(success);
    } else {
      setError(text.actionFailed);
    }
    return ok;
  }

  async function move(item: CalendarItem, at: string) {
    const command = actions.get(item.moduleId)?.move;
    if (item.done || !command || at === item.at || busy) return;
    const after = { ...item, at };
    closePreview(true);
    if (await save(command(item, at), { before: item, after }, {
      message: text.moved(dueLabel(at)),
      undo: { command: command(after, item.at), change: { before: after, after: item } },
    })) go(day(new Date(at)), true);
  }

  function complete(item: CalendarItem) {
    const commands = actions.get(item.moduleId);
    if (item.done || !commands?.complete || busy) return;
    const after = { ...item, done: true };
    closePreview(true);
    void save(commands.complete(item), { before: item, after }, {
      message: text.markedDone,
      undo: commands.reopen && { command: commands.reopen(after), change: { before: after, after: item } },
    });
  }

  const drag = useCalendarDrag(page, (item, target) => {
    if (+target === +day(new Date(item.at))) return;
    const at = onLocalDay(item.at, target);
    if (at) void move(item, at);
    else setError(text.skippedTime);
  }, closePreview);

  const handlers: EventHandlers = {
    active, enter: enterEvent, leave: leavePreview,
    press(item, anchor, keyboard) {
      if (!keyboard && drag.suppress.current) { drag.suppress.current = false; return; }
      if (!keyboard && preview?.anchor === anchor && preview.activated) { closePreview(); return; }
      clearTimeout(previewTimer.current);
      setActive(itemKey(item));
      setPreview({ item, anchor, focus: keyboard, activated: true });
    },
    drag: drag.start,
  };

  function draftDate() {
    return localMinute(chosen).slice(0, 10) + 'T' + (quick ? draftTime : nextTime());
  }

  return <div className="calendar" onKeyDown={onKey} data-dragging={drag.dragging || undefined}>
    <header className="calendar-toolbar">
      <h1 id={heading} aria-live="polite">{title}</h1>
      <div className="calendar-navigation">
        <button className="calendar-round" aria-label={text.previous[view]} data-calendar-page="-1" onClick={() => page(-1)}>
          <span className="calendar-chevron" aria-hidden="true" />
        </button>
        <button className="calendar-round" aria-label={text.next[view]} data-calendar-page="1" onClick={() => page(1)}>
          <span className="calendar-chevron" aria-hidden="true" />
        </button>
        <button onClick={() => go(new Date(today), true)}>{text.today}</button>
      </div>
      <div className="calendar-switch" data-view={view}>
        <button aria-pressed={view === 'month'} onClick={() => changeView('month')}>{text.month}</button>
        <button aria-pressed={view === 'week'} onClick={() => changeView('week')}>{text.week}</button>
      </div>
    </header>
    {failed && <p role="status">{text.failed}</p>}
    {results?.incomplete && <p role="status">{text.incomplete}</p>}
    {results && results.items.length < results.count &&
      <p>{text.showing(number.format(results.items.length), number.format(results.count))}</p>}
    {!currentRange && !failed && <p role="status">{text.loading}</p>}
    {error && <p role="alert">{error}</p>}
    {notice && (!undo || canUndo) && <div className="calendar-notice">
      <span role="status">{notice.message}</span>
      {notice.undo && <button disabled={busy} onClick={async () => {
        const { command, change } = notice.undo!;
        if (await save(command, change, { message: text.undone })) go(day(new Date(change.after.at)), true);
      }}>{text.undo}</button>}
    </div>}
    <div className="calendar-body">
      <div className="calendar-grid-frame">
        <table className="calendar-grid" data-view={view} data-slide={slide.step ? slide.direction : undefined}
          role="grid" aria-labelledby={heading} key={slide.step % 2}>
          <thead role="rowgroup"><tr role="row">{weeks[0].map((value, index) =>
            <th key={value.getDay()} scope="col" role="columnheader" data-active={column === index || undefined}>
              {weekday.format(value)}
            </th>,
          )}</tr></thead>
          <tbody role="rowgroup">{weeks.map(week => <tr role="row" key={+week[0]}>{week.map((value, index) =>
            <DayCell key={+value} value={value} items={byDay.get(+value) ?? []} view={view}
              today={+value === today} selected={+value === selected}
              outside={view === 'month' && value.getMonth() !== current.getMonth()} drop={drag.target === +value}
              focus={+value === cursor ? focusDay : undefined} tabStop={+value === cursor} dayKey={onDayKey}
              select={() => go(value, true)} quickAdd={() => openQuick(value)} canAdd={quickPages.length > 0}
              hover={isActive => setColumn(previous => isActive ? index : previous === index ? undefined : previous)}
              handlers={handlers} />,
          )}</tr>)}</tbody>
        </table>
      </div>
      <section className="calendar-details" aria-labelledby={details}>
        <h2 id={details}>{selected === today ? text.todayDate(date.format(chosen)) : date.format(chosen)}</h2>
        {quick && module?.calendarActions?.add ? <form aria-label={text.quickAdd} className="calendar-quick"
          onSubmit={async event => {
            event.preventDefault();
            const at = readDue(draftDate(), setError, text);
            const command = module.calendarActions?.add;
            if (!draft.trim() || !at || !command) return;
            if (await save(command(draft.trim(), at))) setDraft(previous => previous === draft ? '' : previous);
          }}>
          <input ref={titleField} aria-label={text.itemTitle} placeholder={text.itemTitle} required maxLength={200}
            value={draft} onChange={event => setDraft(event.target.value)} />
          <input aria-label={text.time} type="time" required value={draftTime}
            onChange={event => setDraftTime(event.target.value)} />
          <select aria-label={text.module} value={moduleId} onChange={event => setModuleId(event.target.value)}>
            {quickPages.map(({ manifest }) => <option key={manifest.id} value={manifest.id}>{names.get(manifest.id)}</option>)}
          </select>
          <button aria-label={text.save} disabled={busy}><Icon name="plus" /></button>
        </form> : quickPages.length > 0 && <button onClick={() => openQuick(chosen)}>{text.quickAdd}</button>}
        <div className="calendar-full-forms">
          {fullForm && <button className="calendar-link" onClick={() => add(moduleId, draftDate())}>{text.fullForm}</button>}
        </div>
        {chosenCovered && !chosenItems.length && <p>{text.empty}</p>}
        {!!chosenItems.length && <ul className="calendar-day-items">
          {chosenItems.map(item => <li key={itemKey(item)}><EventButton item={item} handlers={handlers} kind="panel" /></li>)}
        </ul>}
      </section>
    </div>
    {preview?.anchor.isConnected && previewItem && <EventPreview key={itemKey(previewItem)} {...preview} item={previewItem} busy={busy}
      close={closePreview} hold={() => clearTimeout(previewTimer.current)} leave={leavePreview}
      open={() => { closePreview(); choose(previewItem); }}
      move={at => void move(previewItem, at)} complete={() => complete(previewItem)} />}
  </div>;
}

function dueLabel(at: string) {
  const value = new Date(at);
  return `${date.format(value)}, ${time.format(value)}`;
}
