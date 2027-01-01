import type { Database } from './database.ts';

export type CalendarRange = { start: string; end: string };
type CalendarEntry = { id: string; title: string; at: string; done: boolean };
export type CalendarItem = CalendarEntry & { moduleId: string };
export type CalendarResults = { items: CalendarItem[]; count: number; incomplete: boolean };
export type CalendarContribution = (range: CalendarRange, database: Database) =>
  CalendarEntry[] | Promise<CalendarEntry[]>;

export type CalendarCommand = { operation: string; input: unknown };
export type CalendarActions = {
  add?: (title: string, at: string) => CalendarCommand;
  move?: (item: CalendarItem, at: string) => CalendarCommand;
  complete?: (item: CalendarItem) => CalendarCommand;
  reopen?: (item: CalendarItem) => CalendarCommand;
};

export function calendarChangeCurrent(snapshot: CalendarRange & { results: CalendarResults }, expected: CalendarItem) {
  const item = snapshot.results.items.find(entry => entry.moduleId === expected.moduleId && entry.id === expected.id);
  if (item) return item.at === expected.at && item.done === expected.done && item.title === expected.title;
  return expected.at < snapshot.start || expected.at >= snapshot.end;
}
