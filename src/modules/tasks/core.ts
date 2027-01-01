import { randomUUID } from 'node:crypto';
import type { Handlers } from '../../shared/modules.ts';
import type operations from './contracts.ts';

export const migrations = [
  `CREATE TABLE tasks_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL
  ) STRICT`,
];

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
