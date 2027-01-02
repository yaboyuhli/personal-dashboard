import { sourceDay, sourceLimit, sourceTime, type SourceContribution } from '../../shared/sources.ts';
import { randomUUID } from 'node:crypto';
import type { Handlers } from '../../shared/modules.ts';
import { literalSearch, type SearchContribution } from '../../shared/search.ts';
import type { CalendarContribution } from '../../shared/calendar.ts';
import type { NotificationContribution } from '../../shared/notifications.ts';
import type operations from './contracts.ts';

export const source: SourceContribution = {
  name: 'sourceName',
  fields: [
    { id: 'title', name: 'Title', type: 'text' },
    { id: 'done', name: 'Done', type: 'yesno' },
    { id: 'due', name: 'Due', type: 'date' },
    { id: 'due_time', name: 'Due time', type: 'text' },
    { id: 'created', name: 'Created', type: 'date' },
    { id: 'done_on', name: 'Done on', type: 'date' },
  ],
  read: database => {
    const format = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
    return database.prepare('SELECT * FROM tasks_items ORDER BY done, done_at DESC, created_at DESC, id LIMIT ?')
    .all(sourceLimit).map(row => ({ id: String(row.id), values: { title: String(row.title), done: row.done === 1, due: sourceDay(row.due_at), due_time: sourceTime(row.due_at, format), created: sourceDay(row.created_at), done_on: sourceDay(row.done_at) } }));
  },
};

export const migrations = [
  `CREATE TABLE tasks_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL
  ) STRICT`,
  // Adding a column to a STRICT table invokes a SQLite pragma that module SQL cannot use.
  `CREATE TABLE tasks_before_due (id TEXT, title TEXT, done INTEGER, created_at TEXT) STRICT;
  INSERT INTO tasks_before_due SELECT id, title, done, created_at FROM tasks_items;
  DROP TABLE tasks_items;
  CREATE TABLE tasks_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL,
    due_at TEXT
  ) STRICT;
  INSERT INTO tasks_items (id, title, done, created_at)
    SELECT id, title, done, created_at FROM tasks_before_due;
  DROP TABLE tasks_before_due`,
  `CREATE TABLE tasks_before_completion (id TEXT, title TEXT, done INTEGER, created_at TEXT, due_at TEXT) STRICT;
  INSERT INTO tasks_before_completion SELECT id, title, done, created_at, due_at FROM tasks_items;
  DROP TABLE tasks_items;
  CREATE TABLE tasks_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL,
    due_at TEXT,
    done_at TEXT
  ) STRICT;
  INSERT INTO tasks_items (id, title, done, created_at, due_at)
    SELECT id, title, done, created_at, due_at FROM tasks_before_completion;
  DROP TABLE tasks_before_completion`,
];

const taskOrder = 'ORDER BY done, CASE WHEN done = 0 AND due_at IS NULL THEN 1 ELSE 0 END, ' +
  'CASE WHEN done = 0 THEN due_at END, created_at, id';

export const search: SearchContribution = (query, limit, database) => {
  const match = literalSearch(query);
  const rows = database.prepare(`SELECT id, title FROM tasks_items ${taskOrder}`);
  const hits = [];
  for (const row of rows.all()) {
    const title = String(row.title);
    if (!match.test(title)) continue;
    hits.push({ id: String(row.id), title, excerpt: '' });
    if (hits.length >= limit) break;
  }
  return hits;
};

export const calendar: CalendarContribution = ({ start, end }, database) =>
  database.prepare('SELECT id, title, due_at, done FROM tasks_items WHERE due_at >= ? AND due_at < ?')
    .all(start, end)
    .map(row => ({ id: String(row.id), title: String(row.title), at: String(row.due_at), done: row.done === 1 }));

export const notifications: NotificationContribution = {
  list: database => database.prepare(
    'SELECT id, title, due_at FROM tasks_items WHERE done = 0 AND due_at IS NOT NULL',
  ).all().map(row => ({ id: String(row.id), title: String(row.title), due_at: String(row.due_at) })),
  operation: 'tasks.setDone',
  input: id => ({ id, done: true }),
};

export default {
  'tasks.list': (_, { database }) => database
    .prepare(`SELECT id, title, done, created_at, due_at FROM tasks_items ${taskOrder}`).all()
    .map(row => ({
      id: String(row.id),
      title: String(row.title),
      done: row.done === 1,
      created_at: String(row.created_at),
      due_at: row.due_at === null ? null : String(row.due_at),
    })),
  'tasks.add': ({ title, due_at }, { database }) => {
    database.prepare('INSERT INTO tasks_items (id, title, done, created_at, due_at) VALUES (?, ?, 0, ?, ?)')
      .run(randomUUID(), title, new Date().toISOString(), due_at ?? null);
    return null;
  },
  'tasks.setDone': ({ id, done }, { database }) => {
    const change = database.prepare('UPDATE tasks_items SET done = ?, done_at = CASE WHEN ? = 0 THEN NULL WHEN done = 0 THEN ? ELSE done_at END WHERE id = ?').run(Number(done), Number(done), new Date().toISOString(), id);
    if (change.changes === 0) throw new Error('Task does not exist');
    return null;
  },
  'tasks.setDue': ({ id, due_at }, { database }) => {
    const change = database.prepare('UPDATE tasks_items SET due_at = ? WHERE id = ?').run(due_at, id);
    if (change.changes === 0) throw new Error('Task does not exist');
    return null;
  },
} satisfies Handlers<typeof operations>;
