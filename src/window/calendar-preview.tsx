import { useLayoutEffect, useRef, useState } from 'react';
import type { CalendarItem } from '../shared/calendar.ts';
import { localMinute, readDue } from '../shared/dates.ts';
import { actions, date, names, relativeDay, time } from './calendar-data.tsx';
import text from './calendar-text.ts';

export type Preview = { item: CalendarItem; anchor: HTMLButtonElement; focus?: boolean; activated?: boolean };

export function EventPreview({ item, anchor, focus, busy, close, hold, leave, open, move, complete }: Preview & {
  busy: boolean;
  close: (restore?: boolean) => void;
  hold: () => void;
  leave: () => void;
  open: () => void;
  move: (at: string) => void;
  complete: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const commands = actions.get(item.moduleId);
  const at = new Date(item.at);

  useLayoutEffect(() => {
    function outside(event: PointerEvent) {
      const path = event.composedPath();
      if (!path.includes(panel.current!) && !path.includes(anchor)) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        close(true);
      }
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [anchor, close]);

  useLayoutEffect(() => {
    const element = panel.current!;
    element.showPopover();
    return () => element.hidePopover();
  }, []);

  useLayoutEffect(() => {
    const element = panel.current!;
    function position() {
      const rect = anchor.getBoundingClientRect();
      const gap = 6;
      const rootStyle = getComputedStyle(document.documentElement);
      const rawTitlebar = rootStyle.getPropertyValue('--titlebar-height').trim();
      const parsedTitlebar = parseFloat(rawTitlebar) || 0;
      const titlebar = rawTitlebar.endsWith('rem') ? parsedTitlebar * parseFloat(rootStyle.fontSize) : parsedTitlebar;
      const minTop = titlebar + gap;
      const width = document.documentElement.clientWidth;
      const height = document.documentElement.clientHeight;
      element.style.maxHeight = Math.max(0, height - minTop - gap) + 'px';
      element.style.maxWidth = width - gap * 2 + 'px';
      const spaces = [height - rect.bottom, Math.max(0, rect.top - titlebar), width - rect.right, rect.left];
      const bounds = element.getBoundingClientRect();
      const fits = spaces.findIndex((space, index) => space >= (index < 2 ? bounds.height : bounds.width) + gap * 2);
      const side = fits < 0 ? spaces.indexOf(Math.max(...spaces)) : fits;
      const clampX = (value: number, limit: number) => Math.max(gap, Math.min(value, limit - gap));
      const clampY = (value: number, limit: number) => Math.max(minTop, Math.min(value, limit - gap));
      element.style.maxHeight = Math.max(0, side < 2 ? spaces[side] - gap * 2 : height - minTop - gap) + 'px';
      element.style.maxWidth = Math.max(0, side >= 2 ? spaces[side] - gap * 2 : width - gap * 2) + 'px';
      element.style.left = (side === 2 ? rect.right + gap : side === 3 ? rect.left - element.offsetWidth - gap :
        clampX(rect.left, width - element.offsetWidth)) + 'px';
      element.style.top = (side === 0 ? Math.max(minTop, rect.bottom + gap) : side === 1 ? Math.max(minTop, rect.top - element.offsetHeight - gap) :
        clampY(rect.top, height - element.offsetHeight)) + 'px';
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchor, editing, error]);

  useLayoutEffect(() => {
    if (editing || focus) panel.current?.querySelector<HTMLElement>(editing ? 'input' : 'button')?.focus();
  }, [editing, focus]);

  return <div className="calendar-popover" popover="manual" ref={panel} role="dialog" aria-label={item.title}
    onPointerEnter={hold} onPointerLeave={leave} onFocus={hold}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) leave(); }}>
    <strong dir="auto">{item.title}</strong>
    <p><time dateTime={item.at}>{date.format(at)} · {time.format(at)}</time></p>
    <p><span className="calendar-relative">{relativeDay(item.at)}</span> · {names.get(item.moduleId)}{item.done && <> · {text.completed}</>}</p>
    {editing && !item.done && commands?.move ? <form onSubmit={event => {
      event.preventDefault();
      const value = readDue(String(new FormData(event.currentTarget).get('at') ?? ''), setError, text);
      if (value) move(value);
    }}>
      <label>{text.dateTime}<input required type="datetime-local" name="at"
        value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <button disabled={busy}>{text.save}</button>
      <button type="button" onClick={() => { setEditing(false); setError(''); }}>{text.cancel}</button>
      {error && <p role="alert">{error}</p>}
    </form> : <div className="calendar-preview-actions">
      {!item.done && commands?.complete && <button disabled={busy} onClick={complete}>{text.done}</button>}
      {!item.done && commands?.move && <button disabled={busy} onClick={() => {
        setDraft(localMinute(at));
        setEditing(true);
      }}>{text.move}</button>}
      <button onClick={open}>{text.open}</button>
      <button onClick={() => close(true)}>{text.close}</button>
    </div>}
  </div>;
}
