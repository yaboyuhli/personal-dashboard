import { useLayoutEffect, useState } from 'react';
import { modules } from '../generated/window.ts';
import type { CalendarItem, CalendarResults } from '../shared/calendar.ts';

export { date, month, weekday, time, number, day, weekStart, monthStart, shiftMonth, nextTime, relativeDay }
  from '../shared/calendar-dates.ts';

export const names = new Map(modules.map(({ manifest }) => [manifest.id, manifest.translations.en.navigation]));
export const addPages = modules.filter(module => module.calendarAdd);
export const quickPages = modules.filter(module => module.calendarActions?.add);
export const actions = new Map(modules.map(({ manifest, calendarActions }) => [manifest.id, calendarActions]));
export const itemKey = (item: CalendarItem) => item.moduleId + ':' + item.id;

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
