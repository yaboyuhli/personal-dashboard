import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import type { CalendarItem } from '../shared/calendar.ts';
import { compactTime } from '../shared/dates.ts';
import { Icon } from './icons.tsx';
import { date, itemKey, names, number, time } from './calendar-data.tsx';
import text from './calendar-text.ts';

const chipTime = compactTime();

function ModuleMark({ id }: { id: string }) {
  const hue = Array.from(id).reduce((value, letter) => (value * 31 + letter.charCodeAt(0)) % 360, 0);
  return <span className="calendar-mark" aria-hidden="true" style={{ color: `hsl(${hue} 75% 53%)` }} />;
}

export type EventHandlers = {
  active: string | undefined;
  enter: (item: CalendarItem, anchor: HTMLButtonElement) => void;
  leave: () => void;
  press: (item: CalendarItem, anchor: HTMLButtonElement, keyboard: boolean) => void;
  drag: (event: PointerEvent<HTMLButtonElement>, item: CalendarItem) => void;
};

export function EventButton({ item, handlers, kind }: {
  item: CalendarItem;
  handlers: EventHandlers;
  kind: 'month' | 'week' | 'panel';
}) {
  return <button type="button" className="calendar-event" data-kind={kind}
    data-active={handlers.active === itemKey(item) || undefined} data-done={item.done || undefined}
    tabIndex={kind === 'panel' ? 0 : -1}
    aria-label={item.title} aria-haspopup="dialog"
    aria-description={[time.format(new Date(item.at)), names.get(item.moduleId), item.done && text.completed].filter(Boolean).join(' · ')}
    onPointerEnter={event => { if (event.pointerType !== 'touch') handlers.enter(item, event.currentTarget); }}
    onPointerLeave={handlers.leave} onFocus={event => handlers.enter(item, event.currentTarget)} onBlur={handlers.leave}
    onPointerDown={event => handlers.drag(event, item)}
    onClick={event => handlers.press(item, event.currentTarget, event.detail === 0)}>
    <ModuleMark id={item.moduleId} />
    <time dateTime={item.at}>{kind === 'month' ? chipTime(new Date(item.at)) : time.format(new Date(item.at))}</time>
    <span className="calendar-event-title" dir="auto">{item.title}</span>
    {kind !== 'month' && <small>{names.get(item.moduleId)}{item.done && <> · {text.completed}</>}</small>}
  </button>;
}

export function DayCell({ value, items, view, today, selected, outside, drop, focus, tabStop,
  dayKey, select, quickAdd, hover, handlers, canAdd }: {
  value: Date;
  items: CalendarItem[];
  view: 'month' | 'week';
  today: boolean;
  selected: boolean;
  outside: boolean;
  drop: boolean;
  focus?: Ref<HTMLButtonElement>;
  tabStop: boolean;
  dayKey: (event: KeyboardEvent<HTMLButtonElement>, value: Date) => void;
  select: () => void;
  quickAdd: () => void;
  hover: (active: boolean) => void;
  handlers: EventHandlers;
  canAdd: boolean;
}) {
  const entries = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const [slots, setSlots] = useState(0);
  const label = date.format(value);
  useLayoutEffect(() => {
    const area = entries.current!;
    const row = measure.current!;
    const observer = new ResizeObserver(() => {
      if (row.offsetHeight) setSlots(Math.floor(area.clientHeight / row.offsetHeight));
    });
    observer.observe(area);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  const visible = slots < items.length ? Math.max(0, slots - 1) : items.length;

  return <td role="gridcell" aria-selected={selected} data-calendar-day={+value}
    data-outside-month={outside || undefined} data-weekend={[0, 6].includes(value.getDay()) || undefined}
    data-drop={drop || undefined} onPointerEnter={() => hover(true)} onPointerLeave={() => hover(false)}
    onFocus={() => hover(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hover(false); }}>
    <button className="calendar-day" ref={focus} tabIndex={tabStop ? 0 : -1}
      aria-label={today ? text.todayDate(label) : label}
      aria-description={text.items(items.length, number.format(items.length))}
      aria-current={today ? 'date' : undefined} onClick={select} onKeyDown={event => dayKey(event, value)}>
      <span>{number.format(value.getDate())}</span>
    </button>
    {canAdd && <button className="calendar-cell-add" tabIndex={-1} aria-label={text.addOn(label)} onClick={quickAdd}>
      <Icon name="plus" />
    </button>}
    <div className="calendar-entries" ref={entries}>
      <span className="calendar-measure" ref={measure} aria-hidden="true" />
      {items.slice(0, visible).map(item => <EventButton key={itemKey(item)} item={item} handlers={handlers} kind={view} />)}
      {visible < items.length && slots > 0 && <button className="calendar-more" tabIndex={-1}
        onClick={select}>{text.more(number.format(items.length - visible))}</button>}
    </div>
    <span className="calendar-dots" aria-hidden="true">{Array.from(new Set(items.map(item => item.moduleId)))
      .map(id => <ModuleMark key={id} id={id} />)}</span>
  </td>;
}
