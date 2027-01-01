import { useLayoutEffect, useState } from 'react';
import { modules } from '../generated/window.ts';
import type { CalendarItem, CalendarResults } from '../shared/calendar.ts';

export const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', calendar: 'gregory' });
export const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', calendar: 'gregory' });
export const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
export const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
export const number = new Intl.NumberFormat();
type WeekInfo = { firstDay: number };
const locale = new Intl.Locale(date.resolvedOptions().locale) as Intl.Locale & {
  getWeekInfo?(): WeekInfo;
  weekInfo?: WeekInfo;
};
const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
export const names = new Map(modules.map(({ manifest }) => [manifest.id, manifest.translations.en.navigation]));
export const addPages = modules.filter(module => module.calendarAdd);
export const quickPages = modules.filter(module => module.calendarActions?.add);
export const actions = new Map(modules.map(({ manifest, calendarActions }) => [manifest.id, calendarActions]));
export const itemKey = (item: CalendarItem) => item.moduleId + ':' + item.id;

export function day(value: Date, offset = 0) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate() + offset);
}

export function weekStart(value: Date) {
  return day(value, -((value.getDay() - firstDay + 7) % 7));
}

export function monthStart(value: Date, offset = 0) {
  return new Date(value.getFullYear(), value.getMonth() + offset, 1);
}

export function shiftMonth(value: Date, offset: number) {
  const start = monthStart(value, offset);
  const last = day(monthStart(start, 1), -1).getDate();
  return day(start, Math.min(value.getDate(), last) - 1);
}

type Snapshot = { token: string; start: string; end: string; results: CalendarResults };
let lastCalendar: Snapshot | undefined;

export function useCalendar(token: string, start: string, end: string, today: number, revision: number) {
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
  }, [token, start, end, today, revision]);
  function amend(item: CalendarItem) {
    setSnapshot(previous => {
      if (!previous || previous.token !== token) return previous;
      const hadItem = previous.results.items.some(entry => itemKey(entry) === itemKey(item));
      const inRange = item.at >= previous.start && item.at < previous.end;
      if (!hadItem && !inRange) return previous;
      const items = previous.results.items.filter(entry => itemKey(entry) !== itemKey(item));
      if (inRange) items.push(item);
      return { ...previous, results: { ...previous.results, items,
        count: previous.results.count + Number(inRange) - Number(hadItem) } };
    });
  }
  return { snapshot, failed, amend };
}

export function nextTime() {
  const hour = new Date().getHours();
  return hour === 23 ? '23:59' : String(hour + 1).padStart(2, '0') + ':00';
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function relativeDay(at: string) {
  // Compare civil dates, so a short or long local day still counts as one day.
  const civil = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  return relative.format((civil(new Date(at)) - civil(new Date())) / 86_400_000, 'day');
}
