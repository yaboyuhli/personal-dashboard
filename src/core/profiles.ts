import { sourceIds, sourceRows, type SourceInfo, type SourceContribution, type SourceResult } from '../shared/sources.ts';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { wordSources, wordSourceMigration } from './word-sources.ts';
import type { publicJSON } from './public-json.ts';
import { z } from 'zod';
import type { ActiveProfile, CallResult, ErrorCode, PendingApproval, Permission, Profile } from '../shared/bridge.ts';
import type { Database } from '../shared/database.ts';
import type { RegisteredOperation } from '../shared/modules.ts';
import { searchQueryLimit, type SearchContribution, type SearchResults } from '../shared/search.ts';
import type { CalendarContribution, CalendarResults } from '../shared/calendar.ts';
import { dueAt } from '../shared/dates.ts';
import type { DueResults, NotificationContribution } from '../shared/notifications.ts';
import { moduleDatabase, openDatabase } from './database.ts';
import type { ChatEvent } from '../shared/chat.ts';
import type { ChatTools, Provider } from './ai/provider.ts';
import { ChatError } from './ai/provider.ts';
import { assistantInstructions } from './ai/instructions.ts';
import { chatSession } from './ai/session.ts';
import { assistantSchema, defaultAssistant, type AssistantSettings } from '../shared/assistant.ts';
import { gateway } from './gateway.ts';
import { recoverInterrupted, upgradeSafely } from './upgrade.ts';
import { defaultWelcome, shouldWelcome, welcomeLimit, welcomeSchema, type WelcomeSettings } from '../shared/welcome-day.ts';
import { defaultHomeLayout, homeLayoutSchema, readHomeLayout, type HomeLayout } from '../shared/home-layout.ts';
import { themeCollectionSchema, themeSchema, type Theme, type ThemeCollection } from '../shared/themes.ts';
import { freeThemeName, readThemeCollection, readThemeDraft, removeThemeDraft, type themeTools } from './theme-tools.ts';
import { appearances, assistantPlaces, defaultPreferences, motions, seeThroughPlaces, type ProfilePreferences } from '../shared/profile-preferences.ts';

const uuid = z.uuid();
const nameSchema = z.string().trim().min(1).max(60);
const metadata = z.strictObject({ name: nameSchema });
const lastProfile = z.strictObject({ id: uuid, failed: z.boolean() });
const changed = { ok: false, code: 'PROFILE_CHANGED' } as const;
const invalid = { ok: false, code: 'INVALID_INPUT' } as const;
const searchLimit = 20;
const searchQuery = z.string().trim().min(1).max(searchQueryLimit);
const searchItems = z.array(z.strictObject({
  id: z.string().regex(/\S/),
  title: z.string().regex(/\S/),
  excerpt: z.string(),
}));
const dueItems = z.array(z.strictObject({
  id: z.string().regex(/\S/),
  title: z.string().regex(/\S/),
  due_at: dueAt,
})).refine(items => new Set(items.map(({ id }) => id)).size === items.length);
const calendarRange = z.strictObject({ start: dueAt, end: dueAt }).refine(({ start, end }) => {
  const duration = Date.parse(end) - Date.parse(start);
  return duration > 0 && duration <= 62 * 86_400_000;
});
const calendarItems = z.array(z.strictObject({
  id: z.string().regex(/\S/),
  title: z.string().regex(/\S/),
  at: dueAt,
  done: z.boolean(),
})).refine(items => new Set(items.map(({ id }) => id)).size === items.length);
const completionInput = z.json();
const preferences = z.strictObject({
  appearance: z.enum(appearances),
  startPage: z.string().regex(/^(?:home|module:[a-z][a-z0-9]*)$/),
  motion: z.enum(motions).default('calm'),
  assistantPlace: z.enum(assistantPlaces).optional(),
  assistantSideWidth: z.number().int().positive().optional(),
  assistantBottomHeight: z.number().int().positive().optional(),
  seeThrough: z.number().int().min(0).max(100).optional(),
  seeThroughPlaces: z.array(z.enum(seeThroughPlaces)).max(seeThroughPlaces.length)
    .refine(places => new Set(places).size === places.length).optional(),
});
const storedPreferences = z.object({
  ...preferences.shape,
  assistantPlace: preferences.shape.assistantPlace.catch(undefined),
  assistantSideWidth: preferences.shape.assistantSideWidth.catch(undefined),
  assistantBottomHeight: preferences.shape.assistantBottomHeight.catch(undefined),
  seeThrough: preferences.shape.seeThrough.catch(undefined),
  seeThroughPlaces: preferences.shape.seeThroughPlaces.catch(undefined),
}).transform(({ assistantPlace, assistantSideWidth, assistantBottomHeight, seeThrough, seeThroughPlaces, ...base }): ProfilePreferences => ({
  ...base,
  ...(assistantPlace === undefined ? {} : { assistantPlace }),
  ...(assistantSideWidth === undefined ? {} : { assistantSideWidth }),
  ...(assistantBottomHeight === undefined ? {} : { assistantBottomHeight }),
  ...(seeThrough === undefined ? {} : { seeThrough }),
  ...(seeThroughPlaces === undefined ? {} : { seeThroughPlaces }),
}));

function storePreferences(db: DatabaseSync, value: ProfilePreferences) {
  db.prepare(
    'INSERT INTO core_preferences VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET preferences = excluded.preferences',
  ).run(JSON.stringify(value));
}

export type Migrations = { id: string; migrations: readonly string[] };

const coreMigrations: Migrations = {
  id: 'core',
  migrations: [
    'CREATE TABLE core_permissions (name TEXT NOT NULL PRIMARY KEY) STRICT',
    'CREATE TABLE core_welcome (id INTEGER PRIMARY KEY CHECK (id = 1), day TEXT NOT NULL) STRICT',
    'CREATE TABLE core_home_layout (id INTEGER PRIMARY KEY CHECK (id = 1), layout TEXT NOT NULL) STRICT',
    'CREATE TABLE core_preferences (id INTEGER PRIMARY KEY CHECK (id = 1), preferences TEXT NOT NULL) STRICT',
    'CREATE TABLE core_themes (id INTEGER PRIMARY KEY CHECK (id = 1), themes TEXT NOT NULL) STRICT',
    'CREATE TABLE core_theme_draft (id INTEGER PRIMARY KEY CHECK (id = 1), theme TEXT NOT NULL) STRICT',
    'CREATE TABLE core_assistant (id INTEGER PRIMARY KEY CHECK (id = 1), settings TEXT NOT NULL) STRICT',
    `CREATE TABLE core_welcome_settings (id INTEGER PRIMARY KEY CHECK (id = 1), settings TEXT NOT NULL) STRICT;
     CREATE TABLE core_welcome_starts (id INTEGER PRIMARY KEY CHECK (id = 1), sequence INTEGER NOT NULL) STRICT;`,
    wordSourceMigration,
  ],
};

type Chat = ReturnType<typeof chatSession>;

type Tools = {
  getWordJSON?: typeof publicJSON;
  sources?: readonly SourceInfo[];
  createProvider?: (folder: string, signal: AbortSignal, tools: ChatTools) => Provider;
  onChatEvent?: (event: ChatEvent) => void;
  operations: Record<string, RegisteredOperation>;
  themes?: typeof themeTools;
  permissionLabels: ReadonlyMap<string, string>;
  operationLabels: ReadonlyMap<string, string>;
  onApprovalChange?: () => void;
  onDataChange?: (moduleId: string) => void;
};

type Session = ActiveProfile & {
  controller: AbortController;
  core: DatabaseSync;
  words: ReturnType<typeof wordSources>;
  databases: Map<string, Database>;
  gateway: ReturnType<typeof gateway>;
  operationSucceeded(operation: RegisteredOperation): void;
  dirty: boolean;
  chat?: Chat;
};

function writeJson(file: string, value: unknown) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', flush: true });
  renameSync(temporary, file);
}

function regularFile(file: string) {
  return lstatSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

function readCounts(file: string) {
  const counts = new Map<string, number>();
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry) return counts;
  if (!entry.isFile()) throw new Error('Profile database is not a regular file');
  // Not read-only: SQLite may first have to undo a write that a crash interrupted.
  const db = new DatabaseSync(file);
  try {
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'core_migrations'").get()) {
      for (const { id, count } of db.prepare('SELECT id, count FROM core_migrations').all()) {
        if (typeof id !== 'string' || typeof count !== 'number' || !Number.isSafeInteger(count) ||
            count < 0 || counts.has(id)) throw new Error('Invalid migration count');
        counts.set(id, count);
      }
    }
    return counts;
  } finally {
    db.close();
  }
}

function migrate(file: string, modules: readonly Migrations[], counts: ReadonlyMap<string, number>) {
  const connection = openDatabase(file);
  try {
    connection.exec('BEGIN');
    connection.exec('CREATE TABLE IF NOT EXISTS core_migrations (id TEXT PRIMARY KEY, count INTEGER NOT NULL)');
    const record = connection.prepare('INSERT INTO core_migrations VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET count = excluded.count');
    for (const { id, migrations } of modules) {
      const database = moduleDatabase(connection, id);
      for (const migration of migrations.slice(counts.get(id) ?? 0)) database.exec(migration);
      record.run(id, migrations.length);
    }
    connection.exec('COMMIT');
  } finally {
    connection.close();
  }
}

function upgradeCode(error: unknown): ErrorCode {
  if (error instanceof Error && 'code' in error) {
    switch (error.code) {
      case 'DAMAGED_DATA':
      case 'BACKUP_FAILED':
      case 'UPGRADE_FAILED':
      case 'RESTORE_FAILED':
        return error.code;
    }
  }
  return 'PROFILE_UNAVAILABLE';
}

function storedAssistant(database: DatabaseSync): AssistantSettings {
  const stored = database.prepare('SELECT settings FROM core_assistant WHERE id = 1').get()?.settings;
  try {
    const parsed = typeof stored === 'string' && assistantSchema.safeParse(JSON.parse(stored));
    if (parsed && parsed.success) return parsed.data;
  } catch {
    // Unreadable settings use the defaults.
  }
  return { ...defaultAssistant };
}

export class Profiles {
  private readonly directory: string;
  private readonly lastFile: string;
  private readonly modules: readonly Migrations[];
  private readonly tools: Tools;
  private active: Session | null = null;
  private queue: Promise<CallResult<ActiveProfile>> | null = null;
  private closing = false;
  private lastAttempt?: { id: string; failed: boolean };

  constructor(userData: string, modules: readonly Migrations[], tools: Tools = {
    operations: {}, permissionLabels: new Map(), operationLabels: new Map(),
  }) {
    this.tools = tools;
    this.modules = [coreMigrations, ...modules];
    this.directory = join(userData, 'profiles');
    this.lastFile = join(userData, 'last-profile.json');
  }

  private profile(entry: string): Profile {
    const folder = join(this.directory, entry);
    try {
      const file = join(folder, 'data.sqlite');
      if (!lstatSync(folder).isDirectory() || !regularFile(join(folder, 'profile.json')) ||
          !(regularFile(file) || regularFile(file + '.upgrade-pending'))) return { id: entry, name: null };
      const { name } = metadata.parse(JSON.parse(readFileSync(join(folder, 'profile.json'), 'utf8')));
      return { id: entry, name };
    } catch {
      return { id: entry, name: null };
    }
  }

  list() {
    mkdirSync(this.directory, { recursive: true });
    const profiles = readdirSync(this.directory).filter(entry => uuid.safeParse(entry).success)
      .sort().map(entry => this.profile(entry));
    let last: string | null = null;
    try {
      const saved: unknown = this.lastAttempt ?? JSON.parse(readFileSync(this.lastFile, 'utf8'));
      const parsed = lastProfile.safeParse(saved);
      const id = parsed.success ? (parsed.data.failed ? null : parsed.data.id) : saved;
      if (typeof id === 'string' && profiles.some(profile => profile.id === id && profile.name !== null)) last = id;
    } catch {
      // The startup preference is optional.
    }
    const active = this.active && { id: this.active.id, token: this.active.token };
    return { profiles, active, last };
  }

  private remember(id: string, failed: boolean) {
    this.lastAttempt = { id, failed };
    try {
      writeJson(this.lastFile, this.lastAttempt);
    } catch {
      // Losing the startup preference does not prevent opening a profile.
    }
  }

  private enqueue(token: unknown, action: () => Promise<CallResult<ActiveProfile>>): Promise<CallResult<ActiveProfile>> {
    if (this.closing || this.queue || token !== (this.active?.token ?? null)) return Promise.resolve(changed);
    this.queue = Promise.resolve().then(() =>
      token === (this.active?.token ?? null) ? action() : changed,
    ).catch((): CallResult<ActiveProfile> => ({ ok: false, code: 'FAILED' })).finally(() => {
      this.queue = null;
    });
    return this.queue;
  }

  create(token: unknown, name: unknown, input: unknown = defaultPreferences) {
    return this.enqueue(token, async () => {
      const parsed = nameSchema.safeParse(name);
      const setup = preferences.safeParse(input);
      if (!parsed.success || !setup.success) return invalid;
      const id = randomUUID();
      const folder = join(this.directory, id);
      const staging = folder + '.creating';
      mkdirSync(staging, { recursive: true });
      try {
        const file = join(staging, 'data.sqlite');
        migrate(file, this.modules, new Map());
        const db = openDatabase(file);
        try {
          storePreferences(db, setup.data);
        } finally {
          db.close();
        }
        writeJson(join(staging, 'profile.json'), { name: parsed.data });
        renameSync(staging, folder);
      } catch (error) {
        rmSync(staging, { recursive: true, force: true });
        throw error;
      }
      const opened = await this.open(id, true);
      if (!opened.ok) rmSync(folder, { recursive: true, force: true });
      return opened;
    });
  }

  switch(token: unknown, id: unknown) {
    return this.enqueue(token, async () => {
      const parsed = uuid.safeParse(id);
      if (!parsed.success) return invalid;
      const selected = this.list().profiles.find(profile => profile.id === parsed.data);
      if (!selected) return invalid;
      if (selected.name === null) {
        this.remember(selected.id, true);
        return { ok: false, code: 'PROFILE_UNAVAILABLE' };
      }
      return this.open(selected.id);
    });
  }

  private closeSession() {
    const previous = this.active;
    this.active = null;
    if (!previous) return;
    previous.controller.abort();
    previous.gateway.close();
    previous.core.close();
  }

  async close() {
    this.closing = true;
    this.active?.controller.abort();
    await this.queue;
    this.closeSession();
  }

  private async open(id: string, creating = false): Promise<CallResult<ActiveProfile>> {
    if (!creating) {
      this.closeSession();
      this.remember(id, true);
    }
    const folder = join(this.directory, id);
    const paths = { file: join(folder, 'data.sqlite'), backups: join(folder, 'backups') };
    let core: DatabaseSync | undefined;
    try {
      if (!creating) {
        try {
          await recoverInterrupted(paths);
        } catch {
          return { ok: false, code: 'RESTORE_FAILED' };
        }
        let counts: Map<string, number>;
        try {
          counts = readCounts(paths.file);
        } catch {
          return { ok: false, code: 'DAMAGED_DATA' };
        }
        const known = new Map(this.modules.map(({ id, migrations }) => [id, migrations.length]));
        for (const [name, count] of counts) {
          if (count > (known.get(name) ?? 0)) return { ok: false, code: 'NEWER_DATA' };
        }
        await upgradeSafely({
          ...paths,
          needed: this.modules.some(({ id, migrations }) => (counts.get(id) ?? 0) < migrations.length),
          upgrade: file => migrate(file, this.modules, counts),
          check: file => {
            const recorded = readCounts(file);
            for (const [name, count] of known) {
              if (recorded.get(name) !== count) throw new Error('Incomplete migration');
            }
            for (const [name, count] of recorded) {
              if ((known.get(name) ?? 0) !== count) throw new Error('Unexpected migration count');
            }
          },
        });
      }

      const connection = core = openDatabase(paths.file);
      const databases = new Map(this.modules.filter(module => module.id !== 'core')
        .map(module => [module.id, moduleDatabase(connection, module.id)]));
      const controller = new AbortController();
      const changedModules = new Set<string>();
      const operationSucceeded = ({ moduleId, risk }: RegisteredOperation) => {
        if (risk === 'read' || !this.tools.onDataChange) return;
        if (changedModules.size === 0) {
          setImmediate(() => {
            if (this.active?.controller === controller && !this.closing) {
              for (const id of changedModules) this.tools.onDataChange?.(id);
            }
            changedModules.clear();
          });
        }
        changedModules.add(moduleId);
      };
      let approvalListener: ((waiting: boolean) => void) | undefined;
      const words = wordSources(connection, controller.signal, () => this.tools.onDataChange?.('word-sources'),
        this.tools.getWordJSON);
      const toolGateway = gateway({
        operations: [...words.operations, ...(this.tools.themes?.(connection, () => this.tools.onDataChange?.('themes')) ?? []), ...Object.values(this.tools.operations).map(operation => ({
          ...operation,
          onSaved: () => operationSucceeded(operation),
          run: (input: unknown, signal: AbortSignal) => {
            const database = databases.get(operation.moduleId);
            if (!database) throw new Error('Module database unavailable');
            return operation.run(input, { database, signal, sources: this.sourceInfo() });
          },
        }))],
        permissions: {
          isGranted: name => this.tools.permissionLabels.has(name) &&
            Boolean(connection.prepare('SELECT 1 FROM core_permissions WHERE name = ?').get(name)),
          set: (name, granted) => {
            if (!this.tools.permissionLabels.has(name)) throw new Error('Unknown permission');
            connection.prepare(granted
              ? 'INSERT INTO core_permissions (name) VALUES (?) ON CONFLICT DO NOTHING'
              : 'DELETE FROM core_permissions WHERE name = ?').run(name);
          },
        },
        profile: controller,
        onChange: () => {
          approvalListener?.(Boolean(toolGateway.pending()));
          this.tools.onApprovalChange?.();
        },
      });
      const identity = { id, token: randomUUID() };
      const toolLabels = new Map([...this.tools.operationLabels].map(([name, label]) =>
        [name.replaceAll('.', '_'), label]));
      const provider = this.tools.createProvider?.(folder, controller.signal, {
        tools: () => toolGateway.tools().map(tool => ({ ...tool, description: toolLabels.get(tool.name) ?? tool.name })),
        call: toolGateway.call,
        instructions: () => {
          const granted = new Set(connection.prepare('SELECT name FROM core_permissions').all().map(row => row.name));
          return assistantInstructions({
            settings: storedAssistant(connection),
            withheld: [...this.tools.permissionLabels].filter(([name]) => !granted.has(name)).map(([, label]) => label),
          });
        },
        watchApproval(listener) {
          approvalListener = listener;
          return () => { approvalListener = undefined; };
        },
      });
      const chat = provider && chatSession(provider, controller.signal, event => {
        if (this.active?.controller === controller && !this.closing) this.tools.onChatEvent?.(event);
      });
      if (creating) this.closeSession();
      this.active = { ...identity, controller, core, databases, gateway: toolGateway, words, operationSucceeded, dirty: false, chat };
      words.refresh();
      this.remember(id, false);
      return { ok: true, value: identity };
    } catch (error) {
      return { ok: false, code: upgradeCode(error) };
    } finally {
      if (this.active?.core !== core) core?.close();
    }
  }

  private session(token: unknown) {
    return !this.queue && !this.closing && this.active?.token === token ? this.active : null;
  }

  private sourceInfo(): readonly SourceInfo[] {
    return (this.tools.sources ?? []).map(({ id, name, fields }) => ({ id, name, fields }));
  }

  async sources(contributions: readonly (SourceInfo & Pick<SourceContribution, 'read'>)[],
    token: unknown, input: unknown): Promise<CallResult<SourceResult[]>> {
    const session = this.session(token);
    if (!session) return changed;
    const ids = sourceIds.safeParse(input);
    const available = new Map(contributions.map(source => [source.id, source]));
    if (!ids.success || ids.data.some(id => !available.has(id))) return invalid;
    const value = await Promise.all(ids.data.map(async id => {
      const { name, fields, read } = available.get(id)!;
      const info = { id, name, fields };
      try {
        const database = session.databases.get(id);
        return { ...info, rows: database ? sourceRows(info, await read(database)) : null };
      } catch {
        return { ...info, rows: null };
      }
    }));
    return this.session(token) === session ? { ok: true, value } : changed;
  }

  async search(contributions: readonly { id: string; search: SearchContribution }[],
    token: unknown, input: unknown): Promise<CallResult<SearchResults>> {
    const session = this.session(token);
    if (!session) return changed;
    const query = searchQuery.safeParse(input);
    if (!query.success) return invalid;

    const groups = await Promise.all(contributions.map(async ({ id, search }) => {
      try {
        const database = session.databases.get(id);
        if (!database) throw new Error('Missing module database');
        const output = await search(query.data, searchLimit, database);
        const items = searchItems.parse(Array.isArray(output) ? output.slice(0, searchLimit) : output);
        return items.map(item => ({ ...item, moduleId: id }));
      } catch {
        return null;
      }
    }));
    if (this.session(token) !== session) return changed;
    return { ok: true, value: {
      hits: groups.flatMap(group => group ?? []),
      incomplete: groups.some(group => group === null),
    } };
  }

  async chat<T>(token: unknown, action: (chat: Chat) => T | Promise<T>): Promise<CallResult<T>> {
    const session = this.session(token);
    if (!session) return changed;
    if (!session.chat) return { ok: false, code: 'CHAT_UNAVAILABLE' };
    try {
      const value = await action(session.chat);
      return this.session(token) === session ? { ok: true, value } : changed;
    } catch (error) {
      if (this.session(token) !== session) return changed;
      return { ok: false, code: error instanceof ChatError ? error.code : 'CHAT_FAILED' };
    }
  }

  async calendar(contributions: readonly { id: string; contribution: CalendarContribution }[],
    token: unknown, input: unknown): Promise<CallResult<CalendarResults>> {
    const session = this.session(token);
    if (!session) return changed;
    const range = calendarRange.safeParse(input);
    if (!range.success) return invalid;
    const { start, end } = range.data;
    const groups = await Promise.all(contributions.map(async ({ id, contribution }) => {
      try {
        const database = session.databases.get(id);
        if (!database) throw new Error('Missing module database');
        const items = calendarItems.parse(await contribution({ start, end }, database));
        if (items.some(({ at }) => at < start || at >= end)) throw new Error('Calendar item outside range');
        return items.map(item => ({ ...item, moduleId: id }));
      } catch {
        return null;
      }
    }));
    if (this.session(token) !== session) return changed;
    const items = groups.flatMap(group => group ?? []).sort((a, b) => a.at.localeCompare(b.at));
    return { ok: true, value: {
      items: items.slice(0, 1000), count: items.length,
      incomplete: groups.some(group => group === null),
    } };
  }

  async due(contributions: readonly { id: string; contribution: NotificationContribution }[],
    token: unknown, now = new Date()): Promise<CallResult<DueResults>> {
    const session = this.session(token);
    if (!session) return changed;
    const moment = now.toISOString();
    const groups = await Promise.all(contributions.map(async ({ id, contribution }) => {
      try {
        const database = session.databases.get(id);
        if (!database) throw new Error('Missing module database');
        return dueItems.parse(await contribution.list(database)).map(item => ({
          ...item, moduleId: id, operation: contribution.operation,
          input: completionInput.parse(contribution.input(item.id)),
        }));
      } catch {
        return null;
      }
    }));
    if (this.session(token) !== session) return changed;
    const items = groups.flatMap(group => group ?? []).sort((a, b) => a.due_at.localeCompare(b.due_at));
    const next = items.find(item => item.due_at > moment);
    const due = next ? items.indexOf(next) : items.length;
    return { ok: true, value: {
      items: items.slice(0, Math.min(due, 100)), count: due, next: next?.due_at ?? null,
      incomplete: groups.some(group => group === null),
    } };
  }

  async wordSource(token: unknown, input: unknown) {
    const session = this.session(token);
    if (!session) return changed;
    const value = await session.words.windowAction(input);
    if (this.session(token) !== session) return changed;
    return value ? { ok: true as const, value } : invalid;
  }

  welcome(token: unknown, now = new Date()): CallResult<{ show: boolean; wordIndex: number }> {
    const session = this.session(token);
    if (!session) return changed;
    const stored = this.readWelcomeSettings(token);
    if (!stored.ok) return stored;
    session.core.exec('BEGIN IMMEDIATE');
    try {
      const last = session.core.prepare('SELECT day FROM core_welcome WHERE id = 1').get()?.day;
      const { show: newDay, day } = shouldWelcome(typeof last === 'string' ? last : undefined, now);
      const show = stored.value.mode === 'every start' || (stored.value.mode === 'once a day' && newDay);
      let wordIndex = 0;
      if (show) {
        if (newDay) session.core.prepare(
          'INSERT INTO core_welcome VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET day = excluded.day',
        ).run(day);
        const sequence = session.core.prepare(
          'INSERT INTO core_welcome_starts VALUES (1, 0) ON CONFLICT(id) DO UPDATE SET sequence = sequence + 1 RETURNING sequence',
        ).get()?.sequence;
        wordIndex = Number(sequence);
      }
      session.core.exec('COMMIT');
      return { ok: true, value: { show, wordIndex } };
    } catch (error) {
      session.core.exec('ROLLBACK');
      throw error;
    }
  }

  readWelcomeSettings(token: unknown): CallResult<WelcomeSettings> {
    const session = this.session(token);
    if (!session) return changed;
    const stored = session.core.prepare('SELECT settings FROM core_welcome_settings WHERE id = 1').get()?.settings;
    if (typeof stored === 'string' && Buffer.byteLength(stored) <= welcomeLimit) {
      try {
        const parsed = welcomeSchema.safeParse(JSON.parse(stored));
        if (parsed.success) return { ok: true, value: parsed.data };
      } catch {
        // Unreadable settings use the defaults until explicitly saved.
      }
    }
    return { ok: true, value: defaultWelcome };
  }

  saveWelcomeSettings(token: unknown, input: unknown): CallResult<null> {
    const session = this.session(token);
    if (!session) return changed;
    const parsed = welcomeSchema.safeParse(input);
    if (!parsed.success) return invalid;
    session.core.prepare(
      'INSERT INTO core_welcome_settings VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET settings = excluded.settings',
    ).run(JSON.stringify(parsed.data));
    return { ok: true, value: null };
  }

  readHomeLayout(token: unknown): CallResult<HomeLayout> {
    const session = this.session(token);
    if (!session) return changed;
    const stored = session.core.prepare('SELECT layout FROM core_home_layout WHERE id = 1').get()?.layout;
    if (typeof stored === 'string') {
      try {
        const parsed = readHomeLayout(JSON.parse(stored));
        if (parsed) return { ok: true, value: parsed };
      } catch {
        // An unreadable layout uses the widget defaults.
      }
    }
    return { ok: true, value: defaultHomeLayout };
  }

  saveHomeLayout(token: unknown, input: unknown): CallResult<null> {
    const session = this.session(token);
    if (!session) return changed;
    const parsed = homeLayoutSchema.safeParse(input);
    if (!parsed.success) return invalid;
    session.core.prepare(
      'INSERT INTO core_home_layout VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET layout = excluded.layout',
    ).run(JSON.stringify(parsed.data));
    return { ok: true, value: null };
  }

  readPreferences(token: unknown): CallResult<ProfilePreferences> {
    const session = this.session(token);
    if (!session) return changed;
    const stored = session.core.prepare('SELECT preferences FROM core_preferences WHERE id = 1').get()?.preferences;
    if (typeof stored === 'string') {
      try {
        const parsed = storedPreferences.safeParse(JSON.parse(stored));
        if (parsed.success) return { ok: true, value: parsed.data };
      } catch {
        // Unreadable preferences use the defaults.
      }
    }
    return { ok: true, value: { ...defaultPreferences } };
  }

  savePreferences(token: unknown, input: unknown): CallResult<null> {
    const session = this.session(token);
    if (!session) return changed;
    const parsed = preferences.safeParse(input);
    if (!parsed.success) return invalid;
    const previous = this.readPreferences(token);
    if (!previous.ok) return previous;
    storePreferences(session.core, { ...previous.value, ...storedPreferences.parse(parsed.data) });
    return { ok: true, value: null };
  }

  readAssistant(token: unknown): CallResult<AssistantSettings> {
    const session = this.session(token);
    return session ? { ok: true, value: storedAssistant(session.core) } : changed;
  }

  saveAssistant(token: unknown, input: unknown): CallResult<AssistantSettings> {
    const session = this.session(token);
    if (!session) return changed;
    const parsed = assistantSchema.safeParse(input);
    if (!parsed.success) return invalid;
    session.core.prepare(
      'INSERT INTO core_assistant VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET settings = excluded.settings',
    ).run(JSON.stringify(parsed.data));
    return { ok: true, value: parsed.data };
  }

  readThemes(token: unknown): CallResult<ThemeCollection> {
    const session = this.session(token);
    if (!session) return changed;
    return { ok: true, value: readThemeCollection(session.core) };
  }

  saveThemes(token: unknown, input: unknown): CallResult<null> {
    const session = this.session(token);
    if (!session) return changed;
    const parsed = themeCollectionSchema.safeParse(input);
    if (!parsed.success) return invalid;
    session.core.prepare(
      'INSERT INTO core_themes VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET themes = excluded.themes',
    ).run(JSON.stringify(parsed.data));
    return { ok: true, value: null };
  }

  readThemeDraft(token: unknown): CallResult<Theme | null> {
    const session = this.session(token);
    return session ? { ok: true, value: readThemeDraft(session.core) } : changed;
  }

  // Only the window can call this. Keeping takes the theme the user saw, so a draft that
  // changed meanwhile is not kept unseen; it stays and is shown next.
  decideThemeDraft(token: unknown, seen: unknown, keep: unknown): CallResult<ThemeCollection> {
    const session = this.session(token);
    if (!session) return changed;
    const theme = themeSchema.safeParse(seen);
    if (!theme.success || typeof keep !== 'boolean') return invalid;
    const collection = this.readThemes(token);
    if (!collection.ok) return collection;
    const draft = readThemeDraft(session.core);
    if (JSON.stringify(draft) !== JSON.stringify(theme.data)) return { ok: false, code: 'FAILED' };
    if (!keep) {
      removeThemeDraft(session.core);
      return collection;
    }
    const id = randomUUID();
    const kept = { ...theme.data, name: freeThemeName(theme.data.name, collection.value) };
    const next = { active: id, themes: [...collection.value.themes, { id, theme: kept }] };
    session.core.exec('BEGIN IMMEDIATE');
    try {
      const saved = this.saveThemes(token, next);
      if (saved.ok) removeThemeDraft(session.core);
      session.core.exec(saved.ok ? 'COMMIT' : 'ROLLBACK');
      return saved.ok ? { ok: true, value: next } : saved;
    } catch (error) {
      session.core.exec('ROLLBACK');
      throw error;
    }
  }

  setUnsaved(token: unknown, dirty: unknown): CallResult<null> {
    const session = this.session(token);
    if (!session) return changed;
    if (typeof dirty !== 'boolean') return invalid;
    session.dirty = dirty;
    return { ok: true, value: null };
  }

  hasUnsaved() {
    return this.active?.dirty ?? false;
  }

  clearUnsaved() {
    if (this.active) this.active.dirty = false;
  }

  refreshWords() {
    this.active?.words.refresh();
  }

  listPermissions(token: unknown): CallResult<Permission[]> {
    const session = this.session(token);
    if (!session) return changed;
    const granted = new Set(session.core.prepare('SELECT name FROM core_permissions').all().map(row => row.name));
    return { ok: true, value: [...this.tools.permissionLabels].map(([name, label]) => ({
      name, label, granted: granted.has(name),
    })) };
  }

  setPermission(token: unknown, name: unknown, granted: unknown): CallResult<null> {
    const session = this.session(token);
    if (!session) return changed;
    if (typeof name !== 'string' || !this.tools.permissionLabels.has(name) || typeof granted !== 'boolean') return invalid;
    const had = Boolean(session.core.prepare('SELECT 1 FROM core_permissions WHERE name = ?').get(name));
    session.gateway.setPermission(name, granted);
    if (had && !granted) {
      // What the assistant read with this permission is part of the conversation and would be sent again.
      try {
        session.chat?.reset();
      } catch {
        // Signing in or out starts a new conversation by itself.
      }
    }
    return { ok: true, value: null };
  }

  pendingApproval(token: unknown): CallResult<PendingApproval | null> {
    const session = this.session(token);
    if (!session) return changed;
    const approval = session.gateway.pending();
    if (!approval) return { ok: true, value: null };
    const label = this.tools.operationLabels.get(approval.operation);
    return label ? { ok: true, value: { ...approval, label } } : { ok: false, code: 'FAILED' };
  }

  decideApproval(token: unknown, id: unknown, approve: unknown): CallResult<boolean> {
    const session = this.session(token);
    if (!session) return changed;
    const parsed = uuid.safeParse(id);
    if (!parsed.success || typeof approve !== 'boolean') return invalid;
    return { ok: true, value: session.gateway.decide(parsed.data, approve) };
  }

  callTool(tool: string, input: unknown, signal: AbortSignal) {
    if (!this.active || this.queue || this.closing) throw new Error('No active profile');
    return this.active.gateway.call(tool, input, signal);
  }

  async call(operations: Record<string, RegisteredOperation>, token: unknown, name: unknown, input: unknown): Promise<CallResult> {
    const session = this.session(token);
    if (!session) return changed;
    if (typeof name !== 'string' || !Object.hasOwn(operations, name)) {
      return { ok: false, code: 'UNKNOWN_OPERATION' };
    }
    const operation = operations[name];
    if (operation.risk === 'external') return { ok: false, code: 'FORBIDDEN' };
    try {
      const parsed = await operation.input.safeParseAsync(input);
      if (this.active !== session) return changed;
      if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
      const database = session.databases.get(operation.moduleId);
      if (!database) return { ok: false, code: 'FAILED' };
      const output = await operation.run(parsed.data, { database, signal: session.controller.signal, sources: this.sourceInfo() });
      if (this.active !== session) return changed;
      session.operationSucceeded(operation);
      const result = await operation.output.safeParseAsync(output);
      if (this.active !== session) return changed;
      if (!result.success) return { ok: false, code: 'FAILED' };
      return { ok: true, value: result.data };
    } catch {
      return this.active !== session ? changed : { ok: false, code: 'FAILED' };
    }
  }
}
