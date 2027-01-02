import { useCallback, useId, useImperativeHandle, useLayoutEffect, useRef, useState,
  type ComponentPropsWithRef, type KeyboardEvent, type ReactNode } from 'react';
import { date, day, month, monthStart, number, relativeDay, shiftMonth, time, weekday, weekStart }
  from '../shared/calendar-dates.ts';
import { Icon } from './icons.tsx';
import calendar from './calendar-text.ts';
import { chooseDay, civilDay, dateKey, quickChoices, validTime } from './date-picker-values.ts';
import text from './date-picker-text.ts';
import './date-field.css';

type Props = Omit<ComponentPropsWithRef<'input'>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  type?: 'date' | 'datetime-local';
  label?: ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onOpen?: () => (() => void) | undefined;
};

const shortDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short', calendar: 'gregory' });
const { hour12, hourCycle } = time.resolvedOptions();
const twoDigits = (n: number) => String(n).padStart(2, '0');

function place(panel: HTMLElement, field: HTMLElement) {
  const rect = field.getBoundingClientRect();
  if (!field.isConnected || (!rect.width && !rect.height)) return false;
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  const gap = 8;
  panel.style.top = 'var(--titlebar-height, 0px)';
  const topLimit = Math.max(gap, panel.getBoundingClientRect().top);
  const available = height - topLimit - gap;
  const w = panel.offsetWidth;
  const h = Math.min(available, panel.scrollHeight + panel.offsetHeight - panel.clientHeight);
  const rtl = getComputedStyle(field).direction === 'rtl';
  const after = width - rect.right;
  const before = rect.left;
  const below = height - rect.bottom;
  const above = rect.top - topLimit;
  const clamp = (n: number, space: number) => Math.max(gap, Math.min(n, space - gap));
  let left = rtl ? rect.right - w : rect.left;
  let top: number;
  if (Math.max(above, below) < h + 2 * gap && Math.max(after, before) >= w + 2 * gap) {
    panel.style.maxHeight = available + 'px';
    left = after >= before ? rect.right + gap : rect.left - w - gap;
    top = rect.top;
  } else if (Math.max(above, below) < h + 2 * gap && panel.dataset.withTime &&
      matchMedia('(min-width: 640px) and (height < 760px)').matches) {
    panel.style.maxHeight = available + 'px';
    top = rect.bottom + gap;
  } else {
    const down = below >= h + 2 * gap || below >= above;
    panel.style.maxHeight = Math.max(2 * gap, Math.min(available + gap, down ? below : above) - 2 * gap) + 'px';
    top = down ? rect.bottom + gap : rect.top - panel.offsetHeight - gap;
  }
  panel.style.left = clamp(left, width - w) + 'px';
  panel.style.top = Math.max(topLimit, Math.min(top, height - panel.offsetHeight - gap)) + 'px';
  return true;
}

export function DateField({ type = 'datetime-local', label, id, ref, value, defaultValue,
  onOpen, onValueChange, onKeyDown, ...props }: Props) {
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [session, setSession] = useState<{ initial: string; now: Date; cancel?: () => void }>();
  const [selection, setSelection] = useState('');
  const current = value ?? selection;
  const dismiss = useCallback(() => setSession(undefined), []);

  useLayoutEffect(() => {
    const element = input.current;
    if (!session || !element) return;
    function check() {
      if (element!.readOnly || element!.matches(':disabled')) dismiss();
    }
    check();
    const observer = new MutationObserver(check);
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLFieldSetElement) observer.observe(parent, {
        attributes: true, attributeFilter: ['disabled'],
      });
    }
    return () => observer.disconnect();
  }, [session, props.disabled, props.readOnly, dismiss]);
  useImperativeHandle(ref, () => input.current!, []);

  const withTime = type === 'datetime-local';
  const name = withTime ? text.openDateTime : text.openDate;
  const inputId = id ?? uid;
  const panelId = uid + '-picker';

  function open() {
    if (session || !input.current || input.current.matches(':disabled') || props.readOnly) return;
    const initial = input.current.value;
    setSelection(initial);
    setSession({ initial, now: new Date(), cancel: onOpen?.() });
  }

  function change(next: string) {
    if (value === undefined && input.current) input.current.value = next;
    setSelection(next);
    onValueChange?.(next);
  }

  const control = <div className="date-field" ref={anchor}>
    <input {...props} ref={input} id={inputId} type={type} value={value} defaultValue={defaultValue}
      onChange={event => {
        if (session) setSelection(event.currentTarget.value);
        onValueChange?.(event.currentTarget.value);
      }}
      onKeyDown={event => {
        onKeyDown?.(event);
        if (!event.defaultPrevented && event.altKey && event.key === 'ArrowDown') {
          event.preventDefault();
          event.stopPropagation();
          open();
        }
      }} />
    <button type="button" className="date-field-trigger" ref={trigger} aria-label={text.open}
      aria-haspopup="dialog" aria-expanded={!!session} aria-controls={session ? panelId : undefined}
      disabled={props.disabled || props.readOnly} onClick={() => session ? dismiss() : open()}
      onKeyDown={event => {
        if (event.altKey && event.key === 'ArrowDown') {
          event.preventDefault();
          event.stopPropagation();
          open();
        }
      }}><Icon name="calendar" /></button>
    {session && <DatePicker id={panelId} name={name} value={current} withTime={withTime}
      required={!!props.required} now={session.now} anchor={anchor.current!} trigger={trigger.current!}
      change={change} dismiss={dismiss} close={(restore, focusTrigger = true) => {
        if (restore) {
          if (current !== session.initial) change(session.initial);
          session.cancel?.();
        }
        dismiss();
        if (focusTrigger) trigger.current?.focus({ preventScroll: true });
      }} />}
  </div>;

  return label == null ? control : <div className="date-field-labeled">
    <label htmlFor={inputId}>{label}</label>{control}
  </div>;
}

function DatePicker({ id, name, value, withTime, required, now, anchor, trigger, change, dismiss, close }: {
  id: string;
  name: string;
  value: string;
  withTime: boolean;
  required: boolean;
  now: Date;
  anchor: HTMLElement;
  trigger: HTMLElement;
  change: (value: string) => void;
  dismiss: () => void;
  close: (restore?: boolean, focusTrigger?: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(true);
  const [cursor, setCursor] = useState(() => value ? civilDay(value) : day(now));
  const previousValue = useRef(value);
  useLayoutEffect(() => {
    if (value !== previousValue.current && value) {
      const next = civilDay(value);
      if (Number.isFinite(+next)) setCursor(next);
    }
    previousValue.current = value;
  }, [value]);
  const first = monthStart(cursor);
  const start = weekStart(first);
  const weeks = Math.ceil((day(monthStart(cursor, 1), -1).getDate() +
    (first.getDay() - start.getDay() + 7) % 7) / 7);
  const today = dateKey(now);
  const selected = value.split('T')[0];
  const resolved = withTime && value ? validTime(value) : undefined;
  const summary = !value ? text.empty : withTime && !resolved ? calendar.skippedTime :
    (withTime ? dateTime.format(new Date(resolved!)) : date.format(civilDay(value))) +
    ', ' + relativeDay(civilDay(value), now);
  const clock = value.split('T')[1] ?? chooseDay(cursor, '', now, true).split('T')[1];
  const [hour, minute] = (clock ?? '09:00').split(':').map(Number);

  useLayoutEffect(() => {
    const element = panel.current!;
    element.showPopover();
    const position = () => { if (!place(element, anchor)) dismiss(); };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node && element.contains(event.target))) position();
    };
    const observer = new ResizeObserver(position);
    observer.observe(anchor);
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', scroll, true);
    return () => {
      observer.disconnect();
      element.hidePopover();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [anchor, dismiss]);

  useLayoutEffect(() => {
    if (!place(panel.current!, anchor)) {
      dismiss();
      return;
    }
    if (focusDay.current) {
      active.current?.focus();
      focusDay.current = false;
    }
  });

  useLayoutEffect(() => {
    function outside(event: MouseEvent) {
      const path = event.composedPath();
      if (!path.includes(panel.current!) && !path.includes(trigger)) close(false, false);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        const target = event.target;
        const modal = target instanceof Element ? target.closest('dialog:modal') : null;
        if (modal && !modal.contains(panel.current)) return;
        if (!modal && !panel.current?.closest('dialog:modal') && document.querySelector('dialog:modal')) return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    }
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [close, trigger]);

  function select(next: string) {
    change(next);
    setCursor(civilDay(next));
  }

  function dayKey(event: KeyboardEvent<HTMLButtonElement>, current: Date) {
    const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const offsets: Record<string, number> = { ArrowLeft: -direction, ArrowRight: direction, ArrowUp: -7, ArrowDown: 7 };
    let next: Date;
    if (Object.hasOwn(offsets, event.key)) next = day(current, offsets[event.key]);
    else if (event.key === 'Home') next = weekStart(current);
    else if (event.key === 'End') next = day(weekStart(current), 6);
    else if (event.key === 'PageUp' || event.key === 'PageDown') next = shiftMonth(current, event.key === 'PageUp' ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
    focusDay.current = +cursor !== +next;
    setCursor(next);
  }

  function setClock(h: number, m: number) {
    select((selected || dateKey(cursor)) + 'T' + twoDigits(h) + ':' + twoDigits(m));
  }

  return <div className="date-picker" data-with-time={withTime || undefined} id={id} popover="manual" role="dialog" aria-label={name} ref={panel}>
    <div className="date-picker-choices">
      {quickChoices(now, withTime).map(([key, next]) => {
        const meaning = [
          (!withTime || key === 'weekend' || key === 'nextWeek') && shortDate.format(civilDay(next)),
          withTime && time.format(new Date(next)),
        ].filter(Boolean).join(', ');
        return <button type="button" key={key} title={meaning} onClick={() => select(next)}>
          <span>{text[key]}</span><span>{meaning}</span>
        </button>;
      })}
    </div>
    <div className="date-picker-body">
      <div>
      <div className="date-picker-month">
        <button type="button" aria-label={calendar.previous.month} onClick={() => setCursor(shiftMonth(cursor, -1))}>
          <span aria-hidden="true">‹</span>
        </button>
        <h2 id={id + '-month'} aria-live="polite">{month.format(cursor)}</h2>
        <button type="button" aria-label={calendar.next.month} onClick={() => setCursor(shiftMonth(cursor, 1))}>
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <table role="grid" aria-labelledby={id + '-month'}>
        <thead><tr>{Array.from({ length: 7 }, (_, index) =>
          <th key={index} scope="col">{weekday.format(day(start, index))}</th>)}</tr></thead>
        <tbody>{Array.from({ length: weeks }, (_, row) => <tr key={row}>
          {Array.from({ length: 7 }, (_, column) => {
            const current = day(start, row * 7 + column);
            const key = dateKey(current);
            const focused = +current === +cursor;
            return <td key={key} role="gridcell" aria-selected={key === selected}
              data-other-month={current.getMonth() !== cursor.getMonth() || undefined}>
              <button type="button" ref={focused ? active : undefined} tabIndex={focused ? 0 : -1}
                aria-label={date.format(current)} aria-current={key === today ? 'date' : undefined}
                onKeyDown={event => dayKey(event, current)} onClick={() => {
                  focusDay.current = true;
                  select(chooseDay(current, value, now, withTime));
                }}>{number.format(current.getDate())}</button>
            </td>;
          })}
        </tr>)}</tbody>
      </table>
      </div>
      {withTime && <div className="date-picker-time">
        <div className="date-picker-clock">
          <TimeStep label={text.hour} value={hour12 ? hour % 12 || (hourCycle === 'h11' ? 0 : 12) :
            hour || (hourCycle === 'h24' ? 24 : 0)}
            min={hourCycle === 'h12' || hourCycle === 'h24' ? 1 : 0}
            max={hourCycle === 'h11' ? 11 : hourCycle === 'h12' ? 12 : hourCycle === 'h24' ? 24 : 23}
            step={1} change={h => setClock(hour12 ? h % 12 + (hour >= 12 ? 12 : 0) : h % 24, minute)} />
          <TimeStep label={text.minute} value={minute} min={0} max={59} step={5} change={m => setClock(hour, m)} />
          {hour12 && <select aria-label={text.period} value={hour >= 12 ? 12 : 0}
            onChange={event => setClock(hour % 12 + Number(event.target.value), minute)}>
            {[0, 12].map(offset => <option key={offset} value={offset}>
              {time.formatToParts(new Date(2000, 0, 1, offset + 9)).find(part => part.type === 'dayPeriod')?.value}
            </option>)}
          </select>}
        </div>
        <div className="date-picker-options">
          {[9, 12, 15, 18].map(h => <button type="button" key={h} onClick={() => setClock(h, 0)}>
            {time.format(new Date(2000, 0, 1, h))}
          </button>)}
        </div>
      </div>}
    </div>
    <p role="status">{summary}</p>
    <div className="date-picker-footer">
      {!required && <button type="button" onClick={() => change('')}>{text.clear}</button>}
      <button type="button" className="button-primary" onClick={() => close()}>{text.done}</button>
    </div>
  </div>;
}

function TimeStep({ label, value, min, max, step, change }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  change: (value: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const previous = useRef(value);
  useLayoutEffect(() => {
    if (previous.current !== value && Number(draft) !== value) setDraft(undefined);
    previous.current = value;
  }, [draft, value]);

  function move(direction: number) {
    const next = direction > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
    setDraft(undefined);
    change(next > max ? min : next < min ? Math.floor(max / step) * step : next);
  }

  useLayoutEffect(() => {
    const element = input.current!;
    function wheel(event: WheelEvent) {
      if (!event.deltaY) return;
      event.preventDefault();
      move(event.deltaY < 0 ? 1 : -1);
    }
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  });

  return <div className="date-picker-step">
    <label htmlFor={id}>{label}</label>
    <span>
      <button type="button" aria-label={text.decrease(label)} onClick={() => move(-1)}>−</button>
      <input id={id} ref={input} type="text" inputMode="numeric" role="spinbutton" maxLength={2}
        aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} value={draft ?? twoDigits(value)}
        onFocus={event => event.currentTarget.select()} onBlur={() => setDraft(undefined)}
        onChange={event => {
          const next = event.currentTarget.value;
          if (!/^\d{0,2}$/.test(next)) return;
          setDraft(next);
          if (next && +next >= min && +next <= max) change(+next);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            setDraft(undefined);
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            event.stopPropagation();
            move(event.key === 'ArrowUp' ? 1 : -1);
          }
        }} />
      <button type="button" aria-label={text.increase(label)} onClick={() => move(1)}><Icon name="plus" /></button>
    </span>
  </div>;
}