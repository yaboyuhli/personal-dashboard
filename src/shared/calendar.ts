import type { Database } from './database.ts';

export type CalendarRange = { start: string; end: string };
type CalendarEntry = { id: string; title: string; at: string; done: boolean };
export type CalendarItem = CalendarEntry & { moduleId: string };
export type CalendarResults = { items: CalendarItem[]; count: number; incomplete: boolean };
export type CalendarContribution = (range: CalendarRange, database: Database) =>
  CalendarEntry[] | Promise<CalendarEntry[]>;
