import { randomUUID } from 'node:crypto';
import type { Handlers } from '../../shared/modules.ts';
import { literalSearch, type SearchContribution } from '../../shared/search.ts';
import type operations from './contracts.ts';

export const migrations = [
  `CREATE TABLE tasks_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL
  ) STRICT`,
];

export const search: SearchContribution = (query, limit, database) => {
  const match = literalSearch(query);
  const rows = database.prepare('SELECT id, title FROM tasks_items ORDER BY created_at, id');
  const hits = [];
  for (const row of rows.all()) {
    const title = String(row.title);
    if (!match.test(title)) continue;
    hits.push({ id: String(row.id), title, excerpt: '' });
    if (hits.length >= limit) break;
  }
  return hits;
};

export default {
  'tasks.list': (_, { database }) => database
    .prepare('SELECT id, title, done, created_at FROM tasks_items ORDER BY created_at, id').all()
    .map(row => ({
      id: String(row.id),
      title: String(row.title),
      done: row.done === 1,
      created_at: String(row.created_at),
    })),
  'tasks.add': ({ title }, { database }) => {
    database.prepare('INSERT INTO tasks_items (id, title, done, created_at) VALUES (?, ?, 0, ?)')
      .run(randomUUID(), title, new Date().toISOString());
    return null;
  },
  'tasks.setDone': ({ id, done }, { database }) => {
    const change = database.prepare('UPDATE tasks_items SET done = ? WHERE id = ?').run(Number(done), id);
    if (change.changes === 0) throw new Error('Task does not exist');
    return null;
  },
} satisfies Handlers<typeof operations>;
