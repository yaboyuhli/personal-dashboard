import { sourceDay, sourceLimit, sourceTime, type SourceContribution } from '../../shared/sources.ts';
import { randomUUID } from 'node:crypto';
import type { Handlers } from '../../shared/modules.ts';
import type { CalendarContribution } from '../../shared/calendar.ts';
import type { NotificationContribution } from '../../shared/notifications.ts';
import { literalSearch, type SearchContribution } from '../../shared/search.ts';
import type operations from './contracts.ts';

export const source: SourceContribution = {
  name: 'sourceName',
  fields: [
    { id: 'title', name: 'Title', type: 'text' },
    { id: 'done', name: 'Done', type: 'yesno' },
    { id: 'due', name: 'Due', type: 'date' },
    { id: 'due_time', name: 'Due time', type: 'text' },
  ],
  read: database => {
    const format = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
    return database.prepare('SELECT * FROM reminders_items ORDER BY done, due_at, id LIMIT ?')
    .all(sourceLimit).map(row => ({ id: String(row.id), values: { title: String(row.title), done: row.done === 1, due: sourceDay(row.due_at), due_time: sourceTime(row.due_at, format) } }));
  },
};

export const migrations = [
  `CREATE TABLE reminders_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL,
    due_at TEXT NOT NULL
  ) STRICT`,
];

const order = 'ORDER BY done, due_at, created_at, id';

export const search: SearchContribution = (query, limit, database) => {
  const match = literalSearch(query);
  const hits = [];
  for (const row of database.prepare(`SELECT id, title FROM reminders_items ${order}`).all()) {
    const title = String(row.title);
    if (!match.test(title)) continue;
    hits.push({ id: String(row.id), title, excerpt: '' });
    if (hits.length >= limit) break;
  }
  return hits;
};

export const calendar: CalendarContribution = ({ start, end }, database) =>
  database.prepare('SELECT id, title, due_at, done FROM reminders_items WHERE due_at >= ? AND due_at < ?')
    .all(start, end)
    .map(row => ({ id: String(row.id), title: String(row.title), at: String(row.due_at), done: row.done === 1 }));

export const notifications: NotificationContribution = {
  list: database => database.prepare('SELECT id, title, due_at FROM reminders_items WHERE done = 0').all()
    .map(row => ({ id: String(row.id), title: String(row.title), due_at: String(row.due_at) })),
  operation: 'reminders.complete',
  input: id => ({ id }),
};

export default {
  'reminders.list': (_, { database }) => database
    .prepare(`SELECT id, title, due_at, done FROM reminders_items ${order}`).all()
    .map(row => ({ id: String(row.id), title: String(row.title), due_at: String(row.due_at), done: row.done === 1 })),
  'reminders.add': ({ title, due_at }, { database }) => {
    database.prepare('INSERT INTO reminders_items (id, title, done, created_at, due_at) VALUES (?, ?, 0, ?, ?)')
      .run(randomUUID(), title, new Date().toISOString(), due_at);
    return null;
  },
  'reminders.edit': ({ id, title, due_at }, { database }) => {
    const change = database.prepare('UPDATE reminders_items SET title = ?, due_at = ? WHERE id = ?')
      .run(title, due_at, id);
    if (!change.changes) throw new Error('Reminder does not exist');
    return null;
  },
  'reminders.complete': ({ id }, { database }) => {
    const change = database.prepare('UPDATE reminders_items SET done = 1 WHERE id = ?').run(id);
    if (!change.changes) throw new Error('Reminder does not exist');
    return null;
  },
  'reminders.remove': ({ id }, { database }) => {
    const change = database.prepare('DELETE FROM reminders_items WHERE id = ?').run(id);
    if (!change.changes) throw new Error('Reminder does not exist');
    return null;
  },
} satisfies Handlers<typeof operations>;
