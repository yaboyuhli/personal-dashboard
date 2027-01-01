import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { CalendarItem } from '../shared/calendar.ts';
import { actions } from './calendar-data.tsx';

export function useCalendarDrag(page: (offset: number) => void, drop: (item: CalendarItem, day: Date) => void,
  hidePreview: () => void) {
  const [target, setTarget] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ item: CalendarItem; id: number; x: number; y: number; active: boolean }>(undefined);
  const suppress = useRef(false);
  const cleanup = useRef<() => void>(undefined);
  const callbacks = useRef({ page, drop, hidePreview });
  useLayoutEffect(() => { callbacks.current = { page, drop, hidePreview }; });
  useLayoutEffect(() => () => cleanup.current?.(), []);

  function start(event: PointerEvent<HTMLButtonElement>, item: CalendarItem) {
    if (gesture.current || event.button !== 0) return;
    suppress.current = false;
    if (item.done || !actions.get(item.moduleId)?.move) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const touch = event.pointerType === 'touch';
    const current = { item, id, x, y, active: false };
    gesture.current = current;
    let timer: number | undefined;
    const hold = touch ? window.setTimeout(begin, 300) : undefined;
    let direction = 0;
    const at = (pointer: globalThis.PointerEvent) => document.elementFromPoint(pointer.clientX, pointer.clientY);
    function begin() {
      current.active = true;
      suppress.current = true;
      setDragging(true);
      callbacks.current.hidePreview();
    }
    function touchMove(event: TouchEvent) {
      if (current.active && event.cancelable) event.preventDefault();
    }
    function track(pointer: globalThis.PointerEvent) {
      if (pointer.pointerId !== id) return;
      if (!current.active) {
        if (Math.hypot(pointer.clientX - x, pointer.clientY - y) < 6) return;
        if (touch) { end(); return; }
        begin();
      }
      const element = at(pointer);
      const cell = element?.closest<HTMLElement>('[data-calendar-day]');
      setTarget(cell ? Number(cell.dataset.calendarDay) : undefined);
      const button = element?.closest<HTMLElement>('[data-calendar-page]');
      const next = Number(button?.dataset.calendarPage ?? 0);
      if (next === direction) return;
      clearTimeout(timer);
      direction = next;
      if (direction) timer = window.setTimeout(() => callbacks.current.page(direction), 600);
    }
    function finish(pointer: globalThis.PointerEvent) {
      if (pointer.pointerId !== id) return;
      const cell = pointer.type === 'pointerup' && current.active
        ? at(pointer)?.closest<HTMLElement>('[data-calendar-day]') : undefined;
      end();
      if (cell) callbacks.current.drop(current.item, new Date(Number(cell.dataset.calendarDay)));
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !current.active) return;
      event.preventDefault();
      event.stopPropagation();
      end();
    }
    function end() {
      teardown();
      setDragging(false);
      setTarget(undefined);
    }
    function teardown() {
      clearTimeout(timer);
      clearTimeout(hold);
      gesture.current = undefined;
      cleanup.current = undefined;
      window.removeEventListener('pointermove', track);
      window.removeEventListener('touchmove', touchMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', end);
    }
    cleanup.current = teardown;
    window.addEventListener('pointermove', track);
    if (touch) window.addEventListener('touchmove', touchMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', end);
  }

  return { target, dragging, start, suppress };
}
