import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  addressKey, checkAddressTemplate, connectionSchema, isArabicConnection, numbersSchema, wordShowModes,
  type SourceWord, type WordConnection, type WordNumbers, type WordPreview, type WordSourceResult, type WordSourceRow,
} from '../shared/word-sources.ts';
import { shouldWelcome, wordModes, wordsOfDay } from '../shared/welcome-day.ts';
import { publicAddress, publicJSON } from './public-json.ts';

export const wordSourceMigration = `
  CREATE TABLE core_word_sources (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;
  CREATE TABLE core_word_addresses (address TEXT PRIMARY KEY) STRICT;
`;
const permission = 'words.setup';
export const wordPermissions = [[permission, 'Set up words of the day']] as const;
export const wordLabels = [
  ['words.try', 'Try this words of the day address'],
  ['words.draft', 'Check a words of the day connection'],
] as const;

type Path = (string | number)[];
const idSchema = z.uuid();
const sourceWordSchema = z.strictObject({
  text: z.string().min(1).max(12000),
  author: z.string().max(2048).optional(),
  source: z.string().max(6100).optional(),
  grading: z.string().max(2048).optional(),
  original: z.string().max(12000).optional(),
  link: z.string().max(2048).optional(),
  credit: z.string().min(1).max(240),
  creditLink: z.string().max(2048),
});
const savedSchema = z.strictObject({
  id: idSchema,
  connection: connectionSchema,
  enabled: z.boolean(),
  lastWorked: z.string().optional(),
  error: z.string().optional(),
  attempted: z.string().optional(),
  history: z.array(z.strictObject({ word: sourceWordSchema, at: z.string() })),
});
type Saved = z.infer<typeof savedSchema>;

const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('read') }),
  z.strictObject({ type: z.literal('preview'), connection: connectionSchema, editing: idSchema.optional() }),
  z.strictObject({ type: z.literal('sample'), connection: connectionSchema, editing: idSchema.optional() }),
  z.strictObject({ type: z.literal('use'), id: idSchema, show: z.enum(wordShowModes).optional() }),
  ...(['dismiss', 'delete', 'refreshNow'] as const).map(type => z.strictObject({ type: z.literal(type), id: idSchema })),
  z.strictObject({ type: z.literal('toggle'), id: idSchema, enabled: z.boolean() }),
  z.strictObject({
    type: z.literal('update'),
    id: idSchema,
    name: z.string().trim().min(1).max(80),
    frequency: z.enum(wordModes),
    show: z.enum(wordShowModes).optional(),
  }),
]);

class RetryableTextError extends Error {}

function readPath(item: unknown, path: Path): unknown {
  let value: unknown = item;
  for (const key of path) {
    if (!value || typeof value !== 'object' || Array.isArray(value) !== (typeof key === 'number') ||
        !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function extractWord(connection: WordConnection, data: unknown, now: Date): SourceWord {
  const item = !Array.isArray(data) ? data : connection.item === 'random' ? data[Math.floor(Math.random() * data.length)] :
    connection.item === 'by day' ? wordsOfDay(data, now) : data[0];

  function optionalField(name: string, path: Path, limit: number, numeric = false): string | undefined {
    let value = readPath(item, path);
    if (value === undefined || value === null) return undefined;
    if (numeric && typeof value === 'number' && Number.isFinite(value)) value = String(value);
    if (typeof value !== 'string') throw new Error('The ' + name + ' field has the wrong type.');
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (trimmed.length > limit) throw new Error('The ' + name + ' field is too long.');
    return trimmed;
  }

  const { paths } = connection;
  const show = connection.show ?? 'both';
  const rawText = readPath(item, paths.text);
  if (rawText === undefined || rawText === null) throw new RetryableTextError('No value at the text path.');
  if (typeof rawText !== 'string') throw new Error('The text field has the wrong type.');
  const text = rawText.trim();
  if (!text) throw new RetryableTextError('The text field is empty.');
  const textLimit = show === 'original' ? 12000 : connection.maxText;
  if (text.length > textLimit) throw new RetryableTextError('The text field is too long.');

  const word: SourceWord = {
    text,
    credit: connection.credit,
    creditLink: connection.creditLink,
  };
  if (paths.original) {
    if (show === 'original') {
      const rawOriginal = readPath(item, paths.original);
      if (rawOriginal === undefined || rawOriginal === null) throw new RetryableTextError('No value at the original path.');
      if (typeof rawOriginal !== 'string') throw new Error('The original field has the wrong type.');
      const original = rawOriginal.trim();
      if (!original) throw new RetryableTextError('The original field is empty.');
      if (original.length > connection.maxText) throw new RetryableTextError('The original field is too long.');
      word.original = original;
    } else {
      const val = optionalField('original', paths.original, 12000);
      if (val !== undefined) word.original = val;
    }
  }
  for (const key of ['author', 'grading', 'link'] as const) {
    const path = paths[key];
    if (!path) continue;
    const val = optionalField(key, path, 2048);
    if (val !== undefined) word[key] = val;
  }
  if (word.link) publicAddress(word.link);
  if (paths.source) {
    const parts = paths.source
      .map(path => optionalField('source', path, 1000, true))
      .filter((part): part is string => part !== undefined);
    if (parts.length > 0) word.source = parts.join(' · ');
  }
  if (connection.kind === 'hadith' && !word.source) {
    throw new Error('A hadith requires a source.');
  }
  return word;
}

function resolveAddress(address: string, numbers?: WordNumbers): string {
  if (!numbers) return address;
  const picked = numbers.min + Math.floor(Math.random() * (numbers.max - numbers.min + 1));
  return address.replace('{n}', String(picked));
}

function isRandomSource(connection: WordConnection): boolean {
  return Boolean(connection.numbers) || connection.address.includes('{n}') ||
    connection.address.endsWith('/random') || connection.item === 'random';
}

function example(data: unknown): string {
  function shorten(value: unknown, depth: number): unknown {
    if (typeof value === 'string') return value.slice(0, 240);
    if (value === null || typeof value !== 'object') return value;
    if (!depth) return '…';
    if (Array.isArray(value)) return value.slice(0, 3).map(item => shorten(item, depth - 1));
    return Object.fromEntries(Object.entries(value).slice(0, 30).map(([key, item]) =>
      [key.slice(0, 100), shorten(item, depth - 1)]));
  }
  const bytes = Buffer.from(JSON.stringify(shorten(data, 8)));
  return new TextDecoder().decode(bytes.subarray(0, 6000));
}

const reason = (error: unknown) => error instanceof Error && !('code' in error)
  ? error.message : 'The service could not be reached.';

export function wordSources(
  db: DatabaseSync,
  profile: AbortSignal,
  changed: () => void,
  get = publicJSON,
  options?: { retryDelays?: [number, number]; now?: () => Date },
) {
  let draft: WordPreview | null = null;
  let pendingSample: WordPreview | null = null;
  const started = new Set<string>();
  const generations = new Map<string, number>();
  const inFlight = new Map<string, Promise<string | undefined>>();
  const retries = new Map<string, { day: string; count: number; nextAt: number }>();
  const retryDelays: [number, number] = options?.retryDelays ?? [5 * 60_000, 60 * 60_000];
  const clock = options?.now ?? (() => new Date());
  let timer: ReturnType<typeof setTimeout> | undefined;
  profile.addEventListener('abort', () => clearTimeout(timer), { once: true });

  const bump = (id: string) => {
    generations.set(id, (generations.get(id) ?? 0) + 1);
    inFlight.delete(id);
  };

  const rows = (): Saved[] => {
    const result: Saved[] = [];
    for (const row of db.prepare('SELECT id, data FROM core_word_sources ORDER BY rowid').all()) {
      try {
        const parsed = savedSchema.safeParse(JSON.parse(String(row.data)));
        if (parsed.success && parsed.data.id === row.id) result.push(parsed.data);
      } catch {
        // Skip damaged rows.
      }
    }
    return result;
  };
  const save = (row: Saved) => db.prepare('INSERT INTO core_word_sources VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(row.id, JSON.stringify(row));
  const approved = (key: string) => Boolean(db.prepare('SELECT 1 FROM core_word_addresses WHERE address = ?').get(key));
  const agree = (key: string) => db.prepare('INSERT OR IGNORE INTO core_word_addresses VALUES (?)').run(key);
  const dropUnusedAddress = (connection: WordConnection) => {
    const key = addressKey(connection.address, connection.numbers);
    const stillUsed = rows().some(item => addressKey(item.connection.address, item.connection.numbers) === key);
    if (!stillUsed) db.prepare('DELETE FROM core_word_addresses WHERE address = ?').run(key);
  };

  const snapshot = (): WordSourceResult => {
    const all = rows();
    const now = clock();
    const today = shouldWelcome(undefined, now).day;
    const words: SourceWord[] = [];
    for (const row of all) {
      if (!row.enabled || row.history.length === 0) continue;
      const newest = row.history[0];
      const base = shouldWelcome(undefined, new Date(newest.at)).day === today
        ? newest.word
        : wordsOfDay(row.history.map(entry => entry.word), now) as SourceWord;
      words.push({
        ...base,
        kind: row.connection.kind,
        ...(row.connection.show ? { show: row.connection.show } : {}),
        ...(isArabicConnection(row.connection) ? { originalLang: 'ar' } : {}),
      });
    }
    return {
      rows: all.map(({ history: _history, attempted: _attempted, ...row }): WordSourceRow => row),
      draft,
      words,
    };
  };

  async function checked(connection: WordConnection, signal: AbortSignal, seen?: ReadonlySet<string>) {
    publicAddress(connection.creditLink);
    const attempts = isRandomSource(connection) ? 5 : 1;
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const target = resolveAddress(connection.address, connection.numbers);
      publicAddress(target);
      const { status, data } = await get(target, signal);
      if (status < 200 || status >= 300) throw new Error('The service returned HTTP ' + status + '.');
      try {
        const word = extractWord(connection, data, clock());
        // A fixed address may rightly repeat its text; only random picks look for a new one.
        if (attempts > 1 && seen?.has(word.text)) {
          lastError = new Error('No new text was returned.');
          if (attempt + 1 < attempts) continue;
          throw lastError;
        }
        return word;
      } catch (error) {
        if (error instanceof RetryableTextError && attempt + 1 < attempts) {
          lastError = error;
          continue;
        }
        throw error;
      }
    }
    throw lastError ?? new Error('The service could not be reached.');
  }

  function remember(row: Saved, word: SourceWord, at: string) {
    row.history = [{ word, at }, ...row.history.filter(entry => entry.word.text !== word.text)];
  }

  function prune() {
    const all = rows();
    const history = all.flatMap(row => row.history).sort((a, b) => b.at.localeCompare(a.at));
    if (history.length <= 30) return;
    const keep = new Set(history.slice(0, 30));
    for (const row of all) {
      row.history = row.history.filter(entry => keep.has(entry));
      save(row);
    }
  }

  function fetchRow(row: Saved, scheduled: boolean): Promise<string | undefined> {
    const existing = inFlight.get(row.id);
    if (existing) return existing;
    const gen = generations.get(row.id) ?? 0;
    let run: Promise<string | undefined> | undefined = undefined;
    run = (async (): Promise<string | undefined> => {
      const seen = new Set(row.history.map(entry => entry.word.text));
      let word: SourceWord | undefined;
      let error: string | undefined;
      try {
        word = await checked(row.connection, profile, seen);
      } catch (err) {
        error = reason(err);
      }
      if (inFlight.get(row.id) === run) inFlight.delete(row.id);
      if (profile.aborted) return undefined;
      if ((generations.get(row.id) ?? 0) !== gen) {
        refresh();
        return undefined;
      }
      const current = rows().find(item => item.id === row.id);
      if (!current) return undefined;
      if (scheduled && !current.enabled) {
        refresh();
        return undefined;
      }
      if (word) {
        retries.delete(row.id);
        started.add(row.id);
        const at = clock();
        current.lastWorked = at.toISOString();
        current.attempted = shouldWelcome(undefined, at).day;
        current.error = undefined;
        remember(current, word, current.lastWorked);
      } else {
        current.error = error;
        if (scheduled) {
          const now = clock();
          const day = shouldWelcome(undefined, now).day;
          const prev = retries.get(row.id);
          const prevCount = prev && prev.day === day ? prev.count : 0;
          const delay = prevCount === 0 ? retryDelays[0] : retryDelays[1];
          retries.set(row.id, { day, count: prevCount + 1, nextAt: now.getTime() + delay });
        }
      }
      save(current);
      prune();
      changed();
      refresh();
      return error;
    })();
    inFlight.set(row.id, run);
    return run;
  }

  function refresh() {
    try {
      clearTimeout(timer);
      timer = undefined;
      if (profile.aborted) return;
      const now = clock();
      const nowMs = now.getTime();
      const day = shouldWelcome(undefined, now).day;
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      const active = rows().filter(row => row.enabled);
      let nextWake: number | undefined;
      const scheduleWake = (at: number) => {
        nextWake = nextWake === undefined ? at : Math.min(nextWake, at);
      };

      for (const row of active) {
        const daily = row.connection.frequency === 'one a day';
        if (daily) {
          if (row.attempted === day) {
            scheduleWake(midnight);
            continue;
          }
        } else if (started.has(row.id)) {
          continue;
        }
        if (inFlight.has(row.id)) continue;
        const retry = retries.get(row.id);
        if (retry && retry.day !== day) {
          retries.delete(row.id);
        } else if (retry && retry.nextAt > nowMs) {
          scheduleWake(daily ? Math.min(retry.nextAt, midnight) : retry.nextAt);
          continue;
        }
        void fetchRow(row, true);
      }

      if (nextWake !== undefined) {
        timer = setTimeout(refresh, Math.max(0, nextWake - clock().getTime()));
        timer.unref();
      }
    } catch {
      // Never stop a profile from opening.
    }
  }

  async function windowAction(input: unknown): Promise<WordSourceResult | null> {
    const parsed = actionSchema.safeParse(input);
    if (!parsed.success) return null;
    const action = parsed.data;
    if (action.type === 'preview') {
      try {
        const example = await checked(action.connection, profile);
        profile.throwIfAborted();
        draft = { id: randomUUID(), connection: action.connection, example, editing: action.editing };
      } catch (error) {
        if (profile.aborted) return null;
        return { ...snapshot(), problem: reason(error) };
      }
    } else if (action.type === 'sample') {
      try {
        const example = await checked(action.connection, profile);
        profile.throwIfAborted();
        pendingSample = { id: randomUUID(), connection: action.connection, example, editing: action.editing };
        return { ...snapshot(), sample: pendingSample };
      } catch (error) {
        if (profile.aborted) return null;
        return { ...snapshot(), problem: reason(error) };
      }
    } else if (action.type === 'use') {
      const chosen = draft?.id === action.id ? draft : pendingSample?.id === action.id ? pendingSample : null;
      if (!chosen) return { ...snapshot(), problem: 'This example is no longer available. Try again.' };
      const existing = rows().find(row => row.id === chosen.editing);
      if ((chosen.editing && !existing) || (!existing && rows().length >= 30)) {
        return { ...snapshot(), problem: 'This source cannot be saved.' };
      }
      const now = clock();
      const at = now.toISOString();
      const id = existing?.id ?? randomUUID();
      if (existing) bump(id);
      const history = [{ word: chosen.example, at }, ...(existing?.history ?? []).filter(entry => entry.word.text !== chosen.example.text)];
      const connection = action.show ? { ...chosen.connection, show: action.show } : chosen.connection;
      save({
        id,
        connection,
        enabled: existing?.enabled ?? true,
        lastWorked: at,
        attempted: shouldWelcome(undefined, now).day,
        history,
      });
      started.add(id);
      retries.delete(id);
      agree(addressKey(chosen.connection.address, chosen.connection.numbers));
      if (existing && addressKey(existing.connection.address, existing.connection.numbers) !==
          addressKey(chosen.connection.address, chosen.connection.numbers)) {
        dropUnusedAddress(existing.connection);
      }
      if (draft?.id === action.id) draft = null;
      if (pendingSample?.id === action.id) pendingSample = null;
      prune();
      refresh();
    } else if (action.type === 'dismiss') {
      if (draft?.id === action.id) draft = null;
      if (pendingSample?.id === action.id) pendingSample = null;
    } else if (action.type === 'delete') {
      const target = rows().find(item => item.id === action.id);
      db.prepare('DELETE FROM core_word_sources WHERE id = ?').run(action.id);
      bump(action.id);
      started.delete(action.id);
      retries.delete(action.id);
      if (target) dropUnusedAddress(target.connection);
      refresh();
    } else if (action.type === 'toggle') {
      const row = rows().find(item => item.id === action.id);
      if (row) {
        bump(action.id);
        save({ ...row, enabled: action.enabled });
        if (!action.enabled) retries.delete(action.id);
      }
      refresh();
    } else if (action.type === 'update') {
      const row = rows().find(item => item.id === action.id);
      if (row) {
        const nextConnection: WordConnection = {
          ...row.connection,
          name: action.name,
          frequency: action.frequency,
          ...(action.show !== undefined ? { show: action.show } : {}),
        };
        const metaChanged = row.connection.name !== action.name || row.connection.frequency !== action.frequency;
        if (metaChanged) bump(action.id);
        save({ ...row, connection: nextConnection });
        if (metaChanged) refresh();
      }
    } else if (action.type === 'refreshNow') {
      const row = rows().find(item => item.id === action.id);
      if (!row) return snapshot();
      const error = await fetchRow(row, false);
      if (profile.aborted) return null;
      return error ? { ...snapshot(), problem: error } : snapshot();
    }
    if (action.type !== 'read') changed();
    return snapshot();
  }

  const operations = [
    {
      name: 'words.try', permission, risk: 'external' as const,
      input: z.strictObject({ address: z.string().max(2048), numbers: numbersSchema.optional() }),
      output: z.strictObject({ status: z.number().optional(), example: z.string().optional(), problem: z.string().optional() }),
      needsApproval: (input: unknown) => {
        const { address, numbers } = input as { address: string; numbers?: WordNumbers };
        return !approved(addressKey(address, numbers));
      },
      async run(input: unknown, signal: AbortSignal) {
        const { address, numbers } = input as { address: string; numbers?: WordNumbers };
        try {
          const templateError = checkAddressTemplate(address, numbers);
          if (templateError) return { problem: templateError };
          const target = resolveAddress(address, numbers);
          publicAddress(target);
          agree(addressKey(address, numbers));
          const result = await get(target, signal);
          return { status: result.status, example: example(result.data) };
        } catch (error) { return { problem: reason(error) }; }
      },
    },
    {
      name: 'words.draft', permission, risk: 'external' as const,
      input: z.strictObject({ connection: z.record(z.string(), z.unknown()) }),
      output: z.strictObject({ works: z.boolean(), fields: z.array(z.string()).optional(), problems: z.array(z.string()).optional() }),
      needsApproval: (input: unknown) => {
        const parsed = connectionSchema.safeParse((input as { connection: unknown }).connection);
        return parsed.success && !approved(addressKey(parsed.data.address, parsed.data.numbers));
      },
      async run(input: unknown, signal: AbortSignal) {
        const parsed = connectionSchema.safeParse((input as { connection: unknown }).connection);
        if (!parsed.success) return { works: false, problems: parsed.error.issues.map(issue => issue.path.join('.') + ': ' + issue.message) };
        try {
          const target = resolveAddress(parsed.data.address, parsed.data.numbers);
          publicAddress(target);
          agree(addressKey(parsed.data.address, parsed.data.numbers));
          const example = await checked(parsed.data, signal);
          signal.throwIfAborted();
          draft = { id: randomUUID(), connection: parsed.data, example };
          changed();
          return { works: true, fields: Object.keys(example).filter(key => key !== 'credit' && key !== 'creditLink') };
        } catch (error) { return { works: false, problems: [reason(error)] }; }
      },
    },
  ];
  return { operations, windowAction, refresh };
}
