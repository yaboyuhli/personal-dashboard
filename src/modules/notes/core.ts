import { sourceDay, sourceLimit, type SourceContribution } from '../../shared/sources.ts';
import { randomUUID } from 'node:crypto';
import type { Database } from '../../shared/database.ts';
import type { Handlers } from '../../shared/modules.ts';
import { literalSearch, type SearchContribution } from '../../shared/search.ts';
import type operations from './contracts.ts';

function wordCount(text: string): number {
  let words = 0;
  for (const _ of text.matchAll(/\S+/g)) words++;
  return words;
}

export const source: SourceContribution = {
  name: 'sourceName',
  fields: [
    { id: 'title', name: 'Title', type: 'text' },
    { id: 'preview', name: 'Preview', type: 'text' },
    { id: 'text', name: 'Text', type: 'text' },
    { id: 'words', name: 'Words', type: 'number' },
    { id: 'created', name: 'Created', type: 'date' },
    { id: 'updated', name: 'Updated', type: 'date' },
  ],
  read: database => database.prepare('SELECT id, title, substr(body, 1, 2000) AS text, created_at, updated_at, body FROM notes_items ORDER BY updated_at DESC, id LIMIT ?')
    .all(sourceLimit).map(row => ({ id: String(row.id), values: { title: String(row.title), preview: String(row.text).slice(0, 200), text: String(row.text).slice(0, 2000), words: wordCount(String(row.body)), created: sourceDay(row.created_at), updated: sourceDay(row.updated_at) } })),
};

export const migrations = [
  `CREATE TABLE notes_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT`,
];

function nextTimestamp(database: Database, floor?: string): string {
  const row = database.prepare('SELECT MAX(updated_at) AS latest FROM notes_items').get();
  const latest = typeof row?.latest === 'string' ? Date.parse(row.latest) : Number.NaN;
  const min = floor ? Date.parse(floor) : Number.NaN;
  const base = Math.max(
    Number.isFinite(latest) ? latest : -Infinity,
    Number.isFinite(min) ? min : -Infinity,
  );
  const now = Date.now();
  const ms = Number.isFinite(base) && now <= base ? base + 1 : now;
  return new Date(ms).toISOString();
}

export const search: SearchContribution = (query, limit, database) => {
  const match = literalSearch(query);
  const rows = database.prepare('SELECT id, title, body FROM notes_items ORDER BY updated_at DESC, id DESC');
  const hits = [];
  for (const row of rows.all()) {
    const title = String(row.title);
    const body = String(row.body);
    // Match the original text so case conversion cannot shift excerpt offsets.
    const found = match.exec(body);
    if (!found && !match.test(title)) continue;
    const before = found ? Array.from(body.slice(0, found.index)).slice(-45) : [];
    const fromMatch = Array.from(body.slice(found?.index ?? 0)).slice(0, 180 - before.length);
    hits.push({ id: String(row.id), title, excerpt: before.concat(fromMatch).join('') });
    if (hits.length >= limit) break;
  }
  return hits;
};

export default {
  'notes.list': (_, { database }) => database
    .prepare(
      'SELECT id, title, SUBSTR(body, 1, 200) AS preview, updated_at FROM notes_items ORDER BY updated_at DESC, id DESC',
    )
    .all()
    .map(row => ({
      id: String(row.id),
      title: String(row.title),
      preview: String(row.preview),
      updated_at: String(row.updated_at),
    })),

  'notes.get': ({ id }, { database }) => {
    const row = database
      .prepare('SELECT id, title, body, created_at, updated_at FROM notes_items WHERE id = ?')
      .get(id);
    if (!row) throw new Error('Note does not exist');
    return {
      id: String(row.id),
      title: String(row.title),
      body: String(row.body),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  },

  'notes.add': ({ title, body }, { database }) => database.transaction(() => {
    const id = randomUUID();
    const now = nextTimestamp(database);
    database
      .prepare('INSERT INTO notes_items (id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, title, body, now, now);
    return { id, title, body, created_at: now, updated_at: now };
  }),

  'notes.update': ({ id, title, body, updated_at }, { database }) => database.transaction(() => {
    const existing = database
      .prepare('SELECT created_at, updated_at FROM notes_items WHERE id = ?')
      .get(id);
    if (!existing) throw new Error('Note does not exist');
    if (String(existing.updated_at) !== updated_at) {
      throw new Error('Note was modified elsewhere');
    }
    const next = nextTimestamp(database, updated_at);
    const change = database
      .prepare('UPDATE notes_items SET title = ?, body = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
      .run(title, body, next, id, updated_at);
    if (change.changes === 0) throw new Error('Note was modified elsewhere');
    return {
      id,
      title,
      body,
      created_at: String(existing.created_at),
      updated_at: next,
    };
  }),

  'notes.remove': ({ id }, { database }) => {
    const change = database.prepare('DELETE FROM notes_items WHERE id = ?').run(id);
    if (change.changes === 0) throw new Error('Note does not exist');
    return null;
  },
} satisfies Handlers<typeof operations>;
